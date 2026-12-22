// Free natural voice that runs on this server's CPU: Kokoro (open source, Apache-2.0), no API, no account.
// Answers are spoken sentence by sentence: the first sentence is ready in ~1 s and the rest is made while it plays.
// Each distinct sentence is generated once and cached on disk as MP3.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cfg = require('./config');
const { Gate } = require('./util');

const MODEL = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const DTYPE = process.env.LOCAL_TTS_DTYPE || 'fp32'; // fp32 is the fastest on most laptop/server CPUs (~3x q8)
const off = /^(0|off|false|no)$/i.test(process.env.LOCAL_TTS || '');
let installed = false;
try { require.resolve('kokoro-js'); installed = true; } catch {}
const enabled = () => installed && !off;
const gate = new Gate('voice', Math.max(1, +process.env.LOCAL_TTS_CONCURRENT || 1));

// Friendly names for the owner's voice picker. a = American, b = British; f = female, m = male.
const VOICES = {
  af_heart: 'Heart · warm female (US)', af_bella: 'Bella · bright female (US)', af_nicole: 'Nicole · soft female (US)', af_sarah: 'Sarah · clear female (US)', af_nova: 'Nova · female (US)',
  am_michael: 'Michael · friendly male (US)', am_fenrir: 'Fenrir · deep male (US)', am_puck: 'Puck · upbeat male (US)', am_eric: 'Eric · calm male (US)', am_liam: 'Liam · male (US)',
  bf_emma: 'Emma · female (British)', bf_isabella: 'Isabella · female (British)', bm_george: 'George · male (British)', bm_fable: 'Fable · male (British)', bm_lewis: 'Lewis · male (British)',
};
const DEFAULT_VOICE = process.env.LOCAL_TTS_VOICE || 'af_heart';

// The model runs in a worker thread (voiceworker.mjs) so generating speech never blocks chat answers.
const { Worker } = require('worker_threads');
let ttsP = null, worker = null, seq = 0;
const jobs = new Map();
function load() {
  if (!ttsP) {
    ttsP = new Promise((ok, bad) => {
      const t0 = Date.now();
      worker = new Worker(path.join(__dirname, 'voiceworker.mjs'), { workerData: { model: MODEL, dtype: DTYPE, voice: DEFAULT_VOICE, cacheDir: process.env.MODELS_DIR || path.join(cfg.dataDir, 'models') } });
      worker.on('message', (m) => {
        if ('ready' in m) { if (m.ready) { console.log(`[voice] local voice ready in ${((Date.now() - t0) / 1000).toFixed(1)} s`); ok(); } else bad(new Error(m.error)); return; }
        const j = jobs.get(m.id); if (!j) return; jobs.delete(m.id);
        if (m.error) j.bad(new Error(m.error)); else j.ok({ seconds: m.seconds, rms: m.rms });
      });
      worker.on('error', (e) => { bad(e); for (const j of jobs.values()) j.bad(e); jobs.clear(); });
      worker.on('exit', () => { ttsP = null; worker = null; for (const j of jobs.values()) j.bad(new Error('voice worker stopped')); jobs.clear(); });
      worker.unref();
    }).catch((e) => { ttsP = null; throw e; });
  }
  return ttsP;
}
const generate = (text, voice, wav) => new Promise((ok, bad) => { const id = ++seq; jobs.set(id, { ok, bad }); worker.postMessage({ id, text, voice, wav }); });

// Is this text something Kokoro's English voices can read? (Other languages use the visitor's browser voice.)
const speakable = (text) => { const s = String(text || ''); const latin = (s.match(/[A-Za-z]/g) || []).length; return latin > 0 && latin / Math.max(1, (s.match(/\p{L}/gu) || []).length) > 0.9; };

