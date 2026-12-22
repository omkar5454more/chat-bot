/* Live avatar renderer.
   mode "animated": an SVG presenter whose mouth follows the voice, character by character,
                    using the timing data that comes back with the speech audio.
   mode "video":    your own looping "idle" and "talking" clips, cross-faded while the cloned voice speaks.
   mode "photo":    a real portrait photo that talks: jaw and lips move with the voice, eyes blink, the head breathes
                    and nods. Face points come from opts.face (found once in the admin when the photo is uploaded).
   API: const av = Avatar.create(el, opts); av.speak(url, alignment, {onWord, onEnd}); av.speakText(text, {onWord, onEnd}); av.stop(); av.setMuted(b) */
(function () {
  const NS = 'http://www.w3.org/2000/svg';
  // mouth shapes: w = half width, h = opening, teeth = show upper teeth, round = pucker
  const SHAPES = {
    rest: { w: 22, h: 1.5, teeth: 0, round: 0 },
    A: { w: 24, h: 22, teeth: 1, round: 0 },
    E: { w: 28, h: 11, teeth: 1, round: 0 },
    O: { w: 15, h: 17, teeth: 0, round: 1 },
    M: { w: 21, h: 0, teeth: 0, round: 0 },
    F: { w: 23, h: 6, teeth: 1, round: 0 },
    D: { w: 23, h: 10, teeth: 1, round: 0 },
  };
  function shapeFor(ch, next) {
    ch = (ch || '').toLowerCase();
    if (ch === 't' && next === 'h') return 'D';
    if ('ah'.includes(ch) && ch) return 'A';
    if ('eiyæ'.includes(ch) && ch) return 'E';
    if ('ouwq'.includes(ch) && ch) return 'O';
    if ('mbp'.includes(ch) && ch) return 'M';
    if ('fv'.includes(ch) && ch) return 'F';
    if (/[\p{L}\p{N}]/u.test(ch)) return 'D';
    return 'rest';
  }
  const lerp = (a, b, k) => a + (b - a) * k;
  const shade = (hex, amt) => {
    const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    const f = (c) => Math.max(0, Math.min(255, Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt)));
    return '#' + [f(r), f(g), f(b)].map((c) => c.toString(16).padStart(2, '0')).join('');
  };
  const el = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };

  function drawPresenter(svg, c) {
    const skin = c.skin, hair = c.hair, shirt = c.shirt, bg = c.bg;
    svg.innerHTML = '';
    const defs = el('defs', {}, svg);
    const g1 = el('radialGradient', { id: 'av-glow', cx: '50%', cy: '35%', r: '65%' }, defs);
    el('stop', { offset: '0', 'stop-color': shade(bg, 0.18) }, g1); el('stop', { offset: '1', 'stop-color': bg }, g1);
    const g2 = el('linearGradient', { id: 'av-shirt', x1: '0', y1: '0', x2: '1', y2: '0' }, defs);
    el('stop', { offset: '0', 'stop-color': shade(shirt, -0.12) }, g2); el('stop', { offset: '0.55', 'stop-color': shirt }, g2); el('stop', { offset: '1', 'stop-color': shade(shirt, -0.28) }, g2);
    el('rect', { width: 360, height: 640, fill: 'url(#av-glow)' }, svg);
    el('circle', { cx: 180, cy: 250, r: 150, fill: shade(bg, 0.08), opacity: 0.6 }, svg);
    const body = el('g', { class: 'av-body' }, svg);
    // shoulders
    el('path', { d: 'M28 640 C34 520 92 470 180 462 C268 470 326 520 332 640 Z', fill: 'url(#av-shirt)' }, body);
    el('path', { d: 'M150 462 L180 512 L210 462 Z', fill: shade(skin, -0.08) }, body);
    // neck with shadow plane
    el('path', { d: 'M148 360 L148 470 C160 486 200 486 212 470 L212 360 Z', fill: skin }, body);
    el('path', { d: 'M148 380 C170 410 196 412 212 396 L212 360 L148 360 Z', fill: shade(skin, -0.2), opacity: 0.8 }, body);
    const head = el('g', { class: 'av-head' }, svg);
    // hair back (short for a male presenter, to the shoulders otherwise)
    if (c.gender === 'male') el('path', { d: 'M86 250 C76 150 128 92 184 92 C246 92 290 146 276 250 C270 232 264 222 258 218 L104 218 C96 224 90 234 86 250 Z', fill: shade(hair, -0.15) }, head);
    else el('path', { d: 'M78 262 C70 140 132 96 184 96 C252 96 298 146 284 270 C280 300 272 318 268 330 L92 330 C86 314 80 292 78 262 Z', fill: shade(hair, -0.15) }, head);
    // ears
    el('ellipse', { cx: 92, cy: 270, rx: 14, ry: 24, fill: shade(skin, -0.1) }, head);
    el('ellipse', { cx: 268, cy: 270, rx: 14, ry: 24, fill: shade(skin, -0.1) }, head);
    // face
    el('path', { d: 'M96 236 C96 166 132 128 180 128 C228 128 264 166 264 236 C264 318 226 376 180 376 C134 376 96 318 96 236 Z', fill: skin }, head);
    el('path', { d: 'M226 150 C252 172 264 206 264 236 C264 318 226 376 180 376 C214 352 238 300 238 236 C238 196 232 168 226 150 Z', fill: shade(skin, -0.12), opacity: 0.7 }, head);
    // cheeks
    el('ellipse', { cx: 132, cy: 292, rx: 18, ry: 10, fill: '#e0605a', opacity: 0.18 }, head);
    el('ellipse', { cx: 228, cy: 292, rx: 18, ry: 10, fill: '#e0605a', opacity: 0.18 }, head);
    // hair front (a fuller swept-up style for a male presenter)
    if (c.gender === 'male') el('path', { d: 'M94 212 C84 150 120 96 176 90 C214 86 252 98 268 130 C280 154 276 186 268 212 C258 182 240 164 214 160 C196 150 168 150 150 160 C124 168 104 184 94 212 Z', fill: hair }, head);
    else el('path', { d: 'M92 214 C92 150 132 110 186 110 C240 110 276 150 270 214 C250 176 214 160 186 172 C160 150 120 168 92 214 Z', fill: hair }, head);
    if (c.gender === 'male') el('path', { d: 'M150 112 C180 96 226 98 250 120 C226 110 190 108 160 122 Z', fill: shade(hair, 0.35), opacity: 0.5 }, head);
    else el('path', { d: 'M186 172 C214 160 250 176 270 214 C262 186 240 160 210 150 Z', fill: shade(hair, 0.18), opacity: 0.6 }, head);
    // brows
    const brows = el('g', { class: 'av-brows' }, head);
    el('path', { d: 'M126 214 Q146 202 164 212', stroke: shade(hair, -0.1), 'stroke-width': 7, 'stroke-linecap': 'round', fill: 'none' }, brows);
    el('path', { d: 'M196 212 Q214 202 234 214', stroke: shade(hair, -0.1), 'stroke-width': 7, 'stroke-linecap': 'round', fill: 'none' }, brows);
    // eyes
    const eyes = el('g', { class: 'av-eyes' }, head);
    for (const x of [146, 214]) {
      el('ellipse', { cx: x, cy: 244, rx: 13, ry: 10, fill: '#fff' }, eyes);
      el('circle', { cx: x + 1, cy: 245, r: 7, fill: '#2a1c14' }, eyes);
      el('circle', { cx: x + 3, cy: 242, r: 2.4, fill: '#fff' }, eyes);
    }
    const lids = el('g', { class: 'av-lids' }, head);
    for (const x of [146, 214]) el('ellipse', { cx: x, cy: 244, rx: 14, ry: 11, fill: skin }, lids);
    // nose
    el('path', { d: 'M180 252 C176 276 170 288 176 294 C180 297 186 296 190 293', stroke: shade(skin, -0.3), 'stroke-width': 3.5, fill: 'none', 'stroke-linecap': 'round' }, head);
    // beard (optional): jaw and chin, with an opening where the mouth moves, and a moustache above it
    if (c.beard) {
      const bc = c.beard === true ? shade(hair, -0.05) : c.beard;
      el('path', { d: 'M98 258 C100 330 134 398 180 400 C226 398 260 330 262 258 C254 296 242 312 228 318 C214 306 198 304 180 306 C162 304 146 306 132 318 C118 312 106 296 98 258 Z ' +
        'M150 326 C156 346 204 346 210 326 C204 340 156 340 150 326 Z', fill: bc, 'fill-rule': 'evenodd' }, head);
      el('path', { d: 'M150 318 C160 306 172 306 180 311 C188 306 200 306 210 318 C200 314 190 315 180 318 C170 315 160 314 150 318 Z', fill: bc }, head);
    }
    // mouth
    const mouth = el('g', { class: 'av-mouth', transform: 'translate(180 324)' }, head);
    const inner = el('path', { fill: '#5a1a1f' }, mouth);
    const teeth = el('path', { fill: '#fff' }, mouth);
    const tongue = el('ellipse', { cx: 0, cy: 8, rx: 10, ry: 5, fill: '#d0646a' }, mouth);
    const lip = el('path', { fill: 'none', stroke: shade(skin, -0.42), 'stroke-width': 4.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, mouth);
    return { head, lids, mouth: { inner, teeth, tongue, lip } };
  }

  function renderMouth(m, s) {
    const w = s.w, h = Math.max(0, s.h), r = s.round;
    const top = -h * 0.35, bot = h * 0.65;
    const cw = w * (1 - r * 0.25);
    if (h < 1.2) {
      m.inner.setAttribute('d', ''); m.teeth.setAttribute('d', ''); m.tongue.setAttribute('ry', 0);
      m.lip.setAttribute('d', `M${-w} 0 Q0 ${2 + (1 - r) * 3} ${w} 0`);
      return;
    }
    const d = `M${-cw} 0 C${-cw * 0.7} ${top - 2} ${cw * 0.7} ${top - 2} ${cw} 0 C${cw * 0.75} ${bot + 4} ${-cw * 0.75} ${bot + 4} ${-cw} 0 Z`;
    m.inner.setAttribute('d', d);
    m.lip.setAttribute('d', d);
    const th = Math.min(h * 0.32, 7) * s.teeth;
    m.teeth.setAttribute('d', th > 0.5 ? `M${-cw * 0.72} ${top + 0.5} L${cw * 0.72} ${top + 0.5} L${cw * 0.6} ${top + th} L${-cw * 0.6} ${top + th} Z` : '');
    m.tongue.setAttribute('cy', bot * 0.55); m.tongue.setAttribute('rx', cw * 0.5); m.tongue.setAttribute('ry', Math.max(0, h * 0.18));
  }

  /* ---------- voice orb: a glowing orb that breathes and pulses with the voice ---------- */
  function orbRenderer(root, accent) {
    const cv = document.createElement('canvas'); cv.className = 'av-orb'; root.appendChild(cv);
    const ctx = cv.getContext('2d'); let W = 0, H = 0, dpr = 1;
    const hex = (h) => { const n = parseInt((h || '#e4002b').slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
    const [ar, ag, ab] = hex(accent);
    const rgba = (r, g, b, a) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
    function resize() { dpr = Math.min(2, window.devicePixelRatio || 1); const r = root.getBoundingClientRect(); W = cv.width = Math.max(1, Math.round(r.width * dpr)); H = cv.height = Math.max(1, Math.round(r.height * dpr)); }
    resize();
    const ro = window.ResizeObserver ? new ResizeObserver(resize) : null; if (ro) ro.observe(root); else addEventListener('resize', resize);
    let level = 0;
    // o: voice level 0..1, t: seconds, talk: 0..1
    function draw(o, t, talk, still) {
      level += ((still ? 0 : o) - level) * 0.35;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over';
      const bg = ctx.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, Math.max(W, H) * 0.8);
      bg.addColorStop(0, '#1b1d26'); bg.addColorStop(1, '#07080b'); ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
      const cx = W / 2, cy = H * 0.42, base = Math.min(W, H * 0.7) * 0.24;
      const R = base * (1 + (still ? 0 : Math.sin(t * 1.3) * 0.025) + level * 0.22 + talk * 0.04);
      // glow
      ctx.globalCompositeOperation = 'lighter';
      const glow = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 2.4);
      glow.addColorStop(0, rgba(ar, ag, ab, 0.35 + level * 0.25)); glow.addColorStop(1, rgba(ar, ag, ab, 0));
      ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, cy, R * 2.4, 0, Math.PI * 2); ctx.fill();
      // swirling lobes inside the orb
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
      ctx.globalCompositeOperation = 'source-over';
      const core = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.1, cx, cy, R);
      core.addColorStop(0, rgba(255, 255, 255, 0.95)); core.addColorStop(0.35, rgba(ar + (255 - ar) * 0.35, ag + (255 - ag) * 0.25, ab + (255 - ab) * 0.3, 1)); core.addColorStop(1, rgba(ar * 0.45, ag * 0.3, ab * 0.6 + 60, 1));
      ctx.fillStyle = core; ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
      ctx.globalCompositeOperation = 'lighter';
      const lobes = [[0.55, 0.9, [255, 140, 90]], [-0.7, 1.3, [120, 90, 255]], [1.1, 0.7, [255, 255, 255]]];
      for (const [sp, ph, [r, g, b]] of lobes) {
        const a = t * sp * (1 + level) + ph * 4, d = R * (0.35 + 0.12 * Math.sin(t * 0.9 + ph));
        const x = cx + Math.cos(a) * d, y = cy + Math.sin(a * 1.2) * d, rr = R * (0.55 + level * 0.25);
        const g2 = ctx.createRadialGradient(x, y, 0, x, y, rr); g2.addColorStop(0, rgba(r, g, b, 0.45)); g2.addColorStop(1, rgba(r, g, b, 0));
        ctx.fillStyle = g2; ctx.fillRect(x - rr, y - rr, rr * 2, rr * 2);
      }
      ctx.restore();
      // rim and ripple rings while speaking
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = rgba(255, 255, 255, 0.18); ctx.lineWidth = Math.max(1, R * 0.015); ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
      if (talk > 0.05 && !still) for (let k = 0; k < 3; k++) {
        const ph = ((t * 0.6 + k / 3) % 1), rr = R * (1.05 + ph * 0.7);
        ctx.strokeStyle = rgba(ar, ag, ab, (1 - ph) * 0.35 * talk); ctx.lineWidth = Math.max(1, R * 0.02); ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.stroke();
      }
    }
    return { draw, destroy() { if (ro) ro.disconnect(); else removeEventListener('resize', resize); } };
  }

  /* ---------- real person, real lips ----------
     A calm video of the person with their mouth closed plays, and for every moment of the voice the matching real mouth
     (cut from the person's own talking video, colour-matched and feathered) is laid exactly over their mouth, following
     the head in that frame. One video draw and one small image per frame: smooth on any laptop or phone. */
  function videoLipRenderer(root, src, L) {
    const cv = document.createElement('canvas'); cv.className = 'av-photo'; root.appendChild(cv);
    const ctx = cv.getContext('2d');
    const v = document.createElement('video'); v.muted = true; v.loop = true; v.playsInline = true; v.autoplay = true; v.preload = 'auto'; v.setAttribute('playsinline', '');
    const sheet = new Image(); sheet.decoding = 'async'; sheet.src = L.sheet;
    // tiles: [level, x, y, round?, wide?]; u: sheet pixels per unit (sharper mouths on HD videos)
    const byLevel = {}; L.tiles.forEach(([lv, x, y, rd, wd]) => { (byLevel[lv] = byLevel[lv] || []).push([x, y, rd || 0, wd || 0]); });
    const levels = Object.keys(byLevel).map(Number).filter((n) => n > 0).sort((a, b) => a - b);
    const u = L.u || 1;
    let W = 0, H = 0, fit = { s: 1, x: 0, y: 0 }, ready = false, mediaT = 0, cur = null, held = 0, seed = 7, alpha = 0;
    const VW = 720, VH = 1280;
    function resize() {
      const dpr = Math.min(2, window.devicePixelRatio || 1), r = root.getBoundingClientRect();
      W = cv.width = Math.max(1, Math.round(r.width * dpr)); H = cv.height = Math.max(1, Math.round(r.height * dpr));
      const vw = v.videoWidth || VW, vh = v.videoHeight || VH, s = Math.max(W / vw, H / vh);
      const faceY = (L.y + L.h * 0.3) * vh / VH; // keep the face a little above the middle
      fit = { s, x: (W - vw * s) / 2, y: Math.min(0, Math.max(H - vh * s, H * 0.42 - faceY * s)) };
    }
    // The exact frame on screen, so the mouth follows the head without drifting.
    const onFrame = (now, meta) => { mediaT = meta.mediaTime; v.requestVideoFrameCallback(onFrame); };
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(onFrame);
    v.addEventListener('loadeddata', () => { ready = true; resize(); }, { once: true });
    v.src = src; v.play().catch(() => {});
    /* Gestures while speaking (sheets built with tp): the talking video plays while the assistant speaks, so the real
       hand gestures and head movement show, with the voice's mouths pasted on its moving face. It's lined up with the
       listening video (same face position and size), cross-fades in when speech starts and back out a moment after it
       ends, and loops over the part whose face was tracked. The mouth fades out on frames where the head turns away. */
    const TP = Array.isArray(L.tp) && L.tp.length > 30 && L.tc && L.talking ? L.tp : null;
    const CI = L.c || [L.x + L.w / 2, L.y + (L.lip ? L.lip[1] : 0.42) * L.h]; // mouth centre on the listening video
    let tv = null, tvReady = false, tvT = 0, mixT = 0, hang = 0, alg = 1;
    const span = TP ? TP.length / L.fps : 0;
    if (TP) {
      tv = document.createElement('video'); tv.muted = true; tv.playsInline = true; tv.preload = 'auto'; tv.setAttribute('playsinline', '');
      const onT = (now, meta) => { tvT = meta.mediaTime; tv.requestVideoFrameCallback(onT); };
      if (tv.requestVideoFrameCallback) tv.requestVideoFrameCallback(onT);
      tv.addEventListener('loadeddata', () => { tvReady = true; }, { once: true });
      tv.src = L.gesture || L.talking; // the gestures video (mouth closed) when there is one
    }
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { v.play().catch(() => {}); if (tv && mixT > 0) tv.play().catch(() => {}); } });
    const ro = window.ResizeObserver ? new ResizeObserver(resize) : null; if (ro) ro.observe(root); else addEventListener('resize', resize);
    // Pick one of this level's real mouths: a round one ("oo") when the sound is round, a wide one ("ee") when it is wide,
    // else any (varied, never twice running).
    function pick(lv, round, wide = 0) {
      let list = byLevel[lv]; if (!list || !list.length) return null;
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      if (round > 0.4 && list.some((t) => t[2] > 0.4)) { const r = list.filter((t) => t[2] > 0.4); return r[seed % r.length]; }
      if (wide > 0.5 && list.some((t) => t[3] > 0.4)) { const r = list.filter((t) => t[3] > 0.4); return r[seed % r.length]; }
      if (round < 0.2 && wide < 0.3 && list.some((t) => t[2] < 0.4 && t[3] < 0.4)) list = list.filter((t) => t[2] < 0.4 && t[3] < 0.4); // a plain sound: not an "oo" or "ee" mouth
      let t = list[seed % list.length];
      if (cur && t === cur[1] && list.length > 1) t = list[(seed + 1) % list.length];
      return t;
    }
    /* Blending the mouth into the face, every frame.
       A mouth cut from the talking video was lit a little differently from the listening video playing now, and the
       light on the face changes as the head moves. So each frame the skin around the mouth is compared, cell by cell
       on a coarse grid, between the live listening frame and the mouth image, and the difference (only the soft,
       large-scale part: light and shade, not detail) is added to the mouth image. Its skin then takes the live face's
       lighting and the edge disappears, while the lips and teeth keep their own detail. The lips themselves are left
       out of the comparison (an open mouth must not be "corrected" towards the closed one underneath). */
    const TW = Math.ceil(L.w * u), TH = Math.ceil(L.h * u), GX = 14, GY = 10, SW = GX * 4, SH = GY * 4;
    const LIP = L.lip || [0.5, 0.42, 0.3, 0.22];
    // how much a point (fractions of the box) tells us about the skin: 0 on the lips, 1 well away from them
    const skinAt = (fx, fy) => { const e = ((fx - LIP[0]) / LIP[2]) ** 2 + ((fy - LIP[1]) / LIP[3]) ** 2; return e < 1.2 ? 0 : e < 2.2 ? e - 1.2 : 1; };
    let px = null, match = true; // the sheet's pixels; match: false if the browser won't let us read pixels
    const lows = new Map();       // per tile: its large-scale colour per grid cell, and how much skin each cell had
    const outC = document.createElement('canvas'); outC.width = TW; outC.height = TH;
    const octx = outC.getContext('2d'), outImg = octx.createImageData(TW, TH);
    const smp = document.createElement('canvas'); smp.width = SW; smp.height = SH;
    const sctx = smp.getContext('2d', { willReadFrequently: true });
    const D = new Float32Array(GX * GY * 3), live = new Float32Array(GX * GY * 4);
    let sw = null, frameNo = 0, prev = null, mix = 1;
    const readSheet = () => {
      if (px || !sheet.naturalWidth) return;
      try {
        const c = document.createElement('canvas'); c.width = sheet.naturalWidth; c.height = sheet.naturalHeight;
        const cx = c.getContext('2d', { willReadFrequently: true }); cx.drawImage(sheet, 0, 0);
        px = cx.getImageData(0, 0, c.width, c.height);
      } catch { match = false; }
    };
    if (sheet.complete) readSheet(); else sheet.addEventListener('load', readSheet);
    function lowOf(t) {
      const key = t[0] + ',' + t[1]; if (lows.has(key)) return lows.get(key);
      const acc = new Float32Array(GX * GY * 4), d = px.data, PW = px.width;
      for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
        const i = ((t[1] + y) * PW + t[0] + x) * 4, a = d[i + 3] / 255;
        const w = a * a * skinAt((x + 0.5) / TW, (y + 0.5) / TH); if (w <= 0) continue;
        const c = (Math.min(GY - 1, (y * GY / TH) | 0) * GX + Math.min(GX - 1, (x * GX / TW) | 0)) * 4;
        acc[c] += d[i] * w; acc[c + 1] += d[i + 1] * w; acc[c + 2] += d[i + 2] * w; acc[c + 3] += w;
      }
      lows.set(key, acc); return acc;
    }
    // weights for the live frame's sample grid: the same soft edge and lip hole as the mouth image
    function sampleWeights(t) {
      sw = new Float32Array(SW * SH); const d = px.data, PW = px.width;
      for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
        const a = d[((t[1] + (((y + 0.5) * TH / SH) | 0)) * PW + t[0] + (((x + 0.5) * TW / SW) | 0)) * 4 + 3] / 255;
        sw[y * SW + x] = a * a * skinAt((x + 0.5) / SW, (y + 0.5) / SH);
      }
    }
    // The live listening frame's large-scale colour under the box, per grid cell.
    function liveLow(sx, sy, sWv, sHv, from = v) {
      sctx.clearRect(0, 0, SW, SH); sctx.drawImage(from, sx, sy, sWv, sHv, 0, 0, SW, SH);
      const d = sctx.getImageData(0, 0, SW, SH).data; live.fill(0);
      for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) {
        const w = sw[y * SW + x]; if (w <= 0) continue;
        const i = (y * SW + x) * 4, c = (((y / 4) | 0) * GX + ((x / 4) | 0)) * 4;
        live[c] += d[i] * w; live[c + 1] += d[i + 1] * w; live[c + 2] += d[i + 2] * w; live[c + 3] += w;
      }
    }
    // D = live - mouth image, per cell; cells with too little skin (on the lips) are filled in smoothly from around them.
    function solve(lowA, lowB, m) {
      const ok = new Uint8Array(GX * GY); let gr = 0, gg = 0, gb = 0, gn = 0;
      for (let c = 0; c < GX * GY; c++) {
        const lw = live[c * 4 + 3], aw = lowA[c * 4 + 3], bw = lowB ? lowB[c * 4 + 3] : aw;
        if (lw < 0.5 || aw < 0.5 || bw < 0.5) continue;
        for (let k = 0; k < 3; k++) {
          const tA = lowA[c * 4 + k] / aw, tB = lowB ? lowB[c * 4 + k] / bw : tA;
          D[c * 3 + k] = live[c * 4 + k] / lw - (tB + (tA - tB) * m);
        }
        ok[c] = 1; gr += D[c * 3]; gg += D[c * 3 + 1]; gb += D[c * 3 + 2]; gn++;
      }
      if (!gn) { D.fill(0); return; }
      for (let c = 0; c < GX * GY; c++) if (!ok[c]) { D[c * 3] = gr / gn; D[c * 3 + 1] = gg / gn; D[c * 3 + 2] = gb / gn; }
      const T = new Float32Array(D.length);
      for (let it = 0; it < 24; it++) { // fill the lip cells from their neighbours
        for (let y = 0; y < GY; y++) for (let x = 0; x < GX; x++) {
          const c = y * GX + x; if (ok[c] && it < 23) continue;
          for (let k = 0; k < 3; k++) {
            let s = 0, n = 0;
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < GX && Y < GY) { s += D[(Y * GX + X) * 3 + k]; n++; } }
            T[c * 3 + k] = it < 23 ? s / n : (D[c * 3 + k] * 2 + s) / (2 + n); // last pass: a light smoothing everywhere
          }
        }
        for (let c = 0; c < GX * GY; c++) if (!ok[c] || it === 23) for (let k = 0; k < 3; k++) D[c * 3 + k] = Math.max(-70, Math.min(70, T[c * 3 + k]));
      }
    }
    // The mouth image with the lighting difference added (smoothly interpolated across the grid), into outC.
    function compose(tA, tB, m) {
      const d = px.data, PW = px.width, o = outImg.data;
      for (let y = 0; y < TH; y++) {
        const gy = Math.max(0, Math.min(GY - 1.001, (y + 0.5) / TH * GY - 0.5)), y0 = gy | 0, fy = gy - y0;
        for (let x = 0; x < TW; x++) {
          const i = ((tA[1] + y) * PW + tA[0] + x) * 4, oi = (y * TW + x) * 4;
          let r = d[i], g = d[i + 1], b = d[i + 2], a = d[i + 3];
          if (tB) { const j = ((tB[1] + y) * PW + tB[0] + x) * 4; r = d[j] + (r - d[j]) * m; g = d[j + 1] + (g - d[j + 1]) * m; b = d[j + 2] + (b - d[j + 2]) * m; a = d[j + 3] + (a - d[j + 3]) * m; }
          if (a < 1) { o[oi + 3] = 0; continue; }
          const gx = Math.max(0, Math.min(GX - 1.001, (x + 0.5) / TW * GX - 0.5)), x0 = gx | 0, fx = gx - x0;
          const c00 = (y0 * GX + x0) * 3, c01 = c00 + 3, c10 = c00 + GX * 3, c11 = c10 + 3;
          const w00 = (1 - fx) * (1 - fy), w01 = fx * (1 - fy), w10 = (1 - fx) * fy, w11 = fx * fy;
          o[oi] = r + D[c00] * w00 + D[c01] * w01 + D[c10] * w10 + D[c11] * w11;
          o[oi + 1] = g + D[c00 + 1] * w00 + D[c01 + 1] * w01 + D[c10 + 1] * w10 + D[c11 + 1] * w11;
          o[oi + 2] = b + D[c00 + 2] * w00 + D[c01 + 2] * w01 + D[c10 + 2] * w10 + D[c11 + 2] * w11;
          o[oi + 3] = a;
        }
      }
      octx.putImageData(outImg, 0, 0);
    }

    /* Natural pace. Real lips don't follow every flicker of loudness: a mouth shape lasts about a syllable (~0.1 s),
       one shape flows into the next, and the mouth only opens wide on stressed, loud sounds. So the voice level is
       smoothed (opening a little faster than closing, like a jaw), a shape is held for at least HOLD_MS, it only moves
       to another level when the voice has clearly left the current one, and shapes blend over BLEND_MS. */
    const HOLD_MS = 110, BLEND_MS = 90, OPEN_S = 0.045, CLOSE_S = 0.085;
    let lvl = 0, heldMs = 0, lastT = 0;
    // level: how open the mouth is right now, 0..1 (from the live voice); talk: 0..1, eases in and out with speech;
    // round: 0..1, how rounded the sound is (o, u, w); cue: { nod, think, gx } small head movements that go with speech;
    // wide: 0..1, how wide the sound is (ee).
    function draw(level, talk = level > 0 ? 1 : 0, round = 0, cue = null, wide = 0) {
      if (!ready || !W) return;
      const now = performance.now(), dt = lastT ? Math.min(0.1, (now - lastT) / 1000) : 1 / 60; lastT = now;
      lvl += (level - lvl) * (1 - Math.exp(-dt / (level > lvl ? OPEN_S : CLOSE_S)));
      // The whole picture moves a touch with the speech (a nod when a phrase starts, a tilt while thinking, a glance):
      // the face takes part in talking instead of only the mouth. The mouth is drawn with the same movement.
      // The talking video: in as soon as speech starts, out a moment after it ends (pauses between sentences keep it).
      if (TP) {
        hang = talk > 0.02 && tvReady ? 0.3 : Math.max(0, hang - dt);
        const on = hang > 0 ? 1 : 0;
        mixT += (on - mixT) * (1 - Math.exp(-dt / 0.07)); // quick: a slow cross-fade shows two faces at once
        if (on && tv.paused) tv.play().catch(() => {});
        if (!on && mixT < 0.01 && !tv.paused) { tv.pause(); if (tv.currentTime > span * 0.6) tv.currentTime = 0; } // start the next answer fresh
        if (tv.currentTime >= span - 0.08) tv.currentTime = 0; // loop over the tracked part only
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      if (cue) { // the made-up head movements stand down while the real ones from the talking video show
        const dpr = W / Math.max(1, root.clientWidth), cx = W / 2, cy = H * 0.45, cm = 1 - mixT;
        ctx.translate(cx + cue.gx * 6 * dpr * cm, cy + (cue.nod * 5 - cue.think * 3) * dpr * cm);
        ctx.rotate(((cue.think * 1.2 + cue.gx * 0.6) * cm * Math.PI) / 180);
        ctx.scale(1.04, 1.04); ctx.translate(-cx, -cy);
      }
      ctx.globalAlpha = 1;
      ctx.drawImage(v, fit.x, fit.y, v.videoWidth * fit.s, v.videoHeight * fit.s);
      const k = fit.s * (v.videoWidth / VW), vu = v.videoWidth / VW; // screen px and video px per unit
      const vuT = TP && tv.videoWidth ? tv.videoWidth / VW : 1;
      // The listening head's movement now, interpolated between the tracked frames so the mouth glides with the face.
      const it = v.requestVideoFrameCallback ? mediaT : v.currentTime;
      const n = L.base.length, fr = it * L.fps, f0 = Math.floor(fr), fa = fr - f0;
      const b0 = L.base[((f0 % n) + n) % n], b1 = L.base[(((f0 + 1) % n) + n) % n];
      const bx = b0[0] + (b1[0] - b0[0]) * fa, by = b0[1] + (b1[1] - b0[1]) * fa;
      // Where the mouth goes (listening-video units): its centre, size and tilt. The listening face unless the talking
      // video shows.
      let mx = CI[0] + bx, my = CI[1] + by, sc = 1, rot = 0, face = 1, p = null;
      if (TP) alg += ((mixT > 0.9 && talk > 0.5 ? 0 : 1) - alg) * (1 - Math.exp(-dt / 0.25));
      if (TP && mixT > 0.004 && tvReady) {
        const tt = tv.requestVideoFrameCallback ? tvT : tv.currentTime, g = Math.max(0, Math.min(TP.length - 1.001, tt * L.fps)), g0 = g | 0, ga = g - g0;
        p = TP[g0].map((x, j) => x + (TP[g0 + 1][j] - x) * ga);
        // its face on screen: lined up so its typical face lands where the listening face is, at the same size
        const s2 = L.tc[2], tx = CI[0] + (p[0] - L.tc[0]) / s2, ty = CI[1] + (p[1] - L.tc[1]) / s2, ts = p[2] / s2, tr = p[3];
        // While the two cross-fade, the talking video is also moved so its face sits exactly on the listening face, at
        // the same size and tilt (else both faces show at once, a double image). Once it shows on its own, that eases
        // off and the head moves freely; when speech ends it lines up again before fading back.
        const ex = tx + (mx - tx) * alg, ey = ty + (my - ty) * alg, es = Math.pow(ts, -alg), er = -tr * alg;
        ctx.save();
        ctx.translate(fit.x + ex * k, fit.y + ey * k); ctx.rotate(er); ctx.scale(es, es); ctx.translate(-(fit.x + tx * k), -(fit.y + ty * k));
        const ks = k / (vuT * s2);
        ctx.globalAlpha = Math.min(1, mixT);
        ctx.drawImage(tv, fit.x + (CI[0] - L.tc[0] / s2) * k, fit.y + (CI[1] - L.tc[1] / s2) * k, tv.videoWidth * ks, tv.videoHeight * ks);
        ctx.restore();
        // the mouth sits on the talking face as drawn (moving to it from the listening face as it fades in)
        const m = Math.min(1, mixT);
        mx += (ex - mx) * m; my += (ey - my) * m; sc = 1 + (ts * es - 1) * m; rot = (tr + er) * m; face = 1 + (p[4] - 1) * m;
      }
      // pick the mouth: closed below a whisper, else one of the real mouths for this loudness. Wide-open mouths are kept
      // for the loudest moments (curve), and a level change needs the voice to be well past the current level's edge.
      const shaped = Math.pow(Math.max(0, Math.min(1, (lvl - 0.06) / 0.86)), 1.35);
      const N = levels.length, curIdx = cur && cur[0] ? levels.indexOf(cur[0]) : -1;
      let idx = lvl < 0.08 || !N ? -1 : Math.min(N - 1, Math.floor(shaped * N));
      if (curIdx >= 0 && idx >= 0 && Math.abs(shaped * N - (curIdx + 0.5)) < 0.85) idx = curIdx; // hysteresis
      const want = idx < 0 ? 0 : levels[idx];
      heldMs += dt * 1000;
      // closedWhenSilent: a real closed mouth covers the listening loop while speaking, so pauses never flick to the other face.
      const rest = L.closedWhenSilent && byLevel[0];
      if ((want !== (cur ? cur[0] : 0) || (!cur && rest)) && (heldMs >= HOLD_MS || !cur)) {
        const t = want ? pick(want, round, wide) : rest ? pick(0, 0) : null;
        if (t && cur && t !== cur[1]) { prev = cur[1]; mix = 0; } // blend from the last mouth
        cur = t ? [want, t] : null; heldMs = 0;
      }
      mix = Math.min(1, mix + (dt * 1000) / BLEND_MS);
      // Fade the pasted mouths in when speech starts and out once it ends, so the face never pops.
      // (and keep a closed mouth on the talking video until it has faded out, so its own moving mouth never shows)
      alpha += ((cur && (talk > 0.02 || mixT > 0.02) ? 1 : 0) - alpha) * (1 - Math.exp(-dt / 0.06));
      if (cur && alpha > 0.01 && sheet.complete && sheet.naturalWidth) {
        const ox = L.x - CI[0], oy = L.y - CI[1]; // the box's corner from the mouth centre
        ctx.save();
        ctx.translate(fit.x + mx * k, fit.y + my * k); if (rot) ctx.rotate(rot); if (sc !== 1) ctx.scale(sc, sc);
        ctx.globalAlpha = Math.min(1, alpha) * face;
        if (match && px) {
          try {
            const tB = mix < 1 && prev ? prev : null;
            if (!sw) sampleWeights(cur[1]);
            // the light changes slowly: measure it every other frame, and again whenever the mouth changes. It's measured
            // on whichever video shows most right now.
            if (frameNo++ % 2 === 0 || tB || mix < 1) {
              if (p && mixT > 0.5) liveLow((p[0] + ox * p[2]) * vuT, (p[1] + oy * p[2]) * vuT, L.w * p[2] * vuT, L.h * p[2] * vuT, tv);
              else liveLow((L.x + bx) * vu, (L.y + by) * vu, L.w * vu, L.h * vu);
              solve(lowOf(cur[1]), tB && lowOf(tB), mix);
            }
            compose(cur[1], tB, mix);
            ctx.drawImage(outC, 0, 0, TW, TH, ox * k, oy * k, L.w * k, L.h * k);
          } catch { match = false; }
        }
        if (!match || !px) ctx.drawImage(sheet, cur[1][0], cur[1][1], L.w * u, L.h * u, ox * k, oy * k, L.w * k, L.h * k);
        ctx.restore();
      }
    }
    return { draw, destroy() { if (ro) ro.disconnect(); for (const x of tv ? [v, tv] : [v]) { x.pause(); x.removeAttribute('src'); x.load(); } } };
  }

  /* ---------- talking photo ---------- */
  // src: a portrait photo, or (asVideo) a looping video of the real person with their mouth closed. Either way the
  // mouth is opened by the voice, so the lips follow every word.
  function photoRenderer(root, src, face, asVideo) {
    const cv = document.createElement('canvas'); cv.className = 'av-photo'; root.appendChild(cv);
    const ctx = cv.getContext('2d'), off = document.createElement('canvas'), octx = off.getContext('2d');
    let img;
    if (asVideo) { img = document.createElement('video'); img.muted = true; img.loop = true; img.playsInline = true; img.autoplay = true; img.preload = 'auto'; img.setAttribute('playsinline', ''); }
    else { img = new Image(); img.decoding = 'async'; }
    const IW = () => img.naturalWidth || img.videoWidth, IH = () => img.naturalHeight || img.videoHeight;
    let ready = false, lids = [[185, 128, 104], [185, 128, 104]], W = 0, H = 0, fit = { s: 1, x: 0, y: 0 };
    function sampleLids() { // eyelid skin colour: the lighter of the skin above the crease and under the eye (never lashes or brows)
      try {
        const t = document.createElement('canvas'); t.width = IW(); t.height = IH(); const c = t.getContext('2d', { willReadFrequently: true }); c.drawImage(img, 0, 0);
        const avg = (px, py, sz) => { const d = c.getImageData(px - sz / 2, py - sz / 4, sz, sz / 2).data; let r = 0, g = 0, b = 0, n = 0; for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; } return n ? [r / n, g / n, b / n] : null; };
        const lum = (k) => 0.3 * k[0] + 0.59 * k[1] + 0.11 * k[2];
        lids = [face.l, face.r].map(([x, y, w]) => {
          const ew = w * t.width, px = x * t.width, ey = y * t.height, sz = Math.max(4, ew * 0.24);
          const a = avg(px, ey - ew * 0.78, sz), b = avg(px, ey + ew * 0.85, sz), k = !a ? b : !b ? a : lum(a) > lum(b) ? a : b;
          return k ? k.map((v) => Math.round(v * 0.88)) : [185, 128, 104]; // a touch darker: a closed lid is in shadow
        });
      } catch {}
    }
    function resize() {
      const dpr = Math.min(2, window.devicePixelRatio || 1), r = root.getBoundingClientRect();
      W = cv.width = Math.max(1, Math.round(r.width * dpr)); H = cv.height = Math.max(1, Math.round(r.height * dpr));
      if (!ready) return;
      const iw = IW(), ih = IH(), s = Math.max(W / iw, H / ih) * 1.06; // a little zoom hides edges while the head moves
      const fx = face.mouth[0] * iw, fy = (((face.l[1] + face.r[1]) / 2 + face.mouth[1]) / 2) * ih;
      fit = { s, x: Math.min(0, Math.max(W - iw * s, W / 2 - fx * s)), y: Math.min(0, Math.max(H - ih * s, H * 0.44 - fy * s)) };
    }
    if (asVideo) { img.addEventListener('loadeddata', () => { ready = true; resize(); }, { once: true }); img.src = src; img.play().catch(() => {}); document.addEventListener('visibilitychange', () => { if (!document.hidden) img.play().catch(() => {}); }); }
    else { img.onload = () => { ready = true; sampleLids(); resize(); }; img.src = src; }
    const ro = window.ResizeObserver ? new ResizeObserver(resize) : null; if (ro) ro.observe(root); else addEventListener('resize', resize);

    // o: mouth opening 0..1, wf: width factor (~1), round: pucker 0..1, blink 0..1, t seconds, talk 0..1
    function draw(o, wf, round, blink, t, talk, still, cue = {}) {
      if (!ready || !W) return;
      const nod = still ? 0 : cue.nod || 0, think = still ? 0 : cue.think || 0, gx = still ? 0 : cue.gx || 0;
      const iw = IW(), ih = IH();
      const mx = face.mouth[0] * iw, my = face.mouth[1] * ih, mw = face.mouth[2] * iw, chin = Math.max(my + mw * 0.4, face.chin * ih);
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H);
      // head: slow breathing, a gentle sway, small nods while talking (pivot at the neck)
      const px = fit.x + mx * fit.s, py = fit.y + (chin + (chin - my) * 0.9) * fit.s;
      const ang = still ? 0 : (Math.sin(t * 0.55) * 0.5 + Math.sin(t * 0.21) * 0.35 + talk * Math.sin(t * 2.4) * 0.45 + think * 1.8 + gx * 1.1) * Math.PI / 180;
      const br = still ? 1 : 1 + Math.sin(t * 1.25) * 0.0035, bob = still ? 0 : (talk * Math.sin(t * 4.1) * 0.9 + nod * 2.6 - think * 1.2) * fit.s;
      ctx.translate(px, py); ctx.rotate(ang); ctx.scale(br, br); ctx.translate(-px + gx * 2.5 * fit.s, -py + bob);
      ctx.translate(fit.x, fit.y); ctx.scale(fit.s, fit.s);
      ctx.drawImage(img, 0, 0);
      const drop = o * mw * 0.2;
      if (drop > 0.35) {
        // Only the mouth opens: at the lip line the lower lip moves down inside the mouth's width and nowhere else; lower
        // down, the beard and chin move with it, fading out towards the cheeks and the neck. The inside of the mouth fills
        // exactly the gap the lower lip leaves, so nothing tears or shows twice.
        const mHalf = mw * (asVideo ? 0.46 : 0.58) * wf * (1 - round * 0.3), halfW = mw * 2.1;
        const x0 = Math.max(0, mx - halfW), x1 = Math.min(iw, mx + halfW), y1 = Math.min(ih, chin + (chin - my) * 0.7);
        const bump = (x, h) => { const u = Math.min(1, Math.abs(x - mx) / h); return 0.5 + 0.5 * Math.cos(Math.PI * u); };
        const D = (x, y) => {
          const uy = Math.min(1, Math.max(0, (y - my) / (y1 - my)));
          const sw = Math.min(1, uy / 0.35), s2 = sw * sw * (3 - 2 * sw);
          const wy = uy < 0.55 ? 1 : 0.5 + 0.5 * Math.cos(Math.PI * (uy - 0.55) / 0.45);
          return drop * bump(x, mHalf + (halfW - mHalf) * s2) * wy;
        };
        // inside of the mouth, with upper teeth and a hint of tongue
        ctx.save(); ctx.beginPath();
        const N = 28, lift = asVideo ? drop * 0.22 : 0; // a real upper lip lifts a little in the middle
        for (let k = 0; k <= N; k++) { const x = mx - mHalf + (2 * mHalf * k) / N, y = my - lift * bump(x, mHalf); if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
        for (let k = N; k >= 0; k--) { const x = mx - mHalf + (2 * mHalf * k) / N; ctx.lineTo(x, my + D(x, my) + 0.6); }
        ctx.closePath();
        if (asVideo) {
          // real face: soft edges, warm dark inside, upper teeth and tongue as soft shapes (no hard white bar)
          ctx.filter = `blur(${Math.max(0.6, mw * 0.012 * fit.s).toFixed(2)}px)`;
          ctx.fillStyle = 'rgb(70,26,30)'; ctx.fill(); ctx.clip();
          const th = Math.min(drop * 0.26, mw * 0.05);
          ctx.fillStyle = 'rgba(206,192,184,.9)'; ctx.beginPath(); ctx.ellipse(mx, my - lift * 0.6 + th * 0.2, mHalf * 0.62, th + lift * 0.4, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = 'rgba(140,62,66,.8)'; ctx.beginPath(); ctx.ellipse(mx, my + drop * 0.9, mHalf * 0.5, drop * 0.35, 0, 0, Math.PI * 2); ctx.fill();
          ctx.filter = 'none';
        } else {
          const g = ctx.createLinearGradient(0, my, 0, my + drop); g.addColorStop(0, '#2a0a0c'); g.addColorStop(1, '#43141a');
          ctx.fillStyle = g; ctx.fill(); ctx.clip();
          ctx.fillStyle = 'rgba(236,228,218,.9)'; ctx.fillRect(mx - mHalf, my - 1, mHalf * 2, Math.min(drop * 0.3, mw * 0.06) + 1);
          ctx.fillStyle = 'rgba(150,60,66,.7)'; ctx.beginPath(); ctx.ellipse(mx, my + drop * 0.95, mHalf * 0.55, drop * 0.35, 0, 0, Math.PI * 2); ctx.fill();
        }
        ctx.restore();
        // the moving part, in vertical strips: thin ones across the mouth (where the movement changes fast), wider outside
        const xs = []; for (let x = x0; x < x1; ) { xs.push(x); x += Math.abs(x - mx) < mHalf * 1.4 ? 2.5 : 10; } xs.push(x1);
        const ROWS = 12, rh = (y1 - my) / ROWS;
        if (rh > 0.5) {
          for (let i = 0; i < xs.length - 1; i++) {
            const xa = xs[i], cw = xs[i + 1] - xa, xc = xa + cw / 2;
            for (let j = 0; j < ROWS; j++) {
              const ya = my + j * rh, yb = ya + rh, da = ya + D(xc, ya), db = yb + D(xc, yb);
              ctx.drawImage(img, xa, ya, cw, rh, xa - 0.25, da, cw + 0.5, db - da + 0.5);
            }
          }
        }
      }
      if (blink > 0.02 && !asVideo) [face.l, face.r].forEach(([x, y, w], i) => {
        const ex = x * iw, ey = y * ih, ew = w * iw, rx = ew * 0.62, ry = ew * 0.34;
        ctx.save(); ctx.beginPath(); ctx.ellipse(ex, ey, rx, ry, 0, 0, Math.PI * 2); ctx.clip();
        const lidY = ey - ry + ry * 2 * blink, [lr, lg, lb] = lids[i];
        const lg2 = ctx.createLinearGradient(0, ey - ry, 0, lidY); lg2.addColorStop(0, `rgb(${lr},${lg},${lb})`); lg2.addColorStop(1, `rgb(${Math.round(lr * 0.86)},${Math.round(lg * 0.84)},${Math.round(lb * 0.84)})`);
        ctx.fillStyle = lg2; ctx.fillRect(ex - rx, ey - ry - 1, rx * 2, lidY - (ey - ry) + 1);
        ctx.strokeStyle = 'rgba(35,22,18,.75)'; ctx.lineWidth = Math.max(1, ew * 0.07); ctx.beginPath(); ctx.moveTo(ex - rx, lidY - ry * 0.25); ctx.quadraticCurveTo(ex, lidY + ry * 0.2, ex + rx, lidY - ry * 0.25); ctx.stroke();
        ctx.restore();
      });
    }
    return { draw, destroy() { if (ro) ro.disconnect(); else removeEventListener('resize', resize); } };
  }

  // Live lip-sync by Simli: a real face streamed over WebRTC. We send it our own voice (16 kHz, 16-bit mono PCM);
  // it plays that voice back through its <audio> element with lips that match. Connects on the visitor's first
  // tap or key press (or first answer), so an unopened page spends no Simli minutes.
  function simliRenderer(root, tokenUrl) {
    const video = document.createElement('video'); video.className = 'av-live'; video.autoplay = true; video.playsInline = true; video.muted = true;
    const audioEl = document.createElement('audio'); audioEl.autoplay = true;
    root.append(video, audioEl);
    let lib = null, client = null, ready = false, pending = null, dead = false, waitUntil = 0;
    // Simli allows few live sessions at once, and a failed or abandoned one still counts until it times out.
    // So after a failure we wait before asking again, and we close the session when the page goes away.
    const close = () => { const c = client; if (c) c.stop().catch(() => {}); };
    addEventListener('pagehide', () => { dead = true; close(); });
    // When Simli closes an idle session, the visitor's next tap or key press reconnects it, so the face is back
    // before their next question arrives instead of making that answer wait for the connection.
    const down = () => { const was = ready || client; ready = false; client = null; root.classList.remove('simli-on'); if (was && !dead) rearm(); };
    function rearm() { removeEventListener('pointerdown', warm); removeEventListener('keydown', warm); addEventListener('pointerdown', warm, { once: true }); addEventListener('keydown', warm, { once: true }); }
    function connect() {
      if (ready) return Promise.resolve(true);
      if (pending || dead) return pending || Promise.resolve(false);
      if (Date.now() < waitUntil) return Promise.resolve(false);
      pending = (async () => {
        lib = lib || (await import('/vendor/simli.mjs')).default;
        const r = await fetch(tokenUrl, { method: 'POST' });
        if (!r.ok) { if (r.status === 400) dead = true; throw new Error('token ' + r.status); }
        const { token } = await r.json();
        const c = new lib.SimliClient(token, video, audioEl, null, lib.LogLevel ? lib.LogLevel.ERROR : undefined);
        c.on('speaking', () => { if (client === c && api.onSpeaking) api.onSpeaking(); });
        c.on('stop', () => { if (client === c) down(); });
        c.on('error', () => { if (client === c) down(); });
        client = c;
        await c.start();
        if (client !== c) return false;
        ready = true; root.classList.add('simli-on'); audioEl.play().catch(() => {});
        return true;
      })().catch((e) => {
        const msg = String((e && (e.message || e)) || '');
        console.warn('[avatar] live lip-sync unavailable:', msg);
        waitUntil = Date.now() + (/RATE LIMIT|429/i.test(msg) ? 100000 : 30000);
        close(); down(); return false;
      }).finally(() => { pending = null; });
      return pending;
    }
    const warm = () => { connect(); };
    addEventListener('pointerdown', warm, { once: true }); addEventListener('keydown', warm, { once: true });
    // Our voice file -> 16 kHz mono 16-bit PCM (the browser resamples while decoding). The silence the voice model
    // leaves at both ends of every sentence is trimmed to a short breath, so sentences flow without gaps.
    // Returns { pcm, lead }: lead is the seconds cut from the start (word timings shift by it).
    async function pcm(url, trim = false) {
      const buf = await (await fetch(url)).arrayBuffer();
      const ab = await new OfflineAudioContext(1, 16000, 16000).decodeAudioData(buf);
      let f = ab.getChannelData(0), lead = 0;
      if (trim) {
        const quiet = 0.012, pad = Math.round(0.06 * 16000);
        let a = 0, b = f.length - 1;
        while (a < b && Math.abs(f[a]) < quiet) a++;
        while (b > a && Math.abs(f[b]) < quiet) b--;
        a = Math.max(0, a - pad); b = Math.min(f.length - 1, b + pad * 2);
        if (b - a > 1600) { lead = a / 16000; f = f.subarray(a, b + 1); }
      }
      const out = new Int16Array(f.length);
      for (let i = 0; i < f.length; i++) { const s = Math.max(-1, Math.min(1, f[i])); out[i] = s < 0 ? s * 0x8000 : s * 0x7fff; }
      return { pcm: out, lead };
    }
    function push(s) {
      const bytes = new Uint8Array(s.buffer, s.byteOffset, s.byteLength);
      audioEl.play().catch(() => {});
      for (let i = 0; i < bytes.length; i += 6000) client.sendAudioData(bytes.subarray(i, Math.min(bytes.length, i + 6000)));
    }
    const api = {
      onSpeaking: null,
      get ready() { return ready; },
      connect, pcm,
      // Adds one decoded clip to what Simli is saying (it plays queued audio back to back).
      push(s) { if (!ready || !client) return false; push(s); return true; },
      // Sends one clip; resolves with its length in seconds, or 0 when it couldn't be sent.
      async say(url) {
        if (!ready && !(await Promise.race([connect(), new Promise((r) => setTimeout(() => r(false), 4000))]))) return 0; // played in the normal voice instead
        const { pcm: s } = await pcm(url);
        if (!ready || !client) return 0;
        push(s);
        return s.length / 16000;
      },
      clear() { try { if (client && ready) client.ClearBuffer(); } catch {} },
      setMuted(m) { audioEl.muted = m; },
      destroy() { dead = true; removeEventListener('pointerdown', warm); removeEventListener('keydown', warm); const c = client; down(); if (c) c.stop().catch(() => {}); },
    };
    return api;
  }

  // Live face by Tavus: a real face streamed over a Daily video call. It says our answer text in its own voice with
  // matching lips (Tavus "echo" mode: no Tavus AI, no listening). Connects on the visitor's first tap, key press or
  // answer; the conversation is ended when the page closes, so it stops spending Tavus minutes.
  function tavusRenderer(root, startUrl) {
    const video = document.createElement('video'); video.className = 'av-live'; video.autoplay = true; video.playsInline = true; video.muted = true;
    const audioEl = document.createElement('audio'); audioEl.autoplay = true;
    root.append(video, audioEl);
    let call = null, conv = null, ready = false, pending = null, dead = false, faceIn = null, waitUntil = 0;
    const endConv = () => { if (!conv) return; try { navigator.sendBeacon(startUrl + '/end', new Blob([JSON.stringify({ id: conv.id })], { type: 'application/json' })); } catch {} conv = null; };
    const down = () => { const c = call, was = ready || c; ready = false; call = null; root.classList.remove('simli-on'); endConv(); if (c) c.destroy().catch(() => {}); if (was && !dead) rearm(); };
    function rearm() { removeEventListener('pointerdown', warm); removeEventListener('keydown', warm); addEventListener('pointerdown', warm, { once: true }); addEventListener('keydown', warm, { once: true }); }
    const loadDaily = () => window.Daily ? Promise.resolve(window.Daily) : new Promise((ok, bad) => {
      const sc = document.createElement('script'); sc.src = 'https://unpkg.com/@daily-co/daily-js'; sc.onload = () => ok(window.Daily); sc.onerror = () => bad(new Error('video library did not load')); document.head.append(sc);
    });
    function connect() {
      if (ready) return Promise.resolve(true);
      if (pending || dead) return pending || Promise.resolve(false);
      if (Date.now() < waitUntil) return Promise.resolve(false);
      pending = (async () => {
        const D = await loadDaily();
        const r = await fetch(startUrl, { method: 'POST' });
        if (!r.ok) { if (r.status === 400) dead = true; throw new Error('start ' + r.status); }
        conv = await r.json();
        const c = D.createCallObject({ audioSource: false, videoSource: false });
        call = c;
        const got = new Promise((ok) => { faceIn = ok; });
        c.on('track-started', (e) => {
          if (call !== c || !e || !e.participant || e.participant.local || !e.track) return;
          if (e.track.kind === 'video') { video.srcObject = new MediaStream([e.track]); video.play().catch(() => {}); if (faceIn) faceIn(true); }
          if (e.track.kind === 'audio') { audioEl.srcObject = new MediaStream([e.track]); audioEl.play().catch(() => {}); }
        });
        c.on('app-message', (e) => {
          const d = e && e.data; if (call !== c || !d || d.message_type !== 'conversation') return;
          const who = d.properties && d.properties.role; if (who && who !== 'pal' && who !== 'replica') return;
          if (d.event_type === 'conversation.started_speaking' && api.onSpeaking) api.onSpeaking();
          if (d.event_type === 'conversation.stopped_speaking' && api.onStopped) api.onStopped();
        });
        c.on('left-meeting', () => { if (call === c) down(); });
        c.on('error', () => { if (call === c) down(); });
        c.on('participant-left', (e) => { if (call === c && e && e.participant && !e.participant.local) down(); });
        await c.join({ url: conv.url, startAudioOff: true, startVideoOff: true });
        // The face joins a few seconds after us: wait for its video (at most 25 s).
        const ok = await Promise.race([got, new Promise((t) => setTimeout(() => t(false), 25000))]);
        if (call !== c || !ok) { if (call === c) down(); return false; }
        ready = true; root.classList.add('simli-on'); audioEl.play().catch(() => {});
        return true;
      })().catch((e) => { console.warn('[avatar] live face unavailable:', e && (e.message || e)); down(); return false; }).finally(() => { pending = null; });
      return pending;
    }
    const warm = () => { connect(); };
    addEventListener('pointerdown', warm, { once: true }); addEventListener('keydown', warm, { once: true });
    addEventListener('pagehide', endConv);
    const send = (event_type, properties) => { if (call && conv) call.sendAppMessage({ message_type: 'conversation', event_type, conversation_id: conv.id, ...(properties ? { properties } : {}) }, '*'); };
    const api = {
      onSpeaking: null, onStopped: null,
      get ready() { return ready; },
      connect,
      // Says the text; resolves false when the face couldn't connect in time (the caller then uses another voice).
      async say(text) {
        if (!ready && !(await Promise.race([connect(), new Promise((t) => setTimeout(() => t(false), 30000))]))) return false;
        if (!ready) return false;
        audioEl.play().catch(() => {});
        send('conversation.echo', { modality: 'text', text: String(text).slice(0, 4000), done: true });
        return true;
      },
      clear() { try { send('conversation.interrupt'); } catch {} },
      setMuted(m) { audioEl.muted = m; },
      destroy() { dead = true; removeEventListener('pointerdown', warm); removeEventListener('keydown', warm); removeEventListener('pagehide', endConv); down(); },
    };
    return api;
  }

  function create(container, opts) {
    const colors = { skin: '#c68863', hair: '#2b1d16', shirt: '#e4002b', bg: '#111111', ...(opts.colors || {}) };
    const audio = new Audio(); audio.preload = 'auto';
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Real person (video) with face points: the closed-mouth video plays and the voice opens the mouth, so the lips match.
    const realLips = opts.mode === 'video' && opts.idle && opts.videoLips;
    const vidLip = !realLips && opts.mode === 'video' && opts.idle && opts.videoFace;
    let mode = realLips ? 'lips' : vidLip ? 'photo' : opts.mode === 'video' && opts.idle && opts.talking ? 'video' : opts.mode === 'photo' && opts.photo && opts.face ? 'photo' : opts.mode === 'animated' ? 'animated' : opts.mode === '3d' && opts.vrm ? '3d' : opts.mode === 'simli' && opts.simliToken ? 'simli' : opts.mode === 'tavus' && opts.tavusUrl ? 'tavus' : 'orb';
    let tavHeard = false;
    let photo = null, orb = null, three = null, lips = null, sim = null, tav = null, talkAmt = 0, lastTalk = 0;
    // Live lip-sync: when the clip was sent, a timer stands in for the audio clock (captions) and the end of speech.
    let simT0 = 0, simTok = null, simEndT = 0, simAwait = false;
    let parts = null, idleV = null, talkV = null, raf = 0, cur = { ...SHAPES.rest }, al = null, idx = 0, words = [], wordIdx = -1, onWord = null, onEnd = null, speaking = false, blinkAt = 0, t0 = performance.now(), synth = null, synthT0 = 0;
    // Where we are in the speech, in seconds: the audio file's clock, or an estimate for the browser's built-in voice.
    const clock = () => (synth ? (performance.now() - synthT0) / 1000 : simTok ? (simT0 ? Math.max(0, (performance.now() - simT0) / 1000) : 0) : audio.currentTime);

    // Lip-sync from the real sound: the audio element is routed through an analyser, and the mouth opens as loud as the
    // voice is at this moment. Only hooked once the AudioContext is running, so a blocked context can never mute the voice.
    let actx = null, an = null, abuf = null, env = 0, peak = 0.05, heard = false;
    // Signs of life: a small nod when a new phrase starts after a pause, a thoughtful tilt while thinking, glances while listening.
    let thinking = false, think = 0, nod = 0, quietFor = 1, gx = 0, gxT = 0, glanceAt = performance.now() + 3000, lastNow = performance.now();
    function hookAudio() {
      if (an) return;
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      try { if (!actx) actx = new AC(); } catch { return; }
      const connect = () => {
        if (an || actx.state !== 'running') return;
        try { const src = actx.createMediaElementSource(audio); const a = actx.createAnalyser(); a.fftSize = 1024; a.smoothingTimeConstant = 0; src.connect(a); a.connect(actx.destination); abuf = new Float32Array(a.fftSize); an = a; } catch { an = null; }
      };
      if (actx.state === 'running') connect(); else actx.resume().then(connect).catch(() => {});
    }
    function loudness() { an.getFloatTimeDomainData(abuf); let sum = 0; for (let i = 0; i < abuf.length; i++) sum += abuf[i] * abuf[i]; return Math.sqrt(sum / abuf.length); }

    const root = document.createElement('div'); root.className = 'av av-' + mode; container.appendChild(root);
    if (mode === 'lips') {
      lips = videoLipRenderer(root, opts.idle.url, opts.videoLips);
    } else if (mode === 'photo') {
      photo = vidLip ? photoRenderer(root, opts.idle.url, opts.videoFace, true) : photoRenderer(root, opts.photo, opts.face);
    } else if (mode === 'simli') {
      // The orb shows until the live face is connected, and again if the connection drops.
      orb = orbRenderer(root, opts.accent);
      sim = simliRenderer(root, opts.simliToken);
      // Captions start when Simli actually starts speaking, not when the audio was sent.
      sim.onSpeaking = () => { if (simTok && simAwait) { simAwait = false; simT0 = performance.now(); } };
    } else if (mode === 'tavus') {
      orb = orbRenderer(root, opts.accent);
      tav = tavusRenderer(root, opts.tavusUrl);
      // Captions start when the face actually starts speaking.
      tav.onSpeaking = () => { tavHeard = true; if (simTok && simAwait) { simAwait = false; simT0 = performance.now(); } };
    } else if (mode === 'orb') {
      orb = orbRenderer(root, opts.accent || (opts.colors && opts.colors.accent));
    } else if (mode === '3d') {
      // 3D character: the orb shows while it loads, and stays if 3D can't run on this device.
      orb = orbRenderer(root, opts.accent);
      import('/vrmview.js').then((m) => m.mount(root, opts.vrm, opts.accent, opts.quality)).then((r) => { three = r; const c = root.querySelector('canvas'); if (c && c !== root.lastElementChild) c.remove(); }).catch((e) => { console.warn('[avatar] 3D character unavailable:', e && e.message); });
    } else if (mode === 'video') {
      // One loop for both (a presenter made from a photo: mouth closed): no second copy to fade to, so no jump.
      const same = opts.talking.url === opts.idle.url;
      for (const which of same ? ['idle'] : ['idle', 'talking']) {
        const v = document.createElement('video'); v.className = 'av-loop ' + which; v.src = opts[which].url; v.muted = true; v.loop = true; v.playsInline = true; v.preload = 'auto';
        if (opts[which].poster) v.poster = opts[which].poster;
        root.appendChild(v); if (which === 'idle') idleV = v; else talkV = v;
      }
      if (same) talkV = idleV;
      idleV.play().catch(() => {});
    } else {
      const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 360 640'); svg.setAttribute('preserveAspectRatio', 'xMidYMid slice'); svg.setAttribute('aria-hidden', 'true');
      root.appendChild(svg); parts = drawPresenter(svg, colors); renderMouth(parts.mouth, cur);
    }

    function buildWords(a) {
      const out = []; let start = -1, text = '';
      for (let i = 0; i <= a.chars.length; i++) {
        const ch = a.chars[i];
        if (ch === undefined || /\s/.test(ch)) { if (text) out.push({ text, t: a.starts[start] }); text = ''; start = -1; }
        else { if (start < 0) start = i; text += ch; }
      }
      return out;
    }

    function frame(now) {
      raf = requestAnimationFrame(frame);
      if (mode === 'simli' || mode === 'tavus') { if (!(sim || tav).ready) orb.draw(speaking ? 0.35 + 0.25 * Math.sin(now / 90) : 0, (now - t0) / 1000, speaking ? 1 : 0, reduce); }
      else if (mode === 'animated' || mode === 'photo' || mode === 'orb' || mode === '3d' || mode === 'video' || mode === 'lips') {
        // idle life: breathing sway and blinking
        const t = (now - t0) / 1000;
        if (now > blinkAt) { blinkAt = now + 2400 + Math.random() * 3400; }
        const bp = blinkAt - now; // a blink takes ~160 ms: close, then open
        const bl = bp < 160 ? 1 - Math.abs(bp - 80) / 80 : 0;
        if (mode === 'animated') {
          if (!reduce) parts.head.setAttribute('transform', `rotate(${Math.sin(t * 0.7) * 1.4 + (speaking ? Math.sin(t * 3.1) * 0.8 : 0)} 180 380) translate(0 ${Math.sin(t * 1.3) * 1.5})`);
          parts.lids.style.opacity = bl > 0.5 ? 1 : 0; parts.lids.setAttribute('transform', '');
        }
        let target = SHAPES.rest, shape = 'rest';
        // planned: the voice came with its loudness every 10 ms, so the mouth follows that timeline, a little ahead of
        // the sound as real lips are (they form a sound just before it is heard), instead of reacting to it late.
        const plan = speaking && al && Array.isArray(al.env) && al.env.length > 2 && !synth && !simTok;
        const LEAD = plan ? 0.05 : 0;
        if (speaking && al) {
          const ct = clock() + LEAD;
          while (idx < al.ends.length - 1 && al.ends[idx] < ct) idx++;
          if (al.starts[idx] <= ct + 0.02) { shape = shapeFor(al.chars[idx], al.chars[idx + 1]); target = SHAPES[shape]; }
        }
        let k = 0.45;
        // Recorded voice: how far the mouth opens comes from the sound (planned, or playing right now); the letters only
        // pick its shape.
        if (plan) {
          const p = Math.max(0, (clock() + LEAD) * 100), i = Math.min(al.env.length - 1, p | 0), j = Math.min(al.env.length - 1, i + 1);
          const v = (al.env[i] + (al.env[j] - al.env[i]) * (p - i)) / 100;
          const lv = Math.max(0, Math.min(1, (v - 0.1) / 0.75));
          env = lv > env ? lerp(env, lv, 0.65) : lerp(env, lv, 0.35); heard = true;
          if (heard) {
            const base = shape === 'rest' || shape === 'M' ? SHAPES.D : target;
            const scale = shape === 'M' ? 0.2 : shape === 'F' ? 0.45 : shape === 'E' ? 0.75 : 1;
            target = env < 0.05 ? SHAPES.rest : { ...base, h: SHAPES.rest.h + (SHAPES.A.h - SHAPES.rest.h) * env * scale };
            k = 0.6;
          }
        } else if (speaking && !synth && an) {
          const r = loudness(); if (r > 0.004) heard = true;
          peak = Math.max(peak * 0.997, r, 0.02);
          const lv = Math.max(0, Math.min(1, (r / peak - 0.12) / 0.7));
          env = lv > env ? lerp(env, lv, 0.65) : lerp(env, lv, 0.35);
          if (heard) {
            const base = shape === 'rest' || shape === 'M' ? SHAPES.D : target;
            const scale = shape === 'M' ? 0.2 : shape === 'F' ? 0.45 : shape === 'E' ? 0.75 : 1;
            target = env < 0.05 ? SHAPES.rest : { ...base, h: SHAPES.rest.h + (SHAPES.A.h - SHAPES.rest.h) * env * scale };
            k = 0.6;
          }
        }
        cur = { w: lerp(cur.w, target.w, k), h: lerp(cur.h, target.h, k), teeth: lerp(cur.teeth, target.teeth, k), round: lerp(cur.round, target.round, k) };
        talkAmt = lerp(talkAmt, speaking ? 1 : 0, 0.05);
        const dt = Math.min(0.1, (now - lastNow) / 1000); lastNow = now;
        const loud = speaking ? ((plan || an) && heard && !synth ? env : cur.h / 22) : 0;
        if (loud < 0.08) quietFor += dt; else { if (quietFor > 0.22 && loud > 0.3) nod = 1; quietFor = 0; }
        nod *= Math.pow(0.04, dt); // fades in ~1 s
        think = lerp(think, thinking ? 1 : 0, 0.06);
        if (!speaking && !thinking && now > glanceAt) { gxT = gxT ? 0 : (Math.random() < 0.5 ? -1 : 1) * (0.4 + Math.random() * 0.5); glanceAt = now + (gxT ? 900 + Math.random() * 900 : 2500 + Math.random() * 4000); }
        if (speaking || thinking) gxT = 0;
        gx = lerp(gx, gxT, 0.04);
        var cue = { nod, think, gx };
        // Real-person video: the same signs of life move the whole frame a touch (nod, thoughtful tilt, glance).
        // m, b, p: the lips meet; f, v: nearly closed; o, u, w round them and ee widens them (the mouth picked to match)
        if (mode === 'lips') lips.draw(speaking ? ((plan || an) && heard && !synth ? env * (shape === 'M' ? 0.15 : shape === 'F' ? 0.4 : 1) : Math.max(0, Math.min(1, cur.h / 22))) : 0, talkAmt, cur.round, reduce ? null : cue, Math.max(0, Math.min(1, (cur.w - SHAPES.D.w) / (SHAPES.E.w - SHAPES.D.w))));
        else if (mode === 'video') { const tr = reduce ? '' : `translate(${(gx * 7).toFixed(2)}px,${(nod * 6 - think * 3).toFixed(2)}px) rotate(${(think * 1.4 + gx * 0.7).toFixed(3)}deg) scale(1.05)`; idleV.style.transform = tr; talkV.style.transform = tr; }
        else if (mode === 'animated') renderMouth(parts.mouth, cur);
        else if (mode === 'orb') orb.draw(Math.max(0, Math.min(1, cur.h / 22 + (speaking ? 0 : think * (0.1 + 0.08 * Math.sin(t * 4))))), t, Math.max(talkAmt, think * 0.5), reduce);
        else if (mode === '3d') { if (three) three.draw({ open: Math.max(0, Math.min(1, cur.h / 22)), wide: Math.max(0, Math.min(1, (cur.w - 22) / 6)), round: cur.round, blink: bl, t, talk: talkAmt, still: reduce, ...cue }); else orb.draw(Math.max(0, Math.min(1, cur.h / 22)), t, talkAmt, reduce); }
        // A still photo can't make a believable open mouth (it looked torn), so the mouth stays closed: she blinks,
        // breathes and moves her head while the voice plays with captions. Real lip-sync comes from rendered videos.
        else photo.draw(0, 1, 0, bl, t, talkAmt, reduce, cue);
      }
      if (speaking && words.length && onWord) {
        const ct = clock();
        while (wordIdx < words.length - 1 && words[wordIdx + 1].t <= ct) { wordIdx++; onWord(wordIdx, words); }
      }
    }
    raf = requestAnimationFrame(frame);

    let quietT = 0;
    function setTalking(on) {
      speaking = on;
      if (mode !== 'video') { root.classList.toggle('talking', on); return; }
      // Real footage: the talking loop just carries on from where it was (it plays forwards then backwards, so it never
      // jumps), and a short breath between sentences keeps it on screen instead of flicking back to the listening loop.
      clearTimeout(quietT);
      if (on) { root.classList.add('talking'); if (talkV.paused) talkV.play().catch(() => {}); }
      else quietT = setTimeout(() => {
        if (speaking) return;
        root.classList.remove('talking'); idleV.play().catch(() => {});
        setTimeout(() => { if (!speaking && talkV !== idleV) talkV.pause(); }, 450);
      }, 1200);
    }

    audio.addEventListener('ended', () => { setTalking(false); if (onWord && words.length) onWord(words.length - 1, words); const f = onEnd; onEnd = null; if (f) f(); });

    return {
      el: root, mode,
      async speak(url, alignment, cb = {}) {
        this.stop();
        al = alignment && alignment.chars ? alignment : null; idx = 0;
        words = al ? buildWords(al) : []; wordIdx = -1; onWord = cb.onWord || null; onEnd = cb.onEnd || null;
        if (sim) {
          // Live lip-sync: Simli speaks the clip with matching lips. If it can't, the voice plays here as usual.
          const tok = {}; simTok = tok; setTalking(true);
          let secs = 0; try { secs = await sim.say(url); } catch (e) { console.warn('[avatar] live lip-sync send failed:', e && e.message); }
          if (simTok !== tok) return;
          if (secs > 0) {
            const LAG = 0.35; // Simli starts speaking a moment after the audio arrives
            simT0 = performance.now() + LAG * 1000;
            simEndT = setTimeout(() => { if (simTok !== tok) return; simTok = null; simT0 = 0; setTalking(false); if (onWord && words.length) onWord(words.length - 1, words); const f = onEnd; onEnd = null; if (f) f(); }, (secs + LAG) * 1000 + 150);
            return;
          }
          simTok = null;
        }
        audio.src = url; audio.currentTime = 0;
        hookAudio(); env = 0; heard = false;
        setTalking(true);
        try { await audio.play(); } catch (e) { setTalking(false); if (e && e.name === 'NotAllowedError' && cb.onBlocked) { onEnd = null; cb.onBlocked(); return; } if (onWord && words.length) onWord(words.length - 1, words); const f = onEnd; onEnd = null; if (f) f(); }
      },
      // Live lip-sync, whole answer: items are promises of { url, alignment } (one per sentence group, in order).
      // Each clip is sent to Simli as soon as it is ready, without clearing what is still playing, so the voice
      // flows without gaps. Resolves false when the live face isn't available (the caller then plays it normally).
      async speakSeq(items, cb = {}) {
        this.stop();
        if (!sim) return false;
        const tok = {}; simTok = tok;
        words = []; wordIdx = -1; al = null; onWord = cb.onWord || null; onEnd = cb.onEnd || null;
        setTalking(true);
        // At most 4 s for the face to (re)connect; past that, this answer plays in the normal voice and the face is ready for the next.
        const live = sim.ready || await Promise.race([sim.connect(), new Promise((r) => setTimeout(() => r(false), 4000))]);
        if (simTok !== tok) return true; // interrupted by something newer
        if (!live) { simTok = null; setTalking(false); onEnd = null; return false; }
        const LAG = 0.35, finish = () => { if (simTok !== tok) return; simTok = null; simT0 = 0; simAwait = false; setTalking(false); if (onWord && words.length) onWord(words.length - 1, words); const f = onEnd; onEnd = null; if (f) f(); };
        let tEnd = 0, sent = 0;
        simT0 = 0; simAwait = true;
        // Each part is decoded as soon as it arrives. On a slow server the voice can be made about as fast as it
        // plays, so starting right after the first sentence leaves gaps between sentences. Instead, measure how fast
        // this answer's voice is being made and start once enough is ready that the rest arrives in time (at most
        // 3 s of extra wait). Cached answers are all ready at once and start immediately.
        const t0 = performance.now(), chars = cb.chars || [];
        const got = items.map(() => null); // { it, d, at } once a part is ready; false if it failed
        const dec = items.map((p, i) => Promise.resolve(p).then((it) => (it && it.url ? sim.pcm(it.url, true).then((d) => ({ it, d })) : null)).catch(() => null)
          .then((x) => { got[i] = x ? { ...x, at: performance.now() } : false; return got[i]; }));
        const secsOf = (g) => g.d.pcm.length / 16000;
        const readyToStart = () => {
          if (got[0] === null) return false;
          if (!got[0] || got.every((g) => g !== null)) return true;
          // Voice-seconds made per second of waiting, and seconds of speech per character, from the parts so far.
          const done = got.filter(Boolean), made = done.reduce((a, g) => a + secsOf(g), 0);
          const rate = made / Math.max(0.2, (Math.max(...done.map((g) => g.at)) - t0) / 1000);
          const perChar = made / Math.max(1, done.reduce((a, g, k) => a + (chars[got.indexOf(g)] || 40), 0));
          // Simulate playing from now: each missing part must be made before the speech before it runs out.
          let play = 0, make = 0;
          for (let i = 0; i < got.length; i++) {
            const g = got[i], secs = g ? secsOf(g) : (chars[i] || 40) * perChar;
            if (!g) { make += secs / Math.max(0.05, rate); if (make > play + 0.15) return false; }
            play += secs;
          }
          return true;
        };
        await dec[0];
        while (simTok === tok && !readyToStart() && performance.now() - (got[0] ? got[0].at : t0) < 3000) await Promise.race([...dec.filter((_, i) => got[i] === null), new Promise((r) => setTimeout(r, 150))]);
        if (simTok !== tok) return true;
        for (let i = 0; i < items.length; i++) {
          const g = await dec[i];
          if (simTok !== tok) return true;
          if (!g) break;
          const { it, d } = g;
          const now = simT0 ? (performance.now() - simT0) / 1000 : 0;
          const start = sent ? Math.max(tEnd, now) : 0; // if Simli ran out of audio, this clip starts as it arrives
          if (!sim.push(d.pcm)) break;
          if (!simT0) simT0 = performance.now() + LAG * 1000; // until Simli reports it is speaking
          if (it.alignment && it.alignment.chars) for (const w of buildWords(it.alignment)) words.push({ text: w.text, t: Math.max(0, w.t - d.lead) + start });
          tEnd = start + d.pcm.length / 16000; sent++;
        }
        if (!sent) { simTok = null; simT0 = 0; setTalking(false); onEnd = null; return false; }
        // Ends when the queued audio has played (re-checked, since Simli may start a little later than estimated).
        const wait = () => { if (simTok !== tok) return; const left = simT0 + tEnd * 1000 + 250 - performance.now(); if (left > 30) simEndT = setTimeout(wait, left); else finish(); };
        wait();
        return true;
      },
      // Live face (Tavus): it speaks the whole answer text in its own voice. Captions follow estimated timing from
      // the moment it starts. Resolves false when the face isn't available (the caller then speaks it another way).
      async speakLive(text, cb = {}) {
        this.stop();
        if (!tav || !text) return false;
        const tok = {}; simTok = tok; simAwait = true; simT0 = 0;
        const chars = [...text], starts = [], ends = []; let t = 0;
        for (const ch of chars) { const d = /\s/.test(ch) ? 0.05 : /[.,!?;:]/.test(ch) ? 0.2 : 0.058; starts.push(t); t += d; ends.push(t); }
        al = { chars, starts, ends }; idx = 0; words = buildWords(al); wordIdx = -1; onWord = cb.onWord || null; onEnd = cb.onEnd || null;
        setTalking(true);
        const finish = () => { if (simTok !== tok) return; simTok = null; simT0 = 0; simAwait = false; clearTimeout(simEndT); setTalking(false); if (onWord && words.length) onWord(words.length - 1, words); const f = onEnd; onEnd = null; if (f) f(); };
        tavHeard = false;
        const ok = await tav.say(text);
        if (simTok !== tok) return true;
        if (!ok) { simTok = null; simAwait = false; setTalking(false); onEnd = null; return false; }
        tav.onStopped = () => { if (simTok === tok && tavHeard) finish(); };
        // Safety net in case the "stopped speaking" message never arrives.
        simEndT = setTimeout(finish, (t + 15) * 1000);
        return true;
      },
      // Free voice: the browser's built-in speech. Spoken sentence by sentence (Chrome's online voices stop
      // after ~15 s of one utterance). The mouth follows estimated timing, re-synced on every word boundary.
      speakText(text, cb = {}) {
        this.stop();
        if (!window.speechSynthesis || !text) { const f = cb.onEnd; if (f) f(); return false; }
        const lang = cb.lang || document.documentElement.lang || navigator.language || 'en-US';
        const voices = speechSynthesis.getVoices().filter((x) => x.lang && x.lang.toLowerCase().startsWith(lang.slice(0, 2).toLowerCase()));
        const best = cb.voice || voices.find((x) => /natural|neural/i.test(x.name)) || voices.find((x) => /online|google/i.test(x.name)) || voices.find((x) => x.default) || voices[0];
        const chars = [...text], starts = [], ends = []; let t = 0;
        for (const ch of chars) { const d = /\s/.test(ch) ? 0.05 : /[.,!?;:]/.test(ch) ? 0.18 : 0.062; starts.push(t); t += d; ends.push(t); }
        al = { chars, starts, ends }; idx = 0; words = buildWords(al); wordIdx = -1; onWord = cb.onWord || null; onEnd = cb.onEnd || null;
        const token = {}; synth = token;
        const done = () => { if (synth !== token) return; synth = null; setTalking(false); if (onWord && words.length) onWord(words.length - 1, words); const f = onEnd; onEnd = null; if (f) f(); };
        const parts = text.match(/[^.!?।]+(?:[.!?।]+|$)\s*/g) || [text];
        let off = 0;
        parts.forEach((p, i) => {
          const u = new SpeechSynthesisUtterance(p), o = [...text.slice(0, off)].length; off += p.length;
          u.lang = lang; if (best) u.voice = best; u.rate = /^hi/i.test(lang) ? 0.98 : 1.02;
          u.onstart = () => { if (synth === token && o < starts.length) { synthT0 = performance.now() - starts[o] * 1000; if (idx > o) idx = o; } };
          u.onboundary = (e) => { const k = o + e.charIndex; if (synth === token && k < starts.length) { synthT0 = performance.now() - starts[k] * 1000; if (idx > k) idx = k; } };
          u.onerror = (e) => { if (synth !== token) return; if (e.error === 'not-allowed' && cb.onBlocked) { synth = null; speechSynthesis.cancel(); setTalking(false); cb.onBlocked(); return; } if (e.error !== 'interrupted' && e.error !== 'canceled') done(); };
          if (i === parts.length - 1) u.onend = done;
          speechSynthesis.speak(u);
        });
        synthT0 = performance.now(); setTalking(true);
        return true;
      },
      // How far the current speech is: { t, d } in seconds.
      progress() {
        if (!speaking) return null;
        if ((synth || simTok) && al) return { t: clock(), d: al.ends[al.ends.length - 1] || 1 };
        return { t: audio.currentTime || 0, d: audio.duration || (al ? al.ends[al.ends.length - 1] : 1) || 1 };
      },
      setThinking(on) { thinking = !!on; },
      stop() { audio.pause(); env = 0; if (synth) { synth = null; speechSynthesis.cancel(); } if (simTok || simT0) { simTok = null; simT0 = 0; simAwait = false; clearTimeout(simEndT); if (sim) sim.clear(); if (tav) tav.clear(); } if (speaking) setTalking(false); onEnd = null; },
      setMuted(m) { audio.muted = m; if (sim) sim.setMuted(m); if (tav) tav.setMuted(m); if (m && synth) this.stop(); },
      get speaking() { return speaking; },
      destroy() { this.stop(); cancelAnimationFrame(raf); if (actx) actx.close().catch(() => {}); if (photo) photo.destroy(); if (lips) lips.destroy(); if (orb) orb.destroy(); if (three) three.destroy(); if (sim) sim.destroy(); if (tav) tav.destroy(); root.remove(); },
    };
  }
  // Voices load asynchronously in Chrome: ask early so the best one is ready for the first answer.
  try { if (window.speechSynthesis) { speechSynthesis.getVoices(); speechSynthesis.addEventListener && speechSynthesis.addEventListener('voiceschanged', () => speechSynthesis.getVoices()); } } catch {}
  window.Avatar = { create, shapeFor };
})();
