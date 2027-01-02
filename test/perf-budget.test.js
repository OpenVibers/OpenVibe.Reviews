'use strict';
// Size budgets for openvibe.reviews' home page (roadmap WS-T task 1, openvibe-shared/perf-budget): the
// server as it runs (a fresh database), measured without a browser. Budgets sit a little above today's
// measurement; raising one is a decision to state in the commit.
//   node test/perf-budget.test.js
const assert = require('assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { measure, check, format } = require('openvibe-shared/perf-budget');

const BUDGETS = {
    htmlRawKB: 59, // 59 openvibe-shared v4.531.0 (2026-12-26: measured 58.8, raised by pin-bump from 58); 58 openvibe-shared v4.528.0 (2026-12-26: measured 57.6, raised by pin-bump from 57.5); 57.5 openvibe-shared v4.492.0 (2026-12-23: measured 57.4, raised by pin-bump from 56.5); 56.5 openvibe-shared v4.479.0 (2026-12-21: measured 56.1, raised by pin-bump from 53.5); 53.5 2026-12-17: measured 53.1 with the RSS and Atom feed <link> tags in the home head (Task U; openvibe-shared 4.461.0); was 53 openvibe-shared v4.422.0 (2026-12-13: measured 53, raised by pin-bump from 50); 50 openvibe-shared v4.405.0 (2026-12-11: measured 49.9, raised by pin-bump from 49); 49 openvibe-shared v4.391.0 (2026-12-10: measured 49, raised by pin-bump from 48.5); 48.5 openvibe-shared v4.342.0 (2026-11-28: measured 48.2, raised by pin-bump from 48); 48 openvibe-shared v4.336.0 (2026-11-21: measured 48, raised by pin-bump from 47.5); 47.5 openvibe-shared v4.285.0 (2026-11-16: measured 47.3, raised by pin-bump from 47); 47 openvibe-shared v4.249.0 (2026-11-14: measured 46.7, raised by pin-bump from 46); 46: measured 45.6 with openvibe-shared 4.190.0 (2026-11-10: the site name's dropdown, the footer's online strip, the balances pill); 44.2: measured 42.2 with openvibe-shared 4.161.0, plus room for 4.162.0–4.163.0, 2026-11-09
    htmlBrotliKB: 12, // 12 openvibe-shared v4.492.0 (2026-12-23: measured 11.6, raised by pin-bump from 11.5); 11.5 openvibe-shared v4.479.0 (2026-12-21: measured 11.4, raised by pin-bump from 11); 11 openvibe-shared v4.422.0 (2026-12-13: measured 11, raised by pin-bump from 10.5); 10.5: measured 10.2 with openvibe-shared 4.190.0 (2026-11-10: the site name's dropdown, the footer's online strip, the balances pill); 9.2 with the short home (2026-10-30: the records' pick block and the fold's scripts); 8.0 (2026-10-22 the richer front page); 6.6 (5.9, 4.6 before the showcase)
    jsFiles: 7, // 7 openvibe-shared v4.583.0 (2026-12-30: measured 7, raised by pin-bump from 6); 6 openvibe-shared v4.576.0 (2026-12-29: measured 6, raised by pin-bump from 5); 5 (theme-loader, web-runtime, navbar, footer, boost: openvibe-shared/shell adds web-runtime)
    jsRawKB: 394.5, // 2026-11-10: openvibe-shared 4.197.0 (the menu's row of places, the You tab's row, the Sign in mark, the tooltip); 393: measured 392.5 with openvibe-shared 4.190.0 (2026-11-10: the site name's dropdown, the footer's online strip, the balances pill); 376.4: measured 376.3 KB raw with openvibe-shared 4.186.0 (2026-11-10: the mark's Working and Thinking states, the Dock and the menu as one sheet, bare controls styled by the loader); 375.1: measured 367.1 with openvibe-shared 4.161.0, plus room for 4.162.0–4.163.0, 2026-11-09
    jsBrotliKB: 94, // 94: measured 93.7 KB brotli with openvibe-shared 4.190.0 (2026-11-10: the site name's dropdown, the footer's online strip, the balances pill); 89.8: measured 89.7 KB brotli with openvibe-shared 4.186.0 (2026-11-10: the mark's Working and Thinking states, the Dock and the menu as one sheet, bare controls styled by the loader); 89.5: measured 87.5 with openvibe-shared 4.163.0, plus room for 4.162.0–4.163.0, 2026-11-09
    cssFiles: 5, // 5 openvibe-shared v4.576.0 (2026-12-29: measured 5, raised by pin-bump from 3); 3 openvibe-shared v4.547.0 (2026-12-27: measured 3, raised by pin-bump from 2); 2 (reviews.css, openvibe-shared showcase.css)
    cssRawKB: 117, // 117 openvibe-shared v4.604.0 (2027-01-02: measured 116.6, raised by pin-bump from 116.5); 116.5 openvibe-shared v4.600.0 (2027-01-01: measured 116.1, raised by pin-bump from 115.5); 115.5 openvibe-shared v4.583.0 (2026-12-30: measured 115.2, raised by pin-bump from 115); 115 openvibe-shared v4.576.0 (2026-12-29: measured 114.9, raised by pin-bump from 106); 106 openvibe-shared v4.561.0 (2026-12-28: measured 105.7, raised by pin-bump from 105.5); 105.5 openvibe-shared v4.559.0 (2026-12-28: measured 105.5, raised by pin-bump from 104); 104 openvibe-shared v4.549.0 (2026-12-27: measured 103.5, footer.css +1.0 KB for the three-row phone status strip and kit.css +0.3 KB, raised by pin-bump from 103); 103 openvibe-shared v4.547.0 (2026-12-27: measured 102.7, raised by pin-bump from 76.5); 76.5 views on every card (2026-12-26: measured 76.1, the count's muted colour, its dot and the score card's kind-and-views group, raised from 76); 76 openvibe-shared v4.518.0 (2026-12-25: measured 75.8, raised by pin-bump from 75.5); 75.5 openvibe-shared v4.515.0 (2026-12-24: measured 75.5, raised by pin-bump from 75); 75 plan 86 (2026-12-22: measured 74.7, the "How this score was worked out" disclosure's open/closed cue, 44 px touch target and focus ring, ~0.9 KB raw, raised from 74); 74 UI notes 1216 (2026-12-16: measured 73.6 with softer warning badge rule, raised from 73.5); 73.5 openvibe-shared v4.439.0 (2026-12-15: measured 73.1, raised by pin-bump from 73); 73 the review form 44 px on touch (2026-12-09: measured 72.9, UI note #429); 72.5 review stars (2026-12-08: measured 71.9, the rating's star chips and the one-row search); 71 no-text-arrows-1123 (2026-11-23: measured 70.6, the breadcrumbs' drawn chevron); 70 openvibe-shared v4.291.0 (2026-11-17: measured 69.9, raised by pin-bump from 63); 63 openvibe-shared v4.284.0 (2026-11-16: measured 62.6, raised by pin-bump from 62.5); 62.5 openvibe-shared v4.256.0 (2026-11-14: measured 62.2, raised by pin-bump from 61); 61 openvibe-shared v4.248.0 (2026-11-14: measured 60.9, raised by pin-bump from 58.5); 58.5 openvibe-shared v4.228.0 (2026-11-12: measured 58.5, raised by pin-bump from 54.6); 54.6: measured 49.6 with openvibe-shared 4.161.0, plus room for 4.162.0–4.163.0, 2026-11-09
    cssBrotliKB: 22, // 22 openvibe-shared v4.583.0 (2026-12-30: measured 21.6, raised by pin-bump from 21.5); 21.5 openvibe-shared v4.576.0 (2026-12-29: measured 21.5, raised by pin-bump from 19.5); 19.5 openvibe-shared v4.554.0 (2026-12-27: measured 19.1, raised by pin-bump from 19); 19 openvibe-shared v4.547.0 (2026-12-27: measured 18.9, raised by pin-bump from 14); 14 openvibe-shared v4.476.0 (2026-12-20: measured 13.6, raised by pin-bump from 13.5); 13.5 review stars (2026-12-08: measured 13.1); 13 openvibe-shared v4.291.0 (2026-11-17: measured 12.7, raised by pin-bump from 11.5); 11.5 openvibe-shared v4.248.0 (2026-11-14: measured 11.2, raised by pin-bump from 11); 10.2 with the phone folds as card rows (2026-11-03); 9.9 with the short home (2026-10-30: the pick block's and the fold's own rules); 9.1 with openvibe-shared 4.48.0 (the site switcher on the mark, the menu's Start tab and quick tools; Kit's touch hit areas and the phone navbar fix, 4.44-4.47.3); 8.8 with 10 touch targets (2026-10-29: the site bar, the search, the questions and three lone links); 8.6 the home's fold and phone list rules (2026-10-29); 6.7 with Shared 4.13.0; raised from 8 for openvibe-shared v4.39.0 (+1.5 KB raw of kit/room/showcase CSS); measured 8.2
    externalFiles: 1,   // 0
};

const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

(async () => {
    // A database of its own (not the shared dev PGlite in data/pglite, and not whatever the caller's
    // DATABASE_URL names), so the measurement is the server on a fresh database and the run leaves nothing.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ov-budget-'));
    const pgliteDir = path.join(dir, 'pglite');
    const port = await freePort();
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
        cwd: path.join(__dirname, '..'),
        env: {
            ...process.env, PORT: String(port), HOST: '127.0.0.1', NODE_ENV: 'test',
            DATABASE_URL: '', DATABASE_DIRECT_URL: '', VALKEY_URL: '', REVIEWS_PGLITE_DIR: pgliteDir,
        },
        stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-2000); });
    const base = `http://127.0.0.1:${port}`;
    try {
        let up = false;
        for (let i = 0; i < 150 && !up; i++) {
            up = await fetch(`${base}/api/health`).then((r) => r.ok).catch(() => false);
            if (!up) await new Promise((r) => setTimeout(r, 100));
        }
        assert.ok(up, `the server did not start:\n${stderr}`);
        assert.ok(fs.existsSync(pgliteDir), 'the server did not use the isolated database (REVIEWS_PGLITE_DIR)');
        const m = await measure({ base });
        const over = check(m, BUDGETS);
        assert.deepStrictEqual(over, [], format(m, over));
        console.log(format(m));
        console.log('perf budget: all checks passed');
    } finally {
        child.kill();
        fs.rmSync(dir, { recursive: true, force: true });
    }
})().catch((err) => { console.error(err); process.exitCode = 1; });
