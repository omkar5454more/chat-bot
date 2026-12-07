// Background video processing: convert -> poster -> audio -> transcript -> suggested questions.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const cfg = require('./config');
const { db, q } = require('./db');
const { Gate } = require('./util');
const media = require('./media');
const voice = require('./voice');
const brain = require('./brain');
const files = require('./filestore');

const gate = new Gate('video', cfg.limits.videoJobs);
const set = (id, f) => db.prepare(`UPDATE clips SET ${Object.keys(f).map((k) => k + '=@' + k).join(',')} WHERE id=@id`).run({ ...f, id });
const incomingPath = (clipId) => path.join(cfg.dirs.incoming, 'clip-' + clipId);

function botDir(botId) { const d = path.join(cfg.dirs.media, String(botId)); fs.mkdirSync(d, { recursive: true }); return d; }

async function process_(clipId) {
  const clip = db.prepare('SELECT * FROM clips WHERE id=?').get(clipId);
  const src = incomingPath(clipId);
  if (!clip || !fs.existsSync(src)) return;
  set(clipId, { status: 'processing', error: null });
  const dir = botDir(clip.bot_id), base = clipId + '-' + crypto.randomBytes(4).toString('hex');
  try {
    const info = await media.probe(src);
    await media.transcode(src, path.join(dir, base + '.mp4'), { hasAudio: info.hasAudio });
    await media.poster(path.join(dir, base + '.mp4'), path.join(dir, base + '.jpg'), Math.min(0.5, info.duration / 2));
    let say = clip.say;
    if (info.hasAudio) {
      await media.audio(src, path.join(dir, base + '.mp3'), 600);
      if (!say && voice.enabled()) {
        try { say = (await voice.transcribe(path.join(dir, base + '.mp3'))).text; } catch (e) { console.error('[jobs] transcript', e.message); }
      }
    }
    let triggers = JSON.parse(clip.triggers || '[]');
    if (!triggers.length && say && clip.role === 'answer') {
      try { triggers = await brain.suggestTriggers(say, clip.title); } catch (e) { console.error('[jobs] triggers', e.message); }
    }
    // remove the files of a video this one replaces
    for (const old of [clip.video, clip.poster, clip.video && clip.video.replace(/\.mp4$/, '.mp3')]) if (old) { fs.rm(path.join(cfg.dirs.media, old), () => {}); files.remove(old); }
    // shared mode: keep the new files in the database so every copy of the app can serve them
    for (const f of [base + '.mp4', base + '.jpg', base + '.mp3']) if (fs.existsSync(path.join(dir, f))) files.save(clip.bot_id + '/' + f);
    set(clipId, { status: 'ready', video: clip.bot_id + '/' + base + '.mp4', poster: clip.bot_id + '/' + base + '.jpg', say, triggers: JSON.stringify(triggers), duration: info.duration });
    q.bumpKb(clip.bot_id);
  } catch (e) {
    console.error('[jobs] clip', clipId, e.message);
    set(clipId, { status: 'failed', error: String(e.message).slice(0, 300) });
  } finally {
    fs.rm(src, () => {});
  }
}

function enqueue(clipId) {
  set(clipId, { status: 'queued' });
  gate.run(() => process_(clipId), 24 * 3600 * 1000).catch((e) => console.error('[jobs]', e.message));
}

// After a restart, pick up anything that was mid-way.
function resume() {
  for (const c of db.prepare("SELECT id FROM clips WHERE status IN ('queued','processing')").all()) {
    if (fs.existsSync(incomingPath(c.id))) enqueue(c.id);
    else if (cfg.shared) continue; // another copy of the app may be processing it right now
    else set(c.id, { status: 'failed', error: 'Server restarted before processing finished. Upload again.' });
  }
}

// Audio samples for voice cloning: the bot's clip audio, longest first, up to ~4 minutes.
function cloneSamples(botId) {
  const rows = db.prepare("SELECT video, duration FROM clips WHERE bot_id=? AND status='ready' AND video IS NOT NULL ORDER BY duration DESC").all(botId);
  const out = []; let total = 0;
  for (const r of rows) {
    const f = path.join(cfg.dirs.media, r.video.replace(/\.mp4$/, '.mp3'));
    if (fs.existsSync(f)) { out.push(f); total += r.duration; }
    if (total > 240 || out.length >= 8) break;
  }
  return { files: out, seconds: total };
}

module.exports = { enqueue, resume, incomingPath, cloneSamples, gate };
