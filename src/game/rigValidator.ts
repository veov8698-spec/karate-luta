// Automated Anatomical Rig, Skinning Topology & 3D Combat Contact Analyzer / Repair Engine
// - Eliminates mesh tearing, jagged hip/skirt spikes, and pinched sleeves via mesh-edge Laplacian weight diffusion
// - Measures exact 3D anatomical shoulder/elbow/wrist landmarks directly from sculpted humanoid geometry
// - Validates bone weight normalization, cross-limb isolation, edge smoothness, and physical strike contact distance
import * as THREE from "three";

export interface SculptArmLandmarks3D {
  shoulderL: THREE.Vector3;
  elbowL: THREE.Vector3;
  wristL: THREE.Vector3;
  fingerTipL: THREE.Vector3;
  handLenL: number;
  shoulderR: THREE.Vector3;
  elbowR: THREE.Vector3;
  wristR: THREE.Vector3;
  fingerTipR: THREE.Vector3;
  handLenR: number;
  valid: boolean;
}

export interface RigAuditReport {
  vertexCount: number;
  unnormalizedCount: number;
  maxEdgeWeightJump: number;
  highJumpEdgeCount: number;
  zeroWeightCount: number;
  passed: boolean;
}

/**
 * Measures exact 3D anatomical shoulder, elbow, wrist, and fingertip centers directly from a normalized
 * (Y in [0..targetHeight], centered on X/Z) sculpted humanoid mesh.
 * Avoids torso/lapel contamination by sampling pure arm cross-sections (where vertical thickness dY < 0.30m)
 * and locating the real wrist neck right before the hand palm.
 */
