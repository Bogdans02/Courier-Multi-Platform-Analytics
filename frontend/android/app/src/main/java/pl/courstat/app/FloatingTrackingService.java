package pl.courstat.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.content.res.Configuration;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.core.content.ContextCompat;
import org.json.JSONException;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.function.Consumer;

public class FloatingTrackingService extends Service {
    private static FloatingTrackingService instance;
    private static Runnable started;
    private static Consumer<String> failed;
    private static final String CHANNEL = "floating_orders";
    private static final String ACTION_OVERLAY = "overlay";
    private static final String ACTION_GPS = "gps";
    private static final String ACTION_CAPTURE = "capture";
    private static final String ACTION_STOP_OVERLAY = "stop_overlay";
    private static final String ACTION_STOP_GPS = "stop_gps";
    private static final String ACTION_STOP_CAPTURE = "stop_capture";
    // GPS co ~5 s / 15 m wystarcza dla kilometrażu kuriera, a nie wyczerpuje baterii jak ciągły strumień.
    private static final long GPS_MIN_INTERVAL_MS = 5000;
    private static final float GPS_MIN_DISTANCE_M = 15f;
    private static final String[] PLATFORMS = {"glovo", "bolt_food", "uber_eats", "pyszne_pl", "wolt", "other"};
    private static final String[] LABELS = {"Glovo", "Bolt Food", "Uber Eats", "Pyszne.pl", "Wolt", "Inne"};
    private final Handler handler = new Handler(Looper.getMainLooper());
    private WindowManager windows;
    private WindowManager.LayoutParams params;
    private View overlay;
    private TrackingDraft draft;
    private DistanceTracker distance;
    private LocationManager locations;
    private LocationListener locationListener;
    private int userId, shiftId;
    private long expiresAt;
    private boolean accepting;      // overlay licznika aktywny
    private boolean gpsRunning;     // nasłuch GPS aktywny
    private boolean capturing;      // sesja zapisu ekranu aktywna
    private String[] overlayPlatforms;  // aktywne platformy kuriera dla przycisków +1 (null = wszystkie)
    // Jedna sesja MediaProjection = jedna zgoda użytkownika na całą zmianę. VirtualDisplay i ImageReader
    // żyją cały czas, ale kadr czytamy TYLKO na żądanie (captureFrame) — bez ciągłego strumienia, dla baterii.
    private MediaProjection projection;
    private MediaProjection.Callback projectionCallback;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;

    /**
     * Przyciski "+1" do pokazania: zwraca pary {wartość, etykieta} dla aktywnych platform,
     * w kanonicznej kolejności. Fallback na wszystkie platformy, gdy lista jest pusta/null
     * albo nie zawiera żadnej znanej platformy — licznik nigdy nie może zostać bez przycisków.
     * Statyczna i bez zależności od Androida, żeby dała się przetestować jednostkowo.
     */
    static String[][] platformButtons(String[] active) {
        java.util.List<String[]> result = new java.util.ArrayList<>();
        // Idziemy po PLATFORMS, nie po active — kolejność przycisków jest zawsze kanoniczna,
        // niezależnie od tego, jak platformy zapisano w ustawieniach kuriera.
        if (active != null) {
            for (int i = 0; i < PLATFORMS.length; i++) {
                if (contains(active, PLATFORMS[i])) result.add(new String[] { PLATFORMS[i], LABELS[i] });
            }
        }
        if (result.isEmpty()) {
            for (int i = 0; i < PLATFORMS.length; i++) result.add(new String[] { PLATFORMS[i], LABELS[i] });
        }
        return result.toArray(new String[0][]);
    }

    private static boolean contains(String[] values, String value) {
        for (String candidate : values) if (candidate.equals(value)) return true;
        return false;
    }

    static void launchOverlay(Context context, int user, int shift, long expiry, String[] platforms,
                              Runnable success, Consumer<String> failure) {
        launch(context, ACTION_OVERLAY, user, shift, expiry, platforms, success, failure);
    }

