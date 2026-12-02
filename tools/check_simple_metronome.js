#!/usr/bin/env node
/* check_simple_metronome.js v1.2.0 (2026-12-02; v1.2.0 adds checks 16-23 for the beat grid, level volumes and the four new drum sounds (Simple Metronome 2026-12-02.5); v1.1.1 fixes the page url being skipped without --baseline; v1.1.0 adds checks 8-15: count-in, Speed trainer, Speed counts, real-output timing). Checks for simple-metronome/index.html in headless Chromium.
   Usage:  node tools/check_simple_metronome.js <page url> [--baseline <older page url>] [--timing <seconds>]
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
     8. Count-in: with ci=1 the first groove hit lands exactly 1 bar (at the start speed) after the count-in starts; the count-in plays its own sound.
     9. Speed trainer: Fever Dream's tr=1&trg=108&tri=4&trb=4 from 80 gives 80 x4, 84 x4 ... 104 x4, then 108 held, over 40 bars.
    10. No gap and no double hit at tempo changes: onsets measured from the scheduled, rendered bars; every inter-onset interval at a seam equals the click spacing.
    11. The live display: COUNT-IN during the count-in, the climbing BPM during the climb, back to the start speed on Stop.
    12. Old links: no count-in and no climb unless the link names them; song links never take them from the saved settings.
    13. Speed counts: 9/8 at 70 with bu=8 clicks every 60/70 s, with bu=dq every 60/210 s; bare ts= links and settings saved before
        2026-12-02.3 count the dotted quarter; a fresh start counts 8ths.
    14. --baseline: every audited song-page link (and the compound presets and ts= links) renders a groove bar identical, sample for sample,
        to the baseline page's (e.g. the 2026-12-02.2 page saved next to this one).
    15. --timing N: the REAL output, captured for N seconds with an AudioWorklet tap on the app's master gain, under phone-like conditions
        (CPU throttled 6x, 400 ms network latency at 60 KB/s for the samples, 60 ms main-thread jank every 250 ms, large output buffers).
        Onsets are detected in the captured audio; every inter-onset interval must be within 2 ms of the click spacing (apart from the
        deliberate tempo change), and no loop may be started late. Cases: 9/8 (2+2+2+3) click at 70, 9/8 compound ride at 70, 4/4 drums at 120,
        and 4/4 drums 120 -> 100 halfway.
    16. Beat grid defaults: one column per beat with today's accents (4/4 3111, 7/8 3121210, 9/8 (2+2+2+3) 312121211, 12/8 311211211211), and an
        explicit default lv= renders the same bar, sample for sample, as no lv (the untouched grid is checked against the baseline page by 14).
    17. lv=3010 mutes beats 2 and 4: no onsets there, with quarters and with 8ths (a silent beat silences its subdivisions); the Drum beat too
        (no new attack on beats 2 and 4: the kick of beat 1 still rings into beat 2).
    18. Level sounds: l3=clave, l2=wood, l1=beep put each level's own sample on its beats (sample identity against a page that plays that
        sound on every beat at the same level, and the strongest of the sounds' pitches in each beat's first 40 ms).
    19. Tap cycling: clicking a beat goes 3 -> 2 -> 1 -> 0 -> 3, the aria-label follows ("Beat 2, level 1 of 3"), Enter and Up/Down work, and
        the change is saved; a click while playing re-renders the bar.
    20. Params round-trip: lv/l3/l2/l1 from a link reach the state, the menus and the saved settings, and a plain visit restores them; a pre=
        link without lv takes the defaults over a saved grid, one with lv keeps it; a time signature change by hand resets the grid.
    21. Phone layout at 375, 390 and 430 px (4/4 and 12/8): no horizontal overflow (level rows with their volume sliders included), beat
        columns at least 44 px tall.
    22. New sounds (Timpani, Toms, Snare, Bongos): as the main sound each loads its recordings and sounds on every level (3, 2, 1 and the
        subdivision); Toms and Bongos use the high drum on level 3 and the low drum elsewhere.
    23. Level volumes (v3, v2, v1): v2=50 halves level 2's beats exactly and leaves the rest sample-identical; v=100 is the default bar; v3=0
        silences beat 1; the sliders, saved settings and links round-trip; a pre= link without them is 100.
   Exit code 1 when any check fails. */
const { chromium } = require('playwright');
const argv = process.argv.slice(2), bi = argv.indexOf('--baseline'), BASE = bi >= 0 ? argv[bi + 1] : null, ti = argv.indexOf('--timing'), TSECS = ti >= 0 ? +argv[ti + 1] || 30 : 0,
  url = argv.find((a, i) => !a.startsWith('--') && !(bi >= 0 && i === bi + 1) && !(ti >= 0 && i === ti + 1));
