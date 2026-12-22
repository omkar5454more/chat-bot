const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const cfg = require('./config');
const plans = require('./plans');
const { db, q, J } = require('./db');
const U = require('./util');
const media = require('./media');
const voice = require('./voice');
const brain = require('./brain');
const jobs = require('./jobs');
const local = require('./localvoice');
const files = require('./filestore');
if (local.enabled()) local.warm().catch((e) => console.error('[voice] local voice failed to load:', e.message));

if (!cfg.sessionSecret || cfg.sessionSecret.length < 16) {
  console.warn('[warn] SESSION_SECRET is missing or short; using a random one (admins are logged out on restart).');
  cfg.sessionSecret = crypto.randomBytes(32).toString('hex');
}
if (cfg.admin.email && cfg.admin.password && !db.prepare('SELECT 1 FROM admins WHERE email=?').get(cfg.admin.email.toLowerCase())) {
  db.prepare('INSERT INTO admins (email, pass, created_at) VALUES (?,?,?)').run(cfg.admin.email.toLowerCase(), U.hashPassword(cfg.admin.password), Date.now());
}

const ttsGate = new U.Gate('tts', cfg.limits.ttsConcurrent);
const sttGate = new U.Gate('stt', cfg.limits.sttConcurrent);
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY || 'loopback');
// gzip text responses (pages, scripts, JSON). Videos and speech audio are left alone so seeking (range requests) keeps working.
app.use(require('compression')({ filter: (req, res) => !/^\/(media|tts)\//.test(req.path) && require('compression').filter(req, res) }));
app.use(express.json({ limit: '1mb' }));

const PUB = path.join(__dirname, '..', 'public');
const err = (res, code, msg) => res.status(code).json({ error: msg });
const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => { console.error('[http]', req.method, req.path, e.message); if (!res.headersSent) err(res, e.status && e.status < 500 ? e.status : 500, e.expose ? e.message : 'Something went wrong.'); });
const fail = (status, message) => Object.assign(new Error(message), { status, expose: true });

// Shared mode (several copies of the app, e.g. Vercel): a voice file made on one copy may not exist on the copy the
// browser asks next, so the audio travels inside the reply instead (32-bit float WAV -> 16-bit PCM, half the size).
function wav16(buf) {
  if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.readUInt16LE(20) !== 3 || buf.readUInt16LE(34) !== 32) return buf;
  const rate = buf.readUInt32LE(24), ch = buf.readUInt16LE(22);
  let off = 12, data = null;
  while (off + 8 <= buf.length) { const id = buf.toString('latin1', off, off + 4), n = buf.readUInt32LE(off + 4); if (id === 'data') { data = buf.subarray(off + 8, off + 8 + n); break; } off += 8 + n + (n & 1); }
  if (!data) return buf;
  const samples = data.length >> 2, out = Buffer.alloc(44 + samples * 2);
  out.write('RIFF', 0, 'latin1'); out.writeUInt32LE(36 + samples * 2, 4); out.write('WAVEfmt ', 8, 'latin1');
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(ch, 22); out.writeUInt32LE(rate, 24);
  out.writeUInt32LE(rate * ch * 2, 28); out.writeUInt16LE(ch * 2, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36, 'latin1'); out.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(data.readFloatLE(i * 4) * 32767))), 44 + i * 2);
  return out;
}
function inlineUrl(u) {
  if (!cfg.shared || typeof u !== 'string' || !u.startsWith('/tts/')) return u;
  const f = path.join(cfg.dirs.tts, path.basename(u));
  if (!fs.existsSync(f)) return u;
  const wav = /\.wav$/i.test(f);
  return 'data:' + (wav ? 'audio/wav' : 'audio/mpeg') + ';base64,' + (wav ? wav16(fs.readFileSync(f)) : fs.readFileSync(f)).toString('base64');
}

/* ================= static ================= */
app.use('/media', files.fetchMissing, express.static(cfg.dirs.media, { maxAge: '30d', immutable: true, fallthrough: false }));
app.use('/tts', express.static(cfg.dirs.tts, { maxAge: '30d', immutable: true, fallthrough: false }));
app.use(express.static(PUB, { maxAge: '5m', index: false }));
// 3D character mode: three.js and three-vrm (MIT), served from node_modules
const NM = path.join(__dirname, '..', 'node_modules');
app.use('/vendor/three/addons', express.static(path.join(NM, 'three', 'examples', 'jsm'), { maxAge: '7d' }));
app.use('/vendor/three', express.static(path.join(NM, 'three', 'build'), { maxAge: '7d' }));
app.use('/vendor/three-vrm', express.static(path.join(NM, '@pixiv', 'three-vrm', 'lib'), { maxAge: '7d' }));
// Pages link their CSS and JS with a version (the file's last change), so browsers always get matching files.
const versioned = (page) => {
  const ver = (f) => { try { return Math.round(fs.statSync(path.join(PUB, f)).mtimeMs).toString(36); } catch { return '0'; } };
  return fs.readFileSync(path.join(PUB, page), 'utf8').replace(/(href|src)="\/([\w-]+\.(?:css|js))"/g, (m, attr, f) => `${attr}="/${f}?v=${ver(f)}"`);
};
const embedPage = (req, res) => res.set({ 'Content-Security-Policy': 'frame-ancestors *', 'Cache-Control': 'no-cache' }).type('html').send(versioned('embed.html'));
app.get('/embed/:key', embedPage);
app.get('/b/:key', embedPage);
app.get(['/', '/admin', '/admin/*'], (req, res) => res.set('Cache-Control', 'no-cache').type('html').send(versioned('admin.html')));
app.get('/health', (req, res) => res.json({ ok: true }));

/* ================= public (visitor) API ================= */
const publicBot = (req) => { const b = q.botByKey(req.params.key); if (!b) throw fail(404, 'Bot not found'); return b; };
const clipOut = (c) => c && c.video ? { id: c.id, title: c.title, url: '/media/' + c.video, poster: c.poster ? '/media/' + c.poster : null, duration: c.duration } : null;
// "page" clips list URL paths, one per line: /pricing, /services/* (prefix), or * (every page).
function pageClip(clips, url) {
  let path = '/';
  try { path = new URL(String(url || ''), 'http://x').pathname.replace(/\/+$/, '') || '/'; } catch {}
  let best = null, bestLen = -1;
  for (const c of clips) {
    if (c.role !== 'page' || c.status !== 'ready' || !c.video) continue;
    for (let p of String(c.pages || '').split('\n').map((x) => x.trim()).filter(Boolean)) {
      try { if (/^https?:/i.test(p)) p = new URL(p).pathname; } catch {}
      const star = p.endsWith('*'); p = p.replace(/\*$/, '').replace(/\/+$/, '') || (star ? '' : '/');
      const hit = star ? path.startsWith(p) : path === p;
      if (hit && p.length > bestLen) { best = c; bestLen = p.length; }
    }
  }
  return best;
}
const pagePath = (u) => { if (!u) return ''; try { return new URL(String(u), 'http://x').pathname.slice(0, 200) || '/'; } catch { return ''; } };
// How the avatar speaks: 'server' = ElevenLabs, 'local' = free voice on this server, 'browser' = the visitor's browser voice.
const voiceMode = (b, left) => (!b.settings.voiceOn ? false : voice.enabled() && left.voice > 0 ? 'server' : local.enabled() && left.voice > 0 ? 'local' : 'browser');
function localSpeech(b, left, text, wanted) {
  if (wanted === false || voiceMode(b, left) !== 'local' || !local.speakable(text)) return null;
  const parts = local.parts(text);
  // Start making every piece now, one after the other; the visitor's requests join them instead of waiting from zero.
  const v = b.settings.avatar.localVoice;
  parts.reduce((chain, p) => chain.then(() => local.speak(p, v)), Promise.resolve()).catch(() => {});
  return { parts };
}
// Non-English replies (Hindi, Hinglish, ...) are read by a native voice in the visitor's browser,
// from the pronunciation copy the AI writes (Hindi words in Devanagari), so the accent is right.
const LANGS = ['auto', 'en', 'hinglish', 'hi'];
const reqLang = (v) => (LANGS.includes(v) ? v : 'auto');
const BCP = { hi: 'hi-IN', bn: 'bn-IN', ta: 'ta-IN', te: 'te-IN', mr: 'mr-IN', gu: 'gu-IN', kn: 'kn-IN', ml: 'ml-IN', pa: 'pa-IN', ur: 'ur-IN' };
function speechFor(b, left, r, wanted) {
  const lang = String(r.lang || 'en');
  if (lang.startsWith('en')) return localSpeech(b, left, r.reply, wanted);
  if (wanted === false || !voiceMode(b, left)) return null;
  // Hindi voice needs Devanagari; if the AI didn't write it, an Indian English voice reads the Roman text instead.
  if (lang === 'hi' && !/[ऀ-ॿ]/.test(r.say || '')) return { browser: true, text: r.reply, lang: 'en-IN' };
  return { browser: true, text: r.say || r.reply, lang: BCP[lang] || lang };
}
const LEAD_THANKS = 'Thanks! Our team has your details and will be in touch soon. Anything else I can help with?';
// Short things a person says while they think, so a visitor never sits in silence. Made once per voice, then instant.
const FILLERS = ['Good question, one sec.', 'Sure, let me check.', 'Hmm, let me think.', 'Okay, give me a moment.', 'Right, let me look that up.'];
const HANDOFF = "Of course. Let me connect you with someone from our team. Pick whatever's easiest for you below.";
const CAM_ON = "Great, I can see you now. Ask me anything, or show me what you're working on.";
function warmLines() {
  if (!local.enabled()) return;
  const voices = new Set(q.bots().map((b) => b.settings.avatar.localVoice || local.DEFAULT_VOICE));
  (async () => { for (const v of voices) for (const t of [...FILLERS, HANDOFF, CAM_ON]) { try { await local.speak(t, v); } catch {} } })();
}
setTimeout(warmLines, 15000);
const capLeft = (b) => {
  const u = q.usage(b.id), L = b.limits;
  return { messages: L.messages - u.messages, voice: L.voiceMinutes * 60 - u.voice_secs, stt: L.sttMinutes * 60 - u.stt_secs };
};

