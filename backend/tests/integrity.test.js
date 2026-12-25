import { describe, it, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import bcrypt from 'bcryptjs';

process.env.MONGO_URI = process.env.TEST_MONGO_URI || 'mongodb://127.0.0.1:27017/invoiceflow_test';
process.env.JWT_SECRET = 'synthetic-audit-secret';
process.env.CORS_ORIGIN = 'http://localhost:5173';
process.env.NODE_ENV = 'test';
process.env.RATE_LIMIT_MAX = '1000';
delete process.env.EMAIL_USER;
delete process.env.EMAIL_PASS;

const { default: app } = await import('../src/app.js');
const { User } = await import('../src/models/user.model.js');
const { Client } = await import('../src/models/client.model.js');
const { Invoice } = await import('../src/models/invoice.model.js');
const { Payment } = await import('../src/models/payment.model.js');
const { LedgerEntry } = await import('../src/models/ledger.model.js');
const { getInvoiceBalance } = await import('../src/services/ledger.service.js');
const { default: jwt } = await import('jsonwebtoken');

describe('Invoice and account integrity regression tests', () => {
  let a,b,ca,cb,ta,tb;
  const token = user => jwt.sign({ userId:user._id, role:user.role, tokenVersion:0 }, process.env.JWT_SECRET);
  const post = (url,t,body={}) => request(app).post(url).set('Cookie','token='+t).send(body);
  const put = (url,t,body={}) => request(app).put(url).set('Cookie','token='+t).send(body);
  const get = (url,t) => request(app).get(url).set('Cookie','token='+t);
  const make = async(t,c,extra={}) => (await post('/api/invoices',t,{clientId:c.id,items:[{description:'Synthetic line',quantity:1,unitPrice:10}],dueDate:'2027-01-20',...extra}).expect(201)).body.invoice;
  const send = async(t,i) => post('/api/invoices/'+i._id+'/send',t).expect(200);
  const payment = (t,i,key,amount=100) => post('/api/invoices/'+i._id+'/payments',t,{amount,method:'UPI',idempotencyKey:key});

  before(async()=>{await mongoose.connect(process.env.MONGO_URI);await Promise.all([User.init(),Client.init(),Invoice.init(),Payment.init(),LedgerEntry.init()]);});
  beforeEach(async()=>{
    // Isolated database only. Fresh per-test collections and synthetic accounts.
    await mongoose.connection.dropDatabase();
    await Promise.all([User.createIndexes(),Client.createIndexes(),Invoice.createIndexes(),Payment.createIndexes(),LedgerEntry.createIndexes()]);
    const hash=await bcrypt.hash('synthetic-password',4);
    [a,b]=await User.create([{name:'A',email:'a@example.test',role:'FREELANCER',passwordHash:hash},{name:'B',email:'b@example.test',role:'FREELANCER',passwordHash:hash}]);
    [ca,cb]=await Client.create([{name:'Client A',email:'ca@example.test',freelancer:a.id},{name:'Client B',email:'cb@example.test',freelancer:b.id}]);
    ta=token(a);tb=token(b);
  });
  after(async()=>{await mongoose.connection.dropDatabase();await mongoose.connection.close();});
  it('rejects moving a draft invoice into another account',async()=>{
    const i=await make(ta,ca);
    const res=await put('/api/invoices/'+i._id,ta,{clientId:cb.id});
    assert.ok([400,403,404].includes(res.status),'expected rejection; got '+res.status);
    assert.equal((await Invoice.findById(i._id)).client.toString(),ca.id);
  });
  it('keeps payment replay records inside their originating account',async()=>{
    const ia=await make(ta,ca), ib=await make(tb,cb);
    await send(ta,ia);await send(tb,ib);
    const x=await payment(ta,ia,'shared-synthetic-key').expect(200);
    const y=await payment(tb,ib,'shared-synthetic-key');
    assert.ok(y.status!==200 || y.body.payment?._id!==x.body.payment._id,'a separate account received the original payment');
  });
  it('voids an unpaid invoice without increasing ledger balance',async()=>{
    const i=await make(ta,ca);
    await send(ta,i);
    await post('/api/invoices/'+i._id+'/void',ta).expect(200);
    assert.equal(await getInvoiceBalance(i._id),0);
  });
  it('makes concurrent sends create a single charge',async()=>{
    const i=await make(ta,ca);
    const responses=await Promise.all([post('/api/invoices/'+i._id+'/send',ta),post('/api/invoices/'+i._id+'/send',ta)]);
    const count=await LedgerEntry.countDocuments({invoice:i._id,type:'CHARGE'});
    assert.equal(count,1,'charge count; response statuses '+responses.map(r=>r.status).join(','));
  });
  it('rejects fractional paise in payment amount',async()=>{
    const i=await make(ta,ca);
    await send(ta,i);
    const res=await payment(ta,i,'fractional-paise',1.5);
    assert.equal(res.status,400);
  });
  it('rejects negative tax rates',async()=>{
    const res=await post('/api/invoices',ta,{clientId:ca.id,items:[{description:'Synthetic',quantity:1,unitPrice:10}],dueDate:'2027-01-20',taxRate:-10});
    assert.equal(res.status,400);
  });
  it('preserves tax and total when editing only notes',async()=>{
    const i=await make(ta,ca,{taxRate:18});
    const res=await put('/api/invoices/'+i._id,ta,{notes:'Synthetic revision'}).expect(200);
    assert.equal(res.body.invoice.taxRate,18);
    assert.equal(res.body.invoice.total,1180);
  });
  it('does not allow a draft to lose all its line items',async()=>{
    const i=await make(ta,ca);
    const res=await put('/api/invoices/'+i._id,ta,{items:[]});
    assert.equal(res.status,400);
  });
  it('supports changing password with a correctly authenticated user',async()=>{
    await post('/api/auth/change-password',ta,{currentPassword:'synthetic-password',newPassword:'replacement-test-password'}).expect(200);
    await get('/api/auth/me',ta).expect(401);
    const saved=await User.findById(a.id);
    assert.ok(await bcrypt.compare('replacement-test-password',saved.passwordHash));
  });
  it('reverses a payment in the append-only ledger',async()=>{
    const i=await make(ta,ca);
    await send(ta,i);
    const paid=await payment(ta,i,'reverse-synthetic').expect(200);
    await post('/api/invoices/payments/'+paid.body.payment._id+'/reverse',ta).expect(200);
    assert.equal(await getInvoiceBalance(i._id),1000);
  });
  it('treats concurrent retries of the same payment idempotently',async()=>{
    const i=await make(ta,ca);
    await send(ta,i);
    const results=await Promise.all([payment(ta,i,'same-synthetic'),payment(ta,i,'same-synthetic')]);
    const count=await Payment.countDocuments({invoice:i._id});
    assert.equal(count,1);
    assert.deepEqual(results.map(r=>r.status),[200,200]);
  });
  it('rejects an invalid zero page size instead of returning every row',async()=>{
    await make(ta,ca);
    const res=await get('/api/invoices?limit=0',ta);
    assert.equal(res.status,400);
  });
  it('rejects invalid analytics month input',async()=>{
    const res=await get('/api/analytics/summary?months=invalid',ta);
    assert.equal(res.status,400);
  });
  it('shows all invoices for a client with two legitimately linked profiles',async()=>{
    const u=await User.create({name:'Shared Client',email:'shared@example.test',role:'CLIENT',passwordHash:'synthetic'});
    await Client.updateMany({_id:{$in:[ca.id,cb.id]}},{$set:{user:u.id}});
    const ia=await make(ta,ca),ib=await make(tb,cb);
    await send(ta,ia);await send(tb,ib);
    const res=await get('/api/invoices',token(u)).expect(200);
    assert.equal(res.body.total,2);
  });
  it('reconciles the ledger and analytics after voiding an invoice', async () => {
    const i=await make(ta,ca);
    await send(ta,i);
    await post('/api/invoices/'+i._id+'/void',ta).expect(200);
    const analytics=await get('/api/analytics/summary',ta).expect(200);
    assert.equal(analytics.body.kpis.totalInvoiced,0);
    assert.equal(analytics.body.kpis.outstanding,0);
    assert.equal(analytics.body.topClients[0].outstanding,0);
  });
  it('reconciles analytics and allows repayment after reversing a payment',async()=>{
    const i=await make(ta,ca); await send(ta,i);
    const original=await payment(ta,i,'full-payment',1000).expect(200);
    await post('/api/invoices/payments/'+original.body.payment._id+'/reverse',ta).expect(200);
    const analytics=await get('/api/analytics/summary',ta).expect(200);
    assert.equal(analytics.body.kpis.totalCollected,0);
    assert.equal(analytics.body.kpis.outstanding,1000);
    const again=await payment(ta,i,'second-payment',1000).expect(200);
    assert.equal(again.body.remainingBalance,0);
  });
  it('does not show historically inconsistent invoice associations to a client', async () => {
    const u=await User.create({name:'Synthetic client',email:'u@example.test',role:'CLIENT',passwordHash:'synthetic'});
    await Client.updateOne({_id:ca.id}, {$set:{user:u.id}});
    const bad=await Invoice.create({freelancer:b.id,client:ca.id,number:'SYNTHETIC-INCONSISTENT',items:[{description:'Synthetic',quantity:1,unitPrice:10}],subtotal:1000,total:1000,status:'SENT',dueDate:new Date('2027-01-20')});
    const list=await get('/api/invoices',token(u)).expect(200);
    assert.equal(list.body.total,0);
    for (const suffix of ['', '/pdf','/payments']) await get('/api/invoices/'+bad.id+suffix,token(u)).expect(403);
  });
  it('denies unrelated invoice detail, PDF and payment endpoints',async()=>{
    const i=await make(ta,ca);
    for (const suffix of ['', '/pdf','/payments']) await get('/api/invoices/'+i._id+suffix,tb).expect(403);
    await get('/api/admin/overview',tb).expect(403);
  });
});