// Split a reply into spoken parts so the voice never goes quiet mid-answer.
// The voice is made at roughly real time on a laptop CPU (measured ~0.85x), one part after another, while the
// earlier parts play. So every part must be finished before the parts ahead of it have been heard: the first part
// is short (speech starts fast) and each next part may only be a little longer than everything said so far allows.
const RATE = 0.9, BREATH = 6; // RATE: seconds to make one second of speech (with margin); BREATH: ~0.4 s pause, in characters
// On a shared host (Vercel) the voice is made about as slowly as it plays, so the first part is only a few words:
// the face starts talking within about a second while the rest is made in parallel.
const firstLen = () => (cfg.shared ? 24 : 42);
function parts(text) {
  let rest = String(text || '').replace(/\s+/g, ' ').trim();
  const out = []; let said = 0;
  while (rest) {
    const i = out.length;
    // part 0 is short so speech starts fast; part i may only be as long as can be made while the parts before it play
    const budget = Math.round(i === 0 ? firstLen() : said * (1 / RATE - 1) + out[0].length + BREATH * i);
    let k = rest.length;
    if (rest.length > budget * 1.15) {
      // end at a sentence or comma break inside the budget if there is one (natural), else at the last word that fits
      // (a natural break up to 30% past the budget beats a cut mid-phrase: a short breath sounds fine, a broken phrase doesn't)
      const win = rest.slice(0, Math.round(budget * (i ? 1.3 : 1)) + 1); let best = -1;
      for (const m of win.matchAll(/[.!?,;:—–](?= )/g)) {
        const at = m.index + 1; if (at < budget * (i ? 0.35 : 0.5)) continue;
        if (best < 0 || Math.abs(at - budget) < Math.abs(best - budget)) best = at;
      }
      k = best > 0 ? best : Math.max(rest.slice(0, budget + 1).lastIndexOf(' '), 1);
    }
    const p = rest.slice(0, k).trim(); rest = rest.slice(k).trim();
    if (p) { out.push(p.slice(0, 400)); said += p.length; }
  }
  return out;
}


/* Per-character timing for lip movement and captions. Kokoro gives no timestamps, so it is taken from the sound
   itself: rms is how loud the voice is every 10 ms. Where it goes quiet for a while is a real pause (a comma, a full
   stop, a breath), and the letters are spread over the speaking time only, so each word lands where it is really
   said instead of drifting across the pauses. Vowels get a little more time than consonants, as in speech.
   Also returns env: the loudness, 0..100 every 10 ms, so the face can plan the mouth ahead instead of reacting. */
const PAUSE = 12; // 120 ms of quiet is a pause; shorter dips are inside words
function align(text, seconds, rms) {
  const chars = [...text];
  if (!rms || rms.length < 5) { // no sound data: an even spread, as before
    const w = chars.map((ch) => (/\s/.test(ch) ? 0.6 : /[.,!?;:]/.test(ch) ? 2.2 : 1));
    const lead = Math.min(0.12, seconds * 0.04), tail = Math.min(0.25, seconds * 0.06), k = (seconds - lead - tail) / w.reduce((a, b) => a + b, 0);
    const starts = [], ends = []; let t = lead;
    for (const x of w) { starts.push(+t.toFixed(3)); t += x * k; ends.push(+t.toFixed(3)); }
    return { chars: chars.join(''), starts, ends };
  }
  const sorted = [...rms].sort((a, b) => a - b), top = sorted[Math.floor(sorted.length * 0.95)] || 1e-6;
  const env = rms.map((v) => Math.min(1, v / top));
  // speaking frames: louder than a whisper; quiet runs shorter than PAUSE stay part of the speech
  const on = env.map((v) => v > 0.1);
  for (let i = 0; i < on.length;) {
    if (on[i]) { i++; continue; }
    let j = i; while (j < on.length && !on[j]) j++;
    if (i > 0 && j < on.length && j - i < PAUSE) for (let k = i; k < j; k++) on[k] = true;
    i = j;
  }
  const V = []; on.forEach((x, i) => { if (x) V.push(i); });
  if (V.length < 3) return align(text, seconds, null);
  const w = chars.map((ch) => (/[aeiouy]/i.test(ch) ? 1.25 : /[\p{L}\p{N}]/u.test(ch) ? 0.9 : /\s/.test(ch) ? 0.3 : 0));
  const W = w.reduce((a, b) => a + b, 0) || 1, NV = V.length;
  // a place on the speaking-only timeline -> seconds in the audio
  const at = (pos) => { if (pos >= NV) return (V[NV - 1] + 1) / 100; const i = Math.floor(pos); return (V[i] + (pos - i)) / 100; };
  const starts = [], ends = []; let c = 0;
  for (const x of w) {
    const a = (c / W) * NV, b = ((c + x) / W) * NV; c += x;
    const s = at(a), e = x ? Math.max(s, at(Math.max(a, b - 1e-6))) : s;
    starts.push(+s.toFixed(3)); ends.push(+Math.min(seconds, e).toFixed(3));
  }
  return { chars: chars.join(''), starts, ends, env: env.map((v) => Math.round(v * 100)) };
}

