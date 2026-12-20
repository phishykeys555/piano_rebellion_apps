// Song Dissector: tempo analyzer + audio-to-MIDI (2026-12-20.1). Runs fully on this device; nothing is uploaded.
// Tempo: spectral-flux onsets, autocorrelation for the tempo, dynamic-programming beat tracker (Ellis 2007).
// MIDI: Spotify Basic Pitch (Apache 2.0, models/basic-pitch/nmp.onnx) on onnxruntime-web for pitched parts; band hit detection for drums.
const SR = 22050, FFT = 1024, HOP = 256, FPS = SR / HOP;
const yieldUI = () => new Promise(r => setTimeout(r, 0));

// ---------- decode ----------
export async function decodeMono(src) {
  const ab = typeof src === 'string' ? await fetch(src).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer() }) : await src.arrayBuffer();
  const dc = new OfflineAudioContext(1, 1, SR);
  const d = await new Promise((res, rej) => { const q = dc.decodeAudioData(ab, res, rej); if (q && q.then) q.then(res, rej) });
  const n = d.length, ch = d.numberOfChannels, x = new Float32Array(n);
  for (let c = 0; c < ch; c++) { const a = d.getChannelData(c); for (let i = 0; i < n; i++) x[i] += a[i] / ch }
  return x;
}

// ---------- FFT ----------
const cosT = new Float32Array(FFT / 2), sinT = new Float32Array(FFT / 2), rev = new Uint16Array(FFT), hann = new Float32Array(FFT);
for (let i = 0; i < FFT / 2; i++) { cosT[i] = Math.cos(2 * Math.PI * i / FFT); sinT[i] = -Math.sin(2 * Math.PI * i / FFT) }
for (let i = 0; i < FFT; i++) { let r = 0, v = i; for (let b = 1; b < FFT; b <<= 1) { r = (r << 1) | (v & 1); v >>= 1 } rev[i] = r; hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / FFT) }
function fft(re, im) {
  for (let i = 0; i < FFT; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t } }
  for (let sz = 2; sz <= FFT; sz <<= 1) {
    const h = sz >> 1, st = FFT / sz;
    for (let s = 0; s < FFT; s += sz) for (let k = 0; k < h; k++) {
      const wr = cosT[k * st], wi = sinT[k * st], a = s + k, b = a + h;
      const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
      re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
    }
  }
}

// Onset strength per frame: full band plus low (kick), mid (snare), high (hat) bands. log-compressed spectral flux.
export async function onsetFeatures(x, onProg) {
  const nF = Math.floor(x.length / HOP) + 1, re = new Float32Array(FFT), im = new Float32Array(FFT), prev = new Float32Array(FFT / 2 + 1);
  const out = { full: new Float32Array(nF), low: new Float32Array(nF), mid: new Float32Array(nF), high: new Float32Array(nF), n: nF };
  for (let f = 0; f < nF; f++) {
    const s0 = f * HOP - FFT / 2;
    for (let i = 0; i < FFT; i++) { const j = s0 + i; re[i] = (j >= 0 && j < x.length ? x[j] : 0) * hann[i]; im[i] = 0 }
    fft(re, im);
    let fl = 0, lo = 0, mi = 0, hi = 0;
    for (let k = 1; k <= FFT / 2; k++) {
      const m = Math.log(1 + 5 * Math.hypot(re[k], im[k])), d = m - prev[k]; prev[k] = m;
      if (d > 0) { fl += d; if (k <= 7) lo += d; else if (k <= 116) mi += d; else if (k >= 232 && k <= 464) hi += d }
    }
    out.full[f] = fl; out.low[f] = lo; out.mid[f] = mi; out.high[f] = hi;
    if ((f & 511) === 511) { if (onProg) onProg(f / nF); await yieldUI() }
  }
  return out;
}

