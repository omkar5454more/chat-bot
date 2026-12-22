/* Spatial look helpers (see spatial.css).
   1. --tx/--ty on <html>: where the pointer is over the page, from -1 to 1, eased, so the windows tilt toward it a
      little and the video and its controls move apart (parallax). Desktop with a mouse only; never with reduced motion.
   2. The gaze highlight: the control under the pointer gets .sp-gaze and --hx/--hy (the pointer inside it). */
(function () {
  const root = document.documentElement;
  root.classList.add('spatial');
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (!fine) return;

  const GAZE = '.chips button,.actions a,.actions button,.choices button,.choices a,.stagectl .icon,.cluster .icon,.ask,.pill,.id';
  let lit = null;
  addEventListener('pointermove', (e) => {
    const t = e.target.closest && e.target.closest(GAZE);
    if (t !== lit) { if (lit) lit.classList.remove('sp-gaze'); lit = t; if (t) t.classList.add('sp-gaze'); }
    if (t) { const r = t.getBoundingClientRect(); t.style.setProperty('--hx', (e.clientX - r.left) + 'px'); t.style.setProperty('--hy', (e.clientY - r.top) + 'px'); }
  }, { passive: true });
  document.addEventListener('pointerleave', () => { if (lit) lit.classList.remove('sp-gaze'); lit = null; });

  if (calm) return;
  // Eased tilt: follow the pointer slowly, settle back to level when it leaves the page.
  let gx = 0, gy = 0, x = 0, y = 0, raf = 0;
  const step = () => {
    x += (gx - x) * 0.08; y += (gy - y) * 0.08;
    root.style.setProperty('--tx', x.toFixed(3)); root.style.setProperty('--ty', y.toFixed(3));
    raf = Math.abs(gx - x) + Math.abs(gy - y) > 0.002 ? requestAnimationFrame(step) : 0;
  };
  const go = () => { if (!raf) raf = requestAnimationFrame(step); };
  addEventListener('pointermove', (e) => { gx = (e.clientX / innerWidth) * 2 - 1; gy = (e.clientY / innerHeight) * 2 - 1; go(); }, { passive: true });
  document.addEventListener('pointerleave', () => { gx = gy = 0; go(); });
})();