app.get('/api/b/:key/config', wrap(async (req, res) => {
  const b = publicBot(req), clips = q.clips(b.id).filter((c) => c.status === 'ready'), left = capLeft(b), s = b.settings;
  // A face video made from the avatar photo (on the free GPU) is a calm, mouth-closed loop: it serves as both the idle
  // and the talking loop, so answers without their own video show her listening, never fake lip movement.
  const role = (r) => clipOut(clips.find((c) => c.role === r) || (r === 'idle' && s.avatar.faceClip ? clips.find((c) => c.id === s.avatar.faceClip) : null));
  // The widget loader on the client's website reads this (public, read-only, no cookies).
  res.set({ 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
  const starters = (s.starters || []).filter(Boolean);
  const fromClips = clips.filter((c) => c.role === 'answer' && c.triggers[0]).map((c) => c.triggers[0]);
  const { photo, face, vrm, videoFace, videoLips, simliFace, tavusFace, faceClip, ...av } = s.avatar;
  // The lip-sync sheet, for the chat. Gestures made from a gestures video that has since been replaced or removed are
  // left out (the mouth then shows on the listening video only, until the lip-sync is built again).
  const lipsOut = (L, g) => {
    const o = { ...L, sheet: '/media/' + L.sheet };
    if (L.gesture && (!g || g.url !== L.gesture)) { delete o.tp; delete o.tc; delete o.gesture; }
    return o;
  };
  // Live lip-sync (Simli) needs the key and a voice made on this server (its audio drives the face).
  // Without them the bot falls back to the presenter videos, or the orb.
  const simliOn = av.mode === 'simli' && simliReady(b, left);
  if (av.mode === 'simli' && !simliOn) av.mode = role('idle') && role('talking') ? 'video' : 'orb';
  // Tavus speaks the answer text with its own voice, so it needs only the key and a bot that still has messages left.
  const tavusOn = av.mode === 'tavus' && !!cfg.tavus.key && left.messages > 0;
  if (av.mode === 'tavus' && !tavusOn) av.mode = role('idle') && role('talking') ? 'video' : 'orb';
  res.json({
    name: b.name, company: s.company || b.name, greeting: s.greeting, tagline: s.tagline, accent: s.accent, position: s.position,
    avatar: tavusOn ? { ...av, mode: 'tavus', tavusUrl: `/api/b/${b.key}/tavus` } : simliOn ? { ...av, mode: 'simli', simliToken: `/api/b/${b.key}/simli` } : { ...av, mode: av.mode === 'photo' && !(photo && face) ? 'orb' : (av.mode === 'video' || av.mode === 'orb') && role('idle') && role('talking') ? 'video' : av.mode === 'video' ? 'orb' : av.mode === '3d' && !vrm ? 'orb' : av.mode, vrm: vrm ? '/media/' + vrm : null, photo: photo ? '/media/' + photo : null, face: photo ? face : null, idle: role('idle'), talking: role('talking'), videoFace: role('idle') ? videoFace || null : null, videoLips: videoLips && videoLips.sheet && role('idle') && (!videoLips.idle || (videoLips.idle === role('idle').url && role('talking') && videoLips.talking === role('talking').url)) ? lipsOut(videoLips, role('gesture')) : null },
    intro: clipOut(pageClip(clips, req.query.page)) || role('intro'),
    pageVideo: !!pageClip(clips, req.query.page),
    fullVideo: !!s.fullVideo, subtitles: s.subtitles !== false,
    explainPage: !!s.explainPage, tour: s.explainPage ? (['auto', 'ask', 'off'].includes(s.tour) ? s.tour : 'auto') : 'off',
    chips: (starters.length ? starters : fromClips.length ? fromClips : ['What services do you offer?', 'Can I see your work?', 'How much does it cost?', 'How do we get started?']).slice(0, 6),
    actions: { email: s.email || '', phone: s.phone || '', whatsapp: String(s.whatsapp || '').replace(/[^\d]/g, ''), booking: /^https:\/\//i.test(s.bookingUrl || '') ? s.bookingUrl : '' },
    leadForm: s.leadForm !== false,
    // 'server' = ElevenLabs, 'browser' = the visitor's browser's own free voice / speech recognition, false = off.
    voice: voiceMode(b, left), leadThanks: LEAD_THANKS, fillers: FILLERS, handoff: HANDOFF, camOn: CAM_ON,
    mic: voice.enabled() && left.stt > 0 ? 'server' : 'browser',
    open: left.messages > 0,
  });
}));

// Live lip-sync (Simli): a short-lived session token for one visitor. The API key never leaves this server.
// Every session spends Simli minutes, so it is rate-limited per visitor and capped in length and idle time.
function simliReady(b, left) { const m = voiceMode(b, left); return !!cfg.simli.key && (m === 'server' || m === 'local'); }
app.post('/api/b/:key/simli', wrap(async (req, res) => {
  const b = publicBot(req), left = capLeft(b);
  if (b.settings.avatar.mode !== 'simli' || !simliReady(b, left) || left.messages <= 0) throw fail(400, 'Live avatar is off.');
  if (U.rateLimited('simli:' + req.ip, 4)) throw fail(429, 'Please try again in a minute.');
  const r = await fetch('https://api.simli.ai/compose/token', {
    method: 'POST', headers: { 'x-simli-api-key': cfg.simli.key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ faceId: b.settings.avatar.simliFace || cfg.simli.faceId, handleSilence: true, maxSessionLength: cfg.simli.maxSessionSecs, maxIdleTime: cfg.simli.maxIdleSecs }),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) { console.error('[simli] token', r.status, (await r.text()).slice(0, 200)); throw fail(502, 'Live avatar is unavailable.'); }
  const j = await r.json();
  if (j.warnings && j.warnings.length) console.warn('[simli]', j.warnings.join('; '));
  res.set('Cache-Control', 'no-store').json({ token: j.session_token });
}));

// Live face (Tavus): one short conversation per visitor. Its "echo" setup makes the face say exactly our answer
// text (Gemini still writes the answers). The key never leaves this server. The free plan allows one conversation
// at a time, so a visitor's previous conversation is ended before a new one starts, and every one is time-capped.
const TAVUS = 'https://tavusapi.com/v2';
const tavusFetch = (path, opts = {}) => fetch(TAVUS + path, { ...opts, headers: { 'x-api-key': cfg.tavus.key, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000) });
let tavusPalId = null;
async function tavusPal(faceId) {
  if (tavusPalId) return tavusPalId;
  const NAME = 'Video chatbot (echo)';
  const l = await tavusFetch('/pals?limit=100');
  if (l.ok) { const j = await l.json(); const f = (j.data || []).find((p) => (p.pal_name || p.persona_name) === NAME && p.pipeline_mode === 'echo'); if (f) return (tavusPalId = f.pal_id || f.persona_id); }
  const r = await tavusFetch('/pals', { method: 'POST', body: JSON.stringify({ pal_name: NAME, pipeline_mode: 'echo', default_face_id: faceId }) });
  if (!r.ok) { console.error('[tavus] create pal', r.status, (await r.text()).slice(0, 300)); throw fail(502, 'Live avatar is unavailable.'); }
  const j = await r.json(); return (tavusPalId = j.pal_id || j.persona_id);
}
const tavusMine = new Map(); // conversation id -> visitor ip (only conversations made here can be ended through this server)
const tavusEnd = (id) => { tavusMine.delete(id); return tavusFetch(`/conversations/${id}/end`, { method: 'POST' }).catch(() => {}); };
app.post('/api/b/:key/tavus', wrap(async (req, res) => {
  const b = publicBot(req), left = capLeft(b);
  if (b.settings.avatar.mode !== 'tavus' || !cfg.tavus.key || left.messages <= 0) throw fail(400, 'Live avatar is off.');
  if (U.rateLimited('tavus:' + req.ip, 4)) throw fail(429, 'Please try again in a minute.');
  for (const [id, ip] of tavusMine) if (ip === req.ip) await tavusEnd(id);
  const face = b.settings.avatar.tavusFace || cfg.tavus.faceId;
  const r = await tavusFetch('/conversations', { method: 'POST', body: JSON.stringify({
    pal_id: await tavusPal(face), face_id: face, conversation_name: 'Chatbot: ' + b.name,
    properties: { max_call_duration: cfg.tavus.maxCallSecs, participant_left_timeout: 5, participant_absent_timeout: 60 },
  }) });
  if (!r.ok) { const t = (await r.text()).slice(0, 300); console.error('[tavus] conversation', r.status, t); throw fail(r.status === 400 && /concurrent/i.test(t) ? 429 : 502, 'Live avatar is busy or unavailable.'); }
  const j = await r.json();
  tavusMine.set(j.conversation_id, req.ip);
  res.set('Cache-Control', 'no-store').json({ id: j.conversation_id, url: j.conversation_url });
}));
app.post('/api/b/:key/tavus/end', express.text({ type: '*/*' }), wrap(async (req, res) => {
  let id = ''; try { id = String((typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}).id || ''); } catch {}
  if (tavusMine.has(id)) await tavusEnd(id);
  res.json({ ok: true });
}));

// The greeting is fixed text, so its speech is generated once and then served from cache.
app.post('/api/b/:key/greet', wrap(async (req, res) => {
  const b = publicBot(req), left = capLeft(b);
  if (!(b.settings.voiceOn && voice.enabled() && left.voice > 0) || req.body.voice === false) return res.json({ text: b.settings.greeting, speech: localSpeech(b, left, b.settings.greeting, req.body.voice) });
  try {
    const sp = await ttsGate.run(() => voice.speak(b.settings.greeting, b.settings.avatar.voiceId), cfg.limits.queueWaitMs);
    if (!sp.cached) q.addUsage(b.id, { voice_secs: sp.seconds });
    res.json({ text: b.settings.greeting, speech: { url: inlineUrl(sp.url), alignment: sp.alignment, seconds: sp.seconds } });
  } catch (e) { console.error('[tts]', e.message); res.json({ text: b.settings.greeting, speech: null }); }
}));

app.post('/api/b/:key/ask', wrap(async (req, res) => {
  const b = publicBot(req), t0 = Date.now();
  const question = String(req.body.q || '').trim().slice(0, 600);
  const session = String(req.body.session || '').replace(/[^\w-]/g, '').slice(0, 40) || 'anon';
  if (!question) throw fail(400, 'Empty question');
  if (U.rateLimited(b.id + ':' + req.ip, cfg.limits.visitorPerMinute)) throw fail(429, "You're sending messages very fast. Take a breath and try again in a moment.");
  U.touch(b.id, session);
  const left = capLeft(b);
  if (left.messages <= 0) return res.json({ id: 0, reply: `I'm taking a short break. ${b.settings.contact ? 'Please reach the team at ' + b.settings.contact + '.' : 'Please check back soon.'}`, clip: null, sure: false, followups: [], speech: null });

  const history = (Array.isArray(req.body.history) ? req.body.history : []).slice(-8).map((h) => ({ role: h && h.role === 'bot' ? 'bot' : 'user', text: String((h && h.text) || '').slice(0, 600) }));
  const page = req.body.page && typeof req.body.page === 'object' ? { url: String(req.body.page.url || '').slice(0, 500), title: String(req.body.page.title || '').slice(0, 200) } : null;
  // Personal touches: the visitor's first name (if they gave it) and, with their camera on, one snapshot (never stored).
  const name = String(req.body.name || '').replace(/[^\p{L}\p{M} '.-]/gu, '').trim().slice(0, 40);
  const img = typeof req.body.image === 'string' && /^[A-Za-z0-9+/=]+$/.test(req.body.image) && req.body.image.length < 400000 ? req.body.image : null;
  const r = await brain.answer(b, question, history, page, reqLang(req.body.lang), { name: name || null, image: img });
  const c = r.clip ? q.clip(b.id, r.clip) : null;
  const clip = clipOut(c);

  let speech = null;
  const wantVoice = req.body.voice !== false && b.settings.voiceOn && voice.enabled() && left.voice > 0;
  // A clip speaks for itself; otherwise the avatar says the reply.
  if (wantVoice && !clip && r.reply) {
    try {
      speech = await ttsGate.run(() => voice.speak(r.say || r.reply, b.settings.avatar.voiceId), cfg.limits.queueWaitMs);
      if (!speech.cached) q.addUsage(b.id, { voice_secs: speech.seconds });
    } catch (e) { console.error('[tts]', e.message); speech = null; }
  }
  if (!clip && r.reply && !speech) speech = speechFor(b, left, r, req.body.voice);
  q.addUsage(b.id, { messages: 1 });
  const id = db.prepare('INSERT INTO log (bot_id, session, q, a, clip_id, sure, done, source, ms, page, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(b.id, session, question, r.reply, c ? c.id : null, r.sure ? 1 : 0, r.sure ? 1 : 0, r.source, Date.now() - t0, pagePath(page && page.url), Date.now()).lastInsertRowid;
  res.json({ id, reply: r.reply, clip, sure: r.sure, intent: r.intent || brain.guessIntent(question), followups: r.followups || [], speech: speech && (speech.parts || speech.browser ? speech : { url: inlineUrl(speech.url), alignment: speech.alignment, seconds: speech.seconds }) });
}));

// Free local voice: speak one part of something the bot said (its greeting or a recent answer), as cached MP3.
app.post('/api/b/:key/say', wrap(async (req, res) => {
  const b = publicBot(req), left = capLeft(b), text = String(req.body.text || '').trim();
  if (voiceMode(b, left) !== 'local') throw fail(400, 'Voice is off.');
  if (!text || text.length > 400) throw fail(400, 'Nothing to say.');
  if (U.rateLimited('say:' + b.id + ':' + req.ip, 60)) throw fail(429, 'Too many requests.');
  // The answer may have been written by another copy of this app a moment ago (shared hosts run several):
  // if it isn't here yet, fetch the latest from the shared database once before refusing.
  const allowed = () => b.settings.greeting.includes(text) || LEAD_THANKS.includes(text) || FILLERS.includes(text) || text === HANDOFF || text === CAM_ON || !!db.prepare('SELECT 1 FROM log WHERE bot_id=? AND created_at>? AND instr(a, ?)>0 LIMIT 1').get(b.id, Date.now() - 30 * 60000, text);
  let ok = allowed();
  if (!ok && cfg.shared && db.sync) { try { db.sync(); } catch {} ok = allowed(); }
  if (!ok) throw fail(403, 'The voice only reads what the assistant said.');
  const sp = await local.speak(text, b.settings.avatar.localVoice);
  if (!sp.cached) q.addUsage(b.id, { voice_secs: sp.seconds });
  res.json({ url: inlineUrl(sp.url), alignment: sp.alignment, seconds: sp.seconds });
}));

// Explain the page the visitor is on. The widget sends the page's visible text.
app.post('/api/b/:key/explain', wrap(async (req, res) => {
  const b = publicBot(req), t0 = Date.now();
  const session = String(req.body.session || '').replace(/[^\w-]/g, '').slice(0, 40) || 'anon';
  if (U.rateLimited('explain:' + b.id + ':' + req.ip, 6)) throw fail(429, 'Please try again in a minute.');
  const left = capLeft(b);
  if (left.messages <= 0) throw fail(429, 'The chat is taking a break.');
  const page = { url: String(req.body.url || '').slice(0, 500), title: String(req.body.title || '').slice(0, 200), text: String(req.body.text || '').replace(/\s+/g, ' ').trim().slice(0, 6000) };
  const pc = pageClip(q.clips(b.id).filter((c) => c.status === 'ready'), page.url);
  if (pc) return res.json({ id: 0, reply: pc.say ? pc.say.split(/(?<=[.!?])\s/)[0] : pc.title, clip: clipOut(pc), points: [], followups: [], speech: null });
  if (page.text.length < 40) return res.json({ id: 0, reply: b.settings.greeting, clip: null, points: [], followups: [], speech: null });
  const r = await brain.explainPage(b, page, reqLang(req.body.lang));
  let speech = null;
  if (req.body.voice !== false && b.settings.voiceOn && voice.enabled() && left.voice > 0) {
    try { speech = await ttsGate.run(() => voice.speak(r.say || r.reply, b.settings.avatar.voiceId), cfg.limits.queueWaitMs); if (!speech.cached) q.addUsage(b.id, { voice_secs: speech.seconds }); } catch (e) { console.error('[tts]', e.message); speech = null; }
  }
  if (!speech) speech = speechFor(b, left, r, req.body.voice);
  if (r.source !== 'cache' && r.source !== 'greeting') q.addUsage(b.id, { messages: 1 });
  const id = db.prepare('INSERT INTO log (bot_id, session, q, a, clip_id, sure, done, source, ms, page, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(b.id, session, '[page tour] ' + (page.title || page.url), r.reply, null, 1, 1, 'page', Date.now() - t0, pagePath(page.url), Date.now()).lastInsertRowid;
  res.json({ id, reply: r.reply, clip: null, points: r.points || [], followups: r.followups, speech: speech && (speech.parts || speech.browser ? speech : { url: inlineUrl(speech.url), alignment: speech.alignment, seconds: speech.seconds }) });
}));

// A visitor leaves their details (quote, call back, question for the team).
app.post('/api/b/:key/lead', wrap(async (req, res) => {
  const b = publicBot(req);
  if (U.rateLimited('lead:' + b.id + ':' + req.ip, 5)) throw fail(429, 'Please try again in a minute.');
  const t = (k, n) => String(req.body[k] || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
  const lead = { name: t('name', 120), email: t('email', 160).toLowerCase(), phone: t('phone', 40), need: t('need', 1500), intent: ['lead', 'contact'].includes(req.body.intent) ? req.body.intent : 'lead', page: pagePath(t('page', 500)) };
  if (!lead.name) throw fail(400, 'Please add your name.');
  if (!/^\S+@\S+\.\S+$/.test(lead.email) && lead.phone.replace(/\D/g, '').length < 7) throw fail(400, 'Please add an email or a phone number so we can reach you.');
  const session = String(req.body.session || '').replace(/[^\w-]/g, '').slice(0, 40);
  const id = db.prepare('INSERT INTO leads (bot_id, session, name, email, phone, need, page, intent, created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(b.id, session, lead.name, lead.email, lead.phone, lead.need, lead.page, lead.intent, Date.now()).lastInsertRowid;
  console.log(`[lead] bot ${b.id}: new lead #${id}`);
  res.json({ ok: true, id });
}));

app.post('/api/b/:key/rate', wrap(async (req, res) => {
  const b = publicBot(req), id = +req.body.id, rating = Math.sign(+req.body.rating || 0);
  const session = String(req.body.session || '').replace(/[^\w-]/g, '').slice(0, 40);
  const row = db.prepare('SELECT * FROM log WHERE id=? AND bot_id=? AND session=?').get(id, b.id, session);
  if (!row) throw fail(404, 'Not found');
  db.prepare('UPDATE log SET rating=?, done=? WHERE id=?').run(rating, rating < 0 ? 0 : row.sure, id);
  // Self-learning: a played clip the visitor found helpful learns this wording as one of its questions.
  if (rating > 0 && row.clip_id) {
    const c = q.clip(b.id, row.clip_id);
    if (c && c.triggers.length < 30 && !c.triggers.some((t) => U.norm(t) === U.norm(row.q))) {
      db.prepare('UPDATE clips SET triggers=? WHERE id=?').run(JSON.stringify([...c.triggers, row.q]), c.id);
      q.bumpKb(b.id);
    }
  }
  res.json({ ok: true });
}));

// Visitor voice input: raw audio body (webm/ogg/mp4/wav), up to ~60 s.
app.post('/api/b/:key/stt', express.raw({ type: ['audio/*', 'video/webm', 'application/octet-stream'], limit: '4mb' }), wrap(async (req, res) => {
  const b = publicBot(req);
  if (!voice.enabled()) throw fail(400, 'Voice input is off.');
  if (capLeft(b).stt <= 0) throw fail(403, 'Voice input limit reached for this month. Please type instead.');
  if (U.rateLimited('stt:' + b.id + ':' + req.ip, 8)) throw fail(429, 'Too many voice messages. Try again in a minute.');
  if (!req.body || !req.body.length) throw fail(400, 'No audio received.');
  const mime = String(req.headers['content-type'] || 'audio/webm').split(';')[0];
  const ext = { 'audio/webm': 'webm', 'video/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav' }[mime] || 'webm';
  const tmp = path.join(cfg.dirs.incoming, 'stt-' + crypto.randomBytes(6).toString('hex') + '.' + ext);
  fs.writeFileSync(tmp, req.body);
  try {
    const r = await sttGate.run(() => voice.transcribe(tmp, mime), cfg.limits.queueWaitMs);
    q.addUsage(b.id, { stt_secs: Math.max(1, r.seconds) });
    res.json({ text: r.text });
  } finally { fs.rm(tmp, () => {}); }
}));

/* ================= admin auth ================= */
const COOKIE = 'vb_admin';
function admin(req) {
  const v = U.unsign(U.cookies(req)[COOKIE], cfg.sessionSecret); if (!v) return null;
  const [id, exp] = v.split('|'); if (+exp < Date.now()) return null;
  return db.prepare('SELECT id, email FROM admins WHERE id=?').get(+id) || null;
}
function login(res, id) {
  const val = U.sign(id + '|' + (Date.now() + 14 * 864e5), cfg.sessionSecret);
  res.set('Set-Cookie', `${COOKIE}=${encodeURIComponent(val)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${14 * 86400}${cfg.publicUrl.startsWith('https') ? '; Secure' : ''}`);
}
const needAdmin = (req, res, next) => { req.admin = admin(req); if (!req.admin) return err(res, 401, 'Please log in.'); next(); };

app.get('/api/admin/me', (req, res) => {
  const a = admin(req);
  res.json({ admin: a, needsSetup: !db.prepare('SELECT 1 FROM admins').get(), claude: !!brain.provider(), ai: brain.provider(), voice: voice.enabled(), localVoice: local.enabled(), tavus: !!cfg.tavus.key, simli: !!cfg.simli.key, model: brain.aiName() });
});
app.post('/api/admin/setup', wrap(async (req, res) => {
  if (db.prepare('SELECT 1 FROM admins').get()) throw fail(403, 'Already set up.');
  const email = String(req.body.email || '').trim().toLowerCase(), pw = String(req.body.password || '');
  if (!/^\S+@\S+\.\S+$/.test(email) || pw.length < 10) throw fail(400, 'Enter an email and a password of at least 10 characters.');
  const id = db.prepare('INSERT INTO admins (email, pass, created_at) VALUES (?,?,?)').run(email, U.hashPassword(pw), Date.now()).lastInsertRowid;
  login(res, id); res.json({ ok: true });
}));
app.post('/api/admin/login', wrap(async (req, res) => {
  if (U.rateLimited('login:' + req.ip, 10)) throw fail(429, 'Too many attempts. Wait a minute.');
  const row = db.prepare('SELECT * FROM admins WHERE email=?').get(String(req.body.email || '').trim().toLowerCase());
  if (!row || !U.checkPassword(String(req.body.password || ''), row.pass)) throw fail(401, 'Wrong email or password.');
  login(res, row.id); res.json({ ok: true });
}));
app.post('/api/admin/logout', (req, res) => { res.set('Set-Cookie', `${COOKIE}=; Path=/; Max-Age=0`); res.json({ ok: true }); });

/* ================= admin API ================= */
const A = express.Router();
A.use(needAdmin);
const botOf = (req) => { const b = q.botById(+req.params.id); if (!b) throw fail(404, 'Bot not found'); return b; };
const upload = multer({ dest: cfg.dirs.incoming, limits: { fileSize: cfg.limits.uploadMaxMB * 1024 * 1024 } });
const textUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 20 } });
const lines = (v) => (Array.isArray(v) ? v : String(v || '').split('\n')).map((s) => String(s).trim()).filter(Boolean).slice(0, 30);
const ROLES = ['answer', 'intro', 'page', 'fallback', 'idle', 'talking', 'gesture'];

function usageView(b) {
  const u = q.usage(b.id), L = b.limits;
  return {
    month: { messages: u.messages, voiceMin: +(u.voice_secs / 60).toFixed(1), sttMin: +(u.stt_secs / 60).toFixed(1), aiIn: u.ai_in, aiOut: u.ai_out },
    videoMin: +(q.videoSeconds(b.id) / 60).toFixed(1), limits: L, live: U.liveCount(b.id),
  };
}

// The stock Tavus faces this account may use (for the picker in Avatar & voice).
A.get('/tavus/faces', wrap(async (req, res) => {
  if (!cfg.tavus.key) return res.json([]);
  const r = await tavusFetch('/faces?face_type=system&limit=100');
  if (!r.ok) throw fail(502, 'Tavus is unavailable.');
  res.json(((await r.json()).data || []).map((f) => ({ id: f.face_id, name: f.face_name })));
}));
A.get('/bots', wrap(async (req, res) => res.json(q.bots().map((b) => ({ id: b.id, key: b.key, name: b.name, plan: b.plan, usage: usageView(b) })))));
A.post('/bots', wrap(async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 60) || 'New bot';
  const plan = plans[req.body.plan] ? req.body.plan : 'starter';
  const key = crypto.randomBytes(9).toString('base64url');
  const id = db.prepare('INSERT INTO bots (key, name, plan, created_at) VALUES (?,?,?,?)').run(key, name, plan, Date.now()).lastInsertRowid;
  res.json({ id, key });
}));
A.get('/bots/:id', wrap(async (req, res) => {
  const b = botOf(req);
  res.json({ bot: { id: b.id, key: b.key, name: b.name, plan: b.plan, settings: b.settings, limits: b.limits, overrides: J(db.prepare('SELECT limits FROM bots WHERE id=?').get(b.id).limits, {}) },
    clips: q.clips(b.id).map((c) => ({ ...c, url: c.video ? '/media/' + c.video : null, posterUrl: c.poster ? '/media/' + c.poster : null })),
    kb: q.kb(b.id).map((k) => ({ id: k.id, title: k.title, chars: k.text.length, preview: k.text.slice(0, 200), source: k.source })),
    sites: db.prepare('SELECT * FROM sites WHERE bot_id=? ORDER BY id').all(b.id),
    learned: q.learned(b.id), usage: usageView(b), plans });
}));
A.patch('/bots/:id', wrap(async (req, res) => {
  const b = botOf(req), f = {};
  if (req.body.name) f.name = String(req.body.name).trim().slice(0, 60);
  if (req.body.plan && plans[req.body.plan]) f.plan = req.body.plan;
  if (req.body.settings && typeof req.body.settings === 'object') {
    const cur = J(db.prepare('SELECT settings FROM bots WHERE id=?').get(b.id).settings, {}), s = req.body.settings, out = { ...cur };
    for (const k of ['greeting', 'tagline', 'persona', 'contact', 'language', 'position', 'company', 'email', 'phone', 'whatsapp', 'bookingUrl']) if (k in s) out[k] = String(s[k] || '').trim().slice(0, k === 'persona' ? 4000 : 400);
    if ('voiceOn' in s) out.voiceOn = !!s.voiceOn;
    if ('explainPage' in s) out.explainPage = !!s.explainPage;
    if ('fullVideo' in s) out.fullVideo = !!s.fullVideo;
    if ('subtitles' in s) out.subtitles = !!s.subtitles;
    if ('leadForm' in s) out.leadForm = !!s.leadForm;
    if (['auto', 'ask', 'off'].includes(s.tour)) out.tour = s.tour;
    if (s.autoRender && typeof s.autoRender === 'object') out.autoRender = { on: s.autoRender.on !== false, min: Math.max(2, Math.min(20, +s.autoRender.min || 2)) };
    if ('starters' in s) out.starters = lines(s.starters).map((x) => x.slice(0, 80)).slice(0, 6);
    if (/^#[0-9a-f]{6}$/i.test(s.accent || '')) out.accent = s.accent;
    if (s.avatar && typeof s.avatar === 'object') {
      const av = { ...(cur.avatar || {}) };
      if (['orb', 'animated', 'video', 'photo', '3d', 'simli', 'tavus'].includes(s.avatar.mode)) av.mode = s.avatar.mode;
      if ('tavusFace' in s.avatar) av.tavusFace = /^r[a-z0-9]{6,24}$/i.test(String(s.avatar.tavusFace || '')) ? String(s.avatar.tavusFace) : '';
      if ('simliFace' in s.avatar) av.simliFace = /^[A-Za-z0-9-]{8,64}$/.test(String(s.avatar.simliFace || '')) ? String(s.avatar.simliFace) : '';
      if ('localVoice' in s.avatar && local.VOICES[s.avatar.localVoice]) av.localVoice = s.avatar.localVoice;
      // Who the presenter is: the voice always matches (a man never speaks with a woman's voice, and the other way round).
      if (['male', 'female', ''].includes(s.avatar.gender)) av.gender = s.avatar.gender;
      if (av.gender === 'male' && !/^[ab]m_/.test(av.localVoice || '')) av.localVoice = 'am_michael';
      if (av.gender === 'female' && !/^[ab]f_/.test(av.localVoice || '')) av.localVoice = 'af_heart';
      // Face position on the avatar photo, found in the browser when the photo is uploaded (fractions of width/height).
      if ('face' in s.avatar) {
        const f = s.avatar.face, ok = (v) => typeof v === 'number' && isFinite(v) && v >= -0.5 && v <= 1.5;
        const pt = (p) => Array.isArray(p) && p.length === 3 && p.every(ok) ? p.map((v) => +v.toFixed(4)) : null;
        av.face = f && pt(f.mouth) && pt(f.l) && pt(f.r) && ok(f.chin) ? { mouth: pt(f.mouth), l: pt(f.l), r: pt(f.r), chin: +f.chin.toFixed(4), lipH: ok(f.lipH) ? +f.lipH.toFixed(4) : 0.012 } : null;
      }
      for (const k of ['skin', 'hair', 'shirt', 'bg']) if (/^#[0-9a-f]{6}$/i.test(s.avatar[k] || '')) av[k] = s.avatar[k];
      if ('voiceId' in s.avatar) av.voiceId = String(s.avatar.voiceId || '').replace(/[^\w-]/g, '').slice(0, 40);
      out.avatar = av;
    }
    f.settings = JSON.stringify(out);
  }
  if (req.body.limits && typeof req.body.limits === 'object') {
    const L = {}; for (const k of ['clipMaxSeconds', 'videoMinutes', 'voiceMinutes', 'messages', 'sttMinutes']) if (req.body.limits[k] !== '' && req.body.limits[k] != null && !isNaN(+req.body.limits[k])) L[k] = Math.max(0, +req.body.limits[k]);
    f.limits = JSON.stringify(L);
  }
  if (Object.keys(f).length) db.prepare(`UPDATE bots SET ${Object.keys(f).map((k) => k + '=@' + k).join(',')}, kb_version=kb_version+1 WHERE id=@id`).run({ ...f, id: b.id });
  res.json({ ok: true });
}));
A.delete('/bots/:id', wrap(async (req, res) => {
  const b = botOf(req);
  db.prepare('DELETE FROM bots WHERE id=?').run(b.id);
  fs.rm(path.join(cfg.dirs.media, String(b.id)), { recursive: true, force: true }, () => {});
  files.removeDir(String(b.id));
  res.json({ ok: true });
}));

// ---- clips
async function acceptVideo(b, file, clipId) {
  let info;
  try { info = await media.probe(file.path); } catch { fs.rm(file.path, () => {}); throw fail(400, "That file isn't a video we can read. Try MP4, MOV or WebM."); }
  if (!info.hasVideo) { fs.rm(file.path, () => {}); throw fail(400, 'That file has no video track.'); }
  const L = b.limits, secs = info.duration;
  if (secs > L.clipMaxSeconds) { fs.rm(file.path, () => {}); throw fail(400, `This video is ${Math.round(secs)} s. Your plan allows up to ${L.clipMaxSeconds} s per clip. Trim it and upload again.`); }
  const used = q.videoSeconds(b.id, clipId || 0);
  if (used + secs > L.videoMinutes * 60) { fs.rm(file.path, () => {}); throw fail(400, `Not enough video minutes left: ${((L.videoMinutes * 60 - used) / 60).toFixed(1)} of ${L.videoMinutes} min remain and this clip is ${(secs / 60).toFixed(1)} min.`); }
  return info;
}
A.post('/bots/:id/clips', upload.single('video'), wrap(async (req, res) => {
  const b = botOf(req);
  const role = ROLES.includes(req.body.role) ? req.body.role : 'answer';
  const title = String(req.body.title || '').trim().slice(0, 120) || (req.file ? req.file.originalname.replace(/\.[^.]+$/, '') : 'Untitled');
  let info = null;
  if (req.file) info = await acceptVideo(b, req.file);
  else if (!String(req.body.say || '').trim()) throw fail(400, 'Add a video file, or write a script for a text-only answer.');
  const sort = (db.prepare('SELECT MAX(sort) m FROM clips WHERE bot_id=?').get(b.id).m || 0) + 1;
  const id = db.prepare('INSERT INTO clips (bot_id, title, role, pages, triggers, say, status, duration, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(b.id, title, role, lines(req.body.pages).join('\n'), JSON.stringify(lines(req.body.triggers)), String(req.body.say || '').slice(0, 8000), req.file ? 'queued' : 'ready', info ? info.duration : 0, sort, Date.now()).lastInsertRowid;
  if (req.file) { fs.renameSync(req.file.path, jobs.incomingPath(id)); jobs.enqueue(id); } else q.bumpKb(b.id);
  res.json({ id });
}));
A.post('/bots/:id/clips/:cid/video', upload.single('video'), wrap(async (req, res) => {
  const b = botOf(req), c = q.clip(b.id, +req.params.cid);
  if (!c) throw fail(404, 'Clip not found');
  if (!req.file) throw fail(400, 'No file.');
  const info = await acceptVideo(b, req.file, c.id);
  db.prepare('UPDATE clips SET duration=? WHERE id=?').run(info.duration, c.id);
  fs.renameSync(req.file.path, jobs.incomingPath(c.id)); jobs.enqueue(c.id);
  res.json({ ok: true });
}));
A.patch('/bots/:id/clips/:cid', wrap(async (req, res) => {
  const b = botOf(req), c = q.clip(b.id, +req.params.cid);
  if (!c) throw fail(404, 'Clip not found');
  const f = {};
  if ('title' in req.body) f.title = String(req.body.title || c.title).slice(0, 120);
  if (ROLES.includes(req.body.role)) f.role = req.body.role;
  if ('triggers' in req.body) f.triggers = JSON.stringify(lines(req.body.triggers));
  if ('pages' in req.body) f.pages = lines(req.body.pages).join('\n');
  if ('say' in req.body) f.say = String(req.body.say || '').slice(0, 8000);
  if ('sort' in req.body) f.sort = +req.body.sort || 0;
  if (Object.keys(f).length) db.prepare(`UPDATE clips SET ${Object.keys(f).map((k) => k + '=@' + k).join(',')} WHERE id=@id`).run({ ...f, id: c.id });
  q.bumpKb(b.id); res.json({ ok: true });
}));
A.delete('/bots/:id/clips/:cid', wrap(async (req, res) => {
  const b = botOf(req), c = q.clip(b.id, +req.params.cid);
  if (!c) throw fail(404, 'Clip not found');
  db.prepare('DELETE FROM clips WHERE id=?').run(c.id);
  db.prepare('UPDATE learned SET clip_id=NULL WHERE clip_id=?').run(c.id);
  for (const f of [c.video, c.poster, c.video && c.video.replace(/\.mp4$/, '.mp3')]) if (f) { fs.rm(path.join(cfg.dirs.media, f), () => {}); files.remove(f); }
  q.bumpKb(b.id); res.json({ ok: true });
}));
A.post('/bots/:id/suggest', wrap(async (req, res) => {
  botOf(req);
  const say = String(req.body.say || '').trim(); if (!say) throw fail(400, 'Write what the video says first.');
  res.json({ questions: await brain.suggestTriggers(say, String(req.body.title || '')) });
}));

// ---- learn from a website
const crawl = require('./crawl');
const siteRuns = new Set();
async function syncSite(siteId) {
  if (siteRuns.has(siteId)) return; siteRuns.add(siteId);
  const site = db.prepare('SELECT * FROM sites WHERE id=?').get(siteId);
  try {
    if (!site) return;
    db.prepare("UPDATE sites SET status='running', error=NULL WHERE id=?").run(site.id);
    const pages = await crawl.crawlSite(site.url, (n) => db.prepare('UPDATE sites SET pages=? WHERE id=?').run(n, site.id));
    if (!pages.length) throw new Error('No readable text found on this site. If it is built entirely in JavaScript, paste the text under Add text instead.');
    const bot = q.botById(site.bot_id); if (!bot) return;
    const src = 'site:' + site.id;
    let profile = '';
    try { profile = await brain.companyProfile(bot, pages.map((p) => `# ${p.title}\n${p.url}\n${p.text}`).join('\n\n')); } catch (e) { console.error('[site] profile', e.message); }
    const now = Date.now();
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM kb WHERE bot_id=? AND source=?').run(bot.id, src);
      const ins = db.prepare('INSERT INTO kb (bot_id, title, text, source, created_at) VALUES (?,?,?,?,?)');
      if (profile) ins.run(bot.id, 'Company profile (from ' + new URL(pages[0].url).hostname + ')', profile, src, now);
      for (const p of pages) ins.run(bot.id, p.title.slice(0, 120), `Page: ${p.url}\n${p.text}`, src, now);
      db.prepare("UPDATE sites SET status='ok', pages=?, last_sync=?, error=NULL WHERE id=?").run(pages.length, now, site.id);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    q.bumpKb(bot.id);
    console.log(`[site] ${site.url}: learned ${pages.length} pages${profile ? ' + company profile' : ''}`);
  } catch (e) {
    console.error('[site]', site && site.url, e.message);
    if (site) db.prepare("UPDATE sites SET status='failed', error=? WHERE id=?").run(String(e.message).slice(0, 300), site.id);
  } finally { siteRuns.delete(siteId); }
}
// Keep learning: re-read every site once a week (checked hourly), and resume any interrupted ones.
const RESYNC_MS = 7 * 86400000;
function resyncDue() {
  for (const s of db.prepare("SELECT id FROM sites WHERE status='queued' OR (status<>'running' AND (last_sync IS NULL OR last_sync < ?))").all(Date.now() - RESYNC_MS)) syncSite(s.id);
}
setTimeout(resyncDue, 10000); setInterval(resyncDue, 3600000).unref();

A.post('/bots/:id/sites', wrap(async (req, res) => {
  const b = botOf(req);
  let u; try { u = crawl.normalizeSite(req.body.url); } catch (e) { throw fail(400, e.message); }
  const existing = db.prepare('SELECT id FROM sites WHERE bot_id=? AND url=?').get(b.id, u.href);
  const id = existing ? existing.id : db.prepare('INSERT INTO sites (bot_id, url, created_at) VALUES (?,?,?)').run(b.id, u.href, Date.now()).lastInsertRowid;
  syncSite(id); res.json({ id });
}));
A.post('/bots/:id/sites/:sid/sync', wrap(async (req, res) => {
  const b = botOf(req), s = db.prepare('SELECT id FROM sites WHERE id=? AND bot_id=?').get(+req.params.sid, b.id);
  if (!s) throw fail(404, 'Not found');
  syncSite(s.id); res.json({ ok: true });
}));
A.delete('/bots/:id/sites/:sid', wrap(async (req, res) => {
  const b = botOf(req), s = db.prepare('SELECT id FROM sites WHERE id=? AND bot_id=?').get(+req.params.sid, b.id);
  if (!s) throw fail(404, 'Not found');
  db.prepare('DELETE FROM kb WHERE bot_id=? AND source=?').run(b.id, 'site:' + s.id);
  db.prepare('DELETE FROM sites WHERE id=?').run(s.id);
  q.bumpKb(b.id); res.json({ ok: true });
}));

// ---- knowledge
A.post('/bots/:id/kb', wrap(async (req, res) => {
  const b = botOf(req), text = String(req.body.text || '').trim();
  if (!text) throw fail(400, 'Paste some text first.');
  const id = db.prepare('INSERT INTO kb (bot_id, title, text, created_at) VALUES (?,?,?,?)').run(b.id, String(req.body.title || '').trim().slice(0, 120) || text.slice(0, 50), text.slice(0, 500000), Date.now()).lastInsertRowid;
  q.bumpKb(b.id); res.json({ id });
}));
A.post('/bots/:id/kb/files', textUpload.array('files'), wrap(async (req, res) => {
  const b = botOf(req); let n = 0;
  for (const f of req.files || []) {
    if (!/\.(txt|md|csv|json|html?)$/i.test(f.originalname)) continue;
    let text = f.buffer.toString('utf8');
    if (/\.html?$/i.test(f.originalname)) text = text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n\n');
    db.prepare('INSERT INTO kb (bot_id, title, text, created_at) VALUES (?,?,?,?)').run(b.id, f.originalname, text.slice(0, 500000), Date.now()); n++;
  }
  q.bumpKb(b.id); res.json({ added: n });
}));
A.delete('/bots/:id/kb/:kid', wrap(async (req, res) => { const b = botOf(req); db.prepare('DELETE FROM kb WHERE id=? AND bot_id=?').run(+req.params.kid, b.id); q.bumpKb(b.id); res.json({ ok: true }); }));

// ---- learning
A.get('/bots/:id/log', wrap(async (req, res) => {
  const b = botOf(req);
  const inbox = db.prepare('SELECT l.*, c.title clip_title FROM log l LEFT JOIN clips c ON c.id=l.clip_id WHERE l.bot_id=? AND l.done=0 AND (l.sure=0 OR l.rating<0) ORDER BY l.id DESC LIMIT 200').all(b.id);
  const recent = db.prepare('SELECT l.*, c.title clip_title FROM log l LEFT JOIN clips c ON c.id=l.clip_id WHERE l.bot_id=? ORDER BY l.id DESC LIMIT 100').all(b.id);
  const s = db.prepare("SELECT COUNT(*) n, SUM(sure) sure, SUM(rating>0) good, SUM(rating<>0) rated, AVG(ms) ms, COUNT(DISTINCT session) sessions FROM log WHERE bot_id=? AND created_at>?").get(b.id, Date.now() - 30 * 864e5);
  const top = db.prepare('SELECT q, COUNT(*) n FROM log WHERE bot_id=? AND created_at>? GROUP BY lower(q) ORDER BY n DESC LIMIT 10').all(b.id, Date.now() - 30 * 864e5);
  res.json({ inbox, recent, stats: s, top });
}));
A.post('/bots/:id/learned', wrap(async (req, res) => {
  const b = botOf(req), question = String(req.body.q || '').trim(), a = String(req.body.a || '').trim();
  const clip = req.body.clip_id ? q.clip(b.id, +req.body.clip_id) : null;
  if (!question || (!a && !clip)) throw fail(400, 'Write an answer or pick a video.');
  db.prepare('INSERT INTO learned (bot_id, q, a, clip_id, created_at) VALUES (?,?,?,?,?)').run(b.id, question.slice(0, 600), (a || clip.title).slice(0, 2000), clip ? clip.id : null, Date.now());
  if (clip && clip.triggers.length < 30 && !clip.triggers.some((t) => U.norm(t) === U.norm(question))) db.prepare('UPDATE clips SET triggers=? WHERE id=?').run(JSON.stringify([...clip.triggers, question]), clip.id);
  if (req.body.log_id) db.prepare('UPDATE log SET done=1 WHERE id=? AND bot_id=?').run(+req.body.log_id, b.id);
  // also close other inbox items asking the same thing
  db.prepare('UPDATE log SET done=1 WHERE bot_id=? AND lower(trim(q))=lower(trim(?))').run(b.id, question);
  q.bumpKb(b.id); res.json({ ok: true });
}));
A.delete('/bots/:id/learned/:lid', wrap(async (req, res) => { const b = botOf(req); db.prepare('DELETE FROM learned WHERE id=? AND bot_id=?').run(+req.params.lid, b.id); q.bumpKb(b.id); res.json({ ok: true }); }));
A.patch('/bots/:id/log/:lid', wrap(async (req, res) => { const b = botOf(req); db.prepare('UPDATE log SET done=? WHERE id=? AND bot_id=?').run(req.body.done ? 1 : 0, +req.params.lid, b.id); res.json({ ok: true }); }));
A.post('/bots/:id/draft', wrap(async (req, res) => { const b = botOf(req); res.json({ text: await brain.draftAnswer(b, String(req.body.q || '').slice(0, 600)) }); }));

// ---- face videos made on a free GPU: a notebook the admin starts (Kaggle/Colab) reads the written answers below,
// speaks them in the bot's voice, lip-syncs the presenter's talking video to them and uploads the result.
// The notebook signs in with a render key: "<bot key>.<secret>"; only a hash of the secret is stored.
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const faceSource = (clips) => ['talking', 'idle'].map((r) => clips.find((c) => c.role === r && c.status === 'ready' && c.video)).find(Boolean);
// The talking video with the mouth closed (lip-synced to silence): the live avatar plays it while it speaks, so the
// real gestures show without the original words moving the jaw under the pasted mouth. Made once per talking video,
// unless a gestures video is already there (made earlier, or uploaded by the owner).
const GESTURE_SECS = 32;
function gestureJob(b) {
  const clips = q.clips(b.id), talking = clips.find((c) => c.role === 'talking' && c.status === 'ready' && c.video);
  if (!talking || clips.some((c) => c.role === 'gesture' && c.status !== 'failed')) return [];
  return [{ type: 'gesture', id: talking.id, title: 'Your talking video with the mouth closed (for gestures while speaking)', text: '', seconds: Math.min(GESTURE_SECS, Math.floor(talking.duration) || GESTURE_SECS) }];
}
const renderJobs = (b) => [
  ...gestureJob(b),
  ...q.clips(b.id).filter((c) => c.role === 'answer' && c.status === 'ready' && !c.video && c.say.trim()).map((c) => ({ type: 'clip', id: c.id, title: c.title, text: c.say })),
  ...q.learned(b.id).filter((l) => !l.clip_id && l.a.trim()).map((l) => ({ type: 'taught', id: l.id, title: l.q, text: l.a })),
];
// Popular answers get a face video too. An AI answer is written fresh for each question, so it can't be lip-synced
// while the visitor waits (that takes minutes on a GPU). But when different visitors keep asking the same thing and
// get a confident answer nobody marked "Not helpful", that answer is kept as a written answer clip: from then on that
// question gets exactly these words (spoken by the avatar), and the notebook turns them into a lip-synced video.
const AUTO_MAX = 40; // at most this many automatic clips per bot, so the GPU queue stays short
const plain = (s) => /^[\x20-\x7E‘-”–—…₹\s]*$/.test(String(s || ''));
// answers the AI wrote (logged under the provider's name, or 'cache' when the same words were served again)
const AI_SOURCES = new Set(['gemini', 'claude', 'cache']);
const autoRenderOf = (b) => { const a = b.settings.autoRender || {}; return { on: a.on !== false, min: Math.max(2, Math.min(20, +a.min || 2)) }; };
function popularAnswers(b) {
  const ar = autoRenderOf(b), clips = q.clips(b.id);
  const taken = new Set([...clips.flatMap((c) => c.triggers.map(U.norm)), ...q.learned(b.id).map((l) => U.norm(l.q))]);
  const rows = db.prepare("SELECT q, a, session, source, sure, rating, clip_id, created_at FROM log WHERE bot_id=? AND created_at>? ORDER BY id").all(b.id, Date.now() - 90 * 864e5);
  const groups = new Map();
  for (const r of rows) {
    const n = U.norm(r.q); if (!n || taken.has(n)) continue;
    const g = groups.get(n) || { n, sessions: new Set(), texts: new Set(), a: '', at: 0, bad: false };
    if (r.rating < 0) g.bad = true; // someone said it wasn't helpful: the inbox handles it, not a video
    if (AI_SOURCES.has(r.source) && r.sure && !r.clip_id && plain(r.q) && plain(r.a) && r.a.length > 20) {
      g.sessions.add(r.session); g.texts.add(r.q.trim()); if (r.created_at >= g.at) { g.a = r.a.trim(); g.at = r.created_at; }
    }
    groups.set(n, g);
  }
  return [...groups.values()].filter((g) => !g.bad && g.a && g.sessions.size >= ar.min).sort((x, y) => y.sessions.size - x.sessions.size || y.at - x.at);
}
function promotePopular(b) {
  const ar = autoRenderOf(b); if (!ar.on) return 0;
  const room = AUTO_MAX - db.prepare("SELECT COUNT(*) n FROM clips WHERE bot_id=? AND origin='popular'").get(b.id).n;
  if (room <= 0) return 0;
  const pick = popularAnswers(b).slice(0, room); if (!pick.length) return 0;
  let sort = (db.prepare('SELECT MAX(sort) m FROM clips WHERE bot_id=?').get(b.id).m || 0);
  const ins = db.prepare("INSERT INTO clips (bot_id, title, role, pages, triggers, say, status, duration, sort, origin, created_at) VALUES (?,?,?,?,?,?,'ready',0,?,'popular',?)");
  for (const g of pick) { const texts = [...g.texts]; ins.run(b.id, texts[texts.length - 1].slice(0, 120), 'answer', '', JSON.stringify(texts.slice(-10)), g.a.slice(0, 8000), ++sort, Date.now()); }
  q.bumpKb(b.id);
  return pick.length;
}
A.get('/bots/:id/render', wrap(async (req, res) => {
  const b = botOf(req); promotePopular(b);
  const face = faceSource(q.clips(b.id)), jobs = renderJobs(b), ar = autoRenderOf(b), photo = (b.settings.avatar || {}).photo;
  const popular = new Set(q.clips(b.id).filter((c) => c.origin === 'popular').map((c) => c.id));
  res.json({ waiting: jobs.length, hasKey: !!b.settings.renderKey, face: face ? { title: face.title, url: '/media/' + face.video } : null, photo: photo ? '/media/' + photo : null, autoRender: ar,
    jobs: jobs.slice(0, 50).map((j) => ({ type: j.type, id: j.id, title: j.title, popular: j.type === 'clip' && popular.has(j.id) })),
    made: db.prepare("SELECT COUNT(*) n FROM clips WHERE bot_id=? AND role='answer' AND video IS NOT NULL AND (origin='popular' OR id IN (SELECT clip_id FROM learned WHERE bot_id=? AND clip_id IS NOT NULL))").get(b.id, b.id).n });
}));
A.post('/bots/:id/render-key', wrap(async (req, res) => {
  const b = botOf(req), secret = crypto.randomBytes(24).toString('base64url');
  const cur = J(db.prepare('SELECT settings FROM bots WHERE id=?').get(b.id).settings, {});
  cur.renderKey = sha(secret);
  db.prepare('UPDATE bots SET settings=? WHERE id=?').run(JSON.stringify(cur), b.id);
  res.json({ key: b.key + '.' + secret }); // shown once; making a new one stops the old one
}));
function renderBot(req) {
  const tok = String(req.get('authorization') || '').replace(/^Bearer\s+/i, '').trim(), dot = tok.indexOf('.');
  if (cfg.shared && db.sync) { try { db.sync(); } catch {} }
  const b = dot > 0 ? q.botByKey(tok.slice(0, dot)) : null, want = b && b.settings.renderKey, got = sha(tok.slice(dot + 1));
  if (!want || want.length !== got.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(got))) throw fail(401, 'Wrong render key. Make a new one in the admin panel (Videos > Face videos).');
  return b;
}
app.get('/api/render/jobs', wrap(async (req, res) => {
  const b = renderBot(req); promotePopular(b);
  const face = faceSource(q.clips(b.id)), av = b.settings.avatar || {};
  // No presenter video yet but an avatar photo: the notebook first makes one from the photo (LivePortrait) and sends it to /api/render/face/0.
  res.json({ bot: b.name, voice: av.localVoice || local.DEFAULT_VOICE, face: face ? '/media/' + face.video : null, photo: !face && av.photo ? '/media/' + av.photo : null,
    driver: '/render/idle-driver.mp4', maxSeconds: b.limits.clipMaxSeconds, jobs: renderJobs(b).slice(0, 100) });
}));
app.post('/api/render/:type/:id', (req, res, next) => { try { req.renderBot = renderBot(req); next(); } catch (e) { err(res, e.status || 500, e.message); } }, upload.single('video'), wrap(async (req, res) => {
  const b = req.renderBot, id = +req.params.id, drop = () => req.file && fs.rm(req.file.path, () => {});
  if (!req.file) throw fail(400, 'No video file.');
  if (req.params.type === 'clip') {
    const c = q.clip(b.id, id);
    if (!c || c.role !== 'answer') { drop(); throw fail(404, 'That answer no longer exists.'); }
    if (c.video) { drop(); throw fail(409, 'That answer already has a video.'); }
    const info = await acceptVideo(b, req.file, c.id);
    db.prepare('UPDATE clips SET duration=? WHERE id=?').run(info.duration, c.id);
    fs.renameSync(req.file.path, jobs.incomingPath(c.id)); jobs.enqueue(c.id);
    return res.json({ ok: true, clip: c.id });
  }
  if (req.params.type === 'taught') {
    const l = db.prepare('SELECT * FROM learned WHERE id=? AND bot_id=?').get(id, b.id);
    if (!l) { drop(); throw fail(404, 'That taught answer no longer exists.'); }
    if (l.clip_id) { drop(); throw fail(409, 'That answer already has a video.'); }
    const info = await acceptVideo(b, req.file);
    const sort = (db.prepare('SELECT MAX(sort) m FROM clips WHERE bot_id=?').get(b.id).m || 0) + 1;
    const cid = db.prepare('INSERT INTO clips (bot_id, title, role, pages, triggers, say, status, duration, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(b.id, l.q.slice(0, 120), 'answer', '', JSON.stringify([l.q]), l.a.slice(0, 8000), 'queued', info.duration, sort, Date.now()).lastInsertRowid;
    db.prepare('UPDATE learned SET clip_id=? WHERE id=?').run(cid, l.id);
    fs.renameSync(req.file.path, jobs.incomingPath(cid)); jobs.enqueue(cid);
    return res.json({ ok: true, clip: cid });
  }
  if (req.params.type === 'gesture') {
    const t = q.clip(b.id, id);
    if (!t || t.role !== 'talking') { drop(); throw fail(404, 'That talking video was replaced. Run the notebook again.'); }
    const info = await acceptVideo(b, req.file);
    // one gestures video at a time: the new one replaces any earlier one
    for (const old of q.clips(b.id).filter((c) => c.role === 'gesture')) {
      db.prepare('DELETE FROM clips WHERE id=?').run(old.id);
      for (const f of [old.video, old.poster, old.video && old.video.replace(/\.mp4$/, '.mp3')]) if (f) { fs.rm(path.join(cfg.dirs.media, f), () => {}); files.remove(f); }
    }
    const sort = (db.prepare('SELECT MAX(sort) m FROM clips WHERE bot_id=?').get(b.id).m || 0) + 1;
    const cid = db.prepare("INSERT INTO clips (bot_id, title, role, pages, triggers, say, status, duration, sort, origin, created_at) VALUES (?,?,?,?,?,?,'queued',?,?,?,?)")
      .run(b.id, 'Avatar: gestures (mouth closed)', 'gesture', '', '[]', '', info.duration, sort, 'gesture:' + t.id, Date.now()).lastInsertRowid;
    fs.renameSync(req.file.path, jobs.incomingPath(cid)); jobs.enqueue(cid);
    return res.json({ ok: true, clip: cid });
  }
  if (req.params.type === 'face') {
    // The presenter loop made from the avatar photo. Becomes the bot's talking (and idle) video.
    if (faceSource(q.clips(b.id))) { drop(); throw fail(409, 'This bot already has a presenter video.'); }
    const info = await acceptVideo(b, req.file);
    const sort = (db.prepare('SELECT MAX(sort) m FROM clips WHERE bot_id=?').get(b.id).m || 0) + 1;
    const cid = db.prepare('INSERT INTO clips (bot_id, title, role, pages, triggers, say, status, duration, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(b.id, 'Presenter (made from photo)', 'talking', '', '[]', '', 'queued', info.duration, sort, Date.now()).lastInsertRowid;
    const cur = J(db.prepare('SELECT settings FROM bots WHERE id=?').get(b.id).settings, {});
    cur.avatar = { ...(cur.avatar || {}), faceClip: cid };
    if (['photo', 'orb', 'video'].includes(cur.avatar.mode)) cur.avatar.mode = 'video';
    db.prepare('UPDATE bots SET settings=? WHERE id=?').run(JSON.stringify(cur), b.id);
    fs.renameSync(req.file.path, jobs.incomingPath(cid)); jobs.enqueue(cid);
    return res.json({ ok: true, clip: cid });
  }
  drop(); throw fail(404, 'Unknown job type.');
}));

// ---- photo avatar: a portrait that talks (animated in the visitor's browser)
const imgUpload = multer({ dest: cfg.dirs.incoming, limits: { fileSize: 12 * 1024 * 1024 } });
A.post('/bots/:id/avatar-photo', imgUpload.single('photo'), wrap(async (req, res) => {
  const b = botOf(req);
  if (!req.file) throw fail(400, 'Choose a photo.');
  const name = 'avatar-' + crypto.randomBytes(4).toString('hex') + '.jpg', dir = path.join(cfg.dirs.media, String(b.id));
  fs.mkdirSync(dir, { recursive: true });
  try { await media.image(req.file.path, path.join(dir, name)); } catch { throw fail(400, "That file isn't an image we can read. Use a JPG, PNG or WebP photo."); } finally { fs.rm(req.file.path, () => {}); }
  const cur = J(db.prepare('SELECT settings FROM bots WHERE id=?').get(b.id).settings, {});
  files.save(b.id + '/' + name);
  const old = cur.avatar && cur.avatar.photo; if (old) { fs.rm(path.join(cfg.dirs.media, old), () => {}); files.remove(old); }
  cur.avatar = { ...(cur.avatar || {}), photo: b.id + '/' + name, face: null };
  db.prepare('UPDATE bots SET settings=? WHERE id=?').run(JSON.stringify(cur), b.id);
  res.json({ url: '/media/' + b.id + '/' + name });
}));

// ---- real-person lip-sync: the mouth sheet built in the owner's browser (public/lipsheet.js) from the two presenter videos.
// The sheet is a WebP/PNG of real mouths; meta says where the mouth sits and how the head moves in the listening video.
function lipMeta(m, idleUrl, talkUrl, mouthUrls = [], gestureUrl = '') {
  const num = (v, lo, hi) => typeof v === 'number' && isFinite(v) && v >= lo && v <= hi;
  if (!m || typeof m !== 'object') return null;
  if (![m.x, m.y].every((v) => num(v, -2000, 4000)) || !num(m.w, 8, 1500) || !num(m.h, 8, 1500) || !num(m.u, 1, 2) || !num(m.fps, 1, 60)) return null;
  if (!Array.isArray(m.base) || !m.base.length || m.base.length > 2000 || !m.base.every((b) => Array.isArray(b) && b.length === 2 && b.every((v) => num(v, -1000, 1000)))) return null;
  if (!Array.isArray(m.tiles) || !m.tiles.length || m.tiles.length > 120) return null;
  const tiles = m.tiles.map((t) => (Array.isArray(t) && num(t[0], 0, 20) && num(t[1], 0, 16384) && num(t[2], 0, 16384) ? [t[0] | 0, t[1] | 0, t[2] | 0, num(t[3], 0, 1) ? +t[3].toFixed(2) : 0, num(t[4], 0, 1) ? +t[4].toFixed(2) : 0] : null));
  if (tiles.some((t) => !t) || !tiles.some((t) => t[0] > 0)) return null;
  // made from the presenter videos that are live now (a sheet from older videos would paste the wrong mouth)
  if (m.idle !== idleUrl || m.talking !== talkUrl) return null;
  // lip: [cx, cy, rx, ry] where the lips sit in the box (fractions); optional
  const lip = Array.isArray(m.lip) && m.lip.length === 4 && m.lip.every((v) => num(v, 0, 1)) ? m.lip.map((v) => +v.toFixed(3)) : undefined;
  // Optional, together: the talking video plays while speaking, with the mouths pasted on it. c: the mouth's centre on
  // the listening video; tp: per talking-video frame [x, y, size, tilt, facing]; tc: its typical [x, y, size].
  let talk = {};
  const c = Array.isArray(m.c) && m.c.length === 2 && m.c.every((v) => num(v, -2000, 4000)) ? m.c : null;
  const tc = Array.isArray(m.tc) && m.tc.length === 3 && num(m.tc[0], -2000, 4000) && num(m.tc[1], -2000, 4000) && num(m.tc[2], 0.2, 5) ? m.tc : null;
  const tpOk = (p) => Array.isArray(p) && p.length === 5 && num(p[0], -2000, 4000) && num(p[1], -2000, 4000) && num(p[2], 0.1, 10) && num(p[3], -1.6, 1.6) && num(p[4], 0, 1);
  if (c && tc && Array.isArray(m.tp) && m.tp.length >= 30 && m.tp.length <= 2000 && m.tp.every(tpOk)) {
    talk = { c: c.map((v) => +v.toFixed(1)), tc: [+tc[0].toFixed(1), +tc[1].toFixed(1), +tc[2].toFixed(3)], tp: m.tp.map((p) => [+p[0].toFixed(1), +p[1].toFixed(1), +p[2].toFixed(3), +p[3].toFixed(4), +p[4].toFixed(2)]) };
  }
  // mouths: the answer video the mouth shapes were taken from, when not the talking video (one of this bot's own)
  const mouths = typeof m.mouths === 'string' && mouthUrls.includes(m.mouths) ? { mouths: m.mouths } : {};
  // gesture: the gestures video (mouth closed) the head tracking was made from, when there is one
  if (talk.tp && typeof m.gesture === 'string' && m.gesture && m.gesture === gestureUrl) talk.gesture = m.gesture;
  else if (talk.tp && m.gesture) talk = {};
  return { x: +m.x.toFixed(1), y: +m.y.toFixed(1), w: +m.w.toFixed(1), h: +m.h.toFixed(1), u: +m.u.toFixed(3), fps: m.fps, base: m.base.map((b) => [+b[0].toFixed(1), +b[1].toFixed(1)]), tiles, lip, ...talk, ...mouths, closedWhenSilent: !!m.closedWhenSilent, idle: idleUrl, talking: talkUrl };
}
A.post('/bots/:id/avatar-lips', imgUpload.single('sheet'), wrap(async (req, res) => {
  const b = botOf(req);
  const drop = () => req.file && fs.rm(req.file.path, () => {});
  if (!req.file) throw fail(400, 'The mouth sheet is missing.');
  const head = fs.readFileSync(req.file.path).subarray(0, 12);
  const ext = head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : head[0] === 0x89 && head.toString('latin1', 1, 4) === 'PNG' ? 'png' : '';
  if (!ext) { drop(); throw fail(400, 'The mouth sheet must be a WebP or PNG image.'); }
  const ready = q.clips(b.id).filter((c) => c.status === 'ready');
  const idle = clipOut(ready.find((c) => c.role === 'idle')), talking = clipOut(ready.find((c) => c.role === 'talking'));
  if (!idle || !talking) { drop(); throw fail(400, 'Upload both presenter videos first.'); }
  const answers = ready.filter((c) => c.role === 'answer').map(clipOut).filter((c) => c && c.url).map((c) => c.url);
  const gesture = clipOut(ready.find((c) => c.role === 'gesture'));
  let meta = null; try { meta = lipMeta(JSON.parse(String(req.body.meta || '')), idle.url, talking.url, answers, gesture ? gesture.url : ''); } catch {}
  if (!meta) { drop(); throw fail(400, 'The lip-sync data was not valid. Reload the page and build it again.'); }
  const name = 'avatar-lips-' + crypto.randomBytes(4).toString('hex') + '.' + ext, dir = path.join(cfg.dirs.media, String(b.id));
  fs.mkdirSync(dir, { recursive: true });
  fs.renameSync(req.file.path, path.join(dir, name));
  files.save(b.id + '/' + name);
  const cur = J(db.prepare('SELECT settings FROM bots WHERE id=?').get(b.id).settings, {});
  const old = cur.avatar && cur.avatar.videoLips && cur.avatar.videoLips.sheet; if (old) { fs.rm(path.join(cfg.dirs.media, old), () => {}); files.remove(old); }
  cur.avatar = { ...(cur.avatar || {}), videoLips: { ...meta, sheet: b.id + '/' + name } };
  db.prepare('UPDATE bots SET settings=? WHERE id=?').run(JSON.stringify(cur), b.id);
  res.json({ ok: true, sheet: '/media/' + b.id + '/' + name, tiles: meta.tiles.length });
}));
A.delete('/bots/:id/avatar-lips', wrap(async (req, res) => {
  const b = botOf(req);
  const cur = J(db.prepare('SELECT settings FROM bots WHERE id=?').get(b.id).settings, {});
  const old = cur.avatar && cur.avatar.videoLips && cur.avatar.videoLips.sheet; if (old) { fs.rm(path.join(cfg.dirs.media, old), () => {}); files.remove(old); }
  if (cur.avatar) delete cur.avatar.videoLips;
  db.prepare('UPDATE bots SET settings=? WHERE id=?').run(JSON.stringify(cur), b.id);
  res.json({ ok: true });
}));

// 3D avatar: a .vrm character (VRoid Studio) or a realistic .glb avatar (Avaturn and similar).
// Checked to be a real glTF before it is kept; we report its licence (VRM) and whether its face can lip-sync.
const vrmUpload = multer({ dest: cfg.dirs.incoming, limits: { fileSize: 60 * 1024 * 1024 } });
A.post('/bots/:id/avatar-vrm', vrmUpload.single('vrm'), wrap(async (req, res) => {
  const b = botOf(req);
  if (!req.file) throw fail(400, 'Choose a .vrm or .glb avatar file.');
  let json = null;
  try {
    const buf = fs.readFileSync(req.file.path);
    if (buf.toString('latin1', 0, 4) !== 'glTF') throw new Error();
    json = JSON.parse(buf.toString('utf8', 20, 20 + buf.readUInt32LE(12)));
    if (!Array.isArray(json.meshes) || !json.meshes.length) throw new Error();
  } catch { fs.rm(req.file.path, () => {}); throw fail(400, "That isn't a 3D avatar file. Export it as .glb (Avaturn) or .vrm (VRoid Studio)."); }
  const ext = json.extensions || {}, meta = (ext.VRMC_vrm && ext.VRMC_vrm.meta) || (ext.VRM && ext.VRM.meta) || null;
  const shapes = new Set(json.meshes.flatMap((m) => (m.extras && m.extras.targetNames) || []));
  const face = meta ? 'vrm' : shapes.has('viseme_aa') ? 'visemes' : shapes.has('jawOpen') ? 'arkit' : 'none';
  const name = 'avatar-' + crypto.randomBytes(4).toString('hex') + (meta ? '.vrm' : '.glb'), dir = path.join(cfg.dirs.media, String(b.id));
  fs.mkdirSync(dir, { recursive: true }); fs.renameSync(req.file.path, path.join(dir, name));
  const cur = J(db.prepare('SELECT settings FROM bots WHERE id=?').get(b.id).settings, {});
  files.save(b.id + '/' + name);
  const old = cur.avatar && cur.avatar.vrm; if (old) { fs.rm(path.join(cfg.dirs.media, old), () => {}); files.remove(old); }
  cur.avatar = { ...(cur.avatar || {}), vrm: b.id + '/' + name };
  db.prepare('UPDATE bots SET settings=? WHERE id=?').run(JSON.stringify(cur), b.id);
  res.json({ url: '/media/' + b.id + '/' + name, face, name: meta ? meta.name || meta.title || '' : '', author: meta ? [].concat(meta.authors || meta.author || []).join(', ') : '', commercial: meta ? meta.commercialUsage || meta.commercialUssageName || '' : '' });
}));

// ---- leads and insights (what the agency wants to see)
A.get('/bots/:id/leads', wrap(async (req, res) => { const b = botOf(req); res.json({ leads: db.prepare('SELECT * FROM leads WHERE bot_id=? ORDER BY id DESC LIMIT 500').all(b.id) }); }));
A.patch('/bots/:id/leads/:lid', wrap(async (req, res) => {
  const b = botOf(req), st = ['new', 'contacted', 'won', 'lost'].includes(req.body.status) ? req.body.status : 'new';
  db.prepare('UPDATE leads SET status=? WHERE id=? AND bot_id=?').run(st, +req.params.lid, b.id); res.json({ ok: true });
}));
A.delete('/bots/:id/leads/:lid', wrap(async (req, res) => { const b = botOf(req); db.prepare('DELETE FROM leads WHERE id=? AND bot_id=?').run(+req.params.lid, b.id); res.json({ ok: true }); }));
A.get('/bots/:id/leads.csv', wrap(async (req, res) => {
  const b = botOf(req), rows = db.prepare('SELECT * FROM leads WHERE bot_id=? ORDER BY id DESC').all(b.id);
  const cell = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const csv = [['Date', 'Name', 'Email', 'Phone', 'Need', 'Type', 'Page', 'Status'].join(','), ...rows.map((l) => [new Date(l.created_at).toISOString(), l.name, l.email, l.phone, l.need, l.intent, l.page, l.status].map(cell).join(','))].join('\r\n');
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="leads-${b.key}.csv"` }).send('\ufeff' + csv);
}));
A.get('/bots/:id/insights', wrap(async (req, res) => {
  const b = botOf(req), since = Date.now() - 30 * 864e5;
  const s = db.prepare("SELECT COUNT(*) n, COUNT(DISTINCT session) sessions, SUM(sure) sure, AVG(ms) ms, SUM(source='page') tours FROM log WHERE bot_id=? AND created_at>?").get(b.id, since);
  const leads = db.prepare('SELECT COUNT(*) n, SUM(status=\'won\') won FROM leads WHERE bot_id=? AND created_at>?').get(b.id, since);
  const daily = db.prepare("SELECT strftime('%Y-%m-%d', created_at/1000, 'unixepoch') d, COUNT(DISTINCT session) chats, COUNT(*) msgs FROM log WHERE bot_id=? AND created_at>? GROUP BY d ORDER BY d").all(b.id, since);
  const leadDaily = db.prepare("SELECT strftime('%Y-%m-%d', created_at/1000, 'unixepoch') d, COUNT(*) n FROM leads WHERE bot_id=? AND created_at>? GROUP BY d").all(b.id, since);
  const pages = db.prepare("SELECT page, COUNT(*) n, COUNT(DISTINCT session) sessions FROM log WHERE bot_id=? AND created_at>? AND page<>'' GROUP BY page ORDER BY n DESC LIMIT 10").all(b.id, since);
  const top = db.prepare("SELECT q, COUNT(*) n FROM log WHERE bot_id=? AND created_at>? AND source<>'page' GROUP BY lower(q) ORDER BY n DESC LIMIT 10").all(b.id, since);
  const unanswered = db.prepare("SELECT COUNT(*) n FROM log WHERE bot_id=? AND done=0 AND (sure=0 OR rating<0)").get(b.id).n;
  const recentLeads = db.prepare('SELECT id, name, email, phone, need, page, status, created_at FROM leads WHERE bot_id=? ORDER BY id DESC LIMIT 5').all(b.id);
  res.json({ stats: { ...s, leads: leads.n || 0, won: leads.won || 0, unanswered }, daily, leadDaily, pages, top, recentLeads });
}));

// ---- voice
A.get('/voices', wrap(async (req, res) => {
  if (!voice.enabled()) return res.json({ voices: [], local: local.enabled() ? Object.entries(local.VOICES).map(([id, name]) => ({ id, name })) : [], localDefault: local.DEFAULT_VOICE, error: local.enabled() ? '' : 'Set ELEVENLABS_API_KEY or install kokoro-js to turn on voice.' });
  try { res.json({ voices: await voice.listVoices() }); } catch (e) { res.json({ voices: [], error: e.message }); }
}));
A.post('/bots/:id/clone-voice', wrap(async (req, res) => {
  const b = botOf(req);
  if (!voice.enabled()) throw fail(400, 'Set ELEVENLABS_API_KEY to turn on voice.');
  const s = jobs.cloneSamples(b.id);
  if (s.seconds < 30) throw fail(400, `Upload at least 30 seconds of video with you talking first (now ${Math.round(s.seconds)} s). One to three minutes gives the best voice.`);
  let id;
  try { id = await voice.cloneVoice(b.name + ' voice', s.files); } catch (e) { throw fail(400, e.message); }
  const cur = J(db.prepare('SELECT settings FROM bots WHERE id=?').get(b.id).settings, {});
  cur.avatar = { ...(cur.avatar || {}), voiceId: id };
  db.prepare('UPDATE bots SET settings=? WHERE id=?').run(JSON.stringify(cur), b.id);
  res.json({ voiceId: id, seconds: Math.round(s.seconds) });
}));
A.post('/bots/:id/preview-voice', wrap(async (req, res) => {
  const b = botOf(req);
  if (!voice.enabled() && local.enabled()) { const sp = await local.speak(String(req.body.text || b.settings.greeting).slice(0, 300), String(req.body.localVoice || b.settings.avatar.localVoice || '')); return res.json({ ...sp, url: inlineUrl(sp.url) }); }
  if (!voice.enabled()) throw fail(400, 'Voice is off.');
  const sp = await ttsGate.run(() => voice.speak(String(req.body.text || b.settings.greeting).slice(0, 300), String(req.body.voiceId || b.settings.avatar.voiceId || '')), cfg.limits.queueWaitMs);
  res.json(sp);
}));

A.get('/system', wrap(async (req, res) => res.json({
  live: U.liveCount(null), gates: { ai: brain.aiGate.stats(), tts: ttsGate.stats(), stt: sttGate.stats(), video: jobs.gate.stats() },
  claude: !!brain.provider(), ai: brain.provider(), voice: voice.enabled(), model: brain.aiName(), effort: brain.provider() === 'claude' ? cfg.claude.effort : '',
})));

app.use('/api/admin', A);
app.use((e, req, res, next) => {
  if (e && e.code === 'LIMIT_FILE_SIZE') return err(res, 413, `File too large. The limit is ${cfg.limits.uploadMaxMB} MB.`);
  console.error('[http]', e && e.message); err(res, 500, 'Something went wrong.');
});

jobs.resume();
app.listen(cfg.port, () => console.log(`Video chatbot running on http://localhost:${cfg.port}  (AI: ${brain.provider() ? brain.provider() + ' ' + brain.aiName() : 'off'}, voice: ${voice.enabled() ? 'ElevenLabs' : local.enabled() ? 'local natural voice (free)' : 'browser (free)'})`));
