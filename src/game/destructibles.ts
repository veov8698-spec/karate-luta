// Destructible 3D Arena Props System (Japanese Hinoki buckets, Andon lanterns, Sake jars, Makiwara posts, Wooden benches & crates)
// Props shatter explosively into tumbling physical wood/ceramic/paper debris when fighters walk/dash through them OR kick/punch them!
import * as THREE from "three";
import { ArenaId } from "./arenas";

export type PropMaterialKind = "wood" | "ceramic" | "lantern" | "crate";

export interface DestructiblePropSpec {
  id: string;
  kind: PropMaterialKind;
  x: number;
  z: number;
  radius: number;
  height: number;
  color: number;
}

export interface PropBreakEvent {
  spec: DestructiblePropSpec;
  pos: THREE.Vector3;
  impactDirX: number;
  intensity: number;
}

export interface PropCollisionProbe {
  x: number;
  y: number;
  vx: number;
  face: number;
  isAttacking: boolean;
  limbPts?: Array<{ x: number; y: number; z: number }>;
}

/** Pure deterministic collision test so destructible prop physics can be unit-tested cleanly */
export function testPropImpact(
  prop: Pick<DestructiblePropSpec, "x" | "z" | "radius" | "height">,
  probe: PropCollisionProbe,
): { hit: boolean; intensity: number; dirX: number } {
  // 1. Direct active strike/kick contact against the prop (highest intensity smash!)
  if (probe.isAttacking && probe.limbPts && probe.limbPts.length > 0) {
    for (const lp of probe.limbPts) {
      const dx = lp.x - prop.x;
      const dz = lp.z - prop.z;
      const distXZ = Math.hypot(dx, dz * 0.65);
      if (distXZ <= prop.radius + 0.44 && lp.y >= -0.05 && lp.y <= prop.height + 0.42) {
        const dirX = Math.sign(prop.x - probe.x) || probe.face || 1;
        return { hit: true, intensity: 1.45, dirX };
      }
    }
  }

  // 2. Fighter walking, dashing, or being knocked back through the prop!
  const bodyDistX = Math.abs(probe.x - prop.x);
  if (bodyDistX <= prop.radius + 0.44 && Math.abs(prop.z) <= 0.85 && probe.y <= prop.height + 0.25) {
    const speed = Math.abs(probe.vx);
    const dirX = Math.abs(probe.vx) > 0.35 ? Math.sign(probe.vx) : Math.sign(prop.x - probe.x) || probe.face || 1;
    return { hit: true, intensity: speed > 4.5 ? 1.35 : 0.85, dirX };
  }

  return { hit: false, intensity: 0, dirX: 1 };
}

interface ActiveProp {
  spec: DestructiblePropSpec;
  group: THREE.Group;
  broken: boolean;
}

interface ShardPiece {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  angV: THREE.Vector3;
  scale: THREE.Vector3;
  col: THREE.Color;
  life: number;
  max: number;
  bounces: number;
}

