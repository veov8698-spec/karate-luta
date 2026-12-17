// Realistic Cloth, Obi Belt, Kimono Skirt, Sleeve & Hair/Headband Spring-Verlet Physics + Sculpted 3D Fighter Details
// - Pure testable SpringChain solver (damped verlet + length constraints + capsule anti-clipping)
// - Two articulated hanging Obi Belt tails reacting to punches, kicks, spins, jumps, landings & wind
// - Four overlapping Kimono Gi skirt panels pushed naturally by high kicks (zero clipping through thighs!)
// - Flared dynamic Kimono Sleeves & V-neck lapel collar
// - Sculpted character head features (hair, facial hair, expressive brows & detailed eyes, headband/ponytail)
import * as THREE from "three";
import { Rig } from "./retarget";
import { createBeltMaterial, createGiMaterial, createHairMaterial, createSkinMaterial } from "./materials";

export interface CapsuleCollider {
  a: THREE.Vector3;
  b: THREE.Vector3;
  radius: number;
}

export interface SpringChainConfig {
  segments: number;
  segLength: number;
  gravity: number;
  damping: number;      // 0..1 velocity retention per step
  stiffness: number;    // return force toward rest direction
  windScale: number;
  maxStepDisp: number;  // anti-explosion cap on sudden teleports/spins
}

/**
 * Pure deterministic Verlet-Spring chain for belt tails, kimono flaps, headbands, and ponytails.
 * Completely decoupled from rendering so it can be unit-tested with node:test.
 */
export class SpringChain {
  readonly pos: THREE.Vector3[];
  readonly prev: THREE.Vector3[];
  readonly cfg: SpringChainConfig;
  private initialized = false;

  // Scratch vectors (zero GC in render loop)
  private readonly _vel = new THREE.Vector3();
  private readonly _delta = new THREE.Vector3();
  private readonly _ab = new THREE.Vector3();
  private readonly _ap = new THREE.Vector3();
  private readonly _closest = new THREE.Vector3();
  private readonly _push = new THREE.Vector3();
  private readonly _restTarget = new THREE.Vector3();

  constructor(cfg: SpringChainConfig) {
    this.cfg = cfg;
    const count = cfg.segments + 1;
    this.pos = Array.from({ length: count }, () => new THREE.Vector3());
    this.prev = Array.from({ length: count }, () => new THREE.Vector3());
  }

  reset(anchor: THREE.Vector3, restDir: THREE.Vector3) {
    const dir = restDir.clone().normalize();
    for (let i = 0; i < this.pos.length; i++) {
      this.pos[i].copy(anchor).addScaledVector(dir, i * this.cfg.segLength);
      this.prev[i].copy(this.pos[i]);
    }
    this.initialized = true;
  }

  /** Applies an instantaneous impulse (e.g. kimono tug, heavy strike shockwave, jump takeoff) */
  addImpulse(impulse: THREE.Vector3) {
    if (!this.initialized) return;
    for (let i = 1; i < this.pos.length; i++) {
      const w = i / (this.pos.length - 1);
      this.prev[i].addScaledVector(impulse, -w);
    }
  }

  step(
    anchor: THREE.Vector3,
    restDirWorld: THREE.Vector3,
    dtRaw: number,
    wind: THREE.Vector3,
    colliders: CapsuleCollider[],
    floorY = 0.02,
  ) {
    const dt = Math.min(Math.max(dtRaw, 0.001), 0.033);
    if (!this.initialized) {
      this.reset(anchor, restDirWorld);
      return;
    }

    // Anti-teleport guard: if anchor jumped drastically (round reset), re-seed cleanly
    if (this.pos[0].distanceTo(anchor) > 1.2) {
      this.reset(anchor, restDirWorld);
      return;
    }

    // Pin root node to anchor
    this.prev[0].copy(this.pos[0]);
    this.pos[0].copy(anchor);

    const dt2 = dt * dt;
    const damp = Math.pow(this.cfg.damping, dt * 60);
    const maxDisp = this.cfg.maxStepDisp;

    // 1. Verlet integration with gravity, ambient wind & gentle directional stiffness
    for (let i = 1; i < this.pos.length; i++) {
      const p = this.pos[i];
      const pr = this.prev[i];
      this._vel.copy(p).sub(pr).multiplyScalar(damp);

      const vLen = this._vel.length();
      if (vLen > maxDisp) this._vel.multiplyScalar(maxDisp / vLen);

      pr.copy(p);
      p.add(this._vel);

      // Gravity
      p.y -= this.cfg.gravity * dt2;

      // Ambient wind flutter increases near free tip
      const tipWeight = i / (this.pos.length - 1);
      p.addScaledVector(wind, this.cfg.windScale * tipWeight * dt2);

      // Gentle elastic rest-direction bias (prevents lifeless drooping or inside-out folding)
      this._restTarget.copy(this.pos[i - 1]).addScaledVector(restDirWorld, this.cfg.segLength);
      p.lerp(this._restTarget, Math.min(0.45, this.cfg.stiffness * dt));
    }

    // 2. Distance & capsule collision constraint iterations (4 passes for crisp cloth stability)
    for (let iter = 0; iter < 4; iter++) {
      this.pos[0].copy(anchor);
      for (let i = 1; i < this.pos.length; i++) {
        const a = this.pos[i - 1];
        const b = this.pos[i];
        this._delta.copy(b).sub(a);
        const d = this._delta.length();
        if (d > 1e-6) {
          const err = (d - this.cfg.segLength) / d;
          if (i === 1) {
            b.addScaledVector(this._delta, -err);
          } else {
            a.addScaledVector(this._delta, err * 0.25);
            b.addScaledVector(this._delta, -err * 0.75);
          }
        }
        // Floor contact (belt/skirt never sinks underground)
        if (b.y < floorY) b.y = floorY;

        // Capsule anti-clipping against thighs & pelvis
        for (let c = 0; c < colliders.length; c++) {
          const cap = colliders[c];
          this._ab.copy(cap.b).sub(cap.a);
          const abLenSq = this._ab.lengthSq() || 1e-6;
          this._ap.copy(b).sub(cap.a);
          const t = THREE.MathUtils.clamp(this._ap.dot(this._ab) / abLenSq, 0, 1);
          this._closest.copy(cap.a).addScaledVector(this._ab, t);
          this._push.copy(b).sub(this._closest);
          const dist = this._push.length();
          if (dist < cap.radius) {
            if (dist > 1e-5) {
              b.copy(this._closest).addScaledVector(this._push, cap.radius / dist);
            } else {
              b.y += cap.radius;
            }
          }
        }
      }
    }
  }
}

