/* Finds the mouth, eyes and chin on an avatar photo, once, in the owner's browser.
   detect(url): MediaPipe Face Landmarker (free, runs locally; loaded from a CDN only in the admin).
   manual(url, msgEl): the owner clicks the points instead.
   Result (fractions of the image): { mouth:[x,y,width], l:[x,y,width], r:[x,y,width], chin:y, lipH } */
(function () {
  const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14';
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
  let landmarker = null;
  const loadImg = (url) => new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => bad(new Error('image did not load')); i.src = url; });

  async function detect(url) {
    if (!landmarker) {
      const { FaceLandmarker, FilesetResolver } = await import(MP + '/vision_bundle.mjs');
      const files = await FilesetResolver.forVisionTasks(MP + '/wasm');
      landmarker = await FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL }, runningMode: 'IMAGE', numFaces: 1 });
    }
    const img = await loadImg(url);
    const res = landmarker.detect(img);
    const p = res.faceLandmarks && res.faceLandmarks[0];
    if (!p) return null;
    const ar = img.naturalHeight / img.naturalWidth;
    const dist = (a, b) => Math.hypot(p[a].x - p[b].x, (p[a].y - p[b].y) * ar); // in image widths
    const eye = (outer, inner, top, bottom) => [(p[outer].x + p[inner].x) / 2, (p[top].y + p[bottom].y) / 2, dist(outer, inner)];
    return {
      mouth: [(p[13].x + p[14].x) / 2, (p[13].y + p[14].y) / 2, dist(61, 291)],
      l: eye(33, 133, 159, 145), r: eye(362, 263, 386, 374),
      chin: p[152].y, lipH: Math.max(0.004, p[17].y - p[14].y),
    };
  }

  // Click four points on the photo: lips, the eye on the left, the eye on the right, chin.
  function manual(url, msg) {
    return new Promise((done) => {
      const steps = ['the middle of the lips (where they meet)', 'the centre of the eye on the left', 'the centre of the eye on the right', 'the bottom of the chin'];
      const pts = [];
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;inset:0;z-index:99;background:#000c;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:20px;color:#fff;font:600 16px system-ui';
      const tip = document.createElement('p'); tip.style.margin = '0';
      const wrap = document.createElement('div'); wrap.style.cssText = 'position:relative;cursor:crosshair';
      const img = document.createElement('img'); img.src = url; img.style.cssText = 'max-height:75vh;max-width:90vw;display:block;border-radius:12px';
      const cancel = document.createElement('button'); cancel.textContent = 'Cancel'; cancel.className = 'btn ghost sm'; cancel.style.color = '#fff';
      wrap.append(img); box.append(tip, wrap, cancel); document.body.append(box);
      const say = () => { tip.textContent = `Click ${steps[pts.length]} (${pts.length + 1} of 4)`; };
      say();
      cancel.onclick = () => { box.remove(); done(null); };
      img.onclick = (e) => {
        const r = img.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
        pts.push([x, y]);
        const dot = document.createElement('i'); dot.style.cssText = `position:absolute;left:${x * 100}%;top:${y * 100}%;width:10px;height:10px;margin:-5px;border-radius:50%;background:#e4002b;border:2px solid #fff`; wrap.append(dot);
        if (pts.length < 4) return say();
        box.remove();
        const [m, l, rr, c] = pts, ed = Math.hypot(rr[0] - l[0], (rr[1] - l[1]) * (img.naturalHeight / img.naturalWidth));
        done({ mouth: [m[0], m[1], ed * 0.82], l: [l[0], l[1], ed * 0.42], r: [rr[0], rr[1], ed * 0.42], chin: c[1], lipH: 0.012 });
        if (msg) msg.textContent = 'Saving points…';
      };
    });
  }
  window.FacePoints = { detect, manual };
})();
