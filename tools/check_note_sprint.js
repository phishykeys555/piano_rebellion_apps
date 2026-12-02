#!/usr/bin/env node
/* check_note_sprint.js v1.0.0 (2026-12-02). Offline test of Note Sprint's microphone ear on REAL recordings: talking must never count as a
   played note, while real piano keys still answer fast. Owner report 2026-12-02: "when we're talking it's counting it as a played note".
   It runs the page's own ear code (the "microphone" block of note-sprint/index.html, from its first line to the MIDI block, cut out of the
   file at run time, never copied), fed sample by sample on a simulated clock, with a stub page around it. Nothing is drawn or heard.
   Usage:  node tools/check_note_sprint.js [page.html] [--baseline old.html] [--quick] [--why]
     page.html   default note-sprint/index.html.   --baseline   also run another copy (e.g. `git show <rev>:note-sprint/index.html > old.html`)
     and print both.   --quick   fewer piano notes and speech clips.   --why   print the ear's reason for every false note.
     --only=speech | --only=piano   run one half.   --dump=file.json   write every answer with the ear's attack state (for tuning gates).   Needs ffmpeg (decodes mp3) and network on the first run (speech clips).
   Audio:
     Piano: the repo's own recorded pianos in drum-machine/keys/ (grand = Salamander Grand Piano V3, Yamaha C5, Alexander Holm, CC BY 3.0;
       upright = VCSL Knight upright, CC0). Every recorded key from C2 to E6, soft, middle and loud layers.
     Speech: LibriVox public-domain readings (archive.org, "Short Poetry Collection 246" and "Children's Short Works, Vol. 038"; LibriVox
       recordings are in the public domain), 30 s from each of 14 readers, downloaded at test time into the OS temp folder (not kept in the
       repo). "Child-like" = 4 of them sped up and raised 5 semitones (a stand-in: no CC0 child speech was found).
   Scenarios (all levels are AFTER the app's Sensitivity gain; the default Sensitivity is about 3x):
     speech S/M/L     talking alone, peak 0.05 / 0.2 / 0.7 (soft, normal, loud right next to the device), a new random key asked every
                      answer or every 2.5 s, keys C2-E6. Any answer at all (right or wrong) is a false note.
     piano iso        each key asked, played after 0.6 s of room hiss. Right = the asked key answered; wrong = any other key; latency =
                      answer time minus the key's attack.
     piano legato     keys 1.0 s apart, the last key still ringing (damped over 150 ms after the next attack).
     piano + talk     piano iso with normal talking (peak 0.2) running underneath the whole time.
     wrong key        piano iso, but a different key is asked (1-7 semitones away): "right" here = the played key is heard and graded wrong.
   Exit code 1 when the page under test misses a target: speech false notes > 1 per minute (any level), piano iso detection < 95 %,
   median latency > 120 ms, or any wrong key on piano iso. */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm'), cp = require('child_process');
const ROOT = path.resolve(__dirname, '..');
const DUMPF = (process.argv.find(a => a.startsWith('--dump=')) || '').slice(7), DUMP = !!DUMPF, DUMPS = [];
const args = process.argv.slice(2), QUICK = args.includes('--quick'), WHY = args.includes('--why');
const bi = args.indexOf('--baseline'), BASE = bi >= 0 ? args[bi + 1] : null;
const PAGE = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--baseline') || path.join(ROOT, 'note-sprint/index.html');
const LEVELS = [['S', 0.05], ['M', 0.2], ['L', 0.7]], ONLY = (args.find(a => a.startsWith('--only=')) || '').slice(7);   // --only=speech | --only=piano
const SR = 48000, CACHE = path.join(os.tmpdir(), 'check_note_sprint_cache');
fs.mkdirSync(CACHE, { recursive: true });

// ---------- audio ----------
function decode(file, extra) { const key = path.join(CACHE, Buffer.from(file + (extra || '')).toString('base64url').slice(-80) + '.f32');
  if (!fs.existsSync(key)) cp.execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', file, ...(extra ? ['-af', extra] : []), '-ac', '1', '-ar', String(SR), '-f', 'f32le', key]);
  const b = fs.readFileSync(key); return new Float32Array(b.buffer, b.byteOffset, b.length / 4).slice() }
