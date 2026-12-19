package pl.courstat.app;

import java.util.List;

/**
 * Wybór okna do odczytania — czysta logika, bez Androida, żeby dała się przetestować.
 * Bierzemy okno aplikacji kuriera, które kurier widzi na wierzchu (najwyższa warstwa),
 * a pomijamy naszą własną nakładkę (licznik też jest oknem).
 */
public final class OrderScreenWindows {

    /** Jeden kandydat na okno: typ okna, nazwa pakietu i warstwa (layer). */
    public static final class Candidate {
        public final int type;
        public final String packageName;
        public final int layer;

        public Candidate(int type, String packageName, int layer) {
            this.type = type;
            this.packageName = packageName;
            this.layer = layer;
        }
    }

    private OrderScreenWindows() {}

    /**
     * Zwraca indeks okna do odczytania albo -1, gdy nic nie pasuje.
     * Pasuje okno typu aplikacji, z nazwą pakietu, które NIE jest nasze.
     * Spośród pasujących wybieramy to z najwyższą warstwą (kurier widzi je na wierzchu).
     */
    public static int pickTopReadable(List<Candidate> candidates, int typeApplication, String ownPackage) {
        int best = -1;
        for (int i = 0; i < candidates.size(); i++) {
            Candidate c = candidates.get(i);
            if (c.type != typeApplication || c.packageName == null || ownPackage.equals(c.packageName)) continue;
            if (best == -1 || c.layer > candidates.get(best).layer) best = i;
        }
        return best;
    }
}