// The loudness every 10 ms of a WAV file this voice wrote (for clips made before the timeline was kept).
function wavRms(file) {
  const b = fs.readFileSync(file); if (b.toString('latin1', 0, 4) !== 'RIFF') return null;
  let p = 12, fmt = null;
  while (p + 8 <= b.length) {
    const id = b.toString('latin1', p, p + 4), n = b.readUInt32LE(p + 4), d = p + 8;
    if (id === 'fmt ') fmt = { tag: b.readUInt16LE(d), ch: b.readUInt16LE(d + 2), rate: b.readUInt32LE(d + 4), bits: b.readUInt16LE(d + 14) };
    if (id === 'data' && fmt) {
      const bytes = fmt.bits / 8, frames = Math.floor(Math.min(n, b.length - d) / (bytes * fmt.ch)), step = Math.max(1, Math.round(fmt.rate / 100)), out = [];
      const read = fmt.tag === 3 && fmt.bits === 32 ? (i) => b.readFloatLE(d + i * 4 * fmt.ch) : fmt.bits === 16 ? (i) => b.readInt16LE(d + i * 2 * fmt.ch) / 32768 : null;
      if (!read) return null;
      for (let i = 0; i < frames; i += step) { let s = 0; const e = Math.min(frames, i + step); for (let j = i; j < e; j++) { const v = read(j); s += v * v; } out.push(Math.sqrt(s / (e - i))); }
      return out;
    }
    p = d + n + (n & 1);
  }
  return null;
}

// Returns { url, alignment, seconds, cached }. The same sentence asked twice at once is made once.
const inflight = new Map();
function speak(text, voice) {
  const key = String(voice) + '|' + text;
  if (inflight.has(key)) return inflight.get(key);
  const p = speak_(text, voice).finally(() => inflight.delete(key));
  inflight.set(key, p); return p;
}
const files = () => require('./filestore'); // loaded on first use (it opens the database)
function sharedClip(id, wav, meta) {
  if (!cfg.shared) return null;
  try {
    const m = files().getBlob('_tts/' + id + '.json'); if (!m) return null;
    const w = files().getBlob('_tts/' + id + '.wav'); if (!w) return null;
    fs.writeFileSync(wav, w); fs.writeFileSync(meta, m);
    return { url: '/tts/' + id + '.wav', ...JSON.parse(m.toString('utf8')), cached: true };
  } catch (e) { console.error('[voice] shared read', e.message); return null; }
}
async function speak_(text, voice) {
  text = String(text || '').trim().slice(0, 400);
  voice = VOICES[voice] ? voice : DEFAULT_VOICE;
  const id = 'k-' + crypto.createHash('sha1').update([DTYPE, voice, text].join('|')).digest('hex');
  const mp3 = path.join(cfg.dirs.tts, id + '.mp3'), wav = path.join(cfg.dirs.tts, id + '.wav'), meta = path.join(cfg.dirs.tts, id + '.json');
  if (fs.existsSync(meta)) {
    if (fs.existsSync(wav)) {
      const m = JSON.parse(fs.readFileSync(meta, 'utf8'));
      // made before the mouth timeline was kept: work it out from the sound once, and keep it
      if (m.alignment && !m.alignment.env) { try { const r = wavRms(wav); if (r) { m.alignment = align(text, m.seconds, r); fs.writeFileSync(meta, JSON.stringify(m)); } } catch {} }
      return { url: '/tts/' + id + '.wav', ...m, cached: true };
    }
    if (fs.existsSync(mp3)) return { url: '/tts/' + id + '.mp3', ...JSON.parse(fs.readFileSync(meta, 'utf8')), cached: true }; // made before WAV was the default
  }
  // Shared hosts: another copy may already have made this exact clip; reuse it instead of making it again.
  const shared = sharedClip(id, wav, meta);
  if (shared) return shared;
  await load();
  return gate.run(async () => {
    // Served as the WAV the model writes: converting to MP3 cost ~0.5 s per sentence before the visitor heard anything.
    const tmp = wav + '.part';
    const { seconds, rms } = await generate(text, voice, tmp);
    fs.renameSync(tmp, wav);
    const alignment = align(text, seconds, rms);
    fs.writeFileSync(meta, JSON.stringify({ alignment, seconds }));
    // Shared after the answer is sent, so the visitor doesn't wait for the upload.
    if (cfg.shared) setTimeout(() => { try { files().putBlob('_tts/' + id + '.wav', fs.readFileSync(wav)); files().putBlob('_tts/' + id + '.json', Buffer.from(JSON.stringify({ alignment, seconds }))); } catch (e) { console.error('[voice] share', e.message); } }, 0);
    return { url: '/tts/' + id + '.wav', alignment, seconds, cached: false };
  }, cfg.limits.queueWaitMs);
}

// The first sentence after start-up is ~2x slower (the model warms up), so make one throwaway sentence at start-up instead of on a visitor's time.
async function warm() {
  await load();
  const wav = path.join(cfg.dirs.tts, '_warm.wav');
  try { await gate.run(() => generate('Hello, how can I help you today?', DEFAULT_VOICE, wav), 60000); } finally { fs.rm(wav, () => {}); }
}

module.exports = { enabled, load, warm, speak, parts, speakable, VOICES, DEFAULT_VOICE };
