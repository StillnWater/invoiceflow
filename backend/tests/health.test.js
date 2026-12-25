import { it } from 'node:test';
import request from 'supertest';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

const { default: app } = await import('../src/app.js');
it('reports unavailable health when MongoDB is disconnected', async () => {
  assert.equal(mongoose.connection.readyState, 0);
  const result = await request(app).get('/health').expect(503);
  assert.equal(result.body.db, 'disconnected');
});