// ---------- tempo + beats ----------
function movMean(a, r) { const n = a.length, c = new Float64Array(n + 1); for (let i = 0; i < n; i++) c[i + 1] = c[i] + a[i]; const o = new Float32Array(n); for (let i = 0; i < n; i++) { const lo = Math.max(0, i - r), hi = Math.min(n, i + r + 1); o[i] = (c[hi] - c[lo]) / (hi - lo) } return o }
function finish(beats, dur) {
  const n = beats.length, local = new Float32Array(n);
  for (let i = 0; i < n; i++) { const lo = Math.max(0, i - 2), hi = Math.min(n - 1, i + 2); local[i] = hi > lo ? 60 * (hi - lo) / (beats[hi] - beats[lo]) : 0 }
  const avg = n > 1 ? 60 * (n - 1) / (beats[n - 1] - beats[0]) : 0;
  return { beats, local, avg, bpm: avg, dur };
}
export function analyzeTempo(feat, dur) {
  const full = feat.full, n = full.length, base = movMean(full, Math.round(0.5 * FPS)), O = new Float32Array(n);
  let sq = 0; for (let i = 0; i < n; i++) { const v = Math.max(0, full[i] - base[i]); O[i] = v; sq += v * v }
  const sd = Math.sqrt(sq / n) || 1; for (let i = 0; i < n; i++) O[i] /= sd;
  // autocorrelation over 50-200 BPM, weighted toward 120
  const lagMin = Math.floor(FPS * 60 / 200), lagMax = Math.ceil(FPS * 60 / 50), ac = new Float64Array(2 * lagMax + 2);
  for (let lag = lagMin; lag <= Math.min(2 * lagMax + 1, n - 1); lag++) { let s = 0; for (let i = 0; i + lag < n; i++) s += O[i] * O[i + lag]; ac[lag] = s / (n - lag) }
  let best = lagMin, bs = -1e9;
  for (let lag = lagMin; lag <= lagMax; lag++) {
    const bpm = FPS * 60 / lag, w = Math.exp(-0.5 * Math.log2(bpm / 120) ** 2), sc = (ac[lag] + 0.5 * ac[2 * lag]) * w;
    if (sc > bs) { bs = sc; best = lag }
  }
  let T = best; { const a = ac[best - 1], b = ac[best], c = ac[best + 1], d = a - 2 * b + c; if (d < 0) T = best + 0.5 * (a - c) / d }
  return trackBeats(O, T, dur);
}
function trackBeats(O, T, dur) {
  const n = O.length, C = new Float32Array(n), P = new Int32Array(n).fill(-1), alpha = 60;
  for (let t = 0; t < n; t++) {
    let bv = -1e9, bp = -1;
    for (let p = Math.max(0, Math.ceil(t - 2 * T)); p <= Math.floor(t - T / 2); p++) {
      const v = C[p] - alpha * Math.log((t - p) / T) ** 2; if (v > bv) { bv = v; bp = p }
    }
    if (bp >= 0) { C[t] = O[t] + bv; P[t] = bp } else C[t] = O[t];
  }
  const pk = []; for (let t = 1; t < n - 1; t++) if (C[t] > C[t - 1] && C[t] >= C[t + 1]) pk.push(t);
  if (!pk.length) return finish([], dur);
  const vals = pk.map(t => C[t]).sort((a, b) => a - b), thr = 0.5 * vals[vals.length >> 1];
  let end = pk[pk.length - 1]; for (let i = pk.length - 1; i >= 0; i--) if (C[pk[i]] >= thr) { end = pk[i]; break }
  const fr = []; for (let t = end; t >= 0; t = P[t]) { fr.push(t); if (P[t] < 0) break }
  fr.reverse();
  let m = 0; for (const t of fr) m += O[t]; m /= fr.length || 1;
  while (fr.length > 4 && O[fr[0]] < 0.3 * m) fr.shift();
  while (fr.length > 4 && O[fr[fr.length - 1]] < 0.3 * m) fr.pop();
  return finish(fr.map(t => t / FPS), dur);
}
export function retime(res, how) {
  const b = res.beats; let o = [];
  if (how === 'half') for (let i = 0; i < b.length; i += 2) o.push(b[i]);
  else { for (let i = 0; i < b.length - 1; i++) o.push(b[i], (b[i] + b[i + 1]) / 2); if (b.length) o.push(b[b.length - 1]) }
  return finish(o, res.dur);
}
export function localBpmAt(res, t) {
  const b = res.beats, n = b.length; if (n < 2) return 0;
  if (t <= b[0]) return res.local[0]; if (t >= b[n - 1]) return res.local[n - 1];
  let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (b[m] <= t) lo = m; else hi = m }
  const f = (t - b[lo]) / (b[hi] - b[lo]); return res.local[lo] + f * (res.local[hi] - res.local[lo]);
}