    static void launchGps(Context context, int user, int shift, long expiry, Runnable success, Consumer<String> failure) {
        launch(context, ACTION_GPS, user, shift, expiry, null, success, failure);
    }

    // Zgoda na zapis ekranu przychodzi z Activity jako resultCode + Intent — niesiemy je do usługi w extrach.
    static void launchCapture(Context context, int user, int shift, long expiry, int resultCode, Intent data,
                              Runnable success, Consumer<String> failure) {
        started = success;
        failed = failure;
        try {
            Intent intent = new Intent(context, FloatingTrackingService.class).setAction(ACTION_CAPTURE)
                .putExtra("userId", user).putExtra("shiftId", shift).putExtra("expiresAt", expiry)
                .putExtra("resultCode", resultCode).putExtra("resultData", data);
            ContextCompat.startForegroundService(context, intent);
        } catch (Exception e) { finishStart(e.getMessage()); }
    }

    private static void launch(Context context, String action, int user, int shift, long expiry,
                               String[] platforms, Runnable success, Consumer<String> failure) {
        started = success;
        failed = failure;
        try {
            Intent intent = new Intent(context, FloatingTrackingService.class)
                .setAction(action).putExtra("userId", user).putExtra("shiftId", shift).putExtra("expiresAt", expiry);
            // Lista platform dotyczy tylko licznika; tryb GPS przekazuje null i jej nie dołączamy.
            if (platforms != null) intent.putExtra("platforms", platforms);
            ContextCompat.startForegroundService(context, intent);
        } catch (Exception e) { finishStart(e.getMessage()); }
    }

    private static void finishStart(String error) {
        Runnable success = started;
        Consumer<String> failure = failed;
        started = null;
        failed = null;
        if (error == null && success != null) success.run();
        else if (failure != null) failure.accept("Nie udało się uruchomić usługi zmiany: " + error);
    }

    static boolean isTracking(int user, int shift) {
        return instance != null && instance.accepting && instance.userId == user && instance.shiftId == shift
            && System.currentTimeMillis() < instance.expiresAt && Settings.canDrawOverlays(instance);
    }

    static boolean isTrackingGps(int user, int shift) {
        return instance != null && instance.gpsRunning && instance.userId == user && instance.shiftId == shift
            && System.currentTimeMillis() < instance.expiresAt;
    }

    static void stopOverlay(Context context) {
        if (instance != null) {
            instance.removeOverlay();
            instance.afterModeChange();
        }
    }

    static void stopGps(Context context) {
        if (instance != null) {
            instance.stopLocationUpdates();
            instance.afterModeChange();
        }
    }

    static void stopCapture(Context context) {
        if (instance != null) {
            instance.stopScreenCapture();
            instance.afterModeChange();
        }
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || intent.getAction() == null) { stopIfIdle(); return START_NOT_STICKY; }
        String action = intent.getAction();
        if (ACTION_STOP_OVERLAY.equals(action)) { removeOverlay(); afterModeChange(); return START_NOT_STICKY; }
        if (ACTION_STOP_GPS.equals(action)) { stopLocationUpdates(); afterModeChange(); return START_NOT_STICKY; }
        if (ACTION_STOP_CAPTURE.equals(action)) { stopScreenCapture(); afterModeChange(); return START_NOT_STICKY; }

