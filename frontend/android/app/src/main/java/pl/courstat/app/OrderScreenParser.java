package pl.courstat.app;

import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Wyciąga cenę i dystans z rozpoznanego tekstu ekranu zamówienia (OCR).
 * Tylko czysta logika tekstowa — bez przechwytywania ekranu, OCR i UI.
 *
 * Zasada ceny (wariant prosty): bierzemy PIERWSZĄ kwotę z walutą po odrzuceniu
 * linii o płatności gotówką (ZAPŁAĆ itp. to cena towaru, nie zarobek).
 * Uwaga: zakłada, że zarobek to pierwsza kwota zł/PLN na ekranie. Dla obecnych
 * platform to prawda; gdyby pojawiła się platforma z inną kwotą zł nad zarobkiem,
 * trzeba będzie dowiązać cenę do podpisu (np. "Spodziewany zarobek").
 */
public final class OrderScreenParser {

    /** Wynik parsowania: cena zawsze obecna, dystans opcjonalny (jak w migracji 008). */
    public static final class ParsedOrder {
        public final String price;        // "27.87" — zawsze dwa miejsca po przecinku
        public final String distanceKm;   // "3.60" albo null, gdy nie znaleziono

        ParsedOrder(String price, String distanceKm) {
            this.price = price;
            this.distanceKm = distanceKm;
        }
    }

    // Linie o płatności gotówką — to kwota towaru, nigdy zarobek kuriera.
    // UNICODE_CASE, bo samo CASE_INSENSITIVE nie zrówna "ZAPŁAĆ" z "zapłać" (polskie litery).
    private static final Pattern CASH_LINE =
        Pattern.compile("zapłać|zaplac|gotówk|gotowk|do zapłaty|do zaplaty",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    // Kwota z walutą przed lub po liczbie, z dokładnie dwoma miejscami (odcina km i minuty).
    private static final Pattern PRICE =
        Pattern.compile("(?:zł|pln)\\s*(\\d{1,8}[.,]\\d{2})|(\\d{1,8}[.,]\\d{2})\\s*(?:zł|pln)",
            Pattern.CASE_INSENSITIVE);

    // Liczba kilometrów, np. "2.5 km" albo "1,58 km".
    private static final Pattern KM = Pattern.compile("(\\d+[.,]\\d+)\\s*km", Pattern.CASE_INSENSITIVE);
    // Kilometry w nawiasie (Uber Eats: "(2.5 km)").
    private static final Pattern KM_IN_PARENS = Pattern.compile("\\((\\d+[.,]\\d+)\\s*km\\)", Pattern.CASE_INSENSITIVE);

    private OrderScreenParser() {}

    public static ParsedOrder parse(String text, String platform) {
        if (text == null) return null;
        String price = findPrice(text);
        if (price == null) return null; // Lepiej nic niż zgadnięta cena.
        return new ParsedOrder(price, findDistance(text, platform));
    }

    private static String findPrice(String text) {
        for (String line : text.split("\\r?\\n")) {
            if (CASH_LINE.matcher(line).find()) continue; // Pomijamy linie o gotówce.
            Matcher m = PRICE.matcher(line);
            if (m.find()) {
                return money(m.group(1) != null ? m.group(1) : m.group(2));
            }
        }
        return null;
    }

    private static String findDistance(String text, String platform) {
        if ("glovo".equals(platform)) {
            // Glovo pokazuje dwa odcinki (do restauracji + do klienta) — sumujemy.
            double sum = 0;
            boolean found = false;
            Matcher m = KM.matcher(text);
            while (m.find()) {
                sum += Double.parseDouble(m.group(1).replace(',', '.'));
                found = true;
            }
            return found ? km(sum) : null;
        }
        if ("uber_eats".equals(platform)) {
            Matcher m = KM_IN_PARENS.matcher(text);
            return m.find() ? km(Double.parseDouble(m.group(1).replace(',', '.'))) : null;
        }
        if ("wolt".equals(platform) || "pyszne_pl".equals(platform)) {
            Matcher m = KM.matcher(text);
            return m.find() ? km(Double.parseDouble(m.group(1).replace(',', '.'))) : null;
        }
        return null; // other: dystansu nie czytamy.
    }

    // Normalizacja do "27.87": przecinek na kropkę, zawsze dwa miejsca.
    private static String money(String raw) {
        return String.format(Locale.US, "%.2f", Double.parseDouble(raw.replace(',', '.')));
    }

    private static String km(double value) {
        return String.format(Locale.US, "%.2f", value);
    }
}
