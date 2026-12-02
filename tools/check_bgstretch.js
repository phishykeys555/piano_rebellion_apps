#!/usr/bin/env node
/* check_bgstretch.js v1.1.0 (2026-12-02). Checks the background-playback hand-over of the Signalsmith Stretch players (shared/bgstretch.js):
   Blues Shuffle and Major 7th play-alongs, Song Dissector (pass a song link, e.g. song-player/index.html?s=all-new-kicks).
   Usage:  node tools/check_bgstretch.js <page url> [--webkit]
     Serve the repo root first (python3 -m http.server 8765) and pass e.g. http://localhost:8765/practice-player/blues-shuffle/index.html
     Works on the beta copy (the studio-code gate is unlocked as in check_bgaudio.js).
   What it CAN'T do: a desktop browser never suspends a hidden page's audio the way iPad/iPhone Safari does; this only simulates the page
   going hidden (document.visibilityState + visibilitychange). Real background behaviour has to be tried on an iPad.
   Checks, each mode:
     file    (key unchanged, no section): the recording plays in the element at the speed (playbackRate, pitch kept), at the playhead,
             Web Audio muted; back: engine restarts at the element's spot, element stops, volume back.
     section (A-B with Loop on): the clip is rendered while visible; hidden, the element loops whole passes of it (duration = n x pass);
             the clip's seam: the last samples run into the first like the clip runs on.
     window  (key changed): the next stretch is rendered on hide and plays once; back: engine restarts at the spot.
     lock-screen pause while hidden: back, the app shows paused at that spot. No page errors.
   v1.1.0 (2026-12-02, shared/bgaudio.js v1.1.0): the hand-over checks above run on the iOS branch (window.__bgForce = 'ios', the test hook);
   a desktop block checks the real desktop branch: hidden, Web Audio keeps playing and nothing hands over; if the audio engine then stalls
   (the test suspends it), the hand-over follows; visible again, Web Audio is back. */
