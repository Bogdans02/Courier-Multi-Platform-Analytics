-- Rozszerzamy pojedyncze zamówienie o cenę i dystans. Obie kolumny są opcjonalne:
-- stare kliknięcia "+1" ich nie mają, a ręczne dodanie może być bez kilometrów.
ALTER TABLE order_events
    ADD COLUMN price NUMERIC(10,2)
        CHECK (price IS NULL OR (price >= 0 AND price <> 'NaN'::numeric)),
    ADD COLUMN distance_km NUMERIC(10,2)
        CHECK (distance_km IS NULL OR (distance_km >= 0 AND distance_km <> 'NaN'::numeric));
