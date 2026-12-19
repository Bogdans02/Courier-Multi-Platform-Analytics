package pl.courstat.app;

import android.accessibilityservice.AccessibilityService;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import android.view.accessibility.AccessibilityWindowInfo;
import java.util.ArrayList;
import java.util.List;

/**
 * Czyta tekst z ekranu aplikacji kuriera — tylko na żądanie (po naciśnięciu przycisku licznika).
 * Nic nie klika za użytkownika i nic nie zapisuje. To na razie szkielet: krok 2-D podłączy parser.
 */
public class OrderReaderService extends AccessibilityService {
    private static OrderReaderService instance;

    // Nie reagujemy na zdarzenia — czytamy tylko wtedy, gdy kurier naciśnie przycisk.
    @Override public void onAccessibilityEvent(AccessibilityEvent event) {}
    @Override public void onInterrupt() {}

    @Override protected void onServiceConnected() { instance = this; }
    @Override public boolean onUnbind(android.content.Intent intent) { instance = null; return super.onUnbind(intent); }
    @Override public void onDestroy() { if (instance == this) instance = null; super.onDestroy(); }

    static boolean isEnabled() { return instance != null; }

    /** Wynik odczytu: nazwa pakietu aplikacji i zebrany tekst. */
    static final class ScreenText {
        final String packageName;
        final String text;
        ScreenText(String packageName, String text) { this.packageName = packageName; this.text = text; }
    }

    /** Czyta ekran na żądanie. Zwraca tekst najwyższego cudzego okna aplikacji albo null. */
    static ScreenText readScreen() {
        OrderReaderService service = instance;
        if (service == null) return null;
        return service.readTopWindow();
    }

    private ScreenText readTopWindow() {
        List<AccessibilityWindowInfo> windows = getWindows();
        // Budujemy listę kandydatów dla czystej funkcji wyboru okna.
        List<OrderScreenWindows.Candidate> candidates = new ArrayList<>();
        for (AccessibilityWindowInfo window : windows) {
            String pkg = null;
            AccessibilityNodeInfo root = window.getRoot();
            // Okno bez roota pomijamy — nie da się z niego nic odczytać i nie wolno się wywrócić.
            if (root == null) { candidates.add(new OrderScreenWindows.Candidate(-1, null, 0)); continue; }
            if (root.getPackageName() != null) pkg = root.getPackageName().toString();
            candidates.add(new OrderScreenWindows.Candidate(window.getType(), pkg, window.getLayer()));
        }
        int index = OrderScreenWindows.pickTopReadable(candidates,
            AccessibilityWindowInfo.TYPE_APPLICATION, getPackageName());
        if (index < 0) return null;

        AccessibilityNodeInfo root = windows.get(index).getRoot();
        if (root == null) return null;
        StringBuilder sb = new StringBuilder();
        collectText(root, sb);
        return new ScreenText(candidates.get(index).packageName, sb.toString());
    }

    // Obchodzimy drzewo węzłów (DFS) i zbieramy tekst oraz opis treści w kolejności obchodzenia.
    private void collectText(AccessibilityNodeInfo node, StringBuilder sb) {
        if (node == null) return;
        append(sb, node.getText());
        append(sb, node.getContentDescription());
        for (int i = 0; i < node.getChildCount(); i++) collectText(node.getChild(i), sb);
    }

    private void append(StringBuilder sb, CharSequence value) {
        if (value == null) return;
        String text = value.toString().trim();
        if (text.isEmpty()) return;
        if (sb.length() > 0) sb.append('\n');
        sb.append(text);
    }
}
