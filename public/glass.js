/* Liquid glass helpers for the video assistant (see glass.css).
   1. Keeps the chat's bottom padding equal to the floating dock's height, so the last message is never hidden
      behind it, and keeps the chat pinned to the bottom when the chips or actions change size.
   2. Turns on edge refraction (an SVG displacement map in backdrop-filter) on Chromium, only on capable devices
      and never with reduced motion or reduced transparency. */
(function () {
  const panel = document.querySelector('.panel'), dock = document.getElementById('dock'), msgs = document.getElementById('msgs');
  if (panel && dock && msgs) {
    let last = 0;
    const fit = () => {
      const h = Math.ceil(dock.getBoundingClientRect().height);
      if (!h || h === last) return;
      const pinned = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 40;
      last = h; panel.style.setProperty('--dockh', h + 'px');
      if (pinned) requestAnimationFrame(() => { msgs.scrollTop = msgs.scrollHeight; });
    };
    new ResizeObserver(fit).observe(dock);
    // New messages, cards and typing dots: stay at the bottom if the visitor was already there.
    new MutationObserver(() => { requestAnimationFrame(() => { if (msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < msgs.clientHeight * 0.6) msgs.scrollTop = msgs.scrollHeight; }); })
      .observe(msgs, { childList: true });
    fit();
  }

  const mq = (q) => matchMedia(q).matches;
  const chromium = !!(navigator.userAgentData && navigator.userAgentData.brands && navigator.userAgentData.brands.some((b) => /Chromium/.test(b.brand)));
  const strong = (navigator.deviceMemory || 8) >= 4 && (navigator.hardwareConcurrency || 8) >= 4;
  const calm = mq('(prefers-reduced-motion: reduce)') || mq('(prefers-reduced-transparency: reduce)') || mq('(prefers-contrast: more)');
  if (!chromium || !strong || calm) return;

  // Displacement map: neutral grey in the middle, bending the backdrop only near the edges (red = x, green = y).
  const map = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" preserveAspectRatio="none">
    <defs>
      <linearGradient id="x"><stop offset="0" stop-color="rgb(0,0,0)"/><stop offset=".14" stop-color="rgb(128,0,0)"/><stop offset=".86" stop-color="rgb(128,0,0)"/><stop offset="1" stop-color="rgb(255,0,0)"/></linearGradient>
      <linearGradient id="y" x2="0" y2="1"><stop offset="0" stop-color="rgb(0,0,0)"/><stop offset=".22" stop-color="rgb(0,128,0)"/><stop offset=".78" stop-color="rgb(0,128,0)"/><stop offset="1" stop-color="rgb(0,255,0)"/></linearGradient>
    </defs>
    <rect width="200" height="100" fill="url(#x)"/><rect width="200" height="100" fill="url(#y)" style="mix-blend-mode:screen"/>
  </svg>`;
  const img = document.getElementById('lg-map');
  if (!img) return;
  img.setAttribute('href', 'data:image/svg+xml,' + encodeURIComponent(map));
  document.documentElement.classList.add('lg-refract');
})();