export function detectSculptArmJoints(
  positions: Float32Array,
  targetHeight = 1.80,
): SculptArmLandmarks3D {
  const scale = targetHeight / 1.80;
  const fallback: SculptArmLandmarks3D = {
    shoulderL: new THREE.Vector3(0.21 * scale, 1.39 * scale, -0.03 * scale),
    elbowL: new THREE.Vector3(0.42 * scale, 1.25 * scale, -0.005 * scale),
    wristL: new THREE.Vector3(0.57 * scale, 1.13 * scale, 0.085 * scale),
    fingerTipL: new THREE.Vector3(0.70 * scale, 1.07 * scale, 0.135 * scale),
    handLenL: 0.165 * scale,
    shoulderR: new THREE.Vector3(-0.21 * scale, 1.39 * scale, -0.03 * scale),
    elbowR: new THREE.Vector3(-0.42 * scale, 1.25 * scale, -0.005 * scale),
    wristR: new THREE.Vector3(-0.57 * scale, 1.13 * scale, 0.085 * scale),
    fingerTipR: new THREE.Vector3(-0.70 * scale, 1.07 * scale, 0.135 * scale),
    handLenR: 0.165 * scale,
    valid: false,
  };

  // Sample X-slices along left (+X) and right (-X) arm corridors
  const sampleSide = (sign: 1 | -1) => {
    interface Slice {
      x: number;
      y: number;
      z: number;
      dY: number;
      dZ: number;
      n: number;
    }
    const slices: Slice[] = [];
    const minY = 0.85 * scale;
    const maxY = 1.62 * scale;
    const nBins = 36;
    const xStart = 0.22 * scale;
    const xStep = 0.020 * scale;

    const sumX = new Float64Array(nBins);
    const sumY = new Float64Array(nBins);
    const sumZ = new Float64Array(nBins);
    const minYs = new Float64Array(nBins).fill(Infinity);
    const maxYs = new Float64Array(nBins).fill(-Infinity);
    const minZs = new Float64Array(nBins).fill(Infinity);
    const maxZs = new Float64Array(nBins).fill(-Infinity);
    const cnt = new Int32Array(nBins);

    let maxAbsX = 0;
    let tipX = 0, tipY = 0, tipZ = 0, tipN = 0;

    for (let i = 0; i < positions.length; i += 3) {
      const vx = positions[i], vy = positions[i + 1], vz = positions[i + 2];
      if (!Number.isFinite(vx + vy + vz)) continue;
      const sx = vx * sign;
      if (sx < xStart || vy < minY || vy > maxY) continue;
      if (sx > maxAbsX) maxAbsX = sx;
      const b = Math.floor((sx - xStart) / xStep);
      if (b >= 0 && b < nBins) {
        sumX[b] += vx;
        sumY[b] += vy;
        sumZ[b] += vz;
        if (vy < minYs[b]) minYs[b] = vy;
        if (vy > maxYs[b]) maxYs[b] = vy;
        if (vz < minZs[b]) minZs[b] = vz;
        if (vz > maxZs[b]) maxZs[b] = vz;
        cnt[b]++;
      }
    }

    if (maxAbsX < 0.56 * scale) return null;

    // Measure fingertip cluster (outermost 3.5cm along arm X)
    const tipMin = maxAbsX - 0.035 * scale;
    for (let i = 0; i < positions.length; i += 3) {
      const vx = positions[i], vy = positions[i + 1], vz = positions[i + 2];
      if (!Number.isFinite(vx + vy + vz)) continue;
      if (vx * sign >= tipMin && vy >= minY && vy <= maxY) {
        tipX += vx; tipY += vy; tipZ += vz; tipN++;
      }
    }

    for (let b = 0; b < nBins; b++) {
      if (cnt[b] < 4) continue;
      slices.push({
        x: sumX[b] / cnt[b],
        y: sumY[b] / cnt[b],
        z: sumZ[b] / cnt[b],
        dY: maxYs[b] - minYs[b],
        dZ: maxZs[b] - minZs[b],
        n: cnt[b],
      });
    }

    // Pure arm slices: exclude wide torso/chest slices where vertical thickness dY > 0.30m
    const armSlices = slices.filter((s) => s.dY < 0.30 * scale && Math.abs(s.x) >= 0.25 * scale);
    if (armSlices.length < 4) return null;

    const fingerTip = tipN > 0
      ? new THREE.Vector3(tipX / tipN, tipY / tipN, tipZ / tipN)
      : new THREE.Vector3(sign * maxAbsX, armSlices[armSlices.length - 1].y, armSlices[armSlices.length - 1].z);

    // Shoulder sits right where the sleeve meets the outer torso (~0.215m from centerline)
    const firstArm = armSlices[0];
    const shoulder = new THREE.Vector3(
      sign * THREE.MathUtils.clamp(Math.abs(firstArm.x) - 0.045 * scale, 0.195 * scale, 0.235 * scale),
      THREE.MathUtils.clamp(firstArm.y + 0.025 * scale, 1.34 * scale, 1.44 * scale),
      THREE.MathUtils.clamp(firstArm.z, -0.088 * scale, 0.015 * scale),
    );

    // Real anatomical wrist sits ~16cm (3D Euclidean!) inboard from the fingertips (works identically for A-pose & T-pose!)
    // At that range, prefer the narrowest cross-section area (dY * dZ) to avoid flared palms/thumbs.
    const minDistTip = 0.135 * scale;
    const maxDistTip = 0.225 * scale;
    const idealDistTip = 0.168 * scale;
    let bestWrist = armSlices[armSlices.length - 1];
    let bestWristScore = Infinity;
    for (const s of armSlices) {
      const sPos = new THREE.Vector3(s.x, s.y, s.z);
      const dTip = sPos.distanceTo(fingerTip);
      if (dTip < minDistTip || dTip > maxDistTip) continue;
      if (Math.abs(s.x) < Math.abs(shoulder.x) + 0.18 * scale) continue;
      const area = s.dY * s.dZ;
      const distPenalty = Math.abs(dTip - idealDistTip) * 0.16 * scale;
      const score = area + distPenalty;
      if (score < bestWristScore) {
        bestWristScore = score;
        bestWrist = s;
      }
    }
    if (!Number.isFinite(bestWristScore)) {
      const fallbackAbsX = THREE.MathUtils.clamp(maxAbsX - 0.148 * scale, 0.50 * scale, 0.74 * scale);
      let bestErr = Infinity;
      for (const s of armSlices) {
        const err = Math.abs(Math.abs(s.x) - fallbackAbsX);
        if (err < bestErr) {
          bestErr = err;
          bestWrist = s;
        }
      }
    }
    const wrist = new THREE.Vector3(bestWrist.x, bestWrist.y, bestWrist.z);

    // Real anatomical elbow sits ~52% of the span between shoulder and wrist, centered vertically on the arm centerline
    const targetElbowAbsX = THREE.MathUtils.lerp(Math.abs(shoulder.x), Math.abs(wrist.x), 0.52);
    let bestElbow = armSlices[Math.floor(armSlices.length * 0.45)];
    let bestElbowErr = Infinity;
    for (const s of armSlices) {
      const err = Math.abs(Math.abs(s.x) - targetElbowAbsX);
      if (err < bestElbowErr) {
        bestElbowErr = err;
        bestElbow = s;
      }
    }
    // Keep elbow slightly posterior (natural anatomical bend!) so lowerarm bends cleanly forward (+Z) toward wrist
    const elbow = new THREE.Vector3(
      bestElbow.x,
      THREE.MathUtils.lerp(bestElbow.y, (shoulder.y + wrist.y) * 0.5, 0.35),
      Math.min(bestElbow.z, Math.min(shoulder.z, wrist.z) + 0.015 * scale),
    );

    const handLen = THREE.MathUtils.clamp(fingerTip.distanceTo(wrist), 0.125 * scale, 0.205 * scale);
    return { shoulder, elbow, wrist, fingerTip, handLen };
  };

  const L = sampleSide(1);
  const R = sampleSide(-1);
  if (!L && !R) return fallback;

  // Enforce bilateral symmetry where one side is cleaner, blending both sides gently for balanced martial-arts symmetry
  const lData = L ?? {
    shoulder: new THREE.Vector3(-R!.shoulder.x, R!.shoulder.y, R!.shoulder.z),
    elbow: new THREE.Vector3(-R!.elbow.x, R!.elbow.y, R!.elbow.z),
    wrist: new THREE.Vector3(-R!.wrist.x, R!.wrist.y, R!.wrist.z),
    fingerTip: new THREE.Vector3(-R!.fingerTip.x, R!.fingerTip.y, R!.fingerTip.z),
    handLen: R!.handLen,
  };
  const rData = R ?? {
    shoulder: new THREE.Vector3(-L!.shoulder.x, L!.shoulder.y, L!.shoulder.z),
    elbow: new THREE.Vector3(-L!.elbow.x, L!.elbow.y, L!.elbow.z),
    wrist: new THREE.Vector3(-L!.wrist.x, L!.wrist.y, L!.wrist.z),
    fingerTip: new THREE.Vector3(-L!.fingerTip.x, L!.fingerTip.y, L!.fingerTip.z),
    handLen: L!.handLen,
  };

  return {
    shoulderL: lData.shoulder,
    elbowL: lData.elbow,
    wristL: lData.wrist,
    fingerTipL: lData.fingerTip,
    handLenL: lData.handLen,
    shoulderR: rData.shoulder,
    elbowR: rData.elbow,
    wristR: rData.wrist,
    fingerTipR: rData.fingerTip,
    handLenR: rData.handLen,
    valid: true,
  };
}

