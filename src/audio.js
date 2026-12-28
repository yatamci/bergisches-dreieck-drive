export class CityAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.enabled = true;
    this.engineOsc = null;
    this.engineOsc2 = null;
    this.engineGain = null;
    this.windGain = null;
    this.rainGain = null;
    this.nextAmbient = 0;
    this.started = false;
  }

  async start() {
    if (this.started) {
      if (this.ctx?.state === 'suspended') await this.ctx.resume();
      return;
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    this.ctx = new AudioContextClass({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.master.gain.value = this.enabled ? 0.72 : 0;
    const compressor = this.ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.ratio.value = 5;
    this.master.connect(compressor).connect(this.ctx.destination);

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.025;
    const engineFilter = this.ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 620;
    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 58;
    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = 'square';
    this.engineOsc2.frequency.value = 29;
    const osc2Gain = this.ctx.createGain();
    osc2Gain.gain.value = 0.45;
    this.engineOsc.connect(engineFilter);
    this.engineOsc2.connect(osc2Gain).connect(engineFilter);
    engineFilter.connect(this.engineGain).connect(this.master);
    this.engineOsc.start();
    this.engineOsc2.start();
    this.engineFilter = engineFilter;

    const noise = this.#noiseSource();
    const windFilter = this.ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 520;
    windFilter.Q.value = 0.55;
    this.windGain = this.ctx.createGain();
    this.windGain.gain.value = 0;
    noise.connect(windFilter).connect(this.windGain).connect(this.master);
    noise.start();

    const rainNoise = this.#noiseSource();
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 1400;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;
    rainNoise.connect(rainFilter).connect(this.rainGain).connect(this.master);
    rainNoise.start();

    this.started = true;
    this.nextAmbient = this.ctx.currentTime + 2.5;
  }

  #noiseSource() {
    const length = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.72 + white * 0.28;
      data[i] = last;
    }
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    return source;
  }

  setEnabled(enabled) {
    this.enabled = enabled;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(enabled ? 0.72 : 0, this.ctx.currentTime, 0.04);
    }
  }

  update(speedKmh, throttle, raining, cityDensity = 0.7) {
    if (!this.started || !this.ctx) return;
    const now = this.ctx.currentTime;
    const rpm = 58 + Math.min(165, Math.abs(speedKmh) * 1.25) + Math.max(0, throttle) * 28;
    this.engineOsc.frequency.setTargetAtTime(rpm, now, 0.055);
    this.engineOsc2.frequency.setTargetAtTime(rpm * 0.5, now, 0.055);
    this.engineFilter.frequency.setTargetAtTime(520 + Math.abs(speedKmh) * 9, now, 0.08);
    this.engineGain.gain.setTargetAtTime(0.022 + Math.min(0.045, Math.abs(speedKmh) / 2600) + Math.max(0, throttle) * 0.012, now, 0.08);
    this.windGain.gain.setTargetAtTime(Math.min(0.075, Math.abs(speedKmh) / 1800), now, 0.12);
    this.rainGain.gain.setTargetAtTime(raining ? 0.035 : 0, now, 0.25);

    if (this.enabled && now >= this.nextAmbient) {
      const roll = Math.random();
      if (roll < 0.30) this.#distantHorn();
      else if (roll < 0.52) this.#voices();
      else if (roll < 0.68) this.#dog();
      else if (roll < 0.82) this.#siren();
      else this.#birdOrCityClank();
      const density = Math.max(0.15, Math.min(1, cityDensity));
      this.nextAmbient = now + 2.2 + Math.random() * (8.5 - density * 4.5);
    }
  }

  #output(pan = 0, gainValue = 0.1) {
    const gain = this.ctx.createGain();
    gain.gain.value = gainValue;
    let node = gain;
    if (this.ctx.createStereoPanner) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      gain.connect(panner);
      node = panner;
    }
    node.connect(this.master);
    return gain;
  }

  horn() {
    if (!this.started) return;
    this.#hornTone(392, 0, 0.48, 0.16, 0);
    this.#hornTone(494, 0, 0.48, 0.13, 0);
  }

  #distantHorn() {
    const pan = Math.random() * 1.6 - 0.8;
    const base = 330 + Math.random() * 130;
    const repeats = Math.random() < 0.35 ? 2 : 1;
    for (let i = 0; i < repeats; i++) {
      this.#hornTone(base, i * 0.34, 0.22, 0.035 + Math.random() * 0.035, pan);
      this.#hornTone(base * 1.26, i * 0.34, 0.22, 0.026, pan);
    }
  }

  #hornTone(freq, delay, duration, volume, pan) {
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq * 2;
    filter.Q.value = 1.4;
    const gain = this.#output(pan, 0);
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.018);
    gain.gain.setValueAtTime(volume, now + duration - 0.035);
    gain.gain.linearRampToValueAtTime(0, now + duration);
    osc.connect(filter).connect(gain);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  }

  #voices() {
    const pan = Math.random() * 1.5 - 0.75;
    const people = 2 + Math.floor(Math.random() * 3);
    for (let p = 0; p < people; p++) {
      let t = this.ctx.currentTime + Math.random() * 0.35;
      const base = 105 + Math.random() * 115;
      const syllables = 4 + Math.floor(Math.random() * 7);
      for (let i = 0; i < syllables; i++) {
        const dur = 0.09 + Math.random() * 0.16;
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(base * (0.92 + Math.random() * 0.22), t);
        osc.frequency.exponentialRampToValueAtTime(base * (0.82 + Math.random() * 0.35), t + dur);
        const formant = this.ctx.createBiquadFilter();
        formant.type = 'bandpass';
        formant.frequency.value = 520 + Math.random() * 950;
        formant.Q.value = 4.5;
        const gain = this.#output(pan + (Math.random() - 0.5) * 0.18, 0);
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(0.012 + Math.random() * 0.014, t + 0.025);
        gain.gain.linearRampToValueAtTime(0, t + dur);
        osc.connect(formant).connect(gain);
        osc.start(t);
        osc.stop(t + dur + 0.02);
        t += dur + 0.035 + Math.random() * 0.12;
      }
    }
  }

  #dog() {
    const pan = Math.random() * 1.7 - 0.85;
    const count = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < count; i++) {
      const t = this.ctx.currentTime + i * (0.24 + Math.random() * 0.1);
      const osc = this.ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.setValueAtTime(520 + Math.random() * 160, t);
      osc.frequency.exponentialRampToValueAtTime(210, t + 0.11);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 850;
      filter.Q.value = 1.1;
      const gain = this.#output(pan, 0);
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(0.045, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      osc.connect(filter).connect(gain);
      osc.start(t);
      osc.stop(t + 0.15);
    }
  }

  #siren() {
    const pan = Math.random() * 1.4 - 0.7;
    const start = this.ctx.currentTime;
    const duration = 4.8;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(650, start);
    for (let i = 0; i < 6; i++) {
      osc.frequency.linearRampToValueAtTime(i % 2 ? 650 : 980, start + (i + 1) * duration / 6);
    }
    const gain = this.#output(pan, 0);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.018, start + 1.1);
    gain.gain.setValueAtTime(0.018, start + duration - 1.2);
    gain.gain.linearRampToValueAtTime(0, start + duration);
    osc.connect(gain);
    osc.start(start);
    osc.stop(start + duration + 0.05);
  }

  #birdOrCityClank() {
    if (Math.random() < 0.55) {
      const pan = Math.random() * 1.6 - 0.8;
      for (let i = 0; i < 3; i++) {
        const t = this.ctx.currentTime + i * 0.17;
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(2400 + Math.random() * 900, t);
        osc.frequency.exponentialRampToValueAtTime(1700, t + 0.09);
        const gain = this.#output(pan, 0);
        gain.gain.setValueAtTime(0, t);
        gain.gain.linearRampToValueAtTime(0.012, t + 0.015);
        gain.gain.linearRampToValueAtTime(0, t + 0.1);
        osc.connect(gain);
        osc.start(t);
        osc.stop(t + 0.12);
      }
    } else {
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = 180 + Math.random() * 240;
      const gain = this.#output(Math.random() * 1.4 - 0.7, 0);
      gain.gain.setValueAtTime(0.025, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(gain);
      osc.start(t);
      osc.stop(t + 0.3);
    }
  }

  crash(intensity = 0.5) {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    const noise = this.#noiseSource();
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    const gain = this.#output(0, 0);
    gain.gain.setValueAtTime(Math.min(0.22, 0.05 + intensity * 0.18), t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.32);
    noise.connect(filter).connect(gain);
    noise.start(t);
    noise.stop(t + 0.36);
  }
}
