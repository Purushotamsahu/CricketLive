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
    origin: env.corsOrigin === '*' ? true : [env.corsOrigin, 'http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173'],
    credentials: true
  })
);
app.use(express.json({ limit: '1mb' }));


app.get("/", (req, res) => {
    res.send("Cricket Live Backend is Running!");
});

// Contract health check
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    instanceId: env.instanceId,
    wsClients: wsHub.getClientCount()
  });
});

app.use('/api/auth', authRouter);
app.use('/api/matches', matchesRouter);

// Serve built client static assets when available (production / single-server demo)
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDist = path.resolve(__dirname, '../../client/dist');
if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get(/^(?!\/api|\/ws).*/, (_req, res) => {
    res.sendFile(path.join(clientDist, 'index.html'));
  });
}

// Express 5 global error handler
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[api] Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error.' });
});

async function bootstrap(): Promise<void> {
  await connectMongo();
  await seedDatabase();

  const server = http.createServer(app);
  wsHub.attach(server);

  server.listen(env.port, () => {
    console.log(`[api] Krikbuzz Live server listening on http://localhost:${env.port}`);
    if (env.autoStartSimulator) {
      startSimulator();
    }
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

bootstrap().catch((err) => {
  console.error('[api] Failed to start:', err);
  process.exit(1);
});
