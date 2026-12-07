// ElevenLabs: avatar speech (with per-character timing for lip-sync),
// speech-to-text (visitor voice + video transcripts), and voice cloning.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cfg = require('./config');

const API = 'https://api.elevenlabs.io/v1';
const enabled = () => !!cfg.eleven.key;
const headers = (extra = {}) => ({ 'xi-api-key': cfg.eleven.key, ...extra });

async function check(res) {
  if (res.ok) return res;
  let msg = res.status + ' ' + res.statusText;
  try { const j = await res.json(); msg = (j.detail && (j.detail.message || j.detail)) || msg; } catch {}
  throw Object.assign(new Error('ElevenLabs: ' + (typeof msg === 'string' ? msg : JSON.stringify(msg))), { status: res.status });
}

// Returns { url, alignment: {chars, starts, ends}, seconds, cached }
async function speak(text, voiceId) {
  const voice = voiceId || cfg.eleven.defaultVoice;
  const id = crypto.createHash('sha1').update([cfg.eleven.model, voice, text].join('|')).digest('hex');
  const mp3 = path.join(cfg.dirs.tts, id + '.mp3'), meta = path.join(cfg.dirs.tts, id + '.json');
  if (fs.existsSync(mp3) && fs.existsSync(meta)) return { url: '/tts/' + id + '.mp3', ...JSON.parse(fs.readFileSync(meta, 'utf8')), cached: true };

  const res = await check(await fetch(`${API}/text-to-speech/${encodeURIComponent(voice)}/with-timestamps?output_format=mp3_44100_64`, {
    method: 'POST', headers: headers({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ text, model_id: cfg.eleven.model }),
  }));
  const j = await res.json();
  const a = j.alignment || j.normalized_alignment || { characters: [], character_start_times_seconds: [], character_end_times_seconds: [] };
  const alignment = { chars: a.characters.join(''), starts: a.character_start_times_seconds, ends: a.character_end_times_seconds };
  const seconds = alignment.ends.length ? alignment.ends[alignment.ends.length - 1] : 0;
  fs.writeFileSync(mp3, Buffer.from(j.audio_base64, 'base64'));
  fs.writeFileSync(meta, JSON.stringify({ alignment, seconds }));
  return { url: '/tts/' + id + '.mp3', alignment, seconds, cached: false };
}

// file: path on disk. Returns { text, seconds, language }
async function transcribe(file, mime = 'audio/mpeg') {
  const fd = new FormData();
  fd.append('model_id', cfg.eleven.sttModel);
  fd.append('file', new Blob([fs.readFileSync(file)], { type: mime }), path.basename(file));
  const res = await check(await fetch(`${API}/speech-to-text`, { method: 'POST', headers: headers(), body: fd }));
  const j = await res.json();
  const words = Array.isArray(j.words) ? j.words : [];
  return { text: (j.text || '').trim(), seconds: words.length ? words[words.length - 1].end || 0 : 0, language: j.language_code || '' };
}

// Instant voice clone from audio samples (paths). Needs an API key with voices_write.
async function cloneVoice(name, files) {
  const fd = new FormData();
  fd.append('name', name);
  fd.append('description', 'Cloned from uploaded videos');
  for (const f of files) fd.append('files', new Blob([fs.readFileSync(f)], { type: 'audio/mpeg' }), path.basename(f));
  const res = await check(await fetch(`${API}/voices/add`, { method: 'POST', headers: headers(), body: fd }));
  return (await res.json()).voice_id;
}

async function listVoices() {
  const res = await check(await fetch(`${API}/voices`, { headers: headers() }));
  const j = await res.json();
  return (j.voices || []).map((v) => ({ id: v.voice_id, name: v.name, category: v.category }));
}

module.exports = { enabled, speak, transcribe, cloneVoice, listVoices };
