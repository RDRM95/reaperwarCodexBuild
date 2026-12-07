/**
 * Procedural Web Audio sound design. No recorded assets: every sound is
 * synthesised (noise bursts, filtered oscillators, modulated drones). Audio
 * starts only after a user gesture, per browser policy.
 */
export type SoundId =
  | 'oculus_pulse'
  | 'gunner_spinal'
  | 'gunner_beam'
  | 'gunner_thanix'
  | 'gunner_glance'
  | 'gunner_charge'
  | 'gunner_signal'
  | 'gunner_warning'
  | 'target_lock'
  | 'battery_ready'
  | 'ui_open'
  | 'ui_click'
  | 'ui_hover'
  | 'ui_confirm'
  | 'alert'
  | 'ma_small'
  | 'ma_large'
  | 'hades_internal'
  | 'nuclear_internal'
  | 'nuclear_external'
  | 'thanix'
  | 'reaper_beam'
  | 'impact_barrier'
  | 'impact_hull'
  | 'explosion_small'
  | 'explosion_large'
  | 'reaper_death'
  | 'reaper_death_small'
  | 'gardian'
  | 'torpedo'
  // Added 7 Dec 2026 (the owner: "subtle sounds, improve existing sound effects").
  | 'rail_fire'
  | 'barrier_down'
  | 'fighter_launch'
  | 'helm_bell'
  | 'console_blip'
  | 'klaxon';

export interface AudioSettings {
  master: number;
  sfx: number;
  music: number;
  muted: boolean;
  /**
   * Silent vacuum: nothing that happens outside the ship is heard, because nothing carries it. What is left is
   * what a crew would hear: the interface, and in the gun sight the ship's own guns and the blows on its own hull,
   * which come through the structure. Off (the default): the simulated observer hears the battle, as a film does.
   */
  vacuum?: boolean;
}

/** Sounds made outside the listener's own ship: silent with `vacuum` on. */
const OUTSIDE: ReadonlySet<SoundId> = new Set<SoundId>(['oculus_pulse', 'ma_small', 'ma_large', 'hades_internal', 'nuclear_internal', 'nuclear_external', 'thanix', 'reaper_beam',
  'impact_barrier', 'impact_hull', 'explosion_small', 'explosion_large', 'reaper_death', 'reaper_death_small', 'gardian', 'torpedo', 'rail_fire', 'barrier_down', 'fighter_launch']);

/**
 * How much of a sound is sent into the space it is heard in (a long dark tail, as of a large hull or a hall): 0 to
 * 1. The interface is dry; a small gun has a little; an explosion and a heavy gun have the most. Pure, so it can
 * be tested.
 */
export function spaceOf(id: SoundId): number {
  if (id.startsWith('ui') || id === 'alert' || id === 'target_lock' || id === 'battery_ready' || id === 'gunner_glance' || id === 'gunner_warning' || id === 'console_blip') return 0;
  if (id.startsWith('nuclear_') || id === 'explosion_large' || id === 'reaper_death' || id === 'rail_fire') return 0.5;
  if (id === 'reaper_beam' || id === 'explosion_small' || id === 'reaper_death_small' || id === 'hades_internal' || id === 'barrier_down') return 0.42;
  if (id === 'ma_large' || id === 'thanix' || id === 'impact_hull' || id === 'impact_barrier' || id === 'oculus_pulse') return 0.32;
  if (id === 'helm_bell' || id === 'klaxon') return 0.25;
  return 0.16;
}

/**
 * The same gun fired a hundred times is not the same sound a hundred times: each playing is tuned a little off
 * the last, by a factor between 1 − `spread` and 1 + `spread`, the same for the same count. Pure.
 */
export function detuneOf(count: number, spread = 0.06): number {
  const x = Math.sin(count * 12.9898 + 4.1414) * 43758.5453;
  return 1 + (2 * (x - Math.floor(x)) - 1) * spread;
}

/**
 * Where a sound is heard from, −1 hard left to 1 hard right: `across` is how far to the camera's right the thing
 * is and `distance` how far away it is, in the same units. Never hard over: a thing dead abeam is 0.8. Pure.
 */
export function panOf(across: number, distance: number): number {
  if (!(distance > 1e-9) || !Number.isFinite(across)) return 0;
  return Math.max(-0.8, Math.min(0.8, (across / distance) * 0.8));
}