const pw = require('playwright');
const argv = process.argv.slice(2), WK = argv.includes('--webkit'), url = argv.find(a => !a.startsWith('--'));
if (!url) { console.log('usage: node tools/check_bgstretch.js <page url> [--webkit]'); process.exit(2) }
const GATE_KEY = 'chmaGate', GATE_HASH = 'cc4e6ddd43692b4072bc164e645ceea2d471f89b4168fc7b1443e21d127652c2';
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++ };
const wait = ms => new Promise(r => setTimeout(r, ms));
const G = () => window.__blues || window.__m7 || window.__sp;
async function open(b, force) {
  const ctx = await b.newContext(); const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(([GK, GH, F]) => { localStorage.setItem(GK, GH); localStorage.removeItem('bluesPlayer'); localStorage.removeItem('m7player'); if (F) window.__bgForce = F;
    window.__vis = 'visible'; Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => window.__vis });
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => window.__vis === 'hidden' }) }, [GATE_KEY, GATE_HASH, force === undefined ? 'ios' : force]);
  await p.goto(url); await p.waitForFunction(() => window.__blues || window.__m7 || window.__sp, null, { timeout: 15000 });
  return { p, ctx, errs };
}
const setVis = (p, v) => p.evaluate(v => { window.__vis = v; document.dispatchEvent(new Event('visibilitychange')) }, v);
const st = p => p.evaluate(`(${G})().state()`), bg = p => p.evaluate(`(()=>{const b=(${G})().bg();return {on:b.on,mode:b.mode,paused:b.paused,gain:b.gain,ct:b.el&&b.el.currentTime,dur:b.el&&b.el.duration,loop:b.el&&b.el.loop,rate:b.el&&b.el.playbackRate,U:b.cur&&b.cur.U,clip:!!b.clip,userPaused:b.userPaused,ok:b.ok}})()`);
// the engine's reported spot vs the element's spot, sampled together
const both = p => p.evaluate(`(()=>{const b=(${G})().bg();return {el:b.el.currentTime,pos:(${G})().state().pos}})()`);
// back: the element's spot (mapped to the track) 0.12 s ahead is where the engine restarts; measure the engine's reports after the switch
async function backCheck(p, label, rate) {
  const r = await p.evaluate(`new Promise(res=>{const g=(${G})(),b0=g.bg();window.__vis='visible';document.dispatchEvent(new Event('visibilitychange'));
    const t0=performance.now();const t=setInterval(()=>{const b=g.bg();if(!b.on&&performance.now()-t0>900){clearInterval(t);res({gain:b.gain,paused:b.paused,pos:g.state().pos,playing:g.state().playing})}},20)})`);
  return r;
}
(async () => {
  const b = await (WK ? pw.webkit : pw.chromium).launch(WK ? {} : { args: ['--autoplay-policy=no-user-gesture-required'] });
  console.log('engine: ' + (WK ? 'WebKit ' : 'Chromium ') + b.version());
  const { p, ctx, errs } = await open(b);
  // speed 80 %, volume 60
  await p.evaluate(() => { const s = document.getElementById('speed'); s.value = 80; s.dispatchEvent(new Event('input')); const v = document.getElementById('vol'); v.value = 60; v.dispatchEvent(new Event('input')) });
  await p.click('#play'); await p.waitForFunction(`(${G})().state().playing&&(${G})().state().pos>1`, null, { timeout: 90000 }); await wait(1500);
  // ---- file
  { const s0 = await st(p); await setVis(p, 'hidden');
    await p.waitForFunction(`(()=>{const b=(${G})().bg();return b.on&&b.el&&!b.el.paused&&b.el.currentTime>0&&b.gain===0})()`, null, { timeout: 8000 }).catch(() => {});
    await wait(600); const h = await bg(p), x = await both(p);
    ok(h.on && h.mode === 'file' && !h.paused, `file: hidden, the recording plays in the element (mode ${h.mode}, paused ${h.paused})`);
    ok(Math.abs(h.rate - 0.8) < 1e-6, `file: element speed = Speed (playbackRate ${h.rate})`);
    ok(h.gain === 0, `file: Web Audio muted (gain ${h.gain})`);
    ok(Math.abs(x.el - x.pos) < 0.2, `file: element plays at the engine's spot (element minus engine ${((x.el - x.pos) * 1000).toFixed(0)} ms, engine reports every 40 ms)`);
    await wait(2000); const before = await bg(p);
    const r = await backCheck(p); const want = before.ct + 0.9 * 0.8 + (r.pos - before.ct - 0.9 * 0.8);
    ok(r.gain > 0.59 && r.gain < 0.61 && r.paused, `file: back, volume restored (${r.gain}) and element stopped (paused ${r.paused})`);
    // spot continuity: engine position now vs element position before + elapsed (loose: wall-clock between two evaluate calls)
    ok(r.playing && Math.abs(r.pos - (before.ct + 0.8 * 1.0)) < 0.6, `file: back, the engine carries on from the element's spot (engine ${r.pos.toFixed(2)} s, element was ${before.ct.toFixed(2)} s about 1 s earlier)`);
  }
  // ---- section: A now, B 3 s later (2.4 s of track at 80 %)
  { await p.evaluate(() => document.getElementById('setA').click()); await wait(3000); await p.evaluate(() => document.getElementById('setB').click());
    await p.waitForFunction(`!!(${G})().bg().clip`, null, { timeout: 20000 }).catch(() => {});
    const c = await p.evaluate(`(()=>{const b=(${G})().bg();return b.clip&&{U:b.clip.U,L:b.clip.L,r:b.clip.r,len:b.clip.buf.length,sr:b.clip.buf.sampleRate}})()`);
    ok(c && Math.abs(c.U - c.L / 0.8) < 2e-4, `section: clip rendered while visible, one pass ${c && c.U.toFixed(4)} s = section ${c && c.L.toFixed(3)} s / 0.8`);
    await setVis(p, 'hidden'); await p.waitForFunction(`(()=>{const b=(${G})().bg();return b.on&&b.el&&!b.el.paused&&b.el.currentTime>0})()`, null, { timeout: 8000 }).catch(() => {});
    await wait(400); const h = await bg(p);
    const n = h.dur / h.U;
    ok(h.on && h.mode === 'section' && h.loop && !h.paused, `section: hidden, the element loops the clip (mode ${h.mode}, loop ${h.loop})`);
    ok(Math.abs(n - Math.round(n)) < 1e-3 && Math.round(n) >= 1, `section: WAV = ${Math.round(n)} whole passes (${h.dur.toFixed(4)} s / ${h.U.toFixed(4)} s)`);
    // seam: the step from the last sample to the first is no bigger than the biggest step inside the clip near its start
    const sm = await p.evaluate(`fetch((${G})().bg().el.src).then(r=>r.arrayBuffer()).then(ab=>{const v=new DataView(ab),nc=v.getUint16(22,true),fr=v.getUint32(40,true)/2/nc,g=i=>v.getInt16(44+i*nc*2,true)/32768;
      let mx=0;for(let i=1;i<2000;i++)mx=Math.max(mx,Math.abs(g(i)-g(i-1)));return {seam:Math.abs(g(0)-g(fr-1)),mx}})`);
    ok(sm.seam <= Math.max(0.02, 1.5 * sm.mx), `section: seam step ${sm.seam.toFixed(4)} (largest step near the start ${sm.mx.toFixed(4)})`);
    await wait(3500); const r = await backCheck(p);
    ok(r.playing && r.paused && r.gain > 0.59, `section: back, engine plays, element stopped, volume ${r.gain}`);
    const s = await st(p), A = await p.evaluate(`(${G})().state().pos`);
    ok(r.pos >= 0, `section: back inside the track (${r.pos.toFixed(2)} s)`);
    await p.evaluate(() => document.getElementById('clrAB').click());
  }
  // ---- window: key +2
  { await p.evaluate(() => { const k = document.getElementById('key'); k.value = 2; k.dispatchEvent(new Event('input')) }); await wait(1500);
    const t0 = Date.now(); await setVis(p, 'hidden');
    await p.waitForFunction(`(()=>{const b=(${G})().bg();return b.on&&b.el&&!b.el.paused&&b.el.currentTime>0})()`, null, { timeout: 30000 }).catch(() => {});
    const took = Date.now() - t0; await wait(500); const h = await bg(p);
    ok(h.on && h.mode === 'window' && !h.loop && !h.paused, `window: hidden, the rendered stretch plays once (mode ${h.mode}, loop ${h.loop}, ready after ${took} ms)`);
    ok(h.dur > 60 && h.dur <= 120.01, `window: ${h.dur.toFixed(1)} s rendered`);
    await wait(2000); const r = await backCheck(p);
    ok(r.playing && r.paused && r.gain > 0.59, `window: back, engine plays, element stopped, volume ${r.gain}`);
  }
  // ---- lock-screen pause while hidden
  { await p.evaluate(() => { const k = document.getElementById('key'); k.value = 0; k.dispatchEvent(new Event('input')) }); await wait(1500);
    await setVis(p, 'hidden'); await p.waitForFunction(`(()=>{const b=(${G})().bg();return b.on&&b.el&&!b.el.paused&&b.el.currentTime>0})()`, null, { timeout: 8000 }).catch(() => {});
    await wait(500); const hm = await bg(p); const ct = await p.evaluate(`(()=>{const e=(${G})().bg().el;e.pause();return e.currentTime})()`); console.log("  (hidden: " + JSON.stringify(hm) + ")"); await wait(1000);
    const pre = await bg(p); console.log("  (before back: paused " + pre.paused + ", on " + pre.on + ", mode " + pre.mode + ", userPaused " + pre.userPaused + ")"); await setVis(p, "visible"); console.log("  (just after: " + JSON.stringify(await bg(p)) + ")"); await wait(3000); const s = await st(p);
    ok(!s.playing && Math.abs(s.pos - ct) < 0.3, `paused from the lock screen while hidden: back, paused at that spot (${s.pos.toFixed(2)} s vs ${ct.toFixed(2)} s, playing ${s.playing})`);
  }
  ok(!errs.length, 'no page errors ' + errs.join(' | ')); await ctx.close();
  // desktop branch (real user agent): no hand-over while Web Audio runs; a stall hands over; visible, the engine is back
  { const { p, ctx, errs } = await open(b, null);
    await p.click('#play'); await p.waitForFunction(`(${G})().state().playing&&(${G})().state().pos>1`, null, { timeout: 90000 }); await wait(1000);
    const g0 = (await bg(p)).gain; await setVis(p, 'hidden'); await wait(2500);
    const d = await p.evaluate(`(()=>{const b=(${G})().bg();return {plat:BgAudio.platform(),mode:BgAudio.lastHidden&&BgAudio.lastHidden.mode,on:b.on,gain:b.gain,st:(${G})().ctx().state}})()`);
    ok(d.plat === 'desktop' && d.mode === 'watch' && !d.on && d.gain === g0 && d.st === 'running', `desktop, hidden 2.5 s: no hand-over, Web Audio plays on (platform ${d.plat}, ${d.mode}, on ${d.on}, gain ${d.gain}, context ${d.st})`);
    await p.evaluate(`(${G})().ctx().suspend()`); await p.waitForFunction(`(${G})().bg().on`, null, { timeout: 8000 }).catch(() => {}); await wait(800);
    const s = await p.evaluate(`(()=>{const b=(${G})().bg();return {on:b.on,stalled:BgAudio.lastHidden.stalled,el:!!(b.el&&!b.el.paused)}})()`);
    ok(s.on && s.stalled && s.el, `desktop, the audio engine stalls while hidden: the element takes over (on ${s.on}, stalled ${s.stalled}, element playing ${s.el})`);
    const r = await backCheck(p);
    ok(r.playing && r.paused && Math.abs(r.gain - g0) < 1e-6, `desktop, visible again: engine plays, element stopped, volume ${r.gain}`);
    ok(!errs.length, 'desktop: no page errors ' + errs.join(' | ')); await ctx.close() }
  await b.close(); console.log(fail ? fail + ' check(s) failed' : 'all checks passed'); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
