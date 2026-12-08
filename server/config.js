// All runtime settings come from environment variables (see .env.example).
const path = require('path');

const num = (v, d) => (v === undefined || v === '' || isNaN(+v) ? d : +v);
const DATA = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));

module.exports = {
  port: num(process.env.PORT, 3000),
  publicUrl: (process.env.PUBLIC_URL || '').replace(/\/$/, ''),
  dataDir: DATA,
  dirs: {
    incoming: path.join(DATA, 'incoming'),
    media: path.join(DATA, 'media'),
    tts: path.join(DATA, 'tts'),
  },
  sessionSecret: process.env.SESSION_SECRET || '',
  admin: { email: process.env.ADMIN_EMAIL || '', password: process.env.ADMIN_PASSWORD || '' },

  claude: {
    model: process.env.BOT_CLAUDE_MODEL || 'claude-opus-5-5',
    effort: process.env.BOT_CLAUDE_EFFORT || 'low', // chat replies: low keeps answers fast and cheap
    enabled: !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN),
  },
  gemini: {
    key: process.env.GEMINI_API_KEY || '',
    // One model, or several separated by commas: the first is tried, the next ones take over
    // when it is slow (see AI_HEDGE_MS), busy or failing. Lite models answer chat in ~2 s.
    models: (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite,gemini-3.1-flash-lite').split(',').map((s) => s.trim()).filter(Boolean),
    get model() { return this.models[0]; },
    // How much the model thinks before answering: minimal | low | medium | high. Empty (default): model default.
    thinking: String(process.env.GEMINI_THINKING || '').toUpperCase(),
  },
  ai: {
    timeoutMs: num(process.env.AI_TIMEOUT_MS, 12000), // a chat answer never waits longer than this
    hedgeMs: num(process.env.AI_HEDGE_MS, 1200), // no answer yet after this: also ask the next model, use whichever is first
  },
  // claude | gemini. Empty: Claude if its key is set, else Gemini if its key is set.
  aiProvider: (process.env.AI_PROVIDER || '').toLowerCase(),
  eleven: {
    key: process.env.ELEVENLABS_API_KEY || '',
    model: process.env.ELEVENLABS_TTS_MODEL || 'eleven_flash_v2_5',
    sttModel: process.env.ELEVENLABS_STT_MODEL || 'scribe_v1',
    defaultVoice: process.env.ELEVENLABS_DEFAULT_VOICE || 'JBFqnCBsd6RMkjVDRZzb',
  },

  // Simli (optional): a live, lip-synced face streamed to the visitor, driven by this server's own voice audio.
  // The key stays here; the browser only gets a short-lived session token.
  simli: {
    key: process.env.SIMLI_API_KEY || '',
    faceId: process.env.SIMLI_FACE_ID || '14c60d62-6ebf-424d-b626-1f4f91c33b04', // Simli's stock face "Anna" until your own is ready
    maxSessionSecs: num(process.env.SIMLI_MAX_SESSION_SECS, 600),
    maxIdleSecs: num(process.env.SIMLI_MAX_IDLE_SECS, 90),
  },

  // Tavus (optional): a live face that speaks the assistant's answers with its own voice and matching lips.
  // The key stays here; each visitor gets one short conversation, ended when they leave.
  tavus: {
    key: process.env.TAVUS_API_KEY || '',
    faceId: process.env.TAVUS_FACE_ID || 'refaf3628ea7', // stock face "Evan" until another is picked in Avatar & voice
    maxCallSecs: num(process.env.TAVUS_MAX_CALL_SECS, 300),
  },

  // Concurrency: how many calls of each kind run at once across all bots.
  // Extra requests wait in a queue up to queueWaitMs, then get a friendly "busy" reply.
  limits: {
    aiConcurrent: num(process.env.MAX_CONCURRENT_AI, 24),
    ttsConcurrent: num(process.env.MAX_CONCURRENT_TTS, 5), // match your ElevenLabs plan's concurrency
    sttConcurrent: num(process.env.MAX_CONCURRENT_STT, 4),
    videoJobs: num(process.env.MAX_CONCURRENT_VIDEO_JOBS, 2),
    queueWaitMs: num(process.env.QUEUE_WAIT_MS, 20000),
    visitorPerMinute: num(process.env.VISITOR_MSGS_PER_MIN, 12),
    uploadMaxMB: num(process.env.UPLOAD_MAX_MB, 500),
  },
};