/** What the listener is in: nothing (a free view of the battle), with a ship (its drives are heard), or on a bridge. */
export interface AudioScene {
  seat: 'none' | 'ship' | 'bridge';
  /** The ship's main drive, 0 to 1. */
  thrust: number;
  /** 0 all well, 0.5 action stations, 1 the hull failing. */
  alert: number;
}

/**
 * The levels of the beds that sound all the time, from what the listener is in. On a bridge: air and the hum of
 * the ship, and the drive felt through the deck. With a ship, from outside: its drive. Otherwise nothing. All are
 * quiet: the loudest is under a tenth of a gun. Pure.
 */
export function sceneLevels(scene: AudioScene): { air: number; hum: number; drive: number } {
  const thrust = Math.max(0, Math.min(1, scene.thrust));
  if (scene.seat === 'bridge') return { air: 0.026, hum: 0.012, drive: 0.012 + 0.03 * thrust };
  if (scene.seat === 'ship') return { air: 0, hum: 0, drive: 0.01 + 0.05 * thrust };
  return { air: 0, hum: 0, drive: 0 };
}

export class AudioEngine {
  private ctx?: AudioContext;
  private master?: GainNode;
  private sfxBus?: GainNode;
  private musicBus?: GainNode;
  private noiseBuffer?: AudioBuffer;
  private ambienceStarted = false;
  private lastPlay = new Map<SoundId, number>();
  /** The space sounds are sent into: a long dark tail made once from noise. */
  private space?: ConvolverNode;
  /** How many times each sound has been played, for its tuning (see detuneOf). */
  private played = new Map<SoundId, number>();
  /** The beds that sound all the time (see sceneLevels), made the first time a scene is set. */
  private beds?: { air: GainNode; hum: GainNode; drive: GainNode; driveTone: OscillatorNode };
  private scene: AudioScene = { seat: 'none', thrust: 0, alert: 0 };
  private nextBlip = 0;
  private nextKlaxon = 0;
  settings: AudioSettings = { master: 0.8, sfx: 0.9, music: 0.5, muted: false };
  /** Max simultaneous one-shots per 100 ms window to avoid clipping during big battles. */
  private budget = 0;
  private budgetTime = 0;

  get ready(): boolean {
    return !!this.ctx;
  }

  /** Must be called from a user gesture. */
  init(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.sfxBus = this.ctx.createGain();
    this.musicBus = this.ctx.createGain();
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 6;
    this.sfxBus.connect(comp);
    this.musicBus.connect(comp);
    comp.connect(this.master);
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // The space: two seconds of noise dying away, each channel its own, darkened so that the tail is a rumble
    // and not a hiss.
    const tail = Math.floor(this.ctx.sampleRate * 2.2);
    const impulse = this.ctx.createBuffer(2, tail, this.ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const data = impulse.getChannelData(c);
      let smooth = 0;
      for (let i = 0; i < tail; i++) {
        const t = i / tail;
        smooth += ((Math.random() * 2 - 1) - smooth) * (0.5 - 0.42 * t);
        data[i] = smooth * Math.exp(-5.2 * t) * (i < 400 ? i / 400 : 1);
      }
    }
    this.space = this.ctx.createConvolver();
    this.space.buffer = impulse;
    const wet = this.ctx.createGain();
    wet.gain.value = 0.9;
    this.space.connect(wet).connect(this.sfxBus);
    this.applySettings();
  }

  /** A sound's own way to the listener: placed left or right, and a share of it sent into the space. */
  private voice(id: SoundId, pan: number): AudioNode {
    const ctx = this.ctx!, out = ctx.createGain();
    let last: AudioNode = out;
    if (pan && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.value = Math.max(-1, Math.min(1, pan));
      out.connect(panner);
      last = panner;
    }
    last.connect(this.sfxBus!);
    const send = spaceOf(id);
    if (send > 0 && this.space) {
      const share = ctx.createGain();
      share.gain.value = send;
      last.connect(share).connect(this.space);
    }
    return out;
  }

  applySettings(): void {
    if (!this.ctx || !this.master || !this.sfxBus || !this.musicBus) return;
    const s = this.settings;
    this.master.gain.setTargetAtTime(s.muted ? 0 : s.master, this.ctx.currentTime, 0.05);
    this.sfxBus.gain.setTargetAtTime(s.sfx, this.ctx.currentTime, 0.05);
    this.musicBus.gain.setTargetAtTime(s.music, this.ctx.currentTime, 0.05);
  }