if (!url) { console.log('usage: node tools/check_simple_metronome.js <page url>'); process.exit(2) }
const KEY = 'chma-simple-metronome', GATE_KEY = 'chmaGate', GATE_HASH = 'cc4e6ddd43692b4072bc164e645ceea2d471f89b4168fc7b1443e21d127652c2'; // shared/brand.js GATE.hash
const SAVED = { bpm: 96, ts: '4/4', sub: 2, snd: 'drums', vol: 80, first: 'clap', shk: true, xs: true, subS: 'shaker', sw: 0 };
const at = (q, u) => (u || url).replace(/[?#].*$/, '') + q;
async function open(b, q, saved, u) {
  const ctx = await b.newContext(); const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  // seed storage before the app runs (first navigation only, so a reload keeps what the app wrote)
  await p.addInitScript(([K, v, GK, GH]) => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem(GK, GH); if (v) localStorage.setItem(K, v); else localStorage.removeItem(K) }, [KEY, saved ? JSON.stringify(saved) : null, GATE_KEY, GATE_HASH]);
  await p.goto(at(q, u)); await p.waitForFunction(() => window.__sm, null, { timeout: 15000 });
  return { p, ctx, errs };
}
const UI = () => { const $ = id => document.getElementById(id), s = window.__sm.state(), sel = id => $(id).options[$(id).selectedIndex].textContent;
  return { s, ts: sel('ts'), snd: sel('snd'), first: sel('first'), add: sel('add'), subsnd: sel('subsnd'), bpm: $('bpm').textContent,
    dots: [...$('grid').children].map(d => ({ 3: '1', 2: 'G', 1: '.', 0: '0' })[d.dataset.l]).join(''),
    stored: JSON.parse(localStorage.getItem('chma-simple-metronome') || 'null') } };
// Real-output timing harness for simple-metronome: taps the app's master gain with an AudioWorklet (audio thread), captures the actual
// rendered output, detects onsets and measures inter-onset intervals. Phone-like conditions: CDP CPU throttling and a slow network.
const TAP_INIT = () => {
  const AC = window.AudioContext; if (!AC) return; const cg = AC.prototype.createGain;
  // phone-like audio output: big output buffers, so currentTime moves in coarse steps (as on iPhone Safari)
  const W = function (o) { return new AC(Object.assign({}, o || {}, { latencyHint: 'playback' })) }; W.prototype = AC.prototype; window.AudioContext = W; window.webkitAudioContext = W;
  window.__tapBuf = []; window.__tapReady = false;
  // count loop (re)starts on the real context: each one after the first is a restart of the beat
  window.__loopStarts = []; const bs = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (w, o) { if (this.loop && !(this.context instanceof OfflineAudioContext)) window.__loopStarts.push({ at: w, now: this.context.currentTime, late: w < this.context.currentTime }); return bs.apply(this, arguments) };
  AC.prototype.createGain = function () { const g = cg.apply(this, arguments);
    if (!this.__tapped) { this.__tapped = true; const ac = this;
      const code = "class T extends AudioWorkletProcessor{process(i){const c=i[0]&&i[0][0];if(c){this.port.postMessage({f:currentFrame,d:c.slice(0)})}return true}}registerProcessor('tap',T)";
      ac.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: 'application/javascript' }))).then(() => {
        const n = new AudioWorkletNode(ac, 'tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
        n.port.onmessage = e => window.__tapBuf.push(e.data); g.connect(n); const z = ac.createGain(); z.gain.value = 0; n.connect(z); z.connect(ac.destination); window.__tapReady = ac.currentTime });
    }
    return g };
};
// onsets on the captured stream: rectified first difference, 1 ms peak envelope, a sharp rise over the last 8 ms, refractory period
function onsets(frames, sr, minGap) {
  frames.sort((a, b) => a.f - b.f); const start = frames.length ? frames[0].f : 0, N = frames.length ? frames[frames.length - 1].f + 128 - start : 0, x = new Float32Array(N);
  let missing = 0, exp = start; for (const fr of frames) { if (fr.f !== exp) missing += fr.f - exp; x.set(fr.d, fr.f - start); exp = fr.f + fr.d.length }
  const w = Math.round(sr * 0.001), env = new Float32Array(Math.ceil(N / w));
  for (let i = 1; i < N; i++) { const v = Math.abs(x[i] - x[i - 1]), j = (i / w) | 0; if (v > env[j]) env[j] = v }
  // threshold: a fraction of the median loudness peak per 0.5 s window, so one loud glitch cannot hide the hits
  const wins = []; for (let j = 0; j < env.length; j += 500) { let m = 0; for (let k = j; k < Math.min(env.length, j + 500); k++) m = Math.max(m, env[k]); if (m > 0) wins.push(m) } wins.sort((a, b) => a - b);
  const thr = (wins[wins.length >> 1] || 0) * 0.08, back = 8, gap = Math.round(minGap * 1000), out = []; let last = -1e9;
  for (let j = back; j < env.length; j++) { let pm = 0; for (let k = j - back; k < j - 1; k++) pm = Math.max(pm, env[k]);
    if (env[j] > thr && env[j] > 3 * pm && j - last > gap) { // refine to the first sample over half the window peak
      let i0 = j * w; const lim = Math.min(N, (j + 1) * w); let m = 0; for (let i = j * w; i < lim; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1] || 0));
      for (let i = j * w; i < lim; i++) if (Math.abs(x[i] - x[i - 1]) >= m * 0.5) { i0 = i; break }
      out.push((start + i0) / sr); last = j } }
  return { on: out, missing, secs: N / sr };
}
async function measure(browser, url, { secs = 60, cpu = 6, latency = 400, change = null, minGap = 0.12, jank = 60 }) {
  const ctx = await browser.newContext(); const p = await ctx.newPage(); await p.addInitScript(TAP_INIT);
  await p.addInitScript(() => { try { localStorage.setItem('chmaGate', 'cc4e6ddd43692b4072bc164e645ceea2d471f89b4168fc7b1443e21d127652c2') } catch (e) {} });
  const cdp = await ctx.newCDPSession(p); await p.goto(url); await p.waitForFunction(() => window.__sm);
  await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: 60 * 1024, uploadThroughput: 30 * 1024 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  // main-thread jank like a busy Notion page: a 'jank' ms busy loop every 250 ms
  if (jank) await p.evaluate(j => { setInterval(() => { const e = performance.now() + j; while (performance.now() < e); }, 250) }, jank);
  await p.click('#go'); const t0 = Date.now();
  if (change) { await p.waitForTimeout(change.at * 1000); await p.evaluate(v => { const s = document.getElementById('slider'); s.value = v; s.dispatchEvent(new Event('input')) }, change.bpm) }
  await p.waitForTimeout(Math.max(0, secs * 1000 - (Date.now() - t0)));
  const data = await p.evaluate(() => ({ frames: window.__tapBuf.splice(0), starts: window.__loopStarts }));
  const sr = await p.evaluate(() => { const a = new AudioContext(); const r = a.sampleRate; a.close(); return r });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }); await ctx.close();
  const r = onsets(data.frames, sr, minGap); r.starts = data.starts; return r;
}
// IOI stats against the expected spacing (exp: seconds or a function of time), skipping the first `skip` seconds of the stream
function stats(r, exp, opt = {}) { const on = r.on, io = []; for (let i = 1; i < on.length; i++) io.push({ t: on[i], d: on[i] - on[i - 1], e: typeof exp === 'function' ? exp(on[i - 1]) : exp });
  const use = io.filter(x => !(opt.except && opt.except(x))); const dev = use.map(x => Math.abs(x.d - x.e)), mean = use.reduce((a, x) => a + x.d, 0) / (use.length || 1);
  const jumps = use.filter(x => Math.abs(x.d - x.e) > 0.002);
  return { n: on.length, mean, maxDev: dev.length ? Math.max(...dev) : NaN, jumps: jumps.length, jumpList: jumps.slice(0, 6).map(x => x.t.toFixed(2) + 's:' + (1000 * (x.d - x.e)).toFixed(1) + 'ms'), missing: r.missing, secs: r.secs, loopStarts: (r.starts || []).length, lateStarts: (r.starts || []).filter(x => x.late).length, minLead: (r.starts || []).length ? Math.min(...r.starts.map(x => x.at - x.now)) : null } }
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
  // 8-12. count-in and Speed trainer
  const ONS = (buf, thr) => { const d = buf.getChannelData(0), sr = buf.sampleRate, g = Math.round(0.01 * sr), o = []; let q = g; thr = thr || 0.02;
    for (let i = 0; i < d.length; i++) { if (Math.abs(d[i]) > thr) { if (q >= g) o.push(i / sr); q = 0 } else q++ } return o };
  const WANT = []; for (let b = 0; b < 40; b++) WANT.push(Math.min(108, 80 + 4 * Math.floor(b / 4)));
  { const { p, ctx, errs } = await open(b, '?pk=1&pre=rock&bpm=80&ci=1&tr=1&trg=108&tri=4&trb=4&snd=click', SAVED);
    ok(JSON.stringify(await p.evaluate(() => window.__sm.climb(40))) === JSON.stringify(WANT), 'Speed trainer: 40 bars = 80x4, 84x4 ... 104x4, then 108 held');
    await p.click('#go'); await p.waitForFunction(() => window.__sm.segs().length > 2, null, { timeout: 10000 }); await p.waitForTimeout(400);
    const lbl = await p.textContent('#bpmLbl');
    const r = await p.evaluate(ONSs => { const ONS = eval(ONSs), S = window.__sm.segs(), runAt = window.__sm.runAt(), bl = x => x.total * x.per;
      const g = S.find(x => !x.ci && x.b0 === 0), ci = S.find(x => x.ci), on = [];
      S.forEach(x => { const o = ONS(x.buf), n = x.bars == null ? 2 : x.bars; for (let j = 0; j < n; j++) o.forEach(t => on.push({ t: x.at + j * bl(x) + t, per: x.per * (x.ci ? x.k : 1) })) });
      on.sort((a, b) => a.t - b.t); const iois = []; for (let i = 1; i < on.length; i++) iois.push({ d: on[i].t - on[i - 1].t, want: on[i - 1].per, at: on[i].t });
      const seams = S.slice(1).map(x => x.at), seamIoi = iois.filter(i => seams.some(s => Math.abs(i.at - s) < 0.01));
      const cont = S.every((x, i) => i === 0 || Math.abs(S[i - 1].end - x.at) < 1e-9);
      return { first: g.at - runAt, ciAt: ci.at - runAt, ciOn: ONS(ci.buf), gOn0: ONS(g.buf)[0], bpms: S.map(x => x.bpm + (x.ci ? 'c' : '') + 'x' + (x.bars == null ? 'inf' : x.bars)).join(' '),
        worst: Math.max(...iois.map(i => Math.abs(i.d - i.want))), seams: seamIoi.map(i => i.d.toFixed(4) + '/' + i.want.toFixed(4)), n: iois.length, cont,
        same: ci.buf.getChannelData(0).slice(0, 2000).join() === g.buf.getChannelData(0).slice(0, 2000).join() } }, ONS.toString());
    ok(Math.abs(r.ciAt) < 1e-9 && Math.abs(r.first - 3) < 1e-6, 'Count-in: first groove hit lands 1 bar (3.000 s at 80) after the count-in starts (measured ' + r.first.toFixed(6) + ' s)');
    ok(r.ciOn.length === 4 && r.ciOn.every((t, i) => Math.abs(t - i * 0.75) < 0.002) && r.gOn0 < 0.002 && !r.same, 'Count-in: 4 clicks 0.75 s apart, its own sound, groove starts on sample 0 (count-in onsets ' + r.ciOn.map(t => t.toFixed(3)).join(' ') + ')');
    ok(r.bpms === '80cx1 80x4 84x4 88x4 92x4 96x4 100x4 104x4 108xinf', 'Speed trainer schedule: ' + r.bpms);
    ok(r.cont && r.worst < 0.002, 'No gap or double hit: segments butt exactly; ' + r.n + ' inter-onset intervals, worst error ' + (r.worst * 1000).toFixed(2) + ' ms; seams (got/want s): ' + r.seams.join(' '));
    ok(lbl === 'COUNT-IN', 'Display shows COUNT-IN during the count-in (got ' + lbl + ')');
    const g4 = await p.evaluate(() => window.__sm.segs().find(x => x.bpm === 84).at);
    await p.waitForFunction(t => { const c = window.__sm.state().loop; return c && c.now > t + 0.15 }, g4, { timeout: 30000 });
    const shown = await p.textContent('#bpm'), lb2 = await p.textContent('#bpmLbl');
    ok(shown === '84' && lb2 === 'BEATS PER MINUTE', 'Display climbs live: 84 after the first 4 bars (got ' + shown + ', ' + lb2 + ')');
    await p.click('#go'); ok(await p.textContent('#bpm') === '80', 'Stop resets the display to the start speed 80');
    ok(!errs.length, 'count-in/climb: no page errors ' + errs.join('; ')); await ctx.close() }
  // a setting changed mid-climb takes over on the next bar line and the climb carries on; a speed change by hand holds that speed
  { const { p, ctx } = await open(b, '?pk=1&pre=rock&bpm=80&ci=1&tr=1&trg=108&tri=4&trb=4&snd=click', SAVED);
    await p.click('#go'); await p.waitForFunction(() => window.__sm.segs().length > 2, null, { timeout: 10000 });
    const g0 = await p.evaluate(() => window.__sm.segs().find(x => !x.ci && x.b0 === 0).at);
    await p.waitForFunction(t => window.__sm.state().loop.now > t + 1.2, g0, { timeout: 15000 });
    await p.selectOption('#snd', 'wood'); await p.waitForTimeout(500);
    const r = await p.evaluate(g0 => { const S = window.__sm.segs(); return { first: S[0].at - g0, b0: S[0].b0, bpms: S.map(x => x.bpm + 'x' + (x.bars == null ? 'inf' : x.bars)).join(' ') } }, g0);
    ok(Math.abs(r.first - 3) < 1e-6 && r.b0 === 1 && r.bpms === '80x3 84x4 88x4 92x4 96x4 100x4 104x4 108xinf', 'Sound change mid-climb: new bars from the next bar line (+' + r.first.toFixed(6) + ' s, bar ' + r.b0 + '), climb continues: ' + r.bpms);
    await p.click('#plus'); await p.waitForTimeout(600);
    const h = await p.evaluate(() => window.__sm.segs().map(x => x.bpm + 'x' + (x.bars == null ? 'inf' : x.bars)).join(' '));
    ok(h === '81xinf', 'Speed change by hand mid-climb holds the new speed (got ' + h + ')'); await ctx.close() }
  // Fever Dream exactly as the song page links it (Drum beat; samples load during the count-in and re-plan from the next bar line)
  { const { p, ctx } = await open(b, '?pk=1&pre=rock&bpm=80&ci=1&tr=1&trg=108&tri=4&trb=4&fe=4&first=beep', SAVED);
    await p.click('#go'); await p.waitForFunction(() => window.__sm.state().loaded.includes('kick_4'), null, { timeout: 15000 }); await p.waitForTimeout(1200);
    const r = await p.evaluate(() => { const S = window.__sm.segs(), g = S.find(x => !x.ci && x.b0 === 0) || S.find(x => !x.ci);
      return { bpms: S.map(x => x.bpm + (x.ci ? 'c' : '') + 'x' + (x.bars == null ? 'inf' : x.bars) + '@' + x.b0).join(' '), first: g.at - window.__sm.runAt(), b0: g.b0,
        cont: S.every((x, i) => i === 0 || Math.abs(S[i - 1].end - x.at) < 1e-9), kick0: Math.max(...Array.from(g.buf.getChannelData(0).slice(0, 200)).map(Math.abs)) } });
    ok(r.b0 === 0 && Math.abs(r.first - 3) < 1e-6 && r.cont && /84x4@4 .*108xinf@28$/.test(r.bpms), 'Fever Dream link: count-in 1 bar, groove at +' + r.first.toFixed(6) + ' s, climb ' + r.bpms);
    ok(r.kick0 > 0.05, 'Fever Dream link: the groove bar starts with a hit on sample 0 (peak ' + r.kick0.toFixed(3) + ')'); await ctx.close() }
  // 12. old links and saved settings
  { const { p, ctx } = await open(b, '?pk=1&pre=click&bpm=70', Object.assign({}, SAVED, { ci: 2, tr: true, trg: 150 }));
    const s = (await p.evaluate(UI)).s; await p.click('#go'); await p.waitForFunction(() => window.__sm.segs().length, null, { timeout: 10000 });
    const n = await p.evaluate(() => window.__sm.segs().map(x => x.bpm + (x.ci ? 'c' : '') + (x.bars == null ? 'inf' : x.bars)).join(' '));
    ok(s.ci === 0 && !s.tr && n === '70inf', 'Song link without ci/tr: no count-in, no climb, even with a saved 2-bar count-in and trainer (got ' + n + ')'); await ctx.close() }
  { const { p, ctx } = await open(b, '', Object.assign({}, SAVED, { ci: 2, tr: true, trg: 150, tri: 5, trb: 8 })); const s = (await p.evaluate(UI)).s;
    ok(s.ci === 2 && s.tr && s.trg === 150 && s.tri === 5 && s.trb === 8 && !(await p.$eval('#trRow', e => e.hidden)), 'Plain visit restores count-in 2 bars and the Speed trainer (150, +5, every 8 bars)'); await ctx.close() }
  // 13. Speed counts
  const IOI = async (q, saved) => { const { p, ctx } = await open(b, q, saved); await p.click('#go'); await p.waitForFunction(() => window.__sm.state().loop, null, { timeout: 10000 });
    const r = await p.evaluate(ONSs => { const ONS = eval(ONSs), L = window.__sm.state().loop, o = ONS(L.buf); return { d: (o[o.length - 1] - o[0]) / (o.length - 1), n: o.length, bu: window.__sm.state().bu, hint: document.getElementById('hint8').textContent, row: !document.getElementById('buRow').hidden } }, ONS.toString());
    await ctx.close(); return r };
  { const e = await IOI('?ts=9/8&bpm=70&bu=8&snd=click'), d = await IOI('?ts=9/8&bpm=70&bu=dq&snd=click'), bare = await IOI('?ts=9/8&bpm=70&snd=click');
    ok(e.n === 9 && Math.abs(e.d - 60 / 70) < 0.001 && e.bu === 'e' && /counts eighth notes/.test(e.hint) && e.row, '9/8 at 70, bu=8: 9 clicks ' + e.d.toFixed(4) + ' s apart (want ' + (60 / 70).toFixed(4) + '), hint "' + e.hint + '"');
    ok(d.n === 9 && Math.abs(d.d - 60 / 210) < 0.001 && d.bu === 'dq' && /dotted quarter/.test(d.hint), '9/8 at 70, bu=dq: clicks ' + d.d.toFixed(4) + ' s apart (want ' + (60 / 210).toFixed(4) + ')');
    ok(bare.bu === 'dq' && Math.abs(bare.d - 60 / 210) < 0.001, 'Bare ts=9/8 link keeps the dotted quarter (' + bare.d.toFixed(4) + ' s)');
    const old = await IOI('', { bpm: 70, ts: '9/8', sub: 1, snd: 'click', vol: 80 }), fresh = await IOI('', null);
    ok(old.bu === 'dq' && Math.abs(old.d - 60 / 210) < 0.001, 'Settings saved before 2026-12-02.3 restore 9/8 as dotted quarter (' + old.d.toFixed(4) + ' s)');
    const { p, ctx } = await open(b, '', null); await p.selectOption('#ts', '12/8'); const f = await p.evaluate(() => [window.__sm.state().bu, document.getElementById('slider').max]);
    await p.selectOption('#bu', 'dq'); const g = await p.evaluate(() => [window.__sm.state().bpm, window.__sm.state().bu]); await p.selectOption('#bu', 'e'); const h = await p.evaluate(() => window.__sm.state().bpm);
    ok(fresh.bu === 'e' && f[0] === 'e' && f[1] === '400', 'Fresh start counts 8ths; 12/8 by hand shows Speed counts 8ths and a slider up to 400 (got ' + f + ')');
    ok(g[1] === 'dq' && h === g[0] * 3, 'Switching the unit keeps the actual speed (' + h + ' eighths = ' + g[0] + ' dotted quarters)'); await ctx.close() }
  // 14. baseline: the audited song links render the same groove bar as before
  if (BASE) { const LINKS = ['pre=sixeight&bpm=60&ci=1&fe=4', 'pre=waltz&bpm=70&ci=1', 'pre=shuffle&bpm=80&ci=1', 'pre=jazz&bpm=120&ci=1', 'pre=rock&bpm=80&ci=1', 'pre=funk&bpm=80&ci=1',
      'pre=motown&bpm=80&ci=1', 'pre=ballad&bpm=70&ci=1', 'pre=salsa&bpm=90&ci=1', 'pre=half&bpm=70&ci=1', 'pre=neosoul&bpm=65&ci=1', 'pre=boombap&bpm=75&ci=1', 'pre=baiao&bpm=80&ci=1',
      'pre=click&bpm=70', 'pre=click8&bpm=60', 'pre=pop&bpm=80', 'pre=bluerondo&bpm=140', 'pre=mjafro&bpm=60', 'pre=slowblues&bpm=50', 'pre=jbshuf&bpm=60', 'pre=p78&bpm=90',
      'ts=6/8&bpm=60', 'ts=9/8&bpm=70', 'ts=12/8&bpm=50', 'beats=6&bpm=60'];
    const bar = async (u, q) => { const { p, ctx } = await open(b, '?pk=1&' + q, SAVED, u); await p.click('#go'); await p.waitForFunction(() => window.__sm.state().loop, null, { timeout: 10000 }); await p.waitForTimeout(3000);
      const d = await p.evaluate(() => Array.from(window.__sm.state().loop.buf.getChannelData(0))); await ctx.close(); return d };
    for (const q of LINKS) { const [x, y] = [await bar(BASE, q), await bar(url, q)]; let m = x.length === y.length ? 0 : 1; for (let i = 0; i < Math.min(x.length, y.length); i++) m = Math.max(m, Math.abs(x[i] - y[i]));
      ok(m < 1e-6, q + ': groove bar identical to the baseline (' + (x.length === y.length ? 'same length, max diff ' + m.toExponential(1) : 'length ' + x.length + ' vs ' + y.length) + ')') } }
  // 16-21. beat grid (2026-12-02.5)
  const LOOP = async (q, saved) => { const { p, ctx, errs } = await open(b, q, saved); await p.click('#go'); await p.waitForFunction(() => window.__sm.state().loop, null, { timeout: 10000 }); await p.waitForTimeout(2500);
    const d = await p.evaluate(() => { const L = window.__sm.state().loop; return { d: Array.from(L.buf.getChannelData(0)), sr: L.buf.sampleRate } }); await ctx.close(); d.errs = errs; return d };
  const onsetsOf = (d, sr, thr) => { const g = Math.round(0.01 * sr), o = []; let q = g; for (let i = 0; i < d.length; i++) { if (Math.abs(d[i]) > (thr || 0.02)) { if (q >= g) o.push(i / sr); q = 0 } else q++ } return o };
  const maxDiff = (x, y) => { let m = x.length === y.length ? 0 : 1; for (let i = 0; i < Math.min(x.length, y.length); i++) m = Math.max(m, Math.abs(x[i] - y[i])); return m };
  { for (const [q, want] of [['ts=4/4', '3111'], ['ts=7/8', '3121210'.replace('0', '1')], ['ts=9/8a', '312121211'], ['ts=12/8', '311211211211'], ['ts=5/4', '31121']]) {
      const { p, ctx } = await open(b, '?' + q, null); const r = await p.evaluate(() => ({ lv: window.__sm.state().lv, n: document.getElementById('grid').children.length }));
      ok(r.lv === want && r.n === want.length, 'Grid defaults ' + q + ': ' + r.n + ' columns, levels ' + r.lv + ' (want ' + want + ')'); await ctx.close() }
    for (const [q, lv] of [['?ts=4/4&bpm=100&snd=click&sub=2', '3111'], ['?ts=7/8&bpm=180&snd=wood', '3121211'], ['?ts=4/4&bpm=90&snd=drums&sub=2', '3111'], ['?ts=12/8&bpm=50&snd=ride&bu=dq', '311211211211']]) {
      const x = await LOOP(q, null), y = await LOOP(q + '&lv=' + lv, null), m = maxDiff(x.d, y.d);
      ok(m < 1e-6, 'Explicit default lv=' + lv + ' renders the same bar as no lv (' + q + ', max diff ' + m.toExponential(1) + ')') } }
  { const near = (o, ts) => ts.every(t => o.some(x => Math.abs(x - t) < 0.003)) && o.every(x => ts.some(t => Math.abs(x - t) < 0.003));
    const a = await LOOP('?ts=4/4&bpm=120&snd=click&sub=1&lv=3010', null), oa = onsetsOf(a.d, a.sr);
    ok(near(oa, [0, 1]), 'lv=3010, quarters: onsets only on beats 1 and 3 (got ' + oa.map(t => t.toFixed(3)).join(' ') + ')');
    const e = await LOOP('?ts=4/4&bpm=120&snd=click&sub=2&lv=3010', null), oe = onsetsOf(e.d, e.sr);
    ok(near(oe, [0, 0.25, 1, 1.25]), 'lv=3010, 8ths: a silent beat silences its subdivisions (onsets ' + oe.map(t => t.toFixed(3)).join(' ') + ')');
    // the Drum beat: the kick rings on past the beat, so "silent" = no new attack: the 30 ms after beats 2 and 4 are no louder than the 30 ms before
    const dr = await LOOP('?ts=4/4&bpm=120&snd=drums&sub=1&lv=3010', null), w = Math.round(0.03 * dr.sr), N = dr.d.length, pk = (a, b) => { let m = 0; for (let i = a; i < b; i++) m = Math.max(m, Math.abs(dr.d[(i + N) % N])); return m };
    const rise = [0, 1, 2, 3].map(i => { const t = Math.round(i * 0.5 * dr.sr); return pk(t, t + w) / Math.max(1e-9, pk(t - w, t)) });
    ok(rise[0] > 2 && rise[2] > 2 && rise[1] <= 1.05 && rise[3] <= 1.05, 'lv=3010, Drum beat: new hits on beats 1 and 3 only (level after/before each beat ' + rise.map(v => v.toFixed(2)).join(' ') + ')');
    ok(!a.errs.length && !e.errs.length && !dr.errs.length, 'lv=3010: no page errors') }
  { const A = await LOOP('?ts=4/4&bpm=120&snd=click&sub=1&lv=3210&l3=clave&l2=wood&l1=beep', null), sr = A.sr, per = 0.5, win = Math.round(0.04 * sr);
    const seg = (d, i) => d.slice(Math.round(i * per * sr), Math.round(i * per * sr) + win);
    const ref = { 0: await LOOP('?ts=4/4&bpm=120&snd=clave&sub=1&lv=3333', null), 1: await LOOP('?ts=4/4&bpm=120&snd=wood&sub=1&lv=2222', null), 2: await LOOP('?ts=4/4&bpm=120&snd=click&sub=1&lv=1111&l1=beep', null) };
    const same = [0, 1, 2].map(i => maxDiff(seg(A.d, i), seg(ref[i].d, i)));
    ok(same.every(m => m < 1e-6), 'Level sounds: beat 1 (level 3) = Claves, beat 2 (level 2) = Woodblock, beat 3 (level 1) = Beep, sample for sample (max diffs ' + same.map(m => m.toExponential(1)).join(' ') + ')');
    // pitch: the strongest of the candidate pitches in each beat's first 40 ms (Claves 2700 Hz at level 3, Woodblock 1050 at level 2, Beep 1760)
    const F = [2700, 1050, 1760, 1175, 880], pow = (x, f) => { let re = 0, im = 0; for (let n = 0; n < x.length; n++) { const a = 2 * Math.PI * f * n / sr; re += x[n] * Math.cos(a); im += x[n] * Math.sin(a) } return re * re + im * im };
    const top = [0, 1, 2].map(i => { const x = seg(A.d, i); return F.reduce((m, f) => pow(x, f) > pow(x, m) ? f : m, F[0]) }), q3 = Math.max(...seg(A.d, 3).map(Math.abs));
    ok(JSON.stringify(top) === '[2700,1050,1760]' && q3 < 1e-4, 'Level sounds by pitch: ' + top.join(' / ') + ' Hz (want 2700 / 1050 / 1760), level-0 beat 4 silent (peak ' + q3.toExponential(1) + ')');
    const B = await LOOP('?ts=4/4&bpm=120&snd=wood&sub=1', null), C2 = await LOOP('?ts=4/4&bpm=120&snd=wood&sub=1&l3=same&l2=same&l1=same', null);
    ok(maxDiff(B.d, C2.d) < 1e-6, 'Level sounds "Same sound" render the plain Sound bar exactly') }
  { const { p, ctx, errs } = await open(b, '?ts=4/4&bpm=120&snd=click', null); const col = n => p.locator('#grid .col').nth(n), lab = n => col(n).getAttribute('aria-label');
    const seq = [await lab(1)]; for (let k = 0; k < 4; k++) { await col(1).click(); seq.push(await lab(1)) }
    ok(JSON.stringify(seq) === JSON.stringify(['Beat 2, level 1 of 3', 'Beat 2, level 0 of 3', 'Beat 2, level 3 of 3', 'Beat 2, level 2 of 3', 'Beat 2, level 1 of 3']), 'Tap cycles 1 -> 0 -> 3 -> 2 -> 1 with aria-labels (' + seq.join(' | ') + ')');
    await col(0).click(); const c0 = await p.evaluate(() => window.__sm.state().lv); await col(0).focus(); await p.keyboard.press('Enter'); const c1 = await p.evaluate(() => window.__sm.state().lv);
    await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowUp'); const c2 = await p.evaluate(() => [window.__sm.state().lv, window.__sm.state().bpm]);
    await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowRight'); const fo = await p.evaluate(() => document.activeElement.getAttribute('aria-label'));
    ok(c0 === '2111' && c1 === '1111' && c2[0] === '3111' && c2[1] === 120 && /^Beat 2,/.test(fo), 'Keyboard: click 3->2 (' + c0 + '), Enter 2->1 (' + c1 + '), Up x2 -> 3 without touching the speed (' + c2 + '), Right moves to ' + fo);
    const st = await p.evaluate(() => JSON.parse(localStorage.getItem('chma-simple-metronome')));
    ok(st && st.lv === '2111' && st.lvTs === '4/4', 'Grid changes save (lv ' + (st && st.lv) + ')');
    await p.click('#go'); await p.waitForFunction(() => window.__sm.state().loop, null, { timeout: 10000 }); await p.waitForTimeout(400);
    const b0 = await p.evaluate(() => window.__sm.state().loop.buf); await col(3).click(); await col(3).click(); await p.waitForTimeout(900);
    const r = await p.evaluate(b0 => { const L = window.__sm.state().loop, d = L.buf.getChannelData(0), sr = L.buf.sampleRate; let m = 0; for (let i = Math.round(1.5 * sr); i < Math.round(1.6 * sr); i++) m = Math.max(m, Math.abs(d[i])); return { lv: window.__sm.state().lv, m } });
    const on = await p.evaluate(() => [...document.querySelectorAll('#grid .col')].some(c => c.classList.contains('on')));
    ok(r.lv === '2113' && r.m > 0.05 && on, 'While playing: a tap re-renders the bar (beat 4 now level 3, peak ' + r.m.toFixed(3) + '); the playing beat is highlighted');
    ok(!errs.length, 'Grid taps: no page errors ' + errs.join('; ')); await ctx.close() }
  { const q = '?ts=7/8&bpm=150&snd=click&lv=3102103&l3=cow&l2=wood&l1=clave';
    const { p, ctx } = await open(b, q, null); const u = await p.evaluate(() => { const s = window.__sm.state(), v = id => document.getElementById(id).value; return { lv: s.lv, ls: s.ls, m: [v('l3'), v('l2'), v('l1')], dots: [...document.getElementById('grid').children].map(c => c.dataset.l).join('') } });
    ok(u.lv === '3102103' && u.dots === '3102103' && u.ls[3] === 'cow' && u.ls[2] === 'wood' && u.ls[1] === 'clave' && u.m.join() === 'cow,wood,clave', 'Link lv=3102103&l3=cow&l2=wood&l1=clave reaches the state, grid and menus (' + u.lv + ', ' + u.m + ')');
    await p.selectOption('#l1', 'beep'); const st = await p.evaluate(() => JSON.parse(localStorage.getItem('chma-simple-metronome'))); await ctx.close();
    ok(st.lv === '3102103' && st.lvTs === '7/8' && st.l3 === 'cow' && st.l2 === 'wood' && st.l1 === 'beep', 'Saved: lv ' + st.lv + ' (' + st.lvTs + '), l3 ' + st.l3 + ', l2 ' + st.l2 + ', l1 ' + st.l1);
    const v = await open(b, '', st); const s2 = await v.p.evaluate(() => window.__sm.state()); await v.ctx.close();
    ok(s2.ts === '7/8' && s2.lv === '3102103' && s2.ls[3] === 'cow' && s2.ls[1] === 'beep', 'Plain visit restores the grid and level sounds (' + s2.lv + ', ' + JSON.stringify(s2.ls) + ')');
    const pr = await open(b, '?pk=1&pre=p78&bpm=90', st); const s3 = await pr.p.evaluate(() => window.__sm.state()); await pr.ctx.close();
    ok(s3.ts === '7/8' && s3.lv === '3121211' && s3.ls[3] === 'same' && s3.ls[1] === 'same', 'pre= link without lv: default grid and Same sound over a saved custom grid (' + s3.lv + ')');
    const pl = await open(b, '?pk=1&pre=rock&bpm=80&lv=3010&l3=cow', st); const s4 = await pl.p.evaluate(() => window.__sm.state()); await pl.ctx.close();
    ok(s4.lv === '3010' && s4.ls[3] === 'cow' && s4.ls[2] === 'same', 'pre= link naming lv and l3 keeps them (' + s4.lv + ', l3 ' + s4.ls[3] + ')');
    const t = await open(b, '?ts=4/4&lv=3010', null); await t.p.selectOption('#ts', '7/8'); const s5 = await t.p.evaluate(() => [window.__sm.state().lv, document.getElementById('grid').children.length]);
    await t.p.selectOption('#ts', '4/4'); const s6 = await t.p.evaluate(() => window.__sm.state().lv); await t.ctx.close();
    ok(s5[0] === '3121211' && s5[1] === 7 && s6 === '3111', 'Time signature change by hand resets the grid (7/8 -> ' + s5 + ', back to 4/4 -> ' + s6 + ')');
    const sh = await open(b, '?ts=4/4&lv=30', null); const s7 = await sh.p.evaluate(() => window.__sm.state().lv); await sh.ctx.close();
    ok(s7 === '3011', 'A short lv fills the rest with the defaults (lv=30 in 4/4 -> ' + s7 + ')') }
  { const res = []; for (const W of [375, 390, 430]) for (const q of ['?ts=4/4', '?ts=12/8']) { const ctx = await b.newContext({ viewport: { width: W, height: 800 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }), p = await ctx.newPage();
      await p.addInitScript(([GK, GH]) => localStorage.setItem(GK, GH), [GATE_KEY, GATE_HASH]); await p.goto(at(q)); await p.waitForFunction(() => window.__sm);
      const r = await p.evaluate(() => { const c = [...document.querySelectorAll('#grid .col')].map(e => e.getBoundingClientRect()); return { sw: document.documentElement.scrollWidth, iw: innerWidth, h: Math.min(...c.map(x => x.height)), w: Math.min(...c.map(x => x.width)), right: Math.max(...c.map(x => x.right)), lvr: Math.max(...[...document.querySelectorAll('.lvrow select, .lvrow input')].map(e => e.getBoundingClientRect().right)) } });
      res.push({ W, q, ...r }); await ctx.close() }
    ok(res.every(r => r.sw <= r.iw && r.right <= r.iw && r.h >= 44 && r.lvr <= r.iw), 'Phone layout: no horizontal overflow, beat columns >= 44 px tall (' + res.map(r => r.W + ' ' + r.q.slice(4) + ': ' + Math.round(r.w) + 'x' + Math.round(r.h)).join(', ') + ')') }
  // 22. the four new sounds, every level
  { for (const [snd, need] of [['timp', ['timph', 'timpl']], ['toms', ['tomh', 'toml']], ['snare', ['snr']], ['bongo', ['bongh', 'bongl']]]) {
      const { p, ctx, errs } = await open(b, '?ts=4/4&bpm=100&sub=2&lv=3211&snd=' + snd, null); await p.click('#go'); await p.waitForFunction(() => window.__sm.state().loop, null, { timeout: 15000 }); await p.waitForTimeout(800);
      const r = await p.evaluate(() => { const s = window.__sm.state(), L = s.loop.buf, d = L.getChannelData(0), sr = L.sampleRate, per = 0.3;
        // each 8th step's attack: the peak in its first 20 ms over the peak in the 20 ms before it (sounds ring on, so a hit is a jump)
        const pk = (a, b) => { let m = 0; for (let i = a; i < b; i++) m = Math.max(m, Math.abs(d[(i + d.length) % d.length])); return m };
        const steps = []; for (let k = 0; k < 8; k++) { const t = Math.round(k * per * sr), w = Math.round(0.02 * sr); steps.push(+(pk(t, t + w) / Math.max(1e-6, pk(t - w, t - 2))).toFixed(2)) }
        return { loaded: s.loaded, steps, peak: pk(0, d.length) } });
      ok(need.every(n => r.loaded.includes(n)) && r.steps.every(x => x > 1.3) && r.peak > 0.05 && !errs.length, snd + ': recordings ' + need.join('+') + ' loaded, a hit on every level and subdivision (attack ratios ' + r.steps.join(' ') + ', peak ' + r.peak.toFixed(2) + ')');
      await ctx.close() }
    // high drum on level 3, low drum elsewhere: level 3 as a level sound = the main sound at level 3
    const A = await LOOP('?ts=4/4&bpm=120&snd=click&sub=1&lv=3000&l3=toms', null), B = await LOOP('?ts=4/4&bpm=120&snd=toms&sub=1&lv=3000', null), C1 = await LOOP('?ts=4/4&bpm=120&snd=toms&sub=1&lv=1000', null);
    const w = Math.round(0.08 * A.sr), seg0 = d => d.slice(0, w), m3 = maxDiff(seg0(A.d), seg0(B.d)), m1 = maxDiff(seg0(B.d), seg0(C1.d));
    ok(m3 < 1e-6 && m1 > 0.01, 'Toms: level 3 is the high tom (as a level sound and as the Sound, diff ' + m3.toExponential(1) + '); level 1 is a different drum (diff ' + m1.toFixed(3) + ')') }
  // 23. level volumes
  { const base = await LOOP('?ts=4/4&bpm=120&snd=wood&sub=1&lv=3211', null), half = await LOOP('?ts=4/4&bpm=120&snd=wood&sub=1&lv=3211&v2=50', null), full = await LOOP('?ts=4/4&bpm=120&snd=wood&sub=1&lv=3211&v3=100&v2=100&v1=100', null);
    const sr = base.sr, sl = (d, i) => d.slice(Math.round(i * 0.5 * sr), Math.round((i + 1) * 0.5 * sr)); let r2 = 0, other = 0;
    const b1 = sl(base.d, 1), h1 = sl(half.d, 1); for (let i = 0; i < b1.length; i++) r2 = Math.max(r2, Math.abs(h1[i] - 0.5 * b1[i]));
    for (const i of [0, 2, 3]) other = Math.max(other, maxDiff(sl(base.d, i), sl(half.d, i)));
    ok(r2 < 1e-6 && other < 1e-6 && Math.max(...b1.map(Math.abs)) > 0.05, 'v2=50: beat 2 (level 2) at exactly half (max error ' + r2.toExponential(1) + '), beats 1, 3 and 4 unchanged (' + other.toExponential(1) + ')');
    ok(maxDiff(base.d, full.d) < 1e-6, 'v3=v2=v1=100 renders the default bar exactly');
    const z = await LOOP('?ts=4/4&bpm=120&snd=wood&sub=1&lv=3211&v3=0', null); const z0 = Math.max(...sl(z.d, 0).map(Math.abs));
    ok(z0 < 1e-6 && Math.max(...sl(z.d, 1).map(Math.abs)) > 0.05, 'v3=0 silences beat 1 (peak ' + z0.toExponential(1) + '), the others still play');
    const { p, ctx, errs } = await open(b, '?ts=4/4&v3=30&v1=75', null);
    const u = await p.evaluate(() => ({ s: window.__sm.state().lvol, sl: ['v3', 'v2', 'v1'].map(i => +document.getElementById(i).value) }));
    await p.evaluate(() => { const e = document.getElementById('v2'); e.value = 40; e.dispatchEvent(new Event('input')) });
    const st = await p.evaluate(() => JSON.parse(localStorage.getItem('chma-simple-metronome'))); await ctx.close();
    ok(u.s[3] === 30 && u.s[2] === 100 && u.s[1] === 75 && u.sl.join() === '30,100,75' && st.v3 === 30 && st.v2 === 40 && st.v1 === 75, 'Level volumes: link v3=30&v1=75 -> sliders ' + u.sl + ', moving Level 2 to 40 saves v3/v2/v1 ' + [st.v3, st.v2, st.v1]);
    const v = await open(b, '', st), s2 = await v.p.evaluate(() => window.__sm.state().lvol); await v.ctx.close();
    const q = await open(b, '?pk=1&pre=click&bpm=70', st), s3 = await q.p.evaluate(() => window.__sm.state().lvol); await q.ctx.close();
    ok(s2[3] === 30 && s2[2] === 40 && s2[1] === 75 && s3[3] === 100 && s3[2] === 100 && s3[1] === 100, 'Plain visit restores the level volumes (' + [s2[3], s2[2], s2[1]] + '); a pre= link without them is 100 (' + [s3[3], s3[2], s3[1]] + ')');
    ok(!errs.length, 'Level volumes: no page errors') }
  // 15. real-output timing under phone-like conditions
  if (TSECS) { const CASES = [['9/8 (2+2+2+3) click at 70', '?ts=9/8a&bpm=70&snd=click', 60 / 70], ['9/8 compound ride at 70', '?ts=9/8&bpm=70&snd=ride&bu=dq', 60 / 210],
      ['4/4 drums at 120', '?ts=4/4&bpm=120&snd=drums&sub=1', 0.5], ['4/4 drums 120 -> 100 halfway', '?ts=4/4&bpm=120&snd=drums&sub=1', 'chg']];
    for (const [name, q, exp] of CASES) { const chg = exp === 'chg' ? { at: TSECS / 2, bpm: 100 } : null, r = await measure(b, at(q), { secs: TSECS, change: chg }); let st, seam = '';
      if (chg) { const on = r.on, k = on.findIndex((t, i) => i && on[i] - on[i - 1] > 0.55), tc = k > 0 ? on[k - 1] : 1e9; st = stats(r, t => t < tc - 1e-6 ? 0.5 : 0.6); seam = k > 0 ? ', tempo change at ' + tc.toFixed(2) + ' s' : ', NO tempo change found' }
      else st = stats(r, exp);
      ok(st.n > TSECS * 0.5 / (typeof exp === 'number' ? exp : 0.5) && st.maxDev < 0.002 && !st.lateStarts && (!chg || seam.indexOf('NO') < 0), 'Real output, ' + name + ': ' + st.n + ' onsets, mean IOI ' + st.mean.toFixed(5) + ' s, max deviation ' + (st.maxDev * 1000).toFixed(2) + ' ms, ' + st.jumps + ' jumps over 2 ms' + (st.jumpList.length ? ' (' + st.jumpList.join(' ') + ')' : '') + ', loop starts ' + st.loopStarts + ', late ' + st.lateStarts + seam) } }
  await b.close(); console.log(fail ? fail + ' check(s) failed' : 'all checks passed'); process.exit(fail ? 1 : 0)
})();
