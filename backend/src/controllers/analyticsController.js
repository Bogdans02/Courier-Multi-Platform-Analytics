export function createAnalyticsController(analytics) {
  return {
    async summary(req, res) {
      res.json({ summary: await analytics.summary(req.user.id, req.query.period, req.query.mode, req.query) });
    },
    async details(req, res) {
      res.json({ details: await analytics.details(req.user.id, req.query.period, req.query.platform, req.query.mode, req.query) });
    },
    async orders(req, res) {
      res.json({ orders: await analytics.orders(req.user.id, req.query.period, req.query) });
    },
  };
}