const ARENA_PROPS: Record<ArenaId, DestructiblePropSpec[]> = {
  testgrid: [],
  houshi: [
    { id: "oke_l1", kind: "wood", x: -2.35, z: 0.32, radius: 0.26, height: 0.42, color: 0xb6824d },
    { id: "jar_r1", kind: "ceramic", x: 2.35, z: -0.32, radius: 0.24, height: 0.56, color: 0x6b3a2c },
    { id: "andon_l2", kind: "lantern", x: -3.65, z: -0.28, radius: 0.26, height: 0.88, color: 0x422a1a },
    { id: "andon_r2", kind: "lantern", x: 3.65, z: 0.28, radius: 0.26, height: 0.88, color: 0x422a1a },
    { id: "bench_l3", kind: "crate", x: -4.45, z: 0.20, radius: 0.34, height: 0.50, color: 0x8d5e35 },
    { id: "oke_r3", kind: "wood", x: 4.45, z: -0.22, radius: 0.28, height: 0.44, color: 0xb88652 },
  ],
  sanctuary: [
    { id: "makiwara_l1", kind: "wood", x: -2.45, z: 0.26, radius: 0.24, height: 0.92, color: 0x9c7244 },
    { id: "jar_r1", kind: "ceramic", x: 2.45, z: -0.28, radius: 0.24, height: 0.56, color: 0x56463a },
    { id: "lantern_l2", kind: "lantern", x: -3.75, z: -0.26, radius: 0.26, height: 0.86, color: 0x52463a },
    { id: "makiwara_r2", kind: "wood", x: 3.75, z: 0.28, radius: 0.24, height: 0.92, color: 0x9c7244 },
  ],
  concrete: [
    { id: "crate_l1", kind: "crate", x: -2.40, z: 0.30, radius: 0.30, height: 0.56, color: 0x86613e },
    { id: "crate_r1", kind: "crate", x: 2.40, z: -0.30, radius: 0.30, height: 0.56, color: 0x7b5636 },
    { id: "jar_l2", kind: "ceramic", x: -3.75, z: -0.24, radius: 0.26, height: 0.62, color: 0x6c4230 },
    { id: "crate_r2", kind: "crate", x: 3.75, z: 0.24, radius: 0.32, height: 0.58, color: 0x8c6642 },
  ],
  snow: [],
  tokyo: [],
};

const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _c = new THREE.Color();

export class DestructiblePropSystem {
  readonly group = new THREE.Group();
  private props: ActiveProp[] = [];
  private currentArena: ArenaId = "testgrid";

  private shardMesh: THREE.InstancedMesh;
  private shards: ShardPiece[] = [];
  private shardIdx = 0;

