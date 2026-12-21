/**
 * Procedural Web Audio sound design. No recorded assets: every sound is
 * synthesised (noise bursts, filtered oscillators, modulated drones). Audio
 * starts only after a user gesture, per browser policy.
 */
import type { WeaponSignature } from '@/data/types';
import { MAC_HEAVY } from '@/rendering/visualWeight';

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
  // Added 21 Dec 2026: a fleet's jump inside a battle (simulation/ftl.ts).
  | 'ftl_charge'
  | 'ftl_jump'
  | 'console_blip'
  | 'klaxon'
  // Added 18 Dec 2026: the sounds of weapon signatures (see WeaponSignature and signatureCues below). Another
  // navy's guns are not heard as Mass Effect's.
  | 'mac_charge'
  | 'mac_fire'
  | 'mac_fire_heavy'
  | 'mac_impact'
  | 'archer_launch'
  | 'plasma_torpedo_launch'
  | 'plasma_impact'
  | 'plasma_cannon'
  | 'pulse_laser'
  | 'projector_charge'
  | 'projector_fire'
  | 'javelin_launch'
  | 'overload_launch'
  | 'overload_impact'
  | 'shield_hit'
  | 'shield_down';

/** The sounds added for weapon signatures, in the order above. */
export const SIGNATURE_SOUNDS: readonly SoundId[] = ['mac_charge', 'mac_fire', 'mac_fire_heavy', 'mac_impact', 'archer_launch', 'plasma_torpedo_launch', 'plasma_impact', 'plasma_cannon',
  'pulse_laser', 'projector_charge', 'projector_fire', 'javelin_launch', 'overload_launch', 'overload_impact', 'shield_hit', 'shield_down'];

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
  'impact_barrier', 'impact_hull', 'explosion_small', 'explosion_large', 'reaper_death', 'reaper_death_small', 'gardian', 'torpedo', 'rail_fire', 'barrier_down', 'fighter_launch',
  ...SIGNATURE_SOUNDS]);

/** What a weapon with a signature is heard as. */
export interface SignatureCues {
  /** As it fires or is launched, and how loud (0 to 1). */
  fire: SoundId;
  level: number;
  /** As it charges, for one that is seen to charge before it fires. */
  charge?: SoundId;
  /** As it strikes a hull, where its kind's sound would be wrong. */
  impact?: SoundId;
  /** For a beam: the seconds it holds, which is how long its sound holds. */
  hold?: number;
}

/**
 * The sounds of a weapon that has a signature, or nothing for one that has none (it is heard as its kind). Where
 * these come from is in visualWeight.ts: but for the Javelin and the overload torpedo, they are a recollection of
 * how such weapons sound in their own setting's games, built here from oscillators and noise, checked against no
 * source and heard by nobody (this project's QA has no audio output). Pure.
 */
export function signatureCues(weapon: { signature?: WeaponSignature; damage: number; beamDuration?: number } | undefined): SignatureCues | undefined {
  if (!weapon?.signature) return undefined;
  const weight = Math.min(1, Math.max(0, Math.log10(Math.max(1, weapon.damage) / 800) / Math.log10(15)));
  switch (weapon.signature) {
    // A frigate's coil is quieter than a cruiser's; from MAC_HEAVY a round the gun is the heavy kind, with its own sound.
    case 'mac': return { fire: weapon.damage >= MAC_HEAVY ? 'mac_fire_heavy' : 'mac_fire', level: 0.6 + 0.4 * weight, charge: 'mac_charge', impact: 'mac_impact' };
    // A missile's warhead strikes as any warhead does: only its launch is its own. A heavy one (a nuclear missile) leaves louder.
    case 'archer': return { fire: 'archer_launch', level: 0.5 + 0.3 * Math.min(1, weapon.damage / 3000) };
    case 'plasma_torpedo': return { fire: 'plasma_torpedo_launch', level: 0.7, impact: 'plasma_impact' };
    case 'energy_projector': return { fire: 'projector_fire', level: 0.85 + 0.15 * weight, charge: 'projector_charge', hold: weapon.beamDuration ?? 2 };
    case 'pulse_laser': return { fire: 'pulse_laser', level: 0.4 };
    case 'plasma_cannon': return { fire: 'plasma_cannon', level: 0.5, impact: 'plasma_impact' };
    case 'javelin': return { fire: 'javelin_launch', level: 0.6 };
    case 'overload': return { fire: 'overload_launch', level: 0.7, impact: 'overload_impact' };
  }
}