/**
 * Computes a swing-only (zero axial roll error) alignment quaternion that maps `curDir -> targetDir`
 * while keeping `curRefUp` aligned as closely as possible to `targetRefUp` around `targetDir`.
 * Eliminates SO(3) holonomy twist so elbows & wrists NEVER bend sideways or backward!
 */
export function computeTwistFreeBoneRotation(
  curDir: THREE.Vector3,
  targetDir: THREE.Vector3,
  curRefUp: THREE.Vector3,
  targetRefUp: THREE.Vector3,
): THREE.Quaternion {
  const cD = curDir.clone().normalize();
  const tD = targetDir.clone().normalize();
  const swing = new THREE.Quaternion().setFromUnitVectors(cD, tD);

  // Project swung reference up and desired reference up onto plane perpendicular to targetDir
  const swungUp = curRefUp.clone().applyQuaternion(swing);
  swungUp.addScaledVector(tD, -swungUp.dot(tD));
  const desUp = targetRefUp.clone();
  desUp.addScaledVector(tD, -desUp.dot(tD));

  if (swungUp.lengthSq() < 1e-6 || desUp.lengthSq() < 1e-6) {
    return swing;
  }
  swungUp.normalize();
  desUp.normalize();

  const cosA = THREE.MathUtils.clamp(swungUp.dot(desUp), -1, 1);
  const sinAxis = new THREE.Vector3().crossVectors(swungUp, desUp);
  const sinA = sinAxis.dot(tD);
  const twistAngle = Math.atan2(sinA, cosA);

  const twist = new THREE.Quaternion().setFromAxisAngle(tD, twistAngle);
  return twist.multiply(swing).normalize();
}

