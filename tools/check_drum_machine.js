#!/usr/bin/env node
/* check_drum_machine.js v1.0.0 (2026-12-01). Offline checks for drum-machine/index.html, run in headless Chromium through the app's own engine
   (prSim + barStart: nothing is heard, every bar is computed exactly as Play would).
   Usage:  node tools/check_drum_machine.js <page url> [--clav <baseline page url>]
     Serve the repo root first (python3 -m http.server 8765) and pass e.g. http://localhost:8765/drum-machine/index.html
   Checks:
     1. Loop chords: a looped section plays every chord the user typed, in order, bar after bar (Dm7 Em7 in loops of 1, 2 and 4 bars,
        Normal, Double and Half time; the 2-bar Half-time loop is the case that held Dm7 forever before 2026-12-01.1).
     2. Song mode: with "Play the whole song" on, sections play left to right with their own chords.
     3. Diatonic: every chord of every modal preset (7 modes x 12 keys) and every style starter stays inside the parent major key
        (presets labeled blues, and the Blues shuffle style, are the labeled exceptions).
     4. --clav: Clav parts are identical to the baseline page (32 cases, seeded random), the locked clav regression.
   Exit code 1 when any check fails. */
const { chromium } = require('playwright');
const args = process.argv.slice(2), url = args.find(a => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--clav'), ci = args.indexOf('--clav'), base = ci >= 0 ? args[ci + 1] : null;
if (!url) { console.log('usage: node tools/check_drum_machine.js <page url> [--clav <baseline page url>]'); process.exit(2) }
const SEED = () => { let s = 12345; Math.random = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646 } };
async function page(b, u) { const p = await b.newPage(); await p.addInitScript(SEED); p.on('pageerror', e => console.log('  page error: ' + e.message)); await p.goto(u); await p.waitForTimeout(2500); return p }
// chord per half bar for N bars of a song (offline)
const RUN = ([song, bars]) => { const $ = id => document.getElementById(id); $('song').value = JSON.stringify(song); songGet(); const out = [];
  prSim(() => { for (let b = 0; b < bars; b++) { barN = b; pos = 0; barStart(); out.push(chordNow.label + (halfAt ? ' ' + chordB.label : '')) } }, 'keys'); return out.join(' | ') };
