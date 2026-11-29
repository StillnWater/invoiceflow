import { Client } from '../models/client.model.js';
import { getClientStatement } from '../services/ledger.service.js';

export const getClientStatementController = async (req, res, next) => {
  try {
    const { startDate, endDate, page = 1, limit = 20 } = req.query;

    const client = await Client.findOne({
      _id: req.params.id,
      freelancer: req.user._id,
    });

    if (!client) {
      return res.status(404).json({ message: 'Client not found' });
    }

    const statement = await getClientStatement(
      client._id,
      { startDate, endDate, page: Number(page), limit: Number(limit) }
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