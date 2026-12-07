# Video Chatbot

An interactive video chatbot for any website. Visitors tap a question, type it, or say it. The bot plays your recorded video answer when one fits. Otherwise a live avatar speaks the answer, with lip-sync and word-by-word captions. It learns from every conversation.

Visitors need no account. You run it on your own server and paste one line of code into any website.

## What's in it

| Part | What it does |
|---|---|
| **Website widget** | A floating video bubble. Opens a chat panel (full screen on phones). One `<script>` line. |
| **Video answers** | Upload MP4/MOV/WebM. Each is converted for the web, given a thumbnail, transcribed, and given suggested questions automatically. |
| **Live avatar** | Answers out loud when no video fits. Two styles: an animated presenter whose mouth follows every sound, or *video of you* (your own idle and talking loops plus your cloned voice). |
| **Brain** | Gemini (free tier) or Claude picks the right clip or writes a spoken answer from your knowledge, your clips and your taught answers. It never invents facts outside them. |
| **Learns your website** | Enter your company's website under **Knowledge**. The bot reads up to 40 pages (services, about, pricing and contact first; it follows the sitemap and robots.txt), writes a company profile from them, and re-reads the site every week. Only public addresses are read. |
| **Page-aware** | On your website, the widget knows which page the visitor is on. A *Page video* (Role: Page video, with paths like `/pricing` or `/services/*`) plays first on matching pages. With no page video, the avatar reads the page and explains what it's about and how you can help, and an **Explain this page** button is always there. Page explanations are cached, so each page costs one AI call until its text or your knowledge changes. Turn it off in **Avatar & voice**. |
| **Learning** | Unsure or "Not helpful" answers land in an inbox. Teach the right answer once and it's used from then on. When a visitor marks a video "Helpful", their wording is added to that video's questions automatically. |
| **Voice input** | Visitors tap the mic. With ElevenLabs, speech is transcribed on the server (every modern browser). Without it, the browser's own free speech recognition is used (Chrome, Edge, Safari). |
| **Limits** | Per-bot caps: longest clip, total video minutes, avatar-speech minutes, voice-input minutes and messages per month. Plans in `server/plans.js`, overridable per bot. |
| **Many bots** | One server, many bots. Each has its own videos, knowledge, avatar, limits and embed code, for example one per client. |

## What's new (December 2026)

- **Faster answers (~1–2 s):** `GEMINI_MODEL` takes a comma list. The first model is asked; if it hasn't answered in `AI_HEDGE_MS` (2.5 s) or fails, the next one is asked too and the first answer wins. Every chat answer is capped at `AI_TIMEOUT_MS` (12 s). Greetings and thanks are answered instantly without the AI.
- **Answers any question:** company facts still come only from your knowledge; general questions (marketing advice, definitions, small talk) are answered from the AI's general knowledge, with a line on how you can help.
- **Page tour:** on your website the avatar plays a short spoken tour of the page with 3 key points on screen. Choose in **Settings › On your website**: play it automatically (default), offer it, or off. A teaser next to the bubble invites visitors to watch it.
- **Leads:** "Get a quote" button, and a short form offered when a visitor asks about pricing or a call. Leads land in the **Leads** tab (status, CSV export).
- **Quick actions:** Book a call, WhatsApp, Email and Call buttons from **Settings › Contact & leads**.
- **Overview tab:** conversations, leads, chat→lead rate, page tours, top pages and top questions for the last 30 days.
- **Free natural voice:** with no ElevenLabs key, answers are spoken by Kokoro, an open-source voice that runs on your server's CPU in a background thread (15 voices, US/British, pick one under **Avatar & voice**). Speech is made sentence by sentence: the first sentence starts ~1–2.5 s after the answer, the rest is made while it plays, and every sentence is cached. The visitor endpoint only reads text the bot actually said. Needs ~1.5 GB RAM; the model (~325 MB) downloads once into `DATA_DIR/models`.
- **Hindi and Hinglish:** visitors pick Auto, English, Hinglish or हिन्दी in the top bar. Auto spots Hindi (Devanagari) and Hinglish (Hindi typed in English letters) and replies the same way. The chat shows Hinglish in Roman letters, while an Indian Hindi voice on the visitor's device reads a Devanagari copy, so the accent is right and English words stay English. English videos and taught answers are only used for English.
- **3D character avatar:** under **Avatar & voice › 3D character**, upload a realistic `.glb` avatar made from a selfie (for example at avaturn.me; ARKit face shapes or visemes are used for lip-sync) or a `.vrm` character (VRoid Studio: Export › Export as VRM). Compressed files (Draco, Meshopt, KTX2) are supported. Its lips move with every answer, with blinking and head movement. Runs in the visitor's browser with three.js and three-vrm (MIT); if a device can't show 3D, the voice orb shows instead. After upload the studio shows the character's own licence terms, so you can check it allows business use.
- **Story-style widget:** on your website the assistant is a round video bubble with a label; it opens as a tall phone-style video with captions and tap-to-ask choices. The chat opens only when the visitor wants to type.
- **Real-person avatar:** under **Avatar & voice › Real person (video)**, upload a 15 s listening video and a 15–20 s talking video (recording tips are on the page). Until both are in, visitors see a voice orb in your brand colour.
- **Talking photo avatar:** upload a portrait of a team member under **Avatar & voice**. The face is found once in your browser (MediaPipe, free); visitors' browsers animate the jaw, lips, blinking and head movement. Free and light.

