import http from 'node:http';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { env } from './config/env.js';
import { connectMongo } from './db/mongo.js';
import { seedDatabase } from './services/seed.js';
import { authRouter } from './routes/auth.js';
import { matchesRouter } from './routes/matches.js';
import { wsHub } from './services/wsHub.js';
import { startSimulator, stopSimulator } from './services/simulator.js';

const app = express();

app.use(
  cors({
    origin:
      env.corsOrigin === '*'
        ? true
        : [
            env.corsOrigin,
            'http://localhost:5173',
            'http://127.0.0.1:5173',
            'http://localhost:4173'
          ],
    credentials: true
  })
);
app.use(express.json({ limit: '1mb' }));

// Cached one-time DB connect + seed (safe for both standalone Node & Vercel Fluid Compute)
let readyPromise: Promise<void> | null = null;
async function ensureReady(): Promise<void> {
  if (!readyPromise) {
    readyPromise = (async () => {
      await connectMongo();
      await seedDatabase();
    })().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

// Contract health check (works even before DB is warmed up)
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    instanceId: env.instanceId,
    wsClients: wsHub.getClientCount()
  });
});

// Ensure DB & seed before hitting auth/match routes
app.use('/api', async (_req, res, next) => {
  try {
    await ensureReady();
    if (env.autoStartSimulator && process.env.VERCEL) {
      startSimulator();
    }
    next();
  } catch (err) {
    console.error('[api] Database initialization failed:', err);
    res.status(503).json({
      error: 'Database unavailable. Check MONGODB_URI and Atlas Network Access.'
    });
  }
});

app.use('/api/auth', authRouter);
app.use('/api/matches', matchesRouter);

// Serve built client static assets when available (production / single-server demo)
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(__dirname, '../../client/dist');
if (existsSync(clientDist) && !process.env.VERCEL) {
  app.use(express.static(clientDist));
  app.get(/^(?!\/api|\/ws).*/, (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.send('Cricket Live Backend is Running!');
  });
}

// Express 5 global error handler
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[api] Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error.' });
});

const server = http.createServer(app);
wsHub.attach(server);

// Export http.Server so Vercel Fluid Compute can run both Express and ws
export default server;

// Only bind a port when running standalone (not managed by Vercel runtime)
if (!process.env.VERCEL) {
  ensureReady()
    .then(() => {
      server.listen(env.port, () => {
        console.log(`[api] Krikbuzz Live server listening on http://localhost:${env.port}`);
        if (env.autoStartSimulator) {
          startSimulator();
        }
      });
    })
    .catch((err) => {
      console.error('[api] Failed to start:', err);
      process.exit(1);
    });

  const shutdown = () => {
    console.log('[api] Shutting down gracefully...');
    stopSimulator();
    wsHub.close();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
