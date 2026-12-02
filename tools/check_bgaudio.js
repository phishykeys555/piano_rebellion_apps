#!/usr/bin/env node
/* check_bgaudio.js v1.1.0 (2026-12-02). Checks the background-playback hand-over (shared/bgaudio.js) in simple-metronome/index.html.
   Usage:  node tools/check_bgaudio.js <page url> [--webkit]
     Serve the repo root first (python3 -m http.server 8765) and pass e.g. http://localhost:8765/simple-metronome/index.html
     Chromium by default; --webkit uses Playwright's WebKit build (needs its system libraries). Works on the beta copy (gate unlocked as in
     check_simple_metronome.js).
   What it CAN'T do: a desktop browser never suspends a hidden page's audio the way iPad/iPhone Safari does, so this only simulates the
   page going hidden (document.visibilityState + visibilitychange). Real background behaviour has to be tried on an iPad.
   Checks:
     1. Hidden: the <audio> element plays, loops, Web Audio is muted, and the element starts at the bar position Web Audio had reached.
     2. The WAV is exactly N whole bars (N = 8 for bars up to 4 s) of the loop the app was playing, volume baked in.
     3. The seam: the last sample runs into the first exactly as one bar runs into the next inside the file, and the click
        spacing across the seam equals the beat.
     4. Visible again: Web Audio takes over at the element's point in the bar (reported in ms), the element stops, the volume comes back.
     5. Speed trainer: hidden mid-climb holds the speed reached; coming back, the climb carries on from that bar.
     6. Stop while hidden stops the element. No page errors.
   v1.1.0 (2026-12-02, shared/bgaudio.js v1.1.0): the hand-over checks above run on the iOS branch (window.__bgForce = 'ios', the test hook),
   since that is where it happens; a desktop block checks the real desktop branch: hidden, Web Audio keeps playing and nothing hands over;
   if the audio engine then stalls (the test suspends it), the hand-over follows within about a second; visible again, Web Audio is back.
     7. The hidden loop carries Simple Metronome's beat grid, level sounds and level volumes (lv=3021, l3=wood, l2=bongo, Timpani, v1=40): the WAV
        is the app's bar, beat 2 silent.
     8. Platform detection: iPhone/iPad (Safari, Chrome, Firefox) and iPadOS as a Mac with touch = ios; Mac Safari, Windows, Linux = desktop. */
