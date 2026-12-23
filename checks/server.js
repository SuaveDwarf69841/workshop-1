// A pretend sync server, kept in memory. It answers the same requests as the real one, so the checks
// can sync made-up devices without ever contacting the server that holds the businesses' records.
// It was written from what the app sends and expects, so it can't show a fault in the real server itself.

exports.ADDRESS = 'https://sync.checks.example';

exports.SyncServer = class {
  constructor() {
    this.accounts = new Map();
    this.offline = false; // true: every request fails, like a phone with no signal
    this.received = []; // everything sent here, exactly as it arrived
  }

  account(id, token) {
    let a = this.accounts.get(id);
    if (!a) this.accounts.set(id, (a = { token, seq: 0, recs: new Map(), photos: new Map() }));
    if (a.token !== token) throw new Error('wrong passphrase');
    return a;
  }

  answer(body) {
    this.received.push(body);
    try {
      return { ok: true, ...this.handle(JSON.parse(body)) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  handle(q) {
    if (q.op === 'hello') return { started: this.accounts.has(q.acct) };
    const a = this.account(q.acct, q.token);
    const store = r => a.recs.set(r.k, { ...r, seq: ++a.seq });
    if (q.op === 'push') {
      const back = [];
      for (const r of q.changes) {
        const have = a.recs.get(r.k);
        if (have && have.u > r.u && !q.force) back.push(have); // a newer copy is here already: send it back
        else store(r);
      }
      return { back };
    }
    if (q.op === 'pull') {
      const page = 200; // small enough that the made-up business needs more than one page
      const all = [...a.recs.values()].filter(r => r.seq > (q.after ?? q.since ?? 0)).sort((x, y) => x.seq - y.seq);
      const recs = all.slice(0, page);
      return { recs, seq: a.seq, more: all.length > page, next: recs.length ? recs[recs.length - 1].seq : null };
    }
    if (q.op === 'replace') {
      const keep = new Set(q.keep);
      for (const k of [...a.recs.keys()]) if (!keep.has(k)) a.recs.delete(k);
      return {};
    }
    if (q.op === 'putPhoto') {
      a.photos.set(q.id, q.x);
      return {};
    }
    if (q.op === 'getPhoto') {
      if (!a.photos.has(q.id)) throw new Error('missing');
      return { x: a.photos.get(q.id) };
    }
    throw new Error('unknown request ' + q.op);
  }
};