// ---------- beat grid ----------
export function beatGrid(beats, dur) {
  const n = beats.length; if (n < 2) return null;
  const g = []; for (let i = 0; i < n; i++) { const lo = Math.max(0, i - 2), hi = Math.min(n - 1, i + 2); let s = 0; for (let j = lo; j <= hi; j++) s += beats[j]; g.push(s / (hi - lo + 1)) }
  for (let i = 1; i < n; i++) if (g[i] < g[i - 1] + 0.05) g[i] = g[i - 1] + 0.05;
  const d0 = g[1] - g[0]; while (g[0] > 0) g.unshift(g[0] - d0); g[0] = 0;
  const dl = g[g.length - 1] - g[g.length - 2]; while (g[g.length - 1] < dur + dl) g.push(g[g.length - 1] + dl);
  return g;
}
export function timeToBeat(g, t) {
  if (t <= 0) return t / (g[1] - g[0]);
  let lo = 0, hi = g.length - 1; if (t >= g[hi]) return hi + (t - g[hi]) / (g[hi] - g[hi - 1]);
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (g[m] <= t) lo = m; else hi = m }
  return lo + (t - g[lo]) / (g[hi] - g[lo]);
}

// ---------- drums: hit detection ----------
function pickHits(env, k, minGap) {
  const n = env.length, loc = movMean(env, Math.round(0.2 * FPS)), s = Array.from(env).sort((a, b) => a - b), p95 = s[Math.floor(0.95 * (n - 1))] || 1, hits = [], gap = Math.round(minGap * FPS);
  for (let i = 3; i < n - 3; i++) {
    const v = env[i]; if (v < loc[i] * k || v < 0.15 * p95) continue;
    let ok = true; for (let j = i - 3; j <= i + 3; j++) if (env[j] > v) { ok = false; break }
    if (!ok) continue;
    const last = hits[hits.length - 1];
    if (last && i - last.i < gap) { if (v > last.v) { last.i = i; last.v = v } continue }
    hits.push({ i, v });
  }
  return hits.map(h => ({ t0: h.i / FPS, t1: h.i / FPS + 0.06, vel: Math.max(50, Math.min(120, Math.round(50 + 70 * Math.min(1, h.v / p95)))) }));
}
export function drumNotes(feat) {
  const o = [];
  for (const [env, midi, k] of [[feat.low, 36, 2.2], [feat.mid, 38, 2.2], [feat.high, 42, 2.0]]) for (const h of pickHits(env, k, 0.05)) o.push({ ...h, midi });
  return o.sort((a, b) => a.t0 - b.t0);
}