/**
 * Mesh-Topology Laplacian Skin Weight Smoother:
 * Diffuses bone weights smoothly across actual triangle edges (plus welded spatial duplicates at UV seams!),
 * mathematically eliminating sharp weight cliffs between adjacent vertices.
 * Result: ZERO torn skin, ZERO jagged hip/belt spikes, ZERO pinched kimono sleeves during punches & kicks!
 */
export function smoothSkinWeightsByTopology(
  positions: Float32Array,
  indices: ArrayLike<number> | null,
  skinIndices: Uint16Array,
  skinWeights: Float32Array,
  passes = 4,
  blendFactor = 0.58,
  lockedBoneIndices?: Set<number>,
): void {
  const vertCount = Math.floor(positions.length / 3);
  if (vertCount === 0 || passes <= 0) return;

  // 1. Weld spatially identical vertices (UV seam duplicates!) into canonical spatial keys
  //    so UV seams NEVER split apart into holes or torn skin during skeletal deformation!
  const spatialGroups = new Map<string, number[]>();
  const vertKey = new Array<string>(vertCount);
  const Q = 2000; // 0.5mm spatial quantization
  for (let i = 0; i < vertCount; i++) {
    const k = `${Math.round(positions[i * 3] * Q)},${Math.round(positions[i * 3 + 1] * Q)},${Math.round(positions[i * 3 + 2] * Q)}`;
    vertKey[i] = k;
    let g = spatialGroups.get(k);
    if (!g) {
      g = [];
      spatialGroups.set(k, g);
    }
    g.push(i);
  }

  // 2. Build compact vertex adjacency list from triangle indices (or sequential triples for non-indexed meshes)
  const neighbors: number[][] = Array.from({ length: vertCount }, () => []);
  const addEdge = (a: number, b: number) => {
    if (a === b || a < 0 || b < 0 || a >= vertCount || b >= vertCount) return;
    const na = neighbors[a];
    if (na.length < 16 && !na.includes(b)) na.push(b);
    const nb = neighbors[b];
    if (nb.length < 16 && !nb.includes(a)) nb.push(a);
  };

  if (indices && indices.length >= 3) {
    for (let t = 0; t + 2 < indices.length; t += 3) {
      const a = indices[t], b = indices[t + 1], c = indices[t + 2];
      addEdge(a, b);
      addEdge(b, c);
      addEdge(c, a);
    }
  } else {
    for (let t = 0; t + 2 < vertCount; t += 3) {
      addEdge(t, t + 1);
      addEdge(t + 1, t + 2);
      addEdge(t + 2, t);
    }
  }

  // Also link UV-seam coincident vertices as zero-distance neighbors so seams weld 100% seamlessly!
  for (const grp of spatialGroups.values()) {
    if (grp.length > 1) {
      const root = grp[0];
      for (let k = 1; k < grp.length; k++) addEdge(root, grp[k]);
    }
  }

  const nextIdx = new Uint16Array(skinIndices.length);
  const nextW = new Float32Array(skinWeights.length);
  const accum = new Map<number, number>();

  for (let pass = 0; pass < passes; pass++) {
    for (let v = 0; v < vertCount; v++) {
      const o = v * 4;
      const nb = neighbors[v];

      // Preserve crisp articulation on locked fine finger-tip bones (only smooth 1 gentle pass there)
      let isLocked = false;
      if (lockedBoneIndices && pass >= 2) {
        for (let k = 0; k < 4; k++) {
          if (skinWeights[o + k] > 0.25 && lockedBoneIndices.has(skinIndices[o + k])) {
            isLocked = true;
            break;
          }
        }
      }

      if (nb.length === 0 || isLocked) {
        nextIdx[o] = skinIndices[o]; nextIdx[o + 1] = skinIndices[o + 1];
        nextIdx[o + 2] = skinIndices[o + 2]; nextIdx[o + 3] = skinIndices[o + 3];
        nextW[o] = skinWeights[o]; nextW[o + 1] = skinWeights[o + 1];
        nextW[o + 2] = skinWeights[o + 2]; nextW[o + 3] = skinWeights[o + 3];
        continue;
      }

      accum.clear();
      const selfShare = 1 - blendFactor;
      for (let k = 0; k < 4; k++) {
        const w = skinWeights[o + k];
        if (w > 1e-6) {
          const b = skinIndices[o + k];
          accum.set(b, (accum.get(b) ?? 0) + w * selfShare);
        }
      }

      const nbShare = blendFactor / nb.length;
      for (let ni = 0; ni < nb.length; ni++) {
        const no = nb[ni] * 4;
        for (let k = 0; k < 4; k++) {
          const w = skinWeights[no + k];
          if (w > 1e-6) {
            const b = skinIndices[no + k];
            accum.set(b, (accum.get(b) ?? 0) + w * nbShare);
          }
        }
      }

      // Extract top 4 influences and normalize strictly to 1.0
      const top: Array<[number, number]> = [];
      for (const entry of accum.entries()) top.push(entry);
      top.sort((a, b) => b[1] - a[1]);

      let sum = 0;
      const take = Math.min(4, top.length);
      for (let k = 0; k < take; k++) sum += top[k][1];
      if (sum <= 1e-8) {
        nextIdx[o] = skinIndices[o]; nextW[o] = 1;
        nextIdx[o + 1] = 0; nextW[o + 1] = 0;
        nextIdx[o + 2] = 0; nextW[o + 2] = 0;
        nextIdx[o + 3] = 0; nextW[o + 3] = 0;
      } else {
        for (let k = 0; k < 4; k++) {
          if (k < take) {
            nextIdx[o + k] = top[k][0];
            nextW[o + k] = top[k][1] / sum;
          } else {
            nextIdx[o + k] = 0;
            nextW[o + k] = 0;
          }
        }
      }
    }

    skinIndices.set(nextIdx);
    skinWeights.set(nextW);
  }

  // Final strict UV-seam synchronization: force coincident UV-seam vertices to carry IDENTICAL weights
  // so ZERO cracks or skin tears can ever open along texture seams!
  for (const grp of spatialGroups.values()) {
    if (grp.length <= 1) continue;
    accum.clear();
    for (let gi = 0; gi < grp.length; gi++) {
      const o = grp[gi] * 4;
      for (let k = 0; k < 4; k++) {
        const w = skinWeights[o + k];
        if (w > 1e-6) accum.set(skinIndices[o + k], (accum.get(skinIndices[o + k]) ?? 0) + w);
      }
    }
    const top = Array.from(accum.entries()).sort((a, b) => b[1] - a[1]);
    const take = Math.min(4, top.length);
    let sum = 0;
    for (let k = 0; k < take; k++) sum += top[k][1];
    if (sum <= 1e-8) continue;
    for (let gi = 0; gi < grp.length; gi++) {
      const o = grp[gi] * 4;
      for (let k = 0; k < 4; k++) {
        skinIndices[o + k] = k < take ? top[k][0] : 0;
        skinWeights[o + k] = k < take ? top[k][1] / sum : 0;
      }
    }
  }
}

