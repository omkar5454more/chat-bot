/* Real-person lip-sync, built once in the owner's browser (studio only).
   From the two presenter videos it makes a "mouth sheet": real mouths cut from the talking video, from closed to
   wide open, matched in size, angle and colour to the face in the listening video. In the chat the listening video
   plays and the voice picks which real mouth shows (avatar.js, videoLipRenderer), so the lips follow every word.

   build(idleUrl, talkUrl, onProgress, mouthUrl, gestureUrl) -> { blob, meta, skipped (mouths left out because their light didn't match) }
   gestureUrl: optional, the talking video with the mouth closed (made on Kaggle): it plays while speaking instead of
   the talking video, so the original words don't move the jaw under the pasted mouth
   mouthUrl: optional, another video of the same person to take the mouths from instead of the talking video (an
   answer video made on Kaggle: its mouth and teeth were drawn by the lip-sync model, softer and more natural)
   meta (coordinates in "units": the listening video scaled to 720 wide):
     x, y, w, h   mouth box on the listening video     u      sheet pixels per unit
     fps, base    per-frame head movement [dx, dy] of the listening video, sampled at fps
     tiles        [level, sheetX, sheetY, round, wide]  level 0 = closed, 1.. = more open; round 0..1 (1 = narrow,
                  "oo"); wide 0..1 (1 = stretched, "ee")
     c            the mouth's centre on the listening video
     tp, tc       the talking video, per frame at fps: [mouthX, mouthY (its own units), size and tilt against the
                  listening face, facing 0..1]; tc: its typical [mouthX, mouthY, size], to line it up with the listening one
     closedWhenSilent, idle, talking (the video URLs it was made from) */
