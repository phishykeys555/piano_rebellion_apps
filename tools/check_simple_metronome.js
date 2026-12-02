#!/usr/bin/env node
/* check_simple_metronome.js v1.0.0 (2026-12-02). Checks for simple-metronome/index.html in headless Chromium.
   Usage:  node tools/check_simple_metronome.js <page url>
     Serve the repo root first (python3 -m http.server 8765) and pass e.g. http://localhost:8765/simple-metronome/index.html
     Works on the beta copy too (the studio-code gate is unlocked the way the apps expect, from shared/brand.js).
   Checks:
     1. Song links set the whole setup: the Blue Rondo link (?pre=bluerondo&bpm=140) loads 9/8 (2+2+2+3), Click, 140, 1st beat Nothing extra,
        Additional None, Same subdivision sound, even when the saved settings hold Hand clap + Shaker + side stick; and opening it does not
        overwrite the saved settings.
     2. The rendered bar of that link accents 8th steps 0, 2, 4, 6 (beat 1 loudest, group starts next, the rest softest).
     3. Explicit link params still win: the Fever Dream link (&first=beep) gets Beep on the one.
     4. A plain visit (no pre) restores every saved setting, extras included.
     5. Older song links keep their meter, subdivision and sound (only the extras reset): waltz, sixeight, shuffle, jazz, rock, click, click8.
     6. A setting changed by hand after a song link loads still saves.
     7. The old 9/8 (3+3+3, compound) is unchanged.
   Exit code 1 when any check fails. */
