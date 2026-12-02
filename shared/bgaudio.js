/* bgaudio.js v1.1.0 (2026-12-02; v1.1.0 adds BgAudio.onHidden / onShown, owner report on desktop: "when I switch pages ... and put it in the
   background, the audio stutters". v1.0.0 2026-12-02, owner report: "a student starts it on one page on her iPad, then goes to her music in another tab, and the player stops").
   Keeps an app's sound going when the user switches tabs or apps, or locks the screen. Shared by every app that plays sound (see CLAUDE.md,
   "Background playback"). Plain script, no build step: <script src="../shared/bgaudio.js"></script> gives window.BgAudio.

   Why: iPad/iPhone Safari suspends a hidden page's AudioContext (WebKit bugs 237878 and 261554; the second one, "AudioContext suspended
   in background even with navigator.audioSession.type = playback", came back in several iOS 17 releases). A playing media element is the
   thing WebKit lets keep playing in the background (WebKit bug 231105: HTMLMediaElement "overrides background interruption ... like when
   playing an audio track"). So the app keeps its sample-accurate Web Audio while visible, and while hidden plays the SAME loop as a WAV in a
   looping <audio> element:
     1. BgAudio.sessionPlayback(): navigator.audioSession.type = 'playback' (Safari 17+ Audio Session API, w3c.github.io/audio-session).
        Side effects, by design: sound plays even with the ring/silent switch on silent (the default 'ambient' type is muted by it), and
        a 'playback' session does not mix with other playback audio, so starting the app pauses a song playing in another app or tab.
     2. player.unlock() from the Start tap (a user gesture): plays and pauses a silent clip so the element may play later without a tap.
     3. player.prepare(buffer, gain): while visible, encodes N whole loops (bars) of the app's rendered AudioBuffer as 16-bit PCM WAV.
        WAV has no encoder padding (MP3/AAC do), and N bars (up to 8, about 32 s at most) makes the <audio loop> seam rare; the file is
        exactly N loop units long, so even a seam lands on a bar line.
     4. On hide: player.play(phase) starts the element at the same point in the bar; the app mutes its Web Audio once it plays.
     5. On show: the app restarts Web Audio at player.phase() (seconds into the bar), then calls player.stop().
   Limits: volume is baked into the WAV (iOS ignores audio.volume); nothing can change while hidden except play/pause from the lock screen;
   the hand-over in each direction is aligned to the bar position but not sample-exact: coming back is within a few ms; going away, the
   first hand-over of a visit can land up to the element's start-up lag late (about 80 ms in desktop Chromium), later ones are corrected.
   WHEN to hand over (v1.1.0): only where hidden-page audio actually stops. Desktop browsers (Chrome, Edge, Firefox, macOS Safari) keep a
   hidden tab's AudioContext running, so a hand-over there only adds an audible seam (the stutter the owner heard). BgAudio.onHidden(ac, go)
   combines two tests, and the app calls it on visibilitychange -> hidden instead of going straight to its hand-over:
     - iOS/iPadOS (iPhone/iPad/iPod in the user agent, or iPadOS reporting as a Mac: "Macintosh" with navigator.maxTouchPoints > 1;
       Chrome and Firefox there are WebKit too): go() at once. WebKit suspends the context as the page hides, and timers are frozen, so
       waiting to see it stall would leave a gap.
     - Everywhere else: Web Audio keeps playing, no hand-over. A watchdog (every 300 ms, or as often as the hidden tab's timers run, and on
       the context's statechange) calls go() only if the context really stops: state not 'running', or currentTime advancing at under half
       the wall clock over 300 ms or more. So an unknown browser that does suspend still gets the <audio> element, a beat or so late.
   BgAudio.onShown() on visible cancels the watch. Test hook: window.__bgForce = 'ios' or 'desktop' picks the branch (checkers only).
   Apps opt in by calling onHidden; an app that still calls its hand-over directly behaves exactly as v1.0.0. */