(function () {
  const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
  const FPS = 15, IDLE_SECS = 60, TALK_SECS = 30, MOUTH_SECS = 60, UNIT_W = 720;
  const LEVELS = 5, PER_LEVEL = 6, CLOSED = 3;
  // MediaPipe face mesh points
  const P = { mL: 61, mR: 291, upOut: 0, loOut: 17, upIn: 13, loIn: 14, eyeL: 33, eyeR: 263, nose: 1, noseBase: 2, chin: 152 };

  let lm = null, ts = 0;
  async function landmarker() {
    if (lm) return lm;
    const { FaceLandmarker, FilesetResolver } = await import(MP + '/vision_bundle.mjs');
    const files = await FilesetResolver.forVisionTasks(MP + '/wasm');
    lm = await FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL }, runningMode: 'VIDEO', numFaces: 1 });
    return lm;
  }

  function loadVideo(url) {
    return new Promise((ok, bad) => {
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous';
      v.onloadeddata = () => ok(v); v.onerror = () => bad(new Error('The video did not load.'));
      v.src = url;
    });
  }
  const seek = (v, t) => new Promise((ok) => { const done = () => { v.removeEventListener('seeked', done); ok(); }; v.addEventListener('seeked', done); v.currentTime = t; });

  // Face measurements for one frame, in the video's own pixels.
  function measure(pts, vw, vh) {
    const p = (i) => ({ x: pts[i].x * vw, y: pts[i].y * vh });
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const eL = p(P.eyeL), eR = p(P.eyeR), mL = p(P.mL), mR = p(P.mR), up = p(P.upOut), lo = p(P.loOut);
    const eye = d(eL, eR), mid = { x: (eL.x + eR.x) / 2, y: (eL.y + eR.y) / 2 };
    return {
      c: { x: (mL.x + mR.x + up.x + lo.x) / 4, y: (mL.y + mR.y + up.y + lo.y) / 4 }, // mouth centre
      eye, roll: Math.atan2(eR.y - eL.y, eR.x - eL.x),
      open: d(p(P.upIn), p(P.loIn)) / eye, width: d(mL, mR) / eye,
      yaw: (p(P.nose).x - mid.x) / eye,
      top: p(P.noseBase).y, chin: p(P.chin).y,
    };
  }

  // Every frame of a video at FPS: its face measurements (null where no face was found).
  async function track(v, maxSecs, onFrame) {
    const L = await landmarker();
    const n = Math.max(1, Math.floor(Math.min(v.duration, maxSecs) * FPS));
    const cv = document.createElement('canvas'); cv.width = v.videoWidth; cv.height = v.videoHeight;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    const out = [];
    for (let i = 0; i < n; i++) {
      await seek(v, i / FPS);
      cx.drawImage(v, 0, 0);
      const r = L.detectForVideo(cv, ++ts * 40);
      out.push(r.faceLandmarks && r.faceLandmarks[0] ? measure(r.faceLandmarks[0], cv.width, cv.height) : null);
      if (onFrame) onFrame(i + 1, n);
    }
    return out;
  }

  const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };
  // Fill frames where no face was found from their neighbours, then smooth a little (tracking noise looks like jitter).
  function fillSmooth(arr) {
    const n = arr.length, ok = arr.map((x) => x != null);
    if (!ok.some(Boolean)) return arr.map(() => 0);
    const out = arr.slice();
    for (let i = 0; i < n; i++) if (!ok[i]) {
      let a = i - 1; while (a >= 0 && !ok[a]) a--;
      let b = i + 1; while (b < n && !ok[b]) b++;
      out[i] = a < 0 ? arr[b] : b >= n ? arr[a] : arr[a] + (arr[b] - arr[a]) * (i - a) / (b - a);
    }
    return out.map((_, i) => (out[Math.max(0, i - 1)] + 2 * out[i] + out[Math.min(n - 1, i + 1)]) / 4);
  }

  // Average colour of the skin ring around the mouth (the edge of the box, not the lips themselves).
  function ringMean(img, w, h) {
    const d = img.data; let r = 0, g = 0, b = 0, n = 0;
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      const ex = (x - w / 2) / (w / 2), ey = (y - h / 2) / (h / 2), q = ex * ex + ey * ey;
      if (q < 0.55 || q > 0.85) continue;
      const i = (y * w + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
    }
    return n ? [r / n, g / n, b / n] : [128, 128, 128];
  }
  // Soft oval edge, so the pasted mouth melts into the face. Centred on the lips (my: their height as a fraction), and
  // fully faded at every side of the box: above the lips it fades over the shorter distance to the top, below over
  // the longer one to the chin, so there is never a hard line under the nose.
  function feather(d, w, h, my = 0.5) {
    const cy = my * h, up = Math.max(1, cy), down = Math.max(1, h - cy);
    for (let y = 0; y < h; y++) {
      const ey = y < cy ? (y - cy) / up : (y - cy) / down;
      for (let x = 0; x < w; x++) {
        const ex = (x + 0.5 - w / 2) / (w / 2), q = Math.sqrt(ex * ex + ey * ey);
        const t = Math.max(0, Math.min(1, (q - 0.5) / 0.42)), a = 1 - t * t * (3 - 2 * t); // smoothstep 0.5 -> 0.92
        const i = (y * w + x) * 4 + 3; d[i] = d[i] * a;
      }
    }
  }

  async function build(idleUrl, talkUrl, onProgress, mouthUrl, gestureUrl) {
    const say = (msg, frac) => onProgress && onProgress(msg, frac);
    say('Loading face tracking…', 0);
    await landmarker();
    const iv = await loadVideo(idleUrl), tv = await loadVideo(talkUrl);
    const own = !mouthUrl || mouthUrl === talkUrl, mv = own ? tv : await loadVideo(mouthUrl); // where the mouths come from
    const gv = gestureUrl ? await loadVideo(gestureUrl) : null; // what plays while speaking (else the talking video)

    // 1. The listening video: where the mouth is in every frame.
    const idle = await track(iv, IDLE_SECS, (i, n) => say(`Following the face in the listening video (${i}/${n})`, 0.05 + 0.4 * i / n));
    const found = idle.filter(Boolean);
    if (found.length < idle.length * 0.6) throw new Error('No clear face in most of the listening video. Record it facing the camera, in good light.');
    const k = UNIT_W / iv.videoWidth; // video pixels -> units
    const ci = { x: median(found.map((f) => f.c.x)) * k, y: median(found.map((f) => f.c.y)) * k };
    const Ei = median(found.map((f) => f.eye)) * k, Ri = median(found.map((f) => f.roll));
    const topI = median(found.map((f) => f.top)) * k, chinI = median(found.map((f) => f.chin)) * k;
    const bx = fillSmooth(idle.map((f) => (f ? f.c.x * k - ci.x : null))), by = fillSmooth(idle.map((f) => (f ? f.c.y * k - ci.y : null)));
    const base = bx.map((x, i) => [+x.toFixed(1), +by[i].toFixed(1)]);
    // The mouth box: cheek to cheek, from under the nose to the chin line. Not below it: the neck and collar differ
    // between the two videos, and pasting them shows as smudges at the jaw. The lips sit in the middle of the box,
    // inside the soft edge.
    const w = Math.round(Ei * 1.1), y0 = Math.round(topI + Ei * 0.02);
    const h = Math.round(Math.max(chinI + Ei * 0.04 - y0, 2 * (ci.y - y0))), x0 = Math.round(ci.x - w / 2);
    const u = Math.max(1, Math.min(2, iv.videoWidth / UNIT_W)), tw = Math.ceil(w * u), th = Math.ceil(h * u);

    // Skin colour around the mouth in the listening video (a frame from the middle), to colour-match the cut mouths.
    const tile = document.createElement('canvas'); tile.width = tw; tile.height = th;
    const tx = tile.getContext('2d', { willReadFrequently: true });
    await seek(iv, Math.min(iv.duration, IDLE_SECS) / 2);
    tx.setTransform(u * k, 0, 0, u * k, -x0 * u, -y0 * u); tx.drawImage(iv, 0, 0);
    const refColour = ringMean(tx.getImageData(0, 0, tw, th), tw, th);

    // 2. The talking video: every frame's mouth, scored.
    // the video that plays while speaking: where its face is in every frame
    const talk = await track(gv || tv, TALK_SECS, (i, n) => say(own && !gv ? `Collecting mouth shapes from the talking video (${i}/${n})` : `Following the face in the ${gv ? 'gestures' : 'talking'} video (${i}/${n})`, 0.45 + (own && !gv ? 0.4 : 0.2) * i / n));
    const tf0 = talk.map((f, i) => f && { ...f, i }).filter(Boolean);
    if (tf0.length < 20) throw new Error(`No clear face in the ${gv ? 'gestures' : 'talking'} video. Record it facing the camera, in good light.`);
    const mt = own && !gv ? talk : await track(mv, own ? TALK_SECS : MOUTH_SECS, (i, n) => say(`Collecting mouth shapes from the ${own ? 'talking' : 'answer'} video (${i}/${n})`, 0.65 + 0.2 * i / n));
    const tf = mt.map((f, i) => f && { ...f, i }).filter(Boolean);
    if (tf.length < 20) throw new Error('No clear face in the answer video. Pick another one, or take the mouths from the talking video.');
    const yaw0 = median(tf.map((f) => f.yaw));
    const good = tf.filter((f) => Math.abs(f.yaw - yaw0) < 0.12 && Math.abs(f.roll - median(tf.map((g) => g.roll))) < 0.12);
    if (good.length < 15) throw new Error('The head turns too much in the talking video. Record it looking straight at the camera.');
    const closedAt = Math.max(0.02, median(good.map((f) => f.open)) * 0.25);
    const closed = good.filter((f) => f.open < closedAt).sort((a, b) => a.open - b.open);
    const open = good.filter((f) => f.open >= closedAt).sort((a, b) => a.open - b.open);
    if (open.length < LEVELS * 2) throw new Error('Too few open-mouth moments in the talking video. Talk naturally for 15–20 seconds.');

    // Candidates per level: a few closed mouths, then for each opening level its frames spread across the level's
    // range first (variety), then the rest. Up to SPARE times as many as needed, so badly lit ones can be skipped.
    const SPARE = 3;
    const spread = (seg, n) => {
      const step = Math.max(1, seg.length / n), first = [];
      for (let j = 0; j < Math.min(n, seg.length); j++) first.push(seg[Math.floor(j * step)]);
      return [...first, ...seg.filter((f) => !first.includes(f))].slice(0, n * SPARE);
    };
    const wanted = [{ level: 0, n: CLOSED, cands: (closed.length ? closed : [open[0]]).slice(0, CLOSED * SPARE) }];
    for (let lv = 1; lv <= LEVELS; lv++) {
      const seg = open.slice(Math.floor(open.length * (lv - 1) / LEVELS), Math.floor(open.length * lv / LEVELS));
      wanted.push({ level: lv, n: PER_LEVEL, cands: spread(seg, PER_LEVEL) });
    }
    // The talking video itself also plays in the chat, with the real gestures and head movement, while the assistant
    // speaks; the mouths are pasted onto it. So: where the mouth is in each of its frames (units of the talking video
    // scaled to 720 wide), its size and tilt against the listening face, and how front-facing it is (1 = straight at
    // the camera; a mouth pasted on a turned head looks wrong, so the chat fades it out there).
    const kt = UNIT_W / (gv || tv).videoWidth, roll0 = median(tf0.map((g) => g.roll)), yawT = median(tf0.map((g) => g.yaw));
    const facing = (f) => (f ? Math.max(0, Math.min(1, (0.22 - Math.max(Math.abs(f.yaw - yawT), Math.abs(f.roll - roll0))) / 0.08)) : 0);
    const tcx = fillSmooth(talk.map((f) => (f ? f.c.x * kt : null))), tcy = fillSmooth(talk.map((f) => (f ? f.c.y * kt : null)));
    const tsc = fillSmooth(talk.map((f) => (f ? (f.eye * kt) / Ei : null))), trl = fillSmooth(talk.map((f) => (f ? f.roll - Ri : null)));
    const tok = fillSmooth(talk.map(facing));
    const tp = talk.map((_, i) => [+tcx[i].toFixed(1), +tcy[i].toFixed(1), +tsc[i].toFixed(3), +trl[i].toFixed(4), +tok[i].toFixed(2)]);
    const tc = [median(tcx), median(tcy), median(tsc)].map((v) => +v.toFixed(3));

    const wMed = median(good.map((f) => f.width));
    // Where the lips are in the box (fractions): the soft edge is centred on them, and the chat leaves them out when it
    // matches the lighting (so an open mouth is never "corrected" back towards the closed one underneath).
    const my = (ci.y - y0) / h, lipW = wMed * Ei;
    const lip = [0.5, +my.toFixed(3), +Math.min(0.45, (lipW * 0.62) / w).toFixed(3), +Math.min(0.45, Math.max(Ei * 0.2, lipW * 0.42) / h).toFixed(3)];

    // 3. Cut every candidate mouth out of its frame, aligned to the listening face.
    const total = wanted.reduce((s, w) => s + w.cands.length, 0); let cutN = 0;
    for (const w of wanted) {
      w.cut = [];
      for (const f of w.cands) {
        say(`Checking mouth shapes (${++cutN}/${total})`, 0.85 + 0.1 * cutN / total);
        await seek(mv, f.i / FPS);
        tx.setTransform(1, 0, 0, 1, 0, 0); tx.clearRect(0, 0, tw, th);
        // talking-video pixel T -> tile pixel: u * (ci + rot(Ri - Rt) * (T - Ct) * Ei/Et - box)
        tx.translate(u * (ci.x - x0), u * (ci.y - y0));
        tx.scale(u * Ei / f.eye, u * Ei / f.eye);
        tx.rotate(Ri - f.roll);
        tx.translate(-f.c.x, -f.c.y);
        tx.drawImage(mv, 0, 0);
        const img = tx.getImageData(0, 0, tw, th);
        w.cut.push({ f, img, m: ringMean(img, tw, th) });
      }
    }
    // Skip mouths lit differently from the rest. The light in a phone video shifts (a turn towards the window, the
    // camera's auto exposure), and a mouth from a brighter or pinker moment stands out on the face even after colour
    // matching. Each mouth's skin colour is compared with the typical one across all candidates; more than SKIN_TOL
    // off in any colour channel (8% ~ a visible change in skin tone) and it's skipped. A level never ends up empty:
    // if all its mouths are off, the closest one stays.
    const SKIN_TOL = 0.08, all = wanted.flatMap((w) => w.cut);
    const typical = [0, 1, 2].map((c) => median(all.map((x) => x.m[c])));
    for (const x of all) x.dev = Math.max(...x.m.map((v, c) => Math.abs(Math.log(Math.max(1, v) / Math.max(1, typical[c])))));
    const picks = []; let skipped = 0;
    for (const w of wanted) {
      const ok = w.cut.filter((x) => x.dev <= SKIN_TOL).slice(0, w.n);
      if (!ok.length && w.cut.length) ok.push([...w.cut].sort((a, b) => a.dev - b.dev)[0]);
      skipped += w.cut.filter((x) => x.dev > SKIN_TOL).length;
      for (const x of ok) picks.push({ ...x, level: w.level });
    }

    // 4. Colour-match and feather the chosen mouths, and pack them into the sheet.
    const cols = Math.ceil(Math.sqrt(picks.length)), rows = Math.ceil(picks.length / cols);
    const sheet = document.createElement('canvas'); sheet.width = cols * tw; sheet.height = rows * th;
    const sx = sheet.getContext('2d');
    const tiles = [];
    for (let j = 0; j < picks.length; j++) {
      const { f, level, img, m } = picks[j];
      say(`Building mouth shapes (${j + 1}/${picks.length})`, 0.95 + 0.03 * j / picks.length);
      // colour: scale each channel so the skin around the mouth matches the listening video
      const gain = m.map((v, c) => Math.max(0.8, Math.min(1.25, refColour[c] / Math.max(1, v))));
      const d = img.data;
      for (let p = 0; p < d.length; p += 4) { d[p] = Math.min(255, d[p] * gain[0]); d[p + 1] = Math.min(255, d[p + 1] * gain[1]); d[p + 2] = Math.min(255, d[p + 2] * gain[2]); }
      feather(d, tw, th, my);
      tx.setTransform(1, 0, 0, 1, 0, 0); tx.putImageData(img, 0, 0);
      const px = (j % cols) * tw, py = Math.floor(j / cols) * th;
      sx.drawImage(tile, px, py);
      // the mouth's shape against this person's usual one: narrow and pushed out ("oo") or stretched wide ("ee")
      const round = Math.max(0, Math.min(1, (wMed - f.width) / (wMed * 0.25)));
      const wide = Math.max(0, Math.min(1, (f.width - wMed) / (wMed * 0.15)));
      tiles.push([level, px, py, +round.toFixed(2), +wide.toFixed(2)]);
    }

    say('Saving…', 0.98);
    const blob = await new Promise((ok) => sheet.toBlob((b) => ok(b), 'image/webp', 0.9));
    const png = !blob || blob.type !== 'image/webp';
    const out = png ? await new Promise((ok) => sheet.toBlob(ok, 'image/png')) : blob;
    return {
      blob: out, skipped,
      meta: { x: x0, y: y0, w, h, u, fps: FPS, base, tiles, lip, c: [+ci.x.toFixed(1), +ci.y.toFixed(1)], tp, tc, closedWhenSilent: true, idle: idleUrl, talking: talkUrl, ...(own ? {} : { mouths: mouthUrl }), ...(gv ? { gesture: gestureUrl } : {}) },
    };
  }

  window.LipSheet = { build };
})();
