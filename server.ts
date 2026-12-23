import express from "express";
import http from "http";
import path from "path";
import fs from "fs";
import cors from "cors";
import cookieParser from "cookie-parser";
import { createServer as createViteServer } from "vite";

// Import our MVC Routes
import userRoutes from './src/server/routes/userRoutes.ts';

import authRoutes from './src/server/routes/authRoutes.ts';
import roleRoutes from './src/server/routes/roleRoutes.ts';
import departmentRoutes from './src/server/routes/departmentRoutes.ts';
import databaseRoutes from './src/server/routes/databaseRoutes.ts';
import systemRoutes from './src/server/routes/systemRoutes.ts';
import ticketRoutes from './src/server/routes/ticketRoutes.ts';
import deviceRoutes from './src/server/routes/deviceRoutes.ts';
import maintenanceRoutes from './src/server/routes/maintenanceRoutes.ts';
import assetRoutes from './src/server/routes/assetRoutes.ts';
import ticketRequestRoutes from './src/server/routes/ticketRequestRoutes.ts';
import ticketArchiveRoutes from './src/server/routes/ticketArchiveRoutes.ts';
import notificationRoutes from './src/server/routes/notificationRoutes.ts';
import assetTypeRoutes from './src/server/routes/assetTypeRoutes.ts';
import lasRoutes, { initLas, lasAgentRouter } from './src/server/las/index.ts';
import ticketStageRoutes from './src/server/routes/ticketStageRoutes.ts';
import { requireAuth } from './src/middleware/auth.ts';
import { logger } from './src/server/utils/logger.ts';
import { operationLog } from './src/server/utils/operationLog.ts';
import { applySerilogSettings } from './src/server/services/serilogSettings.ts';
import { SESSION_COOKIE_NAME } from './src/server/services/sessionManager.ts';
import { setSafeFileHeaders } from './src/server/utils/safeFile.ts';
import { requireTicketFolderAccess } from './src/server/utils/ticketAccess.ts';
import { TicketModel } from './src/server/models/ticketModel.ts';
import { TicketRequestFileService, TICKET_REQUESTS_DIR } from './src/server/services/ticketRequestFileService.ts';
import { TicketArchiveService, TICKETS_ARCHIVE_DIR } from './src/server/services/ticketArchiveService.ts';
import { NotificationService } from './src/server/services/notificationService.ts';
import { seedDatabaseIfEmpty } from './src/db/seed.ts';
import { initTicketTables } from './src/server/db/initTicketTables.ts';
import { seedTicketsIfEmpty } from './src/server/db/seedTickets.ts';

