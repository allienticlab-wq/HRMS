import 'dotenv/config';
import express from 'express';
import http from 'http';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import path from 'path';
import fs from 'fs';
import { authRouter } from './src/routes/authRoutes.ts';
import { coreHrRouter } from './src/routes/coreHrRoutes.ts';
import { operationsRouter } from './src/routes/operationsRoutes.ts';
import { payrollAdminRouter } from './src/routes/payrollAdminRoutes.ts';
import { ensureDatabaseSeeded } from './src/db/seed.ts';

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const PORT = Number(process.env.PORT || 3000);

  // Trust reverse proxy headers for accurate client IP & rate limiting
  app.set('trust proxy', 1);

  // Security headers (iframe-compatible for AI Studio preview & reverse proxy)
  app.use(
    helmet({
      contentSecurityPolicy: false,
      frameguard: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));

  // Rate limiting on auth endpoints (brute-force protection)
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication requests. Please try again shortly.' },
  });

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
  });

  app.use('/api/auth/login', authLimiter);
  app.use('/api/auth/claim-admin', authLimiter);
  app.use('/api/auth/otp/request', authLimiter);
  app.use('/api/auth/otp/verify', authLimiter);
  app.use('/api', apiLimiter);

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'Allientic HRMS',
      company: 'Allientic Lab Technologies',
      domain: 'https://hr.xperiserv.in',
      timestamp: new Date().toISOString(),
    });
  });

  // Mount all modular single-domain API routes under /api
  app.use('/api/auth', authRouter);
  app.use('/api', coreHrRouter);
  app.use('/api', operationsRouter);
  app.use('/api', payrollAdminRouter);

  // API 404 handler (never fall through to HTML for /api/*)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Serve Vite in development or built dist/ in production
  const isProd = process.env.NODE_ENV === 'production';
  const distDir = path.resolve(process.cwd(), 'dist');

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Allientic HRMS running on http://0.0.0.0:${PORT} (Canonical domain: https://hr.xperiserv.in)`);
    ensureDatabaseSeeded().catch((err) => {
      console.error('Startup database initialization warning:', err);
    });
  });
}

startServer().catch((err) => {
  console.error('Failed to start Allientic HRMS server:', err);
  process.exit(1);
});
