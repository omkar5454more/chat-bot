// Runs the Kokoro voice model in its own thread, so making speech never slows down chat answers.
import { parentPort, workerData } from 'node:worker_threads';

const { env } = await import('@huggingface/transformers');
env.cacheDir = workerData.cacheDir; // keep the model with the data, not in node_modules
const { KokoroTTS } = await import('kokoro-js');
let tts = null;
try {
  tts = await KokoroTTS.from_pretrained(workerData.model, { dtype: workerData.dtype, device: 'cpu' });
  await tts.generate('Hi.', { voice: workerData.voice }); // warm up
  parentPort.postMessage({ ready: true });
} catch (e) { parentPort.postMessage({ ready: false, error: String(e && e.message || e) }); }

// How loud the voice is every 10 ms (RMS): the face's mouth timeline is planned from it.
function loudness(x, rate) {
  const n = Math.max(1, Math.round(rate / 100)), out = [];
  for (let i = 0; i < x.length; i += n) { let s = 0; const e = Math.min(x.length, i + n); for (let j = i; j < e; j++) s += x[j] * x[j]; out.push(Math.sqrt(s / (e - i))); }
  return out;
}

// One job at a time: { id, text, voice, wav } -> writes the WAV file, replies { id, seconds, rms }
parentPort.on('message', async (m) => {
  try {
    const a = await tts.generate(m.text, { voice: m.voice });
    await a.save(m.wav);
    parentPort.postMessage({ id: m.id, seconds: a.audio.length / a.sampling_rate, rms: loudness(a.audio, a.sampling_rate) });
  } catch (e) { parentPort.postMessage({ id: m.id, error: String(e && e.message || e) }); }
});
