import dotenv from 'dotenv';
import path from 'path';

// Ensure .env.test is loaded before any application modules initialize in test workers
dotenv.config({ path: path.resolve(__dirname, '../.env.test'), override: true });
process.env.NODE_ENV = 'test';