## Run it

Requirements: Node.js 22.5+ (any newer version works) and one AI key. ffmpeg comes bundled through npm (set FFMPEG_PATH and FFPROBE_PATH to use your own).

**Free setup:** a Gemini API key from Google AI Studio (aistudio.google.com) is all you need. The avatar then speaks with the visitor's browser voice, and the mic uses the browser's speech recognition. Both cost nothing.

**Best quality:** Claude for answers and ElevenLabs for a natural or cloned voice, automatic video transcripts and server-side voice input.

```bash
cp .env.example .env
```

Fill in `.env`:
- `SESSION_SECRET`: run `openssl rand -hex 32` and paste the result.
- `GEMINI_API_KEY` (free) or `ANTHROPIC_API_KEY`. If both are set, Claude is used unless `AI_PROVIDER=gemini`.
- `ELEVENLABS_API_KEY` (optional): it needs the text_to_speech, speech_to_text, voices_read and voices_write permissions.

```bash
npm install
```

```bash
npm start
```

Open `http://localhost:3000`, create the owner account, create a bot, upload videos, then copy the embed code from **Install**.

### With Docker

```bash
docker compose up -d --build
```

Videos and the database live in the `videobot-data` volume. Put it behind HTTPS (Caddy, Nginx, or your host's load balancer) and set `PUBLIC_URL`.

## How an answer is chosen

1. **Taught answer or exact question match:** instant and free.
2. **Same opening question asked before** (with unchanged knowledge): served from the answer cache.
3. **The AI (Gemini or Claude):** receives your clips, taught answers and the 6 most relevant knowledge passages (BM25 search). It returns the clip to play, the reply, whether it's sure, and 3 follow-up questions. With Claude, the system prompt is cached between visitors to cut cost.
4. **If the AI is busy, rate-limited or down:** a local keyword match, then your fallback clip and contact details.

If an answer has no clip, the avatar speaks the reply: with ElevenLabs if it's set up, otherwise with the browser's built-in voice. ElevenLabs speech for each distinct sentence is generated once and cached on disk, so repeated answers cost nothing.

## Concurrency: how many people at once

The server is stateless per message. Each visitor's browser keeps its own conversation, so Node handles many open chats cheaply. The limits are the outside services, and each has a gate in `.env`:

| Setting | Default | Meaning |
|---|---|---|
| `MAX_CONCURRENT_AI` | 24 | AI calls in flight at once. Keep it within your API rate limits. |
| `MAX_CONCURRENT_TTS` | 5 | Avatar speech generations at once. Set to your ElevenLabs plan's concurrency limit. |
| `MAX_CONCURRENT_STT` | 4 | Voice-input transcriptions at once. |
| `MAX_CONCURRENT_VIDEO_JOBS` | 2 | Video conversions at once (CPU heavy). |
| `QUEUE_WAIT_MS` | 20000 | How long a request waits for a free slot. Past that, the visitor gets a friendly "busy, try again" and the bot uses its local answer. |
| `VISITOR_MSGS_PER_MIN` | 12 | Per-visitor flood protection. |

A rough, unmeasured estimate: one Claude reply takes 2–4 s, and a chatting visitor asks about once every 20–30 s. So 24 AI slots serve roughly 150–300 people chatting at the same moment, per server. Taught, exact and cached answers skip the AI entirely. On the Gemini free tier, Google's request limits, not this server, decide how many people can chat at once. Load-test with your real content before a big launch.

To grow past one server:
- Serve `/media` from a CDN.
- Move `DATA_DIR` media to object storage.
- Move the database from SQLite to Postgres.
- Run several instances behind a load balancer.

The dashboard's top bar shows people chatting now and the slots in use.

## Costs to expect

- **Gemini free tier:** no cost, but with per-minute and per-day request limits set by Google (check AI Studio for your current numbers). When the limit is hit, the bot answers from taught answers, clip matches and keyword search, and says it's busy if nothing fits. On the free tier Google may use your prompts to improve its products, so don't put private customer data in your knowledge base. For a busy public site, turn on billing in AI Studio or use Claude.

- **Claude:** with prompt caching, one answer is roughly 1 cent on Claude Opus 5.5 at low effort (estimate; see your Console usage). Set `BOT_CLAUDE_MODEL` to change the model.
- **ElevenLabs:** billed by characters spoken and minutes transcribed, on your plan. The per-bot monthly caps stop surprises: when a cap is reached the bot keeps working, with captions instead of voice and typing instead of the mic.
- **Video:** storage and bandwidth from your host. Converted clips are H.264 with the longest side at most 1280px.

## Live avatar options

- **Animated presenter** (default): drawn in the browser, so no extra cost or latency. The mouth shape follows the timing ElevenLabs returns for every character. Colours are set in **Avatar & voice**.
- **Video of you:** upload a 10–20 s *Idle* loop (listening, small nods) and a *Talking* loop (talking naturally, no strong gestures). Then click **Clone my voice from my videos**. The bot crossfades between the loops while your cloned voice speaks. Lips aren't exactly in sync with the words; it reads well at widget size.
- **Photoreal real-time avatar** (next step): a talking-head model that lip-syncs your face to any text in real time. This needs a GPU provider streamed over WebRTC. The avatar module (`public/avatar.js`) has a small interface (`speak(url, alignment)`, `stop()`), so a provider can be added as a third mode.

Only clone your own voice, or a voice you have written permission to use.

## Security notes

- Admin login uses an scrypt password hash and a signed, HttpOnly, SameSite=Strict cookie. Login attempts are rate-limited.
- Visitors can only ask, rate their own answers (matched by session) and send short audio clips. Uploads and settings need the admin login.
- ffmpeg runs with argument arrays, never a shell. Uploaded files are probed and rejected if they aren't video.
- Everything a visitor or the model writes is shown as text, never HTML.

## Files

```
server/index.js    HTTP routes: public visitor API, admin API, static files
server/brain.js    answer selection, Gemini/Claude calls, retrieval, owner helpers
server/voice.js    ElevenLabs: speech with timing, transcription, voice cloning
server/media.js    ffprobe/ffmpeg: duration checks, web MP4, posters, audio
server/jobs.js     background video processing queue
server/db.js       SQLite schema and queries
server/plans.js    plan limits
public/widget.js   the embed script for client websites
public/embed.*     the chat experience (inside the widget, or full page at /b/KEY)
public/avatar.js   live avatar renderer and lip-sync
public/admin.*     the studio dashboard
```
