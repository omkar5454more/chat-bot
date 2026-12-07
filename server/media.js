// ffmpeg / ffprobe helpers. Arguments are passed as arrays (no shell), so file names can't inject commands.
const { execFile } = require('child_process');

const fs = require('fs');

// Use FFMPEG_PATH/FFPROBE_PATH if set, else the copies bundled via npm (no separate install), else the system ones.
function pick(envVar, bundled, fallback) {
  if (process.env[envVar]) return process.env[envVar];
  try { const p = bundled(); if (p && fs.existsSync(p)) return p; } catch {}
  return fallback;
}
const FFMPEG = pick('FFMPEG_PATH', () => require('ffmpeg-static'), 'ffmpeg');
const FFPROBE = pick('FFPROBE_PATH', () => require('ffprobe-static').path, 'ffprobe');

function run(bin, args, timeoutMs = 15 * 60 * 1000) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message).toString().split('\n').slice(-4).join(' ').trim()));
      resolve(stdout.toString());
    });
  });
}

async function probe(file) {
  const out = await run(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration:stream=codec_type,width,height', '-of', 'json', file], 60000);
  const j = JSON.parse(out);
  const streams = j.streams || [];
  const v = streams.find((s) => s.codec_type === 'video');
  return {
    duration: +((j.format && j.format.duration) || 0),
    hasVideo: !!v, hasAudio: streams.some((s) => s.codec_type === 'audio'),
    width: v ? v.width : 0, height: v ? v.height : 0,
  };
}

// Web-ready H.264/AAC MP4, longest side at most 1280px, moov atom up front for instant streaming.
async function transcode(input, outMp4, { hasAudio = true } = {}) {
  const scale = "scale='if(gt(iw,ih),min(1280,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))'";
  const args = ['-y', '-i', input, '-vf', scale, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
  if (hasAudio) args.push('-c:a', 'aac', '-b:a', '128k', '-ac', '2'); else args.push('-an');
  args.push(outMp4);
  await run(FFMPEG, args);
}

async function poster(input, outJpg, at = 0.5) {
  await run(FFMPEG, ['-y', '-ss', String(at), '-i', input, '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '4', outJpg], 60000);
}

// Mono MP3 for transcription and voice cloning. maxSeconds trims long clips.
async function audio(input, outMp3, maxSeconds = 0) {
  const args = ['-y', '-i', input, '-vn', '-ac', '1', '-ar', '22050', '-b:a', '64k'];
  if (maxSeconds) args.push('-t', String(maxSeconds));
  args.push(outMp3);
  await run(FFMPEG, args, 5 * 60 * 1000);
}

// Avatar photo: any image in, a JPG at most 1100px tall out (EXIF orientation applied by ffmpeg).
async function image(input, outJpg) {
  await run(FFMPEG, ['-y', '-i', input, '-frames:v', '1', '-vf', "scale='min(900,iw)':'min(1100,ih)':force_original_aspect_ratio=decrease", '-q:v', '3', outJpg], 60000);
}

module.exports = { probe, transcode, poster, audio, image };
