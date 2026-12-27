import mongoose from 'mongoose';
import { env } from '../config/env.js';

let pendingConnect: Promise<void> | null = null;

export async function connectMongo(): Promise<void> {
  if (mongoose.connection.readyState === 1) return;
  if (pendingConnect) return pendingConnect;

  mongoose.set('strictQuery', true);
  pendingConnect = mongoose
    .connect(env.mongoUri, {
      serverSelectionTimeoutMS: 8000
    })
    .then(() => {
      const safeHost = env.mongoUri.replace(/\/\/[^@]+@/, '//***@');
      console.log(`[mongo] Connected to ${safeHost}`);
    })
    .catch((err) => {
      pendingConnect = null;
      throw err;
    });

  return pendingConnect;
}