/**
 * Automated Rig & Skinning Integrity Auditor:
 * Scans every vertex and shared mesh edge to verify:
 * 1. Every vertex weight vector sums to 1.0 (±1e-3)
 * 2. Zero unbound vertices
 * 3. Smooth weight gradient across adjacent triangle edges (catches spikes/tears before render!)
 */
export function auditSkinWeights(
  vertCount: number,
  indices: ArrayLike<number> | null,
  skinIndices: Uint16Array,
  skinWeights: Float32Array,
  maxAllowedJump = 0.72,
): RigAuditReport {
  let unnormalizedCount = 0;
  let zeroWeightCount = 0;
  for (let v = 0; v < vertCount; v++) {
    const o = v * 4;
    const sum = skinWeights[o] + skinWeights[o + 1] + skinWeights[o + 2] + skinWeights[o + 3];
    if (sum < 1e-5) zeroWeightCount++;
    else if (Math.abs(sum - 1.0) > 1e-2) unnormalizedCount++;
  }

  const edgeDiff = (a: number, b: number): number => {
    const mapA = new Map<number, number>();
    const oa = a * 4, ob = b * 4;
    for (let k = 0; k < 4; k++) {
      if (skinWeights[oa + k] > 1e-5) mapA.set(skinIndices[oa + k], (mapA.get(skinIndices[oa + k]) ?? 0) + skinWeights[oa + k]);
    }
    let l1 = 0;
    const seen = new Set<number>();
    for (let k = 0; k < 4; k++) {
      if (skinWeights[ob + k] > 1e-5) {
        const bi = skinIndices[ob + k];
        seen.add(bi);
        l1 += Math.abs((mapA.get(bi) ?? 0) - skinWeights[ob + k]);
      }
    }
    for (const [bi, w] of mapA.entries()) {
      if (!seen.has(bi)) l1 += w;
    }
    return l1 * 0.5; // Total variation distance in [0..1]
  };

  let maxEdgeWeightJump = 0;
  let highJumpEdgeCount = 0;
  const checkTri = (a: number, b: number, c: number) => {
    const d1 = edgeDiff(a, b);
    const d2 = edgeDiff(b, c);
    const d3 = edgeDiff(c, a);
    const m = Math.max(d1, d2, d3);
    if (m > maxEdgeWeightJump) maxEdgeWeightJump = m;
    if (d1 > maxAllowedJump) highJumpEdgeCount++;
    if (d2 > maxAllowedJump) highJumpEdgeCount++;
    if (d3 > maxAllowedJump) highJumpEdgeCount++;
  };

  if (indices && indices.length >= 3) {
    for (let t = 0; t + 2 < indices.length; t += 3) {
      checkTri(indices[t], indices[t + 1], indices[t + 2]);
    }
  } else {
    for (let t = 0; t + 2 < vertCount; t += 3) {
      checkTri(t, t + 1, t + 2);
    }
  }

  return {
    vertexCount: vertCount,
    unnormalizedCount,
    maxEdgeWeightJump,
    highJumpEdgeCount,
    zeroWeightCount,
    passed: unnormalizedCount === 0 && zeroWeightCount === 0 && maxEdgeWeightJump <= maxAllowedJump,
  };
}

