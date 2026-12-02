#!/usr/bin/env node
/* check_rhythm_trainer.js v1.0.0 (2026-12-02). Offline checks for rhythm-trainer/index.html, run in headless Chromium through the app's
   own generator (the window.__rt test hook: nothing is heard or drawn).
   Usage:  node tools/check_rhythm_trainer.js <page url> [--seeds N]
     Serve the repo root first (python3 -m http.server 8765) and pass e.g. http://localhost:8765/rhythm-trainer/index.html
   Checks (owner report 2026-12-02: a Level 1 challenge showed 8th notes in Round 3):
     1. Level 1 "Quarters & halves", Single tries: N seeded random bars per simple meter (2/4, 3/4, 4/4) hold nothing shorter than a quarter.
     2. Level 1, Challenge rounds 1-3: for N seeds (pools rebuilt per seed), with holds graded on and off, every rhythm the round can deal
        comes from Level 1 and holds nothing shorter than a quarter.
     3. Every level, every meter: Challenge rounds 1-3 deal only that level's own rhythms (fewer seeds).
   Not asserted, by design: rounds 4, 5 and the bonus bring in the next level (announced on the round screen), and 6/8 Level 1
   ("Dotted quarters") uses the quarter-eighth figure, the basic 6/8 beat.
   Exit code 1 when any check fails. */
const { chromium } = require('playwright');
const args = process.argv.slice(2), si = args.indexOf('--seeds'), N = si >= 0 ? +args[si + 1] : 500, url = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--seeds');
if (!url) { console.log('usage: node tools/check_rhythm_trainer.js <page url> [--seeds N]'); process.exit(2) }
(async () => { const b = await chromium.launch(); let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++ };
  const p = await b.newPage(); p.on('pageerror', e => console.log('  page error: ' + e.message));
  await p.addInitScript(() => { try { localStorage.setItem('chmaGate', '1') } catch (e) {} });
  await p.goto(url); await p.waitForFunction(() => window.__rt && window.__rt.reset, null, { timeout: 15000 });
  const SIMPLE = ['2/4', '3/4', '4/4'];
  // 1. Single tries
  const r1 = await p.evaluate(([N, M]) => { const bad = []; let n = 0; for (const m of M) for (let i = 0; i < N; i++) { const x = __rt.make('1', m); n++;
    for (const e of x.ev) if (e.d < 4) bad.push(m + ' ' + x.ev.map(e => e.d + (e.r ? 'r' : '')).join(' ')) } return { n, bad } }, [N, SIMPLE]);
  ok(!r1.bad.length, `L1 Single tries: ${r1.n} bars (2/4, 3/4, 4/4), ${r1.bad.length} with a value shorter than a quarter` + (r1.bad.length ? '\n   ' + [...new Set(r1.bad)].slice(0, 8).join('\n   ') : ''));
  // 2. Level 1 challenge rounds 1-3, N seeds
  const r2 = await p.evaluate(([N, M]) => { const bad = [], R = Math.random; let n = 0;
    for (let seed = 1; seed <= N; seed++) { let s = seed * 7919 % 2147483647; Math.random = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646 };
      __rt.reset(); for (const h of [true, false]) { __rt.holds(h); for (const m of M) { const pool = __rt.pool('1', m), lv1 = new Map(pool.map(x => [x.r, x]));
        for (let r = 1; r <= 3; r++) for (const d of __rt.deck(r, '1', m, 12)) { n++; if (d.lv !== '1') bad.push(`seed ${seed} ${m} round ${r} holds ${h ? 'on' : 'off'}: a Level ${d.lv} rhythm`) } } } }
    Math.random = R; __rt.reset(); __rt.holds(true); return { n, bad } }, [N, SIMPLE]);
  ok(!r2.bad.length, `L1 Challenge rounds 1-3: ${N} seeds x holds on/off x 2/4, 3/4, 4/4: ${r2.n} rhythms dealt, ${r2.bad.length} from another level` + (r2.bad.length ? '\n   ' + [...new Set(r2.bad)].slice(0, 8).join('\n   ') : ''));
  // the rounds deal whole bars from the level's pool, so check the values of every bar in the L1 pools too
  const r2b = await p.evaluate(([N, M]) => { const bad = []; for (let seed = 1; seed <= Math.min(N, 50); seed++) { __rt.reset(); for (const m of M) for (const x of __rt.pool('1', m)) for (const e of x.ev) if (e[0] < 4) bad.push(m + ' ' + x.r) } __rt.reset(); return bad }, [N, SIMPLE]);
  ok(!r2b.length, `L1 pools (what Challenge rounds 1-3 deal from): ${r2b.length} bars with a value shorter than a quarter`);
  // 3. every level stays in its own level for rounds 1-3
  const r3 = await p.evaluate(() => { const bad = []; const LV = ['1', '2', '3', '4', '5', '6', '7', '9', '8'];
    for (let seed = 1; seed <= 10; seed++) { __rt.reset(); for (const m of ['2/4', '3/4', '4/4', '6/8']) for (const lv of LV) for (let r = 1; r <= 3; r++) for (let k = 0; k < 3; k++)
      for (const d of __rt.deck(r, lv, m, 12)) if (d.lv !== lv) bad.push(`${m} level id ${lv} round ${r}: level id ${d.lv}`) } __rt.reset(); return bad });
  ok(!r3.length, `every level, every meter: Challenge rounds 1-3 deal only that level's rhythms (${r3.length} strays)` + (r3.length ? '\n   ' + [...new Set(r3)].slice(0, 8).join('\n   ') : ''));
  await b.close(); console.log(fail ? fail + ' check(s) failed' : 'all checks passed'); process.exit(fail ? 1 : 0) })();
