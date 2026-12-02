package pl.courstat.app;

import org.junit.Test;
import static org.junit.Assert.*;

public class PlatformButtonsTest {
    private static final int ALL = 6;

    @Test public void nullOrEmptyFallsBackToAllPlatforms() {
        // Fallback: null i pusta lista dają wszystkie sześć platform — licznik nigdy bez przycisków.
        assertEquals(ALL, FloatingTrackingService.platformButtons(null).length);
        assertEquals(ALL, FloatingTrackingService.platformButtons(new String[] {}).length);
    }

    @Test public void onlyUnknownPlatformsAlsoFallBackToAll() {
        // Same nieznane wartości = brak znanych przycisków = fallback na wszystkie.
        assertEquals(ALL, FloatingTrackingService.platformButtons(new String[] { "plane", "boat" }).length);
    }

    @Test public void subsetKeepsCanonicalOrderAndCorrectLabels() {
        // Wejście w odwrotnej kolejności; wynik w kanonicznej, z poprawnymi etykietami.
        String[][] buttons = FloatingTrackingService.platformButtons(new String[] { "wolt", "glovo" });
        assertEquals(2, buttons.length);
        assertArrayEquals(new String[] { "glovo", "Glovo" }, buttons[0]);
        assertArrayEquals(new String[] { "wolt", "Wolt" }, buttons[1]);
    }

    @Test public void unknownValuesAreDroppedButKnownOnesKept() {
        // Nieznaną platformę pomijamy, znane zostają (z zachowaniem kolejności kanonicznej).
        String[][] buttons = FloatingTrackingService.platformButtons(new String[] { "glovo", "plane", "other" });
        assertEquals(2, buttons.length);
        assertArrayEquals(new String[] { "glovo", "Glovo" }, buttons[0]);
        assertArrayEquals(new String[] { "other", "Inne" }, buttons[1]);
    }
}
