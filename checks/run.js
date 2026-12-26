// Runs every check on index.html and stops the build if one fails.
//   node run.js                    all checks
//   node run.js refund             only checks with "refund" in the name
//   node run.js --app other.html   check a different copy of the app
const fs = require('fs'), os = require('os'), path = require('path');
const { Device, openUp } = require('./device');
const { SyncServer } = require('./server');

const args = process.argv.slice(2);
const at = args.indexOf('--app');
const appFile = path.resolve(at >= 0 ? args.splice(at, 2)[1] : path.join(__dirname, '..', 'index.html'));
const only = args.join(' ').toLowerCase();
const NOW = '2026-12-02T10:00:00+08:00'; // a fixed day, so the checks give the same answer all year round
const LIMIT = 45000;

const AREAS = { Opening: './opening', Sales: './sales', Stock: './stock', Consignment: './consign', Receipts: './receipts', 'Car trips': './trips', Sync: './sync', Backups: './backups' };

async function browser() {
  let pw;
  try { pw = require('playwright-core'); } catch (e) { pw = require('playwright'); }
  // nothing may reach the internet, even if a check forgets to stand in for something
  const opts = { args: ['--host-resolver-rules=MAP * ~NOTFOUND'] };
  if (process.env.CHROME) return pw.chromium.launch({ ...opts, executablePath: process.env.CHROME });
  try { return await pw.chromium.launch({ ...opts, channel: 'chrome' }); } catch (e) { return pw.chromium.launch({ ...opts, ...(fs.existsSync('/opt/pw-browsers/chromium') ? { executablePath: '/opt/pw-browsers/chromium' } : {}) }); }
}

const show = v => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s && s.length > 400 ? s.slice(0, 400) + '…' : String(s); };

/* the browser's error messages, in plainer words */
const plain = m => {
  const el = /Timeout \d+ms exceeded/.test(m) && m.match(/waiting for (?:locator\((['"])(.+?)\1\)|(.+))/);
  return el ? `Couldn't find or tap ${el[2] || el[3]} on the screen` : m.split('\n')[0].replace(/^page\.\w+: /, 'The app hit an error: ').trim();
};

/* what each check is given to work with */
function tools(b, html) {
  const server = new SyncServer(), devices = [], offset = Date.parse(NOW) - Date.now(); // every device keeps the same time
  const open = async o => { const d = await Device.open(b, { html, server, offset, ...o }); devices.push(d); return d; };
  return {
    server, devices,
    phone: (o = {}) => open(o),
    computer: (o = {}) => open({ ...o, computer: true }),
    same(what, got, want) { if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${what}: expected ${show(want)}, got ${show(got)}`); },
    yes(what, ok) { if (!ok) throw new Error('Not true: ' + what); },
    /* compares everything two devices hold, and names what's different */
    sameRecords(what, got, want) {
      const diff = [...new Set([...Object.keys(got), ...Object.keys(want)])].filter(k => got[k] !== want[k]);
      if (diff.length) throw new Error(`${what}: ${diff.length} of ${Object.keys(want).length} differ. ` + diff.slice(0, 3).map(k => `${k}: expected ${show(want[k] ?? 'nothing').slice(0, 220)}, got ${show(got[k] ?? 'nothing').slice(0, 220)}`).join(' | '));
    },
  };
}

(async () => {
  const t0 = Date.now(), html = openUp(fs.readFileSync(appFile, 'utf8')), list = [];
  for (const [area, file] of Object.entries(AREAS)) for (const [name, fn] of Object.entries(require(file))) if (!only || (area + ' ' + name).toLowerCase().includes(only)) list.push({ area, name, fn });
  if (!list.length) throw new Error('No check matches "' + only + '"');
  const b = await browser(), queue = [...list];
  // if the app won't open at all, say so once instead of failing every check slowly
  const first = tools(b, html);
  try { await first.phone(); } catch (e) { await b.close(); throw new Error(plain(e.message)); }
  await first.devices[0].close();

  const one = async c => {
    const t = tools(b, html), s = Date.now();
    let timer;
    try {
      await Promise.race([c.fn(t), new Promise((_, no) => { timer = setTimeout(() => no(new Error('Took too long')), LIMIT); })]);
      const errs = t.devices.flatMap(d => d.errors);
      if (errs.length) throw new Error('The app reported an error: ' + [...new Set(errs)].slice(0, 3).join(' | '));
    } catch (e) {
      const errs = t.devices.flatMap(d => d.errors);
      c.fail = plain(e.message) + (errs.length && !e.message.includes(errs[0]) ? ' (the app also reported: ' + [...new Set(errs)].slice(0, 2).join(' | ') + ')' : '');
      c.where = (e.stack || '').split('\n').find(l => l.includes(__dirname) && !/run\.js|device\.js/.test(l))?.trim() || '';
    }
    clearTimeout(timer);
    c.ms = Date.now() - s;
    await Promise.all(t.devices.map(d => d.close().catch(() => {})));
  };
  await Promise.all(Array.from({ length: Math.min(4, Math.max(2, os.cpus().length)) }, async () => { while (queue.length) await one(queue.shift()); }));
  // GitHub's machines are sometimes slow enough to trip a check up, so one that failed gets a second go by itself.
  // A real fault fails both times. One that passes the second time is still mentioned below. More than three is no accident.
  const again = list.filter(c => c.fail);
  for (const c of again.length > 3 ? [] : again) {
    const first = c.fail;
    c.fail = '';
    await one(c);
    if (!c.fail) c.shaky = first;
  }
  await b.close();

  const bad = list.filter(c => c.fail), out = [];
  for (const area of Object.keys(AREAS)) {
    const mine = list.filter(c => c.area === area);
    if (!mine.length) continue;
    out.push('', '### ' + area, '');
    for (const c of mine) out.push(`- ${c.fail ? '❌' : '✅'} ${c.name}${c.fail ? `\n  - **${c.fail.replace(/\n/g, ' ')}**` : c.shaky ? `\n  - Passed on the second try. The first time: ${c.shaky.replace(/\n/g, ' ')}` : ''}`);
  }
  const head = bad.length ? `${bad.length} of ${list.length} checks failed, so no new version was built` : (list.length === 1 ? 'The 1 check passed' : `All ${list.length} checks passed`);
  console.log(out.join('\n').replace(/### |\*\*/g, '') + `\n\n${head} (${((Date.now() - t0) / 1000).toFixed(1)} seconds)`);
  for (const c of bad) {
    if (c.where) console.log(`${c.name}: ${c.where}`);
    if (process.env.GITHUB_ACTIONS) console.log(`::error title=${c.area} check failed::${(c.name + ': ' + c.fail).replace(/%/g, '%25').replace(/\r?\n/g, '%0A')}`);
  }
  if (process.env.GITHUB_ACTIONS) for (const c of list.filter(c => c.shaky)) console.log(`::warning title=${c.area} check needed a second try::${(c.name + ': ' + c.shaky).replace(/%/g, '%25').replace(/\r?\n/g, '%0A')}`);
  if (process.env.CHECK_TIMES) list.sort((x, y) => y.ms - x.ms).forEach(c => console.log(String(c.ms).padStart(6), c.name));
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## ${head}\n${out.join('\n')}\n`);
  process.exit(bad.length ? 1 : 0);
})().catch(e => {
  console.log(`The checks stopped, so no new version was built. ${e.message}`);
  if (process.env.GITHUB_ACTIONS) console.log(`::error title=The checks stopped::${String(e.message).replace(/\r?\n/g, '%0A')}`);
  process.exit(1);
});