const { chromium } = require('playwright');
const url = process.argv[2];
if (!url) { console.log('usage: node tools/check_simple_metronome.js <page url>'); process.exit(2) }
const KEY = 'chma-simple-metronome', GATE_KEY = 'chmaGate', GATE_HASH = 'cc4e6ddd43692b4072bc164e645ceea2d471f89b4168fc7b1443e21d127652c2'; // shared/brand.js GATE.hash
const SAVED = { bpm: 96, ts: '4/4', sub: 2, snd: 'drums', vol: 80, first: 'clap', shk: true, xs: true, subS: 'shaker', sw: 0 };
const at = q => url.replace(/[?#].*$/, '') + q;
async function open(b, q, saved) {
  const ctx = await b.newContext(); const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  // seed storage before the app runs (first navigation only, so a reload keeps what the app wrote)
  await p.addInitScript(([K, v, GK, GH]) => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem(GK, GH); if (v) localStorage.setItem(K, v); else localStorage.removeItem(K) }, [KEY, saved ? JSON.stringify(saved) : null, GATE_KEY, GATE_HASH]);
  await p.goto(at(q)); await p.waitForFunction(() => window.__sm, null, { timeout: 15000 });
  return { p, ctx, errs };
}
const UI = () => { const $ = id => document.getElementById(id), s = window.__sm.state(), sel = id => $(id).options[$(id).selectedIndex].textContent;
  return { s, ts: sel('ts'), snd: sel('snd'), first: sel('first'), add: sel('add'), subsnd: sel('subsnd'), bpm: $('bpm').textContent,
    dots: [...$('dots').children].map(d => d.classList.contains('one') ? '1' : d.classList.contains('grp') ? 'G' : '.').join(''),
    stored: JSON.parse(localStorage.getItem('chma-simple-metronome') || 'null') } };
(async () => {
  const b = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); let fail = 0;
  const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++ };
  // 1 + 2. Blue Rondo
  { const { p, ctx, errs } = await open(b, '?pk=1&pre=bluerondo&bpm=140', SAVED); const u = await p.evaluate(UI);
    ok(u.ts === '9/8 (2+2+2+3)' && u.s.ts === '9/8a', 'Blue Rondo: time signature 9/8 (2+2+2+3) (got ' + u.ts + ')');
    ok(u.snd === 'Click', 'Blue Rondo: sound Click (got ' + u.snd + ')');
    ok(u.bpm === '140' && u.s.bpm === 140, 'Blue Rondo: 140 BPM (got ' + u.bpm + ')');
    ok(u.first === 'Nothing extra' && u.s.first === 'none', 'Blue Rondo: 1st beat Nothing extra over a saved Hand clap (got ' + u.first + ')');
    ok(u.add === 'None' && !u.s.shk && !u.s.xs, 'Blue Rondo: Additional sound None over a saved Shaker + side stick (got ' + u.add + ')');
    ok(u.s.subS === 'same' && u.s.sw === 0, 'Blue Rondo: subdivision sound Same, no swing (got ' + u.s.subS + ', sw ' + u.s.sw + ')');
    ok(u.dots === '1.G.G.G..', 'Blue Rondo: dots show groups 12 12 12 123 (got ' + u.dots + ')');
    ok(JSON.stringify(u.stored) === JSON.stringify(SAVED), 'Blue Rondo: opening the link leaves the saved settings alone');
    // the rendered bar: peak level of each 8th step
    await p.click('#go'); await p.waitForFunction(() => window.__sm.state().loop, null, { timeout: 10000 });
    const peaks = await p.evaluate(() => { const L = window.__sm.state().loop, d = L.buf.getChannelData(0), n = 9, w = Math.floor(d.length / n), out = [];
      for (let i = 0; i < n; i++) { let m = 0; for (let j = i * w; j < i * w + Math.floor(w / 2); j++) m = Math.max(m, Math.abs(d[j])); out.push(+m.toFixed(3)) } return out });
    const top = Math.max(...peaks), acc = peaks.map((v, i) => i).filter(i => i > 0 && peaks[i] > Math.min(...peaks) * 1.1);
    ok(peaks[0] === top && JSON.stringify(acc) === '[2,4,6]' && peaks.every(v => v > 0.01), 'Blue Rondo: rendered bar accents 8th steps 0,2,4,6 (peaks ' + peaks.join(' ') + ')');
    ok(Math.abs(await p.evaluate(() => window.__sm.state().loop.len) - 9 * 60 / 140) < 0.01, 'Blue Rondo: one bar = 9 eighths at 140 per minute');
    // 6. a hand change after a song link saves
    await p.selectOption('#first', 'beep'); const st = await p.evaluate(() => JSON.parse(localStorage.getItem('chma-simple-metronome')));
    ok(st && st.first === 'beep' && st.ts === '9/8a', 'Hand change after a song link saves (1st beat Beep stored with the 9/8a setup)');
    ok(!errs.length, 'Blue Rondo: no page errors ' + errs.join('; ')); await ctx.close() }
  // 3. Fever Dream keeps its beep
  { const { p, ctx } = await open(b, '?pk=1&pre=rock&bpm=80&ci=1&tr=1&trg=108&tri=4&trb=4&fe=4&first=beep', SAVED); const u = await p.evaluate(UI);
    ok(u.s.first === 'beep' && u.s.snd === 'drums' && u.s.ts === '4/4' && u.s.bpm === 80 && !u.s.shk && !u.s.xs, 'Fever Dream: Beep on the one, Drum beat, 4/4, 80, no extras (got ' + [u.s.first, u.s.snd, u.s.ts, u.s.bpm, u.s.shk, u.s.xs] + ')');
    await ctx.close() }
  // 4. plain visit restores
  { const { p, ctx } = await open(b, '', SAVED); const u = await p.evaluate(UI), s = u.s;
    ok(s.bpm === 96 && s.ts === '4/4' && s.sub === 2 && s.snd === 'drums' && s.first === 'clap' && s.shk && s.xs && s.subS === 'shaker', 'Plain visit restores the saved settings (got ' + JSON.stringify([s.bpm, s.ts, s.sub, s.snd, s.first, s.shk, s.xs, s.subS]) + ')');
    ok(u.add === 'Shaker + side stick' && u.first === 'Hand clap', 'Plain visit: the menus show Hand clap and Shaker + side stick'); await ctx.close() }
  // 5. older song links: meter, subdivision and sound as before, extras reset
  for (const [pre, ts, sub, snd] of [['waltz', '3/4', 1, 'click'], ['sixeight', '6/8', 1, 'click'], ['shuffle', '4/4', 3, 'drums'], ['jazz', '4/4', 1, 'ride'],
    ['rock', '4/4', 1, 'drums'], ['funk', '4/4', 1, 'drums'], ['click', '4/4', 1, 'click'], ['click8', '4/4', 2, 'click'], ['pop', '4/4', 2, 'drums']]) {
    const { p, ctx } = await open(b, '?pk=1&pre=' + pre + '&bpm=80&ci=1', SAVED); const s = (await p.evaluate(UI)).s;
    ok(s.ts === ts && s.sub === sub && s.snd === snd && s.first === 'none' && !s.shk && !s.xs && s.subS === 'same' && s.bpm === 80,
      'pre=' + pre + ': ' + ts + ', sub ' + sub + ', ' + snd + ', no extras (got ' + [s.ts, s.sub, s.snd, s.first, s.shk, s.xs, s.subS, s.bpm] + ')');
    await ctx.close() }
  // 7. the old 9/8 is unchanged
  { const { p, ctx } = await open(b, '?ts=9/8&bpm=60', null); const u = await p.evaluate(UI);
    ok(u.ts === '9/8' && u.dots === '1..G..G..' && /dotted quarter/.test(await p.textContent('#hint8')), '9/8 (3+3+3) unchanged: compound, groups of three (got ' + u.dots + ')');
    await ctx.close() }
  await b.close(); console.log(fail ? fail + ' check(s) failed' : 'all checks passed'); process.exit(fail ? 1 : 0)
})();
