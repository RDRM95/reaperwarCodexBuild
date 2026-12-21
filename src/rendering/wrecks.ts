import * as THREE from 'three';
import { Rng } from '@/core/rng';
import { keeps, sectionShape, type Cut, type DestructionPlan, type HullBox, type V3 } from './destruction';
import { addWound, coolWounds, copyHullDamage, createHullDamage, damageHull, disposeHullDamage, followHull, isPlating, type HullDamage } from './hullDamage';

/**
 * What is left of a destroyed hull, drifting.
 *
 * A wreck is the ship's own model, drawn once for each section it was torn into: every section keeps its side of
 * the tears (hullDamage.ts) and turns about its own middle. The torn edges start hot and cool; fires go on
 * breaking out of a section that had something in it to burn; a section that had more than that blows up; and in
 * the end the plating crumbles away patch by patch, where a wreck used to shrink and fade. A Reaper's limbs come
 * away whole, as they did, and end the same way.
 *
 * Nothing here knows about ships or battles: it is given a model, a plan (destruction.ts) and a way to draw sparks.
 */
export interface WreckFx {
  /** A hot mote: where, how fast, for how long, how big, what colour. */
  ember(position: THREE.Vector3, velocity: THREE.Vector3, life: number, size: number, colour: number): void;
  /** A piece of loose plating. */
  shard(position: THREE.Vector3, velocity: THREE.Vector3, size: number, life: number): void;
  /** Fire breaking out of a section. */
  fireball(position: THREE.Vector3, size: number, drift: THREE.Vector3): void;
  /** A section blowing up. */
  blast(position: THREE.Vector3, size: number, drift: THREE.Vector3, reaper: boolean): void;
  /** How full the spark pool is, 0 to 1: a wreck sheds fewer embers when the battle is already full of them. */
  busy(): number;
}

interface Body {
  /** What is moved and turned, and the model under it whose frame the wounds and cuts are in. */
  root: THREE.Object3D;
  frame: THREE.Object3D;
  damage: HullDamage;
  velocity: THREE.Vector3;
  /** Turning, radians a second about a world axis (the vector's direction). */
  spin: THREE.Vector3;
  age: number;
  life: number;
  crumble: number;
  cookoff?: number;
  /** When its end began (its own age); and whether the blast that ends it has been drawn already (its cook-off). */
  ending?: number;
  blown?: boolean;
  burning: number;
  nextFire: number;
  heat: number;
  cooling: number;
  inner: number;
  burn?: { radius: number; rate: number };
  /** In the frame's own units: the cuts that bound it, its middle, how far it reaches, the hull's extent and length. */
  cuts: Cut[];
  centre: THREE.Vector3;
  reach: number;
  box: HullBox;
  length: number;
  reaper: boolean;
  rng: Rng;
}

/** Sections and pieces drawn at once. Past this the oldest begin to crumble early. */
export const MAX_WRECK_BODIES = 40;
/** Seconds a wreck takes to go in the blast that ends it. */
export const WRECK_END_SECONDS = 0.35;
const EMBER = 0xffb060, EMBER_REAPER = 0xff5a30;

export class Wrecks {
  readonly group = new THREE.Group();
  private bodies: Body[] = [];
  private readonly q = new THREE.Quaternion();
  private readonly axis = new THREE.Vector3();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  readonly stats = { sections: 0, pieces: 0, crumbled: 0 };

  constructor(private readonly fx: WreckFx) {}

  get count(): number { return this.bodies.length; }