const LV = 'https://archive.org/download/';
const SPEECH = [['spc246_2312_librivox', 'spc246_afterapplepicking_rpg'], ['spc246_2312_librivox', 'spc246_angels_ids'], ['spc246_2312_librivox', 'spc246_beginning_bk'],
  ['spc246_2312_librivox', 'spc246_end_dg'], ['spc246_2312_librivox', 'spc246_ennui_mlm'], ['spc246_2312_librivox', 'spc246_loveinmay_vah'], ['spc246_2312_librivox', 'spc246_mountains_wt'],
  ['spc246_2312_librivox', 'spc246_redeemed_lcw'], ['spc246_2312_librivox', 'spc246_sonnetforbyron_asm'], ['spc246_2312_librivox', 'spc246_stillinthemeadow_el'],
  ['childrensshortworks038_2008_librivox', 'csw038_rumpelstiltskin_tr'], ['childrensshortworks038_2008_librivox', 'csw038_pumpkin_bbs'],
  ['childrensshortworks038_2008_librivox', 'csw038_storythreelittlepigs_ha'], ['childrensshortworks038_2008_librivox', 'csw038_thelittlematchgirl_hg']];
function speechClips() { const out = [];
  for (const [item, name] of QUICK ? SPEECH.slice(0, 6) : SPEECH) { const mp3 = path.join(CACHE, name + '.mp3');
    if (!fs.existsSync(mp3)) cp.execFileSync('curl', ['-sfL', '-m', '180', '-o', mp3, LV + item + '/' + name + '_64kb.mp3']);
    const x = decode(mp3, 'atrim=25:55,asetpts=PTS-STARTPTS'); out.push({ name, x }) }
  const kids = (QUICK ? SPEECH.slice(0, 2) : SPEECH.slice(0, 4)).map(([, name]) => ({ name: name + ' (child-like)', x: decode(path.join(CACHE, name + '.mp3'), 'atrim=25:55,asetpts=PTS-STARTPTS,asetrate=' + Math.round(SR * 1.335) + ',aresample=' + SR) }));
  return out.concat(kids) }
const norm = (x, peak) => { let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); const g = p > 0 ? peak / p : 0; return x.map(v => v * g) };
function pianoNotes() { const K = path.join(ROOT, 'drum-machine/keys'), out = [];
  for (const f of fs.readdirSync(path.join(K, 'grand'))) { const m = /^(\d+)_v(\d+)\.mp3$/.exec(f); if (!m) continue; const md = +m[1], v = +m[2];
    if (md < 36 || md > 88 || ![2, 8, 16].includes(v)) continue; out.push({ md, name: 'grand ' + md + ' v' + v, file: path.join(K, 'grand', f), vel: v / 16 }) }
  for (const f of fs.readdirSync(path.join(K, 'upright'))) { const m = /^(\d+)_(p|f|ff)_1\.mp3$/.exec(f); if (!m) continue; const md = +m[1];
    if (md < 36 || md > 88) continue; out.push({ md, name: 'upright ' + md + ' ' + m[2], file: path.join(K, 'upright', f), vel: { p: 0.25, f: 0.6, ff: 1 }[m[2]] }) }
  out.sort((a, b) => a.name < b.name ? -1 : 1); const sel = QUICK ? out.filter((_, i) => i % 3 === 0) : out;
  // one scale for each piano: its loudest recording peaks at 0.6 (a loud key near the device), the softer layers keep their real level
  const peaks = {}; for (const n of sel) { n.x = decode(n.file); let p = 0; for (const v of n.x) p = Math.max(p, Math.abs(v)); n.pk = p; const k = n.name.split(' ')[0]; peaks[k] = Math.max(peaks[k] || 0, p) }
  for (const n of sel) { const g = 0.6 / peaks[n.name.split(' ')[0]]; n.x = n.x.subarray(0, Math.min(n.x.length, Math.round(1.6 * SR))).map(v => v * g);
    let a = 0; while (a < n.x.length && Math.abs(n.x[a]) < 0.02 * n.pk * g) a++; n.att = a }   // attack = first sample over 2 % of the key's peak
  return sel }
let seed = 1; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646 };
const hiss = n => { const y = new Float32Array(n); for (let i = 0; i < n; i++) y[i] = (rnd() * 2 - 1) * 0.0012; return y };

