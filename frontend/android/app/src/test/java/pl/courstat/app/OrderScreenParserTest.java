package pl.courstat.app;

import org.junit.Test;
import static org.junit.Assert.*;

import pl.courstat.app.OrderScreenParser.ParsedOrder;

public class OrderScreenParserTest {

    @Test public void woltReadsExpectedEarningAndDistance() {
        String text = "Wolt\n77,47 zł\nSpodziewany zarobek\nZamówienie dla Jan\nOdległość\n10.5 km\nCzas 22 min";
        ParsedOrder order = OrderScreenParser.parse(text, "wolt");
        assertNotNull(order);
        assertEquals("77.47", order.price);
        assertEquals("10.50", order.distanceKm);
    }

    @Test public void glovoTakesMainEarningAndSumsBothLegs() {
        // Główna cena u góry, a ZAPŁAĆ to gotówka za towar (ignorujemy). 1,4 + 1,58 = 2,98.
        String text = "Glovo\n14,65 zł\nZAPŁAĆ 161,76 zł\nRestauracja ABC\n1,4 km\nul. Testowa 1\n54-204 Wrocław\nKlient\n1,58 km";
        ParsedOrder order = OrderScreenParser.parse(text, "glovo");
        assertNotNull(order);
        assertEquals("14.65", order.price);
        assertEquals("2.98", order.distanceKm);
    }

    @Test public void glovoNeverTakesTheCashToPayAmount() {
        // Osobny test pułapki: suma gotówki 161,76 nie może trafić do ceny zarobku.
        String text = "ZAPŁAĆ 161,76 zł\n14,65 zł\n1,4 km\n1,58 km";
        ParsedOrder order = OrderScreenParser.parse(text, "glovo");
        assertNotNull(order);
        assertEquals("14.65", order.price);
        assertNotEquals("161.76", order.price);
    }

    @Test public void pyszneReadsCurrencyPrefixPriceAndDistance() {
        String text = "Pyszne.pl\nPLN22.48\nSzczegóły trasy\n4.3 km · 2 stops\nCzas dostawy";
        ParsedOrder order = OrderScreenParser.parse(text, "pyszne_pl");
        assertNotNull(order);
        assertEquals("22.48", order.price);
        assertEquals("4.30", order.distanceKm);
    }

    @Test public void uberReadsPriceAndDistanceFromParentheses() {
        String text = "Uber Eats\n8,98 zł\nOdbierz w\nŁącznie 14 min (2.5 km)\nDostawa";
        ParsedOrder order = OrderScreenParser.parse(text, "uber_eats");
        assertNotNull(order);
        assertEquals("8.98", order.price);
        assertEquals("2.50", order.distanceKm);
    }

    @Test public void garbageWithoutPriceReturnsNull() {
        String text = "Nowe zamówienie\nRestauracja otwarta\n24 min\n2 stops\nWrocław 54-204";
        assertNull(OrderScreenParser.parse(text, "glovo"));
        assertNull(OrderScreenParser.parse(null, "wolt"));
    }

    @Test public void priceWithoutDistanceLeavesDistanceNull() {
        ParsedOrder order = OrderScreenParser.parse("other\n12,00 zł\nbrak trasy", "other");
        assertNotNull(order);
        assertEquals("12.00", order.price);
        assertNull(order.distanceKm);
    }
}