// ---------- pitched parts: Basic Pitch ----------
const WIN = 43844, WHOP = 36352, WFR = 142, WSKIP = 15, WPAD = 3840;
let bpSession = null, ortMod = null;
async function getSession(onProg) {
  if (bpSession) return bpSession;
  if (onProg) onProg('Loading the note model…');
  if (!ortMod) {
    ortMod = await import('./vendor/ort/ort.wasm.min.mjs');
    ortMod.env.wasm.wasmPaths = new URL('./vendor/ort/', import.meta.url).href;
    ortMod.env.wasm.numThreads = 1; ortMod.env.wasm.proxy = false;
  }
  const buf = await fetch(new URL('./models/basic-pitch/nmp.onnx', import.meta.url)).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer() });
  bpSession = await ortMod.InferenceSession.create(new Uint8Array(buf), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
  return bpSession;
}
async function basicPitch(x, onProg) {
  const sess = await getSession(onProg), L = x.length, nWin = Math.max(1, Math.ceil(L / WHOP)), total = WPAD + (nWin - 1) * WHOP + WIN;
  const pad = new Float32Array(total); pad.set(x, WPAD);
  const F = Math.max(1, Math.min(nWin * WFR, Math.floor(L * FPS / 1))), on = new Float32Array(F * 88), nt = new Float32Array(F * 88);
  for (let k = 0; k < nWin; k++) {
    const inp = new ortMod.Tensor('float32', pad.slice(k * WHOP, k * WHOP + WIN), [1, WIN, 1]);
    const res = await sess.run({ [sess.inputNames[0]]: inp });
    let onset = null, note = null; const named = sess.outputNames.map(nm => res[nm]);
    const c88 = named.filter(t => t.dims[t.dims.length - 1] === 88);
    onset = c88[0]; note = c88[1];
    for (let f = WSKIP; f < WSKIP + WFR; f++) {
      const g = k * WFR + (f - WSKIP); if (g >= F) break;
      on.set(onset.data.subarray(f * 88, f * 88 + 88), g * 88); nt.set(note.data.subarray(f * 88, f * 88 + 88), g * 88);
    }
    if (onProg) onProg('Finding notes… ' + Math.round(100 * (k + 1) / nWin) + '%');
    await yieldUI();
  }
  return extractNotes(on, nt, F);
}
function extractNotes(on, nt, F) {
  const rem = Float32Array.from(nt), pk = [];
  for (let t = 1; t < F - 1; t++) for (let p = 0; p < 88; p++) { const v = on[t * 88 + p]; if (v >= 0.5 && v > on[(t - 1) * 88 + p] && v >= on[(t + 1) * 88 + p]) pk.push([t, p]) }
  pk.sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const out = [];
  for (const [t, p] of pk) {
    if (t >= F - 1) continue;
    let i = t + 1, k = 0;
    while (i < F - 1 && k < 11) { if (rem[i * 88 + p] < 0.3) k++; else k = 0; i++ }
    i -= k; if (i - t <= 6) continue;
    let s = 0; for (let j = t; j < i; j++) s += nt[j * 88 + p];
    for (let j = t; j < i; j++) { rem[j * 88 + p] = 0; if (p < 87) rem[j * 88 + p + 1] = 0; if (p > 0) rem[j * 88 + p - 1] = 0 }
    out.push({ t0: t / FPS, t1: i / FPS, midi: 21 + p, vel: Math.max(1, Math.min(127, Math.round(35 + (s / (i - t)) * 85))) });
  }
  return out.sort((a, b) => a.t0 - b.t0 || a.midi - b.midi);
}
function monophonic(n) { // one-note parts: where two notes overlap, the later one cuts the earlier, and near-simultaneous notes keep the louder
  const o = [];
  for (const q of n) {
    const l = o[o.length - 1];
    if (l && q.t0 < l.t1) { if (q.t0 - l.t0 < 0.04) { if (q.vel > l.vel) o[o.length - 1] = { ...q }; continue } l.t1 = q.t0 }
    o.push({ ...q });
  }
  return o.filter(q => q.t1 - q.t0 > 0.03);
}
export const MONO = new Set(['bass', 'vocals']);
export async function transcribePitched(x, kind, onProg) { const n = await basicPitch(x, onProg); return MONO.has(kind) ? monophonic(n) : n }

