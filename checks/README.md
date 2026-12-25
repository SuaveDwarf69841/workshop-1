# Automatic checks

Before GitHub builds a new version of Workshop, it opens the new `index.html` in a browser and tests it. If a check fails, the build stops and no new version is published. The version already under Releases stays as it is.

It adds about half a minute to a build. Everything uses made-up records and a pretend sync server, and the browser can't reach the internet, so the checks never touch the real server or anyone's records.

## What's checked

- **Opening** (`opening.js`): every screen opens, and records saved by an earlier version are still there after an update.
- **Sales** (`sales.js`): totals, GST, profit, stock, refunds, Market mode, New sale, Square payments, reports and BAS figures.
- **Stock** (`stock.js`): adding, buying more, making jewellery, job materials, the 30 June count, and changes made just as the app is closed.
- **Consignment** (`consign.js`): a shop's report checked against what's at the shop, the same report added twice, pieces sent back, and deleting a shop's sale.
- **Receipts** (`receipts.js`): items, prices and totals read from a receipt's text, however the amounts are written, and Alibaba's invoices.
- **Car trips** (`trips.js`): the start, destination and distance of a trip, return trips counted twice, trips logged before there was a start and destination, and what the accountant's PDF and spreadsheet show.
- **Sync** (`sync.js`): a phone and a computer sharing records, both selling the same piece, working with no signal, and photos that arrive late.
- **Backups** (`backups.js`): the phone's weekly backup and the downloaded one, restored onto an empty device and compared record by record.

What they can't check: the real sync server, the real Square app, the camera, turning a picture into text, and the Android side of the app (`make-android.sh`). Try those on a phone.

## When a check fails

Open the failed run under **Actions**. The summary names the check, what it expected and what it got.

- If the app is wrong, fix the app.
- If the app was changed on purpose, update the check to match, and say why in the pull request.
- If the summary says a check passed on the second try, the build went ahead. If the same check keeps doing it, something is only going wrong some of the time and is worth a look.
- Don't remove or skip a check just to get a build through.

A push that only changes this folder doesn't build a new version. To build one after fixing a check, use **Actions → Build Workshop app → Run workflow**.

## Running them yourself

Run them before opening a pull request, because GitHub only runs them once a change is on `main`. That keeps the build minutes down.

    cd checks
    npm ci --ignore-scripts
    node run.js                          # everything
    node run.js refund                   # only checks with "refund" in the name
    node run.js --app ../other.html      # a different copy of the app

They use Google Chrome if it's installed, or the browser named in `CHROME`.

## Adding a check

Each file is a list of `'what should be true': async t => { … }`. `t.phone()` and `t.computer()` open an empty copy of the app, `device.app(() => …)` runs code inside it, and `t.same(what, got, expected)` compares. The date in the app is always 2 December 2026. Work out expected figures by hand instead of copying what the app shows, and use made-up names and numbers, because this folder may be public.
