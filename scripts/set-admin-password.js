// Sets a new admin password, typed privately here (it is never shown or saved anywhere except as a hash).
// Updates this laptop's database and, when the Turso lines exist in .env (even commented out), the live one too.
// Run:  node scripts/set-admin-password.js
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { DatabaseSync } = require('node:sqlite');
const U = require('../server/util');

const root = path.join(__dirname, '..');
const env = {};
for (const l of fs.readFileSync(path.join(root, '.env'), 'utf8').split(/\r?\n/)) {
  const m = l.match(/^#?\s*([A-Z_]+)=(.*)$/);
  if (m) env[m[1]] = m[2].trim().replace(/^['"]|['"]$/g, '');
}

// Reads a line without echoing it (shows * per character).
function ask(q, hidden) {
  return new Promise((done) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = (s) => { rl.output.write(s.includes(q) ? s : s.replace(/[^\r\n]/g, '*')); };
    rl.question(q, (a) => { rl.close(); if (hidden) process.stdout.write('\n'); done(a); });
  });
}

(async () => {
  const local = new DatabaseSync(path.join(env.DATA_DIR || path.join(root, 'data'), 'app.db'));
  const admins = local.prepare('SELECT id, email FROM admins').all();
  if (!admins.length) { console.log('No admin account yet: open the admin page to create one.'); return; }
  console.log('Admin account(s): ' + admins.map((a) => a.email).join(', '));
  const email = (admins.length === 1 ? admins[0].email : (await ask('Email to reset: ')).trim().toLowerCase());
  if (!admins.some((a) => a.email === email)) { console.log('No admin with that email.'); return; }
  const pw = await ask('New password (at least 10 characters): ', true);
  if (pw.length < 10) { console.log('Too short. Nothing changed.'); return; }
  if ((await ask('Type it again: ', true)) !== pw) { console.log('The two did not match. Nothing changed.'); return; }
  const hash = U.hashPassword(pw);

  local.prepare('UPDATE admins SET pass=? WHERE email=?').run(hash, email);
  console.log('✓ Laptop admin password updated.');

  if (env.TURSO_DATABASE_URL && env.TURSO_AUTH_TOKEN) {
    const Libsql = require('libsql');
    const tmp = path.join(root, '.turso-check');
    fs.mkdirSync(tmp, { recursive: true });
    const r = new Libsql(path.join(tmp, 'pw.db'), { syncUrl: env.TURSO_DATABASE_URL, authToken: env.TURSO_AUTH_TOKEN });
    r.sync();
    const n = r.prepare('UPDATE admins SET pass=? WHERE email=?').run(hash, email).changes;
    r.sync();
    r.close();
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(n ? '✓ Live site (Vercel) admin password updated.' : '! The live site has no admin with that email.');
  } else {
    console.log('(No Turso lines in .env: only the laptop was updated.)');
  }
})().catch((e) => { console.error('Failed:', e.message); process.exitCode = 1; });
