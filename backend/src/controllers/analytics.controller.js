import { getAnalyticsSummary } from '../services/analytics.service.js';

export const getAnalytics = async (req, res, next) => {
  try {
    const months = req.query.months ? Number(req.query.months) : 6;
    const data = await getAnalyticsSummary(req.user._id, { months });
    res.json(data);
  } catch (error) {
    next(error);
  }
};