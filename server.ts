import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './src/server/app.ts';

async function startServer() {
  const isProdBoot = process.env.NODE_ENV === 'production';
  const seedDemoOnBoot = !isProdBoot || process.env.SEED_DEMO_ON_BOOT === 'true';
  const { app, db, config } = createApp({ seedDemo: seedDemoOnBoot });

  if (!config.isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    if (fs.existsSync(indexHtmlPath)) {
      app.use(
        '/assets',
        express.static(path.join(distDir, 'assets'), {
          maxAge: '30d',
          immutable: true,
        })
      );
      app.use(
        express.static(distDir, {
          index: false,
          maxAge: '1h',
        })
      );
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api')) {
          next();
          return;
        }
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexHtmlPath);
      });
    } else {
      console.warn(
        '[HUB DE PLATAFORMAS] Aviso: pasta dist/ não encontrada. Execute "npm run build" antes de iniciar em produção.'
      );
    }
  }

  const server = app.listen(config.port, config.host, () => {
    console.log(
      `[HUB DE PLATAFORMAS] Servidor ativo (${config.nodeEnv}) em http://${config.host}:${config.port}`
    );
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[HUB DE PLATAFORMAS] Encerrando graciosamente (${signal})...`);

    const forceTimer = setTimeout(() => {
      console.warn('[HUB DE PLATAFORMAS] Encerramento forçado após timeout.');
      server.closeAllConnections?.();
      try {
        db.close();
      } catch {
        // ignore
      }
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    server.close(() => {
      clearTimeout(forceTimer);
      try {
        db.close();
      } catch {
        // ignore
      }
      process.exit(0);
    });
    server.closeIdleConnections?.();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((error) => {
  console.error('[HUB DE PLATAFORMAS] Falha ao iniciar servidor:', error);
  process.exit(1);
});