/**
 * How much of a sound is sent into the space it is heard in (a long dark tail, as of a large hull or a hall): 0 to
 * 1. The interface is dry; a small gun has a little; an explosion and a heavy gun have the most. Pure, so it can
 * be tested.
 */
export function spaceOf(id: SoundId): number {
  if (id.startsWith('ui') || id === 'alert' || id === 'target_lock' || id === 'battery_ready' || id === 'gunner_glance' || id === 'gunner_warning' || id === 'console_blip') return 0;
  if (id.startsWith('nuclear_') || id === 'explosion_large' || id === 'reaper_death' || id === 'rail_fire') return 0.5;
  // A MAC is thunder: it has as much of the space about it as anything has. A pulse laser is dry, and that is its sound.
  if (id === 'mac_fire' || id === 'mac_fire_heavy') return 0.5;
  if (id === 'pulse_laser' || id === 'overload_launch') return 0.06;
  if (id === 'reaper_beam' || id === 'explosion_small' || id === 'reaper_death_small' || id === 'hades_internal' || id === 'barrier_down') return 0.42;
  // (A projector's beam is cut off, and is heard to be: it is given no more of the space than a small gun has.)
  if (id === 'plasma_impact' || id === 'shield_down') return 0.42;
  if (id === 'ma_large' || id === 'thanix' || id === 'impact_hull' || id === 'impact_barrier' || id === 'oculus_pulse') return 0.32;
  if (id === 'mac_impact' || id === 'projector_charge' || id === 'mac_charge' || id === 'shield_hit' || id === 'overload_impact' || id === 'plasma_torpedo_launch') return 0.32;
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
  private ctx?: BaseAudioContext;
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

  /**
   * Must be called from a user gesture. `context`: a context to play into in place of the browser's own output, so
   * that a sound can be rendered to a buffer and measured (see renderSound).
   */
  init(context?: BaseAudioContext): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void (this.ctx as AudioContext).resume?.();
      return;
    }
    const Ctx = context ? undefined : window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!context && !Ctx) return;
    this.ctx = context ?? new Ctx!();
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
   * The envelope of a part: `swell` rises all the way and is let go at the end (a charge); `hold` comes up in
   * `edge` seconds, stays, and is cut off in `edge` seconds at the end (a beam that holds and then stops); `fall`
   * is struck and dies away, as `tone` and `noise` do. Ramps are exponential and never to nothing.
   */
  private shape(g: GainNode, t: number, duration: number, gain: number, shape: 'swell' | 'hold' | 'fall', edge = 0.04): void {
    const level = Math.max(0.0002, gain);
    g.gain.setValueAtTime(0.0001, t);
    if (shape === 'swell') {
      g.gain.exponentialRampToValueAtTime(level, t + duration * 0.94);
      g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    } else if (shape === 'hold') {
      g.gain.exponentialRampToValueAtTime(level, t + edge);
      g.gain.setValueAtTime(level, t + Math.max(edge, duration - edge));
      g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    } else {
      g.gain.exponentialRampToValueAtTime(level, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    }
  }

  /**
   * A way to `dest` on which a part is made louder and quieter `rate` times a second, between its own level and
   * `depth` (0 to 1) less: a flutter, a rasp, a boil. It is after the part's envelope, so it dies as the part does.
   */
  private flutter(dest: AudioNode, t: number, duration: number, rate: number, depth: number): AudioNode {
    if (!this.ctx || !(rate > 0) || !(depth > 0)) return dest;
    const shake = this.ctx.createGain(), lfo = this.ctx.createOscillator(), amount = this.ctx.createGain();
    shake.gain.value = 1 - depth / 2;
    lfo.frequency.value = rate;
    amount.gain.value = depth / 2;
    lfo.connect(amount).connect(shake.gain);
    lfo.start(t);
    lfo.stop(t + duration + 0.05);
    shake.connect(dest);
    return shake;
  }

  /**
   * A tone with a shape other than struck-and-dying: one that swells or holds, glides from `f0` to `f1`, and may
   * waver in pitch (`vibrato`: times a second, and by how many hertz) or in loudness (`flutter`: times a second,
   * and by what share).
   */
  private voiced(type: OscillatorType, f0: number, f1: number, duration: number, gain: number, dest: AudioNode, when: number, shape: 'swell' | 'hold' | 'fall',
    options: { vibrato?: [number, number]; flutter?: [number, number]; edge?: number } = {}): void {
    if (!this.ctx) return;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain(), t = this.ctx.currentTime + when;
    o.type = type;
    o.frequency.setValueAtTime(Math.max(1, f0), t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + duration);
    if (options.vibrato) {
      const lfo = this.ctx.createOscillator(), depth = this.ctx.createGain();
      lfo.frequency.value = options.vibrato[0];
      depth.gain.value = options.vibrato[1];
      lfo.connect(depth).connect(o.frequency);
      lfo.start(t);
      lfo.stop(t + duration + 0.05);
    }
    this.shape(g, t, duration, gain, shape, options.edge);
    o.connect(g).connect(options.flutter ? this.flutter(dest, t, duration, options.flutter[0], options.flutter[1]) : dest);
    o.start(t);
    o.stop(t + duration + 0.05);
  }

  /** Noise through a filter whose frequency moves from `f0` to `f1`, with a shape and a flutter as `voiced` has. */
  private swept(filterType: BiquadFilterType, f0: number, f1: number, q: number, duration: number, gain: number, dest: AudioNode, when: number, shape: 'swell' | 'hold' | 'fall',
    options: { flutter?: [number, number]; edge?: number } = {}): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource(), f = this.ctx.createBiquadFilter(), g = this.ctx.createGain(), t = this.ctx.currentTime + when;
    src.buffer = this.noiseBuffer;
    src.loop = true;
    f.type = filterType;
    f.Q.value = q;
    f.frequency.setValueAtTime(Math.max(10, f0), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + duration);
    this.shape(g, t, duration, gain, shape, options.edge);
    src.connect(f).connect(g).connect(options.flutter ? this.flutter(dest, t, duration, options.flutter[0], options.flutter[1]) : dest);
    src.start(t);
    src.stop(t + duration + 0.05);
  }

  /**
   * A MAC firing. The last of the capacitors' whine, then, a tenth of a second on, the discharge: not a crack (it
   * has no top to it at all) but a clap of thunder low in the chest, a second roll behind it, a sub that falls out
   * of hearing over two seconds, and the gun's own length of metal ringing in tones that are not a chord. The
   * heavy gun (a supercarrier's, a station's) is the same a fourth lower and half as long again, struck twice.
   */
  private macFire(att: number, bus: AudioNode, j: number, heavy: boolean): void {
    const low = heavy ? 0.75 : 1, long = heavy ? 1.5 : 1, at = 0.1;
    this.voiced('sine', 1500, 3100, at, 0.03 * att, bus, 0, 'swell');
    this.noise(0.3 * long, 'bandpass', 760 * low * j, 0.8, 0.5 * att, bus, at);
    this.noise(2.9 * long, 'lowpass', 170 * low, 0.7, 0.95 * att, bus, at, 2.8 * long);
    // The sub is given four seconds to fall to nothing, so that it is still there after two.
    this.tone('sine', 47 * low * j, 17, 4.2 * long, 0.8 * att, bus, at);
    this.tone('triangle', 94 * low * j, 29, 1.6 * long, 0.34 * att, bus, at);
    if (heavy) this.noise(0.35, 'bandpass', 520 * j, 0.8, 0.45 * att, bus, at + 0.11);
    // The roll.
    this.noise(2.9 * long, 'lowpass', 110 * low, 0.6, 0.5 * att, bus, at + 0.42, 2.8 * long);
    // The ring: three notes that are not a chord, each a pure tone with a narrow band of noise about it (a note
    // with a breath in it), and a lower one under them.
    for (const [freq, level, length] of [[1180, 0.07, 2.6], [1630, 0.045, 2.1], [2290, 0.028, 1.5]] as const) {
      this.tone('sine', freq * low * j, freq * low * j * 0.994, length * long, level * att, bus, at + 0.01);
      this.noise(length * long * 0.6, 'bandpass', freq * low * j, 32, level * 2.2 * att, bus, at + 0.01, length * long * 0.55);
    }
    this.tone('sine', 590 * low * j, 584 * low * j, 2.0 * long, 0.06 * att, bus, at + 0.01);
  }

  /**
   * Play a one-shot. `distance` is in km from the camera; volume falls off
   * with distance (not physically accurate — space is silent — but a
   * cinematic convention). `pan` places it, −1 left to 1 right (see panOf). `hold`: for a sound that holds (a
   * beam's), the seconds it holds for.
   */
  play(id: SoundId, distance = 0, intensity = 1, pan = 0, hold = 2): void {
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
    // A pulse laser's and a missile pod's sounds are each a run in themselves: one is not begun on top of the last.
    const minGap = id.startsWith('ui') ? 0.03 : id === 'gardian' ? 0.08 : id.startsWith('nuclear_') || id === 'pulse_laser' || id === 'archer_launch' ? 0.12 : 0.05;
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
      case 'ftl_charge':
        // Drive cores spinning up: a hum that climbs for four seconds, a thin whine riding on it, and the air of it.
        this.tone('sine', 70 * j, 240 * j, 3.9, 0.11 * att, bus);
        this.tone('sawtooth', 280 * j, 1500 * j, 3.9, 0.012 * att, bus);
        this.noise(3.9, 'bandpass', 1800 * j, 3, 0.03 * att, bus, 0, 3.5);
        break;
      case 'ftl_jump':
        // The jump: a crack, a tone that falls away as the ships go, and a deep thump where they were.
        this.noise(0.05, 'highpass', 3800, 1, 0.42 * att, bus);
        this.tone('sine', 1900 * j, 110, 0.55, 0.07 * att, bus);
        this.tone('sine', 64 * j, 26, 1.0, 0.42 * att, bus, 0.02);
        this.noise(0.7, 'bandpass', 900 * j, 2, 0.09 * att, bus, 0.03, 0.6);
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

      // ------------------------------------------------------------------ weapon signatures
      case 'mac_charge':
        // Capacitors filling: a whine that rises for most of a second and is loudest as it ends.
        this.voiced('sine', 210 * j, 1500 * j, 0.8, 0.055 * att, bus, 0, 'swell');
        this.voiced('sawtooth', 105 * j, 750 * j, 0.8, 0.02 * att, bus, 0, 'swell');
        this.swept('bandpass', 900, 4200, 5, 0.8, 0.03 * att, bus, 0, 'swell');
        break;
      case 'mac_fire':
        this.macFire(att, bus, j, false);
        break;
      case 'mac_fire_heavy':
        this.macFire(att, bus, j, true);
        break;
      case 'mac_impact':
        // A slug stopped by plating: a knock with no fire in it, and the plate struck like a bell: high, hard and short.
        this.noise(0.04, 'bandpass', 2300 * j, 1, 0.4 * att, bus);
        this.tone('square', 240 * j, 70, 0.12, 0.12 * att, bus);
        this.tone('sine', 62 * j, 34, 0.22, 0.14 * att, bus);
        for (const [freq, level, length] of [[1420, 0.1, 1.5], [2140, 0.07, 1.1], [3350, 0.04, 0.8]] as const) {
          this.tone('sine', freq * j, freq * j * 0.996, length, level * att, bus, 0.005);
          this.noise(length * 0.5, 'bandpass', freq * j, 30, level * 1.6 * att, bus, 0.005, length * 0.45);
        }
        break;
      case 'archer_launch':
        // Missiles leaving a pod one after another: three hollow thumps in a quarter of a second, each with the
        // rush of its motor going away.
        for (let i = 0; i < 3; i++) {
          const at = 0.085 * i * detuneOf(count + i, 0.15), k = detuneOf(count * 3 + i, 0.12);
          this.tone('sine', 150 * k, 84, 0.07, 0.15 * att, bus, at);
          this.noise(0.07, 'bandpass', 330 * k, 4.5, 0.22 * att, bus, at);
          this.swept('bandpass', 900 * k, 2700 * k, 1.2, 0.24, 0.075 * att, bus, at + 0.02, 'fall');
        }
        break;
      case 'plasma_torpedo_launch':
        // Plasma let out of its bank: a tone that climbs and wavers faster as it climbs, and a breath under it.
        this.voiced('sine', 170 * j, 540 * j, 0.85, 0.13 * att, bus, 0, 'swell', { vibrato: [11, 34] });
        this.voiced('triangle', 340 * j, 1080 * j, 0.85, 0.04 * att, bus, 0, 'swell', { vibrato: [13, 60] });
        this.swept('bandpass', 500, 1700, 1.4, 0.85, 0.06 * att, bus, 0, 'swell', { flutter: [19, 0.5] });
        this.tone('sine', 260 * j, 120, 0.3, 0.06 * att, bus, 0.85);
        break;
      case 'plasma_impact':
        // Plasma going over a hull: a slap, then a low roar that boils (it is louder and quieter seventeen times a
        // second) as it falls, and a sizzle over it.
        this.noise(0.06, 'bandpass', 700 * j, 2, 0.3 * att, bus);
        this.swept('lowpass', 520 * j, 140, 0.8, 1.4, 0.5 * att, bus, 0.01, 'fall', { flutter: [17, 0.55] });
        this.tone('sine', 120 * j, 44, 0.8, 0.28 * att, bus, 0.01);
        this.swept('highpass', 2600, 3400, 0.7, 1.2, 0.07 * att, bus, 0.03, 'fall', { flutter: [29, 0.6] });
        break;
      case 'plasma_cannon':
        // A bolt leaving a turret: a round, hollow thump, a hiss, and a short falling note after it.
        this.tone('sine', 210 * j, 88, 0.14, 0.2 * att, bus);
        this.noise(0.12, 'bandpass', 420 * j, 6, 0.24 * att, bus);
        this.noise(0.3, 'highpass', 3400, 0.7, 0.05 * att, bus, 0.01, 0.28);
        this.tone('sine', 700 * j, 380 * j, 0.18, 0.03 * att, bus, 0.03);
        break;
      case 'pulse_laser':
        // Three pulses in a sixth of a second: each a dry crack at the top of hearing, with nothing under it.
        for (let i = 0; i < 3; i++) {
          this.noise(0.018, 'highpass', 6200, 1, 0.12 * att, bus, 0.055 * i);
          this.tone('sine', 5200 * j, 3000 * j, 0.03, 0.05 * att, bus, 0.055 * i);
        }
        break;
      case 'projector_charge':
        // The projector gathering: two whines a fifth apart that climb for a second, and a hiss that climbs with them.
        this.voiced('sine', 400 * j, 2600 * j, 1.1, 0.05 * att, bus, 0, 'swell');
        this.voiced('sine', 600 * j, 3900 * j, 1.1, 0.022 * att, bus, 0, 'swell');
        this.voiced('sawtooth', 200 * j, 1300 * j, 1.1, 0.014 * att, bus, 0, 'swell');
        this.swept('bandpass', 1500, 5200, 4, 1.1, 0.03 * att, bus, 0, 'swell');
        break;
      case 'projector_fire': {
        // The beam: it opens with a tearing crack, then holds as an organ holds a chord (a note, its fifth and
        // their octaves, each a little out of tune with its twin, so that the whole beats) with a rasp torn across
        // it forty-six times a second, and at the end it is cut off, not let die.
        const length = Math.max(0.6, Math.min(6, hold));
        this.voiced('sine', 2600, 5200, 0.12, 0.03 * att, bus, 0, 'swell');
        this.noise(0.07, 'bandpass', 1300, 0.9, 0.4 * att, bus, 0.1);
        for (const [freq, level] of [[98, 0.13], [147, 0.075], [196, 0.064], [294, 0.038], [392, 0.026]] as const) {
          this.voiced('sawtooth', freq * j, freq * j, length, level * att, bus, 0.1, 'hold');
          this.voiced('sawtooth', freq * j * 1.007, freq * j * 1.007, length, level * 0.7 * att, bus, 0.1, 'hold');
        }
        this.voiced('sine', 49 * j, 49 * j, length, 0.2 * att, bus, 0.1, 'hold');
        this.swept('bandpass', 1900, 1900, 0.9, length, 0.2 * att, bus, 0.1, 'hold', { flutter: [46, 0.7] });
        this.swept('highpass', 5000, 5000, 0.7, length, 0.045 * att, bus, 0.1, 'hold', { flutter: [23, 0.6] });
        this.tone('sine', 800, 180, 0.14, 0.05 * att, bus, 0.1 + length);
        break;
      }
      case 'javelin_launch':
        // A torpedo thrown clear of its rack by gas, then its motor lighting: a thud, and a tenth of a second on, a rush.
        this.noise(0.09, 'lowpass', 260 * j, 0.9, 0.3 * att, bus);
        this.tone('sine', 96 * j, 54, 0.12, 0.2 * att, bus);
        this.swept('bandpass', 480 * j, 1500 * j, 1.5, 0.34, 0.1 * att, bus, 0.11, 'fall');
        this.tone('sawtooth', 180 * j, 430 * j, 0.26, 0.03 * att, bus, 0.11);
        break;
      case 'overload_launch':
        // An electrical snap: a click, a note that falls the length of the scale in a twentieth of a second, and a
        // mains buzz that is gone in a fifth.
        this.noise(0.012, 'highpass', 4500, 1, 0.4 * att, bus);
        this.tone('square', 1800 * j, 240, 0.05, 0.13 * att, bus);
        this.voiced('square', 100, 96, 0.2, 0.06 * att, bus, 0.01, 'fall', { flutter: [50, 0.8] });
        this.noise(0.16, 'bandpass', 3000 * j, 8, 0.06 * att, bus, 0.01, 0.15);
        break;
      case 'overload_impact': {
        // A barrier's emitters shorting out: a thump, crackles that come thick at first and then further and
        // further apart as the discharge spreads, and the emitters' own note falling away.
        this.tone('sine', 82 * j, 40, 0.2, 0.07 * att, bus);
        for (let i = 0; i < 12; i++) {
          const at = 0.03 * i + 0.0055 * i * i * detuneOf(count + i, 0.2);
          this.noise(0.016, 'bandpass', 2500 + 4000 * (detuneOf(count * 7 + i, 0.5) - 0.5), 1.5, (0.55 - 0.03 * i) * att, bus, at);
        }
        this.tone('sine', 2400 * j, 300, 0.6, 0.05 * att, bus, 0.02);
        break;
      }
      case 'shield_hit':
        // An energy shield taking a blow (another setting's: not a kinetic barrier's two falling tones): a low
        // note and its fifth that rise a little and shake, and a fizz.
        this.voiced('sine', 320 * j, 385 * j, 0.4, 0.12 * att, bus, 0, 'fall', { flutter: [38, 0.7] });
        this.voiced('sine', 480 * j, 578 * j, 0.32, 0.06 * att, bus, 0, 'fall', { flutter: [38, 0.7] });
        this.noise(0.2, 'highpass', 5200, 0.8, 0.012 * att, bus, 0, 0.18);
        break;
      case 'shield_down':
        // An energy shield failing: a note that drops two octaves, a hiss that drops with it, and crackles after.
        this.tone('sine', 240 * j, 60, 0.5, 0.15 * att, bus);
        this.swept('bandpass', 3000, 800, 3, 0.7, 0.07 * att, bus, 0, 'fall');
        for (let i = 0; i < 6; i++) this.noise(0.02, 'bandpass', 2200 + 500 * i, 4, 0.1 * att, bus, 0.1 + 0.08 * i * detuneOf(count + i, 0.3));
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

/**
 * Render one sound to a buffer, off the sound card: its samples, mono, at `sampleRate`. For measuring a sound
 * (measureSound), since this project's QA cannot listen to one. It needs a browser (an OfflineAudioContext). The
 * engine's noise and its reverberation are made from random numbers, so two renders are never sample for sample
 * the same; what is measured of them is.
 */
export async function renderSound(id: SoundId, seconds = 4.5, hold = 2, sampleRate = 44100): Promise<Float32Array> {
  const context = new OfflineAudioContext(1, Math.ceil(seconds * sampleRate), sampleRate);
  const engine = new AudioEngine();
  engine.init(context);
  engine.play(id, 0, 1, 0, hold);
  return (await context.startRendering()).getChannelData(0);
}

/** What can be said of a sound without hearing it. */
export interface SoundMeasure {
  /** The loudest sample. */
  peak: number;
  /** Seconds from the first moment it is within 40 dB of its loudest to the last. */
  duration: number;
  /** Seconds from that first moment to its loudest twentieth of a second. */
  attack: number;
  /** The centre of its spectrum (hertz): where its energy balances. Low for thunder, high for a crack. */
  centroid: number;
  /** The shares of its energy below 200 Hz and above 2 kHz. */
  low: number;
  high: number;
  /** How many times it starts: bursts of loudness with quiet between them (one for a single blow). */
  onsets: number;
  /** How level it is while it lasts: its mean loudness over its loudest, 0 to 1. A held chord is high; a struck blow is low. */
  sustain: number;
}

/** In-place radix-2 FFT (lengths that are powers of two). */
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const a = re[i]; re[i] = re[j]; re[j] = a; const b = im[i]; im[i] = im[j]; im[j] = b; }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const step = -2 * Math.PI / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        const c = Math.cos(step * k), s = Math.sin(step * k), a = start + k, b = a + size / 2;
        const xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
  }
}

