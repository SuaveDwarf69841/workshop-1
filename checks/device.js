// A pretend phone or computer with its own empty copy of the app, opened in a browser with nothing real behind it:
// the only things it can reach are the app's own file and the pretend sync server.
const { ADDRESS } = require('./server');

const PHONE = 'https://appassets.androidplatform.net/assets/index.html'; // the address the Android app uses
const COMPUTER = 'https://workshop.checks.example/index.html';

/* Runs inside the page before the app starts: sets the clock, and on a phone stands in for the Android side. */
function pretend({ offset, phone }) {
  const Real = Date, now = () => Real.now() + offset;
  window.Date = new Proxy(Real, {
    construct: (t, a) => (a.length ? new Real(...a) : new Real(now())),
    apply: () => new Real(now()).toString(),
    get: (t, k) => (k === 'now' ? now : Reflect.get(t, k)),
  });
  if (!phone) return;
  const answers = {}, d = (window.phone = { files: {}, charges: [], square: '' });
  let file = null;
  window.AndroidBridge = {
    haptic() {},
    fontScale: () => '1',
    canBiometric: () => 'no',
    sharedInfo: () => '',
    remindersAllowed: () => 'no',
    remindersPermission: () => 'no',
    remindersSet: () => 'ok',
    openLink: () => 'ok',
    httpPost(id, url, body) {
      fetch(url, { method: 'POST', body })
        .then(async r => { answers[id] = await r.text(); window.httpDone(id, r.status); })
        .catch(e => { answers[id] = 'UnknownHostException: ' + e.message; window.httpDone(id, -1); });
    },
    httpTake: (id, from, n) => (answers[id] || '').slice(from, from + n),
    httpForget(id) { delete answers[id]; },
    fileStart(name) { file = { name, parts: [] }; return 'ok'; },
    fileAppend(b64) { file.parts.push(Uint8Array.from(atob(b64), c => c.charCodeAt(0))); return 'ok'; },
    fileFinish(mime, target) {
      const all = new Uint8Array(file.parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of file.parts) { all.set(p, at); at += p.length; }
      d.files[file.name] = new TextDecoder().decode(all);
      return target === 'auto' || target === 'drive' ? 'Downloads/Workshop/Automatic backups' : 'Downloads/Workshop';
    },
    squareCharge(app, cents, note, meta) { d.charges.push({ app, cents, meta }); return 'ok'; },
    squareTakeResult() { const r = d.square; d.square = ''; return r; },
  };
}

/* The app keeps its workings private. This adds one line to the copy under test, so the checks can look inside. */
exports.openUp = html => {
  const start = html.indexOf('<script>\n{\n'), end = html.indexOf('\n}\n</script>', start);
  if (start < 0 || end < 0) throw new Error("Couldn't find the app's main script in index.html. If its layout has changed, update openUp in checks/device.js to match.");
  return html.slice(0, end) + '\nwindow.checkApp=x=>eval(x);' + html.slice(end);
};

