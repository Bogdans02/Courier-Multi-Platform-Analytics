package pl.courstat.app;

import org.junit.Test;
import static org.junit.Assert.*;

public class OrderPlatformsTest {
    @Test public void unknownPackageGivesNullSoCourierChoosesInCard() {
        assertNull(OrderPlatforms.fromPackage("com.glovo"));
        assertNull(OrderPlatforms.fromPackage("cokolwiek.innego"));
    }

    @Test public void nullPackageIsNull() {
        assertNull(OrderPlatforms.fromPackage(null));
    }
}
