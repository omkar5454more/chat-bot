const { DatabaseSync } = require('node:sqlite'); // built into Node 22.5+: nothing to compile
const fs = require('fs');
const path = require('path');
const cfg = require('./config');
const plans = require('./plans');

for (const d of [cfg.dataDir, ...Object.values(cfg.dirs)]) fs.mkdirSync(d, { recursive: true });

// Two modes:
// - Local (default): one SQLite file in DATA_DIR, built into Node.
// - Shared (TURSO_DATABASE_URL set): for hosts that run several copies of the app (Vercel). Every copy keeps a
//   local replica of one Turso cloud database; writes go to Turso, and replicas pull changes every couple of seconds.
const shared = !!process.env.TURSO_DATABASE_URL;
function openDb() {
  if (!shared) {
    const d = new DatabaseSync(path.join(cfg.dataDir, 'app.db'));
    d.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
    return d;
  }
  const Libsql = require('libsql');
  const raw = new Libsql(path.join(cfg.dataDir, 'replica.db'), {
    syncUrl: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN,
    syncPeriod: +process.env.TURSO_SYNC_SECONDS || 2, readYourWrites: true,
  });
  raw.sync();
  try { raw.exec('PRAGMA foreign_keys = ON;'); } catch {}
  // libsql adds a `_metadata` field to every row; strip it so rows look exactly like node:sqlite's.
  const clean = (r) => { if (r && typeof r === 'object' && '_metadata' in r) delete r._metadata; return r; };
  return {
    // Turso can't hold a transaction open across writes sent to the cloud; run those statements one by one instead.
    exec: (s) => { if (/^\s*(BEGIN|COMMIT|ROLLBACK)/i.test(s)) return; raw.exec(s); },
    prepare(sql) {
      // Turso drops named parameters (@name) when a write is sent to the cloud, so rewrite them as ? placeholders.
      const names = [];
      const text = sql.replace(/(?<![\w'"])[@$]([A-Za-z_]\w*)/g, (_, nm) => { names.push(nm); return '?'; });
      const st = raw.prepare(text);
      const args = (a) => (names.length && a.length === 1 && a[0] && typeof a[0] === 'object' && !Array.isArray(a[0]) && !Buffer.isBuffer(a[0]))
        ? names.map((nm) => (a[0][nm] === undefined ? null : a[0][nm])) : a;
      return {
        get: (...a) => clean(st.get(...args(a))),
        all: (...a) => st.all(...args(a)).map(clean),
        run: (...a) => { const r = st.run(...args(a)); return { changes: r.changes, lastInsertRowid: r.lastInsertRowid }; },
      };
    },
    sync: () => raw.sync(),
  };
}
const db = openDb();
cfg.shared = shared;

db.exec(`
CREATE TABLE IF NOT EXISTS admins (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, pass TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS bots (
  id INTEGER PRIMARY KEY, "key" TEXT UNIQUE NOT NULL, name TEXT NOT NULL, "plan" TEXT NOT NULL DEFAULT 'starter',
  settings TEXT NOT NULL DEFAULT '{}', limits TEXT NOT NULL DEFAULT '{}', kb_version INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS clips (
  id INTEGER PRIMARY KEY, bot_id INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
  title TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'answer', triggers TEXT NOT NULL DEFAULT '[]', say TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ready', error TEXT, duration REAL NOT NULL DEFAULT 0, video TEXT, poster TEXT,
  sort INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS kb (id INTEGER PRIMARY KEY, bot_id INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE, title TEXT NOT NULL, text TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS learned (id INTEGER PRIMARY KEY, bot_id INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE, q TEXT NOT NULL, a TEXT NOT NULL, clip_id INTEGER, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS log (
  id INTEGER PRIMARY KEY, bot_id INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE, session TEXT, q TEXT NOT NULL, a TEXT NOT NULL,
  clip_id INTEGER, sure INTEGER NOT NULL DEFAULT 0, rating INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0,
  source TEXT, ms INTEGER, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS log_bot ON log(bot_id, created_at);
CREATE TABLE IF NOT EXISTS usage (
  bot_id INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE, month TEXT NOT NULL,
  messages INTEGER NOT NULL DEFAULT 0, voice_secs REAL NOT NULL DEFAULT 0, stt_secs REAL NOT NULL DEFAULT 0,
  ai_in INTEGER NOT NULL DEFAULT 0, ai_out INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (bot_id, month));
CREATE TABLE IF NOT EXISTS answer_cache (
  bot_id INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE, qhash TEXT NOT NULL, kb_version INTEGER NOT NULL,
  json TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY (bot_id, qhash, kb_version));
`);

// Added later: URL paths a "page" clip plays on, one per line.
try { db.exec("ALTER TABLE clips ADD COLUMN pages TEXT NOT NULL DEFAULT ''"); } catch {}

// Added later: where a clip came from. 'popular' = made automatically from an AI answer many visitors got, so the
// GPU notebook turns it into a lip-synced video.
try { db.exec("ALTER TABLE clips ADD COLUMN origin TEXT NOT NULL DEFAULT ''"); } catch {}

// Websites the bot learns from; their pages are stored in kb with source 'site:<id>'.
try { db.exec("ALTER TABLE kb ADD COLUMN source TEXT NOT NULL DEFAULT ''"); } catch {}
db.exec(`CREATE TABLE IF NOT EXISTS sites (
  id INTEGER PRIMARY KEY, bot_id INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE, url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued', pages INTEGER NOT NULL DEFAULT 0, error TEXT, last_sync INTEGER, created_at INTEGER NOT NULL)`);
// Interrupted by a restart. (Shared mode: another copy may be mid-crawl, so leave it alone.)
if (!shared) db.exec("UPDATE sites SET status='queued' WHERE status='running'");
// Shared mode: uploaded videos/photos live in the database too (in chunks), so every copy can serve them.
db.exec(`CREATE TABLE IF NOT EXISTS files (
  path TEXT NOT NULL, part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (path, part))`);

// Leads: visitors who left their details (quote, call, contact).
db.exec(`CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY, bot_id INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE, session TEXT,
  name TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', need TEXT NOT NULL DEFAULT '',
  page TEXT NOT NULL DEFAULT '', intent TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'new', created_at INTEGER NOT NULL)`);
db.exec('CREATE INDEX IF NOT EXISTS leads_bot ON leads(bot_id, created_at)');
// Which page a question was asked on (for the agency's page report).
try { db.exec("ALTER TABLE log ADD COLUMN page TEXT NOT NULL DEFAULT ''"); } catch {}

const month = () => new Date().toISOString().slice(0, 7);
const J = (s, d) => { try { return JSON.parse(s); } catch { return d; } };

const DEFAULT_SETTINGS = {
  greeting: "Hi! I'm here to help. Ask me anything, or tap a question below.",
  tagline: 'Ask me anything',
  persona: 'Warm, confident, brief and helpful. Sound like a friendly expert, never pushy.',
  company: '', // the business name the bot speaks for (defaults to the bot's name)
  contact: '',
  email: '', phone: '', whatsapp: '', bookingUrl: '', // shown as quick actions in the chat
  starters: [], // quick questions shown before the first message (empty: from your videos, then sensible defaults)
  leadForm: true, // offer a "leave your details" card when a visitor wants a quote or a call
  language: 'auto',
  avatar: { mode: 'orb', skin: '#c68863', hair: '#2b1d16', shirt: '#e4002b', bg: '#111111', voiceId: '', localVoice: '', photo: '', face: null },
  voiceOn: true,
  explainPage: true, // in the widget: with no page video, the avatar explains the page the visitor is on
  tour: 'auto', // on a website page: auto = play the page tour right away, ask = offer "Watch tour" or "Chat", off
  accent: '#e4002b',
  position: 'right',
};

function bot(row) {
  if (!row) return null;
  const settings = { ...DEFAULT_SETTINGS, ...J(row.settings, {}) };
  settings.avatar = { ...DEFAULT_SETTINGS.avatar, ...(settings.avatar || {}) };
  const limits = { ...(plans[row.plan] || plans.starter), ...J(row.limits, {}) };
  return { ...row, settings, limits };
}
const clip = (r) => r && { ...r, triggers: J(r.triggers, []) };

const q = {
  botByKey: (key) => bot(db.prepare('SELECT * FROM bots WHERE key=?').get(key)),
  botById: (id) => bot(db.prepare('SELECT * FROM bots WHERE id=?').get(id)),
  bots: () => db.prepare('SELECT * FROM bots ORDER BY id').all().map(bot),
  clips: (botId) => db.prepare('SELECT * FROM clips WHERE bot_id=? ORDER BY sort, id').all(botId).map(clip),
  clip: (botId, id) => clip(db.prepare('SELECT * FROM clips WHERE bot_id=? AND id=?').get(botId, id)),
  kb: (botId) => db.prepare('SELECT * FROM kb WHERE bot_id=? ORDER BY id').all(botId),
  learned: (botId) => db.prepare('SELECT * FROM learned WHERE bot_id=? ORDER BY id').all(botId),
  videoSeconds: (botId, exceptId = 0) => db.prepare("SELECT COALESCE(SUM(duration),0) s FROM clips WHERE bot_id=? AND id<>? AND status<>'failed'").get(botId, exceptId).s,
  usage: (botId, m = month()) => db.prepare('SELECT * FROM usage WHERE bot_id=? AND month=?').get(botId, m) || { messages: 0, voice_secs: 0, stt_secs: 0, ai_in: 0, ai_out: 0 },
  addUsage(botId, f) {
    db.prepare('INSERT INTO usage (bot_id, month) VALUES (?, ?) ON CONFLICT DO NOTHING').run(botId, month());
    const cols = Object.keys(f).filter((k) => ['messages', 'voice_secs', 'stt_secs', 'ai_in', 'ai_out'].includes(k));
    if (!cols.length) return;
    const params = { bot: botId, m: month() };
    for (const c of cols) params[c] = f[c];
    db.prepare(`UPDATE usage SET ${cols.map((c) => `${c}=${c}+@${c}`).join(',')} WHERE bot_id=@bot AND month=@m`).run(params);
  },
  bumpKb: (botId) => db.prepare('UPDATE bots SET kb_version=kb_version+1 WHERE id=?').run(botId),
};

module.exports = { db, q, J, month, DEFAULT_SETTINGS };