// ---------- MIDI file ----------
const PROG = { bass: 33, guitar: 25, piano: 0, vocals: 53, other: 0, mix: 0 };
const vlq = v => { const b = [v & 127]; while ((v >>= 7) > 0) b.unshift((v & 127) | 128); return b };
const u32 = v => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255], u16 = v => [(v >> 8) & 255, v & 255];
const txt = (s) => Array.from(new TextEncoder().encode(s));
function trk(ev) { // ev: [tick, order, bytes]; order 0 = meta/off before on at the same tick
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let last = 0; const body = [];
  for (const [t, , by] of ev) { body.push(...vlq(t - last), ...by); last = t }
  body.push(0, 255, 47, 0);
  return [77, 84, 114, 107, ...u32(body.length), ...body];
}
export const QUANT = { off: 0, '1/4': 1, '1/8': 0.5, '1/16': 0.25, '1/8T': 1 / 3, '1/16T': 1 / 6 };
export function buildMidi({ parts, beats, dur, avg, follow, quant, strength, title }) {
  const PPQ = 480, g = beatGrid(beats, dur), u = QUANT[quant] || 0, s = strength;
  const toB = t => g ? timeToBeat(g, t) : t * avg / 60;
  const qz = p => u ? p + s * (Math.round(p / u) * u - p) : p;
  const tempo = [[0, 0, [255, 88, 4, 4, 2, 24, 8]]];
  if (title) tempo.push([0, 0, [255, 3, ...vlq(title.length > 100 ? 100 : txt(title).length), ...txt(title.slice(0, 100))]]);
  if (follow && g) { let lastU = -1; for (let i = 0; i < g.length - 1; i++) { const us = Math.max(1, Math.round((g[i + 1] - g[i]) * 1e6)); if (us !== lastU) { tempo.push([i * PPQ, 0, [255, 81, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255]]); lastU = us } } }
  else { const us = Math.round(60e6 / avg); tempo.push([0, 0, [255, 81, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255]]) }
  const tracks = [trk(tempo)]; let ci = 0;
  for (const pt of parts) {
    const ch = pt.kind === 'drums' ? 9 : (ci === 9 ? ++ci : ci), nm = txt(pt.name), ev = [[0, 0, [255, 3, ...vlq(nm.length), ...nm]]];
    if (pt.kind !== 'drums') { ev.push([0, 0, [192 | ch, PROG[pt.kind] ?? 0]]); ci = Math.min(ci + 1, 15) }
    for (const n of pt.notes) {
      let a = qz(toB(n.t0)), b = qz(toB(n.t1)), ta = Math.max(0, Math.round(a * PPQ)), tb = Math.round(b * PPQ);
      if (tb < ta + 30) tb = ta + 30;
      ev.push([ta, 1, [144 | ch, n.midi, n.vel]], [tb, 0, [128 | ch, n.midi, 0]]);
    }
    tracks.push(trk(ev));
  }
  const head = [77, 84, 104, 100, 0, 0, 0, 6, ...u16(1), ...u16(tracks.length), ...u16(PPQ)];
  return new Blob([new Uint8Array(head), ...tracks.map(t => new Uint8Array(t))], { type: 'audio/midi' });
}

