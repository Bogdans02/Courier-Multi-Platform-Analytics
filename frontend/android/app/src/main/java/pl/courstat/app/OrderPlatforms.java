package pl.courstat.app;

import java.util.HashMap;
import java.util.Map;

/**
 * Mapuje nazwę pakietu aplikacji kuriera na naszą platformę — czysta logika, do testów.
 * Nieznany pakiet daje null: wtedy platformę wybiera kurier w karcie potwierdzenia.
 */
public final class OrderPlatforms {
    // Mapa jest na razie pusta — nazw pakietów aplikacji KURIERSKICH (nie klienckich) jeszcze nie znamy.
    // uzupełnić po teście na telefonie: w logcat (CourStatScreen) zobaczymy prawdziwe nazwy pakietów.
    private static final Map<String, String> BY_PACKAGE = new HashMap<>();

    private OrderPlatforms() {}

    public static String fromPackage(String packageName) {
        if (packageName == null) return null;
        return BY_PACKAGE.get(packageName);
    }
}
