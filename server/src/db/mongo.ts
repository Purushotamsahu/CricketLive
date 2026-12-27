import mongoose from 'mongoose';
import { env } from '../config/env.js';

export async function connectMongo(): Promise<void> {
  mongoose.set('strictQuery', true);
  await mongoose.connect(env.mongoUri, {
    serverSelectionTimeoutMS: 8000
  });
  console.log(`[mongo] Connected to ${env.mongoUri}`);
}
