import { it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { User } from '../src/models/user.model.js';
import { Client } from '../src/models/client.model.js';
import { Audit } from '../src/models/workspace.model.js';
import { draft } from '../src/services/drafting.js';

Object.assign(process.env, { JWT_SECRET: 'test', NODE_ENV: 'test', OLLAMA_MODEL: '' });
const { default: app } = await import('../src/app.js');
let alice, bob, admin, client;
async function account(name, role = 'FREELANCER') {
  const email = name + '@example.test';
  const user = await User.create({ name, email, passwordHash: 'test', role });
  const token = jwt.sign({ userId: user.id, role, tokenVersion: 0 }, process.env.JWT_SECRET);
  return { id: user.id, email, call(method, path, workspace) {
    const req = request(app)[method]('/api' + path).set('Cookie', 'token=' + token);
    if (workspace) req.set('X-Workspace', workspace.id);
    return req;
  } };
}
before(async () => {
  await mongoose.connect(process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/invoiceflow_test');
  await mongoose.connection.dropDatabase();
  alice = await account('alice');
  bob = await account('bob');
  admin = await account('admin','ADMIN');
  client = await Client.create({ freelancer: alice.id, name: 'Studio', email: 'studio@example.test' });
});
after(async () => { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); });

it('isolates team data and enforces grants, independent preferences and revocation', async () => {
  const set = grants => alice.call('put','/workspace/members').send({ email: bob.email, grants }).expect(204);
  await bob.call('get','/clients',alice).expect(403);
  await set([]);
  const shared = (method,path) => bob.call(method,path,alice);
  assert.equal((await shared('get','/clients')).body.clients.length, 1);
  assert.equal((await bob.call('get','/workspace/search?q=studio')).body.length, 0);
  assert.equal((await shared('get','/workspace/search?q=studio')).body[0].label, 'Studio');
  await shared('put','/workspace/members').send({ email: bob.email, grants: ['payments'] }).expect(403);
  await shared('put','/workspace/business').send({}).expect(403);
  await shared('post','/invoices').send({}).expect(403);
  await shared('post','/finance/expenses').send({}).expect(403);
  await shared('patch','/workspace/preferences').send({ hidden: ['metrics'] }).expect(204);
  assert.deepEqual((await shared('get','/workspace')).body.hidden, ['metrics']);
  assert.deepEqual((await alice.call('get','/workspace')).body.hidden, []);
  assert.equal((await shared('get','/auth/me')).body.user._id,bob.id);
  await set(['billing']);
  await shared('post','/clients').send({}).expect(403);
  const business = { name:'Acme', address:'Goa', phone:'123', terms:'Net 30', currency:'USD', days:30 };
  await alice.call('put','/workspace/business').send(business).expect(200);
  const { body: { invoice } } = await shared('post','/invoices').send({ clientId:client.id, dueDate:'2030-01-01',
    items: [{ description:'Web design', quantity:1, unitPrice:10 }] }).expect(201);
  assert.equal(invoice.freelancer,alice.id);
  assert.equal(invoice.seller.name,'Acme');
  await shared('post','/invoices/' + invoice._id + '/payments').send({}).expect(403);
  await set(['payments']);
  await shared('delete','/invoices/' + invoice._id).expect(403);
  await shared('post','/invoices/' + invoice._id + '/payments').send({}).expect(400);
  await bob.call('get','/workspace/audit').expect(403);
  const team = (await alice.call('get','/workspace')).body.members[0];
  await alice.call('delete','/workspace/members/' + team._id).expect(204);
  await shared('get','/clients').expect(403);
  assert.equal((await bob.call('get','/invoices')).body.total,0);
  assert.ok(await Audit.exists({ actor:bob.id, owner:alice.id, path:'/api/invoices', status:201 }));
  await admin.call('get','/workspace/audit').expect(200);
});

it('persists read state and keeps suggestions workspace-specific', async () => {
  const { body: { invoices } } = await alice.call('get','/invoices');
  await alice.call('post','/invoices/' + invoices[0]._id + '/send').expect(200);
  const events = await alice.call('get','/workspace/notifications').expect(200);
  assert.equal(events.body[0].read,false);
  await alice.call('patch','/workspace/preferences').send({ read:[events.body[0].id] }).expect(204);
  assert.equal((await alice.call('get','/workspace/notifications')).body[0].read,true);
  assert.deepEqual((await bob.call('get','/workspace/notifications')).body,[]);
  assert.equal((await draft(alice.id,{ kind:'item', input:'design' })).suggestions[0], 'Web design');
  assert.equal((await draft(bob.id,{ kind:'item', input:'design' })).source, 'Template');
});

it('requests a local draft without sending a message', async t => {
  process.env.OLLAMA_MODEL = 'test';
  t.mock.method(globalThis,'fetch', async (url, opts) => {
    assert.ok(url.startsWith('http://127.0.0.1:11434/'));
    assert.equal(JSON.parse(opts.body).model,'test');
    return Response.json({ response:'Please review your payment.' });
  });
  const res = await alice.call('post','/workspace/draft').send({ kind:'reminder', input:'Sample' }).expect(200);
  assert.equal(res.body.source,'Local AI');
});