(function () {
  'use strict';
  var BG = {};

  BG.sessionPlayback = function () { try { if (navigator.audioSession) navigator.audioSession.type = 'playback' } catch (e) {} };

  // channels: Float32Array per channel (one loop unit), repeated `reps` times, times `gain`. Identical channels are written as mono.
  BG.wav = function (channels, sr, reps, gain) {
    reps = Math.max(1, reps | 0); gain = gain == null ? 1 : gain;
    var chs = channels.slice(0, 2);
    if (chs.length === 2) { var a = chs[0], b = chs[1], same = a.length === b.length; for (var i = 0; same && i < a.length; i++) if (a[i] !== b[i]) same = false; if (same) chs = [a] }
    var nc = chs.length, n = chs[0].length, frames = n * reps, bytes = frames * nc * 2, buf = new ArrayBuffer(44 + bytes), v = new DataView(buf);
    var str = function (o, s) { for (var k = 0; k < s.length; k++) v.setUint8(o + k, s.charCodeAt(k)) };
    str(0, 'RIFF'); v.setUint32(4, 36 + bytes, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, nc, true); v.setUint32(24, sr, true); v.setUint32(28, sr * nc * 2, true); v.setUint16(32, nc * 2, true); v.setUint16(34, 16, true);
    str(36, 'data'); v.setUint32(40, bytes, true);
    var one = new Int16Array(n * nc); // one unit, interleaved, then copied reps times
    for (var c = 0; c < nc; c++) { var d = chs[c]; for (var j = 0; j < n; j++) { var s = d[j] * gain; s = s > 1 ? 1 : s < -1 ? -1 : s; one[j * nc + c] = s < 0 ? s * 32768 : s * 32767 } }
    var out = new Int16Array(buf, 44, frames * nc); for (var r = 0; r < reps; r++) out.set(one, r * n * nc);
    return new Blob([buf], { type: 'audio/wav' });
  };

  // how many loop units go in one WAV: up to maxBars, keeping the file under about maxSec seconds (always at least 1)
  BG.barsFor = function (unitSec, maxBars, maxSec) { return Math.max(1, Math.min(maxBars || 8, Math.floor((maxSec || 32) / unitSec))) };

  BG.create = function (opt) {
    opt = opt || {};
    var el = document.createElement('audio'), url = null, P = { el: el, buf: null, gain: null, unit: 0, bars: 0, active: false };
    el.loop = true; el.preload = 'auto'; el.setAttribute('playsinline', ''); el.setAttribute('aria-hidden', 'true'); el.style.display = 'none';
    (document.body || document.documentElement).appendChild(el);
    var setSrc = function (blob) { var u = URL.createObjectURL(blob); el.src = u; if (url) URL.revokeObjectURL(url); url = u; try { el.load() } catch (e) {} };
    // call from the Start tap: a muted play + pause lets the element start later from visibilitychange without a tap (iOS autoplay rule)
    P.unlock = function () {
      if (P.unlocked) return; P.unlocked = true;
      try {
        if (!el.src) setSrc(BG.wav([new Float32Array(4410)], 44100, 1, 0));
        el.muted = true; var p = el.play(); var done = function () { P.unlocking = null; if (!P.active) el.pause(); el.muted = false };
        if (p && p.then) P.unlocking = p.then(done, function () { P.unlocking = null; el.muted = false; P.unlocked = false }); else done();
      } catch (e) { P.unlocked = false; P.unlocking = null }
    };
    // buffer: the AudioBuffer of ONE loop unit (one bar); gain: the app's output gain. No-op when nothing changed.
    P.prepare = function (buffer, gain) {
      if (!buffer || (P.buf === buffer && P.gain === gain) || P.active) return;
      if (P.unlocking) { P.unlocking.then(function () { P.prepare(buffer, gain) }); return } // a new src would abort the unlock
      var chs = []; for (var c = 0; c < buffer.numberOfChannels; c++) chs.push(buffer.getChannelData(c));
      P.unit = buffer.length / buffer.sampleRate; P.bars = BG.barsFor(P.unit, opt.maxBars, opt.maxSec);
      setSrc(BG.wav(chs, buffer.sampleRate, P.bars, gain)); P.buf = buffer; P.gain = gain;
    };
    // seconds into the loop unit right now
    P.phase = function () { return P.unit ? (el.currentTime % P.unit) : 0 };
    // start at `phase` seconds into the unit. Resolves when the element plays; rejects when the browser refuses.
    // The element starts some tens of ms after play() (about 80 ms in desktop Chromium), so it would land behind the beat. Each hand-over
    // measures that start-up lag on the wall clock and the next one starts that much further into the bar (P.lag, 0 to 0.3 s).
    P.lag = 0;
    var learn = function (ph, t0) {
      var f = function () { if (performance.now() - t0 < 400) return; el.removeEventListener('timeupdate', f); if (!P.active) return; // past the start-up stall
        var lag = ph + (performance.now() - t0) / 1000 - el.currentTime; if (lag > -0.05 && lag < 0.5) P.lag = Math.max(0, Math.min(0.3, P.lag + lag)) };
      el.addEventListener('timeupdate', f);
    };
    P.play = function (phase) {
      P.active = true;
      var go = function () { var ph = Math.max(0, phase || 0) + P.lag, t0 = performance.now(); if (P.unit) ph %= P.unit;
        try { el.currentTime = ph } catch (e) {} el.muted = false; learn(ph, t0); return el.play() };
      var p = el.readyState >= 1 ? go() : new Promise(function (ok, no) {
        var t = setTimeout(function () { no(new Error('bgaudio: no metadata')) }, 3000);
        el.addEventListener('loadedmetadata', function f() { el.removeEventListener('loadedmetadata', f); clearTimeout(t); Promise.resolve(go()).then(ok, no) });
      });
      return Promise.resolve(p).catch(function (e) { P.active = false; el.pause(); throw e });
    };
    P.stop = function () { P.active = false; try { el.pause() } catch (e) {} };
    return P;
  };

  // Media Session (lock screen and Control Center): title/artist, and play/pause/stop routed to the app
  BG.media = function (on, info, h) {
    try {
      var ms = navigator.mediaSession; if (!ms) return;
      if (on && window.MediaMetadata && info) ms.metadata = new MediaMetadata(info);
      ms.playbackState = on ? 'playing' : 'paused';
      if (h) ['play', 'pause', 'stop'].forEach(function (k) { if (h[k]) try { ms.setActionHandler(k, h[k]) } catch (e) {} });
    } catch (e) {}
  };

  // v1.1.0: the platforms that suspend a hidden page's AudioContext. 'ios' = iPhone/iPad/iPod, or iPadOS's desktop-class Safari (Mac UA + touch)
  BG.platform = function () {
    var f = window.__bgForce; if (f === 'ios' || f === 'desktop') return f;
    var ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1) ? 'ios' : 'desktop';
  };
  // v1.1.0: call on visibilitychange -> hidden with the app's AudioContext and its hand-over. Returns 'now' (handed over at once) or 'watch'.
  var watchEnd = null;
  BG.onShown = function () { if (watchEnd) watchEnd() };
  BG.onHidden = function (ac, go) {
    BG.onShown(); BG.lastHidden = { mode: null, stalled: false };
    if (BG.platform() === 'ios' || !ac) { BG.lastHidden.mode = 'now'; go(); return 'now' }
    BG.lastHidden.mode = 'watch';
    var t0 = performance.now(), c0 = ac.currentTime, iv = null, rec = BG.lastHidden;
    var end = function () { clearInterval(iv); try { ac.removeEventListener('statechange', check) } catch (e) {} if (watchEnd === end) watchEnd = null };
    var check = function () {
      if (!(document.hidden || document.visibilityState === 'hidden')) { end(); return }
      var t = performance.now(), c = ac.currentTime, dt = (t - t0) / 1000;
      if (ac.state !== 'running' || (dt >= 0.3 && c - c0 < dt * 0.5)) { end(); rec.stalled = true; go(); return }
      if (dt >= 0.3) { t0 = t; c0 = c }
    };
    iv = setInterval(check, 300); try { ac.addEventListener('statechange', check) } catch (e) {}
    watchEnd = end; return 'watch';
  };

  // onHide / onShow on visibilitychange
  BG.watch = function (onHide, onShow) {
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden' || document.hidden) onHide(); else onShow() });
  };

  window.BgAudio = BG;
})();
