import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { User } from '../models/user.model.js';

export const hashPassword = async (password) => {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(password, salt);
};

export const comparePassword = async (password, passwordHash) => {
  return bcrypt.compare(password, passwordHash);
};

export const generateToken = (user) => {
  const payload = {
    userId: user._id,
    role: user.role,
    tokenVersion: user.tokenVersion,
  };
  return jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || '3d',
  });
};

export const registerUser = async ({ name, email, password, role }) => {
  if (typeof email !== 'string' || typeof password !== 'string' || typeof name !== 'string' ||
      !email.trim() || !name.trim() || password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
    throw Object.assign(new Error('Valid name, email and password of 8–72 bytes are required'), { status: 400 });
  }
  const canonicalEmail = email.trim().toLowerCase();
  if (await User.exists({ email: canonicalEmail })) throw new Error('Email already exists');
  const passwordHash = await hashPassword(password);
  const user = new User({ name, email: canonicalEmail, passwordHash, role });
  await user.save();
  return user;
};

export const loginUser = async (email, password) => {
  if (typeof email !== 'string' || typeof password !== 'string') throw new Error('Invalid credentials');
  const user = await User.findOne({ email: email.trim().toLowerCase() });
  if (!user) {
    throw new Error('Invalid credentials');
  }

  const isMatch = await comparePassword(password, user.passwordHash);
  if (!isMatch) {
    throw new Error('Invalid credentials');
  }

  if (user.status === 'SUSPENDED') {
    throw new Error('Account is suspended');
  }

  return user;
};