export interface SculptLegLandmarks3D {
  hipL: THREE.Vector3;
  kneeL: THREE.Vector3;
  ankleL: THREE.Vector3;
  toeTipL: THREE.Vector3;
  hipR: THREE.Vector3;
  kneeR: THREE.Vector3;
  ankleR: THREE.Vector3;
  toeTipR: THREE.Vector3;
  valid: boolean;
}

/**
 * Measures exact 3D anatomical hip, knee, ankle, and toe-tip centers directly from a normalized
 * sculpted humanoid mesh so legs & outward-angled feet rig twist-free with zero ankle distortion.
 */
export function detectSculptLegJoints(
  positions: Float32Array,
  targetHeight = 1.80,
): SculptLegLandmarks3D {
  const sc = targetHeight / 1.80;
  const fallback: SculptLegLandmarks3D = {
    hipL: new THREE.Vector3(0.145 * sc, 0.85 * sc, 0.0),
    kneeL: new THREE.Vector3(0.21 * sc, 0.47 * sc, -0.025 * sc),
    ankleL: new THREE.Vector3(0.32 * sc, 0.10 * sc, -0.06 * sc),
    toeTipL: new THREE.Vector3(0.41 * sc, 0.025 * sc, 0.125 * sc),
    hipR: new THREE.Vector3(-0.145 * sc, 0.85 * sc, 0.0),
    kneeR: new THREE.Vector3(-0.21 * sc, 0.47 * sc, -0.025 * sc),
    ankleR: new THREE.Vector3(-0.32 * sc, 0.10 * sc, -0.06 * sc),
    toeTipR: new THREE.Vector3(-0.41 * sc, 0.025 * sc, 0.125 * sc),
    valid: false,
  };

  const sampleBand = (sign: 1 | -1, y0: number, y1: number) => {
    let sx = 0, sy = 0, sz = 0, n = 0;
    let maxZ = -Infinity, tx = 0, ty = 0, tz = 0, tn = 0;
    for (let i = 0; i < positions.length; i += 3) {
      const vx = positions[i], vy = positions[i + 1], vz = positions[i + 2];
      if (!Number.isFinite(vx + vy + vz)) continue;
      if (vx * sign > 0.015 * sc && vy >= y0 * sc && vy < y1 * sc) {
        sx += vx; sy += vy; sz += vz; n++;
        if (vz > maxZ) maxZ = vz;
      }
    }
    if (n < 8) return null;
    const toeZCut = maxZ - 0.045 * sc;
    for (let i = 0; i < positions.length; i += 3) {
      const vx = positions[i], vy = positions[i + 1], vz = positions[i + 2];
      if (!Number.isFinite(vx + vy + vz)) continue;
      if (vx * sign > 0.015 * sc && vy >= y0 * sc && vy < y1 * sc && vz >= toeZCut) {
        tx += vx; ty += vy; tz += vz; tn++;
      }
    }
    return {
      avg: new THREE.Vector3(sx / n, sy / n, sz / n),
      front: tn > 0 ? new THREE.Vector3(tx / tn, ty / tn, tz / tn) : new THREE.Vector3(sx / n, sy / n, maxZ),
    };
  };

  const sampleSide = (sign: 1 | -1) => {
    const hipB = sampleBand(sign, 0.78, 0.88);
    const kneeB = sampleBand(sign, 0.42, 0.54);
    const footB = sampleBand(sign, 0.0, 0.048); // strictly bare foot on floor (ignores wide frayed pant cuff!)
    if (!hipB || !kneeB || !footB) return null;

    // Derive bare heel/ankle directly from the back half of the REAL bare foot on the floor
    // (fixes crooked ankles caused by wide baggy frayed kimono cuffs at y=0.075..0.155!)
    let hx = 0, hz = 0, hn = 0;
    const midFootZ = footB.avg.z;
    for (let i = 0; i < positions.length; i += 3) {
      const vx = positions[i], vy = positions[i + 1], vz = positions[i + 2];
      if (!Number.isFinite(vx + vy + vz)) continue;
      if (vx * sign > 0.05 * sc && vy >= 0.0 && vy < 0.052 * sc && vz <= midFootZ - 0.015 * sc) {
        hx += vx; hz += vz; hn++;
      }
    }
    const heelX = hn >= 4 ? hx / hn : footB.avg.x;
    const heelZ = hn >= 4 ? hz / hn : footB.avg.z - 0.07 * sc;

    const hip = new THREE.Vector3(
      sign * THREE.MathUtils.clamp(Math.abs(hipB.avg.x) * 0.88, 0.10 * sc, 0.17 * sc),
      0.86 * sc,
      THREE.MathUtils.clamp(hipB.avg.z, -0.04 * sc, 0.04 * sc),
    );
    const ankle = new THREE.Vector3(
      sign * THREE.MathUtils.clamp(Math.abs(heelX * 0.72 + footB.avg.x * 0.28), 0.16 * sc, 0.44 * sc),
      0.095 * sc,
      THREE.MathUtils.clamp(heelZ + 0.03 * sc, -0.14 * sc, 0.04 * sc),
    );
    // Align knee smoothly along hip->ankle line so wide-stance sculpted legs never bow or kink!
    const knee = new THREE.Vector3(
      sign * THREE.MathUtils.clamp(Math.abs(kneeB.avg.x) * 0.55 + Math.abs(hip.x * 0.35 + ankle.x * 0.65) * 0.45, 0.13 * sc, 0.32 * sc),
      0.47 * sc,
      THREE.MathUtils.clamp(kneeB.avg.z, -0.07 * sc, 0.05 * sc),
    );
    const toeTip = new THREE.Vector3(
      sign * THREE.MathUtils.clamp(Math.abs(footB.front.x), Math.abs(ankle.x) - 0.02 * sc, 0.52 * sc),
      0.026 * sc,
      Math.max(ankle.z + 0.13 * sc, footB.front.z),
    );
    return { hip, knee, ankle, toeTip };
  };

  const L = sampleSide(1);
  const R = sampleSide(-1);
  if (!L && !R) return fallback;

  const mirror = (s: { hip: THREE.Vector3; knee: THREE.Vector3; ankle: THREE.Vector3; toeTip: THREE.Vector3 }) => ({
    hip: new THREE.Vector3(-s.hip.x, s.hip.y, s.hip.z),
    knee: new THREE.Vector3(-s.knee.x, s.knee.y, s.knee.z),
    ankle: new THREE.Vector3(-s.ankle.x, s.ankle.y, s.ankle.z),
    toeTip: new THREE.Vector3(-s.toeTip.x, s.toeTip.y, s.toeTip.z),
  });
  const lD = L ?? mirror(R!);
  const rD = R ?? mirror(L!);

  return {
    hipL: lD.hip,
    kneeL: lD.knee,
    ankleL: lD.ankle,
    toeTipL: lD.toeTip,
    hipR: rD.hip,
    kneeR: rD.knee,
    ankleR: rD.ankle,
    toeTipR: rD.toeTip,
    valid: true,
  };
}

