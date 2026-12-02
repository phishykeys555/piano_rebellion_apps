#!/usr/bin/env node
/* check_bgaudio_drum.js v1.1.0 (2026-12-02). Checks Modal Metronome's background-playback hand-over (drum-machine/index.html, shared/bgaudio.js).
   Usage:  node tools/check_bgaudio_drum.js <page url> [--webkit]
     Serve the repo root first and pass e.g. http://localhost:8765/drum-machine/index.html (the beta copy works too; the gate is unlocked).
   What it CAN'T do: a desktop browser never suspends a hidden page's audio the way iPad/iPhone Safari does; this only simulates the page
   going hidden (document.visibilityState + visibilitychange). Real background behaviour has to be tried on an iPad.
   Checks (default groove, 100 BPM, no count-in, then 140 BPM with the bass and keys on):
     1. Hidden: the <audio loop> element plays the last whole bars the band played (a whole number of bars: the progression's passes, or 8/4/2/1),
        Web Audio is muted, and the element starts at the bar position the scheduler had reached.
     2. The WAV is the tapped output: not silent, exactly N bars long.
     3. Back: the scheduler restarts on the element's next bar line (element bar phase at that moment, in ms), the element stops there,
        the volume comes back. 2nd time hidden: the learned start-up lag puts the element on the beat.
     4. Stop while hidden stops the element. No page errors.
   v1.1.0 (2026-12-02, shared/bgaudio.js v1.1.0): the hand-over checks above run on the iOS branch (window.__bgForce = 'ios', the test hook);
   a desktop block checks the real desktop branch: hidden, Web Audio keeps playing and nothing hands over; if the audio engine then stalls
   (the test suspends it), the hand-over follows; visible again, Web Audio is back. */
const pw = require('playwright');
const argv = process.argv.slice(2), WK = argv.includes('--webkit'), url = argv.find(a => !a.startsWith('--'));
if (!url) { console.log('usage: node tools/check_bgaudio_drum.js <page url> [--webkit]'); process.exit(2) }
const GATE_KEY = 'chmaGate', GATE_HASH = 'cc4e6ddd43692b4072bc164e645ceea2d471f89b4168fc7b1443e21d127652c2';
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++ };
const wait = ms => new Promise(r => setTimeout(r, ms));
const HIDE = () => new Promise(res => { window.__vis = 'hidden'; document.dispatchEvent(new Event('visibilitychange'));
  const t0 = performance.now(); let c0 = null; const t = setInterval(() => { const b = window.__mmBg(); if (!b.on || !b.el) { if (performance.now() - t0 > 3000) { clearInterval(t); res(b) } return }
    const ct = b.el.currentTime; if (c0 === null) c0 = ct; if ((ct !== c0 && performance.now() - t0 > 300) || performance.now() - t0 > 3000) { clearInterval(t); const P = b.w.N * b.w.bl, wa = ((b.now - b.w.t0) % P + P) % P;
      res({ on: b.on, paused: b.el.paused, loop: b.el.loop, gain: b.gain, dur: b.el.duration, N: b.w.N, bl: b.w.bl, pb: b.pb, lag: b.lag, off: ((ct % P) - wa + 1.5 * P) % P - P / 2 }) } }, 4) });
const BACK = () => new Promise(res => { const b0 = window.__mmBg(), el = b0.el, out = []; window.__mmBgBack = null; window.__vis = 'visible'; document.dispatchEvent(new Event('visibilitychange'));
  const t = setInterval(() => { const B = window.__mmBgBack, b = window.__mmBg(); if (B) out.push({ ep: el.currentTime, c: b.now, paused: el.paused });
    if (out.length > 600 || (B && el.paused && b.now > B.T + 0.05)) { clearInterval(t); res({ B, out, b }) } }, 4) });
