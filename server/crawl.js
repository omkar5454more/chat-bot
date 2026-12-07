// Reads a company website so the bot can learn from it: sitemap first, then links, same site only.
const dns = require('dns').promises;
const net = require('net');

const MAX_PAGES = Math.max(1, +process.env.CRAWL_MAX_PAGES || 40);
const UA = 'VideoChatbotBot/1.0 (+learns this site for its owner\'s chat assistant)';
const SKIP = /\.(jpe?g|png|gif|webp|svg|ico|pdf|zip|rar|mp4|mov|webm|mp3|wav|css|js|json|xml|txt|woff2?|ttf|eot|docx?|xlsx?|pptx?)$/i;

function normalizeSite(input) {
  let s = String(input || '').trim();
  if (!s) throw new Error('Enter your website address, for example markiverse.com');
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  const u = new URL(s);
  if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.')) throw new Error('That doesn\'t look like a website address.');
  u.hash = ''; u.search = '';
  return u;
}
const bare = (h) => h.toLowerCase().replace(/^www\./, '');

// Never fetch this server's own network: only public addresses (unless explicitly allowed for local testing).
function privateIp(ip) {
  if (net.isIPv6(ip)) { const v = ip.toLowerCase(); if (v.startsWith('::ffff:')) return privateIp(v.slice(7)); return v === '::1' || v === '::' || /^f[cd]/.test(v) || /^fe[89ab]/.test(v); }
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}
async function assertPublic(host) {
  if (process.env.ALLOW_PRIVATE_CRAWL === '1') return;
  const addrs = await dns.lookup(host, { all: true }).catch(() => { throw new Error(`Couldn't find ${host}. Check the address.`); });
  if (!addrs.length || addrs.some((a) => privateIp(a.address))) throw new Error('That address points to a private network, so it can\'t be read.');
}

async function get(url, { html = true } = {}) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 15000);
  try {
    let u = new URL(url), res;
    for (let hop = 0; hop < 5; hop++) { // follow redirects ourselves, checking each host
      await assertPublic(u.hostname);
      res = await fetch(u, { redirect: 'manual', signal: ctl.signal, headers: { 'User-Agent': UA, Accept: html ? 'text/html,application/xhtml+xml' : '*/*' } });
      if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { u = new URL(res.headers.get('location'), u); continue; }
      break;
    }
    if (!res.ok) return null;
    const type = res.headers.get('content-type') || '';
    if (html && !/html/i.test(type)) return null;
    const text = (await res.text()).slice(0, 3_000_000);
    return { url: u.href, text };
  } catch { return null; } finally { clearTimeout(t); }
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', copy: '©', reg: '®', trade: '™', rupee: '₹', inr: '₹' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()] ?? m);

function extract(html) {
  const title = decode((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [, ''])[1]).replace(/\s+/g, ' ').trim();
  const desc = decode((html.match(/<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)/i) || html.match(/<meta[^>]+content=["']([^"']*)["'][^>]*name=["']description["']/i) || [, ''])[1]).trim();
  let body = html.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<head\b[\s\S]*?<\/head>/i, ' ')
    .replace(/<(script|style|noscript|svg|template|iframe|canvas|form|select)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(nav|header|footer)\b[\s\S]*?<\/\1>/gi, (m) => (m.length < 6000 ? ' ' : m)); // drop menus, keep huge "header" wrappers
  body = body.replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/td|\/th|\/dt|\/dd)\b[^>]*>/gi, '\n').replace(/<h[1-6]\b[^>]*>/gi, '\n').replace(/<li\b[^>]*>/gi, '\n• ').replace(/<[^>]+>/g, ' ');
  const lines = decode(body).split('\n').map((l) => l.replace(/[ \t ]+/g, ' ').trim()).filter((l) => l && l !== '•');
  return { title, desc, lines };
}

function links(html, base, host) {
  const out = new Set();
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)/gi)) {
    try {
      const u = new URL(decode(m[1]), base); u.hash = '';
      if (!/^https?:$/.test(u.protocol) || bare(u.hostname) !== host || SKIP.test(u.pathname)) continue;
      if (/[?&](replytocom|share|add-to-cart|orderby|filter)/i.test(u.search) || /\/(wp-admin|wp-login|cart|checkout|my-account|login|signin|tag|author|feed)\b/i.test(u.pathname)) continue;
      u.search = ''; out.add(u.href.replace(/\/$/, '') || u.href);
    } catch {}
  }
  return [...out];
}

