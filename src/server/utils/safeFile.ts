// Headers for serving user-uploaded files from the application's own origin.
// Only formats the browser cannot run as a page are shown inline (PDF, raster images, plain
// text); everything else (HTML, SVG, XML, scripts, office files, ...) is a download. "nosniff"
// stops the browser guessing a different type, and a sandbox CSP keeps any inline file from
// running scripts or reaching the app's storage.
import path from 'path';
import type { Response } from 'express';

const INLINE: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
};
const DOWNLOAD_TYPES: Record<string, string> = {
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.zip': 'application/zip',
  '.json': 'application/json',
  '.csv': 'text/csv; charset=utf-8',
};

/** Sets Content-Type, Content-Disposition and protective headers for an uploaded file. */
export function setSafeFileHeaders(res: Response, fileName: string): void {
  const ext = path.extname(fileName).toLowerCase();
  const inlineType = INLINE[ext];
  const encoded = encodeURIComponent(fileName);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (inlineType) {
    res.setHeader('Content-Type', inlineType);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encoded}`);
    // Chrome's PDF viewer does not load inside a sandboxed document, so PDFs get a CSP without "sandbox".
    res.setHeader('Content-Security-Policy', ext === '.pdf' ? "default-src 'none'; object-src 'self'; plugin-types application/pdf" : "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
  } else {
    res.setHeader('Content-Type', DOWNLOAD_TYPES[ext] || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encoded}`);
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  }
}
