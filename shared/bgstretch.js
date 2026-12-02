/* bgstretch.js v1.1.0 (2026-12-02; v1.1.0 adds h.hidden(): hand over only where hidden-page audio stops, see shared/bgaudio.js v1.1.0;
   owner report on desktop: switching tabs made the sound stutter. v1.0.0 2026-12-02, owner request: every app that plays sound keeps playing in another tab or app; CLAUDE.md "Background playback").
   Background playback for the players built on Signalsmith Stretch (speed + key on Web Audio): Blues Shuffle and Major 7th play-alongs,
   Song Dissector. Needs shared/bgaudio.js first (BgAudio.create and BgAudio.wav); plain script, gives window.BgStretch.

   iPad/iPhone Safari suspends a hidden page's AudioContext, and a playing <audio> element is what keeps going (see shared/bgaudio.js).
   These players stretch a recording live, so while the page is hidden one of three things plays, picked at the moment the page hides:
     1. "file": original speed or not, the key is unchanged and every part is on: the recording itself in an <audio> element at the same
        spot, sped up or slowed down by the element (playbackRate, pitch kept). No length limit; Loop on loops the whole track.
     2. "section": an A-B section with Loop on (up to 60 s per pass at the chosen speed): the section is rendered through the same engine
        (speed, key, parts) in an OfflineAudioContext while the page is visible, a second after the last change, and loops in the element
        like Simple Metronome's bar (whole passes per WAV, seam on the loop point). No length limit.
     3. "window": anything else (key changed or parts muted, no short section): the next WINDOW seconds from the playhead are rendered when the
        page hides (a few seconds of work), with Loop's wrap-arounds included, and play once. After that the sound stops until you come back.
   Web Audio is muted while the element plays. Coming back, the app's engine restarts at the element's spot (scheduled 0.12 s ahead, so the
   switch lands on the same point) and the element stops. Nothing changes while the page is visible. While hidden nothing can change except
   play/pause from the lock screen; the speed trainer holds the speed it had reached. The element's volume is baked into the rendered WAVs;
   in "file" mode iOS plays the element at full volume (it ignores audio.volume).
   App side: BgStretch.handover(opt) with
     opt.Stretch            the Signalsmith Stretch module (default export)
     opt.st()               {playing, ready, pos, dur, rate, semi, vol, A, B, loop (the Loop box), plain (key 0 and every part on),
                             file (URL of the recording for "file" mode, or null), id (anything that changes when the song or the mix changes)}
     opt.span(a0, a1)       Promise of {stems: [[Int16Array per channel]...], gains, sr, off}: the parts from a0 to a1 seconds (off = where the
                             span starts, in seconds of the track), at the engine's scale (16384 = full scale)
     opt.cfg(sr)            optional: engine.configure() options
     opt.ctx(), opt.mute(on), opt.resume(pos, at), opt.halt(pos), opt.toggle()
   then h.update() whenever settings change (cheap; it debounces), h.unlock() from the Play tap, h.hidden() / h.show() on visibilitychange.
   h.hidden() (v1.1.0) goes through BgAudio.onHidden: h.hide() at once on iPhone/iPad, elsewhere only if the audio engine actually stalls
   (desktop browsers keep a hidden tab's Web Audio playing, and a hand-over there is only an audible seam). h.hide() itself is unchanged and
   still hands over at once, so an app that has not moved to h.hidden() behaves exactly as v1.0.0. */
