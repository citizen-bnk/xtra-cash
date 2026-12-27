import { INestApplication, ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import { timingSafeEqual } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { assertIndependentDevRuntime } from './integrations/independent-dev';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ActionableErrorsFilter } from './common/actionable-errors';

/** Shared by main.ts and the e2e tests so both run the exact same pipeline. */
export function configureApp(app: INestApplication) {
  if (assertIndependentDevRuntime()) {
    // The free Render API is externally reachable. Only the DEV server proxy may use it.
    const expected = Buffer.from(process.env.XTRA_DEV_GATEWAY_KEY!);
    app.use((req: Request, res: Response, next: NextFunction) => {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      if (req.path === '/health' && ['GET', 'HEAD'].includes(req.method)) return next();
      const given = Buffer.from(req.header('x-xtra-dev-gateway') || '');
      if (given.length !== expected.length || !timingSafeEqual(given, expected)) return res.status(401).json({ message: 'DEV access required' });
      // No automated provider callbacks or scheduled processing in the first pilot.
      if (/^\/(jobs|webhooks)(\/|$)/i.test(req.path) || /\/process(?:\/|$)/i.test(req.path)) return res.status(403).json({ message: 'Disabled in independent DEV' });
      return next();
    });
  }
  // Behind a hosting proxy (Vercel), trust X-Forwarded-For so rate limits apply per client rather than to
  // the proxy's IP. On Vercel this is automatic; elsewhere set TRUST_PROXY to a hop count ("1") or "true".
  const trustProxy = process.env.TRUST_PROXY ?? (process.env.VERCEL ? 'true' : undefined);
  if (trustProxy) {
    app.getHttpAdapter().getInstance().set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy === 'true');
  }
  // Original agreement PDFs are submitted as bounded base64 JSON.
  (app as NestExpressApplication).useBodyParser('json', { limit: '3mb' });
  app.use(helmet());
  app.useGlobalFilters(new ActionableErrorsFilter());
  const origins = (process.env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const additionalOrigins = (process.env.ADDITIONAL_CORS_ORIGINS ?? '').split(',').map(s => s.trim()).filter(Boolean);
  app.enableCors({ origin: origins.length ? [...new Set([...origins, ...additionalOrigins])] : true, credentials: false });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.enableShutdownHooks();
}
