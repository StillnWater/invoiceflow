import { getAnalyticsSummary } from '../services/analytics.service.js';
import { parsePositiveInteger } from '../utils/validation.js';

export const getAnalytics = async (req, res, next) => {
  try {
    const months = parsePositiveInteger(req.query.months ?? 6, 'months', 36);
    const data = await getAnalyticsSummary(req.user._id, { months, currency: req.currency });
    res.json(data);
  } catch (error) {
    next(error);
  }
};