/**
 * Measure a sound from its samples: how long it is, how fast it comes on, where its energy lies, how many times
 * it starts and whether it holds or dies. Pure: it is the same sum in a browser and in a test.
 */
export function measureSound(samples: ArrayLike<number>, sampleRate: number): SoundMeasure {
  const hop = Math.max(1, Math.round(sampleRate * 0.005)), frames = Math.floor(samples.length / hop);
  // Loudness in steps of five milliseconds.
  const level = new Float64Array(frames);
  let peak = 0, loudest = 0;
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) { const v = samples[i]; sum += v * v; if (Math.abs(v) > peak) peak = Math.abs(v); }
    level[f] = Math.sqrt(sum / hop);
    if (level[f] > loudest) loudest = level[f];
  }
  if (!(loudest > 0)) return { peak: 0, duration: 0, attack: 0, centroid: 0, low: 0, high: 0, onsets: 0, sustain: 0 };
  const floor = loudest * 0.01;
  let first = 0, last = frames - 1;
  while (first < frames && level[first] < floor) first++;
  while (last > first && level[last] < floor) last--;
  // Its loudest twentieth of a second.
  let best = first, bestSum = -1;
  for (let f = first; f + 10 <= last + 1; f++) { let sum = 0; for (let k = 0; k < 10; k++) sum += level[f + k]; if (sum > bestSum) { bestSum = sum; best = f; } }
  // Starts: the loudness, smoothed over fifteen milliseconds, rising through a fifth of its loudest after being under a twelfth of it.
  let onsets = 0, quiet = true, mean = 0;
  for (let f = first; f <= last; f++) {
    const smooth = (level[Math.max(first, f - 1)] + level[f] + level[Math.min(last, f + 1)]) / 3;
    if (quiet && smooth > loudest * 0.2) { onsets++; quiet = false; } else if (!quiet && smooth < loudest * 0.083) quiet = true;
    mean += level[f];
  }
  mean /= last - first + 1;
  // The spectrum: frames of 2,048 samples under a Hann window, their power added up.
  const size = 2048, re = new Float64Array(size), im = new Float64Array(size), power = new Float64Array(size / 2);
  for (let start = first * hop; start + size <= Math.min(samples.length, (last + 1) * hop + size); start += size / 2) {
    for (let i = 0; i < size; i++) { re[i] = (samples[start + i] ?? 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / size)); im[i] = 0; }
    fft(re, im);
    for (let k = 1; k < size / 2; k++) power[k] += re[k] * re[k] + im[k] * im[k];
  }
  let total = 0, weighted = 0, low = 0, high = 0;
  for (let k = 1; k < size / 2; k++) {
    const hz = k * sampleRate / size;
    total += power[k]; weighted += power[k] * hz;
    if (hz < 200) low += power[k]; else if (hz > 2000) high += power[k];
  }
  return { peak, duration: (last - first + 1) * hop / sampleRate, attack: Math.max(0, best - first) * hop / sampleRate, centroid: total > 0 ? weighted / total : 0,
    low: total > 0 ? low / total : 0, high: total > 0 ? high / total : 0, onsets, sustain: mean / loudest };
}

// For the browser tests, which render each sound off the sound card and measure it (e2e/weapon-signatures.spec.ts).
if (typeof window !== 'undefined') (window as unknown as { apexAudio?: unknown }).apexAudio = { audio, renderSound, measureSound, signatureCues, SIGNATURE_SOUNDS };