        int newUser = intent.getIntExtra("userId", 0);
        int newShift = intent.getIntExtra("shiftId", 0);
        long newExpiry = intent.getLongExtra("expiresAt", 0);
        // startForegroundService wymaga startForeground w kilka sekund — spełniamy tę obietnicę zanim
        // cokolwiek sprawdzimy, inaczej system wyrzuca wyjątek. Gdy dane są złe, zaraz kończymy usługę.
        if (instance != this) { accepting = false; gpsRunning = false; capturing = false; }
        ensureForeground(action);
        try {
            if (newUser <= 0 || newShift <= 0 || newExpiry <= System.currentTimeMillis()) {
                throw new IllegalStateException("Brak ważnej sesji.");
            }
            // Oba tryby dotyczą tej samej aktywnej zmiany; zmiana konta/zmiany zeruje poprzednie tryby.
            if (instance == this && (newUser != userId || newShift != shiftId)) {
                removeOverlay();
                stopLocationUpdates();
                stopScreenCapture();
            }
            userId = newUser;
            shiftId = newShift;
            expiresAt = newExpiry;
            instance = this;

            if (ACTION_OVERLAY.equals(action)) {
                // Zestaw przycisków ustalamy przy starcie licznika; null = wszystkie platformy.
                overlayPlatforms = intent.getStringArrayExtra("platforms");
                startOverlay();
            }
            else if (ACTION_GPS.equals(action)) startGps();
            else if (ACTION_CAPTURE.equals(action)) {
                startScreenCapture(intent.getIntExtra("resultCode", 0), intent.getParcelableExtra("resultData"));
            }
            refreshNotification();

            handler.removeCallbacks(this::checkSession);
            handler.postDelayed(this::checkSession, Math.min(5000, expiresAt - System.currentTimeMillis()));
            finishStart(null);
        } catch (Exception e) {
            finishStart(e.getMessage());
            // Nieudany start jednego trybu nie może zabić drugiego, już działającego; bez żadnego trybu kończymy.
            instance = this;
            afterModeChange();
        }
        return START_NOT_STICKY;
    }

    private void ensureForeground(String action) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(
            new NotificationChannel(CHANNEL, "Aktywna zmiana", NotificationManager.IMPORTANCE_LOW));
        if (Build.VERSION.SDK_INT >= 34) {
            // Od Androida 14 typ usługi trzeba podać jawnie. Łączymy typy już aktywnych trybów
            // z typem uruchamianego teraz — "location" tylko gdy mamy zgodę (plugin pilnuje tego przy GPS).
            int type = 0;
            if (gpsRunning || ACTION_GPS.equals(action)) type |= ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION;
            if (capturing || ACTION_CAPTURE.equals(action)) type |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION;
            if (accepting || ACTION_OVERLAY.equals(action) || type == 0) type |= ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE;
            startForeground(15, notification(), type);
        } else {
            startForeground(15, notification());
        }
    }

    private Notification notification() {
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String text = gpsRunning && accepting ? "Liczę kilometry i zamówienia."
            : gpsRunning ? "Liczę kilometry zmiany."
            : accepting ? "Dotknij, aby wrócić do licznika zamówień."
            : "Zmiana trwa.";
        Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
        return builder.setSmallIcon(R.drawable.ic_order_tracking)
            .setContentTitle("CourStat — aktywna zmiana").setContentText(text)
            .setContentIntent(open).setOngoing(true).setCategory(Notification.CATEGORY_SERVICE).build();
    }

    private void refreshNotification() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) manager.notify(15, notification());
    }

    // ---- Tryb GPS -------------------------------------------------------------

    private void startGps() {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
            && ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            throw new IllegalStateException("Brak zgody na lokalizację.");
        }
        locations = getSystemService(LocationManager.class);
        if (locations == null || (!locations.isProviderEnabled(LocationManager.GPS_PROVIDER)
            && !locations.isProviderEnabled(LocationManager.NETWORK_PROVIDER))) {
            throw new IllegalStateException("Lokalizacja jest wyłączona w telefonie.");
        }
        distance = new DistanceTracker(this, userId, shiftId);
        locationListener = new LocationListener() {
            @Override public void onLocationChanged(Location location) {
                if (!isTrackingGps(userId, shiftId)) { stopLocationUpdates(); afterModeChange(); return; }
                try { distance.add(location.getLatitude(), location.getLongitude(), location.getAccuracy()); }
                catch (Exception ignored) { /* pojedynczy punkt można pominąć, suma zostaje */ }
            }
            // Puste nadpisania dla zgodności ze starszymi API.
            @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
            @Override public void onProviderEnabled(String provider) {}
            @Override public void onProviderDisabled(String provider) {}
        };
        String provider = locations.isProviderEnabled(LocationManager.GPS_PROVIDER)
            ? LocationManager.GPS_PROVIDER : LocationManager.NETWORK_PROVIDER;
        try {
            locations.requestLocationUpdates(provider, GPS_MIN_INTERVAL_MS, GPS_MIN_DISTANCE_M, locationListener, Looper.getMainLooper());
        } catch (SecurityException e) {
            locationListener = null;
            throw new IllegalStateException("Brak zgody na lokalizację.");
        }
        gpsRunning = true;
    }

    private void stopLocationUpdates() {
        if (locations != null && locationListener != null) {
            try { locations.removeUpdates(locationListener); } catch (Exception ignored) {}
        }
        locationListener = null;
        gpsRunning = false;
    }

    // ---- Tryb zapisu ekranu (MediaProjection) ---------------------------------

    private void startScreenCapture(int resultCode, Intent data) {
        if (data == null) throw new IllegalStateException("Brak danych zgody na zapis ekranu.");
        stopScreenCapture(); // nowa zgoda zastępuje poprzednią sesję
        MediaProjectionManager manager =
            (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        projection = manager.getMediaProjection(resultCode, data);
        if (projection == null) throw new IllegalStateException("Nie udało się rozpocząć zapisu ekranu.");
        // Callback jest wymagany na nowszych Androidach; gdy system zatrzyma sesję, sprzątamy po sobie.
        projectionCallback = new MediaProjection.Callback() {
            @Override public void onStop() { handler.post(() -> { stopScreenCapture(); afterModeChange(); }); }
        };
        projection.registerCallback(projectionCallback, handler);
        int width = getResources().getDisplayMetrics().widthPixels;
        int height = getResources().getDisplayMetrics().heightPixels;
        int density = getResources().getDisplayMetrics().densityDpi;
        // maxImages = 2 wystarcza: kadr bierzemy tylko na żądanie i od razu zwalniamy, bez kolejki.
        imageReader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2);
        virtualDisplay = projection.createVirtualDisplay("CourStatCapture", width, height, density,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, imageReader.getSurface(), null, handler);
        capturing = true;
    }

    /**
     * Bierze DOKŁADNIE JEDEN kadr z ImageReadera na żądanie i zwraca go jako Bitmap (albo null).
     * To jedyne miejsce, które czyta ekran — między kliknięciami nic się nie renderuje (bateria).
     * Wywołujący musi zwolnić Bitmapę (recycle), gdy już jej nie potrzebuje.
     */
    private Bitmap captureFrame() {
        if (imageReader == null) return null;
        Image image = imageReader.acquireLatestImage();
        if (image == null) return null; // kadr mógł jeszcze nie dotrzeć — wołający spróbuje ponownie
        try {
            Image.Plane plane = image.getPlanes()[0];
            int width = image.getWidth();
            int height = image.getHeight();
            // rowStride bywa większy od width*4 (wyrównanie) — kompensujemy dodatkowymi pikselami.
            int rowPadding = plane.getRowStride() - plane.getPixelStride() * width;
            Bitmap bitmap = Bitmap.createBitmap(width + rowPadding / plane.getPixelStride(), height, Bitmap.Config.ARGB_8888);
            bitmap.copyPixelsFromBuffer(plane.getBuffer());
            return rowPadding == 0 ? bitmap : Bitmap.createBitmap(bitmap, 0, 0, width, height);
        } finally {
            image.close(); // ZAWSZE zwalniamy Image od razu, inaczej ImageReader się zapcha
        }
    }

    // Tymczasowa weryfikacja kroku 2b: pokaż tylko rozmiar złapanego kadru. W kroku 2c zastąpi to OCR + karta.
    private void captureFrameForTest() {
        if (!capturing || imageReader == null) {
            Toast.makeText(this, "Zrzut niedostępny: brak zgody na zapis ekranu", Toast.LENGTH_SHORT).show();
            return;
        }
        Bitmap frame = captureFrame();
        if (frame == null) {
            // Pierwszy kadr czasem nie zdąży — jedna ponowna próba po chwili.
            handler.postDelayed(() -> {
                Bitmap retry = captureFrame();
                if (retry == null) { Toast.makeText(this, "Nie udało się złapać kadru.", Toast.LENGTH_SHORT).show(); return; }
                Toast.makeText(this, "Zrzut: " + retry.getWidth() + "x" + retry.getHeight(), Toast.LENGTH_SHORT).show();
                retry.recycle();
            }, 150);
            return;
        }
        Toast.makeText(this, "Zrzut: " + frame.getWidth() + "x" + frame.getHeight(), Toast.LENGTH_SHORT).show();
        frame.recycle(); // na tym kroku kadru nie zapisujemy ani nie wysyłamy — od razu zwalniamy
    }

    private void stopScreenCapture() {
        if (virtualDisplay != null) { virtualDisplay.release(); virtualDisplay = null; }
        if (imageReader != null) { imageReader.close(); imageReader = null; }
        if (projection != null) {
            if (projectionCallback != null) projection.unregisterCallback(projectionCallback);
            projection.stop();
            projection = null;
        }
        projectionCallback = null;
        capturing = false;
    }

    // ---- Wspólne --------------------------------------------------------------

    private void afterModeChange() {
        if (instance != this) return;
        if (!accepting && !gpsRunning && !capturing) { stopIfIdle(); return; }
        refreshNotification();
    }

    private void stopIfIdle() {
        removeOverlay();
        stopLocationUpdates();
        stopScreenCapture();
        stopSelf();
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    private void checkSession() {
        // Zegar sprawdzamy regularnie: opóźnienia Handlera stają na czas uśpienia telefonu.
        // Po wybudzeniu wygasła zmiana zatrzyma oba tryby przy najbliższym sprawdzeniu.
        boolean expired = System.currentTimeMillis() >= expiresAt;
        if (expired || (accepting && !Settings.canDrawOverlays(this))) {
            if (expired) { stopIfIdle(); return; }
            removeOverlay();
            afterModeChange();
            return;
        }
        if (!accepting && !gpsRunning && !capturing) { stopIfIdle(); return; }
        handler.postDelayed(this::checkSession, Math.min(5000, expiresAt - System.currentTimeMillis()));
    }

    // ---- Tryb overlay (licznik zamówień) --------------------------------------

    private void startOverlay() throws JSONException {
        if (!Settings.canDrawOverlays(this)) throw new IllegalStateException("Brak zgody na nakładkę.");
        removeOverlayView();
        draft = new TrackingDraft(this, userId, shiftId);
        draft.save(draft.read());
        windows = getSystemService(WindowManager.class);
        params = new WindowManager.LayoutParams(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
            Build.VERSION.SDK_INT >= 26 ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY : WindowManager.LayoutParams.TYPE_PHONE,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | Gravity.LEFT;
        params.x = dp(16);
        params.y = dp(140);
        accepting = true;
        showBubble();
    }

    private GradientDrawable background(boolean circle) {
        GradientDrawable result = new GradientDrawable();
        result.setColor(Color.rgb(20, 31, 50));
        result.setStroke(dp(2), Color.rgb(245, 183, 54));
        result.setCornerRadius(dp(circle ? 28 : 16));
        return result;
    }

    private void display(View view) {
        if (overlay != null) windows.removeView(overlay);
        overlay = view;
        windows.addView(overlay, params);
        overlay.post(() -> { if (overlay == view && accepting) clampPosition(); });
    }

    private void clampPosition() {
        params.x = Math.max(0, Math.min(params.x, getResources().getDisplayMetrics().widthPixels - overlay.getWidth()));
        params.y = Math.max(0, Math.min(params.y, getResources().getDisplayMetrics().heightPixels - overlay.getHeight() - dp(32)));
        windows.updateViewLayout(overlay, params);
    }

    private void showBubble() {
        TextView bubble = new TextView(this);
        bubble.setText("+1");
        bubble.setTextColor(Color.WHITE);
        bubble.setTextSize(19);
        bubble.setGravity(Gravity.CENTER);
        bubble.setContentDescription("Rozwiń licznik zamówień");
        bubble.setBackground(background(true));
        bubble.setLayoutParams(new LinearLayout.LayoutParams(dp(56), dp(56)));
        // Top-level view size is defined by WindowManager, not the child LayoutParams.
        params.width = dp(56);
        params.height = dp(56);
        bubble.setOnClickListener(v -> { if (isTracking(userId, shiftId)) showPanel(); });
        bubble.setOnTouchListener(new View.OnTouchListener() {
            float downX, downY;
            int startX, startY;
            boolean dragged;
            public boolean onTouch(View view, MotionEvent event) {
                switch (event.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        downX = event.getRawX(); downY = event.getRawY(); startX = params.x; startY = params.y; dragged = false;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        float dx = event.getRawX() - downX, dy = event.getRawY() - downY;
                        if (Math.hypot(dx, dy) > ViewConfiguration.get(view.getContext()).getScaledTouchSlop()) dragged = true;
                        if (dragged) { params.x = startX + Math.round(dx); params.y = startY + Math.round(dy); clampPosition(); }
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (!dragged) view.performClick();
                        return true;
                    case MotionEvent.ACTION_CANCEL: return true;
                    default: return false;
                }
            }
        });
        display(bubble);
    }

    private Button button(String label) {
        Button button = new Button(this);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextColor(Color.WHITE);
        button.setBackgroundTintList(ColorStateList.valueOf(Color.rgb(35, 48, 68)));
        button.setMinHeight(dp(44));
        return button;
    }

    private void showPanel() {
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(8), dp(8), dp(8), dp(8));
        panel.setBackground(background(false));
        for (String[] entry : platformButtons(overlayPlatforms)) {
            String platform = entry[0];
            Button add = button(entry[1] + "   +1");
            add.setOnClickListener(v -> record(platform));
            panel.addView(add);
        }
        Button undo = button("Cofnij ostatnie");
        try { undo.setEnabled(draft.read().length() > 0); } catch (Exception e) { undo.setEnabled(false); }
        undo.setAlpha(undo.isEnabled() ? 1f : 0.45f);
        undo.setOnClickListener(v -> record(null));
        panel.addView(undo);
        // Tymczasowy przycisk kroku 2b — sprawdza, że kadr ekranu da się złapać. W kroku 2c zastąpi go OCR + karta.
        // Zawsze widoczny; gdy zapis ekranu nie jest aktywny, kliknięcie tylko informuje przez Toast.
        Button shot = button("Zrzut ekranu (test)");
        shot.setOnClickListener(v -> captureFrameForTest());
        panel.addView(shot);
        Button collapse = button("Zwiń");
        collapse.setOnClickListener(v -> showBubble());
        panel.addView(collapse);
        // Bounded panel, never a full-screen interception layer. Scroll on short landscape screens.
        android.widget.ScrollView scroll = new android.widget.ScrollView(this);
        scroll.addView(panel);
        params.width = Math.min(dp(240), getResources().getDisplayMetrics().widthPixels - dp(32));
        params.height = Math.min(dp(440), getResources().getDisplayMetrics().heightPixels - dp(80));
        display(scroll);
    }

    private void record(String platform) {
        long clicked = System.currentTimeMillis();
        if (!isTracking(userId, shiftId)) { removeOverlay(); afterModeChange(); return; }
        try {
            if (platform == null) draft.undo();
            else {
                SimpleDateFormat utc = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
                utc.setTimeZone(TimeZone.getTimeZone("UTC"));
                draft.add(platform, utc.format(new Date(clicked)));
            }
            showBubble();
        } catch (Exception e) { Toast.makeText(this, "Nie zapisano akcji. Spróbuj ponownie.", Toast.LENGTH_LONG).show(); }
    }

    private void removeOverlayView() {
        if (overlay != null && windows != null) { windows.removeView(overlay); overlay = null; }
    }

    private void removeOverlay() {
        accepting = false;
        removeOverlayView();
    }

    @Override public void onTaskRemoved(Intent rootIntent) { stopIfIdle(); }
    @Override public void onConfigurationChanged(Configuration configuration) {
        super.onConfigurationChanged(configuration);
        if (accepting) showBubble();
    }
    @Override public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        removeOverlay();
        stopLocationUpdates();
        stopScreenCapture();
        if (instance == this) instance = null;
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
}
