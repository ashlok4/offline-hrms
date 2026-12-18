import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import multer from 'multer';
import { Router } from 'express';
import { badRequest, forbidden, notFound } from './errors.js';

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
export const FILENAME_RE = /^[a-f0-9]{32}\.(jpg|png|webp)$/;
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/** Identify image type from real file signature. Returns 'jpg' | 'png' | 'webp' | null. */
export function sniffImage(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/**
 * Middleware: multipart field "photo". Verifies magic bytes, writes random filename into ctx.uploadsDir.
 * Sets req.savedFile = { filename, mime, size }.
 */
export function photoUpload(ctx) {
  const parser = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 5 } }).single('photo');
  return (req, res, next) => {
    parser(req, res, (err) => {
      if (err) return next(err);
      const f = req.file;
      if (!f) return next(badRequest('Missing file field "photo"', [{ path: 'photo', message: 'Required' }]));
      const ext = sniffImage(f.buffer);
      if (!ext) return next(badRequest('Only JPEG, PNG or WebP images are allowed', [{ path: 'photo', message: 'Unsupported or corrupt image' }]));
      try {
        fs.mkdirSync(ctx.uploadsDir, { recursive: true });
        const filename = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
        fs.writeFileSync(path.join(ctx.uploadsDir, filename), f.buffer, { flag: 'wx', mode: 0o600 });
        req.savedFile = { filename, mime: MIME[ext], size: f.size };
        next();
      } catch (e) { next(e); }
    });
  };
}

/** Delete a stored upload by bare filename (ignored if the name is not a valid generated name). */
export function removeUpload(ctx, filename) {
  if (!filename || !FILENAME_RE.test(filename)) return;
  try { fs.unlinkSync(path.join(ctx.uploadsDir, filename)); } catch { /* already gone */ }
}

/** GET /api/v1/uploads/:filename — authenticated only (mounted behind authenticate). */
export function createUploadsRouter(db, ctx) {
  const router = Router();
  router.get('/:filename', (req, res, next) => {
    try {
      const { filename } = req.params;
      if (!FILENAME_RE.test(filename)) throw notFound();
      const owner = db.prepare('SELECT id FROM employees WHERE photo_path = ?').get(filename);
      if (!owner) throw notFound();
      if (req.user.role === 'Employee' && owner.id !== req.user.employee_id) throw forbidden();
      const file = path.join(ctx.uploadsDir, filename);
      if (!fs.existsSync(file)) throw notFound();
      res.set({
        'Content-Type': MIME[filename.split('.')[1]],
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=300',
        'Content-Disposition': 'inline',
      });
      res.sendFile(file, { dotfiles: 'deny' }, (e) => e && next(e));
    } catch (e) { next(e); }
  });
  return router;
}