(async () => {
  const b = await (WK ? pw.webkit : pw.chromium).launch(WK ? {} : { args: ['--autoplay-policy=no-user-gesture-required'] });
  console.log('engine: ' + (WK ? 'WebKit ' : 'Chromium ') + b.version());
  for (const [label, setup] of [['100 BPM, drums', { bpm: 100, bon: false, kon: false }], ['140 BPM, band', { bpm: 140, bon: true, kon: true }]]) {
    const ctx = await b.newContext(); const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(([GK, GH]) => { localStorage.setItem(GK, GH); window.__bgForce = 'ios';
      window.__vis = 'visible'; Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => window.__vis });
      Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => window.__vis === 'hidden' }) }, [GATE_KEY, GATE_HASH]);
    await p.goto(url); await p.waitForFunction(() => window.__mmBg, null, { timeout: 30000 }); await wait(1500);
    await p.evaluate(s => { const $ = id => document.getElementById(id); $('ci').value = 0; $('ci').dispatchEvent(new Event('change'));
      for (const k of ['bon', 'kon']) if ($(k).checked !== s[k]) $(k).click(); setBpm(s.bpm) }, setup);
    await p.evaluate(() => document.getElementById('p').click());
    await p.waitForFunction(() => { const b = window.__mmBg(); return b.playing && b.ring && b.ring.end > 0 && b.bars.length >= 1 }, null, { timeout: 30000 });
    // let enough bars play for a pass of the progression (or 8 bars)
    const need = await p.evaluate(() => { const b = window.__mmBg(), bl = b.bars.length ? b.bars[b.bars.length - 1].bl : 2; return Math.min(48, Math.max(8, b.pb || 4) * bl) + 1 });
    await wait(need * 1000);
    const h = await p.evaluate(HIDE);
    ok(h.on && !h.paused && h.loop, `${label}: hidden, <audio loop> plays (on ${h.on}, paused ${h.paused}, loop ${h.loop})`);
    ok(h.gain === 0, `${label}: hidden, Web Audio muted (out gain ${h.gain})`);
    ok(Math.abs(h.dur / h.bl - h.N) < 1e-3 && h.N >= 1, `${label}: WAV = ${h.N} whole bars (${h.dur.toFixed(4)} s / bar ${h.bl.toFixed(4)} s; progression pass ${h.pb} bars)`);
    ok(h.pb > 0 && (h.N % h.pb === 0 || [8, 4, 2, 1].includes(h.N)), `${label}: loop length follows the progression (${h.N} bars, pass ${h.pb})`);
    ok(Math.abs(h.off) < 0.15, `${label}: hidden (1st time): element starts at the scheduler's spot in the loop (element minus Web Audio ${(h.off * 1000).toFixed(1)} ms)`);
    const rms = await p.evaluate(() => fetch(window.__mmBg().el.src).then(r => r.arrayBuffer()).then(ab => { const v = new DataView(ab), nc = v.getUint16(22, true), fr = v.getUint32(40, true) / 2 / nc; let s = 0; for (let i = 0; i < fr; i += 7) { const x = v.getInt16(44 + i * nc * 2, true) / 32768; s += x * x } return Math.sqrt(s / (fr / 7)) }));
    ok(rms > 0.005, `${label}: WAV holds the band's tapped output (RMS ${rms.toFixed(4)})`);
    await wait(3000);
    const r = await p.evaluate(BACK);
    const pre = r.out.filter(o => !o.paused && o.c < r.B.T), last = pre[pre.length - 1];
    let off = null; if (last) { const bl = h.bl, x = (last.ep % (h.N * bl)) + (r.B.T - last.c); off = ((x % bl) + 1.5 * bl) % bl - bl / 2 }
    const lp = r.out[r.out.length - 1]; ok(!r.b.on && lp && lp.paused, `${label}: back, element stopped at the bar line (on ${r.b.on}, paused ${lp && lp.paused})`);
    ok(Math.abs(r.b.gain - r.b.vol) < 1e-6, `${label}: back, volume restored (${r.b.gain.toFixed(4)})`);
    ok(off !== null && Math.abs(off) < 0.02, `${label}: back, the scheduler restarts on the element's bar line (element bar phase at the switch ${off === null ? 'n/a' : (off * 1000).toFixed(1) + ' ms'}; currentTime clocks)`);
    const nb = await p.evaluate(() => window.__mmBg().bars);
    ok(nb.length && Math.abs(nb[0].t - r.B.T) < 1e-6, `${label}: the first bar after the switch starts at the switch time (${nb.length ? (nb[0].t - r.B.T).toExponential(1) : 'none'})`);
    await wait(1000 * Math.max(4, h.bl * 2.2));
    const h2 = await p.evaluate(HIDE);
    ok(h2.on && Math.abs(h2.off) < 0.06, `${label}: hidden (2nd time, learned lag ${(h2.lag * 1000).toFixed(0)} ms): element minus Web Audio ${(h2.off * 1000).toFixed(1)} ms`);
    await p.evaluate(() => document.getElementById('p').click()); await wait(300);
    const s2 = await p.evaluate(() => { const b = window.__mmBg(); return { paused: b.el.paused, on: b.on, playing: b.playing } });
    ok(s2.paused && !s2.on && !s2.playing, `${label}: Stop while hidden stops the element (paused ${s2.paused}, playing ${s2.playing})`);
    ok(!errs.length, `${label}: no page errors ` + errs.join(' | ')); await ctx.close();
  }
  // desktop branch (real user agent): no hand-over while Web Audio runs; a stall hands over; visible, Web Audio back
  { const ctx = await b.newContext(); const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(([GK, GH]) => { localStorage.setItem(GK, GH);
      window.__vis = 'visible'; Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => window.__vis });
      Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => window.__vis === 'hidden' }) }, [GATE_KEY, GATE_HASH]);
    await p.goto(url); await p.waitForFunction(() => window.__mmBg, null, { timeout: 30000 }); await wait(1500);
    await p.evaluate(() => { const $ = id => document.getElementById(id); $('ci').value = 0; $('ci').dispatchEvent(new Event('change')); setBpm(120) });
    await p.evaluate(() => document.getElementById('p').click());
    await p.waitForFunction(() => { const b = window.__mmBg(); return b.playing && b.ring && b.ring.end > 0 && b.bars.length >= 2 }, null, { timeout: 30000 }); await wait(4500);
    const g0 = await p.evaluate(() => window.__mmBg().gain); await p.evaluate(() => { window.__vis = 'hidden'; document.dispatchEvent(new Event('visibilitychange')) }); await wait(2500);
    const d = await p.evaluate(() => ({ plat: BgAudio.platform(), mode: BgAudio.lastHidden && BgAudio.lastHidden.mode, on: window.__mmBg().on, gain: window.__mmBg().gain, st: ctx.state }));
    ok(d.plat === 'desktop' && d.mode === 'watch' && !d.on && d.gain === g0 && d.st === 'running', `desktop, hidden 2.5 s: no hand-over, Web Audio plays on (platform ${d.plat}, ${d.mode}, on ${d.on}, gain ${d.gain}, context ${d.st})`);
    await p.evaluate(() => ctx.suspend()); await p.waitForFunction(() => window.__mmBg().on, null, { timeout: 4000 }).catch(() => {}); await wait(600);
    const s = await p.evaluate(() => ({ on: window.__mmBg().on, stalled: BgAudio.lastHidden.stalled, el: !!(window.__mmBg().el && !window.__mmBg().el.paused) }));
    ok(s.on && s.stalled && s.el, `desktop, the audio engine stalls while hidden: the element takes over (on ${s.on}, stalled ${s.stalled}, element playing ${s.el})`);
    await p.evaluate(() => { window.__vis = 'visible'; document.dispatchEvent(new Event('visibilitychange')) }); await p.waitForFunction(() => !window.__mmBg().on, null, { timeout: 8000 }).catch(() => {}); await wait(500);
    const v = await p.evaluate(() => ({ on: window.__mmBg().on, st: ctx.state, playing: window.__mmBg().playing }));
    ok(!v.on && v.st === 'running' && v.playing, `desktop, visible again: Web Audio back (on ${v.on}, context ${v.st}, playing ${v.playing})`);
    ok(!errs.length, 'desktop: no page errors ' + errs.join(' | ')); await ctx.close() }
  await b.close(); console.log(fail ? fail + ' check(s) failed' : 'all checks passed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
