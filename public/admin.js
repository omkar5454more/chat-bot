(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const main = $('#main');
  const S = { me: null, bots: [], bot: null, data: null, tab: 'videos', poll: 0, preview: null, voices: null };

  function toast(t, bad) { const e = $('#toast'); e.textContent = t; e.className = 'toast' + (bad ? ' bad' : ''); e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (e.hidden = true), 3600); }
  async function api(path, opts = {}) {
    const o = { method: opts.method || (opts.body || opts.form ? 'POST' : 'GET'), headers: {} };
    if (opts.form) o.body = opts.form; else if (opts.body) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opts.body); }
    const r = await fetch('/api/admin' + path, o);
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && path !== '/login') { S.me = null; renderAuth(); throw new Error('Please log in.'); }
    if (!r.ok) throw new Error(j.error || 'Request failed');
    return j;
  }
  const busy = async (btn, fn) => { if (btn) btn.disabled = true; try { return await fn(); } catch (e) { toast(e.message, true); } finally { if (btn) btn.disabled = false; } };
  const mins = (s) => (s / 60).toFixed(1);
  const pct = (a, b) => (b > 0 ? Math.min(100, (a / b) * 100) : 0);

  /* ---------------- auth ---------------- */
  function renderAuth(needsSetup) {
    $('#tabs').hidden = true; $('#pickWrap').hidden = true; $('#logout').hidden = true; $('#liveNow').hidden = true;
    main.innerHTML = `<form class="box auth" id="authForm">
      <h1>${needsSetup ? 'Create your owner account' : 'Log in'}</h1>
      <p class="lede">${needsSetup ? 'This is the first visit. The account you create here manages every bot on this server.' : 'Manage your video chatbots.'}</p>
      <label for="aEmail">Email</label><input class="f" id="aEmail" type="email" autocomplete="username" required>
      <label for="aPass">Password ${needsSetup ? '<small>at least 10 characters</small>' : ''}</label><input class="f" id="aPass" type="password" autocomplete="${needsSetup ? 'new-password' : 'current-password'}" required>
      <div class="row"><button class="btn red">${needsSetup ? 'Create account' : 'Log in'}</button></div></form>`;
    $('#authForm').onsubmit = (e) => { e.preventDefault(); busy(e.submitter, async () => { await api(needsSetup ? '/setup' : '/login', { body: { email: $('#aEmail').value, password: $('#aPass').value } }); boot(); }); };
  }
  $('#logout').onclick = async () => { await fetch('/api/admin/logout', { method: 'POST' }); location.hash = ''; boot(); };

  /* ---------------- routing ---------------- */
  // Sidebar icons (24px line icons)
  const IC = {
    overview: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-6H3zM13 3v6h8V3z"/>',
    leads: '<circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M17 11l2 2 4-4"/>',
    videos: '<rect x="3" y="5" width="13" height="14" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
    knowledge: '<path d="M4 4h10a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4zM18 20h2V8"/>',
    learning: '<path d="M12 3a6 6 0 0 0-4 10.5V17h8v-3.5A6 6 0 0 0 12 3zM9 21h6"/>',
    avatar: '<circle cx="12" cy="9" r="5"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    install: '<path d="m8 8-5 4 5 4M16 8l5 4-5 4M14 4l-4 16"/>',
    usage: '<path d="M3 20h18M6 16v-5M11 16V7M16 16v-8M21 16V4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/>',
    brain: '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a3 3 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    lang: '<path d="M4 5h9M8.5 3v2M6 5c0 4 3 7 6 8M11 5c-1 4-4 7-7 8M13 21l4-10 4 10M14.5 17h5"/>',
    page: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
    rate: '<path d="M3 17 9 11l4 4 8-8M15 7h6v6"/>', play: '<circle cx="12" cy="12" r="9"/><path d="m10 8 6 4-6 4z"/>', ok: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  };
  const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k] || ''}</svg>`;
  const menuBtn = $('#menuBtn');
  menuBtn.onclick = () => { const o = document.body.classList.toggle('navopen'); menuBtn.setAttribute('aria-expanded', String(o)); };
  addEventListener('hashchange', () => { document.body.classList.remove('navopen'); menuBtn.setAttribute('aria-expanded', 'false'); });
  const TABS = [['overview', 'Overview'], ['leads', 'Leads'], ['videos', 'Videos'], ['knowledge', 'Knowledge'], ['learning', 'Learning'], ['avatar', 'Avatar & voice'], ['settings', 'Settings'], ['install', 'Install'], ['usage', 'Usage & limits']];
  function route() {
    const [, id, tab] = (location.hash.match(/^#bot-(\d+)(?:-(\w+))?/) || []);
    clearTimeout(S.poll);
    if (S.preview) { S.preview.destroy(); S.preview = null; }
    if (!id) return renderHome();
    S.tab = TABS.some((t) => t[0] === tab) ? tab : 'overview';
    loadBot(+id);
  }
  addEventListener('hashchange', route);

  async function boot() {
    const me = await fetch('/api/admin/me').then((r) => r.json());
    S.me = me;
    if (!me.admin) return renderAuth(me.needsSetup);
    $('#logout').hidden = false;
    S.bots = await api('/bots');
    const pick = $('#botPick');
    pick.innerHTML = '<option value="">All bots</option>' + S.bots.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
    $('#pickWrap').hidden = !S.bots.length;
    pick.onchange = () => { location.hash = pick.value ? '#bot-' + pick.value : ''; };
    liveTick();
    route();
  }
  async function liveTick() {
    try { const s = await api('/system'); const l = $('#liveNow'); l.hidden = false; l.textContent = `${s.live} chatting now · AI ${s.gates.ai.active}/${s.gates.ai.max} · voice ${s.gates.tts.active}/${s.gates.tts.max}`; } catch {}
    clearTimeout(liveTick.t); liveTick.t = setTimeout(liveTick, 15000);
  }

  /* ---------------- home ---------------- */
  function renderHome() {
    $('#tabs').hidden = true; $('#botPick').value = '';
    const warn = [!S.me.claude && 'AI answers are not switched on yet, so the bot only matches exact questions and keywords.', !S.me.voice && !S.me.localVoice && 'Using the browser\'s own voice and mic.'].filter(Boolean);
    main.innerHTML = `<h1>Your bots</h1><p class="lede">Each bot has its own videos, knowledge, avatar, limits and embed code. Make one per website or client.</p>
      ${warn.map((w) => `<p class="box">${esc(w)}</p>`).join('')}
      <div class="botcards" style="margin-top:18px">${S.bots.map((b) => {
        const u = b.usage, L = u.limits;
        return `<a class="botcard" href="#bot-${b.id}"><h2>${esc(b.name)}</h2><div class="meta">${esc(L.label || b.plan)} plan · ${u.live} chatting now</div>
          ${meterMini('Messages this month', u.month.messages, L.messages)}${meterMini('Video minutes', u.videoMin, L.videoMinutes)}${meterMini('Voice minutes this month', u.month.voiceMin, L.voiceMinutes)}</a>`;
      }).join('')}
      <form class="box" id="newBot"><h2>New bot</h2><label for="nbName">Name</label><input class="f" id="nbName" placeholder="Ava for Acme" required>
      <label for="nbPlan">Plan</label><select class="f" id="nbPlan"><option value="starter">Starter</option><option value="growth">Growth</option><option value="studio">Studio</option></select>
      <div class="row"><button class="btn red">Create bot</button></div></form></div>`;
    $('#newBot').onsubmit = (e) => { e.preventDefault(); busy(e.submitter, async () => { const r = await api('/bots', { body: { name: $('#nbName').value, plan: $('#nbPlan').value } }); await boot(); location.hash = '#bot-' + r.id; }); };
  }
  const meterMini = (label, v, max) => `<div style="margin-top:10px"><div class="meta" style="display:flex;justify-content:space-between"><span>${label}</span><span>${esc(v)} / ${esc(max)}</span></div><div class="bar"><i class="${pct(v, max) > 85 ? 'hot' : ''}" style="width:${pct(v, max)}%"></i></div></div>`;

  /* ---------------- bot ---------------- */
  async function loadBot(id, quiet) {
    try { S.data = await api('/bots/' + id); } catch (e) { main.innerHTML = `<p class="pad">${esc(e.message)}</p>`; return; }
    S.bot = S.data.bot; $('#botPick').value = String(id);
    if (S.tab === 'learning' || !quiet) { try { S.log = await api(`/bots/${id}/log`); } catch { S.log = null; } }
    if (!quiet) { try { S.leads = (await api(`/bots/${id}/leads`)).leads; } catch { S.leads = []; } }
    renderTabs();
    if (!quiet) render();
    else if (S.tab === 'videos' && $('#clips') && !$('#clips details[open]')) $('#clips').innerHTML = S.data.clips.map(clipCard).join('');
    const pending = S.data.clips.some((c) => c.status === 'queued' || c.status === 'processing');
    if (pending) S.poll = setTimeout(() => loadBot(id, true), 3000);
  }
  function renderTabs() {
    const t = $('#tabs'); t.hidden = false;
    const inbox = S.log ? S.log.inbox.length : 0;
    const newLeads = (S.leads || []).filter((l) => l.status === 'new').length;
    t.innerHTML = TABS.map(([k, l]) => `<a href="#bot-${S.bot.id}-${k}" ${k === S.tab ? 'aria-current="page"' : ''}>${icon(k)}<span class="tl">${l}</span>${k === 'learning' && inbox ? `<span class="n">${inbox}</span>` : ''}${k === 'leads' && newLeads ? `<span class="n">${newLeads}</span>` : ''}</a>`).join('');
  }
  function render() { ({ overview, leads, videos, knowledge, learning, avatar, usage, install, settings })[S.tab](); }
  const reload = () => loadBot(S.bot.id);
  const B = () => '/bots/' + S.bot.id;

  // 30-day smooth area chart (SVG) with a dot on days that brought a lead
  function areaChart(days, max) {
    const W = 600, H = 150, n = days.length, x = (i) => (i / (n - 1)) * W, y = (v) => H - 8 - (v / max) * (H - 24);
    const pts = days.map((d, i) => [x(i), y(d.chats)]);
    let line = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < n; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], cx = (x0 + x1) / 2; line += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`; }
    const total = days.reduce((a, d) => a + d.chats, 0);
    return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${total} conversations in the last 30 days">
      <defs><linearGradient id="ag" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="var(--red)" stop-opacity=".28"/><stop offset="1" stop-color="var(--red)" stop-opacity="0"/></linearGradient></defs>
      ${[0.25, 0.5, 0.75].map((f) => `<line x1="0" x2="${W}" y1="${H * f}" y2="${H * f}" class="grid"/>`).join('')}
      <path d="${line} L${W},${H} L0,${H} Z" fill="url(#ag)"/><path d="${line}" class="ln"/>
      ${days.map((d, i) => `<rect x="${x(i) - W / n / 2}" y="0" width="${W / n}" height="${H}" fill="transparent"><title>${d.k}: ${d.chats} chats, ${d.leads} leads</title></rect>`).join('')}
    </svg>${days.map((d, i) => d.leads ? `<i class="dot" style="left:${(pts[i][0] / W) * 100}%;top:${(pts[i][1] / H) * 100}%" title="${d.k}: ${d.leads} lead${d.leads > 1 ? 's' : ''}"></i>` : '').join('')}<div class="axis"><span>${days[0].k.slice(5)}</span><span>${days[14].k.slice(5)}</span><span>Today</span></div></div>`;
  }

  /* ---------- overview: what the agency wants to see ---------- */
  const when = (t) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  async function overview() {
    main.innerHTML = '<p class="pad">Loading…</p>';
    let d; try { d = await api(`${B()}/insights`); } catch (e) { main.innerHTML = `<p class="pad">${esc(e.message)}</p>`; return; }
    const s = d.stats, kb = S.data.kb.length, sites = S.data.sites || [], a = S.bot.settings.avatar;
    // last 30 days as a simple bar strip
    const days = [], byDay = Object.fromEntries(d.daily.map((x) => [x.d, x])), leadsBy = Object.fromEntries(d.leadDaily.map((x) => [x.d, x.n]));
    for (let i = 29; i >= 0; i--) { const k = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); days.push({ k, chats: (byDay[k] || {}).chats || 0, leads: leadsBy[k] || 0 }); }
    const max = Math.max(1, ...days.map((x) => x.chats));
    const checklist = [
      [kb > 0, 'Teach it your business', `${kb} knowledge sources${sites.length ? ' from your website' : ''}`, 'knowledge'],
      [a.mode !== 'animated', 'Give it a real face', a.mode === 'photo' ? 'Talking photo is on' : a.mode === 'video' ? 'Video avatar is on' : 'Upload a photo of a team member', 'avatar'],
      [!!(S.bot.settings.email || S.bot.settings.phone || S.bot.settings.bookingUrl), 'Add contact & booking', 'So visitors can book a call or WhatsApp you', 'settings'],
      [s.n > 0, 'Put it on your website', 'Paste one line of code', 'install'],
    ];
    const FACE = { simli: 'Live lip-sync face · Simli', tavus: 'Live face · Tavus', video: 'Real-person video', '3d': '3D character', photo: 'Talking photo', orb: 'Voice orb', animated: 'Illustrated presenter' };
    const mode = a.mode || 'orb', live = mode === 'simli' || mode === 'tavus';
    const voiceName = S.me.voice ? 'Natural voice' : S.me.localVoice ? 'Natural voice' : 'Browser voice';
    const aiName = S.me.claude ? String(S.me.model || S.me.ai).split(/\s*(?:→|,)\s*/)[0].replace(/-/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()) : 'AI off';
    const peak = days.reduce((p, d) => (d.chats > p.chats ? d : p), days[0]);
    // the things that make this assistant different, each with its live status on this bot
    const powers = [
      ['spark', 'Real face, real lip-sync', ({ simli: 'Simli live', tavus: 'Tavus live', video: 'Real video', '3d': '3D', photo: 'Photo', orb: 'Orb', animated: 'Drawn' })[mode] || mode, live || mode === 'video' || mode === '3d', 'Lips follow every word. Recorded video answers play whenever one fits.'],
      ['brain', 'Answers from your knowledge', aiName, !!S.me.claude, 'Two AI models race and the first answer wins (1–2 s). Company facts come only from your knowledge.'],
      ['mic', 'Speaks and listens', S.me.voice || S.me.localVoice ? 'Natural voice' : 'Browser voice', true, 'Spoken sentence by sentence while the rest is made. Visitors can just talk to it.'],
      ['lang', 'English, Hinglish, हिन्दी', 'Auto-detected', true, 'Replies in the visitor\'s own language, with an Indian voice for Hindi.'],
      ['globe', 'Learns your website', kb ? `${kb} sources` : 'Not taught yet', kb > 0, 'Reads up to 40 pages, writes a company profile, and stays up to date.'],
      ['page', 'Knows the page you\'re on', `${s.tours || 0} page tours`, true, 'Plays a short spoken tour of the page with 3 key points on screen.'],
      ['learning', 'Gets smarter every day', s.unanswered ? `${s.unanswered} to teach` : 'Inbox clear', true, 'Unsure answers land in an inbox. Teach once, used forever.'],
      ['leads', 'Turns chats into leads', `${s.leads || 0} captured`, true, 'Offers a short form when someone asks for a quote or a call.'],
    ];
    main.innerHTML = `<section class="hero">
        <div class="hero-txt"><span class="eyebrow"><i class="pulse"></i> Live on your website</span>
          <h1>${esc(S.bot.settings.company || S.bot.name)}</h1>
          <p>Your AI video assistant. Here's how it did over the last 30 days.</p>
          <div class="chips"><span>${icon('spark')}${esc(FACE[mode] || mode)}</span><span>${icon('brain')}${esc(aiName)}</span><span>${icon('mic')}${esc(voiceName)}</span></div></div>
        <div class="hero-act"><a class="btn red" href="/b/${esc(S.bot.key)}" target="_blank" rel="noopener">${icon('play')} Try it live</a><a class="btn glass" href="#bot-${S.bot.id}-install">${icon('install')} Embed code</a></div>
      </section>
      <div class="kpis">${[[s.sessions || 0, 'Conversations', 'chat'], [s.leads || 0, 'Leads captured', 'leads'], [s.sessions ? ((s.leads / s.sessions) * 100).toFixed(1) + '%' : '–', 'Chat → lead rate', 'rate'], [s.tours || 0, 'Page tours watched', 'play'], [s.n ? Math.round((s.sure / s.n) * 100) + '%' : '–', 'Answered confidently', 'ok'], [s.ms ? (s.ms / 1000).toFixed(1) + ' s' : '–', 'Avg. reply time', 'clock']].map(([b, t, ic], i) => `<div class="kpi${i === 0 ? ' hero' : ''}" style="--i:${i}"><span class="ki">${icon(ic)}</span><b>${esc(b)}</b><span>${t}</span></div>`).join('')}</div>
      <div class="box"><div class="row" style="margin:0;justify-content:space-between"><div><h2 style="margin:0">Conversations per day</h2><span class="meta">Last 30 days${peak.chats ? ` · busiest ${esc(new Date(peak.k).toLocaleDateString([], { day: 'numeric', month: 'short' }))} (${peak.chats})` : ''}</span></div><span class="meta"><i class="lg c"></i> chats <i class="lg l"></i> days with leads</span></div>
        ${areaChart(days, max)}</div>
      <div class="box powers-box"><div class="row" style="margin:0 0 14px;justify-content:space-between"><div><h2 style="margin:0">What powers this assistant</h2><span class="meta">Live status of each feature on this bot</span></div></div>
        <div class="powers">${powers.map(([ic, t, st, on, d], i) => `<div class="power" style="--i:${i}"><div class="power-top"><span class="ki">${icon(ic)}</span><span class="pill ${on ? 'on' : ''}">${esc(st)}</span></div><b>${t}</b><p>${esc(d)}</p></div>`).join('')}</div></div>
      <div class="cols even" style="margin-top:16px">
        <div class="box"><h2>Newest leads</h2>${d.recentLeads.length ? `<div class="list">${d.recentLeads.map((l) => `<div class="leadrow"><b>${esc(l.name)}</b><span class="meta">${esc([l.email, l.phone].filter(Boolean).join(' · '))}</span><span class="meta">${esc(l.need || '').slice(0, 120)}</span><span class="meta">${esc(when(l.created_at))}${l.page ? ' · ' + esc(l.page) : ''}</span></div>`).join('')}</div><div class="row"><a class="btn ghost sm" href="#bot-${S.bot.id}-leads">All leads</a></div>` : '<p class="meta">No leads yet. When visitors ask for a quote or a call, the assistant offers a short form and they land here.</p>'}</div>
        <div class="box"><h2>Getting set up</h2><div class="list">${checklist.map(([ok, t, h, tab]) => `<a class="check ${ok ? 'ok' : ''}" href="#bot-${S.bot.id}-${tab}"><span class="tick">${ok ? '✓' : ''}</span><span><b>${t}</b><br><span class="meta">${esc(h)}</span></span></a>`).join('')}</div>
          ${s.unanswered ? `<p class="meta" style="margin-top:12px"><a href="#bot-${S.bot.id}-learning">${s.unanswered} questions</a> are waiting for you to teach the answer.</p>` : ''}</div>
      </div>
      <div class="cols even" style="margin-top:16px">
        <div class="box"><h2>Pages where people ask</h2>${d.pages.length ? `<table><tbody>${d.pages.map((p) => `<tr><td>${esc(p.page)}</td><td class="num">${p.sessions} chats</td></tr>`).join('')}</tbody></table>` : '<p class="meta">Shows up once the assistant is on your website.</p>'}</div>
        <div class="box"><h2>Top questions</h2>${d.top.length ? `<table><tbody>${d.top.map((t) => `<tr><td>${esc(t.q)}</td><td class="num">${t.n}</td></tr>`).join('')}</tbody></table>` : '<p class="meta">No questions yet.</p>'}</div>
      </div>`;
  }

  /* ---------- leads ---------- */
  function leads() {
    const L = S.leads || [], st = { new: 'New', contacted: 'Contacted', won: 'Won', lost: 'Lost' };
    main.innerHTML = `<div class="head"><div><h1>Leads</h1><p class="lede">Visitors who asked for a quote, a call, or to talk to the team, with what they need and the page they were on.</p></div>${L.length ? `<a class="btn" href="/api/admin${B()}/leads.csv">Download CSV</a>` : ''}</div>
      ${L.length ? `<div class="scroll box" style="padding:0"><table class="leads"><thead><tr><th>When</th><th>Name</th><th>Contact</th><th>Needs</th><th>Page</th><th>Status</th><th></th></tr></thead><tbody>${L.map((l) => `<tr data-id="${l.id}">
        <td class="meta nowrap">${esc(when(l.created_at))}</td><td><b>${esc(l.name)}</b><br><span class="tag ${l.intent === 'contact' ? '' : 'red'}">${l.intent === 'contact' ? 'Call back' : 'Quote'}</span></td>
        <td>${l.email ? `<a href="mailto:${esc(l.email)}">${esc(l.email)}</a>` : ''}${l.email && l.phone ? '<br>' : ''}${l.phone ? `<a href="tel:${esc(l.phone.replace(/[^\d+]/g, ''))}">${esc(l.phone)}</a>` : ''}</td>
        <td style="max-width:320px">${esc(l.need)}</td><td class="meta">${esc(l.page)}</td>
        <td><select class="f sm l-st">${Object.entries(st).map(([k, v]) => `<option value="${k}" ${k === l.status ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
        <td><button type="button" class="btn ghost sm l-del">Delete</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No leads yet. When a visitor asks about pricing, a quote or a call, the assistant offers a short form. You can also turn on the "Get a quote" button in Settings.</div>'}`;
    main.onchange = (e) => { if (!e.target.classList.contains('l-st')) return; const id = e.target.closest('tr').dataset.id; api(`${B()}/leads/${id}`, { method: 'PATCH', body: { status: e.target.value } }).then(() => { const x = S.leads.find((l) => l.id === +id); if (x) x.status = e.target.value; renderTabs(); toast('Updated'); }).catch((er) => toast(er.message, true)); };
    main.onclick = (e) => {
      const t = e.target; if (!t.classList.contains('l-del')) return;
      if (t.dataset.sure !== '1') { t.dataset.sure = '1'; t.textContent = 'Sure?'; return; }
      const id = t.closest('tr').dataset.id; busy(t, async () => { await api(`${B()}/leads/${id}`, { method: 'DELETE' }); S.leads = S.leads.filter((l) => l.id !== +id); leads(); renderTabs(); });
    };
  }

  /* ---------- videos ---------- */
  const ROLE_HELP = { answer: 'Answer: plays when it answers the question', intro: 'Intro: plays first when someone opens the chat', page: 'Page video: plays first on the website pages you list', fallback: "Fallback: plays when the bot doesn't know", idle: 'Idle loop: avatar listening (Video avatar mode)', talking: 'Talking loop: avatar speaking (Video avatar mode)', gesture: 'Gestures, mouth closed: plays while the avatar speaks (made on Kaggle)' };
  function videos() {
    const { clips, usage: u } = S.data, L = u.limits;
    main.innerHTML = `<h1>${esc(S.bot.name)}: videos</h1>
      <p class="lede">Record short vertical answers on your phone. Each upload is converted for the web, transcribed and given suggested questions automatically. Up to ${L.clipMaxSeconds} s per clip · ${u.videoMin} of ${L.videoMinutes} min used.</p>
      <div class="cols"><div>
        <form class="box" id="up">
          <h2>Add a video answer</h2>
          <label for="upFile">Video <small>MP4, MOV or WebM. Leave empty for a script the avatar speaks.</small></label>
          <input class="f" type="file" id="upFile" accept="video/*">
          <p class="hint" id="upInfo"></p>
          <label for="upTitle">Title</label><input class="f" id="upTitle" placeholder="Pricing explained">
          <label for="upRole">Role</label><select class="f" id="upRole">${Object.entries(ROLE_HELP).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>
          <label for="upTrig">Questions it answers <small>one per line, optional: suggested for you after upload</small></label><textarea class="f" id="upTrig"></textarea>
          <div id="upPagesBox" hidden><label for="upPages">Pages <small>one per line: /pricing, /services/* (all pages under it), or * for every page</small></label><textarea class="f" id="upPages" placeholder="/services/seo"></textarea></div>
          <label for="upSay">What you say <small>optional for videos: transcribed automatically</small></label><textarea class="f" id="upSay"></textarea>
          <div class="prog" id="upProg" hidden><i></i></div>
          <div class="row"><button class="btn red" id="upBtn">Upload</button><span class="hint" id="upMsg"></span></div>
        </form>
        <div class="box" id="faceBox" hidden>
          <h2>Face videos (free)</h2>
          <p class="hint">Turns written answers (script-only clips and taught answers) into videos of your presenter saying them, with real lip-sync. They're made on a free Kaggle GPU that you start when you like, then play instantly for those questions.</p>
          <div id="faceInfo" class="hint">Loading…</div>
        </div>
      </div><div>
        <h2>Clips</h2>
        <div class="list" id="clips">${clips.length ? clips.map(clipCard).join('') : '<div class="empty">No clips yet. Upload your first video answer.</div>'}</div>
      </div></div>`;
    const file = $('#upFile');
    file.onchange = () => {
      const f = file.files[0]; $('#upInfo').textContent = '';
      if (!f) return;
      if (!$('#upTitle').value) $('#upTitle').value = f.name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ');
      const v = document.createElement('video'); v.preload = 'metadata'; v.src = URL.createObjectURL(f);
      v.onloadedmetadata = () => {
        const d = v.duration, left = L.videoMinutes * 60 - u.videoMin * 60; URL.revokeObjectURL(v.src);
        $('#upInfo').textContent = `${Math.round(d)} s · ${(f.size / 1048576).toFixed(1)} MB` + (d > L.clipMaxSeconds ? ` · too long, the limit is ${L.clipMaxSeconds} s` : d > left ? ' · not enough video minutes left' : '');
        $('#upInfo').className = d > L.clipMaxSeconds || d > left ? 'hint st-failed' : 'hint';
      };
    };
    $('#up').onsubmit = (e) => {
      e.preventDefault();
      const fd = new FormData();
      if (file.files[0]) fd.append('video', file.files[0]);
      fd.append('title', $('#upTitle').value); fd.append('role', $('#upRole').value); fd.append('triggers', $('#upTrig').value); fd.append('say', $('#upSay').value); fd.append('pages', $('#upPages').value);
      uploadXHR(`/api/admin${B()}/clips`, fd, $('#upProg'), $('#upBtn'), $('#upMsg'), () => { toast(file.files[0] ? 'Uploaded. Processing now.' : 'Saved'); reload(); });
    };
    $('#clips').onclick = clipAction;
    faceVideos();
    $('#upRole').onchange = () => { $('#upPagesBox').hidden = $('#upRole').value !== 'page'; };
    $('#clips').onchange = (e) => { if (e.target.classList.contains('e-role')) $('.e-pages-box', e.target.closest('.clip')).hidden = e.target.value !== 'page'; };
  }
  async function faceVideos() {
    const box = $('#faceInfo');
    let r; try { r = await api(`${B()}/render`); } catch (e) { box.textContent = e.message; return; }
    const site = location.origin, local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
    box.innerHTML = `<ol style="margin:6px 0 0 18px;padding:0;line-height:1.6">
      <li>Face: ${r.face ? `<strong>${esc(r.face.title)}</strong> ✓` : r.photo ? `<img src="${esc(r.photo)}" alt="" style="width:34px;height:34px;object-fit:cover;border-radius:6px;vertical-align:middle"> your avatar photo. The next notebook run turns it into a presenter video (blinks, small head movements, mouth closed), then makes the answers.` : '<span class="st-failed">none yet.</span> Upload a front-facing <em>photo</em> (Avatar &amp; voice → Photo) or a <em>Talking video</em> (Real person). That face is used.'}</li>
      <li><strong>${r.waiting}</strong> answer${r.waiting === 1 ? '' : 's'} waiting for a video${r.made ? `, <strong>${r.made}</strong> made so far` : ''}. Write more as script-only clips here, or teach answers in the Inbox (Learning). Until an answer has its video, the presenter listens and blinks while the voice plays, with captions.
        ${r.jobs && r.jobs.length ? `<details style="margin-top:4px"><summary>See the queue</summary><ul style="margin:4px 0 0 16px;padding:0">${r.jobs.map((j) => `<li>${esc(j.title)}${j.popular ? ' <span class="tag ink">popular</span>' : j.type === 'taught' ? ' <span class="tag">taught</span>' : ''}</li>`).join('')}</ul></details>` : ''}</li>
      <li><label class="chk" style="margin-top:4px!important;font-weight:400"><input type="checkbox" id="arOn" style="flex:none"${r.autoRender.on ? 'checked' : ''}> <span><strong>Popular questions get a video too.</strong> When <select id="arMin" style="width:auto;display:inline-block;padding:2px 6px">${[2, 3, 5, 10].map((n) => `<option value="${n}" ${r.autoRender.min === n ? 'selected' : ''}>${n}</option>`).join('')}</select> different visitors get the same confident answer (and nobody marks it “Not helpful”), it's kept as a written answer and added to this queue. From then on that question gets those exact words, and the video once it's made. Edit or delete them under Clips (tagged <em>popular</em>).</span></label></li>
      <li>Render key: <button type="button" class="btn ghost sm" id="rkBtn">${r.hasKey ? 'Make a new key' : 'Make a key'}</button>${r.hasKey ? ' <span class="hint">(a new key stops the old one)</span>' : ''}<div id="rkOut"></div></li>
      <li>In Kaggle: New Notebook → File → Import notebook → <code>tools/face-videos.ipynb</code>. Settings: Accelerator <em>GPU T4</em>, Internet <em>on</em>. Add-ons → Secrets: <code>RENDER_URL</code> = <code>${esc(site)}</code> and <code>RENDER_KEY</code> = the key. Then Run all.</li>
    </ol>${local ? '<p class="hint st-failed">This is the laptop copy: Kaggle can\'t reach it. Use the live site\'s admin for the key and RENDER_URL.</p>' : ''}`;
    const saveAuto = async () => {
      try { await api(B(), { method: 'PATCH', body: { settings: { autoRender: { on: $('#arOn').checked, min: +$('#arMin').value } } } }); toast('Saved'); faceVideos(); }
      catch (e) { toast(e.message, true); }
    };
    $('#arOn').onchange = saveAuto; $('#arMin').onchange = saveAuto;
    $('#rkBtn').onclick = async () => {
      if (r.hasKey && !confirmKey()) return;
      try {
        const { key } = await api(`${B()}/render-key`, { method: 'POST' });
        $('#rkOut').innerHTML = `<input class="f" readonly id="rkVal" value="${esc(key)}" style="margin-top:6px"><span class="hint">Copy it now: it's shown only once.</span> <button type="button" class="btn ghost sm" id="rkCopy">Copy</button>`;
        $('#rkCopy').onclick = async () => { try { await navigator.clipboard.writeText(key); toast('Copied'); } catch { $('#rkVal').select(); toast('Select the key and copy it', true); } };
        r.hasKey = true; $('#rkBtn').textContent = 'Make a new key';
      } catch (e) { toast(e.message, true); }
    };
    function confirmKey() { const b = $('#rkBtn'); if (b.dataset.sure) return true; b.dataset.sure = 1; b.textContent = 'Click again: the old key stops working'; return false; }
  }
  function uploadXHR(url, fd, prog, btn, msg, done) {
    const x = new XMLHttpRequest(); x.open('POST', url);
    prog.hidden = false; btn.disabled = true; msg.textContent = 'Uploading…';
    x.upload.onprogress = (e) => { if (e.lengthComputable) { $('i', prog).style.width = (e.loaded / e.total) * 100 + '%'; msg.textContent = `Uploading ${(e.loaded / 1048576).toFixed(1)} of ${(e.total / 1048576).toFixed(1)} MB`; } };
    x.onload = () => { btn.disabled = false; prog.hidden = true; let j = {}; try { j = JSON.parse(x.responseText); } catch {} if (x.status >= 400) { msg.textContent = ''; toast(j.error || 'Upload failed', true); } else { msg.textContent = ''; done(j); } };
    x.onerror = () => { btn.disabled = false; prog.hidden = true; msg.textContent = ''; toast('Upload failed. Check your connection.', true); };
    x.send(fd);
  }
  function clipCard(c) {
    const status = c.status === 'ready' ? (c.url ? `${Math.round(c.duration)} s` : 'Script only, spoken by the avatar') : c.status === 'failed' ? `<span class="st-failed">Failed: ${esc(c.error || 'unknown error')}</span>` : `<span class="st-${c.status}">${c.status === 'queued' ? 'Waiting to process…' : 'Converting and transcribing…'}</span>`;
    return `<div class="clip" data-id="${c.id}">
      <div class="poster">${c.posterUrl ? `<img src="${esc(c.posterUrl)}" alt="">` : c.url ? 'Video' : 'Script'}</div>
      <div><h3>${esc(c.title)}</h3><div class="meta">${status}</div>
        <div>${c.role !== 'answer' ? `<span class="tag red">${esc(c.role)}</span>` : ''}${c.origin === 'popular' ? `<span class="tag ink">popular${c.video ? '' : ' · video coming'}</span>` : ''}${c.role === 'page' ? (c.pages || '').split('\n').filter(Boolean).map((p) => `<span class="tag red">${esc(p)}</span>`).join('') : ''}${c.triggers.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
        <details><summary>Edit</summary>
          <label>Title</label><input class="f e-title" value="${esc(c.title)}">
          <label>Role</label><select class="f e-role">${Object.keys(ROLE_HELP).map((r) => `<option value="${r}" ${r === c.role ? 'selected' : ''}>${esc(ROLE_HELP[r])}</option>`).join('')}</select>
          <label>Questions it answers</label><textarea class="f e-trig">${esc(c.triggers.join('\n'))}</textarea>
          <div class="e-pages-box" ${c.role === 'page' ? '' : 'hidden'}><label>Pages <small>one per line: /pricing, /services/*, or *</small></label><textarea class="f e-pages">${esc(c.pages || '')}</textarea></div>
          <label>What you say</label><textarea class="f e-say">${esc(c.say)}</textarea>
          <label>Replace video</label><input class="f e-file" type="file" accept="video/*">
          <div class="prog e-prog" hidden><i></i></div>
          <div class="row"><button type="button" class="btn sm e-save">Save</button><button type="button" class="btn ghost sm e-sug">Suggest questions</button>${c.url ? `<a class="btn ghost sm" href="${esc(c.url)}" target="_blank" rel="noopener">Watch</a>` : ''}<button type="button" class="btn ghost sm e-del">Delete</button><span class="hint e-msg"></span></div>
        </details></div></div>`;
  }
  function clipAction(e) {
    const card = e.target.closest('.clip'); if (!card) return;
    const id = +card.dataset.id, t = e.target;
    if (t.classList.contains('e-save')) busy(t, async () => {
      await api(`${B()}/clips/${id}`, { method: 'PATCH', body: { title: $('.e-title', card).value, role: $('.e-role', card).value, triggers: $('.e-trig', card).value, say: $('.e-say', card).value, pages: $('.e-pages', card).value } });
      const f = $('.e-file', card).files[0];
      if (f) { const fd = new FormData(); fd.append('video', f); uploadXHR(`/api/admin${B()}/clips/${id}/video`, fd, $('.e-prog', card), t, $('.e-msg', card), () => { toast('New video processing'); reload(); }); }
      else { toast('Saved'); reload(); }
    });
    if (t.classList.contains('e-sug')) busy(t, async () => {
      const r = await api(`${B()}/suggest`, { body: { say: $('.e-say', card).value, title: $('.e-title', card).value } });
      const cur = $('.e-trig', card).value.split('\n').filter(Boolean);
      $('.e-trig', card).value = [...cur, ...r.questions.filter((q) => !cur.includes(q))].join('\n');
      if (!r.questions.length) toast('No suggestions. Is an AI key configured?', true);
    });
    if (t.classList.contains('e-del')) {
      if (t.dataset.sure !== '1') { t.dataset.sure = '1'; t.textContent = 'Click again to delete'; return; }
      busy(t, async () => { await api(`${B()}/clips/${id}`, { method: 'DELETE' }); toast('Deleted'); reload(); });
    }
  }

  /* ---------- knowledge ---------- */
  function knowledge() {
    const kb = S.data.kb.filter((k) => !k.source), sites = S.data.sites || [];
    const ago = (t) => { if (!t) return 'never'; const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; };
    const siteRow = (s) => {
      const pages = S.data.kb.filter((k) => k.source === 'site:' + s.id);
      const st = s.status === 'running' ? `<span class="st-processing">Reading the site… ${s.pages} pages so far</span>` : s.status === 'queued' ? '<span class="st-queued">Waiting to start…</span>' : s.status === 'failed' ? `<span class="st-failed">${esc(s.error || 'Failed')}</span>` : `${s.pages} pages learned · updated ${ago(s.last_sync)} · re-read weekly`;
      return `<div class="box" data-sid="${s.id}" style="padding:14px"><div class="row" style="margin:0;justify-content:space-between"><h3>${esc(s.url)}</h3><span class="row" style="margin:0"><button type="button" class="btn ghost sm s-sync" ${s.status === 'running' ? 'disabled' : ''}>Refresh now</button><button type="button" class="btn ghost sm s-del">Remove</button></span></div><p class="meta" style="margin:6px 0 0">${st}</p>${pages.length ? `<details><summary class="meta">Show what it learned</summary>${pages.map((k) => `<p class="meta" style="margin:6px 0 0"><b>${esc(k.title)}</b>: ${esc(k.preview.replace(/^Page: \S+\n?/, ''))}…</p>`).join('')}</details>` : ''}</div>`;
    };
    main.innerHTML = `<h1>Knowledge</h1><p class="lede">Everything the bot may use when no video fits: FAQs, prices, policies, product pages. For each question the most relevant passages are sent to the AI.</p>
      <form class="box" id="siteForm" style="margin-bottom:20px"><h2>Learn from your website</h2><p class="hint">Enter your company's website. The bot reads up to 40 pages (services, about, pricing, contact first), writes a company profile from them, and re-reads the site every week to stay up to date.</p>
        <div class="row" style="flex-wrap:nowrap"><input class="f" id="siteUrl" placeholder="markiverse.com" style="flex:1;margin:0" required><button class="btn red">Learn from website</button></div>
        <div class="list" id="siteList" style="margin-top:14px">${sites.map(siteRow).join('')}</div></form>
      <div class="cols"><div>
        <form class="box" id="kbForm"><h2>Add text</h2>
          <label for="kbTitle">Title</label><input class="f" id="kbTitle" placeholder="Shipping and returns">
          <label for="kbText">Text</label><textarea class="f" id="kbText" style="min-height:200px" required></textarea>
          <div class="row"><button class="btn red">Add</button></div></form>
        <form class="box" id="kbFiles"><h2>Load files</h2><p class="hint">.txt, .md, .csv, .json or saved .html pages, up to 2 MB each.</p>
          <input class="f" type="file" id="kbF" multiple accept=".txt,.md,.csv,.json,.html,.htm"><div class="row"><button class="btn">Load files</button></div></form>
      </div><div><h2>Sources</h2><div class="list" id="kbList">${kb.length ? kb.map((k) => `<div class="box" data-id="${k.id}" style="padding:14px"><div class="row" style="margin:0;justify-content:space-between"><h3>${esc(k.title)}</h3><button type="button" class="btn ghost sm k-del">Remove</button></div><p class="meta" style="margin:6px 0 0">${esc(k.preview)}${k.chars > 200 ? '…' : ''}</p><p class="meta" style="margin:2px 0 0">${k.chars.toLocaleString()} characters</p></div>`).join('') : (sites.length ? '<div class="empty">No other sources yet. Your website pages are listed above.</div>' : '<div class="empty">No knowledge yet.</div>')}</div></div></div>`;
    $('#siteForm').onsubmit = (e) => { e.preventDefault(); busy(e.submitter, async () => { await api(`${B()}/sites`, { body: { url: $('#siteUrl').value } }); toast('Reading your website. This takes a minute or two.'); reload(); }); };
    $('#siteList').onclick = (e) => {
      const box = e.target.closest('[data-sid]'); if (!box) return; const sid = box.dataset.sid;
      if (e.target.classList.contains('s-sync')) busy(e.target, async () => { await api(`${B()}/sites/${sid}/sync`, { body: {} }); toast('Refreshing'); reload(); });
      if (e.target.classList.contains('s-del')) busy(e.target, async () => { await api(`${B()}/sites/${sid}`, { method: 'DELETE' }); toast('Removed'); reload(); });
    };
    if (sites.some((s) => s.status === 'running' || s.status === 'queued')) { clearTimeout(S.siteT); S.siteT = setTimeout(() => { if (S.tab === 'knowledge' && !$('#siteUrl').value) reload(); }, 3000); }
    $('#kbForm').onsubmit = (e) => { e.preventDefault(); busy(e.submitter, async () => { await api(`${B()}/kb`, { body: { title: $('#kbTitle').value, text: $('#kbText').value } }); toast('Added'); reload(); }); };
    $('#kbFiles').onsubmit = (e) => { e.preventDefault(); const fd = new FormData(); for (const f of $('#kbF').files) fd.append('files', f); busy(e.submitter, async () => { const r = await api(`${B()}/kb/files`, { form: fd }); toast(`${r.added} file(s) added`); reload(); }); };
    $('#kbList').onclick = (e) => { if (!e.target.classList.contains('k-del')) return; const id = e.target.closest('[data-id]').dataset.id; busy(e.target, async () => { await api(`${B()}/kb/${id}`, { method: 'DELETE' }); reload(); }); };
  }

  /* ---------- learning ---------- */
  function learning() {
    const L = S.log || { inbox: [], recent: [], stats: {}, top: [] }, s = L.stats || {}, clips = S.data.clips.filter((c) => c.status === 'ready');
    const opts = (sel) => '<option value="">No video, spoken answer</option>' + clips.map((c) => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.title)}</option>`).join('');
    main.innerHTML = `<h1>Learning</h1><p class="lede">Questions the bot was unsure about, or that a visitor marked "Not helpful", land in the inbox. Teach an answer once and it's used from then on. When a visitor marks a played video "Helpful", that wording is added to the video's questions automatically.</p>
      <div class="stats">${[[s.n || 0, 'questions, last 30 days'], [s.n ? Math.round((s.sure / s.n) * 100) + '%' : '–', 'answered confidently'], [s.rated ? Math.round((s.good / s.rated) * 100) + '%' : '–', 'rated helpful'], [s.sessions || 0, 'conversations'], [s.ms ? (s.ms / 1000).toFixed(1) + ' s' : '–', 'average reply time']].map(([b, t]) => `<div><b>${esc(b)}</b><span>${t}</span></div>`).join('')}</div>
      <div class="cols even"><div><h2>Inbox</h2><div class="list inbox" id="inbox">${L.inbox.length ? L.inbox.map((x) => `<div class="box" data-id="${x.id}" data-q="${esc(x.q)}">
          <div class="q">${esc(x.q)}</div><p class="a">Bot said: ${esc(x.a)}</p>${x.rating < 0 ? '<span class="tag red">Not helpful</span>' : '<span class="tag">Unsure</span>'}
          <label>Right answer</label><textarea class="f t-a"></textarea>
          <label>Play this video</label><select class="f t-clip">${opts(x.clip_id)}</select>
          <div class="row"><button type="button" class="btn red sm t-teach">Teach</button>${S.me.claude ? '<button type="button" class="btn ghost sm t-draft">Draft with AI</button>' : ''}<button type="button" class="btn ghost sm t-skip">Dismiss</button></div></div>`).join('') : '<div class="empty">Inbox clear.</div>'}</div></div>
      <div><h2>Taught answers</h2><div class="list" id="taught">${S.data.learned.length ? S.data.learned.slice().reverse().map((l) => `<div class="box" data-id="${l.id}" style="padding:12px"><strong>${esc(l.q)}</strong><p class="meta" style="margin:4px 0">${esc(l.a)}${l.clip_id ? ' · plays ' + esc((clips.find((c) => c.id === l.clip_id) || {}).title || 'a video') : ''}</p><button type="button" class="btn ghost sm l-del">Forget</button></div>`).join('') : '<div class="empty">Nothing taught yet.</div>'}</div>
        <h2 style="margin-top:28px">Most asked</h2>${L.top.length ? `<div class="scroll"><table><thead><tr><th>Question</th><th class="num">Times</th></tr></thead><tbody>${L.top.map((t) => `<tr><td>${esc(t.q)}</td><td class="num">${t.n}</td></tr>`).join('')}</tbody></table></div>` : '<p class="meta">No questions yet.</p>'}
        <h2 style="margin-top:28px">Recent</h2><div class="scroll"><table><thead><tr><th>Question</th><th>Answer</th><th class="num">When</th></tr></thead><tbody>${L.recent.slice(0, 40).map((x) => `<tr><td>${esc(x.q)}</td><td class="meta">${x.clip_title ? 'Video: ' + esc(x.clip_title) + ' · ' : ''}${x.sure ? 'confident' : 'unsure'}${x.rating > 0 ? ' · helpful' : x.rating < 0 ? ' · not helpful' : ''} · ${esc(x.source || '')}</td><td class="num meta">${esc(new Date(x.created_at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}</td></tr>`).join('')}</tbody></table></div>
      </div></div>`;
    $('#inbox').onclick = (e) => {
      const box = e.target.closest('[data-id]'); if (!box) return; const id = +box.dataset.id, t = e.target;
      if (t.classList.contains('t-skip')) busy(t, async () => { await api(`${B()}/log/${id}`, { method: 'PATCH', body: { done: true } }); box.remove(); });
      if (t.classList.contains('t-draft')) busy(t, async () => { const r = await api(`${B()}/draft`, { body: { q: box.dataset.q } }); $('.t-a', box).value = r.text; });
      if (t.classList.contains('t-teach')) busy(t, async () => { await api(`${B()}/learned`, { body: { q: box.dataset.q, a: $('.t-a', box).value, clip_id: $('.t-clip', box).value || null, log_id: id } }); toast('Learned'); reload(); });
    };
    $('#taught').onclick = (e) => { if (!e.target.classList.contains('l-del')) return; const id = e.target.closest('[data-id]').dataset.id; busy(e.target, async () => { await api(`${B()}/learned/${id}`, { method: 'DELETE' }); reload(); }); };
  }

  /* ---------- avatar & voice ---------- */
  async function avatar() {
    const s = S.bot.settings, a = s.avatar, clips = S.data.clips;
    const loop = (r) => clips.find((c) => c.role === r);
    const ready = (c) => c && c.status === 'ready' && c.url;
    const idle = ready(loop('idle')) ? loop('idle') : null, talking = ready(loop('talking')) ? loop('talking') : null;
    const gesture = ready(loop('gesture')) ? loop('gesture') : null; // the talking video with the mouth closed (Kaggle)
    if (!S.voices) S.voices = await api('/voices').catch(() => ({ voices: [], local: [] }));
    const V = S.voices, eleven = S.me.voice, localV = (V.local || []).length > 0;
    const curMode = a.mode === 'video' && !(idle && talking) ? 'video' : a.mode || 'orb';
    // the lip-sync sheet counts only if it was made from the presenter videos that are up now
    const lipsOk = !!(idle && talking && a.videoLips && a.videoLips.sheet && a.videoLips.idle === idle.url && a.videoLips.talking === talking.url);
    let lipsCfg = lipsOk ? { ...a.videoLips, sheet: '/media/' + a.videoLips.sheet } : null;
    // answer videos the mouth shapes can be taken from instead (one made on Kaggle has the most natural mouth and teeth)
    const mouthSrcs = clips.filter((c) => c.role === 'answer' && ready(c) && c.duration >= 8);
    const slot = (role, title, tip) => {
      const c = loop(role), st = !c ? 'Not uploaded yet' : c.status === 'ready' ? `Uploaded · ${Math.round(c.duration)} s` : c.status === 'failed' ? `Failed: ${esc(c.error || '')}` : 'Processing…';
      return `<div class="slot" data-role="${role}" data-cid="${c ? c.id : ''}"><div class="slotprev">${c && c.posterUrl ? `<img src="${esc(c.posterUrl)}" alt="">` : '<span>🎥</span>'}</div>
        <div><b>${title}</b><p class="hint" style="margin:2px 0 6px">${tip}</p><p class="meta ${c && c.status === 'failed' ? 'st-failed' : ''}" style="margin:0 0 6px">${st}</p>
        <label class="btn ghost sm" style="margin:0">${c ? 'Replace video' : 'Upload video'}<input type="file" accept="video/*" hidden class="slotfile"></label><div class="prog" hidden><i></i></div><span class="hint slotmsg"></span></div></div>`;
    };
    main.innerHTML = `<h1>Avatar & voice</h1><p class="lede">How your assistant looks and sounds when it answers. Recorded answer videos still play whenever they fit a question.</p>
      <div class="cols"><div>
        <div class="box"><h2>Look</h2><div class="radio">
          <label><input type="radio" name="mode" value="simli" ${curMode === 'simli' ? 'checked' : ''}><span><strong>Live lip-sync (Simli)</strong> <span class="tag red">Real lip-sync</span><br><span class="hint">A live, realistic face whose lips match every word, streamed live.${S.me.simli ? '' : ' <b>Not available yet.</b>'}</span></span></label>
          <label><input type="radio" name="mode" value="tavus" ${curMode === 'tavus' ? 'checked' : ''}><span><strong>Live face (Tavus)</strong> <span class="tag red">Real lip-sync</span><br><span class="hint">A live, realistic face that speaks each answer in its own voice with matching lips, streamed live.${S.me.tavus ? '' : ' <b>Not available yet.</b>'}</span></span></label>
          <label><input type="radio" name="mode" value="video" ${curMode === 'video' ? 'checked' : ''}><span><strong>Real person (video)</strong> <span class="tag red">Most realistic</span><br><span class="hint">Two short phone videos of someone on your team. The assistant shows the listening video while idle and the talking video while it speaks.</span></span></label>
          <label><input type="radio" name="mode" value="3d" ${curMode === '3d' ? 'checked' : ''}><span><strong>3D character</strong> <span class="tag ink">Lip-sync</span><br><span class="hint">A 3D presenter whose lips move with every answer, plus blinking and head movement. Make a realistic one from a selfie (Avaturn) or a stylised one (VRoid Studio).</span></span></label>
          <label><input type="radio" name="mode" value="orb" ${curMode === 'orb' ? 'checked' : ''}><span><strong>Voice orb</strong><br><span class="hint">A glowing orb in your brand colour that pulses with the voice. Clean and modern, nothing to set up.</span></span></label>
          <label><input type="radio" name="mode" value="photo" ${curMode === 'photo' ? 'checked' : ''}><span><strong>Talking photo</strong><br><span class="hint">One portrait photo; the mouth, eyes and head are animated.</span></span></label>
          <label><input type="radio" name="mode" value="animated" ${curMode === 'animated' ? 'checked' : ''}><span><strong>Illustrated presenter</strong><br><span class="hint">A drawn cartoon presenter.</span></span></label>
        </div>
        <label class="check"><input type="checkbox" id="fullVideo" ${s.fullVideo ? 'checked' : ''}> <span><strong>Video only</strong> on the assistant's own page: just the presenter, no chat beside it. The chat opens when the visitor taps Type a question.</span></label>
        <label class="check"><input type="checkbox" id="subtitles" ${s.subtitles !== false ? 'checked' : ''}> <span><strong>Subtitles</strong>: show the words on the video while the presenter speaks.</span></label>
        <div id="simliBox" ${curMode === 'simli' ? '' : 'hidden'}>
          <label for="simliFace">Face ID</label>
          <input id="simliFace" value="${esc(a.simliFace || '')}" placeholder="Leave empty for the default face" maxlength="64">
          <p class="hint">Each visitor's live session lasts up to 10 minutes and ends after 90 seconds of silence.</p>
        </div>
        <div id="tavusBox" ${curMode === 'tavus' ? '' : 'hidden'}>
          <label for="tavusFace">Face</label>
          <select id="tavusFace"><option value="">Evan (default)</option></select>
          <p class="hint">The preview here shows the orb; open the chat to see the live face. Each visitor's conversation lasts up to 5 minutes.</p>
        </div>
        <div id="videoBox" ${curMode === 'video' ? '' : 'hidden'}>
          <details class="tips" ${idle && talking ? '' : 'open'}><summary>How to record (2 minutes, any phone)</summary><ul>
            <li>Hold the phone <b>upright</b> (portrait), at eye level, about an arm's length away. Head and shoulders in frame.</li>
            <li>Face a window or soft light. Plain, tidy background. Same clothes and spot for both videos.</li>
            <li><b>Listening video, 15 s:</b> look into the camera, relaxed, small smile, an occasional nod. Don't talk.</li>
            <li><b>Talking video, 15–20 s:</b> look into the camera and talk naturally (introduce yourself, explain what you do), with calm, small gestures.</li>
            <li>Start and end each video in the same relaxed pose, so the loop is smooth. Sound doesn't matter: it's muted.</li>
            <li>Use your own face, or someone who agreed to represent the company.</li></ul></details>
          <div class="list" id="slots" style="margin-top:10px">${slot('idle', '1. Listening video', 'Looking at the camera, not talking, small nods.')}${slot('talking', '2. Talking video', 'Looking at the camera, talking naturally.')}</div>
          ${idle && talking ? '' : '<p class="hint">Until both are uploaded, visitors see the voice orb.</p>'}
          ${idle && talking ? `<div class="box" id="lipBox" style="margin-top:12px"><h2>Lip-sync <span class="tag ink">Free</span></h2>
            <p class="hint">Makes the lips match every word: real mouth shapes are taken from your talking video and placed on your talking video, with its real gestures, in time with the voice. It runs here in your browser (about a minute) and works for every answer, instantly.</p>
            <p class="meta" id="lipMsg">${lipsOk ? `On: ${a.videoLips.tiles.length} mouth shapes.${a.videoLips.tp ? ' Gestures from your talking video show while speaking.' : ' Build again to show the gestures from your talking video while speaking.'}` : a.videoLips ? 'Made from older videos. Build it again.' : 'Off: the talking video plays while the assistant speaks.'}</p>
            ${mouthSrcs.length ? `<label style="margin:10px 0 4px">Mouth and teeth from
              <select id="lipSrc"><option value="">Your talking video</option>${mouthSrcs.map((c) => `<option value="${esc(c.url)}"${a.videoLips && a.videoLips.mouths === c.url ? ' selected' : ''}>Answer video: ${esc(c.title)}</option>`).join('')}</select></label>
              <p class="hint">An answer video made on Kaggle has the softest, most natural mouth and teeth. Your gestures still come from the talking video.</p>` : ''}
            <p class="meta">Gestures while speaking: ${gesture ? `your talking video with the mouth closed (made on Kaggle)${a.videoLips && a.videoLips.gesture === gesture.url ? '.' : '. <b>Build again</b> to use it.'}` : 'your talking video. For a cleaner mouth, run the Kaggle notebook: it makes a version with the mouth closed, then build again.'}</p>
            <div class="prog" id="lipProg" hidden><i></i></div>
            <div class="row"><button type="button" class="btn sm" id="lipBuild">${lipsOk ? 'Build again' : 'Sync lips to the voice'}</button>${a.videoLips ? '<button type="button" class="btn ghost sm" id="lipOff">Turn off</button>' : ''}</div>
          </div>` : ''}
        </div>
        <div id="vrmBox" ${curMode === '3d' ? '' : 'hidden'}>
          <details class="tips" ${a.vrm ? '' : 'open'}><summary>Realistic, professional avatar from a selfie (about 10 minutes)</summary><ul>
            <li>Go to <b>avaturn.me</b>, create a free account and make an avatar from a few selfies of the team member who will represent you (with their OK).</li>
            <li>Pick business clothes (blazer or shirt) and a neat hairstyle.</li>
            <li>Export / download it as a <b>.glb</b> file and upload it here. We check that its face can lip-sync.</li>
            <li>Before using it on your website, read Avaturn's terms for business use.</li></ul></details>
          <details class="tips"><summary>Stylised character instead (VRoid Studio, free)</summary><ul>
            <li>Download VRoid Studio from vroid.com/en/studio, design a character and choose <b>Export › Export as VRM</b>.</li>
            <li>Downloaded characters: only use ones whose licence allows business use. It's shown after upload.</li></ul></details>
          <label for="vrmFile">Avatar file <small>.glb or .vrm, up to 60 MB</small></label>
          <input class="f" type="file" id="vrmFile" accept=".glb,.vrm">
          <div class="prog" id="vrmProg" hidden><i></i></div>
          <p class="hint" id="vrmMsg">${a.vrm ? 'Character uploaded.' : 'No character yet. Until you upload one, visitors see the voice orb.'}</p>
        </div>
        <div id="photoBox" ${curMode === 'photo' ? '' : 'hidden'}>
          <label for="phFile">Portrait photo <small>facing the camera, mouth closed, good light, head and shoulders, portrait orientation. Use a photo of yourself or someone who agreed to it.</small></label>
          <input class="f" type="file" id="phFile" accept="image/jpeg,image/png,image/webp">
          <p class="hint" id="phMsg">${a.photo ? (a.face ? 'Photo ready. Face found.' : 'Photo uploaded, but the face points are missing. Click “Find face again”.') : 'No photo yet.'}</p>
          <div class="row" style="margin-top:4px"><button type="button" class="btn ghost sm" id="phRedo" ${a.photo ? '' : 'hidden'}>Find face again</button><button type="button" class="btn ghost sm" id="phManual" ${a.photo ? '' : 'hidden'}>Place points by hand</button></div>
        </div>
        <div id="colorBox" ${curMode === 'animated' ? '' : 'hidden'}><label>Colours</label><div class="colors">${[['skin', 'Skin'], ['hair', 'Hair'], ['shirt', 'Top'], ['bg', 'Background']].map(([k, l]) => `<label>${l}<br><input type="color" id="c-${k}" value="${esc(a[k])}"></label>`).join('')}</div></div>
        </div>
        <div class="box"><h2>Voice</h2>
          <label class="chk" style="margin-top:0!important"><input type="checkbox" id="voiceOn" ${s.voiceOn ? 'checked' : ''}><span>Speak answers out loud</span></label>
          ${eleven ? `<label for="voiceId">Voice</label><select class="f" id="voiceId"><option value="">Default voice</option>${a.voiceId ? `<option value="${esc(a.voiceId)}" selected>Current: ${esc(a.voiceId)}</option>` : ''}${V.voices.filter((v) => v.id !== a.voiceId).map((v) => `<option value="${esc(v.id)}">${esc(v.name)}${v.category === 'cloned' ? ' (cloned)' : ''}</option>`).join('')}</select>
            <div class="row"><button type="button" class="btn ghost sm" id="clone">Clone my voice from my videos</button></div><p class="hint">Only clone your own voice, or a voice you have permission to use.</p>`
          : localV ? `<label for="avGender">The presenter is</label><select class="f" id="avGender"><option value="male" ${a.gender === 'male' ? 'selected' : ''}>A man: male voices only</option><option value="female" ${a.gender === 'female' ? 'selected' : ''}>A woman: female voices only</option><option value="" ${!a.gender ? 'selected' : ''}>Not set: any voice</option></select>
            <label for="localVoice">Voice <small>natural AI voice, made free on your server</small></label><select class="f" id="localVoice"></select><p class="hint">Only voices that match the presenter are offered, here and in every language (Hindi and Hinglish use a matching voice from the visitor's browser). Press Preview to hear it.</p>`
          : '<p class="hint">Using each visitor\'s browser voice.</p>'}
        </div>
        <div class="row"><button class="btn red" id="saveAv">Save avatar & voice</button></div>
      </div><div class="sticky">
        <div class="preview" id="prev"></div>
        <div class="row" style="justify-content:center"><input class="f grow" id="prevText" value="${esc(s.greeting)}" style="max-width:300px"><button type="button" class="btn" id="prevBtn">▶ Preview</button></div>
      </div></div>`;
    const colors = () => Object.fromEntries(['skin', 'hair', 'shirt', 'bg'].map((k) => [k, $('#c-' + k).value]));
    const mode = () => $('input[name=mode]:checked').value;
    let photoUrl = a.photo ? '/media/' + a.photo : null, face = a.face || null, vrmUrl = a.vrm ? '/media/' + a.vrm : null;
    const draw = () => { if (S.preview) S.preview.destroy(); $('#prev').innerHTML = ''; S.preview = window.Avatar.create($('#prev'), { mode: mode(), colors: colors(), accent: s.accent, photo: photoUrl, face, vrm: vrmUrl, idle: idle && { url: idle.url, poster: idle.posterUrl }, talking: talking && { url: talking.url, poster: talking.posterUrl }, videoLips: mode() === 'video' ? lipsCfg : null, simliToken: mode() === 'simli' ? '/api/b/' + encodeURIComponent(S.bot.key) + '/simli' : undefined }); };
    draw();
    $$('input[name=mode]').forEach((r) => (r.onchange = () => { $('#colorBox').hidden = mode() !== 'animated'; $('#photoBox').hidden = mode() !== 'photo'; $('#videoBox').hidden = mode() !== 'video'; $('#vrmBox').hidden = mode() !== '3d'; $('#simliBox').hidden = mode() !== 'simli'; $('#tavusBox').hidden = mode() !== 'tavus'; draw(); }));
    if (S.me.tavus) api('/tavus/faces').then((fs) => { const sel = $('#tavusFace'); if (!sel) return; sel.innerHTML = '<option value="">Evan (default)</option>' + fs.map((f) => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join(''); sel.value = a.tavusFace || ''; }).catch(() => {});
    $('#vrmFile').onchange = () => {
      const f = $('#vrmFile').files[0]; if (!f) return;
      const fd = new FormData(); fd.append('vrm', f);
      uploadXHR(`/api/admin${B()}/avatar-vrm`, fd, $('#vrmProg'), $('#vrmFile'), $('#vrmMsg'), async (r) => {
        r = r || {}; vrmUrl = r.url || vrmUrl;
        const c = String(r.commercial || ''), ok = c === 'corporation' || c === 'Allow', no = c === 'personalNonProfit' || c === 'Disallow';
        const lic = c ? (ok ? ' Licence: business use allowed.' : no ? ' Licence: business use NOT allowed, so pick another character for your website.' : ' Licence: ' + c + ' (check it allows use by a company).') : '';
        const lip = { vrm: '', visemes: ' Lip-sync: yes.', arkit: ' Lip-sync: yes.', none: ' Lip-sync: this file has no face shapes, so only the head will move. Export again with face shapes (ARKit blendshapes or visemes) turned on.' }[r.face] || '';
        $('#vrmMsg').textContent = `Uploaded${r.name ? ' “' + r.name + '”' : ''}${r.author ? ' by ' + r.author : ''}.${lic}${lip} Press Save to use it.`;
        draw();
      });
    };
    // lip-sync: build the mouth sheet here in the browser, then upload it
    if ($('#lipBuild')) $('#lipBuild').onclick = async () => {
      const btn = $('#lipBuild'), msg = $('#lipMsg'), prog = $('#lipProg');
      btn.disabled = true; prog.hidden = false;
      try {
        const src = ($('#lipSrc') && $('#lipSrc').value) || '';
        const { blob, meta, skipped } = await window.LipSheet.build(idle.url, talking.url, (m, f) => { msg.textContent = m; $('i', prog).style.width = Math.round(f * 100) + '%'; }, src || undefined, gesture ? gesture.url : undefined);
        const fd = new FormData(); fd.append('sheet', blob, blob.type === 'image/webp' ? 'lips.webp' : 'lips.png'); fd.append('meta', JSON.stringify(meta));
        const j = await api(`${B()}/avatar-lips`, { method: 'POST', form: fd });
        a.videoLips = { ...meta, sheet: j.sheet.replace(/^\/media\//, '') };
        lipsCfg = { ...meta, sheet: j.sheet };
        toast('Lip-sync is on. Press Preview to hear it.');
        if (mode() !== 'video') $('input[name=mode][value=video]').checked = true;
        draw(); msg.textContent = `On: ${meta.tiles.length} mouth shapes. Gestures from your talking video show while speaking.${skipped ? ` ${skipped} skipped because their lighting didn't match the face.` : ''}`; btn.textContent = 'Build again';
      } catch (e) { msg.textContent = (e && e.message) || 'Something went wrong.'; }
      btn.disabled = false; prog.hidden = true;
    };
    if ($('#lipOff')) $('#lipOff').onclick = () => busy($('#lipOff'), async () => { await api(`${B()}/avatar-lips`, { method: 'DELETE' }); toast('Lip-sync off'); reload(); });
    // the two video slots
    $('#slots').onchange = (e) => {
      if (!e.target.classList.contains('slotfile')) return;
      const box = e.target.closest('.slot'), f = e.target.files[0]; if (!f) return;
      const fd = new FormData(); fd.append('video', f);
      const url = box.dataset.cid ? `/api/admin${B()}/clips/${box.dataset.cid}/video` : `/api/admin${B()}/clips`;
      if (!box.dataset.cid) { fd.append('role', box.dataset.role); fd.append('title', box.dataset.role === 'idle' ? 'Avatar: listening' : 'Avatar: talking'); }
      uploadXHR(url, fd, $('.prog', box), e.target, $('.slotmsg', box), async () => {
        toast('Uploaded. Processing takes a few seconds.');
        if (mode() === 'video' && a.mode !== 'video') await api(B(), { method: 'PATCH', body: { settings: { avatar: { mode: 'video' } } } }).catch(() => {});
        S.tab = 'avatar'; reload();
      });
    };
    if (clips.some((c) => (c.role === 'idle' || c.role === 'talking' || c.role === 'gesture') && (c.status === 'queued' || c.status === 'processing'))) { clearTimeout(S.avT); S.avT = setTimeout(() => { if (S.tab === 'avatar') reload(); }, 3000); }
    const saveFace = async (f) => { face = f; await api(B(), { method: 'PATCH', body: { settings: { avatar: { face: f, ...(f ? { mode: 'photo' } : {}) } } } }); draw(); };
    const detect = async () => {
      $('#phMsg').textContent = 'Finding the face…';
      try { const f = await window.FacePoints.detect(photoUrl); if (!f) { $('#phMsg').textContent = "Couldn't find a face. Try a clearer, front-facing photo, or place the points by hand."; return; } await saveFace(f); $('#phMsg').textContent = 'Face found. Press Preview to hear it talk, then Save.'; }
      catch (e) { $('#phMsg').textContent = 'Face finder could not load (' + e.message + '). Place the points by hand instead.'; }
    };
    $('#phFile').onchange = () => {
      const f = $('#phFile').files[0]; if (!f) return;
      const fd = new FormData(); fd.append('photo', f); $('#phMsg').textContent = 'Uploading…';
      api(`${B()}/avatar-photo`, { form: fd }).then(async (r) => { photoUrl = r.url; face = null; $('#phRedo').hidden = $('#phManual').hidden = false; await detect(); }).catch((e) => { $('#phMsg').textContent = e.message; });
    };
    $('#phRedo').onclick = detect;
    $('#phManual').onclick = () => window.FacePoints.manual(photoUrl, $('#phMsg')).then((f) => f && saveFace(f).then(() => ($('#phMsg').textContent = 'Points saved. Press Preview to check.')));
    $$('.colors input').forEach((i) => (i.oninput = draw));
    $('#prevBtn').onclick = () => busy($('#prevBtn'), async () => {
      if (!eleven && !localV) { S.preview.speakText($('#prevText').value); return; } // free browser voice
      const r = await api(`${B()}/preview-voice`, { body: { text: $('#prevText').value, voiceId: eleven ? $('#voiceId').value : '', localVoice: localV ? $('#localVoice').value : '' } });
      S.preview.speak(r.url, r.alignment);
    });
    // Voice list follows the presenter: male voices for a man, female for a woman.
    const fillVoices = () => {
      const sel = $('#localVoice'); if (!sel) return;
      const g = $('#avGender').value, want = g === 'male' ? /^[ab]m_/ : g === 'female' ? /^[ab]f_/ : /./;
      const prev = sel.value || a.localVoice || V.localDefault, list = V.local.filter((v) => want.test(v.id));
      sel.innerHTML = list.map((v) => `<option value="${esc(v.id)}">${esc(v.name)}</option>`).join('');
      sel.value = list.some((v) => v.id === prev) ? prev : (list[0] && list[0].id) || '';
    };
    if ($('#avGender')) { fillVoices(); $('#avGender').onchange = fillVoices; }
    $('#saveAv').onclick = () => busy($('#saveAv'), async () => {
      const m = mode() === 'photo' && !face ? 'orb' : mode();
      await api(B(), { method: 'PATCH', body: { settings: { voiceOn: $('#voiceOn').checked, fullVideo: $('#fullVideo').checked, subtitles: $('#subtitles').checked, avatar: { mode: m, simliFace: $('#simliFace').value.trim(), tavusFace: $('#tavusFace') ? $('#tavusFace').value : '', ...colors(), ...(eleven ? { voiceId: $('#voiceId').value } : {}), ...(localV ? { localVoice: $('#localVoice').value, gender: $('#avGender').value } : {}) } } } });
      toast(m === 'video' && !(idle && talking) ? 'Saved. Upload both videos to switch on the real-person look.' : 'Saved'); reload();
    });
    if ($('#clone')) $('#clone').onclick = () => busy($('#clone'), async () => { const r = await api(`${B()}/clone-voice`, { body: {} }); toast(`Voice cloned from ${r.seconds} s of audio`); reload(); });
  }

  /* ---------- usage & limits ---------- */
  function usage() {
    const u = S.data.usage, L = u.limits, m = u.month, o = S.bot.overrides || {};
    const meter = (label, v, max, unit) => `<div class="meter"><div class="meta"><span>${label}</span><span>${esc(max)} ${unit} limit</span></div><b>${esc(v)}</b> <span class="meta">${unit}</span><div class="bar"><i class="${pct(v, max) > 85 ? 'hot' : ''}" style="width:${pct(v, max)}%"></i></div></div>`;
    main.innerHTML = `<h1>Usage & limits</h1><p class="lede">Monthly counters reset on the 1st (UTC). When a limit is reached the bot keeps working without it: no voice, so captions only; no voice input, so typing only; at the message limit it shows your contact details.</p>
      <div class="box"><div class="meters">${meter('Messages this month', m.messages, L.messages, '')}${meter('Avatar speech this month', m.voiceMin, L.voiceMinutes, 'min')}${meter('Voice input this month', m.sttMin, L.sttMinutes, 'min')}${meter('Video stored', u.videoMin, L.videoMinutes, 'min')}</div>
      <p class="meta" style="margin-top:14px">AI tokens this month (${S.me.ai || 'off'}): ${m.aiIn.toLocaleString()} in, ${m.aiOut.toLocaleString()} out · ${u.live} visitors chatting now</p></div>
      <form class="box" id="limForm"><h2>Plan and limits</h2>
        <label for="plan">Plan</label><select class="f" id="plan">${Object.entries(S.data.plans).map(([k, p]) => `<option value="${k}" ${k === S.bot.plan ? 'selected' : ''}>${esc(p.label)}: ${p.clipMaxSeconds} s clips, ${p.videoMinutes} video min, ${p.voiceMinutes} voice min/mo, ${p.messages.toLocaleString()} messages/mo</option>`).join('')}</select>
        <p class="hint">Override any limit for this bot only. Leave a box empty to use the plan's value.</p>
        <div class="meters">${[['clipMaxSeconds', 'Longest clip (seconds)'], ['videoMinutes', 'Video stored (minutes)'], ['voiceMinutes', 'Avatar speech per month (minutes)'], ['sttMinutes', 'Voice input per month (minutes)'], ['messages', 'Messages per month']].map(([k, l]) => `<div><label for="lim-${k}">${l}</label><input class="f" type="number" min="0" id="lim-${k}" value="${o[k] ?? ''}" placeholder="${esc(S.data.plans[S.bot.plan][k])}"></div>`).join('')}</div>
        <div class="row"><button class="btn red">Save limits</button></div></form>`;
    $('#limForm').onsubmit = (e) => { e.preventDefault(); const limits = {}; for (const k of ['clipMaxSeconds', 'videoMinutes', 'voiceMinutes', 'sttMinutes', 'messages']) limits[k] = $('#lim-' + k).value; busy(e.submitter, async () => { await api(B(), { method: 'PATCH', body: { plan: $('#plan').value, limits } }); toast('Saved'); reload(); }); };
  }

  /* ---------- install ---------- */
  function install() {
    const origin = location.origin, key = S.bot.key;
    const snippet = `<script src="${origin}/widget.js" data-bot="${key}" async><\/script>`;
    main.innerHTML = `<h1>Install</h1><p class="lede">Paste this before the closing &lt;/body&gt; tag of your website (Webflow: Site settings › Custom code; WordPress: a header/footer code plugin; Shopify: theme.liquid). A floating video bubble appears; visitors need no account.</p>
      <div class="box"><h2>Embed code</h2><pre class="code" id="snip">${esc(snippet)}</pre><div class="row"><button class="btn red" id="copy">Copy code</button><a class="btn ghost" href="/b/${esc(key)}" target="_blank" rel="noopener">Open full-page chat</a></div>
      <p class="hint">Options: <code>data-position="left"</code> puts the bubble on the left; <code>data-label="Talk to us"</code> changes its label. Open it from your own button with <code>VideoChatbot.open()</code>.</p></div>
      <div class="box"><h2>Direct link</h2><p>Share this anywhere, for example in a bio or an email: <a href="${esc(origin)}/b/${esc(key)}" target="_blank" rel="noopener">${esc(origin)}/b/${esc(key)}</a></p></div>`;
    $('#copy').onclick = async () => { try { await navigator.clipboard.writeText(snippet); toast('Copied'); } catch { toast('Select the code and copy it', true); } };
  }

  /* ---------- settings ---------- */
  function settings() {
    const s = S.bot.settings;
    const chk = (id, on, label, hint) => `<label class="chk"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span>${label}${hint ? `<br><span class="hint">${hint}</span>` : ''}</span></label>`;
    main.innerHTML = `<h1>Settings</h1><p class="lede">Who the assistant speaks for, how it greets people, and how visitors reach your team.</p>
      <form id="setForm"><div class="cols even"><div>
        <div class="box"><h2>Business</h2>
          <label for="sCompany">Business name <small>the assistant speaks for this business</small></label><input class="f" id="sCompany" value="${esc(s.company || '')}" placeholder="${esc(S.bot.name)}">
          <label for="sName">Bot name <small>only shown to you</small></label><input class="f" id="sName" value="${esc(S.bot.name)}">
          <label for="sGreet">Greeting</label><input class="f" id="sGreet" value="${esc(s.greeting)}">
          <label for="sTag">Tagline <small>under the name on the full-page chat</small></label><input class="f" id="sTag" value="${esc(s.tagline)}">
          <label for="sPersona">Personality and rules <small>tone, what to recommend, what never to say</small></label><textarea class="f" id="sPersona" style="min-height:120px">${esc(s.persona)}</textarea>
          <label for="sStart">Quick questions <small>one per line, shown as tap-to-ask buttons (up to 6)</small></label><textarea class="f" id="sStart" placeholder="What services do you offer?">${esc((s.starters || []).join('\n'))}</textarea>
          <label for="sLang">Language</label><input class="f" id="sLang" value="${esc(s.language)}" placeholder="auto">
        </div>
      </div><div>
        <div class="box"><h2>Contact & leads</h2><p class="hint">These become one-tap buttons under the chat: Book a call, WhatsApp, Email, Call.</p>
          <label for="sBook">Booking link <small>https://… (Calendly, Google Calendar, your contact page)</small></label><input class="f" id="sBook" value="${esc(s.bookingUrl || '')}" placeholder="https://calendly.com/you">
          <div class="two"><div><label for="sWa">WhatsApp number</label><input class="f" id="sWa" value="${esc(s.whatsapp || '')}" placeholder="+91 98765 43210"></div><div><label for="sPhone">Phone</label><input class="f" id="sPhone" value="${esc(s.phone || '')}"></div></div>
          <label for="sEmail">Email</label><input class="f" id="sEmail" value="${esc(s.email || '')}" placeholder="hello@yourbrand.com">
          <label for="sContact">When unsure, send people to</label><input class="f" id="sContact" value="${esc(s.contact)}" placeholder="hello@yourbrand.com or the Contact page">
          ${chk('sLead', s.leadForm !== false, 'Collect leads', 'Show a “Get a quote” button, and offer a short form when someone asks about pricing or a call.')}
        </div>
        <div class="box"><h2>On your website</h2>
          <label>When someone opens the assistant on a page</label>
          <div class="radio">${[['auto', 'Play a video tour of the page', 'The avatar explains the page and how you help. Visitors can skip it.'], ['ask', 'Offer the tour', 'Shows “Watch the page tour” or “Just ask a question”.'], ['off', 'Just chat', 'No tour. Visitors can still tap “Explain this page”.']].map(([k, t, h]) => `<label><input type="radio" name="tour" value="${k}" ${(s.explainPage === false ? 'off' : s.tour || 'auto') === k ? 'checked' : ''}><span><strong>${t}</strong><br><span class="hint">${h}</span></span></label>`).join('')}</div>
          <div class="row"><label style="margin:0">Accent <input type="color" id="sAcc" value="${esc(s.accent)}"></label><label style="margin:0">Bubble side <select class="f" id="sPos"><option value="right" ${s.position !== 'left' ? 'selected' : ''}>Right</option><option value="left" ${s.position === 'left' ? 'selected' : ''}>Left</option></select></label></div>
        </div>
      </div></div>
      <div class="savebar"><button class="btn red">Save settings</button></div></form>
      <div class="box" style="margin-top:28px"><h2>Delete bot</h2><p class="meta">Removes its videos, knowledge, leads, history and embed code for good.</p><button class="btn ghost" id="delBot">Delete ${esc(S.bot.name)}</button></div>`;
    $('#setForm').onsubmit = (e) => {
      e.preventDefault();
      const tour = $('input[name=tour]:checked').value;
      busy(e.submitter, async () => { await api(B(), { method: 'PATCH', body: { name: $('#sName').value, settings: { company: $('#sCompany').value, greeting: $('#sGreet').value, tagline: $('#sTag').value, persona: $('#sPersona').value, starters: $('#sStart').value, contact: $('#sContact').value, language: $('#sLang').value || 'auto', accent: $('#sAcc').value, position: $('#sPos').value, bookingUrl: $('#sBook').value, whatsapp: $('#sWa').value, phone: $('#sPhone').value, email: $('#sEmail').value, leadForm: $('#sLead').checked, tour, explainPage: tour !== 'off' } } }); toast('Saved'); await boot(); });
    };
    $('#delBot').onclick = (e) => { const t = e.target; if (t.dataset.sure !== '1') { t.dataset.sure = '1'; t.textContent = 'Click again to delete for good'; return; } busy(t, async () => { await api(B(), { method: 'DELETE' }); location.hash = ''; boot(); }); };
  }

  boot().catch((e) => { main.innerHTML = `<p class="pad">${esc(e.message)}</p>`; });
})();