async function robots(origin) {
  const r = await get(origin + '/robots.txt', { html: false });
  const dis = [], sitemaps = [];
  if (!r) return { allowed: () => true, sitemaps };
  let mine = false;
  for (const raw of r.text.split('\n')) {
    const line = raw.replace(/#.*/, '').trim(); const [k, ...v] = line.split(':'); const val = v.join(':').trim();
    if (/^user-agent$/i.test(k)) mine = val === '*';
    else if (/^disallow$/i.test(k) && mine && val) dis.push(val);
    else if (/^sitemap$/i.test(k) && val) sitemaps.push(val);
  }
  return { allowed: (u) => !dis.some((d) => new URL(u).pathname.startsWith(d.replace(/\*.*$/, ''))), sitemaps };
}

async function sitemapUrls(origin, extra, host) {
  const seen = new Set(), urls = [];
  const queue = [...extra, origin + '/sitemap.xml', origin + '/sitemap_index.xml'];
  for (let i = 0; i < queue.length && i < 12 && urls.length < MAX_PAGES * 3; i++) {
    if (seen.has(queue[i])) continue; seen.add(queue[i]);
    const r = await get(queue[i], { html: false }); if (!r || !/<(urlset|sitemapindex)/i.test(r.text)) continue;
    for (const m of r.text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
      const loc = decode(m[1]);
      try { const u = new URL(loc); if (bare(u.hostname) !== host) continue; if (/\.xml$/i.test(u.pathname)) queue.push(u.href); else if (!SKIP.test(u.pathname)) urls.push(u.href); } catch {}
    }
  }
  return urls;
}

// Short paths first, and pages that usually describe the company before blog posts.
const rank = (u) => { const p = new URL(u).pathname.toLowerCase(); return (/(about|service|pricing|price|plan|contact|team|work|portfolio|case|client|faq|what-we|who-we|industr|solution|product)/.test(p) ? 0 : 10) + (/(blog|news|post|20\d\d|category|page\/\d)/.test(p) ? 20 : 0) + p.split('/').filter(Boolean).length; };

async function crawlSite(input, onProgress = () => {}) {
  const start = normalizeSite(input);
  await assertPublic(start.hostname);
  const host = bare(start.hostname);
  const home = await get(start.href);
  if (!home) throw new Error(`Couldn't open ${start.href}. Check the address and that the site is online.`);
  const origin = new URL(home.url).origin;
  const rb = await robots(origin);
  const fromMap = await sitemapUrls(origin, rb.sitemaps, host);
  const queue = [home.url, ...fromMap.sort((a, b) => rank(a) - rank(b))], seen = new Set(), pages = [];
  const pending = new Map([[home.url, home]]);
  while (queue.length && pages.length < MAX_PAGES) {
    const batch = [];
    while (queue.length && batch.length < 4) { const u = queue.shift().replace(/\/$/, ''); if (seen.has(u) || !rb.allowed(u)) continue; seen.add(u); batch.push(u); }
    const got = await Promise.all(batch.map((u) => pending.get(u) || pending.get(u + '/') || get(u)));
    for (const r of got) {
      if (!r || pages.length >= MAX_PAGES) continue;
      const { title, desc, lines } = extract(r.text);
      pages.push({ url: r.url, title, desc, lines });
      if (!fromMap.length || pages.length < 3) queue.push(...links(r.text, r.url, host).filter((u) => !seen.has(u)).sort((a, b) => rank(a) - rank(b)));
    }
    onProgress(pages.length);
  }
  // Lines on most pages are menus and footers: keep them once (on the first page) and drop them elsewhere.
  const count = new Map();
  for (const p of pages) for (const l of new Set(p.lines)) count.set(l, (count.get(l) || 0) + 1);
  const common = (l) => pages.length >= 4 && count.get(l) > pages.length * 0.5;
  return pages.map((p, i) => {
    const body = p.lines.filter((l) => i === 0 || !common(l)).join('\n');
    return { url: p.url, title: p.title || new URL(p.url).pathname, text: [p.desc, body].filter(Boolean).join('\n').slice(0, 60000) };
  }).filter((p) => p.text.length > 80);
}

module.exports = { crawlSite, normalizeSite };
