import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createApiApp } from './src/server/createApiApp.js';
import {
  startIntelligenceCronWorker,
  stopIntelligenceCronWorker,
} from './src/server/intelligenceCurator.js';
import {
  autoRestoreWhatsappSessionIfPaired,
  shutdownWhatsappBridge,
} from './src/server/whatsappQrService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = createApiApp();
  const rawEnvPort = Number(process.env.APP_PORT || process.env.PORT);
  const PORT =
    Number.isInteger(rawEnvPort) && rawEnvPort > 0 && rawEnvPort !== 8080
      ? rawEnvPort
      : 3000;

  const distDir = path.join(__dirname, 'dist');
  const distIndexPath = path.join(distDir, 'index.html');
  const serveProductionDist = () => {
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api/')) {
        return res.sendFile(distIndexPath);
      }
      next();
    });
  };

  if (process.env.NODE_ENV !== 'production') {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch (viteErr) {
      console.warn('Vite dev middleware unavailable; falling back to static dist build.', viteErr);
      serveProductionDist();
    }
  } else {
    serveProductionDist();
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
    startIntelligenceCronWorker({ port: PORT });
    autoRestoreWhatsappSessionIfPaired();
  });

  const shutdown = () => {
    stopIntelligenceCronWorker();
    shutdownWhatsappBridge();
    server.close(() => {
      process.exit(0);
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
