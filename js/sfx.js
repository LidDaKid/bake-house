// synthesized sound effects (WebAudio, no files)
const SFX = (() => {
  let ac = null, master = null, nbuf = null;
  let muted = false;
  try { muted = localStorage.getItem('bakehouse-mute') === '1'; } catch (e) {}

  function ctx() {
    if (!ac) {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      master = ac.createGain(); master.gain.value = muted ? 0 : 0.45; master.connect(ac.destination);
    }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }
  function noiseSrc() {
    const a = ctx();
    if (!nbuf) { nbuf = a.createBuffer(1, a.sampleRate * 2, a.sampleRate); const d = nbuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    const s = a.createBufferSource(); s.buffer = nbuf; s.loop = true; s.loopStart = Math.random(); return s;
  }
  // one-shot filtered noise
  function burst({type = 'bandpass', freq = 1000, q = 1, peak = .3, a = .004, d = .15, delay = 0, sweep}) {
    if (muted) return; const A = ctx(), t = A.currentTime + delay;
    const s = noiseSrc(), f = A.createBiquadFilter(), g = A.createGain();
    f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + a + d);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    s.connect(f).connect(g).connect(master); s.start(t); s.stop(t + a + d + .05);
  }
  // one-shot tone
  function tone({freq = 440, type = 'sine', peak = .2, a = .004, d = .2, delay = 0, slide}) {
    if (muted) return; const A = ctx(), t = A.currentTime + delay;
    const o = A.createOscillator(), g = A.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + a + d);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
    o.connect(g).connect(master); o.start(t); o.stop(t + a + d + .05);
  }
  // ---------- cozy christmas music box (public domain carols) ----------
  let musicOn = true; try { musicOn = localStorage.getItem('bakehouse-music') !== '0'; } catch (e) {}
  let mg = null, mTimer = null, songI = 0, noteI = 0, nextT = 0, beatPos = 0;
  const N = s => s.trim().split(/\s+/).map(t => { const [n, b] = t.split(':'); return [n === 'r' ? null : +n, +b]; });
  const SONGS = [
    {bpm: 168, bells: true, n: N('64:1 64:1 64:2 64:1 64:1 64:2 64:1 67:1 60:1.5 62:.5 64:4 65:1 65:1 65:1.5 65:.5 65:1 64:1 64:1 64:.5 64:.5 64:1 62:1 62:1 64:1 62:2 67:2 64:1 64:1 64:2 64:1 64:1 64:2 64:1 67:1 60:1.5 62:.5 64:4 65:1 65:1 65:1.5 65:.5 65:1 64:1 64:1 64:.5 64:.5 67:1 67:1 65:1 62:1 60:4')},
    {bpm: 132, n: N('67:1.5 65:.5 64:1 62:1 60:1 62:1 64:1 60:1 62:.5 64:.5 65:.5 62:.5 64:1.5 62:.5 60:1 59:1 60:2 67:1.5 65:.5 64:1 62:1 60:1 62:1 64:1 60:1 62:.5 64:.5 65:.5 62:.5 64:1.5 62:.5 60:1 59:1 60:2 62:1.5 64:.5 65:1 62:1 64:1.5 65:.5 67:1 62:1 64:.5 66:.5 67:1 69:.5 71:.5 72:1 71:1 69:1 67:2 67:1.5 65:.5 64:1 62:1 60:1 62:1 64:1 60:1 69:.5 69:.5 69:.5 69:.5 67:1.5 65:.5 64:1 62:1 60:2')},
    {bpm: 150, waltz: true, n: N('62:1 67:1 67:.5 69:.5 67:.5 66:.5 64:1 64:1 64:1 69:1 69:.5 71:.5 69:.5 67:.5 66:1 62:1 62:1 71:1 71:.5 72:.5 71:.5 69:.5 67:1 64:1 62:.5 62:.5 64:1 69:1 66:1 67:3')},
    {bpm: 112, waltz: true, n: N('60:1 65:.75 65:.25 65:1.5 67:.5 69:.75 69:.25 69:1.5 69:.5 67:.5 69:.5 70:1 64:1 67:1 65:1 r:1 72:.5 72:.5 69:.5 74:1.5 72:.5 72:.5 70:.5 70:1.5 70:.5 70:.5 67:.5 72:1.5 70:.5 70:.5 69:.5 69:2')},
  ];
  const mf = m => 440 * Math.pow(2, (m - 69) / 12);
  function box(m, t, len) {
    const A = ac, f = mf(m + 12);
    [[1, .11, 'sine'], [2, .035, 'sine'], [4.02, .012, 'triangle']].forEach(([h, pk, ty]) => {
      const o = A.createOscillator(), g = A.createGain(); o.type = ty; o.frequency.value = f * h;
      const d = Math.min(1.6, .5 + len * 1.2) / (h > 1 ? 2 : 1);
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(pk, t + .006); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(mg); o.start(t); o.stop(t + d + .05); });
  }
  function bass(m, t, len) { const A = ac, o = A.createOscillator(), g = A.createGain(); o.type = 'triangle'; o.frequency.value = mf(m - 24);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(.06, t + .02); g.gain.exponentialRampToValueAtTime(0.0001, t + len * .95); o.connect(g).connect(mg); o.start(t); o.stop(t + len); }
  function bell(t, pk) { const A = ac, s = A.createBufferSource(); if (!nbuf) noiseSrc(); s.buffer = nbuf; const f = A.createBiquadFilter(), g = A.createGain(); f.type = 'highpass'; f.frequency.value = 7000;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(pk, t + .01); g.gain.exponentialRampToValueAtTime(0.0001, t + .12); s.connect(f).connect(g).connect(mg); s.start(t, Math.random()); s.stop(t + .15); }
  function schedule() {
    if (!ac || !musicOn) return;
    while (nextT < ac.currentTime + 0.5) {
      const song = SONGS[songI % SONGS.length], sec = 60 / song.bpm;
      if (noteI >= song.n.length) { songI++; noteI = 0; beatPos = 0; nextT += sec * 3; continue; }
      const [m, b] = song.n[noteI++], len = b * sec, bar = song.waltz ? 3 : 2;
      if (m !== null) box(m, nextT, len);
      if (m !== null && Math.abs(beatPos % bar) < 0.01) bass(m, nextT, Math.min(len * 2, sec * bar));
      if (song.bells) for (let k = 0; k < b; k += .5) bell(nextT + k * sec, k % 1 ? .025 : .045);
      beatPos += b; nextT += len;
    }
  }
  function startMusic() {
    if (!musicOn) return; const A = ctx();
    if (!mg) { mg = A.createGain(); mg.gain.value = 0.55; mg.connect(master); }
    if (mTimer) return; songI = (Math.random() * SONGS.length) | 0; noteI = 0; beatPos = 0; nextT = A.currentTime + 0.3;
    mTimer = setInterval(schedule, 120); schedule();
  }
  function stopMusic() { if (mTimer) clearInterval(mTimer); mTimer = null; if (mg) { mg.disconnect(); mg = null; } }

  // continuous loops with a level knob
  function loop(build) {
    const A = ctx(), out = A.createGain(); out.gain.value = 0; out.connect(master);
    const nodes = build(A, out);
    let alive = true;
    return {
      level(v, ramp = .08) { if (!alive) return; out.gain.setTargetAtTime(muted ? 0 : v, A.currentTime, ramp); },
      stop() { if (!alive) return; alive = false; out.gain.setTargetAtTime(0, A.currentTime, .05);
        setTimeout(() => nodes.forEach(n => { try { n.stop(); } catch (e) {} }), 400); },
    };
  }

  // ---------- sounds ----------
  const throttle = {};
  const ok = (k, ms) => { const n = performance.now(); if (throttle[k] && n - throttle[k] < ms) return false; throttle[k] = n; return true; };

  let pourLoop = null;
  function pourStart(liquid) {
    if (muted) return; pourStop();
    pourLoop = loop((A, out) => {
      const s = noiseSrc(), f = A.createBiquadFilter(), f2 = A.createBiquadFilter();
      if (liquid) { f.type = 'bandpass'; f.frequency.value = 650; f.Q.value = 2.5; f2.type = 'lowpass'; f2.frequency.value = 1400; }
      else { f.type = 'bandpass'; f.frequency.value = 3200; f.Q.value = .7; f2.type = 'highpass'; f2.frequency.value = 900; }
      // flutter
      const lfo = A.createOscillator(), lg = A.createGain(); lfo.frequency.value = liquid ? 7 : 13; lg.gain.value = liquid ? 220 : 600;
      lfo.connect(lg).connect(f.frequency); lfo.start();
      s.connect(f).connect(f2).connect(out); s.start();
      return [s, lfo];
    });
    pourLoop.level(liquid ? .5 : .32, .06);
  }
  function pourStop() { if (pourLoop) { pourLoop.stop(); pourLoop = null; } }

  let mixerLoop = null;
  function mixer(on) {
    if (on && !mixerLoop && !muted) {
      mixerLoop = loop((A, out) => {
        const o = A.createOscillator(), o2 = A.createOscillator(), f = A.createBiquadFilter();
        o.type = 'sawtooth'; o.frequency.value = 118; o2.type = 'square'; o2.frequency.value = 236.5;
        f.type = 'lowpass'; f.frequency.value = 700;
        const g2 = A.createGain(); g2.gain.value = .3;
        o.connect(f); o2.connect(g2).connect(f); f.connect(out);
        const s = noiseSrc(), nf = A.createBiquadFilter(), ng = A.createGain(); nf.type = 'bandpass'; nf.frequency.value = 2500; ng.gain.value = .4;
        s.connect(nf).connect(ng).connect(out);
        o.start(); o2.start(); s.start(); return [o, o2, s];
      });
      mixerLoop.level(.14, .05);
    } else if (!on && mixerLoop) { mixerLoop.stop(); mixerLoop = null; }
  }

  let sizzleLoop = null;
  function sizzle(v) {
    if (v > 0.01 && !sizzleLoop && !muted) {
      sizzleLoop = loop((A, out) => {
        const s = noiseSrc(), f = A.createBiquadFilter(), f2 = A.createBiquadFilter();
        f.type = 'highpass'; f.frequency.value = 3500; f2.type = 'peaking'; f2.frequency.value = 6000; f2.gain.value = 6;
        const lfo = A.createOscillator(), lg = A.createGain(); lfo.type = 'square'; lfo.frequency.value = 23; lg.gain.value = .35;
        const am = A.createGain(); am.gain.value = .65; lfo.connect(lg).connect(am.gain); lfo.start();
        s.connect(f).connect(f2).connect(am).connect(out); s.start(); return [s, lfo];
      });
    }
    if (sizzleLoop) { if (v <= 0.01) { sizzleLoop.stop(); sizzleLoop = null; } else sizzleLoop.level(Math.min(.5, v)); }
  }

  let boilLoop = null;
  function boil(v) {
    if (v > 0.01 && !boilLoop && !muted) {
      boilLoop = loop((A, out) => { const s = noiseSrc(), f = A.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 500; f.Q.value = .8;
        const lfo = A.createOscillator(), lg = A.createGain(); lfo.type = 'sawtooth'; lfo.frequency.value = 9; lg.gain.value = .5;
        const am = A.createGain(); am.gain.value = .5; lfo.connect(lg).connect(am.gain); lfo.start();
        s.connect(f).connect(am).connect(out); s.start(); return [s, lfo]; });
    }
    if (boilLoop) { if (v <= 0.01) { boilLoop.stop(); boilLoop = null; } else boilLoop.level(Math.min(.45, v)); }
  }
  let rollLoop = null;
  function rolling(on) {
    if (on && !rollLoop && !muted) {
      rollLoop = loop((A, out) => { const s = noiseSrc(), f = A.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 260; s.connect(f).connect(out); s.start(); return [s]; });
      rollLoop.level(.5);
    } else if (!on && rollLoop) { rollLoop.stop(); rollLoop = null; }
  }

  return {
    get muted() { return muted; },
    setMuted(m) { muted = m; try { localStorage.setItem('bakehouse-mute', m ? '1' : '0'); } catch (e) {}
      if (master) master.gain.value = m ? 0 : 0.45; if (m) { pourStop(); mixer(false); sizzle(0); rolling(false); boil(0); } },
    unlock() { try { ctx(); } catch (e) {} },
    click() { tone({freq: 1100, type: 'triangle', peak: .05, d: .03}); },
    pourStart, pourStop, mixer, sizzle, rolling, boil,
    sprinkle() { for (let i = 0; i < 3; i++) burst({type: 'highpass', freq: 4000, peak: .12, d: .04, delay: i * .035}); },
    dump(liquid) {
      if (liquid) { burst({type: 'bandpass', freq: 700, q: 2, peak: .35, a: .02, d: .35, sweep: 300}); tone({freq: 300, slide: 120, peak: .08, d: .15, delay: .05}); }
      else { burst({type: 'bandpass', freq: 2200, q: .8, peak: .3, a: .01, d: .3}); burst({type: 'lowpass', freq: 300, peak: .25, d: .1, delay: .08}); }
    },
    crack() { burst({type: 'highpass', freq: 2500, peak: .5, a: .001, d: .03}); burst({type: 'bandpass', freq: 1800, q: 3, peak: .3, a: .001, d: .04, delay: .03});
      burst({type: 'lowpass', freq: 500, peak: .25, a: .01, d: .18, delay: .09}); },
    swish(v = 1) { if (!ok('swish', 110)) return; burst({type: 'bandpass', freq: 1600 + Math.random() * 1200, q: 1.5, peak: .07 * v + .03, a: .03, d: .1}); },
    plop() { tone({freq: 320, slide: 110, peak: .25, d: .12}); burst({type: 'lowpass', freq: 400, peak: .2, d: .08}); },
    stamp() { tone({freq: 170, slide: 90, peak: .3, d: .09}); burst({type: 'bandpass', freq: 900, q: 1, peak: .2, d: .05}); },
    thud() { if (!ok('thud', 220)) return; burst({type: 'lowpass', freq: 220, peak: .45, a: .005, d: .12}); },
    door(open) { if (open) { burst({type: 'bandpass', freq: 500, q: 4, peak: .12, a: .05, d: .35, sweep: 700}); tone({freq: 90, peak: .25, d: .18, delay: .3}); }
      else { tone({freq: 75, peak: .4, d: .2}); burst({type: 'lowpass', freq: 500, peak: .3, d: .1}); } },
    tray() { burst({type: 'bandpass', freq: 1400, q: 2, peak: .18, a: .05, d: .3}); tone({freq: 420, type: 'triangle', peak: .08, d: .15, delay: .25}); },
    ding() { tone({freq: 1320, peak: .12, d: .5}); tone({freq: 1760, peak: .06, d: .5, delay: .01}); },
    timer() { for (let i = 0; i < 3; i++) tone({freq: 1760, type: 'square', peak: .05, a: .01, d: .14, delay: i * .3}); },
    flip() { burst({type: 'bandpass', freq: 600, q: 1, peak: .15, a: .06, d: .12, sweep: 1600}); burst({type: 'lowpass', freq: 600, peak: .35, d: .06, delay: .3}); },
    hiss(v = 1) { burst({type: 'highpass', freq: 3000, peak: .25 * v, a: .01, d: .5}); },
    batter() { burst({type: 'lowpass', freq: 700, q: 1, peak: .3, a: .03, d: .25}); },
    get musicOn() { return musicOn; },
    setMusic(on) { musicOn = on; try { localStorage.setItem('bakehouse-music', on ? '1' : '0'); } catch (e) {} if (on) startMusic(); else stopMusic(); },
    startMusic,
    jingle(stars) {
      const notes = stars >= 4 ? [523, 659, 784, 1047] : stars >= 2.5 ? [523, 659, 784] : [392, 370, 349, 330];
      notes.forEach((f, i) => tone({freq: f, type: 'triangle', peak: .12, d: stars >= 2.5 ? .3 : .45, delay: i * (stars >= 2.5 ? .11 : .22)}));
    },
  };
})();