// ---------- panel ----------
// api: { sources():[{k,label,src,kind}], title:()=>string, rate:()=>number, now:()=>seconds, dur:()=>seconds, err:fn, canMidi }
export function mountMusic(root, api) {
  root.innerHTML = `<div class="sec">TEMPO<span class="hint">Finds the beat of the record, then shows how steady the band is while it plays. Needs about a minute for a full song.</span></div>
<div class="row"><button id="mzAn">Analyze tempo</button><button id="mzHalf" hidden>Half</button><button id="mzDbl" hidden>Double</button><span class="hint" id="mzSt" role="status" aria-live="polite"></span></div>
<div id="mzRead" hidden><div class="readout" id="mzNow" style="font:700 15px var(--f-num);margin-top:8px"></div><canvas id="mzCv" width="600" height="56" style="width:100%;height:56px;margin-top:6px;border:1px solid var(--c-line);border-radius:10px;background:var(--c-lcd)"></canvas></div>
<div class="hint" style="margin-top:6px">How it works: the app listens for the hits (kick, snare, notes starting), finds the steadiest pulse, then marks each beat. Tempo is how far apart the beats are. Live BPM follows your speed slider.</div>
<div class="sec" style="margin-top:14px">AUDIO TO MIDI<span class="hint">Makes a MIDI file you can open in a notation or music app. Single notes work best; chords come out rougher. It all happens on this device.</span></div>
<div id="mzParts" class="row"></div>
<div class="row"><label class="nw">Quantize <select id="mzQ" aria-label="Quantize"><option value="off">Off</option><option value="1/4">1/4</option><option value="1/8">1/8</option><option value="1/16" selected>1/16</option><option value="1/8T">Triplets 1/8</option><option value="1/16T">Triplets 1/16</option></select></label>
<label class="nw">Strength <input id="mzS" type="range" min="0" max="100" value="80" aria-label="Quantize strength"> <span id="mzSv">80%</span></label></div>
<div class="row"><button id="mzFollow" class="on" aria-pressed="true">Follow the band</button><button id="mzFlat" aria-pressed="false">Straighten to one tempo</button></div>
<div class="hint" id="mzModeNote" style="margin-top:4px">Follow the band: the MIDI carries the band's speeding up and slowing down, so it lines up with the audio.</div>
<div class="hint" id="mzMst" role="status" aria-live="polite" style="margin-top:6px"></div>`;
  const $ = id => root.querySelector('#' + id);
  let res = null, follow = true, busy = false, srcSel = null; const cache = new Map();
  const note = t => { $('mzMst').textContent = t || '' };
  const stat = t => { $('mzSt').textContent = t || '' };
  async function srcMono(it) { if (cache.has(it.k)) return cache.get(it.k); const x = await decodeMono(it.src); cache.set(it.k, x); return x }
  async function ensureTempo() {
    if (res) return res; const srcs = api.sources(); const it = srcs.find(s => s.k === 'mix') || (srcs.length === 1 ? srcs[0] : null) || srcs.find(s => s.kind === 'drums') || srcs[0];
    if (!it) throw new Error('no audio');
    stat('Reading the song…'); const x = await srcMono(it);
    const f = await onsetFeatures(x, p => stat('Listening… ' + Math.round(p * 100) + '%'));
    cache.set('feat:' + it.k, f); stat('Finding the beat…'); await yieldUI();
    res = analyzeTempo(f, x.length / SR); show(); return res;
  }
  function show() {
    const ok = res && res.beats.length > 8; $('mzRead').hidden = !ok; $('mzHalf').hidden = $('mzDbl').hidden = !ok;
    stat(ok ? 'Average ' + res.avg.toFixed(1) + ' BPM, ' + res.beats.length + ' beats found.' : 'No steady beat found in this song.'); draw(0);
  }
  function draw(tn) {
    const cv = $('mzCv'); if (!res || !cv) return; const c = cv.getContext('2d'), W = cv.width, H = cv.height, b = res.beats, loc = res.local; c.clearRect(0, 0, W, H);
    let lo = Infinity, hi = -Infinity; for (const v of loc) { if (v < lo) lo = v; if (v > hi) hi = v } const mid = res.avg, span = Math.max(res.avg * 0.1, (hi - lo) / 2 + 1);
    const X = t => t / res.dur * W, Y = v => H / 2 - (v - mid) / span * (H / 2 - 4);
    c.strokeStyle = getComputedStyle(root).getPropertyValue('--c-line') || '#888'; c.lineWidth = 1; c.beginPath(); c.moveTo(0, H / 2); c.lineTo(W, H / 2); c.stroke();
    c.strokeStyle = getComputedStyle(root).getPropertyValue('--c-led') || '#6c6'; c.lineWidth = 2; c.beginPath(); b.forEach((t, i) => { i ? c.lineTo(X(t), Y(loc[i])) : c.moveTo(X(t), Y(loc[i])) }); c.stroke();
    if (tn != null) { c.strokeStyle = getComputedStyle(root).getPropertyValue('--c-sel') || '#fff'; c.lineWidth = 2; c.beginPath(); c.moveTo(X(tn), 0); c.lineTo(X(tn), H); c.stroke() }
  }
  $('mzAn').onclick = async () => { if (busy) return; busy = true; $('mzAn').disabled = true; res = null; try { await ensureTempo() } catch (e) { stat(''); api.err('Could not analyze the tempo: ' + (e && e.message || e)) } busy = false; $('mzAn').disabled = false; $('mzAn').textContent = 'Analyze again' };
  $('mzHalf').onclick = () => { if (res) { res = retime(res, 'half'); show() } };
  $('mzDbl').onclick = () => { if (res) { res = retime(res, 'double'); show() } };
  $('mzS').oninput = () => { $('mzSv').textContent = $('mzS').value + '%' };
  const setMode = f => { follow = f; $('mzFollow').classList.toggle('on', f); $('mzFlat').classList.toggle('on', !f); $('mzFollow').setAttribute('aria-pressed', f); $('mzFlat').setAttribute('aria-pressed', !f);
    $('mzModeNote').textContent = f ? 'Follow the band: the MIDI carries the band\u2019s speeding up and slowing down, so it lines up with the audio.' : 'Straighten to one tempo: every beat is the same length (the average BPM), so notes snap to a steady grid. It will not line up with the audio.' };
  $('mzFollow').onclick = () => setMode(true); $('mzFlat').onclick = () => setMode(false);
  function download(blob, name) { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000) }
  const noteCache = new Map();
  async function notesFor(it) {
    if (noteCache.has(it.k)) return noteCache.get(it.k);
    let n; if (it.kind === 'drums') {
      let f = cache.get('feat:' + it.k); if (!f) { const x = await srcMono(it); f = await onsetFeatures(x, p => note('Listening to ' + it.label + '… ' + Math.round(p * 100) + '%')); cache.set('feat:' + it.k, f) }
      n = drumNotes(f);
    } else { const x = await srcMono(it); n = await transcribePitched(x, it.kind, m => note(it.label + ': ' + m)) }
    noteCache.set(it.k, n); return n;
  }
  async function make(items, fname) {
    if (busy) return; busy = true; root.querySelectorAll('#mzParts button').forEach(b => b.disabled = true);
    try {
      const r = await ensureTempo(); const parts = [];
      for (const it of items) { const n = await notesFor(it); parts.push({ name: it.label, kind: it.kind, notes: n }) }
      const blob = buildMidi({ parts, beats: r.beats, dur: r.dur, avg: r.avg, follow, quant: $('mzQ').value, strength: +$('mzS').value / 100, title: api.title() });
      download(blob, fname + '.mid'); const cnt = parts.reduce((s, p) => s + p.notes.length, 0);
      note('Saved ' + fname + '.mid: ' + cnt + ' notes' + (cnt < 3 ? '. Very few notes found; this part may be too quiet or too busy.' : '.')); stat(''); show();
    } catch (e) { note(''); api.err('Could not make the MIDI file: ' + (e && e.message || e)) }
    busy = false; root.querySelectorAll('#mzParts button').forEach(b => b.disabled = false);
  }
  function mkBtn(label, fn, dis, title) { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; if (dis) { b.disabled = true; b.dataset.lock = 1; b.title = title || '' } return b }
  let sig = null;
  function refresh() {
    const host = $('mzParts'), ns = api.sources().map(x => x.k + '|' + x.src).join(',') + '|' + (api.title() || '');
    if (ns === sig) return; sig = ns;
    host.textContent = ''; res = null; cache.clear(); noteCache.clear(); $('mzRead').hidden = true; $('mzHalf').hidden = $('mzDbl').hidden = true; stat(''); note(''); $('mzAn').textContent = 'Analyze tempo';
    const srcs = api.sources().filter(s => s.k !== 'mix'), slug = (api.title() || 'song').replace(/[^\w]+/g, '_').replace(/^_|_$/g, '').slice(0, 40);
    if (!srcs.length) { const s = api.sources()[0]; if (s) host.appendChild(mkBtn('Make MIDI (whole song)', () => make([{ ...s, kind: 'other', label: 'Song' }], slug + '_song'))); return }
    for (const s of srcs) host.appendChild(mkBtn('Make MIDI: ' + s.label, () => make([s], slug + '_' + s.k)));
    if (srcs.length > 1) host.appendChild(mkBtn('All parts', () => make(srcs, slug + '_all')));
    if (api.hasRest()) { const h = document.createElement('div'); h.className = 'hint'; h.style.width = '100%'; h.textContent = 'The rest of the band (other) has no file of its own, so it has no MIDI button. Split the song into parts first to get one.'; host.appendChild(h) }
  }
  refresh();
  let lastDraw = 0;
  return { refresh, tick(t, rate) { if (!res) return; const bpm = localBpmAt(res, t), now = bpm * rate, avg = res.avg * rate, dr = res.avg ? (bpm / res.avg - 1) * 100 : 0;
      $('mzNow').textContent = 'Now ' + now.toFixed(1) + ' BPM · Average ' + avg.toFixed(1) + ' · Drift ' + (dr >= 0 ? '+' : '') + dr.toFixed(1) + '%';
      const n = performance.now(); if (n - lastDraw > 120) { lastDraw = n; draw(t) } } };
}
