// One-time copy of this computer's data (DATA_DIR/app.db and uploaded media) into the shared Turso database.
// usage: node --env-file=.env scripts/copy-to-turso.js        (needs TURSO_DATABASE_URL and TURSO_AUTH_TOKEN)
// Existing rows in Turso with the same id are replaced; nothing on this computer is changed.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
if (!process.env.TURSO_DATABASE_URL || !process.env.TURSO_AUTH_TOKEN) { console.error('Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in .env first.'); process.exit(1); }

const cfg = require('../server/config');
const local = new DatabaseSync(path.join(cfg.dataDir, 'app.db'), { readOnly: true });

// The shared database lives in its own folder here, so this computer's own data folder is never touched.
const tmpData = path.join(cfg.dataDir, '..', '.turso-copy');
fs.mkdirSync(tmpData, { recursive: true });
cfg.dataDir = tmpData;
for (const k of Object.keys(cfg.dirs)) { const real = cfg.dirs[k]; cfg.dirs[k] = path.join(tmpData, k); if (k === 'media') cfg.realMedia = real; }
const { db } = require('../server/db'); // opens Turso and creates the tables
const files = require('../server/filestore');

const SKIP = new Set(['files', 'answer_cache']); // the answer cache rebuilds itself
const tables = local.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map((r) => r.name).filter((t) => !SKIP.has(t));
// parents first, so references resolve
tables.sort((a, b) => ['admins', 'bots'].indexOf(b) - ['admins', 'bots'].indexOf(a));

db.exec('PRAGMA foreign_keys = OFF;');
for (const t of tables) {
  const remoteCols = new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name.toLowerCase())); // Turso may upper-case some names
  if (!remoteCols.size) { console.log(`- ${t}: not in the app schema, skipped`); continue; }
  const rows = local.prepare(`SELECT * FROM ${t}`).all();
  if (!rows.length) { console.log(`- ${t}: empty`); continue; }
  const cols = Object.keys(rows[0]).filter((c) => remoteCols.has(c.toLowerCase()));
  // 40 rows per statement: each statement is one round trip to Turso.
  for (let i = 0; i < rows.length; i += 40) {
    const batch = rows.slice(i, i + 40);
    const one = '(' + cols.map(() => '?').join(',') + ')';
    db.prepare(`INSERT OR REPLACE INTO ${t} (${cols.join(',')}) VALUES ${batch.map(() => one).join(',')}`)
      .run(...batch.flatMap((r) => cols.map((c) => (r[c] === undefined ? null : r[c]))));
  }
  console.log(`- ${t}: ${rows.length} rows`);
}
db.exec('PRAGMA foreign_keys = ON;');

// Media: copy each file into the temp media folder, then store it in Turso.
let n = 0, bytes = 0;
(function walk(dir, rel) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) walk(path.join(dir, e.name), r);
    else {
      const dst = path.join(cfg.dirs.media, r); fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(path.join(dir, e.name), dst); files.save(r); n++; bytes += fs.statSync(dst).size;
    }
  }
})(cfg.realMedia, '');
console.log(`- media: ${n} files, ${(bytes / 1048576).toFixed(1)} MB`);
db.sync && db.sync();
fs.rmSync(tmpData, { recursive: true, force: true });
console.log('Done.');
