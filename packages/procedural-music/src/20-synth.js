// ─────────────────────────────────────────────────────────────────────────────
// The synthesizer. A small Web Audio graph plays a seeded, generative
// soundtrack: a pad chord per bar, a bass pulse, soft percussion and a sparse
// melody. Intent changes reach the running graph as short ramps, so switching
// from a calm scene to combat thickens the texture instead of restarting it.
// ─────────────────────────────────────────────────────────────────────────────

PM.Synth = {
  ctx: null,
  master: null,
  compressor: null,
  delay: null,
  feedback: null,
  wet: null,
  padFilter: null,
  padBus: null,
  noise: null,
  running: false,
  timer: null,
  nextTime: 0,
  step: 0,
  bar: 0,
  chatId: null,
  seed: PM.seedForChat(""),
  random: PM.rng(PM.seedForChat("")),
  root: 45,
  chord: [],
  padVoices: [],
  intent: PM.DEFAULT_INTENT,
  volume: 0.7,
  muted: false,
  unlockBound: false,

  /** Build the graph once, on the first intent that needs sound. */
  ensureGraph() {
    if (this.ctx) return true;
    const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (typeof Ctor !== "function") return false;
    const ctx = new Ctor();
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 18;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.01;
    compressor.release.value = 0.3;
    const delay = ctx.createDelay(1);
    delay.delayTime.value = 0.31;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.26;
    const wet = ctx.createGain();
    wet.gain.value = PM.PALETTES[this.intent.palette].wet;
    const padFilter = ctx.createBiquadFilter();
    padFilter.type = "lowpass";
    padFilter.frequency.value = PM.PALETTES[this.intent.palette].cutoff;
    padFilter.Q.value = 0.7;
    const padBus = ctx.createGain();
    padBus.gain.value = 0.16;

    master.connect(compressor);
    master.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(wet);
    wet.connect(compressor);
    compressor.connect(ctx.destination);
    padFilter.connect(padBus);
    padBus.connect(master);

    this.ctx = ctx;
    this.master = master;
    this.compressor = compressor;
    this.delay = delay;
    this.feedback = feedback;
    this.wet = wet;
    this.padFilter = padFilter;
    this.padBus = padBus;

    // One second of white noise, reused by every percussion hit.
    const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const channel = noise.getChannelData(0);
    for (let index = 0; index < channel.length; index++) channel[index] = Math.random() * 2 - 1;
    this.noise = noise;

    // WebKit interrupts a running context (a call, the page sent to the background) and resumes it only on a
    // gesture, so listen for one again while the music should play.
    ctx.addEventListener?.("statechange", () => {
      if (this.running && ctx.state !== "running" && ctx.state !== "closed") this.bindUnlock();
    });
    this.bindUnlock();
    return true;
  },

  /**
   * Browsers hold the context until a user activation. A touch's pointerdown is
   * not one, so listen for the events that are and stay bound until the context
   * actually runs.
   */
  bindUnlock() {
    if (this.unlockBound || !globalThis.addEventListener) return;
    this.unlockBound = true;
    const events = ["pointerup", "touchend", "click", "keydown"];
    const options = { capture: true, passive: true };
    const unlock = () => {
      if (!this.running) return;
      this.resume().then(() => {
        if (this.ctx?.state !== "running" || !this.unlockBound) return;
        this.unlockBound = false;
        for (const type of events) globalThis.removeEventListener(type, unlock, options);
      });
    };
    for (const type of events) globalThis.addEventListener(type, unlock, options);
  },

  /** Resume a suspended or interrupted context; the promise settles once the browser answers. */
  resume() {
    if (!this.ctx || this.ctx.state === "running" || this.ctx.state === "closed") return Promise.resolve();
    return this.ctx.resume().catch(() => {});
  },

  /** Ask for sound now, and keep a gesture listener bound in case the browser waits for the next tap. */
  wake() {
    this.resume();
    if (this.ctx && this.ctx.state !== "running") this.bindUnlock();
  },

  stepSeconds() {
    return 60 / this.intent.tempo / 2;
  },

  start() {
    this.ensureGraph();
    if (!this.ctx) return;
    this.wake();
    if (this.running) return;
    this.running = true;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.05;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.12);
    this.timer = setInterval(() => this.pump(), 250);
    this.pump();
  },

  /** Schedule everything inside a short lookahead; Web Audio's clock keeps the beat. */
  pump() {
    if (!this.running || !this.ctx) return;
    const now = this.ctx.currentTime;
    // A throttled or frozen tab falls behind the audio clock. Skip the missed
    // steps instead of firing them all at once in the past, and come back in on
    // the next downbeat with a fresh chord.
    if (this.nextTime < now) {
      this.nextTime = now + 0.05;
      this.step += (16 - (this.step % 16)) % 16;
    }
    const horizon = now + 1.4;
    let guard = 0;
    while (this.nextTime < horizon && guard++ < 64) {
      this.playStep(this.nextTime, this.step);
      this.nextTime += this.stepSeconds();
      this.step++;
    }
  },

  playStep(time, step) {
    const intent = this.intent;
    const inBar = step % 16;
    if (inBar === 0) {
      this.chord = PM.chordFor(intent, this.bar++, this.root);
      this.padChord(time, this.chord);
      this.applyTimbre(time);
    }
    if (
      inBar === 0 ||
      (inBar === 8 && intent.energy > 0.3) ||
      (intent.energy > 0.65 && (inBar === 6 || inBar === 14))
    ) {
      this.bass(time, inBar === 0 ? 1 : 0.55);
    }
    if (intent.energy > 0.25) {
      if (inBar === 0 || inBar === 8) this.kick(time, 0.85);
      if (intent.energy > 0.6 && (inBar === 4 || inBar === 12)) this.kick(time, 0.55);
      if (intent.energy > 0.45 && (inBar === 4 || inBar === 12)) this.noiseHit(time, 0.16, 1800, 0.22);
      if (intent.energy > 0.3 && inBar % 2 === 0) this.noiseHit(time, 0.035, 7200, 0.05 + intent.energy * 0.05);
      if (intent.energy > 0.75 && inBar % 2 === 1) this.noiseHit(time, 0.028, 9600, 0.35);
    }
    if (this.random() < 0.08 + intent.energy * 0.4) {
      const note = PM.melodyNote(intent, this.root, this.random());
      if (note !== null) this.pluck(time, note);
    }
  },

  /** Replace the pad with a new chord: the old voices fade out under the new one. */
  padChord(time, notes) {
    const palette = PM.PALETTES[this.intent.palette] || PM.PALETTES.warm;
    const previous = this.padVoices;
    this.padVoices = [];
    for (const voice of previous) {
      voice.gain.gain.cancelScheduledValues(time);
      voice.gain.gain.setTargetAtTime(0, time, 0.35);
      voice.osc.stop(time + 2.4);
    }
    for (const note of notes) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = palette.wave;
      osc.frequency.value = PM.frequency(note);
      osc.detune.value = (this.random() * 2 - 1) * palette.detune;
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(0.055, time, 0.6);
      osc.connect(gain);
      gain.connect(this.padFilter);
      osc.start(time);
      this.padVoices.push({ osc, gain });
    }
  },

  bass(time, weight) {
    const note = (this.chord[0] ?? this.root) - 12;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = PM.frequency(note);
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(0.14 * weight, time, 0.015);
    gain.gain.setTargetAtTime(0.0001, time + 0.08, 0.16);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(time);
    osc.stop(time + 1.2);
  },

  kick(time, weight) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(130, time);
    osc.frequency.exponentialRampToValueAtTime(42, time + 0.14);
    gain.gain.setValueAtTime(0.5 * weight, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.22);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(time);
    osc.stop(time + 0.3);
  },

  noiseHit(time, duration, frequency, weight) {
    if (!this.noise) return;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = this.ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = frequency;
    filter.Q.value = 0.8;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(weight, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);
    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    source.start(time);
    source.stop(time + duration + 0.02);
  },

  pluck(time, note) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = "triangle";
    osc.frequency.value = PM.frequency(note);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(0.09, time + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.5);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(time);
    osc.stop(time + 0.6);
  },

  /**
   * Move the filter, echo and pad level toward the intent from `time`. Without a time it applies a new intent now, and
   * first drops the targets the scheduler queued for coming downbeats under the old one.
   */
  applyTimbre(time) {
    if (!this.ctx) return;
    if (time === undefined) {
      time = this.ctx.currentTime;
      for (const param of [this.padFilter.frequency, this.wet.gain, this.padBus.gain])
        param.cancelScheduledValues(time);
    }
    const palette = PM.PALETTES[this.intent.palette] || PM.PALETTES.warm;
    this.padFilter.frequency.setTargetAtTime(
      Math.max(300, palette.cutoff * (1 - this.intent.tension * 0.35)),
      time,
      0.5,
    );
    this.wet.gain.setTargetAtTime(palette.wet, time, 0.6);
    this.padBus.gain.setTargetAtTime(0.12 + this.intent.energy * 0.1, time, 0.6);
  },

  // Stopped music keeps fading out to silence; start() brings back the volume and mute set meanwhile.
  setVolume(value) {
    this.volume = PM.clamp(PM.number(value, this.volume), 0, 1);
    if (this.ctx && this.running)
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.1);
  },

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.ctx && this.running)
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.1);
  },

  /** The chat seeds the music; changing chats reseeds the next phrase. */
  setActive(active, chatId) {
    if (!active) {
      this.stop();
      return;
    }
    const nextId = typeof chatId === "string" ? chatId : "";
    if (nextId !== this.chatId) {
      this.chatId = nextId;
      this.seed = PM.seedForChat(nextId);
      this.random = PM.rng(this.seed);
      this.root = 45 + (this.seed % 12);
      this.bar = 0;
      this.step = 0;
    }
    this.wake();
  },

  /** Music DJ's intent, partial or complete. "stop"/"pause"/"none" ends the music. */
  play(value) {
    const intent = PM.normalizeIntent(value, this.intent);
    if (intent.action === "stop" || intent.action === "pause" || intent.action === "none") {
      this.stop();
      return;
    }
    this.intent = intent;
    this.applyTimbre();
    this.start();
  },

  /** Game Mode's stock scene, without the Music DJ. */
  setScene(scene) {
    this.play(PM.intentFromScene(scene, this.intent));
  },

  stop() {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(0, now, 0.22);
    for (const voice of this.padVoices) {
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setTargetAtTime(0, now, 0.2);
      voice.osc.stop(now + 1.2);
    }
    this.padVoices = [];
    setTimeout(() => {
      if (!this.running && this.ctx) this.ctx.suspend?.().catch?.(() => {});
    }, 1400);
  },
};