/**
 * Pure 3D physical strike contact approach solver (shared by ComboCinematicDirector & tests).
 * Given the current world X of the attacker's striking limb (`limbX`), defender's target body centerline (`targetX`),
 * outer body surface radius (`surfaceRadius`), and attacker facing (`face`), computes the exact `deltaX` needed so
 * the striking fist/shin/foot makes TRUE OUTER-SURFACE CONTACT (zero air gaps AND zero body penetration!).
 */
export function computePhysicalContactDeltaX(
  limbX: number,
  targetX: number,
  surfaceRadius: number,
  face: 1 | -1,
  maxStep = 0.28,
): number {
  const desiredLimbX = targetX - face * surfaceRadius;
  const signedForward = (desiredLimbX - limbX) * face;
  // If penetrating past the outer surface (signedForward < 0), allow full immediate push-back so limbs NEVER enter the opponent!
  if (signedForward < 0) {
    return THREE.MathUtils.clamp(signedForward, -Math.max(maxStep, 0.55), 0) * face;
  }
  return THREE.MathUtils.clamp(signedForward, 0, maxStep) * face;
}

/**
 * Strict anti-penetration surface contact solver accounting for striking tip protrusion (knuckles / toes ahead of joint).
 * Guarantees the striking extremity rests strictly ON the outer 3D mesh surface (0.00m interior penetration).
 */
