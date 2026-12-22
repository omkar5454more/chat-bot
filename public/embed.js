(function () {
  const $ = (s) => document.querySelector(s);
  const KEY = decodeURIComponent(location.pathname.split('/').filter(Boolean)[1] || '');
  const params = new URLSearchParams(location.search);
  const inWidget = params.get('w') === '1';
  const API = '/api/b/' + encodeURIComponent(KEY);
  const S = { cfg: null, av: null, started: false, busy: false, muted: false, hist: [], cur: null, page: null, leadAsked: false, lastQ: '', name: '', unsure: 0, handoffAt: -9, turn: 0, cam: null };
  let session = '';
  try { session = localStorage.getItem('vb_s') || ''; if (!session) { session = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('vb_s', session); } } catch { session = Math.random().toString(36).slice(2); }

  const stage = $('#stage');
  // Reply language chosen by the visitor: auto (follow what they type), en, hinglish, hi
  try { S.lang = localStorage.getItem('vb_lang') || 'auto'; } catch { S.lang = 'auto'; }
  $('#lang').value = S.lang;
  $('#lang').onchange = () => {
    S.lang = $('#lang').value; try { localStorage.setItem('vb_lang', S.lang); } catch {}
    const msg = { en: 'Okay! I will answer in English.', hinglish: 'Theek hai! Ab main Hinglish mein jawab dunga.', hi: 'ठीक है! अब मैं हिन्दी में जवाब दूँगा।' }[S.lang];
    if (msg && S.cfg) bubble('b', msg);
    $('#q').placeholder = { hinglish: 'Kuch bhi poochiye…', hi: 'कुछ भी पूछिए…' }[S.lang] || 'Ask me anything…';
  };
  if (inWidget) { document.documentElement.classList.add('widget'); $('#close').hidden = false; $('#app').classList.add('story'); }
  const narrow = () => $('#app').classList.toggle('narrow', !inWidget && innerWidth < 760);
  narrow(); addEventListener('resize', narrow);
  $('#close').onclick = () => { stopAll(); parent.postMessage({ vb: 'close' }, '*'); };

  // Story mode (inside the website widget): the video fills the window and the visitor taps choices.
  // The chat opens when they want to type; the expand button brings the full video back.
  const isStory = () => $('#app').classList.contains('story');
  // On the assistant's own page, "full video" (a setting) uses the same layout: the video fills the page.
  const storyOk = () => inWidget || !!(S.cfg && S.cfg.fullVideo);
  function enterStory() { if (!storyOk()) return; $('#app').classList.add('story'); $('#app').classList.remove('chatting'); $('#full').hidden = true; }
  function exitStory(focus) { $('#app').classList.remove('story'); $('#app').classList.add('chatting'); $('#full').hidden = !storyOk(); if (focus) setTimeout(() => $('#q').focus(), 50); }
  $('#full').onclick = enterStory;

  async function api(path, body) {
    const r = await fetch(API + path, { method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Network error. Please try again.');
    return j;
  }
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const ICON = {
    cal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    wa: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.3 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.1-4.5-3.9-4.7-4.1-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.8 2c.1.2.1.4 0 .5l-.3.5-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.6 2.1 1.1 1 2 1.3 2.3 1.4.3.1.5.1.6-.1l.9-1.1c.2-.3.4-.2.6-.1l1.9.9c.3.1.5.2.5.3.1.1.1.7-.1 1.2Z"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>',
    phone: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
    quote: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5"/></svg>',
    page: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M8 5v14l11-7z"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 10v11H3V10zM7 10l4-8a3 3 0 0 1 3 3v4h6a2 2 0 0 1 2 2.3l-1.4 8A2 2 0 0 1 18.6 21H7"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 14V3h4v11zM17 14l-4 8a3 3 0 0 1-3-3v-4H4a2 2 0 0 1-2-2.3l1.4-8A2 2 0 0 1 5.4 3H17"/></svg>',
  };

  /* ---------- stage: captions, key points, progress ---------- */
  const vid = $('#vid'), cap = $('#cap'), bar = $('#progBar'), pts = $('#points');
  function caption(text) { cap.innerHTML = ''; if (text) { const box = el('span', 'box'); box.append(el('span', 'said', text)); cap.append(box); } }
  // Show only the sentence being spoken, words already said in full white.
  function captionWords(i, words) {
    let a = i, b = i;
    while (a > 0 && !/[.!?।]$/.test(words[a - 1].text)) a--;
    while (b < words.length - 1 && !/[.!?।]$/.test(words[b].text)) b++;
    if (b - a > 22) { a = Math.max(a, i - 10); b = Math.min(b, a + 20); }
    cap.innerHTML = ''; const box = el('span', 'box');
    box.append(el('span', 'said', words.slice(a, i + 1).map((w) => w.text).join(' ') + ' '), el('span', 'tobe', words.slice(i + 1, b + 1).map((w) => w.text).join(' ')));
    cap.append(box);
    const f = words.length ? (i + 1) / words.length : 0;
    showPointsAt(S.partPos ? (S.partPos.i + f) / S.partPos.n : f);
  }
  function setPoints(list) {
    pts.innerHTML = ''; pts.hidden = !list || !list.length;
    for (const p of list || []) pts.append(el('li', '', p));
  }
  function showPointsAt(frac) { [...pts.children].forEach((li, k, all) => li.classList.toggle('in', frac >= (k + 0.3) / (all.length + 0.6))); }
  (function tick() {
    let p = null;
    if (!vid.hidden && vid.duration) p = { t: vid.currentTime, d: vid.duration };
    else if (S.av && S.av.speaking && S.av.progress) { p = S.av.progress(); if (p && S.partPos) p = { t: S.partPos.i + Math.min(1, p.t / p.d), d: S.partPos.n }; }
    stage.classList.toggle('playing', !!p); stage.classList.toggle('talking', !!(S.av && S.av.speaking) || (!vid.hidden && !vid.paused));
    if (p) bar.style.width = Math.min(100, (p.t / p.d) * 100) + '%';
    requestAnimationFrame(tick);
  })();

  function stopAll() { S.speakingNow = false; S.sayTok = null; S.partPos = null; vid.pause(); vid.hidden = true; if (S.av) S.av.stop(); $('#skip').hidden = true; $('#tapSound').hidden = true; }
  function playClip(c) {
    stopAll(); S.cur = { clip: c }; setPoints(null);
    vid.src = c.url; if (c.poster) vid.poster = c.poster; vid.hidden = false; vid.muted = S.muted;
    caption(''); $('#replay').hidden = false;
    vid.play().catch(() => { vid.muted = true; vid.play().catch(() => {}); if (!S.muted) $('#tapSound').hidden = false; });
  }
  vid.addEventListener('ended', () => { vid.hidden = true; });
  function speak(text, speech, o = {}) {
    stopAll(); S.cur = { text, speech, points: o.points };
    $('#replay').hidden = false; if (o.tour) $('#skip').hidden = false;
    // While the presenter talks (and a moment after), the camera call never listens, so it can't hear itself.
    S.speakingNow = true; stopCallListen(); S.saidRecently = [...(S.saidRecently || []).slice(-3), String(text || '')]; if (S.cam) callStatus('Speaking… wait for me to finish');
    const quiet = () => { S.speakingNow = false; S.quietAt = Date.now(); if (S.cam) callStatus(''); };
    const cb = { onWord: captionWords, onEnd: () => { quiet(); $('#skip').hidden = true; pts.querySelectorAll('li').forEach((li) => li.classList.add('in')); }, onBlocked: () => { quiet(); caption(text); $('#tapSound').hidden = false; } };
    setTimeout(() => { if (S.speakingNow && S.av && !S.av.speaking && S.cur && S.cur.text === text && !S.sayTok) quiet(); }, 15000); // safety net: never stay deaf
    // Live face (Tavus): it speaks the answer text itself; if it can't connect, the usual voice takes over.
    if (S.av && S.av.mode === 'tavus' && !S.muted && S.cfg.voice) {
      const tok = {}; S.sayTok = tok;
      S.av.speakLive(text, { onWord: captionWords, onEnd: () => { if (S.sayTok !== tok) return; S.sayTok = null; cb.onEnd(); } }).then((live) => {
        if (live || S.sayTok !== tok) return;
        S.sayTok = null;
        if (speech && speech.parts) speakParts(text, speech.parts, cb); else if (!(window.speechSynthesis && S.av.speakText(text, cb))) { quiet(); caption(text); }
      });
      return;
    }
    if (speech && speech.browser && S.av && !S.muted) speakNative(text, speech, cb);
    else if (speech && speech.parts && S.av && !S.muted) speakParts(text, speech.parts, cb);
    else if (speech && speech.url && S.av && !S.muted) S.av.speak(speech.url, speech.alignment, cb);
    // No server voice (none configured, cap reached or an error): the browser's own free voice.
    else if (S.av && !S.muted && S.cfg.voice && window.speechSynthesis) {
      const mv = isMale() ? maleEnglish() : null;
      if (isMale() && !mv) { quiet(); caption(text); showPointsAt(1); }
      else if (!S.av.speakText(text, mv ? { ...cb, voice: mv, lang: mv.lang } : cb)) { quiet(); caption(text); }
    }
    else { quiet(); caption(text); showPointsAt(1); }
  }
  // Hindi, Hinglish and other languages: a native voice in the visitor's browser reads the pronunciation copy
  // (Hindi words in Devanagari), while the captions follow the text shown in the chat.
  // A male presenter (a male natural voice picked in Avatar & voice) never gets a female browser voice.
  const MALE_V = /\bmale\b|ravi|hemant|madhur|prabhat|aarav|kunal|rehaan|rishi|david|mark|george|guy|ryan|daniel|james|thomas|alex|fred|eric|christopher|brian/i;
  // The presenter's gender: set in Avatar & voice, else read from the chosen natural voice (am_/bm_ male, af_/bf_ female).
  const gender = () => { const av = (S.cfg && S.cfg.avatar) || {}; return av.gender || (/^[ab]m_/.test(av.localVoice || '') ? 'male' : /^[ab]f_/.test(av.localVoice || '') ? 'female' : ''); };
  const isMale = () => gender() === 'male';
  const voiceOk = (v) => (gender() === 'male' ? MALE_V.test(v.name) && !/female/i.test(v.name) : gender() === 'female' ? /female/i.test(v.name) || !MALE_V.test(v.name) : true);
  const maleEnglish = () => nativeVoice('en-IN') || nativeVoice('en-GB') || nativeVoice('en-US');
  // Hindi in Devanagari, spelled in Roman letters, so an Indian English (male) voice can read it.
  function devaToRoman(str) {
    const C = { 'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n', 'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n', 'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h' };
    const NUK = { 'क': 'q', 'ख': 'kh', 'ग': 'g', 'ज': 'z', 'ड': 'r', 'ढ': 'rh', 'फ': 'f' };
    const V = { 'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o' };
    const M = { 'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॉ': 'o' };
    return String(str).normalize('NFD').split(/(\s+)/).map((w) => {
      let out = '', endsInherent = false, sounds = 0;
      for (let i = 0; i < w.length; i++) {
        const ch = w[i];
        if (C[ch]) {
          let c = C[ch]; if (w[i + 1] === '\u093C') { c = NUK[ch] || c; i++; }
          const nx = w[i + 1];
          if (M[nx]) { out += c + M[nx]; i++; endsInherent = false; } else if (nx === '\u094D') { out += c; i++; endsInherent = false; } else { out += c + 'a'; endsInherent = true; }
          sounds++;
        } else if (V[ch]) { out += V[ch]; endsInherent = false; sounds++; }
        else if (ch === 'ं' || ch === 'ँ') { out += 'n'; endsInherent = false; }
        else if (ch === 'ः') out += 'h';
        else if (ch === '।' || ch === '॥') { out += '.'; endsInherent = false; }
        else if (ch >= '०' && ch <= '९') out += String(ch.charCodeAt(0) - 0x966);
        else if (ch !== '\u093C') { if (endsInherent && sounds > 1 && /[^a-z]/i.test(ch)) out = out.slice(0, -1); endsInherent = false; out += ch; }
      }
      if (endsInherent && sounds > 1) out = out.slice(0, -1);
      return out;
    }).join('');
  }
  function nativeVoice(lang) {
    const all = window.speechSynthesis ? speechSynthesis.getVoices() : [], base = lang.slice(0, 2).toLowerCase();
    const all2 = all.filter((v) => v.lang && v.lang.toLowerCase().replace('_', '-').startsWith(base) && voiceOk(v));
    const exact = all2.filter((v) => v.lang.toLowerCase().replace('_', '-') === lang.toLowerCase());
    const same = exact.length ? exact : all2;
    return same.find((v) => /natural|neural|online/i.test(v.name)) || same.find((v) => /google/i.test(v.name)) || same[0] || null;
  }
  function speakNative(text, speech, cb) {
    const shown = text.split(/\s+/).filter(Boolean).map((t) => ({ text: t }));
    const follow = (i, words) => { const f = words.length ? (i + 1) / words.length : 1; captionWords(Math.min(shown.length - 1, Math.max(0, Math.round(f * shown.length) - 1)), shown); };
    const v = nativeVoice(speech.lang);
    // No voice for this language on the device: an Indian English voice reads the Roman text, or captions only.
    // A male presenter with no male voice for this language: a male English voice reads it in Roman letters.
    if (!v) {
      const en = isMale() ? maleEnglish() : nativeVoice('en-IN');
      const roman = /[a-z]/i.test(text) ? text : isMale() && /[\u0900-\u097F]/.test(text) ? devaToRoman(text) : '';
      if ((/^hi/.test(speech.lang) || isMale()) && en && (isMale() || en.lang.toLowerCase().includes('in')) && roman) { if (S.av.speakText(roman, { ...cb, onWord: follow, lang: en.lang, voice: en })) return; }
      caption(text); showPointsAt(1); return;
    }
    if (!S.av.speakText(speech.text, { ...cb, onWord: follow, lang: v.lang, voice: v })) caption(text);
  }

  // Natural voice made on the server, one part at a time: the next part is prepared while this one plays.
  async function speakParts(text, parts, cb) {
    const tok = {}; S.sayTok = tok; S.partPos = { i: 0, n: parts.length };
    // One retry after a short wait: on a shared host the voice request can briefly reach a copy that is still catching up.
    const get = (t) => api('/say', { text: t }).catch(() => new Promise((r) => setTimeout(r, 700)).then(() => api('/say', { text: t }))).catch(() => null);
    // Live lip-sync: hand the whole answer over at once, so the face speaks it as one flowing stream.
    if (S.av.mode === 'simli' && S.av.speakSeq) {
      S.partPos = null;
      // One part at a time, in order: the server makes voice one clip after another, so asking for all at once only
      // makes the first part wait behind the others (and on shared hosts wakes up extra copies).
      let prev = Promise.resolve();
      const seq = parts.map((t) => (prev = prev.then(() => get(t))));
      const live = await S.av.speakSeq(seq, { chars: parts.map((p) => p.length), onWord: captionWords, onEnd: () => { if (S.sayTok !== tok) return; S.sayTok = null; cb.onEnd(); } });
      if (live || S.sayTok !== tok) return;
      S.partPos = { i: 0, n: parts.length }; // the live face isn't available: play it here, part by part
    }
    let next = get(parts[0]);
    for (let i = 0; i < parts.length; i++) {
      const sp = await next; if (S.sayTok !== tok) return;
      if (i + 1 < parts.length) next = get(parts[i + 1]);
      if (!sp) { // the voice failed: finish in the browser's voice
        S.partPos = null; const rest = parts.slice(i).join(' ');
        if (!(window.speechSynthesis && S.av.speakText(rest, cb))) { caption(text); cb.onEnd(); }
        return;
      }
      S.partPos = { i, n: parts.length };
      const r = await new Promise((done) => S.av.speak(sp.url, sp.alignment, { onWord: captionWords, onEnd: () => done('ok'), onBlocked: () => done('blocked') }));
      if (S.sayTok !== tok) return;
      if (r === 'blocked') { S.partPos = null; cb.onBlocked(); return; }
    }
    S.sayTok = null; S.partPos = null; cb.onEnd();
  }
  const replay = () => { const c = S.cur; if (!c) return; if (c.clip) playClip(c.clip); else { if (c.points) setPoints(c.points); speak(c.text, c.speech, { tour: !!c.points }); } };
  $('#replay').onclick = replay;
  $('#tapSound').onclick = () => { $('#tapSound').hidden = true; if (S.muted) $('#mute').click(); else replay(); };
  // Stop whatever is playing (a talking answer, the tour or an uploaded video) and hand over to the chat.
  $('#stopPlay').onclick = () => {
    stopAll(); caption(''); showPointsAt(1);
    if (isStory()) exitStory(); else $('#app').classList.add('chatting');
    bubble('b', 'Alright! Is there anything else I can help you with?');
    setTimeout(() => $('#q').focus(), 50);
  };
  $('#skip').onclick = () => { stopAll(); if (S.cur && S.cur.text) caption(''); showPointsAt(1); if (isStory()) exitStory(true); else $('#q').focus(); };
  $('#mute').onclick = () => {
    S.muted = !S.muted; $('#mute').setAttribute('aria-pressed', String(S.muted)); $('#mute').setAttribute('aria-label', S.muted ? 'Unmute' : 'Mute');
    vid.muted = S.muted; if (S.av) { S.av.setMuted(S.muted); if (S.muted) { S.av.stop(); if (S.cur && S.cur.text) caption(S.cur.text); showPointsAt(1); } }
  };

  /* ---------- the page the visitor is on (sent by the widget on the host site) ---------- */
  const pageReady = new Promise((done) => {
    if (!inWidget || window.parent === window) return done(null);
    window.addEventListener('message', (e) => { if (e.source === window.parent && e.data && e.data.vb === 'page' && typeof e.data.text === 'string') { S.page = { url: String(e.data.url || ''), title: String(e.data.title || ''), text: e.data.text.slice(0, 6000) }; done(S.page); } });
    window.parent.postMessage({ vb: 'page?' }, '*');
    setTimeout(() => done(null), 1200);
  });

  async function playTour() {
    if (!S.page || S.busy) return;
    S.busy = true; $('#welcome').hidden = true; $('#choices').hidden = true; stopAll(); setPoints(null);
    stage.classList.add('loading'); caption('Getting your tour of this page ready');
    try {
      const r = await api('/explain', { ...S.page, session, lang: S.lang, voice: !!S.cfg.voice && !S.muted });
      stage.classList.remove('loading'); S.hist.push({ role: 'bot', text: r.reply });
      bubble('b', r.reply, { tag: r.clip ? r.clip.title : 'Tour of this page' });
      if (r.clip) playClip(r.clip); else { setPoints(r.points); speak(r.reply, r.speech, { tour: true, points: r.points }); }
      chips(r.followups);
    } catch (e) { stage.classList.remove('loading'); caption(''); bubble('b', S.cfg.greeting); }
    S.busy = false; $('#choices').hidden = false;
  }
  async function greet() {
    const c = S.cfg;
    if (c.intro) { playClip(c.intro); bubble('b', c.greeting, { tag: c.intro.title }); return; }
    try { const g = await api('/greet', { voice: !!c.voice && !S.muted }); bubble('b', g.text); speak(g.text, g.speech); } catch { bubble('b', c.greeting); caption(c.greeting); }
  }
  async function start(choice) {
    if (S.started) return; S.started = true;
    $('#welcome').hidden = true; $('#choices').hidden = false;
    const c = S.cfg, page = await pageReady;
    if (page && c.pageVideo && c.intro) { playClip(c.intro); bubble('b', c.greeting, { tag: c.intro.title }); return; }
    if (page && c.tour !== 'off' && choice !== 'chat') {
      if (c.tour === 'auto' || choice === 'tour') return playTour();
      return showWelcome();
    }
    return greet();
  }
  function showWelcome() {
    S.started = false;
    const c = S.cfg, w = $('#welcome');
    $('#welcomeTitle').textContent = `Hi! I'm the ${c.company} assistant`;
    $('#welcomeSub').textContent = S.page ? 'Want a quick video tour of this page and how we can help?' : 'Ask me about our services, our work, or how we can help you.';
    $('#watchLabel').textContent = S.page ? 'Watch the page tour' : 'Start';
    w.hidden = false; $('#choices').hidden = true;
    $('#watchTour').onclick = () => start('tour');
    $('#justChat').onclick = () => { start('chat'); $('#q').focus(); };
  }

  /* ---------- chat ---------- */
  const msgs = $('#msgs');
  const scroll = () => { msgs.scrollTop = msgs.scrollHeight; };
  // Web addresses and emails in the assistant's replies become links that open that exact page in a new tab.
  // The assistant writes pages short ("markiverse.com/services/demand"), so https:// is added.
  const LINK = /(https?:\/\/[^\s<>"']+|\b(?:www\.)?[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9-]+)*\.(?:com|in|co|io|ai|app|net|org|tech|dev|sg|es|uk|us|info|biz|xyz)\b(?:\/[^\s<>"']*)?|\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b)/gi;
  function linkify(text) {
    const out = []; let at = 0; const s = String(text == null ? '' : text);
    for (const m of s.matchAll(LINK)) {
      let t = m[0]; const trail = /[.,;:!?)\]'"…।]+$/.exec(t); if (trail) t = t.slice(0, -trail[0].length);
      if (!t) continue;
      if (m.index > at) out.push(document.createTextNode(s.slice(at, m.index)));
      const a = el('a', 'lnk', t);
      if (/@/.test(t) && !/^https?:/i.test(t) && !t.includes('/')) a.href = 'mailto:' + t;
      else { a.href = /^https?:/i.test(t) ? t : 'https://' + t; a.target = '_blank'; a.rel = 'noopener noreferrer'; }
      if (!/^(https?:|mailto:)/i.test(a.href)) { out.push(document.createTextNode(t)); } else out.push(a);
      at = m.index + t.length;
    }
    if (at < s.length) out.push(document.createTextNode(s.slice(at)));
    return out;
  }
  function bubble(kind, text, o = {}) {
    const d = el('div', 'm ' + kind);
    if (o.tag) d.append(el('span', 'tag', o.tag));
    if (kind === 'b') d.append(...linkify(text)); else d.append(document.createTextNode(text));
    msgs.append(d); scroll(); return d;
  }
  function typing() { const d = el('div', 'm b typing'); d.innerHTML = '<i></i><i></i><i></i>'; d.setAttribute('aria-label', 'Thinking'); msgs.append(d); scroll(); return d; }
  function chips(list) {
    const box = $('#chips'); box.innerHTML = '';
    if (S.page && S.cfg.explainPage) { const b = el('button', 'pg'); b.type = 'button'; b.innerHTML = ICON.page; b.append(' Explain this page'); b.querySelector('svg').style.cssText = 'width:12px;height:12px;vertical-align:-1px'; b.onclick = () => { if (inWidget) enterStory(); else $('#app').classList.remove('chatting'); playTour(); }; box.append(b); }
    for (const q of (list && list.length ? list : S.cfg.chips).slice(0, 4)) { const b = el('button', '', q); b.type = 'button'; b.onclick = () => ask(q); box.append(b); }
    box.scrollLeft = 0;
    storyChoices(list);
  }
  const KB = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/></svg>';
  function storyChoices(list) {
    const box = $('#choices'); box.innerHTML = '';
    for (const q of (list && list.length ? list : S.cfg.chips).slice(0, 2)) { const b = el('button', 'q', q); b.type = 'button'; b.onclick = () => ask(q); box.append(b); }
    const t = el('button', 'alt'); t.type = 'button'; t.innerHTML = KB; t.append({ hinglish: 'Kuch poochiye', hi: 'कुछ पूछिए' }[S.lang] || 'Type a question'); t.onclick = () => exitStory(true); box.append(t);
    const a = S.cfg.actions || {};
    if (a.booking) { const x = el('a', 'alt'); x.href = a.booking; x.target = '_blank'; x.rel = 'noopener'; x.innerHTML = ICON.cal; x.append('Book a call'); box.append(x); }
    else if (S.cfg.leadForm) { const b = el('button', 'alt'); b.type = 'button'; b.innerHTML = ICON.quote; b.append('Get a quote'); b.onclick = () => { exitStory(); leadCard('lead', true); }; box.append(b); }
    requestAnimationFrame(() => stage.style.setProperty('--chh', box.offsetHeight + 'px'));
  }
  function actions() {
    const a = S.cfg.actions || {}, box = $('#actions'); box.innerHTML = '';
    const link = (cls, href, icon, label) => { const x = el('a', cls); x.href = href; x.target = '_blank'; x.rel = 'noopener'; x.innerHTML = icon; x.append(label); box.append(x); };
    if (S.cfg.leadForm) { const b = el('button', 'quote'); b.type = 'button'; b.innerHTML = ICON.quote; b.append('Get a quote'); b.onclick = () => { $('#app').classList.add('chatting'); leadCard('lead', true); }; box.append(b); }
    if (a.booking) link('', a.booking, ICON.cal, 'Book a call');
    if (a.whatsapp) link('wa', 'https://wa.me/' + a.whatsapp, ICON.wa, 'WhatsApp');
    if (a.email) link('', 'mailto:' + a.email, ICON.mail, 'Email');
    if (a.phone) link('', 'tel:' + a.phone.replace(/[^\d+]/g, ''), ICON.phone, 'Call');
    box.hidden = !box.children.length;
  }
  function rateButtons(d, id) {
    const box = el('div', 'rate');
    for (const [v, label, icon] of [[1, 'Helpful', ICON.up], [-1, 'Not helpful', ICON.down]]) {
      const b = el('button'); b.type = 'button'; b.innerHTML = icon; b.title = label; b.setAttribute('aria-label', label); b.setAttribute('aria-pressed', 'false');
      b.onclick = async () => { box.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', 'false')); b.setAttribute('aria-pressed', 'true'); try { await api('/rate', { id, rating: v, session }); } catch {} if (v < 0 && S.cfg.leadForm && !S.leadAsked) leadCard('contact'); };
      box.append(b);
    }
    d.append(box);
  }

  // "Leave your details" card: shown when someone wants a quote or a call (once on its own, any time from the button).
  function leadCard(intent, forced) {
    if ((!S.cfg.leadForm && !forced) || (!forced && S.leadAsked)) return;
    S.leadAsked = true;
    const old = msgs.querySelector('.lead:not(.done)'); if (old) old.remove();
    const f = el('form', 'lead');
    f.innerHTML = `<h3></h3><p></p><input name="name" autocomplete="name" placeholder="Your name" required maxlength="120">
      <div class="two"><input name="email" type="email" autocomplete="email" placeholder="Email" maxlength="160"><input name="phone" type="tel" autocomplete="tel" placeholder="Phone / WhatsApp" maxlength="40"></div>
      <textarea name="need" placeholder="What do you need help with?" maxlength="1500"></textarea>
      <div class="row"><button class="pill">Send</button><button type="button" class="no">Not now</button><span class="msg" role="status"></span></div>`;
    f.querySelector('h3').textContent = intent === 'contact' ? 'Talk to our team' : 'Get a free quote';
    f.querySelector('p').textContent = `Leave your details and someone from ${S.cfg.company} will get back to you, usually within one working day.`;
    f.need.value = S.lastQ || '';
    f.querySelector('.no').onclick = () => f.remove();
    f.onsubmit = async (e) => {
      e.preventDefault(); const btn = f.querySelector('.pill'); btn.disabled = true; f.querySelector('.msg').textContent = '';
      try {
        await api('/lead', { name: f.name.value, email: f.email.value, phone: f.phone.value, need: f.need.value, intent, page: S.page ? S.page.url : location.href, session });
        S.name = S.name || f.name.value.trim().split(/\s+/)[0].slice(0, 40);
        f.className = 'lead done'; f.innerHTML = ''; f.append(el('h3', '', `Thanks, ${f.name.value.split(' ')[0] || 'there'}!`), el('p', '', 'We have your details. Our team will reach out soon.'));
        const reply = S.cfg.leadThanks || 'Thanks! Our team has your details and will be in touch soon.';
        bubble('b', reply); speak(reply, S.cfg.voice === 'local' ? { parts: [reply] } : null);
      } catch (err) { f.querySelector('.msg').textContent = err.message; btn.disabled = false; }
    };
    msgs.append(f); scroll();
    setTimeout(() => f.name.focus({ preventScroll: true }), 50);
  }

  const norm = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
  const WANTS_HUMAN = /^(talk to (a|the|an)? ?(real )?(person|human|someone|team|agent)|(can i |i want to |let me )?(speak|talk) (to|with) (a |an |the )?(real )?(person|human|someone|agent|team|representative)|real person|human please|connect me( to (a|the) (person|team))?|kisi (insaan|banda|person) se baat)\b/i;
  const UPSET = /(not helpful|useless|doesn'?t help|you('re| are) not (helping|understanding)|that'?s wrong|wrong answer|stupid|frustrat|annoy|waste of time|i already (asked|said)|not what i asked|samajh nahi|bakwas|bekaar)/i;
  // Only a question about what the camera shows sends a picture; everything else is answered like a normal question.
  const LOOK = /\b(can you see|do you see|you see (this|that|me|it)|see (this|that|me|what i)|look at (this|that|me|my)|how do i look|what('?s| is) (this|that)|holding|hold up|in my hand|showing you|show you (this|that|my)|on (the |my )?camera|my (shirt|outfit|screen|product|logo|room)|dekh|dikh|haath mein|yeh kya)/i;
  const think = (on) => { if (S.av && S.av.setThinking) S.av.setThinking(on); };

  // A short "Good question, one sec." in the presenter's own voice when an answer takes more than a moment.
  function fillerAfter(ms) {
    let playing = null, off = false;
    const list = S.cfg.fillers || [], english = !S.lang || S.lang === 'auto' || S.lang === 'en';
    const t = list.length && S.cfg.voice === 'local' && !S.muted && S.av && S.av.mode !== 'tavus' && english ? setTimeout(async () => {
      if (off) return;
      S.fillerTurn = S.turn;
      const line = list[(S.turn + Math.floor(Math.random() * list.length)) % list.length];
      const sp = await api('/say', { text: line }).catch(() => null); if (off || !sp || !sp.url) return;
      playing = new Promise((done) => { S.av.speak(sp.url, sp.alignment, { onWord: () => {}, onEnd: () => done(), onBlocked: () => done() }); setTimeout(done, 3500); });
    }, ms) : 0;
    return {
      cancel() { off = true; clearTimeout(t); },
      async done() { off = true; clearTimeout(t); if (playing) await playing; }, // let the filler finish its sentence: never cut a person off mid-word
    };
  }

  // "Talk to a real person": every way to reach the team, plus a callback form that always works.
  function handoff(asked) {
    S.handoffAt = S.turn; $('#app').classList.add('chatting');
    const old = msgs.querySelector('.handoff'); if (old) old.remove();
    const a = S.cfg.actions || {}, card = el('div', 'handoff'), opts = el('div', 'opts');
    card.append(el('h3', '', asked ? 'Talk to a real person' : 'Would you like to talk to a person?'), el('p', '', asked ? `Someone from ${S.cfg.company} will help you. Pick what's easiest:` : `I may not be getting this quite right. A person from ${S.cfg.company} can help:`));
    const link = (cls, href, icon, label) => { const x = el('a', cls); x.href = href; x.target = '_blank'; x.rel = 'noopener'; x.innerHTML = icon; x.append(label); opts.append(x); };
    if (a.whatsapp) link('wa', 'https://wa.me/' + a.whatsapp, ICON.wa, 'WhatsApp us');
    if (a.phone) link('', 'tel:' + a.phone.replace(/[^\d+]/g, ''), ICON.phone, 'Call now');
    if (a.booking) link('', a.booking, ICON.cal, 'Book a call');
    if (a.email) link('', 'mailto:' + a.email, ICON.mail, 'Email');
    const cb = el('button'); cb.type = 'button'; cb.innerHTML = ICON.quote; cb.append(opts.children.length ? 'Leave my number' : 'Have someone contact me'); cb.onclick = () => { card.remove(); leadCard('contact', true); }; opts.append(cb);
    if (!asked) { const no = el('button'); no.type = 'button'; no.append('No, keep chatting'); no.onclick = () => card.remove(); opts.append(no); }
    const line = asked && S.cfg.handoff;
    if (line) { bubble('b', line); speak(line, S.cfg.voice === 'local' ? { parts: [line] } : null); }
    card.append(opts); msgs.append(card); scroll();
  }

  async function ask(text) {
    text = String(text || '').trim(); if (!text || S.busy) return;
    if (!S.started) { S.started = true; $('#welcome').hidden = true; }
    const story = isStory();
    if (!story) $('#app').classList.add('chatting');
    if (/^(get a (free )?quote|book a (free )?(call|growth review))$/i.test(text) && S.cfg.leadForm) { if (story) exitStory(); bubble('u', text); $('#q').value = ''; S.lastQ = ''; return leadCard(/book/i.test(text) ? 'contact' : 'lead', true); }
    if (WANTS_HUMAN.test(text)) { if (story) exitStory(); bubble('u', text); $('#q').value = ''; return handoff(true); }
    // The visitor's name: "my name is X" / "mera naam X", or "I'm X" / "this is X" when X is written like a name
    // (capitalised) and isn't an ordinary word ("I am holding", "I'm looking", "this is great").
    const nm = text.match(/\b(?:my name is|mera naam|naam)\s+([A-Za-z\u0900-\u097F]{2,20})\b/i) || text.match(/\b(?:I am|I'm|Im|this is|it's|its)\s+([A-Z][a-z]{1,19})\b(?=\s*(?:$|[,.!?]|here|from|and|with|,))/);
    const COMMON = /^(a|an|the|not|so|very|really|just|also|still|here|there|from|interested|good|fine|great|ok|okay|new|sure|sorry|happy|glad|ready|back|done|looking|trying|working|holding|asking|thinking|calling|wondering|confused|curious|busy|free|available|alone|in|on|at|with|your|my|this|that|what|who|how)$/i;
    if (nm && !COMMON.test(nm[1]) && !/ing$/i.test(nm[1])) S.name = nm[1][0].toUpperCase() + nm[1].slice(1).toLowerCase();
    const again = S.lastQ && norm(S.lastQ) === norm(text), upset = UPSET.test(text);
    S.busy = true; S.lastQ = text; S.turn++; $('#q').value = ''; bubble('u', text);
    const wait = typing(); stopAll(); setPoints(null);
    // Like a person: lean in to think, and if the answer takes a moment, say so out loud instead of going quiet.
    // Only when the answer is really slow (2.5 s), and at most every third question, so it never sounds repetitive.
    const slowOk = !S.fillerTurn || S.turn - S.fillerTurn >= 3;
    think(true); const filler = slowOk ? fillerAfter(2500) : { cancel() {}, async done() {} };
    // In the story the question shows as a caption while the answer is on its way.
    $('#choices').hidden = true;
    if (story) { stage.classList.add('loading'); caption(text); } else caption('');
    try {
      const r = await api('/ask', { q: text, session, history: S.hist.slice(-8), page: S.page && { url: S.page.url, title: S.page.title }, lang: S.lang, voice: !!S.cfg.voice && !S.muted, name: S.name, image: LOOK.test(text) ? await snapshot() : undefined });
      await filler.done(); think(false);
      wait.remove(); stage.classList.remove('loading'); $('#choices').hidden = false;
      S.hist.push({ role: 'user', text }, { role: 'bot', text: r.reply });
      const d = bubble('b', r.reply, { tag: r.clip ? r.clip.title : '' });
      if (r.id) rateButtons(d, r.id);
      if (r.clip) playClip(r.clip); else speak(r.reply, r.speech);
      chips(r.followups);
      if ((r.intent === 'lead' || r.intent === 'contact') && S.cfg.leadForm && !S.leadAsked) { if (isStory()) exitStory(); leadCard(r.intent); }
      // A real person, offered without being asked: the visitor is upset, asked the same thing twice, or the bot wasn't sure twice.
      S.unsure = r.sure === false ? S.unsure + 1 : 0;
      if ((upset || again || S.unsure >= 2 || (r.intent === 'contact' && !S.cfg.leadForm)) && S.turn - S.handoffAt > 2) { if (isStory()) exitStory(); handoff(false); }
    } catch (e) {
      filler.cancel(); think(false);
      wait.remove(); stage.classList.remove('loading'); $('#choices').hidden = false;
      const msg = e.message || 'Something went wrong. Please try again.';
      bubble('b', msg).classList.add('err'); if (isStory()) caption(msg);
    }
    S.busy = false;
  }
  $('#ask').onsubmit = (e) => { e.preventDefault(); ask($('#q').value); };

  /* ---------- video call: the visitor turns on their camera ---------- */
  // The camera stays on the visitor's device. Only when they ask something is one small snapshot sent with the
  // question, so the assistant can see what they show it; the server never stores it.
  async function snapshot() {
    if (!S.cam) return undefined;
    // The preview video, or (if it hasn't shown a frame yet) a frame grabbed straight from the camera.
    let src = $('#selfvid'), sw = src && src.videoWidth, sh = src && src.videoHeight;
    if (!sw) {
      try {
        const track = S.cam.getVideoTracks()[0];
        if (track && window.ImageCapture) { src = await new ImageCapture(track).grabFrame(); sw = src.width; sh = src.height; }
        else { await new Promise((ok) => { src.onloadeddata = ok; setTimeout(ok, 800); }); sw = src.videoWidth; sh = src.videoHeight; }
      } catch { return undefined; }
    }
    if (!sw) return undefined;
    const w = 480, h = Math.round(w * sh / sw), c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(src, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.7).split(',')[1];
  }
  let callRec = null, callTimer = 0;
  // While the camera is on and the presenter is quiet, listen for the visitor, like a real call (Chrome, Edge, Safari).
  function callStatus(t) { const h = document.getElementById('heard'); if (h && h.textContent !== t) h.textContent = t; }
  // The camera tile always says what is happening: speaking, thinking, or listening.
  function callTick() {
    if (!S.cam || callRec) return;
    if (S.speakingNow || (S.av && S.av.speaking) || !vid.hidden) callStatus('Speaking… wait for me to finish');
    else if (S.busy) callStatus('Thinking…');
    else callStatus('');
    callListen();
  }
  function callListen() {
    if (!S.cam || !SR || callRec || S.busy || S.speakingNow || (S.av && S.av.speaking) || !vid.hidden || Date.now() - (S.quietAt || 0) < 900) return;
    // Listen like a person on a call: keep listening through short pauses, and answer once they've been quiet ~1.3 s.
    const r = new SR(); callRec = r; r.lang = { hi: 'hi-IN', en: 'en-IN', hinglish: 'en-IN' }[S.lang] || 'en-IN'; r.interimResults = true; r.continuous = true;
    let fin = '', interim = '', quietT = 0;
    $('#selfview').classList.add('listening'); callStatus('Listening… speak now');
    const finish = () => { clearTimeout(quietT); try { r.stop(); } catch {} };
    r.onresult = (e) => {
      fin = ''; interim = '';
      for (const x of e.results) { if (x.isFinal) fin += x[0].transcript + ' '; else interim += x[0].transcript; }
      callStatus((fin + interim).trim() || 'Listening… speak now');
      clearTimeout(quietT); quietT = setTimeout(finish, 1300);
    };
    r.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { callStatus('Microphone blocked: type instead'); S.noCallMic = true; clearInterval(callTimer); } };
    r.onend = () => {
      clearTimeout(quietT); if (callRec !== r) return; callRec = null; $('#selfview').classList.remove('listening');
      const t = (fin + ' ' + interim).replace(/\s+/g, ' ').trim();
      if (t && S.cam && !S.speakingNow && !isEcho(t)) { callStatus('Thinking…'); ask(t); } else callStatus('');
    };
    try { r.start(); } catch { callRec = null; }
  }

  // Words that are really the presenter's own last sentence, picked up by the mic: ignored.
  function isEcho(t) {
    const w = norm(t).split(' ').filter((x) => x.length > 2); if (!w.length) return true;
    // A short phrase is an echo only if it appears word-for-word in something she just said ("twelve countries");
    // a single word ("pricing", "yes") is always taken as the visitor's.
    if (w.length < 4) {
      const all = norm(t).split(' ').filter(Boolean);
      if (all.length < 2) return false;
      const phrase = ' ' + all.join(' ') + ' ';
      return (S.saidRecently || []).slice(-2).some((said) => (' ' + norm(said).split(' ').filter(Boolean).join(' ') + ' ').includes(phrase));
    }
    // Compare with everything she said in the last few answers: a run of her own words is her voice coming back.
    return (S.saidRecently || []).some((said) => {
      const mine = new Set(norm(said).split(' '));
      let run = 0, best = 0; for (const x of w) { run = mine.has(x) ? run + 1 : 0; best = Math.max(best, run); }
      return best >= 4 && w.filter((x) => mine.has(x)).length / w.length >= 0.75;
    });
  }
  function stopCallListen() { if (callRec) { const r = callRec; callRec = null; r.onend = null; r.onresult = null; try { r.abort(); } catch {} const sv = document.getElementById('selfview'); if (sv) sv.classList.remove('listening'); } }
  async function camOn() {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false }); }
    catch { bubble('b', "I couldn't open your camera. You can keep chatting here, or allow the camera in your browser and try again.").classList.add('err'); return; }
    S.cam = stream; $('#selfvid').srcObject = stream; $('#selfview').hidden = false; $('#selfvid').play().catch(() => {});
    $('#cam').setAttribute('aria-pressed', 'true'); $('#cam').setAttribute('aria-label', 'Turn off your camera');
    // A video call starts with her greeting the visitor on camera, never with the intro video playing over them.
    if (!S.started) { S.started = true; $('#welcome').hidden = true; $('#choices').hidden = false; }
    stopAll();
    $('#app').classList.add('chatting');
    bubble('b', 'Your camera stays on your device. I only look at one snapshot when you ask me something, and nothing is saved.', { tag: 'Camera on' });
    const line = S.cfg.camOn || "Great, I can see you now. Ask me anything.";
    bubble('b', line); speak(line, S.cfg.voice === 'local' ? { parts: [line] } : null);
    clearInterval(callTimer); if (SR && !S.noCallMic) callTimer = setInterval(callTick, 300);
  }
  function camOff() {
    clearInterval(callTimer); if (callRec) { try { callRec.abort(); } catch {} callRec = null; }
    if (S.cam) S.cam.getTracks().forEach((t) => t.stop()); S.cam = null;
    $('#selfvid').srcObject = null; $('#selfview').hidden = true;
    $('#cam').setAttribute('aria-pressed', 'false'); $('#cam').setAttribute('aria-label', 'Turn on your camera');
  }
  $('#cam').onclick = () => (S.cam ? camOff() : camOn());
  $('#human').onclick = () => { if (isStory()) exitStory(); handoff(true); };
  addEventListener('pagehide', camOff);

  /* ---------- voice input ---------- */
  let rec = null, chunks = [], stopT = 0;
  const mic = $('#mic');
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recog = null;
  // Free mic: the browser's own speech recognition (Chrome, Edge, Safari). Only the text reaches this server.
  function browserMic() {
    if (recog) { recog.stop(); return; }
    if (!S.started) start('chat');
    stopAll();
    recog = new SR(); recog.lang = S.lang === 'hi' || S.lang === 'hinglish' ? 'hi-IN' : S.lang === 'en' ? 'en-IN' : navigator.language || 'en-US'; recog.interimResults = true; recog.maxAlternatives = 1;
    let final = '';
    recog.onresult = (e) => { let t = ''; for (const r of e.results) t += r[0].transcript; $('#q').value = t; if (e.results[e.results.length - 1].isFinal) final = t; };
    recog.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') bubble('b', "I couldn't use your microphone. You can type instead.").classList.add('err'); };
    recog.onend = () => { recog = null; mic.classList.remove('rec'); mic.setAttribute('aria-label', 'Speak your question'); $('#q').placeholder = 'Ask me anything…'; const t = (final || $('#q').value).trim(); if (t) ask(t); };
    try { recog.start(); mic.classList.add('rec'); mic.setAttribute('aria-label', 'Stop listening'); $('#q').placeholder = 'Listening…'; } catch { recog = null; }
  }
  mic.onclick = async () => {
    if (S.micMode === 'browser') return browserMic();
    if (rec && rec.state === 'recording') { rec.stop(); return; }
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); } catch { bubble('b', "I couldn't use your microphone. You can type instead.").classList.add('err'); return; }
    if (!S.started) start('chat');
    stopAll();
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((t) => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
    rec = new MediaRecorder(stream, type ? { mimeType: type } : {}); chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = async () => {
      clearTimeout(stopT); stream.getTracks().forEach((t) => t.stop()); mic.classList.remove('rec'); mic.setAttribute('aria-label', 'Speak your question');
      const blob = new Blob(chunks, { type: (rec.mimeType || 'audio/webm').split(';')[0] });
      if (blob.size < 2000) { $('#q').placeholder = 'Ask me anything…'; return; }
      $('#q').placeholder = 'Got it, one moment…';
      try {
        const r = await fetch(API + '/stt', { method: 'POST', headers: { 'Content-Type': blob.type }, body: blob });
        const j = await r.json(); if (!r.ok) throw new Error(j.error);
        if (j.text) ask(j.text);
      } catch (e) { bubble('b', e.message || "I didn't catch that. Try typing?").classList.add('err'); }
      $('#q').placeholder = 'Ask me anything…';
    };
    rec.start(); mic.classList.add('rec'); mic.setAttribute('aria-label', 'Stop recording'); $('#q').placeholder = 'Listening… tap the mic to stop';
    stopT = setTimeout(() => rec && rec.state === 'recording' && rec.stop(), 30000);
  };

  /* ---------- boot ---------- */
  api('/config?page=' + encodeURIComponent(params.get('page') || '')).then(async (c) => {
    S.cfg = c;
    if (!inWidget && c.fullVideo) $('#app').classList.add('story', 'pagestory');
    if (c.subtitles === false) $('#app').classList.add('nosubs');
    document.documentElement.style.setProperty('--acc', c.accent || '#e4002b');
    document.title = c.company + ' · Video assistant';
    $('#botName').textContent = c.company; $('#hudName').textContent = c.company; $('#botSub').textContent = c.tagline || '';
    $('#hudSub').textContent = 'AI video assistant';
    S.av = window.Avatar.create($('#avwrap'), { mode: c.avatar.mode, colors: c.avatar, idle: c.avatar.idle, talking: c.avatar.talking, photo: c.avatar.photo, face: c.avatar.face, videoFace: c.avatar.videoFace, videoLips: c.avatar.videoLips, vrm: c.avatar.vrm, simliToken: c.avatar.simliToken, tavusUrl: c.avatar.tavusUrl, accent: c.accent });
    // Tapping the presenter puts the visitor straight into the chat box (only when the box is on screen).
    $('#avwrap').addEventListener('click', () => { const q = $('#q'); if (q && q.offsetParent !== null && !q.disabled) q.focus(); });
    const canRec = !!(navigator.mediaDevices && window.MediaRecorder);
    S.micMode = c.mic === 'server' && canRec ? 'server' : c.mic && SR ? 'browser' : '';
    mic.hidden = !S.micMode;
    $('#human').hidden = false;
    $('#cam').hidden = !(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    actions(); chips();
    if (!c.open) { caption("I'm taking a short break. Please check back soon."); $('#ask').hidden = true; return; }
    await pageReady; chips();
    if (params.get('autostart') === '1') start();
    else showWelcome();
  }).catch(() => { $('#botName').textContent = 'Chat unavailable'; caption('This chat could not be loaded.'); });

  addEventListener('message', (e) => { if (e.data && e.data.vb === 'closed') { stopAll(); camOff(); } });
})();
