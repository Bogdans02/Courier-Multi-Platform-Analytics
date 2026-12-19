const columns = 'id, status, started_at, ended_at, distance_km, distance_source';
const eventColumns = `COALESCE((
  SELECT json_agg(json_build_object('platform', o.platform, 'clickedAt',
    to_char(o.clicked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'price', o.price::text, 'distanceKm', o.distance_km::text) ORDER BY o.id)
  FROM order_events o WHERE o.shift_id = shifts.id
), '[]'::json) AS order_events`;
const entryColumns = `COALESCE((
  SELECT json_agg(json_build_object('platform', e.platform, 'earningsGross', e.earnings_gross::text,
    'ordersCount', e.orders_count) ORDER BY e.id)
  FROM shift_platform_entries e WHERE e.shift_id = shifts.id
), '[]'::json) AS platform_entries`;
// Read the owner's current rate and round only after summing the whole shift.
const estimatedNetColumn = `(
  SELECT CASE WHEN shifts.status = 'completed' AND settings.net_profile IS NOT NULL
    AND settings.deduction_rate IS NOT NULL AND COUNT(e.id) > 0
    THEN ROUND(SUM(e.earnings_gross) * (1 - settings.deduction_rate), 2)::text END
  FROM user_settings settings
  LEFT JOIN shift_platform_entries e ON e.shift_id = shifts.id
  WHERE settings.user_id = shifts.user_id
  GROUP BY settings.net_profile, settings.deduction_rate
) AS estimated_net_earnings`;

export function createShiftRepository(pool) {
  return {
    async start(userId) {
      const { rows } = await pool.query(
        `INSERT INTO shifts (user_id, started_at) VALUES ($1, clock_timestamp()) RETURNING ${columns}`,
        [userId],
      );
      return rows[0];
    },
    async findActive(userId) {
      const { rows } = await pool.query(
        `SELECT ${columns}, ${entryColumns}, ${eventColumns} FROM shifts WHERE user_id = $1 AND status = 'active'`, [userId],
      );
      return rows[0];
    },
    // month = 'RRRR-MM' zwraca tylko zmiany rozpoczęte w tym miesiącu (czas polski), tak jak w Analizie.
    async list(userId, month = null) {
      const { rows } = await pool.query(
        `SELECT ${columns}, ${entryColumns}, ${estimatedNetColumn}, ${eventColumns} FROM shifts WHERE user_id = $1 AND status = 'completed'
           AND ($2::text IS NULL OR TO_CHAR(started_at AT TIME ZONE 'Europe/Warsaw', 'YYYY-MM') = $2)
         ORDER BY started_at DESC, id DESC`, [userId, month],
      );
      return rows;
    },
    async findById(userId, id) {
      const { rows } = await pool.query(
        `SELECT ${columns}, ${entryColumns}, ${estimatedNetColumn}, ${eventColumns} FROM shifts WHERE user_id = $1 AND id = $2`, [userId, id],
      );
      return rows[0];
    },
    async finish(userId, id) {
      const { rows } = await pool.query(
        `UPDATE shifts SET status = 'completed', ended_at = clock_timestamp(), updated_at = clock_timestamp()
         WHERE user_id = $1 AND id = $2 AND status = 'active' RETURNING ${columns}`, [userId, id],
      );
      return rows[0];
    },
    async update(userId, id, { startedAt, endedAt, distanceKm, distanceSource, platformEntries, orderEvents }) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const { rows: [shift] } = await client.query(
          `UPDATE shifts SET started_at = $3, ended_at = $4, distance_km = $5,
           distance_source = CASE WHEN $5::numeric IS NULL THEN NULL ELSE $6 END,
           updated_at = clock_timestamp()
           WHERE user_id = $1 AND id = $2 AND status = 'completed' RETURNING ${columns}`,
          [userId, id, startedAt, endedAt, distanceKm, distanceSource],
        );
        if (shift) {
          await client.query('DELETE FROM shift_platform_entries WHERE shift_id = $1', [id]);
          shift.platform_entries = [];
          for (const entry of platformEntries) {
            const { rows: [saved] } = await client.query(
              `INSERT INTO shift_platform_entries (shift_id, platform, earnings_gross, orders_count)
               VALUES ($1, $2, $3, $4)
               RETURNING platform, earnings_gross AS "earningsGross", orders_count AS "ordersCount"`,
              [id, entry.platform, entry.earningsGross, entry.ordersCount],
            );
            shift.platform_entries.push(saved);
          }
          // Omitted on ordinary edits; an explicit array replaces the full set.
          if (orderEvents !== undefined) {
            await client.query('DELETE FROM order_events WHERE shift_id = $1', [id]);
            for (const event of orderEvents) {
              await client.query(
                'INSERT INTO order_events (shift_id, platform, clicked_at, price, distance_km) VALUES ($1, $2, $3, $4, $5)',
                [id, event.platform, event.clickedAt, event.price, event.distanceKm]);
            }
          }
        }
        await client.query('COMMIT');
        return shift;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    },
    // Dodaje jedno zamówienie do aktywnej zmiany właściciela. Podzapytanie łączy właściciela
    // i status zmiany, więc bez aktywnej zmiany INSERT nic nie doda i zwracamy undefined.
    async createOrder(userId, { platform, price, distanceKm, clickedAt }) {
      const { rows } = await pool.query(
        `INSERT INTO order_events (shift_id, platform, clicked_at, price, distance_km)
         SELECT id, $2, COALESCE($5, clock_timestamp()), $3, $4
           FROM shifts WHERE user_id = $1 AND status = 'active'
         RETURNING platform,
           to_char(clicked_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "clickedAt",
           price::text AS price, distance_km::text AS "distanceKm"`,
        [userId, platform, price, distanceKm, clickedAt],
      );
      return rows[0];
    },
    async remove(userId, id) {
      const { rowCount } = await pool.query('DELETE FROM shifts WHERE user_id = $1 AND id = $2', [userId, id]);
      return rowCount > 0;
    },
  };
}
