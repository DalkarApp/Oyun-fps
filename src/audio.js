// Tüm sesler Web Audio ile gerçek zamanlı sentezlenir (dış ses dosyası gerekmez):
// silahlar, motorlar, siren, korna, adımlar, rüzgâr, yağmur, gök gürültüsü, kuşlar, cırcır böcekleri,
// hayvanlar, kasa sesi, kafe/market ve arayüz sesleri. Konumsal sesler mesafe ve yöne göre ayarlanır.
import { rand, clamp } from './util.js';

export class Audio {
  constructor() {
    this.ctx = null; this.enabled = false; this.master = null;
    this.listener = { x: 0, y: 0, z: 0, yaw: 0 };
    this.volume = 0.8;
    this.ambState = { wind: 0, rain: 0, night: 0 };
  }
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = this.volume;
    const comp = this.ctx.createDynamicsCompressor();
    this.master.connect(comp); comp.connect(this.ctx.destination);
    // beyaz gürültü tamponu
    const len = this.ctx.sampleRate * 2;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // kahverengi gürültü (rüzgâr/gök gürültüsü)
    this.brownBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const b = this.brownBuf.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = last * 3.5; }
    this._initAmbience();
    this.enabled = true;
  }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }
  get t() { return this.ctx.currentTime; }
  // Dinleyicinin sağ vektörüne göre -1 (sol) .. 1 (sağ)
  _pan(dx, dz) {
    const d = Math.hypot(dx, dz) || 1, y = this.listener.yaw;
    return clamp((dx * Math.cos(y) - dz * Math.sin(y)) / d, -1, 1);
  }

  _noise(buf = this.noiseBuf, loop = false) {
    const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = loop;
    if (!loop) s.playbackRate.value = rand(0.9, 1.1);
    return s;
  }
  // Konumsal çıkış düğümü: mesafeye göre kazanç + sağ/sol
  _out(pos, maxDist = 120, vol = 1) {
    const g = this.ctx.createGain();
    const p = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    if (pos) {
      const L = this.listener;
      const dx = pos.x - L.x, dz = pos.z - L.z, dy = (pos.y || 0) - L.y;
      const d = Math.hypot(dx, dy, dz);
      g.gain.value = vol * clamp(1 - d / maxDist, 0, 1) ** 2;
      if (p) {
        p.pan.value = this._pan(dx, dz) * 0.8;
      }
    } else g.gain.value = vol;
    if (p) { g.connect(p); p.connect(this.master); } else g.connect(this.master);
    return g;
  }

  gunshot(kind = 'pistol', pos = null) {
    if (!this.enabled) return;
    const P = {
      pistol: { f: 1800, dur: 0.18, boom: 120, vol: 0.7 },
      rifle: { f: 2400, dur: 0.22, boom: 90, vol: 0.85 },
      hunting: { f: 1500, dur: 0.4, boom: 70, vol: 1.0 },
      shotgun: { f: 1100, dur: 0.45, boom: 60, vol: 1.0 },
      smg: { f: 2600, dur: 0.12, boom: 140, vol: 0.6 },
    }[kind] || { f: 1800, dur: 0.2, boom: 100, vol: 0.7 };
    const out = this._out(pos, 400, P.vol);
    const t = this.t;
    const n = this._noise();
    const bp = this.ctx.createBiquadFilter(); bp.type = 'lowpass'; bp.frequency.setValueAtTime(P.f * 3, t); bp.frequency.exponentialRampToValueAtTime(300, t + P.dur);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(0.001, t + P.dur);
    n.connect(bp); bp.connect(g); g.connect(out); n.start(t); n.stop(t + P.dur + 0.05);
    const o = this.ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(P.boom * 2, t); o.frequency.exponentialRampToValueAtTime(P.boom * 0.4, t + 0.15);
    const og = this.ctx.createGain(); og.gain.setValueAtTime(0.9, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.25);
    // yankı (açık arazide uzak tepeler)
    const n2 = this._noise(); const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600;
    const g2 = this.ctx.createGain(); g2.gain.setValueAtTime(0, t); g2.gain.linearRampToValueAtTime(0.18, t + 0.25); g2.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
    n2.connect(lp); lp.connect(g2); g2.connect(out); n2.start(t); n2.stop(t + 1.5);
  }
  click(freq = 900, dur = 0.04, vol = 0.3) {
    if (!this.enabled) return;
    const t = this.t, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'square'; o.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.01);
  }
  reload() { if (!this.enabled) return; this.click(500, 0.05, 0.3); setTimeout(() => this.click(1200, 0.04, 0.3), 350); setTimeout(() => this.click(800, 0.06, 0.35), 900); }
  empty() { this.click(1500, 0.02, 0.2); }
  ui() { this.click(1200, 0.03, 0.12); }
  cash() {
    if (!this.enabled) return;
    const t = this.t;
    [1318, 1568, 2093].forEach((f, i) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + i * 0.07); g.gain.linearRampToValueAtTime(0.25, t + i * 0.07 + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.07 + 0.4);
      o.connect(g); g.connect(this.master); o.start(t + i * 0.07); o.stop(t + i * 0.07 + 0.45);
    });
  }
  hurt() {
    if (!this.enabled) return;
    const t = this.t, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(110, t + 0.25);
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
    g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(lp); lp.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.32);
  }
  impact(pos, soft = false) {
    if (!this.enabled) return;
    const out = this._out(pos, 60, soft ? 0.3 : 0.6), t = this.t, n = this._noise();
    const lp = this.ctx.createBiquadFilter(); lp.type = 'bandpass'; lp.frequency.value = soft ? 400 : 2000;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    n.connect(lp); lp.connect(g); g.connect(out); n.start(t); n.stop(t + 0.1);
  }
  crash(pos, strength = 1) {
    if (!this.enabled) return;
    const out = this._out(pos, 150, clamp(strength, 0.2, 1.2)), t = this.t, n = this._noise();
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(3000, t); lp.frequency.exponentialRampToValueAtTime(200, t + 0.5);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(1, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
    n.connect(lp); lp.connect(g); g.connect(out); n.start(t); n.stop(t + 0.65);
    // metal çınlaması
    const o = this.ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = rand(300, 600);
    const og = this.ctx.createGain(); og.gain.setValueAtTime(0.2, t); og.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    o.connect(og); og.connect(out); o.start(t); o.stop(t + 0.75);
  }
  step(surface, run) {
    if (!this.enabled) return;
    const t = this.t, n = this._noise();
    const f = [700, 300, 1800, 500, 2200, 600, 400, 2400, 250][surface] || 800;
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = surface === 1 ? 0.6 : 1.2;
    const g = this.ctx.createGain(); const v = run ? 0.22 : 0.13;
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + (surface === 1 ? 0.18 : 0.09));
    n.connect(bp); bp.connect(g); g.connect(this.master); n.start(t); n.stop(t + 0.2);
  }
  splash() {
    if (!this.enabled) return;
    const t = this.t, n = this._noise(); const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 800;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    n.connect(hp); hp.connect(g); g.connect(this.master); n.start(t); n.stop(t + 0.4);
  }
  thunder() {
    if (!this.enabled) return;
    const t = this.t, n = this._noise(this.brownBuf);
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 300;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1.2, t + 0.1);
    g.gain.linearRampToValueAtTime(0.6, t + 0.8); g.gain.exponentialRampToValueAtTime(0.001, t + 4);
    n.connect(lp); lp.connect(g); g.connect(this.master); n.start(t); n.stop(t + 4.2);
  }
  animal(kind, pos) {
    if (!this.enabled) return;
    const out = this._out(pos, 90, 0.6), t = this.t;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    if (kind === 'geyik') { o.type = 'sawtooth'; o.frequency.setValueAtTime(700, t); o.frequency.linearRampToValueAtTime(450, t + 0.5); }
    else if (kind === 'yabandomuzu') { o.type = 'sawtooth'; o.frequency.setValueAtTime(110, t); o.frequency.linearRampToValueAtTime(80, t + 0.35); }
    else if (kind === 'ayi') { o.type = 'sawtooth'; o.frequency.setValueAtTime(90, t); o.frequency.linearRampToValueAtTime(60, t + 0.9); }
    else if (kind === 'kurt') { o.type = 'sine'; o.frequency.setValueAtTime(400, t); o.frequency.linearRampToValueAtTime(700, t + 0.6); o.frequency.linearRampToValueAtTime(500, t + 1.6); }
    else { o.type = 'square'; o.frequency.setValueAtTime(1600, t); o.frequency.linearRampToValueAtTime(900, t + 0.1); }
    const dur = kind === 'kurt' ? 1.8 : kind === 'ayi' ? 1.0 : 0.5;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = kind === 'tavsan' ? 3000 : 1200;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.4, t + 0.05); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(lp); lp.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
  }
  scream(pos) {
    if (!this.enabled) return;
    const out = this._out(pos, 70, 0.4), t = this.t, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(rand(500, 800), t); o.frequency.linearRampToValueAtTime(rand(300, 400), t + 0.6);
    const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1200; bp.Q.value = 2;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.5, t + 0.05); g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    o.connect(bp); bp.connect(g); g.connect(out); o.start(t); o.stop(t + 0.75);
  }
  horn(pos) {
    if (!this.enabled) return;
    const out = this._out(pos, 150, 0.4), t = this.t;
    [370, 466].forEach((f) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.type = 'square'; o.frequency.value = f;
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1500;
      g.gain.setValueAtTime(0.25, t); g.gain.setValueAtTime(0.25, t + 0.4); g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      o.connect(lp); lp.connect(g); g.connect(out); o.start(t); o.stop(t + 0.55);
    });
  }

  // Sürekli çalan motor sesi (her araç için bir tane)
  createEngine(kind) {
    if (!this.enabled) return null;
    const base = { offroad: 38, pickup: 34, sedan: 45, sports: 60, race: 70, police: 48 }[kind] || 45;
    const o1 = this.ctx.createOscillator(), o2 = this.ctx.createOscillator();
    o1.type = 'sawtooth'; o2.type = 'square';
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600;
    const g = this.ctx.createGain(); g.gain.value = 0;
    const pan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    const n = this._noise(this.noiseBuf, true); const ng = this.ctx.createGain(); ng.gain.value = 0;
    const nbp = this.ctx.createBiquadFilter(); nbp.type = 'bandpass'; nbp.frequency.value = 1200;
    o1.connect(lp); o2.connect(lp); lp.connect(g);
    n.connect(nbp); nbp.connect(ng);
    if (pan) { g.connect(pan); ng.connect(pan); pan.connect(this.master); } else { g.connect(this.master); ng.connect(this.master); }
    o1.start(); o2.start(); n.start();
    return {
      base, o1, o2, lp, g, ng, pan,
      update: (rpm, throttle, pos, skid = 0, vol = 1) => {
        const L = this.listener;
        let att = 1, pn = 0;
        if (pos) {
          const dx = pos.x - L.x, dz = pos.z - L.z; const d = Math.hypot(dx, dz);
          att = clamp(1 - d / 140, 0, 1) ** 2;
          pn = this._pan(dx, dz) * 0.7;
        }
        const f = base * (0.6 + rpm * 2.4);
        const tt = this.t;
        o1.frequency.setTargetAtTime(f, tt, 0.05); o2.frequency.setTargetAtTime(f * 0.5, tt, 0.05);
        lp.frequency.setTargetAtTime(300 + throttle * 1800 + rpm * 800, tt, 0.05);
        g.gain.setTargetAtTime((0.07 + throttle * 0.08) * att * vol, tt, 0.05);
        ng.gain.setTargetAtTime(skid * 0.25 * att * vol, tt, 0.05);
        if (pan) pan.pan.setTargetAtTime(pn, tt, 0.05);
      },
      stop: () => { try { g.gain.setTargetAtTime(0, this.t, 0.05); ng.gain.setTargetAtTime(0, this.t, 0.05); setTimeout(() => { o1.stop(); o2.stop(); n.stop(); }, 300); } catch (e) { /* zaten durdu */ } },
    };
  }
  createSiren() {
    if (!this.enabled) return null;
    const o = this.ctx.createOscillator(); o.type = 'sawtooth';
    const lfo = this.ctx.createOscillator(); lfo.frequency.value = 0.45;
    const lg = this.ctx.createGain(); lg.gain.value = 350;
    lfo.connect(lg); lg.connect(o.frequency); o.frequency.value = 950;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    const g = this.ctx.createGain(); g.gain.value = 0;
    const pan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    o.connect(lp); lp.connect(g); if (pan) { g.connect(pan); pan.connect(this.master); } else g.connect(this.master);
    o.start(); lfo.start();
    return {
      update: (pos, on) => {
        const L = this.listener; const dx = pos.x - L.x, dz = pos.z - L.z; const d = Math.hypot(dx, dz);
        g.gain.setTargetAtTime(on ? 0.14 * clamp(1 - d / 300, 0, 1) ** 2 : 0, this.t, 0.1);
        if (pan) pan.pan.setTargetAtTime(this._pan(dx, dz) * 0.7, this.t, 0.1);
      },
      stop: () => { try { o.stop(); lfo.stop(); } catch (e) { /* */ } },
    };
  }

  _initAmbience() {
    const mk = (buf, type, freq, q = 0.7) => {
      const s = this._noise(buf, true); const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = this.ctx.createGain(); g.gain.value = 0; s.connect(f); f.connect(g); g.connect(this.master); s.start();
      return { f, g };
    };
    this.amb = {
      wind: mk(this.brownBuf, 'bandpass', 400, 0.5),
      rain: mk(this.noiseBuf, 'highpass', 2500, 0.5),
      sea: mk(this.brownBuf, 'lowpass', 500, 0.5),
      city: mk(this.brownBuf, 'lowpass', 250, 0.5),
    };
    this.birdTimer = 2; this.cricketTimer = 1;
    this.ambState = { wind: 0, rain: 0, night: 0 };
  }
  setAmbience(s) { Object.assign(this.ambState, s); }
  updateAmbience(dt, ctx) {
    if (!this.enabled) return;
    const s = this.ambState, t = this.t;
    const indoorK = ctx.indoor ? 0.25 : 1;
    this.amb.wind.g.gain.setTargetAtTime(clamp(s.wind * 0.35, 0, 0.6) * indoorK * (ctx.inVehicle ? 0.5 : 1), t, 0.3);
    this.amb.wind.f.frequency.setTargetAtTime(250 + s.wind * 500 + Math.sin(t * 0.5) * 100, t, 0.3);
    this.amb.rain.g.gain.setTargetAtTime(s.rain * 0.22 * indoorK, t, 0.5);
    this.amb.sea.g.gain.setTargetAtTime(clamp(1 - ctx.seaDist / 200, 0, 1) * 0.35 * (0.6 + s.wind * 0.5) * (0.7 + Math.sin(t * 0.4) * 0.3), t, 0.5);
    this.amb.city.g.gain.setTargetAtTime(ctx.inCity ? 0.12 * indoorK : 0, t, 0.8);
    // kuşlar (gündüz, doğada, yağmursuz)
    this.birdTimer -= dt;
    if (this.birdTimer < 0) {
      this.birdTimer = rand(1.5, 6);
      if (s.night < 0.3 && s.rain < 0.2 && !ctx.indoor && ctx.nature) this._bird();
    }
    this.cricketTimer -= dt;
    if (this.cricketTimer < 0) {
      this.cricketTimer = rand(0.3, 1.2);
      if (s.night > 0.6 && s.rain < 0.2 && ctx.season !== 'kis' && !ctx.indoor) this._cricket();
    }
  }
  _bird() {
    const t = this.t, n = Math.floor(rand(2, 6)), base = rand(2200, 4200);
    const pan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
    const out = this.ctx.createGain(); out.gain.value = rand(0.03, 0.08);
    if (pan) { pan.pan.value = rand(-1, 1); out.connect(pan); pan.connect(this.master); } else out.connect(this.master);
    for (let i = 0; i < n; i++) {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.type = 'sine';
      const st = t + i * rand(0.08, 0.16);
      o.frequency.setValueAtTime(base, st); o.frequency.exponentialRampToValueAtTime(base * rand(1.2, 1.6), st + 0.06);
      g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(1, st + 0.01); g.gain.exponentialRampToValueAtTime(0.001, st + 0.08);
      o.connect(g); g.connect(out); o.start(st); o.stop(st + 0.1);
    }
  }
  _cricket() {
    const t = this.t, o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.type = 'sine'; o.frequency.value = rand(4200, 4800);
    const am = this.ctx.createOscillator(); am.frequency.value = 30; const ag = this.ctx.createGain(); ag.gain.value = 0.5;
    am.connect(ag); ag.connect(g.gain);
    g.gain.setValueAtTime(0.02, t); g.gain.linearRampToValueAtTime(0, t + 0.4);
    o.connect(g); g.connect(this.master); o.start(t); am.start(t); o.stop(t + 0.45); am.stop(t + 0.45);
  }
}