// ---------- the page's ear in a sandbox ----------
function loadEar(file) { const html = fs.readFileSync(file, 'utf8'), a = html.indexOf('// ---------- microphone: hear a real piano'), b = html.indexOf('// ---------- MIDI keyboard');
  if (a < 0 || b < a) throw new Error('mic block not found in ' + file);
  const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }; const els = {};
  const el = id => els[id] || (els[id] = { id, style: {}, classList: { add() {}, remove() {}, toggle() {} }, addEventListener() {}, hidden: false, textContent: '', value: id === 'micGain' ? '64' : '', checked: false, innerHTML: '' });
  const S = { T: 0, answers: [] };
  const ctx = { console, Math, Float32Array, Float64Array, Uint32Array, Array, Object, JSON, Promise, URL: class { constructor() { throw 0 } }, Blob: class {},
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, isFinite, Number, String, Set, Map,
    performance: { now: () => S.T }, navigator: {}, location: { href: 'x', search: '' }, document: { querySelector: () => null, addEventListener() {}, hidden: false },
    window: {}, $: el, store: { get: (k, d) => d, set() {} }, QS: { get: () => null }, readSettings: () => ({ mode: 'mic' }), arc: null, audio: null, AC: () => null,
    q: null, idx: 0, locked: false, qTok: 0, acc: '', midiOf: n => n.midi, nm: n => 'n' + n.midi, level: '1', keySetting: () => '0',
    grade: (ok, info) => S.answers.push({ t: S.T, ok, md: info.midi }) };
  vm.createContext(ctx);
  const code = html.slice(a, b) + `\n;globalThis.__ear={start(){ mic=Object.assign(micInit(${SR},{gain:{value:micG(64)}}),{an:{getFloatTimeDomainData(){}},stream:{getAudioTracks:()=>[]}}); setThr(THR) },
    feed:x=>micFeed(x), tick:()=>micTick(), tune:v=>{ if(v!=null) tuneOff=v; return tuneOff }, log:()=>mic?mic.dlog:[], m:()=>mic };`;
  vm.runInContext(code, ctx, { filename: path.basename(file) });
  // the app's question flow: ask a key; after an answer the note locks, the next one shows 0.4 s later
  const E = ctx.__ear; let nextAt = null;
  const ask = md => { ctx.qTok++; ctx.q = { notes: [{ midi: md }], key: 0 }; ctx.idx = 0; ctx.locked = false };
  function run(sig, opts) { // sig: the mic signal. opts.sched = [[ms, key]...]: ask each key from its time (an answer locks it until the next);
    // else opts.next(): a new key 0.4 s after each answer, or every opts.every ms without one
    S.T = 1000; S.answers = []; E.tune(0); E.start(); let si = 0, qAt = S.T, nTick = S.T + 20; const B = 128;
    if (opts.sched) { ask(opts.sched[0][1]); si = 1 } else ask(opts.next());
    for (let i = 0; i + B <= sig.length; i += B) { S.T += B / SR * 1000; E.feed(sig.subarray(i, i + B));
      if (S.T >= nTick) { nTick += 20; const n0 = S.answers.length; E.tick();
        if (S.answers.length > n0) { const L = E.log(), e = L[L.length - 1]; S.answers[S.answers.length - 1].e = e; if (DUMP) { const m = E.m(), A = S.answers[S.answers.length - 1]; A.f = { tv: [...m.tv], envS: [...m.envS], env: [...m.env], raw: [...m.rawX], jmp: m.jmp, hit: m.hit, hard: m.hard, sharp: m.sharp, sharpLv: m.sharpLv, by: m.by, pk: m.pk, preR: m.preR, preS: m.preS, same: m.same, tOn: m.tOn, dt: S.T - m.armedAt, sub: m.sub, fc: [...m.fr], fe: [...m.fe], fh: [...m.fh], cand: [...m.res], tvA: [...(m.tvA || [])], rawA: [...(m.rawA || [])], old: m.old, first: m.first, glA: m.glA, glPre: m.glPre, glNow: (m.gl || []).filter(t => t > S.T - 1000).length } } ctx.locked = true; nextAt = opts.sched ? null : S.T + 400 }
        if (opts.sched) { if (si < opts.sched.length && S.T - 1000 >= opts.sched[si][0]) { ask(opts.sched[si][1]); si++ } }
        else if (nextAt != null && S.T >= nextAt) { nextAt = null; ask(opts.next()); qAt = S.T }
        else if (nextAt == null && S.T - qAt >= opts.every) { ask(opts.next()); qAt = S.T } } }
    return S.answers.map(a => ({ ...a, t: a.t - 1000 })) }
  return { run, log: E.log, tune: E.tune } }

