// 3D Bone-Anchored Anatomical X-Ray & Procedural Fracture System.
// Anchors crisp radiographic cutaway backing discs + transparent anatomical bone plates directly to the exact bone struck
// (skull tracked to live head quaternion, ribcage, spine, humerus/forearm, femur/tibia), propagating 3D fracture cracks & bone shards!
import * as THREE from "three";
import { Character } from "./character";
import { Region } from "./match";
import skullUrl from "../assets/xray/xray_skull.png";
import ribsUrl from "../assets/xray/xray_ribs.png";
import spineUrl from "../assets/xray/xray_spine.png";
import armUrl from "../assets/xray/xray_arm.png";
import legUrl from "../assets/xray/xray_leg.png";

const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();

function loadTex(url: string) {
  const t = new THREE.TextureLoader().load(url);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Soft dark radiographic lens cutaway backing so anatomical ivory bones & crimson fracture glow read with unmistakable clarity */
const CutawayDiscMat = () =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    uniforms: {
      uOpacity: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uOpacity;
      void main(){
        vec2 d = (vUv - 0.5) * 2.0;
        float r = length(d);
        float mask = smoothstep(1.0, 0.32, r);
        float rim = smoothstep(0.95, 0.72, r) * smoothstep(0.45, 0.78, r);
        vec3 col = mix(vec3(0.03, 0.07, 0.12), vec3(0.08, 0.19, 0.28), rim);
        float a = mask * 0.78 * uOpacity;
        if (a < 0.01) discard;
        gl_FragColor = vec4(col, a);
      }
    `,
  });

const BonePlaneMat = (tex: THREE.Texture) =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: tex },
      uOpacity: { value: 0 },
      uFrac: { value: 0 },
      uHitUv: { value: new THREE.Vector2(0.5, 0.5) },
    },
    vertexShader: `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D uMap;
      uniform float uOpacity;
      uniform float uFrac;
      uniform vec2 uHitUv;
      void main(){
        vec4 t = texture2D(uMap, vUv);
        // Clean alpha-masked anatomical bones only (zero square background!)
        float lum = dot(t.rgb, vec3(0.299, 0.587, 0.114));
        float a = t.a * smoothstep(0.08, 0.26, t.a) * smoothstep(0.06, 0.22, lum);
        if (a < 0.05) discard;
        // Crisp radiographic bone shading: steel-cyan outer density -> bright ivory calcified core
        vec3 boneCol = mix(vec3(0.56, 0.80, 0.96), vec3(0.98, 0.96, 0.91), smoothstep(0.18, 0.85, lum));
        float dHit = length(vUv - uHitUv);
        // Radiating stress & crimson fracture flash right where the strike landed
        float stress = smoothstep(0.40, 0.02, dHit) * uFrac;
        float angle = atan(vUv.y - uHitUv.y, vUv.x - uHitUv.x);
        float crackRay = pow(abs(sin(angle * 7.0 + dHit * 22.0)), 14.0) * smoothstep(0.36 * uFrac + 0.03, 0.01, dHit);
        boneCol = mix(boneCol, vec3(0.95, 0.10, 0.14), stress * 0.78);
        boneCol = mix(boneCol, vec3(1.0, 0.94, 0.86), crackRay * uFrac);
        gl_FragColor = vec4(boneCol, clamp(a * 1.15, 0.0, 1.0) * uOpacity);
      }
    `,
  });

interface BoneShard { pos: THREE.Vector3; vel: THREE.Vector3; rot: THREE.Euler; angV: THREE.Vector3; life: number; max: number; sc: number; }

export class AnatomicalXRay3D {
  group = new THREE.Group();
  private cutawayMesh: THREE.Mesh;
  private cutawayMat: THREE.ShaderMaterial;
  private plates: Record<"skull" | "ribs" | "spine" | "arm" | "leg", { mesh: THREE.Mesh; mat: THREE.ShaderMaterial }>;
  private crackLines: THREE.LineSegments;
  private crackMat: THREE.LineBasicMaterial;
  private shardMesh: THREE.InstancedMesh;
  private shards: BoneShard[] = [];

  private active = false;
  private timer = 0;
  private dur = 1.2;
  private targetChar: Character | null = null;
  private region: Region = "torso";
  private boneName = "spine_03";
  private hitLocal = new THREE.Vector3();
  private hitDir = new THREE.Vector3(1, 0, 0);
  private cracked = false;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);
    const geo = new THREE.PlaneGeometry(1, 1);

    this.cutawayMat = CutawayDiscMat();
    this.cutawayMesh = new THREE.Mesh(geo, this.cutawayMat);
    this.cutawayMesh.visible = false;
    this.cutawayMesh.renderOrder = 28;
    this.cutawayMesh.frustumCulled = false;
    this.group.add(this.cutawayMesh);

    const mk = (url: string) => {
      const mat = BonePlaneMat(loadTex(url));
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 30;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return { mesh, mat };
    };
    this.plates = {
      skull: mk(skullUrl),
      ribs: mk(ribsUrl),
      spine: mk(spineUrl),
      arm: mk(armUrl),
      leg: mk(legUrl),
    };

    // Procedural branching 3D fracture lines at the exact bone impact point
    const pts: number[] = [];
    const branches = 14;
    for (let i = 0; i < branches; i++) {
      const a = (i / branches) * Math.PI * 2 + rnd(-0.18, 0.18);
      const len1 = rnd(0.045, 0.10);
      const x1 = Math.cos(a) * len1, y1 = Math.sin(a) * len1, z1 = rnd(-0.015, 0.015);
      pts.push(0, 0, 0, x1, y1, z1);
      const a2 = a + rnd(-0.55, 0.55);
      const len2 = rnd(0.035, 0.085);
      pts.push(x1, y1, z1, x1 + Math.cos(a2) * len2, y1 + Math.sin(a2) * len2, z1 + rnd(-0.015, 0.015));
    }
    const cGeo = new THREE.BufferGeometry();
    cGeo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    this.crackMat = new THREE.LineBasicMaterial({ color: 0xff2838, transparent: true, opacity: 0, depthTest: false });
    this.crackLines = new THREE.LineSegments(cGeo, this.crackMat);
    this.crackLines.visible = false;
    this.crackLines.renderOrder = 32;
    this.group.add(this.crackLines);

    // 3D Bone Splinters breaking off at fracture moment
    const sGeo = new THREE.OctahedronGeometry(0.015, 0);
    const sMat = new THREE.MeshStandardMaterial({ color: 0xf0ece2, emissive: 0x45060a, emissiveIntensity: 0.45, roughness: 0.42 });
    this.shardMesh = new THREE.InstancedMesh(sGeo, sMat, 20);
    this.shardMesh.frustumCulled = false;
    this.shardMesh.renderOrder = 31;
    this.group.add(this.shardMesh);
    for (let i = 0; i < 20; i++) {
      this.shards.push({ pos: new THREE.Vector3(0, -10, 0), vel: new THREE.Vector3(), rot: new THREE.Euler(), angV: new THREE.Vector3(), life: 0, max: 1, sc: 1 });
      _m.makeScale(0, 0, 0);
      this.shardMesh.setMatrixAt(i, _m);
    }
  }

  trigger(ch: Character, region: Region, bone: string, worldPoint: THREE.Vector3, dir: THREE.Vector3, dur: number, power: number) {
    this.clear();
    this.active = true;
    this.targetChar = ch;
    this.region = region;
    this.boneName = bone;
    this.dur = Math.max(0.95, dur);
    this.timer = this.dur;
    this.hitDir.copy(dir).normalize();
    this.cracked = false;

    const b = ch.rig.bones.get(bone) ?? ch.rig.bones.get("spine_03");
    if (b) {
      b.getWorldPosition(_pA);
      this.hitLocal.copy(worldPoint).sub(_pA).clampLength(0, 0.16);
    } else {
      this.hitLocal.set(0, 0, 0);
    }

    if (power >= 3) this.spawnBoneShards(worldPoint, dir);
  }

  private spawnBoneShards(origin: THREE.Vector3, dir: THREE.Vector3) {
    for (let i = 0; i < this.shards.length; i++) {
      const sh = this.shards[i];
      sh.pos.copy(origin).add(new THREE.Vector3(rnd(-0.04, 0.04), rnd(-0.04, 0.04), rnd(-0.04, 0.04)));
      sh.vel.copy(dir).multiplyScalar(rnd(0.9, 2.5)).add(new THREE.Vector3(rnd(-1.0, 1.0), rnd(0.25, 1.5), rnd(-0.85, 0.85)));
      sh.rot.set(rnd(0, 6), rnd(0, 6), rnd(0, 6));
      sh.angV.set(rnd(-12, 12), rnd(-12, 12), rnd(-12, 12));
      sh.max = rnd(0.55, 1.15);
      sh.life = sh.max;
      sh.sc = rnd(0.6, 1.45);
    }
  }

  clear() {
    if (this.targetChar) this.targetChar.setXRayFade(0);
    this.active = false;
    this.targetChar = null;
    this.cutawayMesh.visible = false;
    for (const p of Object.values(this.plates)) p.mesh.visible = false;
    this.crackLines.visible = false;
  }

  private alignPlateBetween(
    plate: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial },
    a: THREE.Vector3,
    b: THREE.Vector3,
    cam: THREE.Camera,
    width: number,
    heightMul: number,
    opacity: number,
    frac: number,
    hitWorld?: THREE.Vector3,
    placeCutaway = false,
  ) {
    _mid.copy(a).lerp(b, 0.5);
    _dir.copy(b).sub(a);
    const len = Math.max(0.14, _dir.length());
    _dir.normalize();
    // Face the camera while keeping bone's real anatomical axis aligned along local Y!
    const toCam = _pA.copy(cam.position).sub(_mid).normalize();
    const right = _pB.crossVectors(_dir, toCam);
    if (right.lengthSq() < 1e-4) right.set(1, 0, 0);
    else right.normalize();
    const fwd = new THREE.Vector3().crossVectors(right, _dir).normalize();
    _m.makeBasis(right, _dir, fwd);
    const h = len * heightMul;
    plate.mesh.position.copy(_mid).addScaledVector(fwd, 0.085);
    plate.mesh.quaternion.setFromRotationMatrix(_m);
    plate.mesh.scale.set(width, h, 1);
    plate.mesh.visible = true;
    plate.mat.uniforms.uOpacity.value = opacity;
    plate.mat.uniforms.uFrac.value = frac;

    if (hitWorld) {
      const rel = hitWorld.clone().sub(_mid);
      const u = THREE.MathUtils.clamp(0.5 + rel.dot(right) / Math.max(0.12, width), 0.15, 0.85);
      const v = THREE.MathUtils.clamp(0.5 + rel.dot(_dir) / Math.max(0.12, h), 0.15, 0.85);
      plate.mat.uniforms.uHitUv.value.set(u, v);
    } else {
      plate.mat.uniforms.uHitUv.value.set(0.5, 0.5);
    }

    if (placeCutaway) {
      this.cutawayMesh.position.copy(_mid).addScaledVector(fwd, 0.068);
      this.cutawayMesh.quaternion.setFromRotationMatrix(_m);
      this.cutawayMesh.scale.set(width * 1.38, h * 1.24, 1);
      this.cutawayMesh.visible = true;
      this.cutawayMat.uniforms.uOpacity.value = opacity;
    }
  }

  update(dt: number, cam: THREE.Camera) {
    let sDirty = false;
    for (let i = 0; i < this.shards.length; i++) {
      const sh = this.shards[i];
      if (sh.life <= 0) continue;
      sDirty = true;
      sh.life -= dt;
      if (sh.life <= 0) {
        _m.makeScale(0, 0, 0);
        this.shardMesh.setMatrixAt(i, _m);
        continue;
      }
      sh.vel.y -= 4.5 * dt;
      sh.pos.addScaledVector(sh.vel, dt);
      sh.rot.x += sh.angV.x * dt;
      sh.rot.y += sh.angV.y * dt;
      sh.rot.z += sh.angV.z * dt;
      _q.setFromEuler(sh.rot);
      _s.set(sh.sc * 0.5, sh.sc * 1.4, sh.sc * 0.4).multiplyScalar(Math.min(1, (sh.life / sh.max) * 2.5));
      _m.compose(sh.pos, _q, _s);
      this.shardMesh.setMatrixAt(i, _m);
    }
    if (sDirty) this.shardMesh.instanceMatrix.needsUpdate = true;

    if (!this.active || !this.targetChar) return;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.clear();
      return;
    }

    const p = 1 - this.timer / this.dur;
    const fadeIn = THREE.MathUtils.smoothstep(p, 0.0, 0.045);
    const fadeOut = 1 - THREE.MathUtils.smoothstep(p, 0.78, 1.0);
    const alpha = Math.max(0.25, fadeIn) * fadeOut;
    const frac = THREE.MathUtils.smoothstep(p, 0.03, 0.25);

    this.targetChar.setXRayFade(alpha);
    this.cutawayMesh.visible = false;
    for (const pl of Object.values(this.plates)) pl.mesh.visible = false;

    const boneObj = this.targetChar.rig.bones.get(this.boneName) ?? this.targetChar.rig.bones.get("spine_03");
    const fracWorld = boneObj ? boneObj.getWorldPosition(new THREE.Vector3()).add(this.hitLocal) : undefined;

    const P = this.targetChar.P;
    if (this.region === "head") {
      const neck = P["neck_01"], head = P["head"];
      const headBone = this.targetChar.rig.bones.get("head");
      if (headBone) {
        headBone.getWorldQuaternion(_q);
        _up.set(0, 1, 0).applyQuaternion(_q).normalize();
      } else {
        _up.set(0, 1, 0);
      }
      const chin = head.clone().addScaledVector(_up, -0.05).lerp(neck, 0.25);
      const crown = head.clone().addScaledVector(_up, 0.21);
      this.alignPlateBetween(this.plates.skull, chin, crown, cam, 0.24, 1.18, alpha * 0.98, frac, fracWorld, true);
    } else if (this.region === "torso") {
      const lowRib = P["pelvis"].clone().lerp(P["spine_02"], 0.48);
      const topRib = P["spine_03"].clone().lerp(P["neck_01"], 0.65);
      this.alignPlateBetween(this.plates.ribs, lowRib, topRib, cam, 0.36, 1.16, alpha * 0.98, frac, fracWorld, true);
      this.alignPlateBetween(this.plates.spine, P["pelvis"], P["neck_01"], cam, 0.13, 1.04, alpha * 0.62, frac, fracWorld, false);
    } else if (this.region === "armL" || this.region === "armR") {
      const s = this.region === "armL" ? "l" : "r";
      const isFore = this.boneName.includes("lower");
      const a = isFore ? P["lowerarm_" + s] : P["upperarm_" + s];
      const b = isFore ? P["hand_" + s] : P["lowerarm_" + s];
      this.alignPlateBetween(this.plates.arm, a, b, cam, 0.14, 1.18, alpha * 0.96, frac, fracWorld, true);
    } else {
      const s = this.boneName.endsWith("_l") ? "l" : "r";
      const isThigh = this.boneName.includes("thigh");
      const a = isThigh ? P["thigh_" + s] : P["calf_" + s];
      const b = isThigh ? P["calf_" + s] : P["foot_" + s];
      this.alignPlateBetween(this.plates.leg, b, a, cam, 0.17, 1.18, alpha * 0.96, frac, fracWorld, true);
    }

    if (fracWorld) {
      const toCam = _pB.copy(cam.position).sub(fracWorld).normalize();
      this.crackLines.position.copy(fracWorld).addScaledVector(toCam, 0.105);
      this.crackLines.lookAt(cam.position);
      this.crackLines.scale.setScalar(0.35 + frac * 1.15);
      this.crackLines.visible = frac > 0.05;
      this.crackMat.opacity = alpha * frac * 0.98;
      if (!this.cracked && p > 0.16) {
        this.cracked = true;
        this.spawnBoneShards(fracWorld, this.hitDir);
      }
    }
  }
}
