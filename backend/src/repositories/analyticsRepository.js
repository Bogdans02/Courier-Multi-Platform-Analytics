export function createAnalyticsRepository(pool) {
  return {
    async availableRange(userId, asOf) {
      const { rows: [row] } = await pool.query(`
        SELECT TO_CHAR(LEAST(
          (SELECT MIN((started_at AT TIME ZONE 'Europe/Warsaw')::date) FROM shifts
            WHERE user_id = $1 AND status = 'completed' AND started_at <= $2::timestamptz
              AND ended_at <= $2::timestamptz),
          (SELECT MIN(expense_date) FROM expenses WHERE user_id = $1
            AND expense_date <= ($2::timestamptz AT TIME ZONE 'Europe/Warsaw')::date)
        ), 'YYYY-MM-DD') AS "earliestDate",
          TO_CHAR($2::timestamptz AT TIME ZONE 'Europe/Warsaw', 'YYYY-MM-DD') AS "currentDate"
      `, [userId, asOf]);
      return row;
    },
    async details(userId, from, to, platform, deductionRate = '0', selection = null) {
      const { rows: [row] } = await pool.query(`
        WITH period_shifts AS (
          SELECT s.id, s.started_at, s.ended_at, s.started_at AT TIME ZONE 'Europe/Warsaw' AS local_start,
            EXTRACT(EPOCH FROM (s.ended_at - s.started_at)) / 3600 AS hours
          FROM shifts s
          WHERE s.user_id = $1 AND s.status = 'completed'
            AND ($2::timestamptz IS NULL OR s.started_at >= $2) AND s.started_at <= $3
            AND ($6::timestamptz IS NULL OR s.started_at < $6)
            AND ($7::timestamptz IS NULL OR s.ended_at <= $7)
        ), period_entries AS (
          SELECT e.shift_id, e.platform, e.orders_count,
            e.earnings_gross * (1 - $5::numeric) AS earnings_gross
          FROM shift_platform_entries e JOIN period_shifts s ON s.id = e.shift_id
        ), shift_totals AS (
          -- Sum entries first, so a multi-platform shift contributes its hours only once.
          SELECT s.id, s.local_start, s.hours, SUM(e.earnings_gross) AS earnings,
            SUM(e.earnings_gross) FILTER (WHERE $4 = 'all' OR e.platform = $4) AS selected_earnings,
            SUM(e.orders_count) FILTER (WHERE $4 = 'all' OR e.platform = $4) AS selected_orders
          FROM period_shifts s JOIN period_entries e ON e.shift_id = s.id
          GROUP BY s.id, s.local_start, s.hours
        ), selected_shifts AS (
          SELECT id, local_start, hours, selected_earnings AS earnings, selected_orders AS orders
          FROM shift_totals WHERE selected_earnings IS NOT NULL
        ), weekday_totals AS (
          -- Best weekdays always use all platforms, independently of the details filter.
          SELECT EXTRACT(ISODOW FROM local_start)::integer AS key, COUNT(*)::integer AS count,
            SUM(hours) AS hours, ROUND(SUM(earnings) / NULLIF(SUM(hours), 0), 2) AS earnings_per_hour
          FROM shift_totals GROUP BY EXTRACT(ISODOW FROM local_start)
        ), grouped AS (
          SELECT 'trend' AS kind, TO_CHAR(local_start, 'YYYY-MM-DD') AS key,
            earnings, orders, hours FROM selected_shifts
          UNION ALL
          SELECT 'months', TO_CHAR(local_start, 'YYYY-MM'), earnings, orders, hours FROM selected_shifts
          UNION ALL
          SELECT 'weekdays', EXTRACT(ISODOW FROM local_start)::integer::text,
            earnings, orders, hours FROM selected_shifts
          UNION ALL
          SELECT 'startTimes', (EXTRACT(HOUR FROM local_start)::integer / 6)::text,
            earnings, orders, hours FROM selected_shifts
        ), group_totals AS (
          SELECT kind, key, COUNT(*)::integer AS count, SUM(earnings) AS earnings,
            SUM(orders) AS orders, SUM(hours) AS hours
          FROM grouped GROUP BY kind, key
        ), group_results AS (
          SELECT kind, key, JSONB_BUILD_OBJECT(
            'key', key, 'shiftCount', count, 'totalEarnings', ROUND(earnings, 2)::text,
            'totalOrders', orders, 'earningsPerOrder', ROUND(earnings / NULLIF(orders, 0), 2)::text,
            'earningsPerHour', CASE WHEN $4 = 'all' THEN ROUND(earnings / NULLIF(hours, 0), 2)::text END,
            'totalHours', CASE WHEN $4 = 'all' THEN hours END,
            'ordersPerHour', CASE WHEN $4 = 'all' THEN ROUND(orders / NULLIF(hours, 0), 2)::text END
          ) AS value FROM group_totals
        ), platform_totals AS (
          -- Platform comparison always uses all entries in the selected period.
          SELECT platform, COUNT(*)::integer AS count, SUM(earnings_gross) AS earnings,
            SUM(orders_count) AS orders FROM period_entries GROUP BY platform
        ), platform_results AS (
          SELECT platform, JSONB_BUILD_OBJECT(
            'platform', platform, 'shiftCount', count, 'totalEarnings', ROUND(earnings, 2)::text,
            'totalOrders', orders, 'earningsPerOrder', ROUND(earnings / NULLIF(orders, 0), 2)::text,
            'earningsShare', ROUND(100 * earnings / NULLIF(SUM(earnings) OVER (), 0), 2)::text,
            'ordersShare', ROUND(100 * orders / NULLIF(SUM(orders) OVER (), 0), 2)::text
          ) AS value FROM platform_totals
        )
        SELECT (SELECT COUNT(*)::integer FROM selected_shifts) AS "shiftCount",
          (SELECT COUNT(*)::integer FROM period_shifts s WHERE NOT EXISTS
            (SELECT 1 FROM period_entries e WHERE e.shift_id = s.id)) AS "incompleteShiftCount",
          COALESCE((SELECT JSONB_AGG(value ORDER BY key) FROM group_results WHERE kind = 'trend'), '[]') AS trend,
          COALESCE((SELECT JSONB_AGG(value ORDER BY key) FROM group_results WHERE kind = 'months'), '[]') AS months,
          COALESCE((SELECT JSONB_AGG(value ORDER BY key) FROM group_results WHERE kind = 'weekdays'), '[]') AS weekdays,
          COALESCE((SELECT JSONB_AGG(value ORDER BY key) FROM group_results WHERE kind = 'startTimes'), '[]') AS "startTimes",
          COALESCE((SELECT JSONB_AGG(JSONB_BUILD_OBJECT(
            'key', key::text, 'shiftCount', count, 'totalHours', hours, 'earningsPerHour', earnings_per_hour::text
          ) ORDER BY earnings_per_hour DESC NULLS LAST, key) FROM weekday_totals), '[]') AS "rankingWeekdays",
          -- Events are attached to the same global start cohort, never joined to
          -- platform entries. Exact integer microseconds preserve timestamp bounds.
          COALESCE((SELECT JSONB_AGG(JSONB_BUILD_OBJECT(
            'id', s.id,
            'startedAtUs', (EXTRACT(EPOCH FROM s.started_at) * 1000000)::bigint::text,
            'endedAtUs', (EXTRACT(EPOCH FROM s.ended_at) * 1000000)::bigint::text,
            'events', COALESCE((SELECT JSONB_AGG(JSONB_BUILD_OBJECT(
              'platform', o.platform, 'clickedAtUs', (EXTRACT(EPOCH FROM o.clicked_at) * 1000000)::bigint::text
            ) ORDER BY o.id) FROM order_events o WHERE o.shift_id = s.id), '[]')
          )) FROM period_shifts s WHERE s.ended_at <= COALESCE($7::timestamptz, $3::timestamptz)
            AND EXISTS (SELECT 1 FROM period_entries e WHERE e.shift_id = s.id)), '[]') AS "hourlyShifts",
          COALESCE((SELECT JSONB_AGG(value ORDER BY platform) FROM platform_results), '[]') AS platforms
      `, [userId, from, to, platform, deductionRate, selection?.endExclusive ?? null, selection?.asOf ?? null]);
      return row;
    },
    // Statystyka z pojedynczych zamówień (order_events z ceną/km). Wszystko brutto, bez podatku i paliwa.
    // Bierzemy zamówienia tylko z zakończonych zmian właściciela w tym okresie — te same granice co details.
    async orders(userId, from, to, selection = null) {
      const { rows: [row] } = await pool.query(`
        WITH period_orders AS (
          SELECT o.platform, o.price, o.distance_km,
            -- Godzina i dzień komórki liczone w czasie warszawskim z chwili kliknięcia.
            EXTRACT(ISODOW FROM o.clicked_at AT TIME ZONE 'Europe/Warsaw')::integer AS weekday,
            EXTRACT(HOUR FROM o.clicked_at AT TIME ZONE 'Europe/Warsaw')::integer AS hour
          FROM order_events o JOIN shifts s ON s.id = o.shift_id
          WHERE s.user_id = $1 AND s.status = 'completed'
            AND ($2::timestamptz IS NULL OR s.started_at >= $2) AND s.started_at <= $3
            AND ($4::timestamptz IS NULL OR s.started_at < $4)
            AND ($5::timestamptz IS NULL OR s.ended_at <= $5)
        ), platform_results AS (
          SELECT platform, JSONB_BUILD_OBJECT(
            'platform', platform,
            'orderCount', COUNT(*)::integer,
            'pricedOrderCount', COUNT(*) FILTER (WHERE price IS NOT NULL)::integer,
            'averageOrderPrice', ROUND(AVG(price) FILTER (WHERE price IS NOT NULL), 2)::text,
            -- Tylko zamówienia, które mają i cenę, i dodatni dystans.
            'offerEarningsPerKm', ROUND(
              SUM(price) FILTER (WHERE price IS NOT NULL AND distance_km > 0)
              / NULLIF(SUM(distance_km) FILTER (WHERE price IS NOT NULL AND distance_km > 0), 0), 2)::text,
            'offerEarningsPerKmOrderCount',
              COUNT(*) FILTER (WHERE price IS NOT NULL AND distance_km > 0)::integer
          ) AS value FROM period_orders GROUP BY platform
        ), heatmap AS (
          SELECT JSONB_BUILD_OBJECT(
            'weekday', weekday, 'hour', hour,
            'orderCount', COUNT(*)::integer,
            'pricedOrderCount', COUNT(*) FILTER (WHERE price IS NOT NULL)::integer,
            'averageOrderPrice', ROUND(AVG(price) FILTER (WHERE price IS NOT NULL), 2)::text
          ) AS value FROM period_orders GROUP BY weekday, hour
        )
        SELECT
          (SELECT COUNT(*)::integer FROM period_orders) AS "orderCount",
          (SELECT COUNT(*) FILTER (WHERE price IS NOT NULL)::integer FROM period_orders) AS "pricedOrderCount",
          (SELECT ROUND(AVG(price) FILTER (WHERE price IS NOT NULL), 2)::text FROM period_orders) AS "averageOrderPrice",
          (SELECT ROUND(
            SUM(price) FILTER (WHERE price IS NOT NULL AND distance_km > 0)
            / NULLIF(SUM(distance_km) FILTER (WHERE price IS NOT NULL AND distance_km > 0), 0), 2)::text
            FROM period_orders) AS "offerEarningsPerKm",
          (SELECT COUNT(*) FILTER (WHERE price IS NOT NULL AND distance_km > 0)::integer FROM period_orders)
            AS "offerEarningsPerKmOrderCount",
          COALESCE((SELECT JSONB_AGG(value ORDER BY platform) FROM platform_results), '[]') AS platforms,
          COALESCE((SELECT JSONB_AGG(value ORDER BY (value->>'weekday')::int, (value->>'hour')::int) FROM heatmap), '[]')
            AS "valueHeatmap"
      `, [userId, from, to, selection?.endExclusive ?? null, selection?.asOf ?? null]);
      return row;
    },
    async hourlyGroups(groups, eventPlatform) {
      const { rows: [row] } = await pool.query(`
        WITH buckets AS (
          SELECT key, label, "registeredOrders" AS orders, "workMicroseconds"::numeric AS micros
          FROM JSONB_TO_RECORDSET($1::jsonb) AS b(key text, label text, "registeredOrders" integer, "workMicroseconds" text)
        ), results AS (
          SELECT key, CASE WHEN $2 = 'all' THEN ROUND(orders * 3600000000::numeric / NULLIF(micros, 0), 2) END AS rate,
            JSONB_BUILD_OBJECT('key', key, 'label', label,
              'status', CASE WHEN micros > 0 THEN 'available' ELSE 'no_data' END,
              'registeredOrders', CASE WHEN micros > 0 THEN orders END,
              'workHours', CASE WHEN $2 = 'all' THEN micros / 3600000000::numeric END,
              'registeredOrdersPerHour', CASE WHEN $2 = 'all'
                THEN ROUND(orders * 3600000000::numeric / NULLIF(micros, 0), 2)::text END) AS value
          FROM buckets
        )
        SELECT JSONB_AGG(value ORDER BY key::integer) AS groups, MAX(rate)::text AS "bestRate" FROM results
      `, [JSON.stringify(groups), eventPlatform]);
      return row;
    },
    async summary(userId, from, to, deductionRate = '0', fuel = {}, selection = null, previousWindow = null) {
      // Koszt paliwa zmiany = km × (spalanie/100) × cena. Brak ustawień transportu → 0 (nie błąd).
      const fuelLitersPerKm = fuel.fuelPer100km == null ? null : String(Number(fuel.fuelPer100km) / 100);
      const fuelPrice = fuel.fuelPricePerL ?? null;
      // The current selection decides whether this is a partial comparison, even
      // when the shorter previous month was saturated to its full calendar end.
      const previousEndedCutoff = selection?.isPartial ? previousWindow?.observationCutoff : selection?.asOf;
      const { rows: [row] } = await pool.query(`
        WITH windows AS (
          SELECT 'current' AS key, $2::timestamptz AS start, $3::timestamptz AS cutoff,
            $5::timestamptz AS end_exclusive, $6::timestamptz AS ended_cutoff
          UNION ALL
          SELECT 'previous', $7::timestamptz, $8::timestamptz, $9::timestamptz, $10::timestamptz
          WHERE $7::timestamptz IS NOT NULL
        ), shift_totals AS (
          SELECT w.key, s.distance_km, EXTRACT(EPOCH FROM (s.ended_at - s.started_at)) / 3600 AS hours,
            entries.earnings AS gross, entries.earnings * (1 - $4::numeric) AS earnings, entries.orders,
            -- Koszt paliwa tylko gdy jest dystans i ustawienia transportu; inaczej 0.
            COALESCE(s.distance_km * $11::numeric * $12::numeric, 0) AS fuel_cost
          FROM windows w JOIN shifts s ON s.user_id = $1 AND s.status = 'completed'
            AND (w.start IS NULL OR s.started_at >= w.start) AND s.started_at <= w.cutoff
            AND (w.end_exclusive IS NULL OR s.started_at < w.end_exclusive)
            AND (w.ended_cutoff IS NULL OR s.ended_at <= w.ended_cutoff)
          LEFT JOIN (
            SELECT e.shift_id, SUM(e.earnings_gross) AS earnings, SUM(e.orders_count) AS orders
            FROM shift_platform_entries e GROUP BY e.shift_id
          ) entries ON entries.shift_id = s.id
        ), totals AS (
          SELECT w.key, COUNT(*) FILTER (WHERE earnings IS NOT NULL)::integer AS shift_count,
            COUNT(*) FILTER (WHERE s.key IS NOT NULL AND earnings IS NULL)::integer AS incomplete_shift_count,
            COUNT(*) FILTER (WHERE earnings IS NOT NULL AND distance_km IS NOT NULL)::integer AS distance_shift_count,
            COALESCE(SUM(gross), 0) AS gross,
            COALESCE(SUM(earnings), 0) AS earnings,
            COALESCE(SUM(orders), 0) AS orders,
            COALESCE(SUM(hours) FILTER (WHERE earnings IS NOT NULL), 0) AS hours,
            COALESCE(SUM(distance_km) FILTER (WHERE earnings IS NOT NULL), 0) AS distance,
            COALESCE(SUM(earnings) FILTER (WHERE distance_km IS NOT NULL), 0) AS distance_earnings,
            COALESCE(SUM(fuel_cost) FILTER (WHERE earnings IS NOT NULL), 0) AS fuel_cost
          FROM windows w LEFT JOIN shift_totals s ON s.key = w.key GROUP BY w.key
        ), metric_values AS (
          -- Keep unrounded NUMERIC values until the final percentage. The distance
          -- numerator and denominator come from the same existing subset.
          SELECT t.key AS window_key, m.* FROM totals t CROSS JOIN LATERAL (VALUES
            ('totalEarnings', earnings, shift_count, 2),
            ('totalHours', hours, shift_count, NULL::integer),
            ('totalOrders', orders, shift_count, 0),
            ('earningsPerHour', earnings / NULLIF(hours, 0), shift_count, 2),
            ('earningsPerKm', distance_earnings / NULLIF(distance, 0), distance_shift_count, 2),
            ('ordersPerHour', orders / NULLIF(hours, 0), shift_count, 2)
          ) m(metric, value, observations, decimals)
        ), comparison_values AS (
          SELECT c.metric, p.value AS previous_value, p.decimals,
            CASE
              WHEN c.observations = 0 THEN 'no_current_observations'
              WHEN p.observations = 0 THEN 'no_previous_observations'
              WHEN c.value IS NULL OR p.value IS NULL THEN 'undefined_metric'
              WHEN p.value = 0 THEN 'previous_zero'
            END AS reason,
            CASE WHEN c.observations > 0 AND p.observations > 0 AND p.value > 0
              THEN ROUND((c.value - p.value) / p.value * 100, 1)::text END AS change_percent
          FROM metric_values c JOIN metric_values p ON p.metric = c.metric AND p.window_key = 'previous'
          WHERE c.window_key = 'current'
        ), expense_totals AS (
          -- "other" pomija kategorię paliwa: paliwo liczymy automatycznie z km, więc
          -- ręczny wydatek na paliwo nie może odjąć się drugi raz w waterfall "na rękę".
          SELECT COUNT(*)::integer AS count, COALESCE(SUM(amount), 0) AS amount,
            COALESCE(SUM(amount) FILTER (WHERE category <> 'fuel'), 0) AS other_amount FROM expenses
          WHERE user_id = $1
            AND ($2::timestamptz IS NULL OR expense_date >= ($2 AT TIME ZONE 'Europe/Warsaw')::date)
            AND expense_date <= ($3::timestamptz AT TIME ZONE 'Europe/Warsaw')::date
            AND ($5::timestamptz IS NULL OR expense_date < ($5 AT TIME ZONE 'Europe/Warsaw')::date)
        )
        SELECT shift_count AS "shiftCount", incomplete_shift_count AS "incompleteShiftCount",
          expense_totals.count AS "expenseCount", ROUND(expense_totals.amount, 2)::text AS "totalExpenses",
          ROUND(expense_totals.other_amount, 2)::text AS "otherExpenses",
          distance_shift_count AS "distanceShiftCount",
          ROUND(earnings, 2)::text AS "totalEarnings", orders::text AS "totalOrders",
          ROUND(gross, 2)::text AS "grossEarnings",
          ROUND(fuel_cost, 2)::text AS "fuelCost",
          ROUND(earnings - fuel_cost - expense_totals.other_amount, 2)::text AS "takeHome",
          hours::text AS "totalHours", ROUND(distance, 2)::text AS "totalDistance",
          ROUND(earnings / NULLIF(shift_count, 0), 2)::text AS "earningsPerShift",
          ROUND(earnings / NULLIF(hours, 0), 2)::text AS "earningsPerHour",
          ROUND(distance_earnings / NULLIF(distance, 0), 2)::text AS "earningsPerKm",
          ROUND(orders / NULLIF(hours, 0), 2)::text AS "ordersPerHour",
          ROUND(earnings / NULLIF(orders, 0), 2)::text AS "earningsPerOrder",
          (SELECT JSONB_BUILD_OBJECT(
            'previousShiftCount', p.shift_count, 'previousDistanceShiftCount', p.distance_shift_count,
            'metrics', (SELECT JSONB_OBJECT_AGG(metric, JSONB_BUILD_OBJECT(
              'previousValue', CASE WHEN metric = 'totalOrders' THEN TO_JSONB(previous_value::bigint)
                WHEN decimals IS NULL THEN TO_JSONB(previous_value)
                ELSE TO_JSONB(ROUND(previous_value, decimals)::text) END,
              'changePercent', change_percent, 'reason', reason)) FROM comparison_values)
          ) FROM totals p WHERE p.key = 'previous') AS comparison
        FROM totals CROSS JOIN expense_totals WHERE totals.key = 'current'
      `, [userId, from, to, deductionRate, selection?.endExclusive ?? null,
        selection?.asOf ?? null, previousWindow?.start ?? null,
        previousWindow?.observationCutoff ?? null, previousWindow?.endExclusive ?? null,
        previousEndedCutoff ?? null, fuelLitersPerKm, fuelPrice]);
      return row;
    },
  };
}
