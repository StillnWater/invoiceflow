import { Client } from '../models/client.model.js';
import { getClientStatement } from '../services/ledger.service.js';
import { parsePagination } from '../utils/validation.js';

export const getClientStatementController = async (req, res, next) => {
  try {
    const { startDate, endDate } = req.query;
    const { page, limit } = parsePagination(req.query);

    const client = await Client.findOne({
      _id: req.params.id,
      freelancer: req.user._id,
    });

    if (!client) {
      return res.status(404).json({ message: 'Client not found' });
    }

    const statement = await getClientStatement(
      client._id,
      { startDate, endDate, page, limit, currency: req.currency, freelancer: req.user._id }
    );

    res.json({
      client: {
        id: client._id,
        name: client.name,
        email: client.email,
      },
      ...statement,
    });
  } catch (error) {
    next(error);
  }
};