(function () {
  'use strict';
  var BS = {}, WINDOW = 120, SECTION_MAX = 60, PAD = 0.5, XF = 0.01;

  // one offline pass of the engine. secs of output; stems/gains as for setStems/setGains. Resolves to a stereo AudioBuffer.
  BS.render = function (Stretch, o) {
    var sr = o.sr, oc = new OfflineAudioContext(2, Math.ceil((o.secs + 0.1) * sr), sr), n = null;
    var free = function () { if (!n) return; try { n.disconnect(); n.port.onmessage = null; n.port.close() } catch (e) {} n = null };
    return Stretch(oc).then(function (node) {
      n = node; return o.cfg ? n.configure(o.cfg) : 0;
    }).then(function () {
      n.connect(oc.destination);
      return n.setStems(o.stems, [].concat.apply([], o.stems).map(function (x) { return x.buffer }));
    }).then(function () { return n.setGains(o.gains || o.stems.map(function () { return 1 })) })
      // awaited: an offline render delivers worklet messages only at suspends, so the schedule must land before rendering starts
      .then(function () { return n.schedule({ active: true, output: 0, input: o.input, rate: o.rate, semitones: o.semitones, loopStart: o.loopStart || 0, loopEnd: o.loopEnd || 0 }) })
      .then(function () {
        // the engine drops its parts while the render still runs (Chrome never frees a finished render's worklet memory)
        var q = n; oc.suspend(Math.floor(o.secs * sr / 128) * 128 / sr).then(function () { try { q.schedule({ active: false }); q.setStems([]) } catch (e) {} oc.resume() });
        return oc.startRendering();
      }).then(function (b) { free(); return b }, function (e) { free(); throw e });
  };

  // a mono/stereo AudioBuffer slice [a, b) frames
  var slice = function (buf, a, b) {
    var out = new AudioBuffer({ length: b - a, numberOfChannels: buf.numberOfChannels, sampleRate: buf.sampleRate });
    for (var c = 0; c < buf.numberOfChannels; c++) out.copyToChannel(buf.getChannelData(c).subarray(a, b), c);
    return out;
  };

  BS.handover = function (opt) {
    var BG = window.BgAudio, H = { on: false, mode: null, busy: null, clip: null, ver: 0 }, P = null, F = null, gen = 0, upT = null, userPaused = false, ours = false;
    var player = function () { if (!P && BG) { P = BG.create({ maxSec: 64 }); watch(P.el) } return P };
    var fileEl = function () {
      if (F) return F; F = document.createElement('audio'); F.preload = 'auto'; F.setAttribute('playsinline', ''); F.setAttribute('aria-hidden', 'true'); F.style.display = 'none';
      (document.body || document.documentElement).appendChild(F); F.lag = 0; watch(F); return F;
    };
    // paused from the lock screen or Control Center while hidden: coming back, the app shows paused at that spot
    var watch = function (el) {
      el.addEventListener('pause', function () { if (H.on && H.st && !ours && !el.ended) userPaused = true }); // H.st: only once our play() started
      el.addEventListener('play', function () { if (H.on && el === cur()) { userPaused = false; H.st = true } });
      ['playing', 'timeupdate'].forEach(function (ev) { el.addEventListener(ev, function () { if (H.on && !H.ok && el === cur() && !el.paused && el.currentTime > 0) muteNow() }) }); // WebKit can resolve play() late
    };
    var cur = function () { return H.mode === 'file' ? F : P && P.el };
    var el = function () { return H.mode === 'file' ? F : P && P.el };
    var keyOf = function (s) { return JSON.stringify([s.id, s.A, s.B, s.rate, s.semi]) };
    var mode = function (s) {
      var sec = s.A != null && s.B != null;
      if (sec && s.loop && (s.B - s.A) / s.rate <= SECTION_MAX) return 'section';
      if (s.plain && s.file && !sec) return 'file';
      return 'window';
    };
    // the section rendered for one whole pass: two passes are rendered and the second (settled) one is kept
    var renderSection = function (s) {
      var U = (s.B - s.A) / s.rate, k = keyOf(s);
      if (H.clip && H.clip.key === k) return Promise.resolve(H.clip);
      if (H.busy && H.busy.key === k) return H.busy.p;
      var p = opt.span(Math.max(0, s.A - PAD), Math.min(s.dur, s.B + PAD)).then(function (sp) {
        return BS.render(opt.Stretch, { Stretch: opt.Stretch, stems: sp.stems, gains: sp.gains, sr: sp.sr, cfg: opt.cfg && opt.cfg(sp.sr), secs: 2 * U + XF + 0.05,
          input: s.A - sp.off, rate: s.rate, semitones: s.semi, loopStart: s.A - sp.off, loopEnd: s.B - sp.off }).then(function (b) {
          var a = Math.round(U * sp.sr), z = Math.round(2 * U * sp.sr), buf = slice(b, a, z), f = Math.min(Math.round(XF * sp.sr), z - a, b.length - z);
          // the seam: the engine's output is not exactly the same pass after pass, so the clip's first XF seconds fade in from what really
          // followed its last sample (the next pass) to its own start: the loop point runs on without a step
          for (var ch = 0; ch < buf.numberOfChannels; ch++) { var d = buf.getChannelData(ch), nx = b.getChannelData(ch); for (var i = 0; i < f; i++) { var w = i / f; d[i] = (1 - w) * nx[z + i] + w * d[i] } }
          var clip = { key: k, buf: buf, U: (z - a) / sp.sr, A: s.A, L: s.B - s.A, r: s.rate };
          if (H.busy && H.busy.key === k) H.busy = null; H.clip = clip; return clip;
        });
      });
      p.catch(function () { if (H.busy && H.busy.key === k) H.busy = null });
      H.busy = { key: k, p: p }; return p;
    };
    // where the playhead goes next: [from, to] pieces in track seconds, following Loop's wrap-arounds, until `need` seconds of track are covered
    var pieces = function (s, need) {
      var sec = s.A != null && s.B != null, ls = s.loop ? (sec ? s.A : 0) : null, le = s.loop ? (sec ? s.B : s.dur) : (sec && s.pos < s.B ? s.B : s.dur);
      var out = [], at = s.pos, left = need;
      while (left > 1e-3 && out.length < 400) { var to = Math.min(le, at + left); if (to > at) { out.push([at, to]); left -= to - at } if (ls == null || le - ls < 0.05) break; at = ls }
      return out;
    };
    var renderWindow = function (s) {
      var pc = pieces(s, WINDOW * s.rate); if (!pc.length) return Promise.reject(new Error('bgstretch: at the end'));
      var lo = Math.min.apply(null, pc.map(function (x) { return x[0] })), hi = Math.max.apply(null, pc.map(function (x) { return x[1] }));
      return opt.span(Math.max(0, lo - PAD), Math.min(s.dur, hi + PAD)).then(function (sp) {
        // the pieces laid end to end (that is what the engine's own loop does), with PAD of lead-in before the first
        var f0 = Math.round((pc[0][0] - sp.off) * sp.sr), pre = Math.min(f0, Math.round(PAD * sp.sr)), tot = pre;
        pc.forEach(function (x) { tot += Math.round((x[1] - x[0]) * sp.sr) });
        var stems = sp.stems.map(function (chs) {
          return chs.map(function (d) { var o = new Int16Array(tot), w = 0; o.set(d.subarray(f0 - pre, f0), 0); w = pre;
            pc.forEach(function (x) { var a = Math.round((x[0] - sp.off) * sp.sr), n = Math.round((x[1] - x[0]) * sp.sr); o.set(d.subarray(a, Math.min(d.length, a + n)), w); w += n }); return o });
        });
        var secs = Math.min(WINDOW, (tot - pre) / sp.sr / s.rate);
        return BS.render(opt.Stretch, { stems: stems, gains: sp.gains, sr: sp.sr, cfg: opt.cfg && opt.cfg(sp.sr), secs: secs, input: pre / sp.sr, rate: s.rate, semitones: s.semi }).then(function (b) {
          var n = Math.min(b.length, Math.round(secs * sp.sr));
          return { buf: slice(b, 0, n), pc: pc, r: s.rate, secs: n / sp.sr };
        });
      });
    };
    // the track position the hidden player has reached, `ahead` seconds from now; null = it ran out (or the end of the track)
    var where = function (ahead) {
      var e = el(); if (!e) return null; var t = e.currentTime;
      if (H.mode === 'file') { if (e.ended) return null; var p = t + ahead * e.playbackRate; return e.loop && e.duration ? p % e.duration : Math.min(p, e.duration || p) }
      if (H.mode === 'section') { var c = H.cur; return c.A + (((t + ahead) % c.U) / c.U) * c.L }
      var w = H.cur; if (e.ended) return { end: w.pc[w.pc.length - 1][1] };
      var x = (t + ahead) * w.r; for (var i = 0; i < w.pc.length; i++) { var d = w.pc[i][1] - w.pc[i][0]; if (x <= d) return w.pc[i][0] + x; x -= d }
      return { end: w.pc[w.pc.length - 1][1] };
    };
    var muteNow = function () { if (gen === H.g && H.on) { H.ok = true; opt.mute(true) } };

    H.unlock = function () { var p = player(); if (p) p.unlock(); var f = fileEl(); if (!f.dataset.ok) { f.dataset.ok = 1; try { if (!f.src) { f.src = URL.createObjectURL(BG.wav([new Float32Array(4410)], 44100, 1, 0)) } f.muted = true; var q = f.play(); var d = function () { if (!H.on) f.pause(); f.muted = false }; if (q && q.then) q.then(d, function () { f.muted = false; f.dataset.ok = '' }); else d() } catch (e) {} } };
    // settings changed (or playback started): keep the section clip and the recording's element ready while the page is visible
    H.update = function () {
      clearTimeout(upT); if (H.on) return;
      upT = setTimeout(function () {
        var s = opt.st(); if (!s.ready || !s.playing || document.hidden || H.on) return;
        var m = mode(s);
        if (m === 'section') renderSection(s).then(function (c) { if (!H.on) player().prepare(c.buf, s.vol) }, function (e) { console.warn('bgstretch', e) });
        else if (m === 'file') { var f = fileEl(); if (f.dataset.src !== s.file) { f.dataset.src = s.file; f.src = s.file; try { f.load() } catch (e) {} } }
      }, 1000);
    };
    H.hide = function () {
      var s = opt.st(); if (!s.ready || !s.playing || H.on || !BG) return;
      var g = ++gen, m = mode(s); H.g = g; H.ok = false; H.st = false; H.on = true; H.mode = m; userPaused = false; ours = false;
      var fail = function (e) { if (g !== gen || userPaused) return; /* a lock-screen pause can reject the element's pending play(): not a failure */ console.warn('bgstretch', e); H.on = false; H.mode = null; opt.mute(false) };
      if (m === 'file') {
        var f = fileEl(), fresh = f.currentSrc !== s.file || f.readyState < 1; if (f.currentSrc !== s.file) { f.dataset.src = s.file; f.src = s.file }
        f.loop = !!s.loop; f.playbackRate = f.defaultPlaybackRate = s.rate; f.preservesPitch = f.webkitPreservesPitch = true; f.volume = Math.max(0, Math.min(1, s.vol));
        var go = function () { var ph = s.pos + (Date.now() - t0) / 1000 * s.rate + f.lag * s.rate, w0 = performance.now(); try { f.currentTime = ph } catch (e) {} f.muted = false;
          // learn the element's start-up lag (as bgaudio.js does) so the next hand-over starts on the spot
          var lf = function () { if (performance.now() - w0 < 400) return; f.removeEventListener('timeupdate', lf); if (!H.on) return; var lag = (ph + (performance.now() - w0) / 1000 * s.rate - f.currentTime) / s.rate; if (lag > -0.05 && lag < 0.5) f.lag = Math.max(0, Math.min(0.3, f.lag + lag)) };
          f.addEventListener('timeupdate', lf); return f.play() };
        var t0 = Date.now(), p = !fresh ? go() : new Promise(function (ok, no) { var to = setTimeout(function () { no(new Error('no metadata')) }, 4000);
          f.addEventListener('loadedmetadata', function lm() { f.removeEventListener('loadedmetadata', lm); clearTimeout(to); Promise.resolve(go()).then(ok, no) }) });
        Promise.resolve(p).then(muteNow, function (e) { try { f.pause() } catch (x) {} fail(e) });
        return;
      }
      var pl = player(), t1 = Date.now();
      var start = m === 'section' ? renderSection(s).then(function (c) { if (g !== gen) return; H.cur = c; pl.prepare(c.buf, s.vol); pl.el.loop = true;
          var at = s.pos + (Date.now() - t1) / 1000 * s.rate, ph = (((at - c.A) % c.L + c.L) % c.L) / c.r; return pl.play(ph) })
        : renderWindow(s).then(function (w) { if (g !== gen) return; H.cur = w; pl.prepare(w.buf, s.vol); pl.el.loop = false;
          // the render took a moment, and Web Audio kept playing (where the browser let it): start that far in
          return pl.play(Math.min(w.secs - 0.05, (Date.now() - t1) / 1000)) });
      start.then(function () { if (g === gen) muteNow() }, fail);
    };
    H.hidden = function () { var c = null; try { c = opt.ctx() } catch (e) {} if (BG && BG.onHidden) BG.onHidden(c, H.hide); else H.hide() };
    H.show = function () {
      if (BG && BG.onShown) BG.onShown();
      if (!H.on) return; var g = ++gen, c = opt.ctx(), e0 = el();
      // paused from the lock screen (or it ran out): show paused at that spot, whatever state the audio engine is in
      if (userPaused || !e0 || e0.paused) { var p0 = where(0); H.on = false; H.mode = null; ours = true; try { if (P && e0 === P.el) P.stop(); else if (e0) e0.pause() } catch (x) {} ours = false;
        opt.mute(false); opt.halt(p0 && p0.end != null ? p0.end : p0 == null ? opt.st().dur : p0); return }
      Promise.race([c.state === 'running' ? 0 : c.resume(), new Promise(function (r) { setTimeout(r, 1500) })]).then(function () {
        if (g !== gen || !H.on) return; if (c.state !== 'running') return; // still suspended: the element plays on (the next tap tries again)
        var e = el(), lead = 0.12, stopEl = function () { ours = true; try { if (P && e === P.el) P.stop(); else e.pause() } catch (x) {} ours = false };
        if (userPaused || !e || e.paused && !e.ended) { var p0 = where(0); H.on = false; H.mode = null; stopEl(); opt.mute(false); opt.halt(p0 && p0.end != null ? p0.end : p0); return }
        var p = where(lead);
        if (p == null || p.end != null) { H.on = false; H.mode = null; stopEl(); opt.mute(false); opt.halt(p && p.end != null ? p.end : opt.st().dur); return }
        var at = c.currentTime + lead; opt.resume(p, at); H.on = false;
        setTimeout(function () { if (!H.on) { stopEl(); H.mode = null } }, lead * 1000);
      }).catch(function () {});
    };
    // Media Session: lock screen / Control Center play and pause
    H.media = function (info) {
      if (!BG) return;
      BG.media(true, info, {
        play: function () { if (H.on) { var e = el(); if (e) e.play().catch(function () {}) } else opt.toggle(true) },
        pause: function () { if (H.on) { var e = el(); if (e) e.pause() } else opt.toggle(false) },
        stop: function () { if (H.on) { var e = el(); if (e) e.pause() } else opt.toggle(false) }
      });
    };
    H.debug = function () { var e = el(); return { on: H.on, ok: H.ok, mode: H.mode, el: e, cur: H.cur, clip: H.clip, paused: e ? e.paused : null, userPaused: userPaused, flag: F && F.lag, plag: P && P.lag } };
    return H;
  };

  window.BgStretch = BS;
})();
