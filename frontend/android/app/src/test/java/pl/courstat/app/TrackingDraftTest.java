package pl.courstat.app;

import android.content.SharedPreferences;
import java.lang.reflect.Proxy;
import java.util.HashMap;
import java.util.Map;
import org.junit.Test;
import static org.junit.Assert.*;

public class TrackingDraftTest {
    // Small in-memory implementation of only the SharedPreferences operations used by the draft.
    private SharedPreferences storage(Map<String, String> values, boolean writable) {
        SharedPreferences.Editor editor = (SharedPreferences.Editor) Proxy.newProxyInstance(
            getClass().getClassLoader(), new Class[]{SharedPreferences.Editor.class}, (proxy, method, args) -> {
                switch (method.getName()) {
                    case "putString": if (writable) values.put((String) args[0], (String) args[1]); return proxy;
                    case "remove": if (writable) values.remove((String) args[0]); return proxy;
                    case "commit": return writable;
                    default: throw new UnsupportedOperationException(method.getName());
                }
            });
        return (SharedPreferences) Proxy.newProxyInstance(getClass().getClassLoader(), new Class[]{SharedPreferences.class},
            (proxy, method, args) -> {
                switch (method.getName()) {
                    case "contains": return values.containsKey(args[0]);
                    case "getString": return values.getOrDefault(args[0], (String) args[1]);
                    case "edit": return editor;
                    default: throw new UnsupportedOperationException(method.getName());
                }
            });
    }

    @Test public void clicksAndUndoPersistImmediatelyAndNeverGoBelowZero() throws Exception {
        SharedPreferences preferences = storage(new HashMap<>(), true);
        TrackingDraft draft = new TrackingDraft(preferences, 1, 12);
        draft.undo();
        assertEquals(0, draft.read().length());
        draft.add("glovo", "2026-11-01T10:00:00.000Z");
        draft.add("wolt", "2026-11-01T10:01:00.000Z");
        assertEquals(2, new TrackingDraft(preferences, 1, 12).read().length());
        draft.undo();
        assertEquals("glovo", draft.read().getJSONObject(0).getString("platform"));
        assertEquals("2026-11-01T10:00:00.000Z", draft.read().getJSONObject(0).getString("clickedAt"));
        assertEquals(1, new TrackingDraft(preferences, 1, 12).read().length());
        draft.undo(); draft.undo();
        assertEquals(0, draft.read().length());
    }

    @Test public void draftsAreIsolatedByAccountAndShiftAndSurviveRecreation() throws Exception {
        SharedPreferences preferences = storage(new HashMap<>(), true);
        TrackingDraft first = new TrackingDraft(preferences, 1, 12);
        first.add("glovo", "2026-11-01T10:00:00.000Z");
        assertFalse(new TrackingDraft(preferences, 2, 12).exists());
        assertFalse(new TrackingDraft(preferences, 1, 13).exists());
        assertEquals(1, new TrackingDraft(preferences, 1, 12).read().length());
        first.clear();
        assertFalse(first.exists());
    }

    @Test public void autoReadStoresPriceAndDistanceWhileManualClickHasNeither() throws Exception {
        SharedPreferences preferences = storage(new HashMap<>(), true);
        TrackingDraft draft = new TrackingDraft(preferences, 1, 12);
        // Autoodczyt: cena i kilometry zapisane.
        draft.add("glovo", "2026-11-01T10:00:00.000Z", "14.65", "2.98");
        // Ręczne +1: bez ceny i kilometrów (pól po prostu nie ma).
        draft.add("wolt", "2026-11-01T10:01:00.000Z");
        var saved = new TrackingDraft(preferences, 1, 12).read();
        assertEquals("14.65", saved.getJSONObject(0).getString("price"));
        assertEquals("2.98", saved.getJSONObject(0).getString("distanceKm"));
        assertFalse(saved.getJSONObject(1).has("price"));
        assertFalse(saved.getJSONObject(1).has("distanceKm"));
    }

    @Test public void oldDraftWithoutPriceOrDistanceStillReads() throws Exception {
        Map<String, String> values = new HashMap<>();
        // Stary format chernetki — same platform i clickedAt, bez nowych pól.
        values.put("1:12", "[{\"platform\":\"glovo\",\"clickedAt\":\"2026-11-01T10:00:00.000Z\"}]");
        TrackingDraft draft = new TrackingDraft(storage(values, true), 1, 12);
        assertEquals(1, draft.read().length());
        assertEquals("glovo", draft.read().getJSONObject(0).getString("platform"));
        assertFalse(draft.read().getJSONObject(0).has("price"));
    }

    @Test public void failedDiskWriteIsReportedAndDoesNotAcknowledgeAClick() throws Exception {
        TrackingDraft draft = new TrackingDraft(storage(new HashMap<>(), false), 1, 12);
        assertThrows(IllegalStateException.class, () -> draft.add("wolt", "2026-11-01T10:00:00.000Z"));
        assertFalse(draft.exists());
    }
}