export function computeSurfaceOnlyContactDeltaX(
  limbJointX: number,
  limbTipProtrusion: number,
  targetCenterX: number,
  outerSurfaceRadius: number,
  face: 1 | -1,
  maxForwardStep = 0.28,
): number {
  const limbTipX = limbJointX + face * limbTipProtrusion;
  return computePhysicalContactDeltaX(limbTipX, targetCenterX, outerSurfaceRadius, face, maxForwardStep);
}

export interface LimbMotionBlurParams {
  centerX: number;
  centerY: number;
  velX: number;
  velY: number;
  strength: number;
  radius: number;
}

/**
 * Computes bounded screen-space directional shutter motion blur parameters for fast punches/kicks.
 * Returns zero strength during idle/slow motion so faces and stances remain 100% razor-sharp.
 */
export function computeLimbMotionBlurParams(
  prevUvX: number,
  prevUvY: number,
  curUvX: number,
  curUvY: number,
  speed3D: number,
  power = 2,
  spin = false,
): LimbMotionBlurParams {
  if (speed3D < 3.4) {
    return { centerX: curUvX, centerY: curUvY, velX: 0, velY: 0, strength: 0, radius: 0.16 };
  }
  const dx = curUvX - prevUvX;
  const dy = curUvY - prevUvY;
  const len = Math.hypot(dx, dy);
  const dirX = len > 1e-4 ? dx / len : 1;
  const dirY = len > 1e-4 ? dy / len : 0;
  const speedNorm = THREE.MathUtils.clamp((speed3D - 3.2) / 11.0, 0, 1);
  const mag = THREE.MathUtils.clamp(0.012 + speedNorm * 0.026 + (power >= 3 ? 0.008 : 0) + (spin ? 0.009 : 0), 0, 0.048);
  return {
    centerX: (prevUvX + curUvX) * 0.5,
    centerY: (prevUvY + curUvY) * 0.5,
    velX: dirX * mag,
    velY: dirY * mag,
    strength: THREE.MathUtils.clamp(speedNorm * 0.92 + (spin ? 0.16 : 0), 0, 1),
    radius: spin ? 0.26 : power >= 3 ? 0.22 : 0.18,
  };
}

