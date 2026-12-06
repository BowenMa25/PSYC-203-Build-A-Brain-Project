(function () {
// A small synthesized piano built on the Web Audio API.
// It models the parts of the instrument the project relies on:
//   - dampers (a string rings only while undamped),
//   - una corda (softer, duller strikes),
//   - sostenuto (keeps only the notes held at the moment it is pressed),
//   - sustain (lifts every damper),
//   - sympathetic resonance (undamped strings ring when related notes sound).
const { DAMPER_TOP, MIDI_LOW, MIDI_HIGH } = GM.piano;

const freqOf = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// natural ring time constant of an undamped string (low strings ring longer)
const tauFree = (m) => clamp(3.4 * Math.pow(261.6 / freqOf(m), 0.6), 0.35, 7);

const MAX_VOICES = 56;
// [interval in semitones, coupling] — harmonically related strings that resonate
const RESONANCES = [[12, 0.16], [19, 0.1], [24, 0.08], [28, 0.06], [31, 0.05], [36, 0.035], [-12, 0.1], [-19, 0.06], [-24, 0.05]];

class PianoEngine {
  constructor() {
    this.ctx = null;
    this.held = new Array(128).fill(false);
    this.level = new Float32Array(128);        // visual "activation" 0..1
    this.kind = new Array(128).fill('');       // last excitation type: normal | soft | sympathetic
    this.lastStrike = new Float64Array(128).fill(-10);
    this.voices = Array.from({ length: 128 }, () => []);
    this.active = [];
    this.pedals = { unaCorda: false, sostenuto: false, sustain: false };
    this.sostenutoSet = new Set();
    this.lidOpen = 1;
    this.listeners = { strike: [], change: [] };
  }

  on(evt, fn) { this.listeners[evt].push(fn); }
  emit(evt, ...a) { for (const fn of this.listeners[evt]) fn(...a); }

  get ready() { return !!this.ctx; }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.ctx = ctx;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.9;
    this.lidFilter = ctx.createBiquadFilter();
    this.lidFilter.type = 'lowpass';
    this.lidFilter.frequency.value = 18000;
    this.lidGain = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 12; comp.ratio.value = 4;
    comp.attack.value = 0.004; comp.release.value = 0.25;
    const reverb = ctx.createConvolver();
    reverb.buffer = this._impulse(2.4);
    const wet = ctx.createGain(); wet.gain.value = 0.22;
    this.bus.connect(this.lidFilter).connect(this.lidGain);
    this.lidGain.connect(comp);
    this.lidGain.connect(reverb).connect(wet).connect(comp);
    comp.connect(ctx.destination);
    // noise for hammer "thump"
    const len = Math.floor(ctx.sampleRate * 0.2);
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.setLid(this.lidOpen);
  }

  _impulse(seconds) {
    const ctx = this.ctx, rate = ctx.sampleRate, len = Math.floor(rate * seconds);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    return buf;
  }

  isDamped(m) {
    if (m > DAMPER_TOP) return false; // the top strings have no dampers at all
    return !(this.held[m] || this.pedals.sustain || this.sostenutoSet.has(m));
  }

  // ---- public controls ----
  noteOn(m, vel = 0.75, opts = {}) {
    if (m < MIDI_LOW || m > MIDI_HIGH) return;
    this.held[m] = true;
    if (!opts.silent) this.strike(m, vel, opts);
    this.emit('change');
  }

  noteOff(m) {
    if (m < MIDI_LOW || m > MIDI_HIGH) return;
    this.held[m] = false;
    this._refresh(m);
    this.emit('change');
  }

  setPedal(name, on) {
    if (this.pedals[name] === on) return;
    this.pedals[name] = on;
    if (name === 'sostenuto') {
      if (on) {
        // catch only the notes whose keys are down right now
        this.sostenutoSet = new Set();
        for (let m = MIDI_LOW; m <= DAMPER_TOP; m++) if (this.held[m]) this.sostenutoSet.add(m);
      } else {
        const old = this.sostenutoSet;
        this.sostenutoSet = new Set();
        old.forEach((m) => this._refresh(m));
      }
    }
    if (name === 'sustain' && !on) {
      for (let m = MIDI_LOW; m <= MIDI_HIGH; m++) this._refresh(m);
    }
    this.emit('change');
  }

  setLid(open) {
    this.lidOpen = open;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.lidGain.gain.setTargetAtTime(0.5 + 0.5 * open, t, 0.15);
    this.lidFilter.frequency.setTargetAtTime(1800 * Math.pow(10, open), t, 0.15);
  }

  releaseAll() {
    this.held.fill(false);
    this.pedals.sustain = false; this.pedals.unaCorda = false; this.pedals.sostenuto = false;
    this.sostenutoSet = new Set();
    for (let m = MIDI_LOW; m <= MIDI_HIGH; m++) this._damp(m, 0.05);
    this.emit('change');
  }

  // ---- per-frame visual update ----
  update(dt) {
    for (let m = MIDI_LOW; m <= MIDI_HIGH; m++) {
      if (this.level[m] < 0.002) { this.level[m] = 0; continue; }
      const tau = this.isDamped(m) ? 0.07 : tauFree(m) * 0.9;
      this.level[m] *= Math.exp(-dt / tau);
    }
  }

  // ---- sound ----
  strike(m, vel, opts = {}) {
    // a "salient" strike (e.g. your name) is not weakened by the attenuating soft pedal
    const soft = this.pedals.unaCorda && !opts.salient;
    this.level[m] = Math.max(this.level[m] * 0.5, clamp(vel * (soft ? 0.45 : 1), 0.05, 1));
    this.kind[m] = opts.salient ? 'salient' : soft ? 'soft' : 'normal';
    this.lastStrike[m] = performance.now();
    this.emit('strike', m, vel);
    if (!this.ctx) return;
    if (!opts.layer) this._damp(m, 0.03);
    const amp = 0.16 * Math.pow(vel, 1.6) * (soft ? 0.32 : 1);
    const bright = clamp(0.2 + 0.8 * vel - (soft ? 0.35 : 0), 0.05, 1);
    this._voice(m, freqOf(m), amp, bright, { detune: opts.detune || 0, thump: true, twin: !soft });
    // sympathetic resonance in undamped related strings
    for (const [iv, k] of RESONANCES) {
      const r = m + iv;
      if (r < MIDI_LOW || r > MIDI_HIGH || this.isDamped(r)) continue;
      // downward relations vibrate in an overtone that matches the struck note
      const sounding = iv > 0 ? freqOf(r) : freqOf(m);
      this._resonate(r, sounding, vel * k);
    }
  }

  _resonate(r, freq, strength) {
    // resonance is heard but not drawn, to keep the meter focused on attention & memory
    if (!this.ctx) return;
    // avoid piling up resonance voices on the same string
    const now = this.ctx.currentTime;
    const recent = this.voices[r].find((v) => v.sym && now - v.start < 0.25 && !v.damped);
    if (recent) return;
    this._voice(r, freq, 0.16 * strength * 1.6, 0.15, { attack: 0.12, partials: 3, sym: true });
  }

  _voice(m, f, amp, bright, o = {}) {
    const ctx = this.ctx, t = ctx.currentTime;
    const tau = tauFree(m);
    const env = ctx.createGain();
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = Math.min(18000, f * (2 + 14 * bright));
    filt.Q.value = 0.4;
    const damp = ctx.createGain();
    env.connect(filt).connect(damp).connect(this.bus);

    const attack = o.attack || 0.004;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(amp, t + attack);
    env.gain.setTargetAtTime(amp * 0.4, t + attack, tau * 0.12);    // fast "prompt" decay
    env.gain.setTargetAtTime(0, t + attack + tau * 0.3, tau);       // long "aftersound"

    const nMax = o.partials || (f > 2000 ? 3 : f > 1000 ? 5 : 8);
    const B = 0.00025; // inharmonicity of stiff steel strings
    const oscs = [];
    for (let n = 1; n <= nMax; n++) {
      const fn = f * n * Math.sqrt(1 + B * n * n);
      if (fn > 15000) break;
      const a = Math.pow(n, -1.15) * Math.exp(-(n - 1) * (1 - bright) * 0.55);
      const g = ctx.createGain();
      g.gain.setValueAtTime(a, t);
      if (n > 1) g.gain.setTargetAtTime(0, t, (tau * 0.9) / Math.pow(n - 1, 0.8));
      g.connect(env);
      const osc = ctx.createOscillator();
      osc.frequency.value = fn;
      osc.detune.value = o.detune || 0;
      osc.connect(g);
      osc.start(t);
      oscs.push(osc);
      if (o.twin && n <= 2) { // a second, slightly mistuned string in the unison = warmth
        const tw = ctx.createOscillator();
        tw.frequency.value = fn;
        tw.detune.value = (o.detune || 0) + 1.3;
        const tg = ctx.createGain();
        tg.gain.value = a * 0.55;
        tw.connect(tg).connect(env);
        tw.start(t);
        oscs.push(tw);
      }
    }
    const srcs = [];
    if (o.thump) {
      const nz = ctx.createBufferSource();
      nz.buffer = this.noise;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = clamp(f * 3, 300, 5000);
      bp.Q.value = 0.9;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(amp * 0.9, t);
      ng.gain.setTargetAtTime(0, t, 0.012);
      nz.connect(bp).connect(ng).connect(damp);
      nz.start(t);
      nz.stop(t + 0.15);
      srcs.push(nz);
    }
    const end = t + attack + tau * 0.3 + tau * 5;
    oscs.forEach((osc) => osc.stop(end));
    const voice = { m, oscs, damp, env, start: t, damped: false, sym: !!o.sym };
    oscs[0].onended = () => this._cleanup(voice);
    this.voices[m].push(voice);
    this.active.push(voice);
    const live = this.active.filter((v) => !v.damped);
    if (live.length > MAX_VOICES) this._kill(live[0], 0.04);
    return voice;
  }

  _refresh(m) { if (this.isDamped(m)) this._damp(m); }

  _damp(m, tc = 0.07) {
    if (!this.ctx) return;
    for (const v of this.voices[m]) this._kill(v, tc);
  }

  _kill(v, tc) {
    if (v.damped) return;
    v.damped = true;
    const t = this.ctx.currentTime;
    v.damp.gain.setTargetAtTime(0, t, tc);
    v.oscs.forEach((o) => { try { o.stop(t + tc * 10); } catch (e) { /* already stopped */ } });
  }

  _cleanup(v) {
    const list = this.voices[v.m];
    const i = list.indexOf(v);
    if (i >= 0) list.splice(i, 1);
    const j = this.active.indexOf(v);
    if (j >= 0) this.active.splice(j, 1);
    try { v.damp.disconnect(); } catch (e) { /* ignore */ }
  }
}

GM.audio = { PianoEngine, freqOf, tauFree };
})();
