// Logs every operation that changes data (POST, PUT, PATCH, DELETE), whoever handles it, plus any
// request that fails on the server. Only the route, result and user are recorded: never bodies,
// query strings, passwords, keys or tokens.
import { Request, Response, NextFunction } from 'express';
import { logger } from './logger.ts';

const CHANGES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const AREAS: Array<[RegExp, string]> = [
  [/^\/api\/las(-agent)?\b/, 'Archive'], [/^\/api\/ticket/, 'Tickets'], [/^\/api\/(devices|asset|maintenance)/, 'Assets'],
  [/^\/api\/(users|roles)/, 'UserManagement'], [/^\/api\/auth/, 'Authentication'], [/^\/api\/departments/, 'OrgStructure'],
  [/^\/api\/(system|database)/, 'System'], [/^\/api\/notifications/, 'Notifications'],
];

/** Long random path parts (one-time tickets, session ids) are hidden. */
const safePath = (p: string) => p.split('/').map(s => (/^[A-Za-z0-9_\-.]{32,}$/.test(s) ? '***' : s)).join('/');

export function operationLog(req: Request, res: Response, next: NextFunction) {
  const started = Date.now();
  const path = safePath(req.originalUrl.split('?')[0]);
  res.on('finish', () => {
    const code = res.statusCode;
    if (!CHANGES.has(req.method) && code < 500) return;
    const user = (req as any).user;
    const props = {
      Method: req.method, Path: path, StatusCode: code, ElapsedMs: Date.now() - started,
      User: user?.email || user?.fullName || 'anonymous', UserId: user?.uid, ClientIp: req.ip || req.socket.remoteAddress,
      Subsystem: AREAS.find(([re]) => re.test(path))?.[1] || 'Api', Action: 'Operation',
    };
    const text = '{Method} {Path} -> {StatusCode} by {User} in {ElapsedMs} ms';
    if (code >= 500) logger.error(text, props);
    else if (code >= 400) logger.warning(text, props);
    else logger.information(text, props);
  });
  next();
}
