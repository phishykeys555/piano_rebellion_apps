#!/usr/bin/env node
/* check_bg_pause.js v1.0.0 (2026-12-02). The defined background behaviour of the interactive apps (CLAUDE.md "Background playback"):
   they pause cleanly when the page is hidden (the student can't tap or play along on a hidden page) and resume, or offer to, on return,
   without scoring the try that was cut off.
   Usage:  node tools/check_bg_pause.js <site root url> [--webkit]     e.g. http://localhost:8765/
   Simulates the page going hidden (document.visibilityState + visibilitychange) in a desktop browser; an iPad still has to be tried.
   Checks:
     Rhythm Trainer: a single try, and a practice loop: hidden, the try stops with "Paused"; back, "Start" starts a new try.
     Meter Master:   a run: hidden, the run stops ("Stopped"); back, "Start" starts again.
     Riff Simon Says: a run: hidden, it pauses ("Resume"); back, "Resume" carries on.
     Moonbeam Cartridge Club: a game: hidden, the game pauses (music and sound stop with it); back, a tap resumes, score kept.
     Hanon Speed Trainer (a loop player whose track is already an <audio> element): hidden, the track plays on, looping natively.
   No page errors anywhere. */
const pw = require('playwright');
const argv = process.argv.slice(2), WK = argv.includes('--webkit'), root = (argv.find(a => !a.startsWith('--')) || '').replace(/\/?$/, '/');
if (root === '/') { console.log('usage: node tools/check_bg_pause.js <site root url> [--webkit]'); process.exit(2) }
const GATE_HASH = 'cc4e6ddd43692b4072bc164e645ceea2d471f89b4168fc7b1443e21d127652c2';
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++ };
const wait = ms => new Promise(r => setTimeout(r, ms));
const vis = (p, v) => p.evaluate(v => { window.__vis = v; document.dispatchEvent(new Event('visibilitychange')) }, v);
async function open(b, path) {
  const ctx = await b.newContext(); const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(GH => { localStorage.setItem('chmaGate', GH); window.__vis = 'visible';
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => window.__vis });
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => window.__vis === 'hidden' }) }, GATE_HASH);
  await p.goto(root + path); await wait(2500); return { p, ctx, errs };
}
const txt = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return e ? e.textContent.trim() : null }, sel);
(async () => {
  const b = await (WK ? pw.webkit : pw.chromium).launch(WK ? {} : { args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  console.log('engine: ' + (WK ? 'WebKit ' : 'Chromium ') + b.version());
  // ---- Rhythm Trainer
  { const { p, ctx, errs } = await open(b, 'rhythm-trainer/index.html');
    for (const loop of [false, true]) { const L = loop ? 'practice loop' : 'single try';
      if (loop) await p.evaluate(() => { const c = document.getElementById('loopChip'); if (c.getAttribute('aria-pressed') !== 'true') c.click() });
      await p.evaluate(() => document.getElementById('go').click()); await wait(1500);
      const before = await txt(p, '#msg .v'); await vis(p, 'hidden'); await wait(300);
      const h = { v: await txt(p, '#msg .v'), go: await txt(p, '#go'), dis: await p.evaluate(() => document.getElementById('go').disabled) };
      ok(h.v === 'Paused' && h.go === 'Start' && !h.dis, `Rhythm Trainer, ${L}: hidden, the try stops (was "${before}", now "${h.v}", button "${h.go}")`);
      await vis(p, 'visible'); await wait(200); await p.evaluate(() => document.getElementById('go').click()); await wait(700);
      const a = await txt(p, '#msg .v');
      ok(a !== 'Paused' && a !== 'Loop stopped', `Rhythm Trainer, ${L}: back, "Start" starts a new try ("${a}")`);
      await vis(p, 'hidden'); await wait(200); await vis(p, 'visible') }
    ok(!errs.length, 'Rhythm Trainer: no page errors ' + errs.join(' | ')); await ctx.close() }
  // ---- Meter Master
  { const { p, ctx, errs } = await open(b, 'meter-master/index.html');
    await p.evaluate(() => document.getElementById('goBtn').click()); await wait(2000);
    await vis(p, 'hidden'); await wait(300); const st = await p.evaluate(() => document.body.innerText.includes('The app was in the background'));
    ok(st, 'Meter Master: hidden, the run stops with "The app was in the background…"');
    await vis(p, 'visible'); await p.evaluate(() => document.getElementById('goBtn').click()); await wait(1500);
    const again = await p.evaluate(() => !document.body.innerText.includes('The app was in the background'));
    ok(again, 'Meter Master: back, "Start" starts a new run');
    ok(!errs.length, 'Meter Master: no page errors ' + errs.join(' | ')); await ctx.close() }
  // ---- Riff Simon Says
  { const { p, ctx, errs } = await open(b, 'riff-says/index.html');
    await p.evaluate(() => document.getElementById('goBtn').click());
    await p.waitForFunction(() => document.getElementById('goBtn').textContent.trim() === 'Stop', null, { timeout: 30000 }).catch(() => {}); await wait(1500);
    const r0 = await txt(p, '#goBtn'); await vis(p, 'hidden'); await wait(300); const h = await txt(p, '#goBtn');
    ok(r0 === 'Stop' && h === 'Resume', `Riff Simon Says: hidden, the run pauses (button "${r0}" -> "${h}")`);
    await vis(p, 'visible'); await wait(200); await p.evaluate(() => document.getElementById('goBtn').click()); await wait(800);
    ok((await txt(p, '#goBtn')) === 'Stop', 'Riff Simon Says: back, "Resume" carries on');
    ok(!errs.length, 'Riff Simon Says: no page errors ' + errs.join(' | ')); await ctx.close() }
  // ---- Moonbeam Cartridge Club
  { const { p, ctx, errs } = await open(b, 'arcade/index.html?debug=1');
    await p.waitForFunction(() => window.__A, null, { timeout: 15000 });
    const s0 = await p.evaluate(() => { __A.freeze(true); __A.start(0); return __A.step(60) });
    await vis(p, 'hidden'); const h = await p.evaluate(() => __A.state());
    ok(s0.scene === 'play' && h.paused, `Moonbeam Cartridge Club: hidden, the game pauses (scene ${h.scene}, paused ${h.paused})`);
    await vis(p, 'visible'); const v = await p.evaluate(() => __A.step(5));
    ok(v.paused, 'Moonbeam Cartridge Club: back, it stays paused until the player taps');
    const r = await p.evaluate(() => { __A.step(1, { a: true }); __A.step(1, null); return __A.step(5) });
    ok(!r.paused && r.scene === 'play' && r.score === h.score, `Moonbeam Cartridge Club: a tap resumes the same game (score ${h.score} -> ${r.score})`);
    ok(!errs.length, 'Moonbeam Cartridge Club: no page errors ' + errs.join(' | ')); await ctx.close() }
  // ---- Hanon Speed Trainer (a loop player, here because it needs no hand-over: its track is already an <audio> element)
  { const { p, ctx, errs } = await open(b, 'hanon-player/index.html');
    await p.evaluate(() => { document.getElementById('loop').click(); document.getElementById('play').click() }); await wait(2500);
    const t0 = await p.evaluate(() => window.__hanon ? __hanon().currentTime : null);
    await vis(p, 'hidden'); await wait(1500); const h = await p.evaluate(() => { const a = window.__hanon && __hanon(); return a && { paused: a.paused, loop: a.loop, t: a.currentTime, ms: navigator.mediaSession && navigator.mediaSession.playbackState } });
    ok(h && !h.paused && h.loop && h.t > t0, `Hanon Speed Trainer: hidden, the track plays on (paused ${h && h.paused}, native loop ${h && h.loop}, ${t0 && t0.toFixed(2)} -> ${h && h.t.toFixed(2)} s, Media Session ${h && h.ms})`);
    await vis(p, 'visible'); ok(!errs.length, 'Hanon Speed Trainer: no page errors ' + errs.join(' | ')); await ctx.close() }
  await b.close(); console.log(fail ? fail + ' check(s) failed' : 'all checks passed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
