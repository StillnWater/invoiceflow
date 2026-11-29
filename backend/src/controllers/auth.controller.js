import bcrypt from 'bcryptjs';
import { registerUser, loginUser, generateToken } from '../services/auth.service.js';
import { User } from '../models/user.model.js';

export const register = async (req, res, next) => {
  try {
    const { name, email, password, role } = req.body;

    if (!name || !email || !password || !role) {
      return res.status(400).json({ message: 'All fields are required' });
    }

    if (!['FREELANCER', 'CLIENT'].includes(role)) {
      return res.status(400).json({ message: 'Role must be FREELANCER or CLIENT' });
    }

    const user = await registerUser({ name, email, password, role });

    res.status(201).json({
      message: 'User registered successfully',
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    if (error.message.includes('already exists')) {
      return res.status(409).json({ message: 'Email already registered' });
    }
    next(error);
  }
};

export const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const user = await loginUser(email, password);

    const token = generateToken(user);

    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 1000 * 60 * 60 * 24 * 3, // 3 days
    });

    res.json({
      message: 'Login successful',
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    });
  } catch (error) {
    const status = error.message === 'Account is suspended' ? 401 : 401;
    res.status(status).json({ message: error.message });
  }
};

export const logout = (req, res) => {
  res.clearCookie('token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
  });
  res.json({ message: 'Logged out successfully' });
};

export const getMe = (req, res) => {
  res.json({ user: req.user });
};

export const logoutAll = async (req, res) => {
  const user = req.user;
  user.tokenVersion += 1;
  await user.save();

  res.clearCookie('token');
  res.json({ message: 'All sessions revoked' });
};

export const changePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.body;

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ message: 'Current and new password required' });
  }

  const isMatch = await bcrypt.compare(currentPassword, req.user.passwordHash);
  if (!isMatch) {
    return res.status(400).json({ message: 'Current password is incorrect' });
  }

  req.user.passwordHash = await bcrypt.hash(newPassword, 10);
  await req.user.save();

  res.json({ message: 'Password changed successfully' });
};