const pw = require('playwright');
const argv = process.argv.slice(2), WK = argv.includes('--webkit'), url = argv.find(a => !a.startsWith('--'));
if (!url) { console.log('usage: node tools/check_bgaudio.js <page url> [--webkit]'); process.exit(2) }
const GATE_KEY = 'chmaGate', GATE_HASH = 'cc4e6ddd43692b4072bc164e645ceea2d471f89b4168fc7b1443e21d127652c2';
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++ };
const wait = ms => new Promise(r => setTimeout(r, ms));
async function open(b, q, force) {
  const ctx = await b.newContext(); const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(([GK, GH, F]) => { localStorage.setItem(GK, GH); localStorage.removeItem('chma-simple-metronome'); if (F) window.__bgForce = F;
    const A = window.AudioContext; window.__acs = []; window.AudioContext = function (o) { const c = new A(o); window.__acs.push(c); return c }; window.AudioContext.prototype = A.prototype;
    // let the test flip visibility: document.visibilityState / hidden read window.__vis
    window.__vis = 'visible'; Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => window.__vis });
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => window.__vis === 'hidden' }) }, [GATE_KEY, GATE_HASH, force === undefined ? 'ios' : force]);
  await p.goto(url.replace(/[?#].*$/, '') + q); await p.waitForFunction(() => window.__sm, null, { timeout: 15000 });
  return { p, ctx, errs };
}
const setVis = (p, v) => p.evaluate(v => { window.__vis = v; document.dispatchEvent(new Event('visibilitychange')) }, v);
// the WAV behind the element, parsed in the page: sizes, the periodicity / seam check, and click onsets across the seam
const WAVCHK = () => fetch(window.__sm.bg().el.src).then(r => r.arrayBuffer()).then(ab => {
  const v = new DataView(ab), nc = v.getUint16(22, true), sr = v.getUint32(24, true), bytes = v.getUint32(40, true), frames = bytes / 2 / nc,
    d = new Float32Array(frames); for (let i = 0; i < frames; i++) d[i] = v.getInt16(44 + i * nc * 2, true) / 32768;
  const bg = window.__sm.bg(), len = bg.seg.len, bars = bg.bars, L = window.__sm.segs().find(x => x.bars === null), src = L.buf.getChannelData(0), g = bg.gainWas;
  let per = 0, cmp = 0; for (let b = 1; b < bars; b++) for (let i = 0; i < len; i++) per = Math.max(per, Math.abs(d[b * len + i] - d[i]));
  for (let i = 0; i < len; i++) cmp = Math.max(cmp, Math.abs(d[i] - Math.max(-1, Math.min(1, src[i] * g))));
  // seam: (last, first) must be the same pair as (end of bar 1, start of bar 2) inside the file
  const seam = [d[frames - 1], d[0]], inner = [d[len - 1], d[len]];
  // onsets over the last 1.5 s + the first 1.5 s (the file looped)
  const w = Math.round(1.5 * sr), cat = new Float32Array(2 * w); cat.set(d.subarray(frames - w)); cat.set(d.subarray(0, w), w);
  const on = []; let quiet = 0; for (let i = 0; i < cat.length; i++) { const a = Math.abs(cat[i]); if (a > 0.01) { if (quiet > 0.1 * sr) on.push(i / sr); quiet = 0 } else quiet++ }
  const iois = on.slice(1).map((t, i) => t - on[i]);
  return { nc, sr, frames, len, bars, per, cmp, seam, inner, iois, seamAt: 1.5 };
});
(async () => {
  const b = await (WK ? pw.webkit : pw.chromium).launch(WK ? {} : { args: ['--autoplay-policy=no-user-gesture-required'] });
  console.log('engine: ' + (WK ? 'WebKit ' : 'Chromium ') + b.version());
  // 1-4: plain click at 120 in 4/4 (2 s bars), volume 60
  { const { p, ctx, errs } = await open(b, '?ts=4/4&bpm=120&snd=click&sub=1');
    await p.evaluate(() => { const v = document.getElementById('vol'); v.value = 60; v.dispatchEvent(new Event('input')) });
    await p.click('#go'); await p.waitForFunction(() => window.__sm.state().loop, null, { timeout: 10000 }); await wait(2300);
    const pre = await p.evaluate(() => ({ g: window.__sm.bg().gain }));
    // hide, then sample element vs Web Audio clock (Web Audio keeps running muted in a desktop browser) once the element is moving
    const h = await p.evaluate(() => new Promise(res => { window.__vis = 'hidden'; document.dispatchEvent(new Event('visibilitychange'));
      const el = window.__sm.bg().el, t0 = performance.now(); let c0 = null;
      const t = setInterval(() => { const ct = el.currentTime; if (c0 === null) c0 = ct; if ((ct !== c0 && performance.now() - t0 > 300) || performance.now() - t0 > 3000) { clearInterval(t);
        const s = window.__sm.state(), L = s.loop, bg = window.__sm.bg(), wa = (L.now - L.t0) % L.len;
        res({ on: bg.on, paused: el.paused, loop: el.loop, gain: bg.gain, bars: bg.bars, unit: bg.unit, dur: el.duration, off: (ct % L.len - wa + 1.5 * L.len) % L.len - L.len / 2 }) } }, 4) }));
    await p.evaluate(g => { window.__sm.bg = (f => () => Object.assign(f(), { gainWas: g }))(window.__sm.bg) }, pre.g);
    ok(h.on && !h.paused && h.loop, `hidden: <audio loop> plays (on ${h.on}, paused ${h.paused}, loop ${h.loop})`);
    ok(h.gain === 0, `hidden: Web Audio muted (master gain ${h.gain})`);
    ok(Math.abs(h.off) < 0.15, `hidden (1st time, start-up lag not yet learned): element plays near Web Audio's bar position (element minus Web Audio ${(h.off * 1000).toFixed(1)} ms; currentTime clocks, not output latency)`);
    const w = await p.evaluate(WAVCHK);
    ok(w.bars === 8 && w.frames === 8 * w.len && Math.abs(h.dur - 8 * h.unit) < 1e-3, `WAV is exactly ${w.bars} bars: ${w.frames} frames = 8 x ${w.len}, duration ${h.dur.toFixed(4)} s (${w.nc} ch, ${w.sr} Hz)`);
    ok(w.per < 1e-4 && w.cmp < 1e-4, `WAV holds the app's own bar x volume (bar-to-bar diff ${w.per.toExponential(1)}, vs rendered bar ${w.cmp.toExponential(1)})`);
    ok(w.seam[0] === w.inner[0] && w.seam[1] === w.inner[1], `seam: last->first samples (${w.seam.map(x => x.toFixed(5))}) = bar line inside the file (${w.inner.map(x => x.toFixed(5))})`);
    ok(w.iois.length >= 4 && w.iois.every(x => Math.abs(x - 0.5) < 0.001), `seam: click spacing across the loop point ${w.iois.map(x => x.toFixed(4)).join(' ')} s (beat 0.5000)`);
    await wait(3000);
    // back: record element vs Web Audio bar position until the element stops
    const r = await p.evaluate(() => new Promise(res => { const bg0 = window.__sm.bg(), el = bg0.el, out = [];
      window.__vis = 'visible'; document.dispatchEvent(new Event('visibilitychange'));
      const t = setInterval(() => { const s = window.__sm.state(); out.push({ ep: el.currentTime, paused: el.paused, L: s.loop && { t0: s.loop.t0, len: s.loop.len, now: s.loop.now } });
        if (out.length > 300 || (el.paused && !window.__sm.bg().on)) { clearInterval(t); res({ out, bg: window.__sm.bg() }) } }, 4) }));
    // last sample while the element still played and the new loop existed, with Web Audio already started
    const both = r.out.filter(o => !o.paused && o.L && o.L.now >= o.L.t0 - 1e-9 && o.L.now > 0), last = both[both.length - 1];
    let off = null; if (last) { const wa = (last.L.now - last.L.t0) % last.L.len; off = ((last.ep % last.L.len) - wa + 3 * last.L.len / 2) % last.L.len - last.L.len / 2 }
    const after = r.bg;
    ok(!after.on && after.el.paused !== false, `visible: Web Audio back, element stopped (on ${after.on})`);
    ok(Math.abs(after.gain - Math.pow(0.6, 1.5)) < 1e-6, `visible: volume restored (gain ${after.gain.toFixed(4)})`);
    ok(off !== null && Math.abs(off) < 0.05, `visible: Web Audio takes over at the element's bar position (element minus Web Audio ${off === null ? 'n/a' : (off * 1000).toFixed(1) + ' ms'}; currentTime clocks, not output latency)`);
    // 2nd time hidden: the learned start-up lag puts the element on the beat
    await wait(1500);
    const h3 = await p.evaluate(() => new Promise(res => { window.__vis = 'hidden'; document.dispatchEvent(new Event('visibilitychange'));
      const el = window.__sm.bg().el, t0 = performance.now(); let c0 = null;
      const t = setInterval(() => { const ct = el.currentTime; if (c0 === null) c0 = ct; if ((ct !== c0 && performance.now() - t0 > 300) || performance.now() - t0 > 3000) { clearInterval(t);
        const L = window.__sm.state().loop, wa = (L.now - L.t0) % L.len; res({ off: (ct % L.len - wa + 1.5 * L.len) % L.len - L.len / 2, lag: window.__sm.bg().lag }) } }, 4) }));
    ok(Math.abs(h3.off) < 0.03, `hidden (2nd time, learned start-up lag ${(h3.lag * 1000).toFixed(0)} ms): element minus Web Audio ${(h3.off * 1000).toFixed(1)} ms`);
    // 6: stop while hidden
    await wait(300); const h2 = await p.evaluate(() => !window.__sm.bg().el.paused);
    await p.click('#go'); await wait(200); const s2 = await p.evaluate(() => ({ paused: window.__sm.bg().el.paused, on: window.__sm.bg().on, run: window.__sm.state().running }));
    ok(h2 && s2.paused && !s2.on && !s2.run, `Stop while hidden stops the element (was playing ${h2}; paused ${s2.paused}, running ${s2.run})`);
    ok(!errs.length, 'no page errors ' + errs.join(' | ')); await ctx.close() }
  // 5: Speed trainer 80 -> 108, +4 every 4 bars (3 s bars); hide in bar 2, come back 4 s later
  { const { p, ctx, errs } = await open(b, '?ts=4/4&bpm=80&snd=click&sub=1&tr=1&trg=108&tri=4&trb=4');
    await p.click('#go'); await p.waitForFunction(() => window.__sm.segs().length > 1, null, { timeout: 10000 });
    await p.waitForFunction(() => { const s = window.__sm.state(), x = window.__sm.segs()[0]; return s.loop && s.loop.now > x.at + 6.3 }, null, { timeout: 15000 });
    await setVis(p, 'hidden'); await wait(4000); const h = await p.evaluate(() => window.__sm.bg().seg);
    ok(h && h.bpm === 80 && h.b0 === 2, `climb hidden in bar 3: holds 80 from bar index 2 (got ${h && h.bpm} from ${h && h.b0})`);
    await setVis(p, 'visible'); await p.waitForFunction(() => !window.__sm.bg().on, null, { timeout: 5000 }); await wait(300);
    const sg = await p.evaluate(() => window.__sm.segs().map(x => x.bpm + 'x' + (x.bars === null ? 'inf' : x.bars) + '@' + x.b0).join(' '));
    ok(/^80x2@2 84x4@4 88x4@8 /.test(sg), `climb carries on from the held bar: ${sg}`);
    ok(!errs.length, 'climb: no page errors ' + errs.join(' | ')); await ctx.close() }
  // 7 (v1.1.0): the hidden loop carries a custom beat grid and level sounds (Simple Metronome 2026-12-02.5): lv=3010, Woodblock on level 3
  { const { p, ctx, errs } = await open(b, '?ts=4/4&bpm=120&snd=timp&sub=1&lv=3021&l3=wood&l2=bongo&v1=40');
    await p.click('#go'); await p.waitForFunction(() => window.__sm.state().loop, null, { timeout: 10000 }); await wait(1500);
    const g = await p.evaluate(() => window.__sm.bg().gain); await setVis(p, 'hidden');
    await p.waitForFunction(() => window.__sm.bg().on && window.__sm.bg().el && !window.__sm.bg().el.paused, null, { timeout: 5000 }).catch(() => {});
    const r = await p.evaluate(g => fetch(window.__sm.bg().el.src).then(x => x.arrayBuffer()).then(ab => { const v = new DataView(ab), nc = v.getUint16(22, true), sr = v.getUint32(24, true), fr = v.getUint32(40, true) / 2 / nc;
      const L = window.__sm.state().loop.buf.getChannelData(0), n = L.length; let cmp = 0; for (let i = 0; i < n; i++) cmp = Math.max(cmp, Math.abs(v.getInt16(44 + i * nc * 2, true) / 32768 - Math.max(-1, Math.min(1, L[i] * g))));
      const pk = (a, b) => { let m = 0; for (let i = Math.round(a * sr); i < Math.round(b * sr); i++) m = Math.max(m, Math.abs(v.getInt16(44 + i * nc * 2, true) / 32768)); return m };
      return { cmp, frames: fr, n, beats: [pk(0, 0.1), pk(0.5, 0.6), pk(1, 1.1), pk(1.5, 1.6)], loaded: ['bongh', 'timpl'].every(n => window.__sm.state().loaded.includes(n)) } }), g);
    ok(r.cmp < 1e-4 && r.frames % r.n === 0 && r.beats[0] > 0.05 && r.beats[2] > 0.05 && r.beats[3] > 0.02 && r.beats[1] < 1e-3 && r.loaded,
      `custom grid lv=3021, Woodblock on level 3, Bongos on level 2, Timpani at 40 % on level 1: the WAV is the app's own bar (diff ${r.cmp.toExponential(1)}), beat 2 silent (peaks ${r.beats.map(x => x.toFixed(3)).join(' ')}), recordings loaded ${r.loaded}`);
    ok(!errs.length, 'custom grid: no page errors ' + errs.join(' | ')); await ctx.close() }
  // 8 (v1.1.0): which user agents count as iOS (hand over at once): iPhone/iPad (Safari, Chrome, Firefox), iPadOS reporting as a Mac with touch
  { const UAS = [['Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1', 5, 'ios'],
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0 Mobile/15E148 Safari/604.1', 5, 'ios'],
      ['Mozilla/5.0 (iPad; CPU OS 16_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/127.0 Mobile/15E148 Safari/605.1.15', 5, 'ios'],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15', 5, 'ios'],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15', 0, 'desktop'],
      ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 Edg/126.0', 0, 'desktop'],
      ['Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0', 0, 'desktop']];
    const got = []; for (const [ua, tp, want] of UAS) { const c = await b.newContext({ userAgent: ua }), p = await c.newPage();
      await p.addInitScript(tp => Object.defineProperty(Navigator.prototype, 'maxTouchPoints', { configurable: true, get: () => tp }), tp);
      await p.goto(url.replace(/[?#].*$/, '').replace(/simple-metronome\/.*$/, 'shared/chma.css')); await p.addScriptTag({ url: url.replace(/simple-metronome\/.*$/, 'shared/bgaudio.js') });
      got.push([want, await p.evaluate(() => BgAudio.platform())]); await c.close() }
    ok(got.every(([w, g]) => w === g), 'platform detection: ' + got.map(([w, g]) => g + (w === g ? '' : ' (want ' + w + ')')).join(', ') + ' (iPhone Safari, iPhone Chrome, iPad Firefox, iPadOS as Mac, Mac Safari, Windows Edge, Linux Firefox)') }
  // desktop branch (real user agent): no hand-over while Web Audio keeps running; a stall hands over; back to Web Audio when visible
  { const { p, ctx, errs } = await open(b, '?ts=4/4&bpm=120&snd=click&sub=1&lv=3121&l3=wood', null);
    await p.click('#go'); await p.waitForFunction(() => window.__sm.state().loop, null, { timeout: 10000 }); await wait(1200);
    const g0 = await p.evaluate(() => window.__sm.bg().gain); await setVis(p, 'hidden'); await wait(2500);
    const d = await p.evaluate(() => ({ plat: BgAudio.platform(), mode: BgAudio.lastHidden && BgAudio.lastHidden.mode, on: window.__sm.bg().on, gain: window.__sm.bg().gain, st: window.__acs[0].state, el: !!(window.__sm.bg().el && !window.__sm.bg().el.paused) }));
    ok(d.plat === 'desktop' && d.mode === 'watch' && !d.on && !d.el && d.gain === g0 && d.st === 'running', `desktop, hidden 2.5 s: no hand-over, Web Audio plays on (platform ${d.plat}, ${d.mode}, element playing ${d.el}, gain ${d.gain.toFixed(3)}, context ${d.st})`);
    await p.evaluate(() => window.__acs[0].suspend()); await p.waitForFunction(() => window.__sm.bg().on, null, { timeout: 4000 }).catch(() => {}); await wait(600);
    const s = await p.evaluate(() => ({ on: window.__sm.bg().on, stalled: BgAudio.lastHidden.stalled, el: !window.__sm.bg().el.paused }));
    ok(s.on && s.stalled && s.el, `desktop, the audio engine stalls while hidden: the element takes over (on ${s.on}, stalled ${s.stalled}, element playing ${s.el})`);
    await setVis(p, 'visible'); await p.waitForFunction(() => !window.__sm.bg().on, null, { timeout: 5000 }).catch(() => {}); await wait(300);
    const v = await p.evaluate(() => ({ on: window.__sm.bg().on, st: window.__acs[0].state, gain: window.__sm.bg().gain }));
    ok(!v.on && v.st === 'running' && Math.abs(v.gain - g0) < 1e-6, `desktop, visible again: Web Audio back (on ${v.on}, context ${v.st})`);
    await setVis(p, 'hidden'); await wait(300); await setVis(p, 'visible'); await wait(1500);
    ok(await p.evaluate(() => !window.__sm.bg().on && BgAudio.lastHidden.mode === 'watch' && !BgAudio.lastHidden.stalled), 'desktop, a quick switch away and back: no hand-over');
    ok(!errs.length, 'desktop: no page errors ' + errs.join(' | ')); await ctx.close() }
  await b.close(); console.log(fail ? fail + ' check(s) failed' : 'all checks passed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