async function startServer() {
  // Ensure tables exist first, then seed defaults in sequence
  try {
    await initTicketTables();
    await seedDatabaseIfEmpty();
    await seedTicketsIfEmpty();
    await TicketRequestFileService.init();
    await TicketArchiveService.init();
    await NotificationService.seedInitialNotificationsIfEmpty();
  } catch (err) {
    console.warn('Database initialization / seed notice:', err);
  }
  try {
    await applySerilogSettings();
  } catch (err) {
    console.warn('Serilog connection notice:', err);
  }
  // The letters archive starts on its own, so a problem above never leaves it on old tables or
  // folders (it creates its tables and moves old records to cabinets).
  try {
    await initLas();
  } catch (err) {
    console.warn('Letters archive initialization notice:', err);
  }

  const app = express();
  const server = http.createServer(app);
  const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;

  app.disable('x-powered-by');

  // Security headers on every response (pages, API and files).
  const CSP = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "media-src 'self' data: blob:",
    "connect-src 'self' http://localhost:* http://127.0.0.1:*", // the local scanning agent
    "frame-src 'self' blob: data:",
    "worker-src 'self' blob:",
    "object-src 'self' blob:",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), payment=()');
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    // The development server (Vite) injects inline scripts, so the page policy applies to the built app.
    if (process.env.NODE_ENV === 'production' && !res.getHeader('Content-Security-Policy')) res.setHeader('Content-Security-Policy', CSP);
    next();
  });

  // Cross-origin requests: the interface is served by this same server, so other web sites may not
  // call the API with the user's session. Extra origins (e.g. a separate front-end host) can be
  // allowed with CORS_ORIGINS="https://a.example,https://b.example".
  const allowedOrigins = new Set((process.env.CORS_ORIGINS || '').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean));
  app.use(cors({
    credentials: true,
    origin: (origin, cb) => cb(null, !origin || allowedOrigins.has(origin) ? (origin || false) : false),
  }));
  app.use(cookieParser());
  app.use('/api', operationLog); // before body parsing, so rejected bodies are logged too

  // Large JSON bodies (base64 uploads, up to 50 MB) are only read for signed-in callers; anonymous
  // requests (login, 2FA) are limited to 1 MB so they cannot tie up the server.
  const hasCredentials = (req: express.Request) => !!(req.headers.authorization || req.cookies?.[SESSION_COOKIE_NAME] || req.headers['x-capture-ticket']);
  const bigJson = express.json({ limit: '50mb' });
  const smallJson = express.json({ limit: '1mb' });
  app.use((req, res, next) => (hasCredentials(req) ? bigJson : smallJson)(req, res, next));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // Static disk folder serving for ticket requests and tickets archive
  // Archived ticket files live in a folder per ticket number; only users who may see that ticket get them.
  const ticketFolderGuard = requireTicketFolderAccess((ticketNo) => TicketModel.getTicketDbRow(ticketNo));
  // Uploaded files are never shown as web pages (HTML/SVG would run in the app's origin).
  const uploadsStatic = (dir: string) => express.static(dir, { index: false, dotfiles: 'deny', setHeaders: (res, filePath) => setSafeFileHeaders(res as any, path.basename(filePath)) });
  app.use('/ticket requests', requireAuth, uploadsStatic(TICKET_REQUESTS_DIR));
  app.use('/ticket-requests', requireAuth, uploadsStatic(TICKET_REQUESTS_DIR));
  app.use('/tickets archive', requireAuth, ticketFolderGuard, uploadsStatic(TICKETS_ARCHIVE_DIR));
  app.use('/tickets-archive', requireAuth, ticketFolderGuard, uploadsStatic(TICKETS_ARCHIVE_DIR));

  // ==========================================
  // API Routes (Backend MVC)
  // ==========================================
  
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", backend: "Node.js MVC Active" });
  });

  // Mount the User routes
  app.use("/api/users", userRoutes);
  app.use("/api/auth", authRoutes);
  app.use("/api/roles", roleRoutes);
  app.use("/api/departments", departmentRoutes);
  app.use("/api/database", databaseRoutes);
  app.use("/api/system", systemRoutes);
  app.use("/api/tickets", ticketRoutes);
  app.use("/api/ticket-stages", ticketStageRoutes);
  app.use("/api/devices", deviceRoutes);
  app.use("/api/maintenance", maintenanceRoutes);
  app.use("/api/assets", assetRoutes);
  app.use("/api/ticket-requests", ticketRequestRoutes);
  app.use("/api/tickets-archive", ticketArchiveRoutes);
  app.use("/api/notifications", notificationRoutes);
  app.use("/api/asset-types", assetTypeRoutes);
  app.use("/api/las-agent", lasAgentRouter); // scanning agent: one-time scan tickets, no session
  app.use("/api/las", lasRoutes);

  // 404 handler for unmatched /api routes - strictly prevents falling through to Vite HTML
  app.use('/api', (req, res) => {
    res.status(404).json({
      error: `API endpoint not found: ${req.method} ${req.originalUrl}`,
      code: 'API_ENDPOINT_NOT_FOUND'
    });
  });

  // Global Error Handler for API routes
  app.use('/api', (err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    // Malformed or oversized request bodies are the caller's mistake, not a server failure.
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.', code: 'BAD_JSON' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'The request is too large.', code: 'TOO_LARGE' });
    logger.error('Unhandled API error on {Method} {Path}: {Error}', { Method: req.method, Path: req.path, Error: err?.message, Stack: err?.stack });
    // Internal details stay in the server log.
    res.status(500).json({
      error: 'An internal server error occurred.',
      code: 'INTERNAL_SERVER_ERROR'
    });
  });

  // ==========================================
  // Vite Middleware (Frontend serving)
  // ==========================================
  
  // dist/ is only refreshed by "npm run build". When it is missing or older than the source
  // (e.g. after "git pull") and the server runs from source ("npm run dev"), serve the current
  // source through Vite instead of an outdated interface.
  const runningFromSource = /server\.ts$/.test(process.argv[1] || '');
  const distIndex = path.join(process.cwd(), 'dist', 'index.html');
  const newestMtime = (p: string): number => {
    try {
      const st = fs.statSync(p);
      if (!st.isDirectory()) return st.mtimeMs;
      return fs.readdirSync(p).reduce((m, n) => Math.max(m, newestMtime(path.join(p, n))), 0);
    } catch { return 0; }
  };
  let distOutdated = false;
  if (process.env.NODE_ENV === "production") {
    const builtAt = fs.existsSync(distIndex) ? fs.statSync(distIndex).mtimeMs : 0;
    distOutdated = builtAt === 0 || (fs.existsSync(path.join(process.cwd(), 'src')) && newestMtime(path.join(process.cwd(), 'src')) > builtAt);
    if (distOutdated) {
      console.warn(runningFromSource
        ? '⚠️  The compiled interface (dist/) is missing or older than the source code. Serving the current source instead. Run "npm run build" for faster pages.'
        : '⚠️  The compiled app (dist/) is older than the source code. Run "npm run build" (or "npm start", which rebuilds automatically) to apply the update.');
    }
  }

  if (process.env.NODE_ENV !== "production" || (distOutdated && runningFromSource)) {
    // In Development, let Vite handle frontend serving, attaching HMR directly to the HTTP server
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server },
      },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    // In Production, serve the static compiled dist/ directory
    const distPath = path.join(process.cwd(), 'dist');
    try {
      console.log(`Serving the interface from ${distPath} (built ${fs.statSync(path.join(distPath, 'index.html')).mtime.toLocaleString()})`);
    } catch { console.warn(`No compiled interface found in ${distPath}. Run "npm run build".`); }
    app.use(express.static(distPath));
    app.use((req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.on('error', (err: any) => {
    if (err?.code === 'EADDRINUSE') {
      console.error(`\n❌ Port ${PORT} is already in use: another copy of the application (or another program) is running.`);
      console.error('   The browser would keep showing that older copy. Close it first, for example on Windows:');
      console.error(`   netstat -ano | findstr :${PORT}    then    taskkill /PID <number> /F\n`);
      process.exit(1);
    }
    throw err;
  });

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Node.js MVC Backend server running on port ${PORT}`);
  });
}

startServer();
