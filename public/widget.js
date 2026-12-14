/* Embed on any website:
   <script src="https://YOUR-SERVER/widget.js" data-bot="BOT_KEY" async></script>
   Optional: data-position="left", data-label="Watch our 30-second intro", data-teaser="off" */
(function () {
  if (window.__vbLoaded) return; window.__vbLoaded = true;
  const me = document.currentScript || [...document.scripts].find((s) => /\/widget\.js(\?|$)/.test(s.src));
  if (!me) return;
  const KEY = me.getAttribute('data-bot');
  const ORIGIN = new URL(me.src).origin;
  if (!KEY) { console.warn('[video assistant] data-bot is missing'); return; }

  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;z-index:2147483000;bottom:0;right:0;width:0;height:0';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>
    :host{all:initial;--a:#e4002b;--spring:cubic-bezier(.32,.72,0,1);--lg-spring:linear(0,.06 2%,.24 5%,.53 10%,.79 15%,.95 20%,1.03 25%,1.06 30%,1.05 36%,1.02 45%,1 55%,.995 70%,1);--lg-spring-slow:linear(0,.1 5%,.33 12%,.62 22%,.84 34%,.95 46%,1.01 60%,1.005 75%,1)}
    /* liquid glass: tint + white top gradient, blur, a 1px gradient rim, a top highlight and a soft shadow */
    .tag,.bw{background:linear-gradient(180deg,rgb(255 255 255/.18),rgb(255 255 255/0) 55%),rgb(24 24 28/.30);-webkit-backdrop-filter:blur(14px) saturate(190%) brightness(1.06);backdrop-filter:blur(14px) saturate(190%) brightness(1.06);box-shadow:inset 0 1px 0 rgb(255 255 255/.45),0 10px 30px rgb(0 0 0/.22),0 1px 2px rgb(0 0 0/.12)}
    .tag::before,.bw::before{content:"";position:absolute;inset:0;border-radius:inherit;padding:1px;pointer-events:none;background:linear-gradient(160deg,rgb(255 255 255/.7),rgb(255 255 255/.08) 42%,rgb(255 255 255/.28));-webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);mask-composite:exclude}
    @media (prefers-reduced-transparency:reduce){.tag,.bw{background:#1c1c1e;-webkit-backdrop-filter:none;backdrop-filter:none}}
    @media (prefers-contrast:more){.tag,.bw{background:rgb(16 16 20/.85)}.tag::before,.bw::before{background:#fff}}
    *{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
    .w{position:fixed;bottom:calc(20px + env(safe-area-inset-bottom));right:calc(20px + env(safe-area-inset-right));display:flex;flex-direction:row-reverse;align-items:center;gap:12px;font:600 15px/1.3 -apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",system-ui,"Segoe UI",Roboto,sans-serif;letter-spacing:-.015em;-webkit-font-smoothing:antialiased}
    .w.left{right:auto;left:calc(20px + env(safe-area-inset-left));flex-direction:row}
    /* the round video bubble */
    .l{position:relative;display:block;flex:none;width:120px;height:120px;border-radius:50%;padding:0;border:0;cursor:pointer;background:#1c1c1e;box-shadow:0 1px 2px #0002,0 8px 24px #0003;transition:transform .45s var(--lg-spring),width .5s var(--lg-spring-slow),height .5s var(--lg-spring-slow)}
    .l:hover{transform:scale(1.04)}
    .l:active{transform:scale(.92)}
    .l .face{position:absolute;inset:4px;border-radius:50%;overflow:hidden;display:grid;place-items:center;color:#fff;font:700 34px -apple-system,BlinkMacSystemFont,system-ui,sans-serif;background:#1c1c1e}
    .l .face img,.l .face video{width:100%;height:100%;object-fit:cover}
    .l::before{content:"";position:absolute;inset:0;border-radius:50%;border:3px solid var(--a)}
    .l::after{content:"";position:absolute;inset:-6px;border-radius:50%;border:2px solid var(--a);opacity:0;animation:ring 2.6s ease-out infinite}
    .l .play{position:absolute;right:4px;bottom:4px;width:30px;height:30px;border-radius:50%;background:var(--a);color:#fff;display:grid;place-items:center;box-shadow:0 4px 12px #0004}
    .l .play svg{width:13px;height:13px;margin-left:2px}
    @keyframes ring{0%{transform:scale(.96);opacity:.9}80%,100%{transform:scale(1.18);opacity:0}}
    /* the label beside it */
    .tag{position:relative;border:0;cursor:pointer;min-height:44px;color:#fff;text-shadow:0 1px 2px rgb(0 0 0/.35);font:inherit;padding:12px 20px;border-radius:999px;max-width:290px;text-align:left;opacity:0;transform:translateX(8px) scale(.98);transition:opacity .45s var(--lg-spring),transform .5s var(--lg-spring)}
    .tag:active{transform:scale(.94)}
    .w.left .tag{transform:translateX(-8px) scale(.98)}
    .tag.show{opacity:1;transform:none}
    .bw{position:relative;flex:none;display:block;padding:6px;border-radius:50%}
    .x{position:absolute;z-index:1;top:0;left:0;width:28px;height:28px;border-radius:50%;border:0;background:#3a3a3ccc;-webkit-backdrop-filter:blur(20px);backdrop-filter:blur(20px);color:#fff;cursor:pointer;display:grid;place-items:center;box-shadow:0 0 0 1.5px #fff,0 4px 12px #0004;padding:0}
    .x::after{content:"";position:absolute;inset:-8px}
    .w.left .x{left:auto;right:0}
    .x svg{width:13px;height:13px}
    /* minimised: a small bubble, no label */
    .w.min .l{width:64px;height:64px}
    .w.min .l .play{width:22px;height:22px;right:0;bottom:0}
    .w.min .l .play svg{width:10px;height:10px}
    .w.min .tag,.w.min .x{display:none}
    .w.min .bw{padding:4px}
    /* the player: a tall phone-style video */
    .p{position:fixed;bottom:calc(20px + env(safe-area-inset-bottom));right:calc(20px + env(safe-area-inset-right));width:min(390px,calc(100vw - 24px));height:min(720px,calc(100vh - 40px));border-radius:28px;overflow:hidden;box-shadow:0 0 0 .5px #0000001f,0 24px 80px #0005;background:#000;opacity:0;transform:translateY(24px) scale(.96);transform-origin:bottom right;pointer-events:none;transition:opacity .3s,transform .55s var(--lg-spring);will-change:transform}
    .p.left{right:auto;left:calc(20px + env(safe-area-inset-left));transform-origin:bottom left}
    .p.open{opacity:1;transform:none;pointer-events:auto}
    .p iframe{border:0;width:100%;height:100%;display:block}
    .grab,.scrim{display:none}
    /* phones: a bottom sheet with a grab handle, sliding up with a spring; drag the handle down (or tap outside) to close */
    @media(max-width:520px){
      .scrim{display:block;position:fixed;inset:0;background:#0006;opacity:0;pointer-events:none;transition:opacity .4s var(--lg-spring-slow)}
      .scrim.open{opacity:1;pointer-events:auto}
      .p,.p.left{left:0;right:0;bottom:0;top:auto;width:100%;height:calc(100% - max(env(safe-area-inset-top),12px) - 8px);border-radius:14px 14px 0 0;opacity:1;transform:translateY(105%);transition:transform .55s var(--lg-spring-slow);padding-bottom:env(safe-area-inset-bottom)}
      .p.open{transform:translateY(var(--drag,0px))}
      .p.dragging{transition:none}
      .grab{display:block;position:absolute;left:50%;top:0;z-index:2;width:120px;height:28px;transform:translateX(-50%);border:0;padding:0;background:none;cursor:grab;touch-action:none}
      .grab::before{content:"";position:absolute;left:50%;top:7px;width:36px;height:5px;margin-left:-18px;border-radius:3px;background:#ffffff8c}
      .grab::after{content:"";position:absolute;left:0;right:0;top:-8px;bottom:-8px}
      .l{width:96px;height:96px}.tag{max-width:180px;padding:11px 16px}
    }
    @media(prefers-reduced-motion:reduce){.p,.l,.tag,.scrim{transition:none}.l::after{animation:none}}
  </style>
  <div class="w">
    <span class="bw"><button class="l" part="launcher" aria-label="Open video assistant"><span class="face"></span><span class="play" aria-hidden="true"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg></span></button><button class="x" aria-label="Minimise video"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></span>
    <button class="tag" part="label" hidden></button>
  </div>
  <div class="scrim" aria-hidden="true"></div>
  <div class="p" role="dialog" aria-label="Video assistant"><button class="grab" aria-label="Close video assistant"></button></div>`;
  document.body.appendChild(host);

  const wrap = root.querySelector('.w'), launcher = root.querySelector('.l'), face = root.querySelector('.face'), tag = root.querySelector('.tag'), panel = root.querySelector('.p');
  let frame = null, isOpen = false;
  const page = location.pathname;
  const store = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch {} return null; };
  if (store('vb_min') === '1') wrap.classList.add('min');

  fetch(ORIGIN + '/api/b/' + encodeURIComponent(KEY) + '/config?page=' + encodeURIComponent(page)).then((r) => r.json()).then((c) => {
    root.host.style.setProperty('--a', c.accent || '#e4002b');
    const pos = me.getAttribute('data-position') || c.position;
    if (pos === 'left') { wrap.classList.add('left'); panel.classList.add('left'); }
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // The bubble plays the presenter's listening video, else the intro video, muted and looping.
    const prev = (c.avatar && c.avatar.mode === 'video' && c.avatar.idle) || c.intro;
    if (c.avatar && c.avatar.mode === 'photo' && c.avatar.photo) { const i = document.createElement('img'); i.src = ORIGIN + c.avatar.photo; i.alt = ''; i.style.objectPosition = `${(c.avatar.face ? c.avatar.face.mouth[0] : 0.5) * 100}% ${(c.avatar.face ? c.avatar.face.l[1] : 0.3) * 100}%`; face.append(i); }
    else if (prev && prev.url && !reduce) { const v = document.createElement('video'); v.src = ORIGIN + prev.url; v.muted = true; v.loop = true; v.playsInline = true; v.autoplay = true; v.setAttribute('aria-hidden', 'true'); if (prev.poster) v.poster = ORIGIN + prev.poster; face.append(v); }
    else if (prev && prev.poster) { const i = document.createElement('img'); i.src = ORIGIN + prev.poster; i.alt = ''; face.append(i); }
    else face.textContent = (c.company || c.name || '?').trim().charAt(0).toUpperCase();
    // The label beside the bubble
    if (me.getAttribute('data-teaser') !== 'off') {
      tag.textContent = me.getAttribute('data-label') || c.label || (c.tour !== 'off' ? `See how ${c.company} can help you` : c.tagline || 'Ask me anything');
      setTimeout(() => { if (isOpen) return; tag.hidden = false; requestAnimationFrame(() => tag.classList.add('show')); }, 1200);
    }
  }).catch(() => { face.textContent = '?'; });

  function open() {
    if (!frame) {
      frame = document.createElement('iframe');
      frame.src = ORIGIN + '/embed/' + encodeURIComponent(KEY) + '?w=1&autostart=1&page=' + encodeURIComponent(page);
      frame.allow = 'microphone; camera; autoplay; clipboard-write';
      frame.title = 'Video assistant';
      panel.append(frame);
    } else frame.contentWindow.postMessage({ vb: 'open' }, ORIGIN);
    panel.style.removeProperty('--drag'); panel.classList.add('open'); scrim.classList.add('open'); wrap.style.display = 'none'; isOpen = true;
  }
  function close() {
    panel.classList.remove('open', 'dragging'); panel.style.removeProperty('--drag'); scrim.classList.remove('open'); wrap.style.display = ''; isOpen = false;
    if (frame) frame.contentWindow.postMessage({ vb: 'closed' }, ORIGIN);
  }
  // Bottom sheet (phones): drag the grab handle down to close, or tap the dimmed page behind it.
  const scrim = root.querySelector('.scrim'), grab = root.querySelector('.grab');
  scrim.addEventListener('click', close);
  let dragY = null, moved = 0;
  grab.addEventListener('pointerdown', (e) => { dragY = e.clientY; moved = 0; grab.setPointerCapture(e.pointerId); panel.classList.add('dragging'); });
  grab.addEventListener('pointermove', (e) => { if (dragY === null) return; moved = Math.max(0, e.clientY - dragY); panel.style.setProperty('--drag', moved + 'px'); });
  const endDrag = () => {
    if (dragY === null) return; dragY = null; panel.classList.remove('dragging');
    if (moved > Math.min(140, panel.offsetHeight * 0.2)) close(); else panel.style.removeProperty('--drag');
  };
  grab.addEventListener('pointerup', endDrag); grab.addEventListener('pointercancel', endDrag);
  grab.addEventListener('click', () => { if (moved < 4) close(); });
  launcher.addEventListener('click', () => { wrap.classList.remove('min'); store('vb_min', '0'); open(); });
  tag.addEventListener('click', open);
  root.querySelector('.x').addEventListener('click', () => { wrap.classList.add('min'); store('vb_min', '1'); });
  // What the visitor is looking at: title, description and visible text (our own widget excluded).
  function pageInfo() {
    const meta = (n) => { const m = document.querySelector(`meta[name="${n}"],meta[property="og:${n}"]`); return m ? m.content : ''; };
    const main = document.querySelector('main,article,[role=main]') || document.body;
    const text = [meta('description'), ...[...document.querySelectorAll('h1,h2,h3')].map((h) => h.innerText), main.innerText].join('\n').replace(/\s+/g, ' ').trim();
    return { vb: 'page', url: location.href.split('#')[0], title: document.title, text: text.slice(0, 6000) };
  }
  window.addEventListener('message', (e) => {
    if (e.origin !== ORIGIN || !e.data) return;
    if (e.data.vb === 'close') close();
    if (e.data.vb === 'page?' && frame) frame.contentWindow.postMessage(pageInfo(), ORIGIN);
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen) close(); });
  window.VideoChatbot = { open, close };
})();