  /**
   * Tear a hull into the sections of its plan. `hull` is the ship's model where it is drawn now (it is taken out
   * of wherever it was); `damage` the damage its materials are drawn with. Returns how many sections were made:
   * none when the plan leaves nothing, and then the hull is untouched.
   */
  breakUp(hull: THREE.Object3D, damage: HullDamage, plan: DestructionPlan, length: number, box: HullBox, velocity: THREE.Vector3, reaper: boolean, seed: string): number {
    const shapes = plan.sections.map((s) => ({ plan: s, shape: sectionShape(box, s.cuts, length) })).filter((s) => s.shape.share > 0.015);
    if (!shapes.length) return 0;
    hull.updateMatrixWorld(true);
    const place = new THREE.Vector3(), turn = new THREE.Quaternion(), grown = new THREE.Vector3();
    hull.matrixWorld.decompose(place, turn, grown);
    // Lights and glows are not plating: they go out with the ship.
    hull.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if ((o as THREE.Sprite).isSprite || (mesh.isMesh && !Array.isArray(mesh.material) && !isPlating(mesh.material))) o.visible = false;
    });
    const rng = new Rng('sections:' + seed);
    shapes.forEach(({ plan: section, shape }, i) => {
      // The first section is the ship's own model; each other one a copy of it (the geometry is shared).
      const model = i === 0 ? hull : hull.clone(true);
      let own = damage;
      if (i > 0) {
        own = createHullDamage(length);
        copyHullDamage(damage, own);
        damageHull(model, own);
      }
      const u = own.uniforms;
      const [first, second] = section.cuts;
      if (first) u.uCutA.value.set(first.normal[0], first.normal[1], first.normal[2], first.offset * length); else u.uCutA.value.set(0, 0, 0, 0);
      if (second) u.uCutB.value.set(second.normal[0], second.normal[1], second.normal[2], second.offset * length); else u.uCutB.value.set(0, 0, 0, 0);
      u.uCutHeat.value = plan.edgeHeat;
      // Its lights and its drive are out.
      u.uDead.value = 1;
      const centre = new THREE.Vector3(shape.centre[0], shape.centre[1], shape.centre[2]);
      const root = new THREE.Group();
      root.position.copy(centre).applyQuaternion(turn).add(place);
      root.quaternion.copy(turn);
      model.removeFromParent();
      model.position.copy(centre).multiplyScalar(-1);
      model.quaternion.identity();
      root.add(model);
      this.group.add(root);
      const body: Body = {
        root, frame: model, damage: own,
        velocity: new THREE.Vector3(section.drift[0], section.drift[1], section.drift[2]).multiplyScalar(length).applyQuaternion(turn).add(velocity),
        spin: new THREE.Vector3(section.spin[0], section.spin[1], section.spin[2]).applyQuaternion(turn),
        age: 0, life: section.life, crumble: section.crumble, cookoff: section.cookoff, burning: section.burning, nextFire: rng.range(0.2, 0.7),
        heat: plan.edgeHeat, cooling: plan.cooling, inner: Math.max(plan.inner, u.uInner.value),
        burn: plan.burn ? { radius: plan.burn.radius * length, rate: plan.burn.radius * length / Math.max(0.1, plan.burn.seconds) } : undefined,
        cuts: section.cuts, centre, reach: shape.reach, box, length, reaper, rng: rng.fork('s' + i),
      };
      if (plan.burn && u.uBurn.value.w <= 0) u.uBurn.value.set(plan.burn.centre[0] * length, plan.burn.centre[1] * length, plan.burn.centre[2] * length, 0.001);
      this.add(body);
      this.stats.sections++;
    });
    return shapes.length;
  }

  /**
   * A piece that came away whole (a Reaper's limb): it drifts and turns as it is, and crumbles at the end. `size`
   * is its length, for the grain of its crumbling.
   */
  addPiece(piece: THREE.Object3D, velocity: THREE.Vector3, spin: THREE.Vector3, life: number, size: number, reaper: boolean, seed: string): void {
    this.group.attach(piece);
    const damage = createHullDamage(size);
    damageHull(piece, damage);
    damage.uniforms.uChar.value = 0.35;
    damage.uniforms.uDead.value = 1;
    const box = new THREE.Box3().setFromObject(piece), middle = box.getCenter(new THREE.Vector3());
    piece.updateMatrixWorld(true);
    const local = piece.worldToLocal(middle.clone()), half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
    this.add({ root: piece, frame: piece, damage, velocity, spin, age: 0, life, crumble: 4, burning: 0, nextFire: 0, heat: 0, cooling: 4, inner: 0,
      cuts: [], centre: local, reach: half.length(), length: size, reaper, rng: new Rng('piece:' + seed),
      box: { min: [local.x - half.x, local.y - half.y, local.z - half.z], max: [local.x + half.x, local.y + half.y, local.z + half.z] } });
    this.stats.pieces++;
  }

  private add(body: Body): void {
    this.bodies.push(body);
    if (this.bodies.length <= MAX_WRECK_BODIES) return;
    // Too many at once: the oldest that is still whole starts to go now, and quickly.
    const oldest = this.bodies.find((b) => b.age < b.life);
    if (oldest && oldest !== body) { oldest.life = oldest.age; oldest.crumble = Math.min(oldest.crumble, 1.2); oldest.cookoff = undefined; }
  }

  /** A place in a body (its frame's units) that its cuts leave it, or its middle when none is found. */
  private within(body: Body, out: THREE.Vector3): THREE.Vector3 {
    const { box, rng, length } = body;
    for (let tries = 0; tries < 6; tries++) {
      // Nearer the axis than the box's corners: a hull is not a brick.
      const p: V3 = [THREE.MathUtils.lerp(box.min[0], box.max[0], 0.5 + rng.range(-0.3, 0.3)), THREE.MathUtils.lerp(box.min[1], box.max[1], 0.5 + rng.range(-0.3, 0.3)), rng.range(box.min[2], box.max[2])];
      if (keeps(body.cuts, [p[0] / length, p[1] / length, p[2] / length])) return out.set(p[0], p[1], p[2]);
    }
    return out.copy(body.centre);
  }

  /** A place on one of a body's torn edges (its frame's units). */
  private onTear(body: Body, out: THREE.Vector3): THREE.Vector3 {
    this.within(body, out);
    if (!body.cuts.length) return out;
    const cut = body.cuts[body.rng.int(0, body.cuts.length)];
    const n = this.b.set(cut.normal[0], cut.normal[1], cut.normal[2]);
    return out.addScaledVector(n, -(n.dot(out) + cut.offset * body.length));
  }

  update(dt: number): void {
    if (!this.bodies.length) return;
    const keep: Body[] = [], busy = this.fx.busy();
    const sparse = busy > 0.7 ? 0 : busy > 0.4 ? 0.4 : 1;
    for (const body of this.bodies) {
      body.age += dt;
      const { root, damage, rng } = body, u = damage.uniforms;
      root.position.addScaledVector(body.velocity, dt);
      const rate = body.spin.length();
      if (rate > 1e-5) root.quaternion.premultiply(this.q.setFromAxisAngle(this.axis.copy(body.spin).multiplyScalar(1 / rate), rate * dt));
      root.updateMatrixWorld(true);
      followHull(damage, body.frame);
      const ember = body.reaper ? EMBER_REAPER : EMBER;
      // The torn edges cool, and so does whatever burns inside; a section still on fire keeps its glow.
      const afire = body.age < body.burning;
      const cool = Math.exp(-3 * body.age / body.cooling);
      u.uCutHeat.value = 0.05 + (body.heat - 0.05) * cool;
      coolWounds(damage, dt, afire ? 0.3 : 0.04, body.cooling);
      u.uInner.value = body.inner * (afire ? 0.75 + 0.25 * Math.sin(body.age * 9 + body.length) : Math.exp(-3 * Math.max(0, body.age - body.burning) / (body.cooling * 0.8)));
      u.uChar.value = Math.min(0.8, u.uChar.value + dt * 0.25);
      if (body.burn) {
        // What the warhead or the core is still taking.
        u.uBurn.value.w = Math.min(body.burn.radius, u.uBurn.value.w + body.burn.rate * dt);
        u.uBurnHeat.value = u.uBurn.value.w < body.burn.radius ? 1 : Math.max(0.05, u.uBurnHeat.value * Math.exp(-dt * 3 / body.cooling));
      }
      // Molten metal off the torn edges while they are hot.
      const shed = body.heat * cool * 9 * sparse * dt;
      for (let n = shed + (rng.next() < shed % 1 ? 1 : 0); n >= 1; n--) {
        const at = body.frame.localToWorld(this.onTear(body, this.a)).clone();
        const out = at.clone().sub(root.position).normalize().multiplyScalar(body.length * rng.range(0.03, 0.12));
        this.fx.ember(at, out.add(body.velocity), rng.range(0.5, 1.4), body.length * rng.range(0.012, 0.03), ember);
      }
      // Fires breaking out, each opening the plating where it does.
      if (afire && body.age >= body.nextFire) {
        body.nextFire = body.age + rng.range(0.35, 1.1);
        const local = this.within(body, this.a).clone();
        addWound(damage, local, body.length * rng.range(0.035, 0.06), 1);
        this.fx.fireball(body.frame.localToWorld(local), body.length * rng.range(0.1, 0.2), body.velocity);
      }
      if (body.cookoff !== undefined && body.age >= body.cookoff) {
        // What was in it goes off: it is plating and sparks from here.
        body.cookoff = undefined;
        this.fx.blast(root.position.clone(), body.reach * 1.5, body.velocity, body.reaper);
        this.scatter(body, 10, 0.3);
        body.life = body.age; body.crumble = 0.8; body.blown = true; body.inner = Math.max(body.inner, 2); body.heat = 1; body.cooling = Math.max(body.cooling, 3);
        body.burning = 0;
      }
      if (body.age > body.life) {
        // It ends as a ship does, in what was left in it going off: a blast that covers it, and it is gone in the
        // blast. (Until 21 Dec 2026 its plating was taken away bit by bit, which showed a hull for the empty shell
        // a model is: the owner, "reapers and ships still have hollow holes you can see through".)
        if (body.ending === undefined) {
          body.ending = body.age;
          if (!body.blown) { this.fx.blast(root.position.clone(), body.reach * 1.25, body.velocity, body.reaper); this.scatter(body, 6, 0.22); }
          body.inner = Math.max(body.inner, 2.4);
        }
        const gone = Math.min(1, (body.age - body.ending) / WRECK_END_SECONDS);
        u.uInner.value = Math.max(u.uInner.value, 2.4 * (1 - gone));
        // The hull draws in as the blast takes it, so that nothing of it is left standing when the light fades.
        root.scale.setScalar(Math.max(0.02, 1 - gone * gone));
        if (gone >= 1) {
          this.group.remove(root);
          disposeHullDamage(damage);
          this.stats.crumbled++;
          continue;
        }
      }
      keep.push(body);
    }
    this.bodies = keep;
  }

  /** Loose plating and embers from places within a body, thrown out from its middle. */
  private scatter(body: Body, count: number, speed: number): void {
    const { rng } = body;
    for (let i = 0; i < count; i++) {
      const at = body.frame.localToWorld(this.within(body, this.a)).clone();
      const out = at.clone().sub(body.root.position).normalize().multiplyScalar(body.length * speed * rng.range(0.4, 1.4)).add(body.velocity);
      this.fx.shard(at, out, body.length * rng.range(0.006, 0.022), rng.range(4, 9));
      this.fx.ember(at, out.clone().multiplyScalar(1.3), rng.range(0.6, 1.6), body.length * rng.range(0.015, 0.04), body.reaper ? EMBER_REAPER : EMBER);
    }
  }

  clear(): void {
    for (const body of this.bodies) { this.group.remove(body.root); disposeHullDamage(body.damage); }
    this.bodies = [];
  }
}