  constructor(scene: THREE.Scene) {
    this.group.name = "DestructiblePropsRoot";
    scene.add(this.group);

    // Pooled tumbling splinter/ceramic/wood shard mesh (high performance, zero GC)
    const shardGeo = new THREE.BoxGeometry(0.11, 0.036, 0.065);
    const shardMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.78,
      metalness: 0.04,
    });
    const maxShards = 120;
    this.shardMesh = new THREE.InstancedMesh(shardGeo, shardMat, maxShards);
    this.shardMesh.castShadow = true;
    this.shardMesh.receiveShadow = true;
    this.shardMesh.frustumCulled = false;
    this.group.add(this.shardMesh);

    for (let i = 0; i < maxShards; i++) {
      this.shards.push({
        pos: new THREE.Vector3(0, -10, 0),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        angV: new THREE.Vector3(),
        scale: new THREE.Vector3(1, 1, 1),
        col: new THREE.Color(0xb6824d),
        life: 0,
        max: 1,
        bounces: 0,
      });
      _m.makeScale(0, 0, 0);
      this.shardMesh.setMatrixAt(i, _m);
      this.shardMesh.setColorAt(i, _c.setHex(0xb6824d));
    }
    this.shardMesh.instanceMatrix.needsUpdate = true;
    if (this.shardMesh.instanceColor) this.shardMesh.instanceColor.needsUpdate = true;

    this.loadArena("testgrid");
  }

  private buildPropMesh(spec: DestructiblePropSpec): THREE.Group {
    const g = new THREE.Group();
    g.position.set(spec.x, 0, spec.z);

    if (spec.kind === "wood") {
      // Traditional Japanese Hinoki cedar bath bucket (Oke) or wooden training post
      const woodMat = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.76, metalness: 0.02 });
      const hoopMat = new THREE.MeshStandardMaterial({ color: 0x3b2c1e, roughness: 0.55, metalness: 0.35 });
      if (spec.height > 0.7) {
        // Makiwara striking post
        const base = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.32), hoopMat);
        base.position.y = 0.04;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.11, spec.height, 0.08), woodMat);
        post.position.y = spec.height * 0.5;
        const straw = new THREE.Mesh(
          new THREE.BoxGeometry(0.14, 0.24, 0.12),
          new THREE.MeshStandardMaterial({ color: 0xd4b678, roughness: 0.94 }),
        );
        straw.position.y = spec.height * 0.78;
        [base, post, straw].forEach((m) => { m.castShadow = true; m.receiveShadow = true; });
        g.add(base, post, straw);
      } else {
        // Hinoki wooden bath bucket with dark copper/iron hoops
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.18, spec.height, 14), woodMat);
        body.position.y = spec.height * 0.5;
        const hoop1 = new THREE.Mesh(new THREE.TorusGeometry(0.205, 0.012, 6, 16), hoopMat);
        hoop1.rotation.x = Math.PI / 2;
        hoop1.position.y = spec.height * 0.72;
        const hoop2 = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.012, 6, 16), hoopMat);
        hoop2.rotation.x = Math.PI / 2;
        hoop2.position.y = spec.height * 0.26;
        [body, hoop1, hoop2].forEach((m) => { m.castShadow = true; m.receiveShadow = true; });
        g.add(body, hoop1, hoop2);
      }
    } else if (spec.kind === "ceramic") {
      // Glazed Japanese ceramic sake / water jar
      const jarMat = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.34, metalness: 0.08 });
      const belly = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), jarMat);
      belly.scale.set(1, 1.25, 1);
      belly.position.y = 0.25;
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.11, 0.14, 12), jarMat);
      neck.position.y = 0.49;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.092, 0.018, 6, 14), jarMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.55;
      [belly, neck, rim].forEach((m) => { m.castShadow = true; m.receiveShadow = true; });
      g.add(belly, neck, rim);
    } else if (spec.kind === "lantern") {
      // Traditional Japanese standing floor lantern (Andon) with warm glowing washi paper
      const frameMat = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.78 });
      const paperMat = new THREE.MeshStandardMaterial({
        color: 0xfff0cc,
        emissive: 0xffa63d,
        emissiveIntensity: 0.65,
        roughness: 0.88,
      });
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.06, 0.34), frameMat);
      base.position.y = 0.03;
      const core = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.58, 0.24), paperMat);
      core.position.y = 0.46;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.36), frameMat);
      cap.position.y = 0.78;
      g.add(base, core, cap);
      for (const sx of [-0.13, 0.13]) {
        for (const sz of [-0.13, 0.13]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.76, 0.032), frameMat);
          post.position.set(sx, 0.40, sz);
          post.castShadow = true;
          g.add(post);
        }
      }
      base.castShadow = true;
      cap.castShadow = true;
    } else {
      // Wooden dojo sparring stool / crate with reinforced slats
      const woodMat = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.82 });
      const trimMat = new THREE.MeshStandardMaterial({ color: 0x3a2516, roughness: 0.78 });
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.46, spec.height, 0.38), woodMat);
      box.position.y = spec.height * 0.5;
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.50, 0.05, 0.42), trimMat);
      topBar.position.y = spec.height - 0.02;
      box.castShadow = true;
      box.receiveShadow = true;
      topBar.castShadow = true;
      g.add(box, topBar);
    }

    return g;
  }

  loadArena(id: ArenaId) {
    this.currentArena = id;
    for (const p of this.props) {
      this.group.remove(p.group);
    }
    this.props = [];
    const specs = ARENA_PROPS[id] ?? ARENA_PROPS.houshi;
    for (const spec of specs) {
      const meshGroup = this.buildPropMesh(spec);
      this.group.add(meshGroup);
      this.props.push({ spec, group: meshGroup, broken: false });
    }
    this.clearShards();
  }

  resetRound() {
    for (const p of this.props) {
      p.broken = false;
      p.group.visible = true;
    }
    this.clearShards();
  }

  private clearShards() {
    for (let i = 0; i < this.shards.length; i++) {
      this.shards[i].life = 0;
      _m.makeScale(0, 0, 0);
      this.shardMesh.setMatrixAt(i, _m);
    }
    this.shardMesh.instanceMatrix.needsUpdate = true;
  }

  private spawnShards(spec: DestructiblePropSpec, dirX: number, intensity: number) {
    const count = spec.kind === "lantern" ? 18 : 16;
    for (let i = 0; i < count; i++) {
      const sh = this.shards[this.shardIdx++ % this.shards.length];
      sh.pos.set(
        spec.x + rnd(-0.16, 0.16),
        rnd(0.08, spec.height * 0.92),
        spec.z + rnd(-0.16, 0.16),
      );
      sh.vel.set(
        dirX * rnd(2.2, 6.2) * intensity + rnd(-1.4, 1.4),
        rnd(1.8, 5.2) * intensity,
        rnd(-2.2, 2.2),
      );
      sh.rot.set(rnd(0, 6.28), rnd(0, 6.28), rnd(0, 6.28));
      sh.angV.set(rnd(-14, 14), rnd(-14, 14), rnd(-14, 14));
      if (spec.kind === "ceramic") {
        sh.scale.set(rnd(0.6, 1.3), rnd(0.5, 1.1), rnd(0.6, 1.2));
      } else {
        // Wood planks & lantern splinters
        sh.scale.set(rnd(1.1, 2.5), rnd(0.5, 1.0), rnd(0.6, 1.3));
      }
      // Subtle color variation (plus warm cream paper shards for Andon lanterns!)
      if (spec.kind === "lantern" && i % 3 === 0) {
        sh.col.setHex(0xf6e6c4);
      } else {
        sh.col.setHex(spec.color).offsetHSL(rnd(-0.02, 0.02), rnd(-0.05, 0.05), rnd(-0.08, 0.08));
      }
      sh.max = rnd(2.2, 3.6);
      sh.life = sh.max;
      sh.bounces = 0;
      const idx = (this.shardIdx - 1) % this.shards.length;
      this.shardMesh.setColorAt(idx, sh.col);
    }
    if (this.shardMesh.instanceColor) this.shardMesh.instanceColor.needsUpdate = true;
  }

  /** Tests all active props against fighter positions & live strike limbs; breaks & returns triggered events */
  checkFighters(probes: PropCollisionProbe[]): PropBreakEvent[] {
    const events: PropBreakEvent[] = [];
    for (const p of this.props) {
      if (p.broken) continue;
      for (const probe of probes) {
        const res = testPropImpact(p.spec, probe);
        if (res.hit) {
          p.broken = true;
          p.group.visible = false;
          this.spawnShards(p.spec, res.dirX, res.intensity);
          events.push({
            spec: p.spec,
            pos: new THREE.Vector3(p.spec.x, p.spec.height * 0.5, p.spec.z),
            impactDirX: res.dirX,
            intensity: res.intensity,
          });
          break;
        }
      }
    }
    return events;
  }

  getRemainingCount(): number {
    return this.props.filter((p) => !p.broken).length;
  }

  getArenaId(): ArenaId {
    return this.currentArena;
  }

  update(dt: number) {
    if (dt <= 0) return;
    let dirty = false;
    for (let i = 0; i < this.shards.length; i++) {
      const sh = this.shards[i];
      if (sh.life <= 0) continue;
      dirty = true;
      sh.life -= dt;
      if (sh.life <= 0) {
        _m.makeScale(0, 0, 0);
        this.shardMesh.setMatrixAt(i, _m);
        continue;
      }
      sh.vel.y -= 14.5 * dt;
      sh.pos.addScaledVector(sh.vel, dt);
      if (sh.pos.y < 0.025) {
        sh.pos.y = 0.025;
        if (sh.bounces < 3 && Math.abs(sh.vel.y) > 0.7) {
          sh.vel.y = Math.abs(sh.vel.y) * 0.38;
          sh.vel.x *= 0.65;
          sh.vel.z *= 0.65;
          sh.angV.multiplyScalar(0.62);
          sh.bounces++;
        } else {
          sh.vel.set(0, 0, 0);
          sh.angV.set(0, 0, 0);
        }
      }
      sh.rot.x += sh.angV.x * dt;
      sh.rot.y += sh.angV.y * dt;
      sh.rot.z += sh.angV.z * dt;
      const fade = sh.life < 0.45 ? sh.life / 0.45 : 1;
      _q.setFromEuler(sh.rot);
      _m.compose(sh.pos, _q, sh.scale.clone().multiplyScalar(fade));
      this.shardMesh.setMatrixAt(i, _m);
    }
    if (dirty) this.shardMesh.instanceMatrix.needsUpdate = true;
  }
}
