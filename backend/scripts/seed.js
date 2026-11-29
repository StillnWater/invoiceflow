import dotenv from 'dotenv';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { User } from '../src/models/user.model.js';
import { Client } from '../src/models/client.model.js';

dotenv.config();

const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/invoiceflow';

const demoUsers = [
  { name: 'Admin User', email: 'admin@invoiceflow.test', role: 'ADMIN', password: 'admin123' },
  { name: 'Alice Freelancer', email: 'alice@invoiceflow.test', role: 'FREELANCER', password: 'freelancer123' },
  { name: 'Bob Client', email: 'bob@invoiceflow.test', role: 'CLIENT', password: 'client123' },
];

const seed = async () => {
  const reset = process.argv.includes('--reset');

  try {
    await mongoose.connect(MONGO_URI);
    console.log('Connected to MongoDB');

    if (reset) {
      console.log('Resetting database...');
      await Promise.all([User.deleteMany({}), Client.deleteMany({})]);
    }

    for (const user of demoUsers) {
      const existing = await User.findOne({ email: user.email });

      if (existing) {
        console.log(`User ${user.email} already exists`);
        continue;
      }

      const passwordHash = await bcrypt.hash(user.password, 10);
      const newUser = new User({
        name: user.name,
        email: user.email,
        passwordHash,
        role: user.role,
      });
      await newUser.save();
      console.log(`Created user: ${user.email} (${user.role})`);
    }

    // Create client record for Bob if Alice (freelancer) doesn't have one
    const alice = await User.findOne({ email: 'alice@invoiceflow.test' });
    const bob = await User.findOne({ email: 'bob@invoiceflow.test' });

    if (alice && bob) {
      const existingClient = await Client.findOne({ user: bob._id });
      if (!existingClient) {
        const client = new Client({
          freelancer: alice._id,
          user: bob._id,
          name: 'Bob Client',
          email: 'bob@invoiceflow.test',
          company: 'Test Company',
          phone: '9999999999',
        });
        await client.save();
        console.log('Created client record: Bob Client');
      }
    }

    console.log('\n=== Demo credentials ===');
    console.log('Admin: admin@invoiceflow.test / admin123');
    console.log('Freelancer: alice@invoiceflow.test / freelancer123');
    console.log('Client: bob@invoiceflow.test / client123');
    console.log('\nSeed completed successfully!');

    process.exit(0);
  } catch (error) {
    console.error('Seed error:', error);
    process.exit(1);
  }
};

seed();