// ---------- scenarios ----------
function concat(parts) { let n = 0; for (const p of parts) n += p.length; const y = new Float32Array(n); let o = 0; for (const p of parts) { y.set(p, o); o += p.length } return y }
function speechTest(ear, clips, peak) { let fa = 0, sec = 0, drift = 0; const per = [];
  for (const c of clips) { seed = 7; const x = concat([hiss(SR), norm(c.x, peak).map((v, i) => v + (rnd() * 2 - 1) * 0.0012)]); const keys = () => 36 + Math.floor(rnd() * 53);
    const ans = ear.run(x, { next: keys, every: 2500 }); if (DUMP) for (const a of ans) DUMPS.push({ kind: 'speech', lv: peak, clip: c.name, md: a.md, why: a.e && a.e.why, f: a.f }); fa += ans.length; drift = Math.max(drift, Math.abs(ear.tune())); sec += c.x.length / SR; if (ans.length) per.push(c.name + ' ' + ans.length);
    if (WHY) for (const { e } of ans) if (e) console.log(`    [${peak}] ${c.name} +${e.t.toFixed(2)}s lv ${e.lv.toFixed(3)} heard ${e.rd} asked ${e.tg} ${e.dec}: ${e.why}`) }
  return { perMin: fa / sec * 60, n: fa, min: sec / 60, per, drift } }
function pianoIso(ear, notes, talk, wrongAsk) { let ok = 0, wrong = 0; const lat = [], miss = [], wr = [];
  // all keys in one take, 0.6 s of hiss then the key (1.6 s); the key is asked from the start of its slot
  const slot = Math.round(2.2 * SR), pre = Math.round(0.6 * SR), sig = new Float32Array(slot * notes.length); seed = 3;
  for (let i = 0; i < sig.length; i++) sig[i] = (rnd() * 2 - 1) * 0.0012;
  notes.forEach((n, k) => { const o = k * slot + pre - n.att; for (let i = 0; i < n.x.length; i++) if (o + i >= k * slot) sig[o + i] += n.x[i] });
  if (talk) { const t = concat(talk.map(c => norm(c.x, 0.2))); for (let i = 0; i < sig.length; i++) sig[i] += t[i % t.length] }
  // drive question changes by slot: each slot asks its own key (an answer locks it until the next slot)
  const OFF = [2, -1, 5, -3, 1, -2, 7, -5], askK = k => wrongAsk ? notes[k].md + OFF[k % OFF.length] : notes[k].md;
  const ans = ear.run(sig, { sched: notes.map((n, k) => [k * slot / SR * 1000, askK(k)]) });
  const by = notes.map(() => []); for (const a of ans) { const k = Math.floor(a.t / 1000 * SR / slot); if (k >= 0 && k < notes.length) by[k].push(a) }
  notes.forEach((n, k) => { const att = (k * slot + pre) / SR * 1000, a = by[k];
    const right = a.find(x => x.md === n.md); if (right) { ok++; lat.push(right.t - att); if (DUMP) DUMPS.push({ kind: wrongAsk ? 'wrongkey' : talk ? 'piano+talk' : 'piano', name: n.name, md: n.md, lat: right.t - att, why: right.e && right.e.why, f: right.f }) } else miss.push(n.name);
    for (const x of a) if (x.md !== n.md) { wrong++; wr.push(n.name + '->' + x.md) } });
  lat.sort((a, b) => a - b); return { ok, n: notes.length, wrong, med: lat[lat.length >> 1], p90: lat[Math.floor(lat.length * 0.9)], miss, wr } }