/** Creates a deformable curved cloth ribbon mesh updated directly from a SpringChain */
class RibbonClothMesh {
  readonly mesh: THREE.Mesh;
  readonly geo: THREE.BufferGeometry;
  readonly posAttr: THREE.BufferAttribute;
  readonly segments: number;
  readonly widthTop: number;
  readonly widthBottom: number;
  readonly thickness: number;

  private readonly _tan = new THREE.Vector3();
  private readonly _side = new THREE.Vector3();
  private readonly _thick = new THREE.Vector3();

  constructor(
    segments: number,
    widthTop: number,
    widthBottom: number,
    material: THREE.Material,
    thickness = 0.008,
  ) {
    this.segments = segments;
    this.widthTop = widthTop;
    this.widthBottom = widthBottom;
    this.thickness = thickness;

    const rows = segments + 1;
    // Front & back faces (2 vertices per row on front, or clean double-sided curved strip)
    const positions = new Float32Array(rows * 2 * 3);
    const uvs = new Float32Array(rows * 2 * 2);
    const indices: number[] = [];

    for (let i = 0; i < rows; i++) {
      const v = i / segments;
      uvs[i * 4 + 0] = 0;
      uvs[i * 4 + 1] = v;
      uvs[i * 4 + 2] = 1;
      uvs[i * 4 + 3] = v;
      if (i < segments) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, c, b, b, c, d);
      }
    }

    this.geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(positions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute("position", this.posAttr);
    this.geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    this.geo.setIndex(indices);
    this.geo.computeVertexNormals();

    this.mesh = new THREE.Mesh(this.geo, material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  /** Rebuilds ribbon vertices in root-local coordinates from world-space chain points */
  updateFromChain(chain: SpringChain, sideAxisWorld: THREE.Vector3, rootWorldInv: THREE.Matrix4) {
    const arr = this.posAttr.array as Float32Array;
    const pts = chain.pos;
    const n = pts.length;

    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      const halfW = THREE.MathUtils.lerp(this.widthTop, this.widthBottom, t) * 0.5;

      if (i === 0) this._tan.copy(pts[1]).sub(pts[0]).normalize();
      else if (i === n - 1) this._tan.copy(pts[i]).sub(pts[i - 1]).normalize();
      else this._tan.copy(pts[i + 1]).sub(pts[i - 1]).normalize();

      // Compute orthogonal ribbon width axis stable against tangent flips
      this._thick.crossVectors(this._tan, sideAxisWorld);
      if (this._thick.lengthSq() < 1e-4) {
        this._side.set(1, 0, 0);
      } else {
        this._thick.normalize();
        this._side.crossVectors(this._thick, this._tan).normalize();
      }

      // Left vertex -> convert to root-local space
      const lx = pts[i].x - this._side.x * halfW;
      const ly = pts[i].y - this._side.y * halfW;
      const lz = pts[i].z - this._side.z * halfW;
      this._thick.set(lx, ly, lz).applyMatrix4(rootWorldInv);
      arr[i * 6 + 0] = this._thick.x;
      arr[i * 6 + 1] = this._thick.y;
      arr[i * 6 + 2] = this._thick.z;

      // Right vertex -> convert to root-local space
      const rx = pts[i].x + this._side.x * halfW;
      const ry = pts[i].y + this._side.y * halfW;
      const rz = pts[i].z + this._side.z * halfW;
      this._thick.set(rx, ry, rz).applyMatrix4(rootWorldInv);
      arr[i * 6 + 3] = this._thick.x;
      arr[i * 6 + 4] = this._thick.y;
      arr[i * 6 + 5] = this._thick.z;
    }

    this.posAttr.needsUpdate = true;
    this.geo.computeVertexNormals();
  }
}

export interface FighterVisualProfile {
  giColor: number;
  giTrimColor?: number;
  beltRGB: [number, number, number];
  danStripes: number;
  hairColor: number;
  hairStyle: "sosai" | "cropped" | "iron" | "spiky_band" | "ponytail";
  skinRGB: [number, number, number];
  facialHair?: "none" | "goatee" | "stubble";
  eyeColor: number;
  headbandColor?: number;
  bodyScale: [number, number, number];
}

export class FighterClothSystem {
  readonly clothRoot = new THREE.Group();
  readonly beltChains: [SpringChain, SpringChain];
  readonly skirtChains: SpringChain[] = [];
  readonly sleeveCuffs: [THREE.Mesh, THREE.Mesh];
  readonly hairTailChain: SpringChain | null = null;
  readonly hairTailRibbon: RibbonClothMesh | null = null;