(async () => { const b = await chromium.launch(); let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++ };
  const p = await page(b, url);
  // 1. loops
  const sec = (bars, sp, c) => ({ t: 'intro', n: '', b: bars, p: 'custom', c: c || 'Dm7 Em7', sp, g: 'light' });
  for (const [bars, sp, want] of [[2, 1, 'Dm7 | Em7'], [1, 1, 'Dm7 | Em7'], [4, 1, 'Dm7 | Em7'], [2, 2, 'Dm7 | Dm7 | Em7 | Em7'], [4, 2, 'Dm7 | Dm7 | Em7 | Em7'], [1, 2, 'Dm7 | Dm7 | Em7 | Em7'], [2, 0.5, 'Dm7 Em7'], [1, 0.5, 'Dm7 Em7']]) {
    const song = { s: [sec(bars, sp), { t: 'verse', n: '', b: 8, p: 'custom', c: 'Imaj7 vi7 ii7 V7', sp: 1, g: 'main' }], lp: 0, m: 'bossa' };
    const got = await p.evaluate(RUN, [song, 16]), exp = Array(16).fill(want).join(' | ').split(' | ').slice(0, 16).join(' | ');
    ok(got === exp, `loop ${bars} bar${bars > 1 ? 's' : ''}, ${sp === 0.5 ? 'double time' : sp === 2 ? 'half time' : 'normal'}: ${got.split(' | ').slice(0, 8).join(' ')}`) }
  // an older setup that says nothing about loop or song (lp -1, no w) loops its first section
  { const got = await p.evaluate(RUN, [{ s: [sec(2, 1), { t: 'verse', n: '', b: 8, p: 'custom', c: 'Imaj7 vi7 ii7 V7', sp: 1, g: 'main' }], lp: -1, m: 'bossa' }, 8]);
    ok(got === 'Dm7 | Em7 | Dm7 | Em7 | Dm7 | Em7 | Dm7 | Em7', 'older setup (lp -1) loops the first section: ' + got.replace(/ \| /g, ' ')) }
  // 2. song mode
  { const got = await p.evaluate(RUN, [{ s: [sec(2, 1), { t: 'verse', n: '', b: 4, p: 'custom', c: 'Am7 Bm7', sp: 1, g: 'main' }], lp: -1, w: 1, m: 'bossa' }, 8]);
    ok(got === 'Dm7 | Em7 | Am7 | Bm7 | Am7 | Bm7 | Dm7 | Em7', 'whole song plays left to right: ' + got.replace(/ \| /g, ' ')) }
  // 3. diatonic
  const d = await p.evaluate(() => { const $ = id => document.getElementById(id), MAJ7 = [0, 2, 4, 5, 7, 9, 11], bad = []; let n = 0;
    const chk = (where, txt) => { const kp = keyPc(), par = new Set(MAJ7.map(x => (x + kp) % 12)); for (const c of parseProg(txt)) { n++; const out = chordPcs(c).ct.filter(x => !par.has(x)); if (out.length) bad.push(where + ': ' + c.label) } };
    const k0 = $('key').value, m0 = $('md').value;
    for (const k of [...$('key').options].map(o => o.value)) { $('key').value = k; for (const md of MODELIST) { $('md').value = md; for (const it of progsFor(md)) if (it.fl !== 'blues') chk(k + ' ' + md + ' "' + it.nm + '"', it.v) } }
    $('md').value = 'auto'; $('key').value = 'C'; const src = [...document.scripts].map(s => s.textContent).join('\n'), m = src.match(/const STY=\[([\s\S]*?)\]\];/), rows = (0, eval)('[' + m[1] + ']]');
    for (const r of rows) { if (r[0] === 'Blues shuffle' || r[0] === 'Just a click') continue; for (const t of [r[3], r[4]]) if (t) chk('style ' + r[0], t) }
    $('key').value = k0; $('md').value = m0; return { n, bad } });
  ok(!d.bad.length, `diatonic: ${d.n} chords of the modal presets (12 keys) and style starters, ${d.bad.length} outside the parent major key` + (d.bad.length ? '\n   ' + [...new Set(d.bad)].slice(0, 12).join('\n   ') : ''));
  await p.close();
  // 4. clav
  if (base) { const G = ['funk', 'motown', 'rock', 'jazz', 'bossa', 'shuffle', 'onedrop', 'pop'], C = [];
    for (const g of G) for (const [kp, prog, key] of [['rhodes_clav', 'I V vi IV', 'C'], ['clav_rhodes', 'ii7 V9', 'E'], ['clav_organ', 'I7 IV7', 'G'], ['clav_rhodes', 'Dm7 Em7', 'A']]) C.push({ g, kp, prog, key });
    const cap = async (u, c) => { const q = await page(b, u); const r = await q.evaluate(c => { const $ = id => document.getElementById(id), set = (id, v) => { const e = $(id); if (e.type === 'checkbox') e.checked = v; else e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })) };
      $('song').value = ''; set('pre', c.g); set('kon', true); set('kpair', c.kp); set('key', c.key); set('prog', 'custom'); set('cprog', c.prog); const ev = [];
      prSim(() => { for (let b = 0; b < 32; b++) { barN = b; pos = 0; barStart(); ev.push(JSON.stringify(keysEv)) } }, 'keys'); return ev.join('|') }, c); await q.close(); return r };
    let same = 0; for (const c of C) { const x = await cap(base, c), y = await cap(url, c); if (x === y && x.length > 40) same++; else console.log('   clav differs: ' + JSON.stringify(c)) }
    ok(same === C.length, `clav regression: ${same} of ${C.length} identical to the baseline`) }
  await b.close(); console.log(fail ? fail + ' check(s) failed' : 'all checks passed'); process.exit(fail ? 1 : 0) })();