function pianoLegato(ear, notes) { seed = 11; const order = notes.map(n => n).sort(() => rnd() - 0.5), step = Math.round(1.0 * SR), lead = SR;
  const sig = new Float32Array(lead + step * order.length + SR); for (let i = 0; i < sig.length; i++) sig[i] = (rnd() * 2 - 1) * 0.0012;
  order.forEach((n, k) => { const o = lead + k * step - n.att, end = lead + (k + 1) * step, damp = Math.round(0.15 * SR);
    for (let i = 0; i < n.x.length; i++) { const j = o + i; if (j < 0 || j >= sig.length) continue; const g = j < end ? 1 : Math.max(0, 1 - (j - end) / damp); if (g <= 0) break; sig[j] += n.x[i] * g } });
  // the question follows the score: key k is asked from 0.45 s before its attack (an earlier answer moves on as the app would)
  let ok = 0, wrong = 0; const lat = [];
  const ans = ear.run(sig, { sched: order.map((n, k) => [Math.max(0, (lead + k * step) / SR * 1000 - 450), n.md]) });
  const by = order.map(() => []); for (const a of ans) { const k = Math.floor((a.t / 1000 * SR - lead + 0.45 * SR) / step); if (k >= 0 && k < order.length) by[k].push(a) }
  order.forEach((n, k) => { const r = by[k].find(x => x.md === n.md); if (r) { ok++; lat.push(r.t - (lead + k * step) / SR * 1000); if (DUMP) DUMPS.push({ kind: 'legato', name: n.name, md: n.md, lat: r.t - (lead + k * step) / SR * 1000, why: r.e && r.e.why, f: r.f }) } wrong += by[k].filter(x => x.md !== n.md).length });
  lat.sort((a, b) => a - b); return { ok, n: order.length, wrong, med: lat[lat.length >> 1] } }

// ---------- run ----------
(function main() {
  console.log('Note Sprint ear check v1.0.0' + (QUICK ? ' (quick)' : ''));
  const clips = speechClips(), notes = ONLY === 'speech' ? [] : pianoNotes(), talk = clips.slice(0, 6);
  console.log(`audio: ${clips.length} speech clips (${(clips.reduce((t, c) => t + c.x.length, 0) / SR / 60).toFixed(1)} min), ${notes.length} piano recordings (C2-E6, grand + upright, soft/middle/loud)`);
  const pages = (BASE ? [['before', BASE]] : []).concat([['after', PAGE]]), rows = {};
  for (const [tag, file] of pages) { const ear = loadEar(file), r = {};
    if (ONLY !== 'piano') for (const [k, p] of LEVELS) r['speech ' + k] = speechTest(ear, clips, p);
    if (ONLY !== 'speech') { r.iso = pianoIso(ear, notes); r.leg = pianoLegato(ear, notes); r.talk = pianoIso(ear, notes, talk); r.wk = pianoIso(ear, notes, null, true) } rows[tag] = r;
    console.log(`\n== ${tag}: ${path.relative(process.cwd(), file)}`);
    for (const k of ['speech S', 'speech M', 'speech L']) if (r[k]) console.log(`  ${k}: ${r[k].n} false notes in ${r[k].min.toFixed(1)} min = ${r[k].perMin.toFixed(1)}/min, tuning moved up to ${r[k].drift.toFixed(2)} semitone` + (r[k].per.length ? '   [' + r[k].per.join(', ') + ']' : ''));
    for (const [k, lab] of [['iso', 'piano iso   '], ['leg', 'piano legato'], ['talk', 'piano + talk'], ['wk', 'wrong key   ']]) { const x = r[k]; if (!x) continue;
      console.log(`  ${lab}: ${x.ok}/${x.n} right (${(100 * x.ok / x.n).toFixed(1)} %), ${x.wrong} wrong, median latency ${x.med != null ? Math.round(x.med) : '-'} ms` + (x.p90 != null ? `, p90 ${Math.round(x.p90)} ms` : '') + (x.miss && x.miss.length && x.miss.length <= 12 ? '   missed: ' + x.miss.join(', ') : '') + (x.wr && x.wr.length ? '   wrong: ' + x.wr.slice(0, 8).join(', ') : '')) } }
  if (DUMP) fs.writeFileSync(DUMPF, JSON.stringify(DUMPS));
  const r = rows.after; let fail = 0; const chk = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++ };
  console.log('');
  if (ONLY !== 'piano') for (const k of ['speech S', 'speech M', 'speech L']) chk(r[k].perMin <= 1, `${k}: ${r[k].perMin.toFixed(2)} false notes/min (target <= 1)`);
  if (ONLY !== 'speech') {
  chk(r.iso.ok / r.iso.n >= 0.95, `piano iso detection ${(100 * r.iso.ok / r.iso.n).toFixed(1)} % (target >= 95 %)`);
  chk(r.iso.wrong === 0, `piano iso wrong keys ${r.iso.wrong} (target 0)`);
  chk(r.iso.med <= 120, `piano iso median latency ${Math.round(r.iso.med)} ms (target <= 120 ms)`) }
  process.exit(fail ? 1 : 0) })();