  private readonly beltRibbons: [RibbonClothMesh, RibbonClothMesh];
  private readonly skirtRibbons: RibbonClothMesh[] = [];
  private readonly obiWrapGroup = new THREE.Group();
  private readonly collarGroup = new THREE.Group();
  private readonly headAddonGroup = new THREE.Group();
  private readonly leftBrow: THREE.Mesh;
  private readonly rightBrow: THREE.Mesh;

  private readonly giMat: THREE.MeshPhysicalMaterial;
  private readonly beltMat: THREE.MeshPhysicalMaterial;
  private readonly hairMat: THREE.MeshPhysicalMaterial;
  private readonly skinMat: THREE.MeshPhysicalMaterial;
  private readonly allMats: THREE.Material[] = [];

  // Pre-allocated scratch buffers (zero GC per frame)
  private readonly _invRoot = new THREE.Matrix4();
  private readonly _pelvisPos = new THREE.Vector3();
  private readonly _pelvisQuat = new THREE.Quaternion();
  private readonly _fwd = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _up = new THREE.Vector3();
  private readonly _anchor = new THREE.Vector3();
  private readonly _restDir = new THREE.Vector3();
  private readonly _wind = new THREE.Vector3();
  private readonly _sideAxis = new THREE.Vector3();
  private readonly _handL = new THREE.Vector3();
  private readonly _handR = new THREE.Vector3();
  private readonly _prevHandL = new THREE.Vector3();
  private readonly _prevHandR = new THREE.Vector3();
  private readonly _armVelL = new THREE.Vector3();
  private readonly _armVelR = new THREE.Vector3();
  private readonly _colliders: CapsuleCollider[] = [
    { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: 0.14 },
    { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: 0.14 },
    { a: new THREE.Vector3(), b: new THREE.Vector3(), radius: 0.165 },
  ];
  private sleeveFlareL = 0;
  private sleeveFlareR = 0;
  private hasPrevHands = false;

  private readonly sculptMode: boolean;
  private readonly sculptBeltBones: [THREE.Bone[], THREE.Bone[]] = [[], []];
  private readonly sculptBeltRestQ: [THREE.Quaternion[], THREE.Quaternion[]] = [[], []];
  private readonly sculptBeltChains: [SpringChain | null, SpringChain | null] = [null, null];
  private readonly _qParentW = new THREE.Quaternion();
  private readonly _qRestW = new THREE.Quaternion();
  private readonly _qDeltaW = new THREE.Quaternion();
  private readonly _qTargetLocal = new THREE.Quaternion();
  private readonly _vRestDir = new THREE.Vector3();
  private readonly _vCurDir = new THREE.Vector3();
  private readonly _prevPelvisPos = new THREE.Vector3();
  private readonly _pelvisVel = new THREE.Vector3();
  private hasPrevPelvis = false;
  private prevPelvisYaw = 0;

  constructor(private readonly rig: Rig, private readonly profile: FighterVisualProfile, sculptMode = false) {
    this.sculptMode = sculptMode;
    this.giMat = createGiMaterial(profile.giColor, false);
    this.beltMat = createBeltMaterial(profile.beltRGB, false);
    this.hairMat = createHairMaterial(profile.hairColor);
    this.skinMat = createSkinMaterial(profile.skinRGB, false);
    this.allMats.push(this.giMat, this.beltMat, this.hairMat, this.skinMat);

    // 1. Sculpted Obi Waist Wrap + Knot anchored snugly to pelvis bone (zero floating gap!)
    const pelvis = rig.bones.get("pelvis");
    if (pelvis) {
      const wrapGeo = new THREE.CylinderGeometry(0.130, 0.136, 0.068, 22, 1, true);
      const wrapMesh = new THREE.Mesh(wrapGeo, this.beltMat);
      wrapMesh.scale.set(1.02, 1, 0.78);
      wrapMesh.position.set(0, 0.036, 0.008);
      wrapMesh.castShadow = true;
      wrapMesh.receiveShadow = true;
      this.obiWrapGroup.add(wrapMesh);

      // Compact double-layer knot centered at front waist
      const knotGeo = new THREE.BoxGeometry(0.066, 0.056, 0.044);
      const knot = new THREE.Mesh(knotGeo, this.beltMat);
      knot.position.set(0, 0.034, 0.114);
      knot.rotation.z = 0.08;
      knot.castShadow = true;
      this.obiWrapGroup.add(knot);

      // Subtle gold Dan stripes on belt accent if master
      if (profile.danStripes > 0) {
        const goldMat = new THREE.MeshStandardMaterial({ color: 0xc89a2e, roughness: 0.38, metalness: 0.65 });
        this.allMats.push(goldMat);
        for (let s = 0; s < Math.min(profile.danStripes, 4); s++) {
          const bar = new THREE.Mesh(new THREE.BoxGeometry(0.007, 0.060, 0.010), goldMat);
          bar.position.set(0.042 + s * 0.012, 0.036, 0.106);
          this.obiWrapGroup.add(bar);
        }
      }
      pelvis.add(this.obiWrapGroup);
    }

    // 2. Sculpted Traditional Karate Gi V-Neck Lapel Collar (anchored snugly to spine_03)
    const chest = rig.bones.get("spine_03") ?? rig.bones.get("spine_02");
    if (chest) {
      const lapelMat = this.giMat;
      const lapelL = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.28, 0.024), lapelMat);
      lapelL.position.set(-0.042, 0.01, 0.106);
      lapelL.rotation.set(-0.12, 0.16, -0.32);
      lapelL.castShadow = true;
      this.collarGroup.add(lapelL);

      const lapelR = new THREE.Mesh(new THREE.BoxGeometry(0.042, 0.28, 0.024), lapelMat);
      lapelR.position.set(0.042, 0.01, 0.102);
      lapelR.rotation.set(-0.12, -0.16, 0.32);
      lapelR.castShadow = true;
      this.collarGroup.add(lapelR);