exports.Device = class {
  static async open(browser, { html, server, offset, computer = false, settings = {}, before = null, fresh = false }) {
    const d = new this();
    d.server = server;
    d.url = computer ? COMPUTER : PHONE;
    d.errors = [];
    d.asked = []; // the browser's own OK/Cancel questions, all answered OK
    d.context = await browser.newContext({
      viewport: computer ? { width: 1280, height: 800 } : { width: 390, height: 844 },
      timezoneId: 'Australia/Perth', locale: 'en-AU', serviceWorkers: 'block', reducedMotion: 'reduce', acceptDownloads: true,
    });
    await d.context.route('**/*', route => d.serve(route, html));
    await d.context.addInitScript(pretend, { offset, phone: !computer });
    const p = (d.page = await d.context.newPage());
    p.setDefaultTimeout(10000);
    p.on('pageerror', e => d.errors.push(e.message));
    p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) d.errors.push(m.text()); });
    p.on('dialog', x => { d.asked.push(x.message()); x.accept(); });
    if (before) {
      // put something in the app's storage before it first opens
      await p.goto(new URL('blank.html', d.url).href);
      await p.evaluate(before.fn, before.arg);
    }
    await d.start();
    if (!fresh) {
      await d.app(async s => {
        await putSettings({ name: 'Test Studio', gstReg: true, gstAsk: 1, demoOffer: false, motion: false, mascot: false, ...s });
      }, settings);
    }
    return d;
  }

  serve(route, html) {
    const q = route.request(), u = new URL(q.url());
    if (u.href.startsWith(ADDRESS)) {
      if (this.server.offline || this.offline) return route.abort('internetdisconnected');
      return route.fulfill({ contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(this.server.answer(q.postData() || '')) });
    }
    if (u.origin === new URL(this.url).origin) {
      const name = u.pathname.split('/').pop();
      if (name === 'index.html') return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
      if (name === 'blank.html') return route.fulfill({ contentType: 'text/html', body: '' });
      if (name === 'sync-server.txt') return route.fulfill({ contentType: 'text/plain', body: ADDRESS + '\n' }); // never the real address
      return route.fulfill({ status: 404, body: '' });
    }
    return route.abort(); // fonts, PDF tools and anything else outside
  }

  async start() {
    await this.page.goto(this.url);
    try {
      await this.page.waitForFunction(() => window.checkApp && window.checkApp('recsReady&&PDB.ok'));
    } catch (e) {
      throw new Error("The app didn't open" + (this.errors.length ? ': ' + this.errors.join('; ') : ''));
    }
    // the What's new notice opens by itself a moment later and would cover what's being checked
    await this.app(() => { wnDone = true; localStorage.setItem(SEENK, CHANGES[0].v); });
  }

  /* closes the app and opens it again, as if it was swiped away */
  async reopen() {
    await this.page.goto('about:blank');
    await this.start();
  }

  /* runs a function inside the app, where it can use the app's own functions and records */
  app(fn, arg) {
    return this.page.evaluate(([code, a]) => window.checkApp('(' + code + ')')(a), [fn.toString(), arg]);
  }

  /* waits until something is true inside the app */
  async until(what, fn, arg) {
    try {
      await this.page.waitForFunction(([code, a]) => window.checkApp('(' + code + ')')(a), [fn.toString(), arg], { polling: 50 });
    } catch (e) {
      throw new Error('Waited, but this never happened: ' + what);
    }
  }

  tap(where) { return this.page.locator(where).first().click(); }
  fill(name, value) { return this.page.locator(`#dform [name=${name}]`).fill(String(value)); }
  text(where) { return this.page.locator(where).first().innerText(); }
  go(screen) { return this.app(h => { if (dlg.open) dlg.close(); location.hash = h; }, screen).then(() => this.until('the ' + screen + ' screen opens', h => location.hash === '#' + h && !!document.querySelector('main section.on'), screen)); }

  /* waits for a window to close. The app hears about it a moment after it goes, and tidies up then, so give it that moment */
  async closed(what) {
    await this.until(what + ' closes after saving', () => !dlg.open);
    await this.app(() => new Promise(done => setTimeout(done, 50)));
  }

  /* opens the More details part of a form */
  async more() { if (await this.page.locator('#fmBox').isHidden()) await this.tap('#fmBtn'); }

  qty(id) { return this.app(i => byId('stock', i).qty, id); }

  async sync() {
    await this.until('the last sync finishes', () => !syncBusy);
    await this.app(() => syncNow());
    await this.until('photos arrive', () => !syncBusy && !phBusy && !syncGet.length);
  }

  /* every record, photo and shared setting on this device, in a fixed order so two devices can be compared */
  everything() {
    return this.app(async () => {
      const tidy = v => (Array.isArray(v) ? v.map(tidy) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => [k, tidy(v[k])])) : v);
      const out = {};
      for (const c of Object.keys(S)) if (Array.isArray(S[c])) for (const r of S[c]) out[c + ' ' + r.id] = JSON.stringify(tidy(c === 'photos' ? { ...r, data: '' } : r));
      for (const p of await PDB.all()) out['picture ' + p.id] = p.data;
      const { _k, _u, devs, ...s } = syncSharedSettings();
      for (const k in s) out['setting ' + k] = JSON.stringify(tidy(s[k]));
      return out;
    });
  }

  close() { return this.context.close(); }
};
