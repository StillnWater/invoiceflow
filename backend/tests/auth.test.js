import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import mongoose from 'mongoose';
import request from 'supertest';
import bcrypt from 'bcryptjs';

// Set env before importing app
process.env.MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/invoiceflow_test';
process.env.JWT_SECRET = 'test_secret';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.NODE_ENV = 'test';

const { default: app } = await import('../src/app.js');
const { User } = await import('../src/models/user.model.js');

describe('Auth API', () => {
  let server;
  let testUser;

  before(async () => {
    // Connect to test database
    await mongoose.connect(process.env.MONGO_URI);
    await mongoose.connection.dropDatabase();

    // Create test user
    const passwordHash = await bcrypt.hash('password123', 10);
    testUser = new User({
      name: 'Test User',
      email: 'test@example.com',
      passwordHash,
      role: 'FREELANCER',
    });
    await testUser.save();
  });

  after(async () => {
    await User.deleteMany({});
    await mongoose.connection.close();
  });

  describe('POST /api/auth/register', () => {
    it('should register a new user', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'New User',
          email: 'newuser@example.com',
          password: 'password123',
          role: 'FREELANCER',
        })
        .expect(201);

      assert.strictEqual(res.body.message, 'User registered successfully');
      assert.strictEqual(res.body.user.email, 'newuser@example.com');
      assert.strictEqual(res.body.user.role, 'FREELANCER');
      assert.strictEqual(res.body.user.passwordHash, undefined);
    });

    it('should reject registration with invalid role', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Bad User',
          email: 'bad@example.com',
          password: 'password123',
          role: 'SUPERADMIN',
        })
        .expect(400);

      assert.strictEqual(res.body.message, 'Role must be FREELANCER or CLIENT');
    });

    it('should reject duplicate email', async () => {
      await request(app)
        .post('/api/auth/register')
        .send({
          name: 'Another User',
          email: 'test@example.com',
          password: 'password123',
          role: 'FREELANCER',
        })
        .expect(409);
    });
  });

  describe('POST /api/auth/login', () => {
    it('should login with valid credentials', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'test@example.com',
          password: 'password123',
        })
        .expect(200);

      assert.strictEqual(res.body.message, 'Login successful');
      assert.strictEqual(res.body.user.email, 'test@example.com');
      assert.strictEqual(res.headers['set-cookie'][0].startsWith('token='), true);
    });

    it('should reject login with wrong password', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'test@example.com',
          password: 'wrongpassword',
        })
        .expect(401);

      assert.strictEqual(res.body.message, 'Invalid credentials');
    });

    it('should reject login with non-existent email', async () => {
      const res = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'nonexistent@example.com',
          password: 'password123',
        })
        .expect(401);

      assert.strictEqual(res.body.message, 'Invalid credentials');
    });
  });

  describe('GET /api/auth/me', () => {
    it('should return current user when authenticated', async () => {
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'test@example.com',
          password: 'password123',
        });

      const token = loginRes.headers['set-cookie'][0].split(';')[0].split('=')[1];

      const res = await request(app)
        .get('/api/auth/me')
        .set('Cookie', `token=${token}`)
        .expect(200);

      assert.strictEqual(res.body.user.email, 'test@example.com');
    });

    it('should reject request without token', async () => {
      const res = await request(app)
        .get('/api/auth/me')
        .expect(401);

      assert.strictEqual(res.body.message, 'Authentication required');
    });
  });

  describe('POST /api/auth/logout', () => {
    it('should clear the token cookie', async () => {
      const loginRes = await request(app)
        .post('/api/auth/login')
        .send({
          email: 'test@example.com',
          password: 'password123',
        });

      const token = loginRes.headers['set-cookie'][0].split(';')[0].split('=')[1];

      const res = await request(app)
        .post('/api/auth/logout')
        .set('Cookie', `token=${token}`)
        .expect(200);

      assert.strictEqual(res.body.message, 'Logged out successfully');
    });
  });
});