      // Rear collar rim around neck
      const collarBack = new THREE.Mesh(new THREE.TorusGeometry(0.086, 0.016, 8, 18, Math.PI * 1.15), lapelMat);
      collarBack.position.set(0, 0.142, -0.010);
      collarBack.rotation.set(Math.PI * 0.48, 0, Math.PI * 0.92);
      collarBack.castShadow = true;
      this.collarGroup.add(collarBack);

      // Subtle embroidered Kyokushin chest kanji crest patch
      const crestMat = new THREE.MeshStandardMaterial({
        color: profile.giTrimColor ?? 0x1e2948,
        roughness: 0.78,
        metalness: 0.05,
      });
      this.allMats.push(crestMat);
      const crest = new THREE.Mesh(new THREE.BoxGeometry(0.020, 0.062, 0.006), crestMat);
      crest.position.set(0.082, 0.048, 0.114);
      crest.rotation.y = 0.24;
      this.collarGroup.add(crest);

      chest.add(this.collarGroup);
    }

    // 3. Sleek Tapered Dynamic Kimono Sleeves anchored to upperarm_l / upperarm_r (zero boxy shoulder pads!)
    const makeSleeve = (side: "l" | "r") => {
      const geo = new THREE.CylinderGeometry(0.058, 0.072, 0.19, 16, 3, true);
      const mesh = new THREE.Mesh(geo, this.giMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      const bone = rig.bones.get(`upperarm_${side}`);
      if (bone) {
        mesh.position.set(0, 0.12, 0);
        bone.add(mesh);
      }
      return mesh;
    };
    this.sleeveCuffs = [makeSleeve("l"), makeSleeve("r")];

    // 4. Two Multi-Segment Spring-Physics Obi Belt Tails (expressive martial movement: lifts, whips sideways & trails spins!)
    const beltCfg: SpringChainConfig = {
      segments: 6,
      segLength: 0.068,
      gravity: 9.2,
      damping: 0.93,
      stiffness: 1.55,
      windScale: 5.4,
      maxStepDisp: 0.24,
    };
    this.beltChains = [new SpringChain(beltCfg), new SpringChain(beltCfg)];
    this.beltRibbons = [
      new RibbonClothMesh(6, 0.044, 0.048, this.beltMat),
      new RibbonClothMesh(6, 0.044, 0.048, this.beltMat),
    ];
    this.clothRoot.add(this.beltRibbons[0].mesh, this.beltRibbons[1].mesh);

    // 5. Four Articulated Kimono Gi Skirt Panels (front, back, left-hip, right-hip — properly wrapped around waist!)
    const skirtCfg: SpringChainConfig = {
      segments: 4,
      segLength: 0.056,
      gravity: 12.5,
      damping: 0.86,
      stiffness: 5.5,
      windScale: 1.6,
      maxStepDisp: 0.14,
    };
    for (let i = 0; i < 4; i++) {
      const ch = new SpringChain(skirtCfg);
      const rib = new RibbonClothMesh(4, 0.175, 0.215, this.giMat);
      this.skirtChains.push(ch);
      this.skirtRibbons.push(rib);
      this.clothRoot.add(rib.mesh);
    }

    // 6. Sculpted Martial-Artist Head Details (Hair, Expressive Brows, Detailed Anime-Realistic Eyes, Headband/Ponytail)
    const headBone = rig.bones.get("head");
    const browMat = new THREE.MeshStandardMaterial({ color: profile.hairColor, roughness: 0.65 });
    const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf6f3ee, roughness: 0.25 });
    const irisMat = new THREE.MeshStandardMaterial({ color: profile.eyeColor, roughness: 0.18, metalness: 0.12 });
    const pupilMat = new THREE.MeshBasicMaterial({ color: 0x0b0b0e });
    const catchlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.allMats.push(browMat, eyeWhiteMat, irisMat, pupilMat, catchlightMat);

    // Expressive eyebrows
    this.leftBrow = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.0085, 0.012), browMat);
    this.leftBrow.position.set(-0.033, 0.088, 0.098);
    this.leftBrow.rotation.z = -0.16;
    this.rightBrow = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.0085, 0.012), browMat);
    this.rightBrow.position.set(0.033, 0.088, 0.098);
    this.rightBrow.rotation.z = 0.16;
    this.headAddonGroup.add(this.leftBrow, this.rightBrow);

    // Eyes (sclera + iris + pupil + anime catchlight specular dot)
    for (const side of [-1, 1]) {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(side * 0.031, 0.072, 0.094);
      const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.0135, 10, 8), eyeWhiteMat);
      sclera.scale.set(1.18, 0.72, 0.55);
      const iris = new THREE.Mesh(new THREE.SphereGeometry(0.0082, 10, 8), irisMat);
      iris.position.set(0, 0, 0.0042);
      iris.scale.set(1.0, 1.0, 0.45);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.0044, 8, 6), pupilMat);
      pupil.position.set(0, 0, 0.0068);
      pupil.scale.set(1, 1, 0.4);
      const gleam = new THREE.Mesh(new THREE.SphereGeometry(0.0022, 6, 6), catchlightMat);
      gleam.position.set(side * 0.0025, 0.0028, 0.0082);
      eyeGroup.add(sclera, iris, pupil, gleam);
      this.headAddonGroup.add(eyeGroup);
    }

    // Subtle nose bridge & martial jawline shadow definition
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.013, 0.034, 4), this.skinMat);
    nose.position.set(0, 0.056, 0.104);
    nose.rotation.x = Math.PI * 0.44;
    this.headAddonGroup.add(nose);

    // Distinct Hair & Accessories per Character Personality
    this.buildHairAndAccessories(profile);

    if (headBone) {
      headBone.add(this.headAddonGroup);
    }

    // Dynamic hair tail (Aiko ponytail) or Hachimaki headband tail (Takeshi)
    if (profile.hairStyle === "ponytail" || profile.hairStyle === "spiky_band") {
      const tailMat =
        profile.hairStyle === "spiky_band"
          ? createGiMaterial(profile.headbandColor ?? 0xebe6dd, false)
          : this.hairMat;
      if (profile.hairStyle === "spiky_band") this.allMats.push(tailMat);
      this.hairTailChain = new SpringChain({
        segments: 5,
        segLength: 0.066,
        gravity: 9.8,
        damping: 0.91,
        stiffness: 2.0,
        windScale: 4.2,
        maxStepDisp: 0.18,
      });
      this.hairTailRibbon = new RibbonClothMesh(
        5,
        profile.hairStyle === "ponytail" ? 0.044 : 0.032,
        profile.hairStyle === "ponytail" ? 0.018 : 0.026,
        tailMat,
      );
      this.clothRoot.add(this.hairTailRibbon.mesh);
    }

    if (this.sculptMode) {
      // Sculpted 3D character meshes already contain their sculpted face, hair, collar, sleeves, kimono skirt
      // AND their own real 3D hanging Obi belt tails: hide ALL synthetic procedural overlays (including fake belt ribbons!)
      this.obiWrapGroup.visible = false;
      this.collarGroup.visible = false;
      this.headAddonGroup.visible = false;
      this.sleeveCuffs[0].visible = false;
      this.sleeveCuffs[1].visible = false;
      this.beltRibbons[0].mesh.visible = false;
      this.beltRibbons[1].mesh.visible = false;
      for (const sr of this.skirtRibbons) sr.mesh.visible = false;
      if (this.hairTailRibbon) this.hairTailRibbon.mesh.visible = false;

      // Bind real 3-bone chains rigged directly onto the sculpted 3D hanging Obi belt tails!
      const sides: ["l", "r"] = ["l", "r"];
      for (let s = 0; s < 2; s++) {
        const side = sides[s];
        const chainBones: THREE.Bone[] = [];
        const restQs: THREE.Quaternion[] = [];
        for (let k = 0; k < 3; k++) {
          const b = rig.bones.get(`sculpt_belt_${side}_${k}`);
          if (b) {
            chainBones.push(b);
            restQs.push(b.quaternion.clone());
          }
        }
        if (chainBones.length >= 2) {
          this.sculptBeltBones[s] = chainBones;
          this.sculptBeltRestQ[s] = restQs;
          const segLen = THREE.MathUtils.clamp(chainBones[1].position.length(), 0.065, 0.14);
          this.sculptBeltChains[s] = new SpringChain({
            segments: chainBones.length,
            segLength: segLen,
            gravity: 8.8,
            damping: 0.925,
            stiffness: 2.0,
            windScale: 5.8,
            maxStepDisp: 0.22,
          });
        }
      }
    }
  }

  private buildHairAndAccessories(profile: FighterVisualProfile) {
    // Tight cranial hair cap positioned cleanly above forehead so eyebrows & eyes are 100% visible!
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.094, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.48), this.hairMat);
    cap.position.set(0, 0.118, -0.016);
    cap.scale.set(0.96, 0.96, 1.04);
    cap.castShadow = true;
    this.headAddonGroup.add(cap);

    // Rear occipital hair cover (back of head only, never covering face!)
    const backHair = new THREE.Mesh(new THREE.SphereGeometry(0.092, 12, 10, Math.PI * 0.65, Math.PI * 0.70, 0.35, Math.PI * 0.55), this.hairMat);
    backHair.position.set(0, 0.098, -0.022);
    this.headAddonGroup.add(backHair);

    if (profile.hairStyle === "sosai") {
      // Masutatsu Oyama: Swept-back dignified thick martial hair above forehead
      for (let i = -2; i <= 2; i++) {
        const lock = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.030, 0.105), this.hairMat);
        lock.position.set(i * 0.028, 0.184 - Math.abs(i) * 0.008, -0.016);
        lock.rotation.set(0.24, i * 0.10, i * 0.14);
        this.headAddonGroup.add(lock);
      }
    } else if (profile.hairStyle === "cropped") {
      // Francisco Filho: Clean athletic close-cropped fade
      const topFade = new THREE.Mesh(new THREE.CylinderGeometry(0.080, 0.088, 0.036, 14), this.hairMat);
      topFade.position.set(0, 0.178, -0.014);
      this.headAddonGroup.add(topFade);
    } else if (profile.hairStyle === "iron") {
      // Hajime Kazumi: Compact disciplined Japanese buzz/crop
      const crop = new THREE.Mesh(new THREE.SphereGeometry(0.094, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.44), this.hairMat);
      crop.position.set(0, 0.122, -0.016);
      crop.scale.set(0.98, 0.92, 1.02);
      this.headAddonGroup.add(crop);
    } else if (profile.hairStyle === "spiky_band") {
      // Takeshi: Classic anime martial-artist spikes + white Hachimaki headband
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.082, 5), this.hairMat);
        spike.position.set(Math.sin(ang) * 0.056, 0.192, Math.cos(ang) * 0.056 - 0.016);
        spike.rotation.set(Math.cos(ang) * 0.5 - 0.22, 0, -Math.sin(ang) * 0.5);
        this.headAddonGroup.add(spike);
      }
      const bandMat = createGiMaterial(profile.headbandColor ?? 0xe8e2d8, false);
      this.allMats.push(bandMat);
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.012, 8, 22), bandMat);
      band.position.set(0, 0.126, -0.008);
      band.rotation.x = Math.PI * 0.5 + 0.06;
      this.headAddonGroup.add(band);
    } else if (profile.hairStyle === "ponytail") {
      // Aiko: Sleek tied-back martial bun + trailing spring ponytail
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 10), this.hairMat);
      bun.position.set(0, 0.122, -0.108);
      this.headAddonGroup.add(bun);
      const tieMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.5 });
      this.allMats.push(tieMat);
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.007, 6, 12), tieMat);
      tie.position.set(0, 0.122, -0.096);
      this.headAddonGroup.add(tie);
    }

    if (profile.facialHair === "goatee") {
      const goatee = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.022, 0.022), this.hairMat);
      goatee.position.set(0, 0.004, 0.094);
      this.headAddonGroup.add(goatee);
      const stache = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.008, 0.014), this.hairMat);
      stache.position.set(0, 0.032, 0.101);
      this.headAddonGroup.add(stache);
    }
  }

  /** Expressive facial brow emotion driven by live fighter combat/cutscene state */
  setExpression(mood: "focus" | "fierce" | "hurt" | "victory") {
    if (mood === "fierce") {
      this.leftBrow.rotation.z = -0.34;
      this.rightBrow.rotation.z = 0.34;
      this.leftBrow.position.y = 0.084;
      this.rightBrow.position.y = 0.084;
    } else if (mood === "hurt") {
      this.leftBrow.rotation.z = 0.22;
      this.rightBrow.rotation.z = -0.22;
      this.leftBrow.position.y = 0.092;
      this.rightBrow.position.y = 0.092;
    } else if (mood === "victory") {
      this.leftBrow.rotation.z = -0.06;
      this.rightBrow.rotation.z = 0.06;
      this.leftBrow.position.y = 0.091;
      this.rightBrow.position.y = 0.091;
    } else {
      this.leftBrow.rotation.z = -0.16;
      this.rightBrow.rotation.z = 0.16;
      this.leftBrow.position.y = 0.088;
      this.rightBrow.position.y = 0.088;
    }
  }

  /** Sync subtle sweat sheen on head/face skin addon */
  setSweat(level: number) {
    const s = THREE.MathUtils.clamp(level, 0, 1);
    this.skinMat.clearcoat = 0.34 + s * 0.24;
    this.skinMat.clearcoatRoughness = 0.28 - s * 0.10;
  }

  /** Sync X-ray opacity fade cleanly across cloth & accessories */
  setXRayFade(v: number) {
    const op = THREE.MathUtils.clamp(1 - v * 0.78, 0.2, 1);
    const needT = op < 0.99;
    for (const m of this.allMats) {
      m.opacity = op;
      if (m.transparent !== needT) {
        m.transparent = needT;
        m.depthWrite = !needT;
        m.needsUpdate = true;
      }
    }
  }

  /** Trigger a physical tug/burst impulse on obi belt tails & skirt (used in kimono-adjust cutscene & heavy hits!) */
  pulse(impulseX: number, impulseY: number, impulseZ: number) {
    this._wind.set(impulseX, impulseY, impulseZ);
    this.beltChains[0].addImpulse(this._wind);
    this.beltChains[1].addImpulse(this._wind);
    if (this.sculptBeltChains[0]) this.sculptBeltChains[0].addImpulse(this._wind);
    if (this.sculptBeltChains[1]) this.sculptBeltChains[1].addImpulse(this._wind);
    for (const s of this.skirtChains) s.addImpulse(this._wind);
  }

  reset() {
    this.hasPrevHands = false;
    this.hasPrevPelvis = false;
  }

  /** Per-frame real-time spring-verlet update for belt tails, kimono skirt flaps, sleeves & hair/headband */
  update(
    root: THREE.Object3D,
    P: Record<string, THREE.Vector3>,
    dt: number,
    time: number,
    windStrength = 1.0,
    turbulence = 0,
  ) {
    const pelvisBone = this.rig.bones.get("pelvis");
    if (!pelvisBone) return;

    pelvisBone.getWorldPosition(this._pelvisPos);
    pelvisBone.getWorldQuaternion(this._pelvisQuat);

    // Derive world-space forward/right/up from character root orientation (stable even during flips/kicks!)
    const yaw = root.rotation.y;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    this._fwd.set(sinY, 0, cosY).normalize();
    this._right.set(cosY, 0, -sinY).normalize();
    this._up.set(0, 1, 0);

    // Measure live body translation & torso twist velocity so belt tails lift UPWARD & whip SIDEWAYS naturally with every move!
    const safeDt = Math.max(0.004, Math.min(0.05, dt));
    let yawVel = 0;
    if (this.hasPrevPelvis) {
      this._pelvisVel.copy(this._pelvisPos).sub(this._prevPelvisPos).divideScalar(safeDt);
      if (this._pelvisVel.lengthSq() > 225) this._pelvisVel.set(0, 0, 0); // ignore teleports
      let dYaw = yaw - this.prevPelvisYaw;
      if (dYaw > Math.PI) dYaw -= Math.PI * 2;
      if (dYaw < -Math.PI) dYaw += Math.PI * 2;
      yawVel = THREE.MathUtils.clamp(dYaw / safeDt, -14, 14);
    } else {
      this._pelvisVel.set(0, 0, 0);
      this.hasPrevPelvis = true;
    }
    this._prevPelvisPos.copy(this._pelvisPos);
    this.prevPelvisYaw = yaw;

    // Detect active high-leg / limb velocity to create natural upward & sideways air-whip on the belt tails!
    const footL = P["foot_l"];
    const footR = P["foot_r"];
    const highFootY = Math.max(footL?.y ?? 0, footR?.y ?? 0);
    const kickLift = THREE.MathUtils.clamp((highFootY - 0.35) * 4.2, 0, 3.8);

    // Build live thigh & pelvis anti-clipping capsules
    const thL = P["thigh_l"] ?? this._pelvisPos;
    const cfL = P["calf_l"] ?? this._pelvisPos;
    const thR = P["thigh_r"] ?? this._pelvisPos;
    const cfR = P["calf_r"] ?? this._pelvisPos;
    this._colliders[0].a.copy(thL);
    this._colliders[0].b.copy(cfL);
    this._colliders[0].radius = this.sculptMode ? 0.118 : 0.138;
    this._colliders[1].a.copy(thR);
    this._colliders[1].b.copy(cfR);
    this._colliders[1].radius = this.sculptMode ? 0.118 : 0.138;
    this._colliders[2].a.copy(this._pelvisPos).setY(this._pelvisPos.y - 0.10);
    this._colliders[2].b.copy(this._pelvisPos).setY(this._pelvisPos.y + 0.12);
    this._colliders[2].radius = this.sculptMode ? 0.140 : 0.168;

    // Expressive dojo breeze + live body inertia + rapid chaotic Awakening energy turbulence!
    const breeze = (Math.sin(time * 2.1) * 0.72 + Math.sin(time * 4.7 + 1.2) * 0.42) * windStrength;
    const speedMag = this._pelvisVel.length();
    const inertiaLift = THREE.MathUtils.clamp(speedMag * 0.65 + kickLift + Math.abs(yawVel) * 0.45, 0, 6.2);
    // Chaotic rapid multi-frequency gusts + rising energy updraft when Awakened
    const turb = THREE.MathUtils.clamp(turbulence, 0, 1.6);
    const gustX =
      turb > 0.01
        ? (Math.sin(time * 13.7) * 1.9 + Math.cos(time * 21.3 + 0.7) * 1.3 + Math.sin(time * 7.9) * 1.1) * turb
        : 0;
    const gustY =
      turb > 0.01
        ? (2.8 + Math.sin(time * 16.4 + 1.1) * 1.6 + Math.cos(time * 23.1) * 0.9) * turb
        : 0;
    const gustZ =
      turb > 0.01
        ? (Math.cos(time * 15.1 + 2.0) * 1.8 + Math.sin(time * 19.7) * 1.2) * turb
        : 0;
    this._wind.set(
      breeze * 1.25 - this._pelvisVel.x * 1.35 + this._right.x * yawVel * 0.75 + gustX,
      Math.sin(time * 3.1) * 0.34 - this._pelvisVel.y * 0.85 + inertiaLift + gustY,
      Math.cos(time * 1.7) * 0.85 * windStrength - this._pelvisVel.z * 1.35 + this._right.z * yawVel * 0.75 + gustZ,
    );

    // ---- SCULPTED 3D MODE: Animate the REAL 3D sculpted hanging Obi belt tails via skeleton bones! ----
    if (this.sculptMode) {
      // Smooth elastic sway limits so real hanging belt tails move expressively without ever tearing adjacent kimono skirt mesh!
      const maxSwing = [0.22, 0.34, 0.46];
      for (let s = 0; s < 2; s++) {
        const bones = this.sculptBeltBones[s];
        const restQs = this.sculptBeltRestQ[s];
        const chain = this.sculptBeltChains[s];
        if (!chain || bones.length < 2) continue;

        const b0 = bones[0];
        // Live world anchor at top of hanging sculpted belt tail (moves rigidly with pelvis)
        b0.getWorldPosition(this._anchor);

        // Compute rest world hang direction (-Y of b0 in its rest orientation relative to pelvis)
        if (b0.parent) {
          b0.parent.getWorldQuaternion(this._qParentW);
        } else {
          this._qParentW.identity();
        }
        this._qRestW.copy(this._qParentW).multiply(restQs[0]).normalize();
        this._restDir.set(0, -1, 0).applyQuaternion(this._qRestW).normalize();
        // Outward forward bias so sculpted belt swings freely clear of the thighs
        this._restDir.addScaledVector(this._fwd, 0.16).normalize();

        // Distinct organic flutter per belt tail (left & right tails billow & lift independently!)
        const sideSign = s === 0 ? 1 : -1;
        const phaseWind = this._sideAxis
          .copy(this._wind)
          .addScaledVector(this._right, (Math.sin(time * 3.2 + s * 2.1) * 0.95 + sideSign * (0.45 + kickLift * 0.35)) * Math.max(0.8, windStrength));
        chain.step(this._anchor, this._restDir, dt, phaseWind, this._colliders, 0.08);

        // Orient each real sculpted belt bone smoothly along its Verlet segment (with anti-stretch angle clamp)
        for (let k = 0; k < bones.length; k++) {
          const bone = bones[k];
          const pA = chain.pos[k];
          const pB = chain.pos[k + 1];
          this._vCurDir.copy(pB).sub(pA);
          if (this._vCurDir.lengthSq() < 1e-6) continue;
          this._vCurDir.normalize();

          if (bone.parent) {
            bone.parent.updateMatrixWorld(true);
            bone.parent.getWorldQuaternion(this._qParentW);
          } else {
            this._qParentW.identity();
          }
          // World orientation if this bone were at rest
          this._qRestW.copy(this._qParentW).multiply(restQs[k]).normalize();
          this._vRestDir.set(0, -1, 0).applyQuaternion(this._qRestW).normalize();

          // Shortest-arc world rotation from rest -Y direction to live spring segment direction
          this._qDeltaW.setFromUnitVectors(this._vRestDir, this._vCurDir);

          // Clamp swing angle cleanly so sculpted mesh never stretches or kinks
          const lim = maxSwing[Math.min(k, maxSwing.length - 1)];
          const halfCos = THREE.MathUtils.clamp(Math.abs(this._qDeltaW.w), -1, 1);
          const ang = 2 * Math.acos(halfCos);
          if (ang > lim) {
            this._qDeltaW.slerp(new THREE.Quaternion(), 1 - lim / ang).normalize();
          }

          // Convert world target quaternion back to parent-local space
          this._qTargetLocal
            .copy(this._qParentW)
            .invert()
            .multiply(this._qDeltaW)
            .multiply(this._qRestW)
            .normalize();
          bone.quaternion.copy(this._qTargetLocal);
        }
        b0.updateMatrixWorld(true);
      }
      return;
    }

    this._invRoot.copy(root.matrixWorld).invert();

    // ---- 1. Update both Obi Belt Tails (left & right dangling from knot) ----
    const tailOffsets = [
      { right: -0.032, fwd: 0.132, splay: -0.22 },
      { right: 0.032, fwd: 0.132, splay: 0.22 },
    ];
    for (let i = 0; i < 2; i++) {
      const cfg = tailOffsets[i];
      this._anchor
        .copy(this._pelvisPos)
        .addScaledVector(this._fwd, cfg.fwd)
        .addScaledVector(this._right, cfg.right);
      this._anchor.y += 0.015;

      this._restDir
        .set(0, -1, 0)
        .addScaledVector(this._fwd, 0.18)
        .addScaledVector(this._right, cfg.splay)
        .normalize();

      this.beltChains[i].step(this._anchor, this._restDir, dt, this._wind, this._colliders, 0.03);
      this.beltRibbons[i].updateFromChain(this.beltChains[i], this._right, this._invRoot);
    }

    // ---- 2. Update 4 Properly Tangentially-Wrapped Kimono Gi Skirt Panels (Front, Back, Left-Hip, Right-Hip) ----
    const skirtSpecs = [
      { fwd: 0.118, right: 0, dirF: 0.24, dirR: 0, axis: "right" as const },
      { fwd: -0.112, right: 0, dirF: -0.24, dirR: 0, axis: "right" as const },
      { fwd: 0.005, right: -0.132, dirF: 0, dirR: -0.26, axis: "fwd" as const },
      { fwd: 0.005, right: 0.132, dirF: 0, dirR: 0.26, axis: "fwd" as const },
    ];
    for (let i = 0; i < 4; i++) {
      const sp = skirtSpecs[i];
      this._anchor
        .copy(this._pelvisPos)
        .addScaledVector(this._fwd, sp.fwd)
        .addScaledVector(this._right, sp.right);
      this._anchor.y -= 0.008;

      this._restDir
        .set(0, -1, 0)
        .addScaledVector(this._fwd, sp.dirF)
        .addScaledVector(this._right, sp.dirR)
        .normalize();

      this.skirtChains[i].step(this._anchor, this._restDir, dt, this._wind, this._colliders, 0.06);
      // Tangent axis around waist ensures side panels face camera flatly and NEVER turn edge-on into spikes!
      this.skirtRibbons[i].updateFromChain(
        this.skirtChains[i],
        sp.axis === "right" ? this._right : this._fwd,
        this._invRoot,
      );
    }

    // ---- 3. Dynamic Kimono Sleeve Flutter reacting to punch speed & wind ----
    if (P["hand_l"] && P["hand_r"]) {
      this._handL.copy(P["hand_l"]);
      this._handR.copy(P["hand_r"]);
      if (this.hasPrevHands && dt > 0.001) {
        const spdL = this._armVelL.copy(this._handL).sub(this._prevHandL).length() / dt;
        const spdR = this._armVelR.copy(this._handR).sub(this._prevHandR).length() / dt;
        const targetL = THREE.MathUtils.clamp(spdL * 0.055, 0, 0.24);
        const targetR = THREE.MathUtils.clamp(spdR * 0.055, 0, 0.24);
        this.sleeveFlareL = THREE.MathUtils.damp(this.sleeveFlareL, targetL, 12, dt);
        this.sleeveFlareR = THREE.MathUtils.damp(this.sleeveFlareR, targetR, 12, dt);
      }
      this._prevHandL.copy(this._handL);
      this._prevHandR.copy(this._handR);
      this.hasPrevHands = true;
    }
    const flutterL = Math.sin(time * 9.5) * 0.025 + this.sleeveFlareL;
    const flutterR = Math.sin(time * 9.5 + 1.8) * 0.025 + this.sleeveFlareR;
    this.sleeveCuffs[0].scale.set(1 + flutterL, 1, 1 + flutterL * 0.9);
    this.sleeveCuffs[1].scale.set(1 + flutterR, 1, 1 + flutterR * 0.9);
    this.sleeveCuffs[0].rotation.z = Math.sin(time * 6.2) * (0.02 + this.sleeveFlareL * 0.35);
    this.sleeveCuffs[1].rotation.z = -Math.sin(time * 6.2 + 1.1) * (0.02 + this.sleeveFlareR * 0.35);

    // ---- 4. Dynamic Ponytail / Headband Ribbon Trail ----
    if (this.hairTailChain && this.hairTailRibbon && P["head"]) {
      this._anchor.copy(P["head"]).addScaledVector(this._fwd, -0.115);
      this._anchor.y += 0.11;
      this._restDir.set(0, -0.82, 0).addScaledVector(this._fwd, -0.58).normalize();
      this._sideAxis.copy(this._right);
      this.hairTailChain.step(this._anchor, this._restDir, dt, this._wind, [], 0.35);
      this.hairTailRibbon.updateFromChain(this.hairTailChain, this._sideAxis, this._invRoot);
    }
  }
}
