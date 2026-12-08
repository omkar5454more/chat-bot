// Uploaded videos, posters and avatar files for hosts that run several copies of the app (shared mode).
// Each file is written to this copy's disk as usual and also stored in the shared database in 2 MB chunks;
// a copy that doesn't have a file yet fetches it from the database the first time someone asks for it.
// In local mode (one server, one disk) everything here does nothing.
const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const { db } = require('./db');

const CHUNK = 2 * 1024 * 1024;
const abs = (rel) => path.join(cfg.dirs.media, rel);
const clean = (rel) => String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');

function save(rel) {
  if (!cfg.shared || !rel) return;
  rel = clean(rel);
  const buf = fs.readFileSync(abs(rel));
  db.prepare('DELETE FROM files WHERE path=?').run(rel);
  const ins = db.prepare('INSERT INTO files (path, part, data) VALUES (?,?,?)');
  for (let i = 0, part = 0; i < buf.length || part === 0; i += CHUNK, part++) ins.run(rel, part, buf.subarray(i, i + CHUNK));
}

function remove(rel) {
  if (!cfg.shared || !rel) return;
  db.prepare('DELETE FROM files WHERE path=?').run(clean(rel));
}

function removeDir(prefix) {
  if (!cfg.shared) return;
  db.prepare("DELETE FROM files WHERE path LIKE ? ESCAPE '\\'").run(clean(prefix).replace(/[%_\\]/g, '\\$&') + '/%');
}

// Express middleware for /media: bring a missing file down from the database before the static handler runs.
function fetchMissing(req, res, next) {
  if (!cfg.shared) return next();
  let rel;
  try { rel = clean(decodeURIComponent(req.path)); } catch { return next(); }
  if (!rel || rel.includes('..')) return next();
  const file = abs(rel);
  if (fs.existsSync(file)) return next();
  const parts = db.prepare('SELECT data FROM files WHERE path=? ORDER BY part').all(rel);
  if (!parts.length) return next();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.part';
  fs.writeFileSync(tmp, Buffer.concat(parts.map((p) => Buffer.from(p.data))));
  fs.renameSync(tmp, file);
  next();
}

// Small shared blobs that are not media files (e.g. finished voice clips), so every copy can reuse them.
function putBlob(key, buf) {
  if (!cfg.shared) return;
  db.prepare('DELETE FROM files WHERE path=?').run(key);
  db.prepare('INSERT INTO files (path, part, data) VALUES (?,?,?)').run(key, 0, buf);
}
function getBlob(key) {
  if (!cfg.shared) return null;
  const r = db.prepare('SELECT data FROM files WHERE path=? AND part=0').get(key);
  return r ? Buffer.from(r.data) : null;
}

module.exports = { save, remove, removeDir, fetchMissing, putBlob, getBlob };