  private noise(duration: number, filterType: BiquadFilterType, freq: number, q: number, gain: number, dest: AudioNode, when = 0, decay = duration): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = filterType;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.ctx.createGain();
    const t = this.ctx.currentTime + when;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    src.connect(f).connect(g).connect(dest);
    src.start(t);
    src.stop(t + duration + 0.05);
  }

  private tone(type: OscillatorType, f0: number, f1: number, duration: number, gain: number, dest: AudioNode, when = 0): void {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator();
    o.type = type;
    const t = this.ctx.currentTime + when;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + duration);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + duration + 0.05);
  }

  /**
   * Play a one-shot. `distance` is in km from the camera; volume falls off
   * with distance (not physically accurate — space is silent — but a
   * cinematic convention). `pan` places it, −1 left to 1 right (see panOf).
   */
  play(id: SoundId, distance = 0, intensity = 1, pan = 0): void {
    if (!this.ctx || !this.sfxBus || this.settings.muted) return;
    if (this.settings.vacuum && OUTSIDE.has(id)) return;
    const now = this.ctx.currentTime;
    if (now - this.budgetTime > 0.1) {
      this.budgetTime = now;
      this.budget = 0;
    }
    // A nuclear detonation is heard whatever else is sounding: it is the loudest thing in the battle.
    if (this.budget > 10 && !id.startsWith('gunner_') && !id.startsWith('nuclear_')) return;
    const last = this.lastPlay.get(id) ?? -1;
    const minGap = id.startsWith('ui') ? 0.03 : id === 'gardian' ? 0.08 : id.startsWith('nuclear_') ? 0.12 : 0.05;
    if (now - last < minGap) return;
    this.lastPlay.set(id, now);
    this.budget++;
    const att = Math.min(1, 1 / (1 + distance / 25)) * intensity;
    if (att < 0.02) return;
    const count = (this.played.get(id) ?? 0) + 1;
    this.played.set(id, count);
    // Each playing is tuned a little off the last (the interface is not: its tones are its own).
    const j = id.startsWith('ui') || id === 'alert' ? 1 : detuneOf(count);
    const bus = this.voice(id, pan);
    switch (id) {
      case 'ui_open':
        // Soft command-terminal wake: low contact tone and delayed data chirp.
        this.tone('triangle', 350, 540, 0.22, 0.032 * att, bus);
        this.tone('sine', 720, 940, 0.26, 0.013 * att, bus, 0.08);
        break;
      case 'ui_click':
        // Soft mechanical console feedback, not a harsh click.
        this.tone('triangle', 1120, 720, 0.055, 0.038 * att, bus);
        this.tone('sine', 1600, 1250, 0.07, 0.014 * att, bus);
        break;
      case 'ui_hover':
        this.tone('sine', 880, 1140, 0.038, 0.013 * att, bus);
        break;
      case 'ui_confirm':
        this.tone('triangle', 420, 750, 0.16, 0.055 * att, bus);
        this.tone('sine', 960, 1420, 0.23, 0.028 * att, bus, 0.05);
        break;
      case 'alert':
        this.tone('square', 440, 440, 0.12, 0.06 * att, bus);
        this.tone('square', 440, 440, 0.12, 0.06 * att, bus, 0.2);
        break;
      case 'gunner_spinal':
        // Heard INSIDE the hull: dense actuator click, pressure pulse,
        // low-frequency structure-borne rumble. No sharp external explosion.
        this.tone('triangle', 75, 36, .46, .24*att, bus);
        this.noise(.16, 'lowpass', 240, .8, .25*att, bus);
        this.tone('sine', 48, 33, .82, .13*att, bus, .07);
        break;
      case 'oculus_pulse':
        // A compact red particle-emitter discharge, not the two-second
        // capital Reaper horn. Short electrical chirp plus low hull resonance.
        this.tone('sawtooth', 760, 310, 0.40, 0.09 * att, bus);
        this.tone('triangle', 220, 100, 0.58, 0.075 * att, bus, 0.025);
        this.noise(0.09, 'highpass', 1350, 1, 0.045 * att, bus);
        break;
      case 'gunner_beam':
        // Inside a Reaper: structural field resonance, not a duplicated
        // exterior MHD beam blast. All frequencies low and short.
        this.tone('triangle', 62, 41, .75, .16*att, bus);
        this.noise(.48, 'lowpass', 260, .7, .12*att, bus);
        this.tone('sine', 125, 82, .45, .07*att, bus, .06);
        break;
      case 'gunner_thanix':
        // Mass-effect liquid-metal pump and breech pressure.
        this.tone('triangle', 120, 64, .44, .12*att, bus);
        this.noise(.22, 'bandpass', 480, 1.1, .10*att, bus);
        this.tone('sine', 59, 39, .55, .09*att, bus, .06);
        break;
      case 'gunner_glance':
        // A subdued fire-control confirmation for a shallow hull strike.
        this.tone('sine', 715, 540, .09, .025*att, bus);
        break;
      case 'gunner_charge':
        this.tone('triangle', 105, 195, .3, .07*att, bus);
        this.tone('sine', 230, 330, .17, .03*att, bus, .19);
        break;
      case 'gunner_signal':
        this.noise(.18,'bandpass',980,1.3,.13*att,bus);
        this.tone('triangle',640,170,.5,.11*att,bus);
        this.noise(.3,'highpass',2400,1,.025*att,bus,.15);
        break;
      case 'gunner_warning':
        this.tone('sine',560,560,.12,.047*att,bus);
        this.tone('sine',560,560,.12,.037*att,bus,.19);
        break;
      case 'target_lock':
        this.tone('sine',890,1060,.08,.055*att,bus);
        this.tone('sine',1100,1330,.11,.03*att,bus,.11);
        break;
      case 'battery_ready':
        this.tone('triangle',370,690,.14,.055*att,bus);
        break;
      case 'ma_small':
        // A light gun: a crack, a short body, a thump under it.
        this.noise(0.03, 'highpass', 2600 * j, 1, 0.16 * att, bus);
        this.noise(0.1, 'bandpass', 1500 * j, 1.2, 0.22 * att, bus);
        this.tone('sawtooth', 250 * j, 64, 0.11, 0.1 * att, bus);
        this.tone('sine', 112 * j, 46, 0.13, 0.09 * att, bus);
        break;
      case 'ma_large':
        // A main gun: the crack of the round leaving, the body of the discharge, a sub that drops away, and the
        // rails ringing after it.
        this.noise(0.05, 'highpass', 3200, 1, 0.3 * att, bus);
        this.noise(0.35, 'lowpass', 900 * j, 0.8, 0.62 * att, bus);
        this.tone('sawtooth', 118 * j, 26, 0.55, 0.4 * att, bus);
        this.tone('sine', 58 * j, 25, 0.95, 0.42 * att, bus);
        this.noise(0.9, 'bandpass', 620 * j, 14, 0.11 * att, bus, 0.03, 0.85);
        this.noise(0.7, 'bandpass', 930 * j, 16, 0.06 * att, bus, 0.03, 0.65);
        break;
      case 'rail_fire':
        // The long rail: the coils wind up, then a crack sharper than any gun's, a sub that falls a long way, and
        // the rail singing and spitting for more than a second after.
        this.tone('sine', 900, 3400, 0.14, 0.05 * att, bus);
        this.tone('sawtooth', 300, 1500, 0.14, 0.028 * att, bus);
        this.noise(0.04, 'highpass', 4200, 1, 0.5 * att, bus, 0.14);
        this.tone('square', 180 * j, 40, 0.35, 0.26 * att, bus, 0.14);
        this.tone('sine', 70 * j, 23, 1.15, 0.5 * att, bus, 0.14);
        this.noise(1.4, 'bandpass', 2600 * j, 9, 0.13 * att, bus, 0.15, 1.35);
        this.noise(1.0, 'bandpass', 5200 * j, 12, 0.06 * att, bus, 0.15, 0.95);
        this.tone('sine', 1240 * j, 1170 * j, 1.2, 0.035 * att, bus, 0.16);
        break;
      case 'hades_internal':
        this.noise(0.055, 'highpass', 2600, 1, 0.3 * att, bus);
        this.tone('sine', 78, 23, 1.5, 0.55 * att, bus, 0.16);
        this.noise(1.2, 'lowpass', 280, 0.6, 0.55 * att, bus, 0.16, 1.2);
        break;
      case 'nuclear_internal':
        // A warhead inside a hull: the crack of the round going in, a beat, then a thud with almost no top to it
        // (it is heard through a hull, not through air) and the long groan of structure taking it.
        this.noise(0.04, 'highpass', 3800, 1, 0.34 * att, bus);
        this.tone('sine', 62, 17, 2.4, 0.85 * att, bus, 0.15);
        this.tone('triangle', 124, 31, 1.1, 0.3 * att, bus, 0.15);
        this.noise(2.4, 'lowpass', 190, 0.7, 0.75 * att, bus, 0.15, 2.3);
        this.noise(1.6, 'bandpass', 420, 6, 0.16 * att, bus, 0.55, 1.5);
        break;
      case 'nuclear_external':
        // A warhead in the open: a click as the flash saturates the pickup, nothing for an instant, then everything
        // at once from the bottom up, and a roar that takes seconds to fall away.
        this.noise(0.012, 'highpass', 6000, 1, 0.5 * att, bus);
        this.tone('sine', 44, 13, 3.6, 1.0 * att, bus, 0.09);
        this.tone('sawtooth', 88, 22, 1.4, 0.34 * att, bus, 0.09);
        this.noise(3.4, 'lowpass', 150, 0.5, 1.0 * att, bus, 0.09, 3.2);
        this.noise(1.1, 'bandpass', 900, 0.7, 0.42 * att, bus, 0.1, 1.0);
        this.noise(2.6, 'lowpass', 70, 0.9, 0.6 * att, bus, 0.7, 2.4);
        break;
      case 'thanix':
        // Molten metal driven down a field: a rising drive tone, the stream's roar, and its hiss.
        this.noise(1.6, 'bandpass', 700 * j, 3, 0.33 * att, bus, 0, 1.4);
        this.tone('sawtooth', 160 * j, 250 * j, 1.5, 0.17 * att, bus);
        this.tone('sine', 88 * j, 122 * j, 1.6, 0.2 * att, bus);
        this.noise(1.4, 'highpass', 3200, 0.7, 0.07 * att, bus, 0.05, 1.3);
        break;
      case 'reaper_beam': {
        // Iconic low-frequency blast: deep sub tone with a modulated mid growl.
        this.tone('sawtooth', 48, 42, 2.6, 0.55 * att, bus);
        this.tone('square', 96, 90, 2.4, 0.18 * att, bus);
        this.noise(2.6, 'lowpass', 400, 0.7, 0.5 * att, bus, 0, 2.4);
        this.noise(0.3, 'bandpass', 1200, 1, 0.4 * att, bus);
        if (this.ctx) {
          const lfo = this.ctx.createOscillator();
          lfo.frequency.value = 11;
          const lg = this.ctx.createGain();
          lg.gain.value = 0.15 * att;
          const carrier = this.ctx.createOscillator();
          carrier.type = 'triangle';
          carrier.frequency.value = 140;
          const cg = this.ctx.createGain();
          cg.gain.value = 0;
          lfo.connect(lg).connect(cg.gain);
          carrier.connect(cg).connect(bus);
          const t = this.ctx.currentTime;
          lfo.start(t);
          carrier.start(t);
          lfo.stop(t + 2.5);
          carrier.stop(t + 2.5);
        }
        break;
      }
      case 'impact_barrier':
        // A barrier taking a blow: two falling tones a fifth apart and a bright shimmer over them.
        this.tone('sine', 1500 * j, 700 * j, 0.2, 0.1 * att, bus);
        this.tone('sine', 2250 * j, 1050 * j, 0.16, 0.05 * att, bus);
        this.noise(0.22, 'bandpass', 4200 * j, 6, 0.07 * att, bus, 0, 0.2);
        break;
      case 'impact_hull':
        // Plating struck: a thud, and the plate ringing in three tones that are not a chord.
        this.noise(0.22, 'lowpass', 520, 1, 0.3 * att, bus);
        this.tone('triangle', 120 * j, 48, 0.2, 0.15 * att, bus);
        this.tone('sine', 310 * j, 300 * j, 0.5, 0.06 * att, bus);
        this.tone('sine', 487 * j, 474 * j, 0.36, 0.042 * att, bus);
        this.tone('sine', 811 * j, 795 * j, 0.25, 0.03 * att, bus);
        break;
      case 'barrier_down':
        // A barrier collapsing: a tone that falls a long way and a fizz that dies with it.
        this.tone('sine', 900 * j, 170, 0.7, 0.1 * att, bus);
        this.noise(0.6, 'bandpass', 1800 * j, 4, 0.08 * att, bus, 0, 0.55);
        break;
      case 'explosion_small':
        // A small hull going: the boom, its roar, and debris crackling after it.
        this.noise(0.6, 'lowpass', 700 * j, 0.6, 0.5 * att, bus);
        this.tone('sine', 95 * j, 28, 0.7, 0.32 * att, bus);
        for (let i = 0; i < 4; i++) this.noise(0.05, 'bandpass', 1800 + 350 * i, 2, 0.11 * att, bus, 0.08 + 0.11 * i * detuneOf(count + i, 0.3));
        break;
      case 'reaper_death':
      case 'reaper_death_small': {
        // A Reaper dying: its horn sags in pitch and breaks up over the seconds before the hull comes apart.
        // Original synthesis; 5 s for a capital ship, 2.2 s for a destroyer (their staged deaths last 5.2 and 2.4 s).
        const length = id === 'reaper_death' ? 5 : 2.2;
        this.tone('sawtooth', 58, 21, length, 0.5 * att, bus);
        this.tone('square', 116, 38, length * 0.9, 0.16 * att, bus);
        this.tone('triangle', 174, 52, length * 0.7, 0.1 * att, bus, 0.1);
        this.noise(length, 'lowpass', 320, 0.7, 0.4 * att, bus, 0, length * 0.9);
        // Stutters as the lights fail, in the second half.
        for (let i = 0; i < 4; i++) this.noise(0.14, 'bandpass', 900 - i * 150, 1.2, 0.22 * att, bus, length * (0.5 + 0.11 * i));
        break;
      }
      case 'explosion_large':
        // A capital ship going: the roar, a mid burst, a sub that falls out of hearing, a second swell as the rest
        // of her goes, and debris crackling for a second and a half.
        this.noise(2.2, 'lowpass', 350, 0.5, 0.9 * att, bus, 0, 2.0);
        this.noise(0.5, 'bandpass', 1500 * j, 0.8, 0.4 * att, bus, 0.05);
        this.tone('sine', 60 * j, 18, 2.4, 0.6 * att, bus);
        this.tone('sine', 46, 13, 2.9, 0.34 * att, bus, 0.1);
        this.noise(1.5, 'lowpass', 200, 0.5, 0.6 * att, bus, 0.6, 1.4);
        for (let i = 0; i < 7; i++) this.noise(0.06, 'bandpass', 1500 + 300 * i, 2, 0.12 * att, bus, 0.15 + 0.2 * i * detuneOf(count + i, 0.3));
        break;
      case 'gardian':
        // A point-defence laser: a brief falling chirp and a tick, not a square-wave beep.
        this.tone('sine', 2600 * j, 1700 * j, 0.045, 0.035 * att, bus);
        this.noise(0.03, 'highpass', 5000, 1, 0.018 * att, bus);
        break;
      case 'torpedo':
        // A torpedo leaving: its motor lighting, rising, over a low push.
        this.noise(0.6, 'bandpass', 420 * j, 1.6, 0.14 * att, bus);
        this.tone('sawtooth', 220 * j, 560 * j, 0.5, 0.05 * att, bus);
        this.tone('sine', 110 * j, 70, 0.5, 0.06 * att, bus);
        break;
      case 'fighter_launch':
        // A wing leaving its bays: a rush of drives, rising.
        this.noise(0.5, 'bandpass', 700 * j, 1, 0.1 * att, bus);
        this.tone('sawtooth', 160 * j, 420 * j, 0.45, 0.04 * att, bus);
        break;
      case 'helm_bell':
        // The helm changing hands: two soft notes, as a ship's bell is two strokes.
        this.tone('triangle', 660, 656, 0.5, 0.05 * att, bus);
        this.tone('sine', 990, 984, 0.6, 0.022 * att, bus);
        this.tone('triangle', 880, 875, 0.55, 0.04 * att, bus, 0.18);
        break;
      case 'console_blip':
        // Someone at a station on the bridge: one small tone, sometimes answered.
        this.tone('sine', 1100 * detuneOf(count, 0.35), 1060 * detuneOf(count, 0.35), 0.05, 0.011 * att, bus);
        if (count % 3 === 0) this.tone('sine', 1500 * detuneOf(count + 1, 0.2), 1460 * detuneOf(count + 1, 0.2), 0.045, 0.008 * att, bus, 0.08);
        break;
      case 'klaxon':
        // Action stations, heard on the bridge: two low notes, not loud.
        this.tone('triangle', 392, 392, 0.3, 0.045 * att, bus);
        this.tone('triangle', 330, 330, 0.34, 0.045 * att, bus, 0.34);
        break;
    }
  }

  /** Low atmospheric drone + engine ambience; idempotent. */
  startAmbience(): void {
    if (!this.ctx || !this.musicBus || this.ambienceStarted) return;
    this.ambienceStarted = true;
    const ctx = this.ctx;
    const make = (freq: number, type: OscillatorType, gain: number, detune = 0) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      o.detune.value = detune;
      const g = ctx.createGain();
      g.gain.value = gain;
      o.connect(g).connect(this.musicBus!);
      o.start();
      return g;
    };
    make(55, 'sine', 0.08);
    make(55 * 1.5, 'sine', 0.03, 6);
    make(27.5, 'triangle', 0.05);
    const pad = make(110, 'sawtooth', 0.0);
    // Slow swell on the pad.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lg = ctx.createGain();
    lg.gain.value = 0.02;
    lfo.connect(lg).connect(pad.gain);
    lfo.start();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 220;
    pad.disconnect();
    pad.connect(f).connect(this.musicBus);
    // Distant rumble bed.
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const nf = ctx.createBiquadFilter();
      nf.type = 'lowpass';
      nf.frequency.value = 120;
      const ng = ctx.createGain();
      ng.gain.value = 0.12;
      src.connect(nf).connect(ng).connect(this.musicBus);
      src.start();
    }
  }

  /**
   * What the listener is in, told every frame: the beds that sound all the time follow it (see sceneLevels), and
   * on a bridge someone works a console now and then and the klaxon sounds while the hull is failing. `dt` in
   * seconds of the wall clock. Nothing here is loud, and all of it is inside the ship: it is heard with silent
   * vacuum on.
   */
  setScene(scene: AudioScene, dt: number): void {
    this.scene = scene;
    if (!this.ctx || !this.sfxBus || !this.noiseBuffer) return;
    const ctx = this.ctx;
    if (!this.beds) {
      const bed = (type: BiquadFilterType, freq: number): GainNode => {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer!;
        src.loop = true;
        const f = ctx.createBiquadFilter();
        f.type = type; f.frequency.value = freq; f.Q.value = 0.6;
        const g = ctx.createGain();
        g.gain.value = 0;
        src.connect(f).connect(g).connect(this.sfxBus!);
        src.start();
        return g;
      };
      // Air handling: a soft band of noise. The ship's hum: mains and its octave. The drive: a low rumble and a tone under it.
      const air = bed('bandpass', 900), drive = bed('lowpass', 95);
      const hum = ctx.createGain();
      hum.gain.value = 0;
      for (const [freq, share] of [[59, 1], [118, 0.5]] as const) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = 'sine'; o.frequency.value = freq; g.gain.value = share;
        o.connect(g).connect(hum);
        o.start();
      }
      hum.connect(this.sfxBus);
      const driveTone = ctx.createOscillator(), toneGain = ctx.createGain();
      driveTone.type = 'triangle'; driveTone.frequency.value = 38; toneGain.gain.value = 0.6;
      driveTone.connect(toneGain).connect(drive);
      driveTone.start();
      this.beds = { air, hum, drive, driveTone };
    }
    const levels = sceneLevels(scene), now = ctx.currentTime, muted = this.settings.muted ? 0 : 1;
    this.beds.air.gain.setTargetAtTime(levels.air * muted, now, 0.4);
    this.beds.hum.gain.setTargetAtTime(levels.hum * muted, now, 0.4);
    this.beds.drive.gain.setTargetAtTime(levels.drive * muted, now, 0.25);
    // The drive's note rises a little with thrust.
    this.beds.driveTone.frequency.setTargetAtTime(34 + 14 * Math.max(0, Math.min(1, scene.thrust)), now, 0.3);
    if (scene.seat !== 'bridge') { this.nextBlip = 0; this.nextKlaxon = 0; return; }
    this.nextBlip -= dt;
    if (this.nextBlip <= 0) {
      // More is being worked at action stations.
      this.nextBlip = (1.6 + 3.4 * Math.random()) * (scene.alert >= 0.5 ? 0.5 : 1);
      this.play('console_blip', 0, 1, Math.random() * 1.4 - 0.7);
    }
    this.nextKlaxon -= dt;
    if (scene.alert >= 1 && this.nextKlaxon <= 0) { this.nextKlaxon = 2.6; this.play('klaxon'); }
  }
}

export const audio = new AudioEngine();
