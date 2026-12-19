import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import { initDatabase } from './db/database.js';
import { seedDemoDatabase } from './db/seed.js';
import { createApiRouter } from './routes/api.js';

export function createApp() {
  const { db } = initDatabase();
  const seedRes = seedDemoDatabase(db, false);
  if (seedRes.seeded) {
    console.log(`[ShaadiFlow] Auto-seeded ${seedRes.guestCount}-guest winter wedding demo dataset.`);
  }

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '4mb' }));

  // Basic security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use('/api', createApiRouter());

  // Serve production frontend bundle if built
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Centralized error handler
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[ShaadiFlow API Error]', err.message);
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  });

  return app;
}

const isDirectRun = process.argv[1] && (process.argv[1].endsWith('index.ts') || process.argv[1].endsWith('index.js'));
if (isDirectRun) {
  const port = Number(process.env.PORT || 3001);
  const app = createApp();
  app.listen(port, () => {
    console.log(`[ShaadiFlow] API listening on http://localhost:${port}`);
  });
}
