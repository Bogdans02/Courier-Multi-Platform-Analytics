package pl.courstat.app;

import org.junit.Test;
import static org.junit.Assert.*;

import java.util.Arrays;
import java.util.Collections;
import pl.courstat.app.OrderScreenWindows.Candidate;

public class OrderScreenWindowsTest {
    // Udawane stałe — w teście nie mamy Androida, więc podajemy własne wartości.
    private static final int TYPE_APP = 1;
    private static final int TYPE_OTHER = 2;
    private static final String OWN = "pl.courstat.app";

    @Test public void picksHigherOfTwoForeignApplicationWindows() {
        // Dwa cudze okna aplikacji — wybieramy to z wyższą warstwą (kurier widzi je na wierzchu).
        Candidate lower = new Candidate(TYPE_APP, "com.glovo", 1);
        Candidate higher = new Candidate(TYPE_APP, "com.bolt.deliveryclient", 3);
        assertEquals(1, OrderScreenWindows.pickTopReadable(Arrays.asList(lower, higher), TYPE_APP, OWN));
    }

    @Test public void skipsOurOwnOverlayEvenWhenItIsOnTop() {
        // Nasza nakładka jest najwyżej, ale ją pomijamy — bierzemy następne cudze okno.
        Candidate ours = new Candidate(TYPE_APP, OWN, 9);
        Candidate foreign = new Candidate(TYPE_APP, "com.glovo", 2);
        assertEquals(1, OrderScreenWindows.pickTopReadable(Arrays.asList(ours, foreign), TYPE_APP, OWN));
    }

    @Test public void ignoresNonApplicationWindowsAndNullPackages() {
        Candidate systemBar = new Candidate(TYPE_OTHER, "com.android.systemui", 5);
        Candidate noPackage = new Candidate(TYPE_APP, null, 4);
        Candidate app = new Candidate(TYPE_APP, "com.glovo", 1);
        assertEquals(2, OrderScreenWindows.pickTopReadable(Arrays.asList(systemBar, noPackage, app), TYPE_APP, OWN));
    }

    @Test public void returnsMinusOneWhenNothingMatches() {
        assertEquals(-1, OrderScreenWindows.pickTopReadable(Collections.emptyList(), TYPE_APP, OWN));
        Candidate onlyOurs = new Candidate(TYPE_APP, OWN, 7);
        assertEquals(-1, OrderScreenWindows.pickTopReadable(Collections.singletonList(onlyOurs), TYPE_APP, OWN));
    }
}
