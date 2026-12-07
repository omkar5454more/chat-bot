const crypto = require('crypto');

/* ---------- concurrency: a counting semaphore with a bounded wait ---------- */
class Gate {
  constructor(name, max) { this.name = name; this.max = max; this.active = 0; this.queue = []; this.served = 0; this.rejected = 0; }
  async run(fn, waitMs) {
    if (this.active >= this.max) {
      await new Promise((resolve, reject) => {
        const t = setTimeout(() => { this.queue = this.queue.filter((x) => x !== item); this.rejected++; reject(Object.assign(new Error(this.name + ' busy'), { busy: true })); }, waitMs);
        const item = () => { clearTimeout(t); resolve(); };
        this.queue.push(item);
      });
    }
    this.active++;
    try { return await fn(); } finally {
      this.active--; this.served++;
      const next = this.queue.shift(); if (next) next();
    }
  }
  stats() { return { active: this.active, waiting: this.queue.length, max: this.max, served: this.served, rejected: this.rejected }; }
}

/* ---------- per-key sliding-window rate limit (in memory) ---------- */
const hits = new Map();
function rateLimited(key, perMinute) {
  const now = Date.now(), arr = (hits.get(key) || []).filter((t) => now - t < 60000);
  if (arr.length >= perMinute) { hits.set(key, arr); return true; }
  arr.push(now); hits.set(key, arr); return false;
}
setInterval(() => { const now = Date.now(); for (const [k, a] of hits) if (!a.some((t) => now - t < 60000)) hits.delete(k); }, 60000).unref();

/* ---------- live visitor presence (who chatted in the last 2 minutes) ---------- */
const seen = new Map();
const touch = (botId, session) => seen.set(botId + ':' + session, Date.now());
function liveCount(botId) {
  const now = Date.now(); let n = 0;
  for (const [k, t] of seen) { if (now - t > 120000) seen.delete(k); else if (botId == null || k.startsWith(botId + ':')) n++; }
  return n;
}

/* ---------- passwords & signed cookies ---------- */
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
}
function checkPassword(pw, stored) {
  const [salt, h] = String(stored).split(':');
  if (!salt || !h) return false;
  const a = Buffer.from(h, 'hex'), b = crypto.scryptSync(pw, salt, 64);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function sign(value, secret) { return value + '.' + crypto.createHmac('sha256', secret).update(value).digest('base64url'); }
function unsign(signed, secret) {
  const i = String(signed || '').lastIndexOf('.'); if (i < 1) return null;
  const v = signed.slice(0, i);
  const a = Buffer.from(sign(v, secret)), b = Buffer.from(signed);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? v : null;
}
function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); }
  return out;
}

/* ---------- text helpers + BM25 retrieval ---------- */
const STOP = new Set('a an the is are was were be been do does did i you your we our us to of in on for and or what how can could my me it its be with about this that there from at by as if so any have has'.split(' '));
const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const tokens = (s) => norm(s).split(' ').filter((w) => w && !STOP.has(w));
const qhash = (s) => crypto.createHash('sha1').update(norm(s)).digest('hex');

function chunk(text, size = 900) {
  const paras = String(text).split(/\n{2,}/), out = []; let cur = '';
  for (const p of paras) {
    if ((cur + '\n\n' + p).length > size && cur) { out.push(cur); cur = ''; }
    if (p.length > size) { for (let i = 0; i < p.length; i += size) out.push(p.slice(i, i + size)); } else cur = cur ? cur + '\n\n' + p : p;
  }
  if (cur) out.push(cur);
  return out;
}

// docs: [{text, ...}] -> top k by BM25 score against query
function bm25(docs, query, k = 8) {
  const qt = [...new Set(tokens(query))]; if (!qt.length || !docs.length) return [];
  const toks = docs.map((d) => tokens(d.text)), N = docs.length;
  const avg = toks.reduce((s, t) => s + t.length, 0) / N || 1;
  const df = Object.fromEntries(qt.map((w) => [w, toks.filter((t) => t.includes(w)).length]));
  return docs.map((d, i) => {
    const tf = {}; for (const w of toks[i]) tf[w] = (tf[w] || 0) + 1;
    let s = 0;
    for (const w of qt) { if (!tf[w]) continue; const idf = Math.log(1 + (N - df[w] + 0.5) / (df[w] + 0.5)); s += idf * (tf[w] * 2.2) / (tf[w] + 1.2 * (0.25 + 0.75 * toks[i].length / avg)); }
    return { ...d, score: s };
  }).filter((d) => d.score > 0).sort((a, b) => b.score - a.score).slice(0, k);
}

// overlap ratio of query tokens found in text (0..1)
function overlap(query, text) {
  const qt = new Set(tokens(query)); if (!qt.size) return 0;
  const tt = new Set(tokens(text)); let h = 0; for (const w of qt) if (tt.has(w)) h++;
  return h / Math.max(qt.size, 2);
}

module.exports = { Gate, rateLimited, touch, liveCount, hashPassword, checkPassword, sign, unsign, cookies, norm, tokens, qhash, chunk, bm25, overlap };
