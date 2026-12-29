
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

import connectDB from '../src/lib/db';
import User from '../src/models/User';

async function seedCEO() {
  const rl = readline.createInterface({ input, output });

  try {
    const email = 'admin@primeestatesonline.com';

    console.log('\nPRIME ESTATES - CEO ACCOUNT SETUP\n');

    await connectDB();

    const existingCEO = await User.findOne({ role: 'CEO' });

    if (existingCEO) {
      console.log(`A CEO account already exists: ${existingCEO.email ?? 'No email set'}`);
      console.log('No account was created or changed.');
      return;
    }

    const existingEmail = await User.findOne({ email });

    if (existingEmail) {
      throw new Error('This email is already registered with another account.');
    }

    const password = await rl.question('Create your CEO password (minimum 12 characters): ');

    if (password.length < 12 || password.length > 72) {
      throw new Error('Password must contain between 12 and 72 characters.');
    }

    const confirmPassword = await rl.question('Confirm your CEO password: ');

    if (password !== confirmPassword) {
      throw new Error('Passwords do not match.');
    }

    const passwordHash = await bcrypt.hash(password, 12);

    await User.create({
      name: 'Prime Estates CEO',
      email,
      passwordHash,
      role: 'CEO',
      isActive: true,
      mustChangePassword: false,
    });

    console.log('\nCEO ACCOUNT CREATED SUCCESSFULLY!');
    console.log('Name: Prime Estates CEO');
    console.log(`Email: ${email}`);
    console.log('Role: CEO');
    console.log('Password: Saved securely as a bcrypt hash.');
  } finally {
    rl.close();
  }
}

seedCEO()
  .catch((error) => {
    console.error('\nCEO SETUP FAILED:', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
