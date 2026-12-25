import { randomBytes } from 'node:crypto';
import { Client } from '../models/client.model.js';
import { User } from '../models/user.model.js';
import { registerUser } from '../services/auth.service.js';

export const createClient = async (req, res, next) => {
  try {
    const { name, email, company, address, phone, createLogin } = req.body;
    const freelancerId = req.user._id;

    if (!name || !email) {
      return res.status(400).json({ message: 'Name and email are required' });
    }

    // Check if client email already exists for this freelancer
    const existing = await Client.findOne({ freelancer: freelancerId, email });
    if (existing) {
      return res.status(409).json({ message: 'A client with this email already exists' });
    }

    let clientUserId = null;
    let tempPassword = null;

    if (createLogin) {
      // Check if a user with this email already exists
      let user = await User.findOne({ email });
      if (user) {
        if (user.role !== 'CLIENT') {
          return res.status(400).json({ message: 'Email is already in use by a non-client user' });
        }
        clientUserId = user._id;
      } else {
        // Create new client user
        tempPassword = randomBytes(12).toString('base64url');
        user = await registerUser({
          name,
          email,
          password: tempPassword,
          role: 'CLIENT',
        });
        clientUserId = user._id;
      }
    }

    const client = new Client({
      freelancer: freelancerId,
      user: clientUserId,
      name,
      email,
      company,
      address,
      phone,
    });

    await client.save();

    res.status(201).json({
      message: 'Client created successfully',
      client,
      tempPassword, // Show only once to freelancer
    });
  } catch (error) {
    next(error);
  }
};

export const getClients = async (req, res, next) => {
  try {
    const clients = await Client.find({
      freelancer: req.user._id,
      archived: req.query.archived === 'true',
    }).sort({ name: 1 });

    res.json({ clients });
  } catch (error) {
    next(error);
  }
};

export const getClientById = async (req, res, next) => {
  try {
    const client = await Client.findOne({
      _id: req.params.id,
      freelancer: req.user._id,
    });

    if (!client) {
      return res.status(404).json({ message: 'Client not found' });
    }

    res.json({ client });
  } catch (error) {
    next(error);
  }
};

export const updateClient = async (req, res, next) => {
  try {
    const { name, email, company, address, phone } = req.body;

    const client = await Client.findOneAndUpdate(
      { _id: req.params.id, freelancer: req.user._id },
      { name, email, company, address, phone },
      { new: true, runValidators: true }
    );

    if (!client) {
      return res.status(404).json({ message: 'Client not found' });
    }

    res.json({ message: 'Client updated successfully', client });
  } catch (error) {
    next(error);
  }
};

export const archiveClient = async (req, res, next) => {
  try {
    const { archived } = req.body;

    const client = await Client.findOneAndUpdate(
      { _id: req.params.id, freelancer: req.user._id },
      { archived: archived !== false },
      { new: true }
    );

    if (!client) {
      return res.status(404).json({ message: 'Client not found' });
    }

    res.json({
      message: client.archived ? 'Client archived' : 'Client unarchived',
      client,
    });
  } catch (error) {
    next(error);
  }
};