// PBR Material Library + Anime Cinematic Ink & Cross-Hatching Shader Extension
// - Separate physically-based materials for Skin (with subtle moist sweat sheen), Heavy Cotton Karate Gi, Stitched Obi Belt, and Hair
// - Zero-404 procedural CanvasTextures (proper sRGB albedo vs Linear normal/roughness maps)
// - Selective anime martial-arts ink contour & shadow cross-hatching (hachuras) via onBeforeCompile preserving full 3D PBR depth
import * as THREE from "three";

export interface AnimeShaderOptions {
  inkStrength: number;      // 0..1 selective silhouette ink accent
  hatchStrength: number;    // 0..1 diagonal shadow-band cross-hatching (hachuras)
  hatchScale: number;       // screen-space hatch frequency
  shadowLift: number;       // lifts deepest shadows so characters never look pitch black
  rimBoost: number;         // crisp warm golden-ivory anime edge rim highlight
  coolRimBoost: number;     // crisp SF6-style cool cobalt/sapphire counter-edge rim highlight
  kimonoWeave: number;      // 0..1 coarse Japanese sashiko/cotton canvas roughness & tactile weave on gi fabric
}

const DEFAULT_ANIME: AnimeShaderOptions = {
  inkStrength: 0.0,
  hatchStrength: 0.0,
  hatchScale: 0.64,
  shadowLift: 0.035,
  rimBoost: 0.16,
  coolRimBoost: 0.14,
  kimonoWeave: 0.0,
};

/**
 * Enhances MeshStandardMaterial / MeshPhysicalMaterial for serious Tekken 7/8-grade PBR realism:
 * - Preserves full physically-based lighting, normal maps, soft skin sweat clearcoat, and vertex color stains
 * - Optionally adds coarse heavy cotton Kyokushin sashiko weave & matte roughness selectively on gi/belt fabric
 * - Adds subtle, realistic studio-photography Fresnel edge separation (ZERO cartoon black outlines, ZERO manga hatching!)
 * - Lifts only the deepest crushed blacks so facial features and heavy gi folds stay sharp and lifelike
 */
export function applyAnimeInkShader(
  material: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  opts: Partial<AnimeShaderOptions> = {},
) {
  const cfg = {
    ...DEFAULT_ANIME,
    ...opts,
    // Enforce serious photorealistic PBR look: zero cartoon outlines or manga cross-hatching
    inkStrength: 0.0,
    hatchStrength: 0.0,
    rimBoost: Math.min(0.22, (opts.rimBoost ?? DEFAULT_ANIME.rimBoost) * 0.42),
    coolRimBoost: Math.min(0.18, (opts.coolRimBoost ?? DEFAULT_ANIME.coolRimBoost) * 0.38),
  };
  material.customProgramCacheKey = () =>
    `tekken_pbr_v5_${cfg.rimBoost.toFixed(2)}_${cfg.coolRimBoost.toFixed(2)}_${cfg.kimonoWeave.toFixed(2)}`;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uShadowLift = { value: cfg.shadowLift };
    shader.uniforms.uRimBoost = { value: cfg.rimBoost };
    shader.uniforms.uCoolRimBoost = { value: cfg.coolRimBoost };
    shader.uniforms.uKimonoWeave = { value: cfg.kimonoWeave };
    material.userData.animeShader = shader;

    shader.fragmentShader =
      `
      uniform float uShadowLift;
      uniform float uRimBoost;
      uniform float uCoolRimBoost;
      uniform float uKimonoWeave;
      ` + shader.fragmentShader;

    if (cfg.kimonoWeave > 0.01) {
      // Selective tactile heavy cotton weave albedo micro-grain + coarse roughness on white gi & black obi (keeps skin smooth!)
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <map_fragment>",
        `
        #include <map_fragment>
        float _giClothMask = 0.0;
        float _giWeaveRelief = 0.0;
        #ifdef USE_MAP
        {
          float _maxC = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
          float _minC = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
          float _sat = _maxC - _minC;
          float _lum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          // White/off-white heavy cotton kimono OR matte dark black belt (exclude saturated warm skin)
          float _whiteGi = smoothstep(0.32, 0.52, _lum) * (1.0 - smoothstep(0.11, 0.22, _sat));
          float _blackBelt = (1.0 - smoothstep(0.08, 0.19, _maxC)) * (1.0 - smoothstep(0.08, 0.16, _sat));
          _giClothMask = clamp(_whiteGi + _blackBelt * 0.85, 0.0, 1.0);

          // Authentic high-frequency Japanese sashiko / heavy cotton canvas warp-weft & diamond rice-grain weave
          vec2 _wuv = vMapUv * 310.0;
          float _warp = sin(_wuv.x * 6.28318);
          float _weft = sin(_wuv.y * 6.28318);
          float _twill = sin((_wuv.x + _wuv.y) * 4.4428) * 0.5 + sin((_wuv.x - _wuv.y) * 4.4428) * 0.5;
          float _slub = sin(_wuv.x * 0.73 + sin(_wuv.y * 0.41) * 1.6) * 0.5;
          _giWeaveRelief = (_warp * _weft * 0.55 + _twill * 0.30 + _slub * 0.15);

          // Subtle cotton fiber crevice contrast so the heavy woven fabric reads clearly even in mid-shots
          float _grainMul = 1.0 + _giWeaveRelief * 0.095 * uKimonoWeave * _giClothMask;
          diffuseColor.rgb *= _grainMul;
        }
        #endif
        `,
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <roughnessmap_fragment>",
        `
        #include <roughnessmap_fragment>
        #ifdef USE_MAP
        {
          // Make kimono cotton & obi belt noticeably coarser & drier (roughness 0.90..0.98) while skin stays natural
          float _coarseRough = clamp(0.92 + _giWeaveRelief * 0.06, 0.86, 0.99);
          roughnessFactor = mix(roughnessFactor, _coarseRough, _giClothMask * uKimonoWeave);
        }
        #endif
        `,
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <normal_fragment_maps>",
        `
        #include <normal_fragment_maps>
        #ifdef USE_MAP
        {
          // Screen-space micro-bump perturbation for crisp tactile cotton grain under directional studio light
          float _wAmt = _giClothMask * uKimonoWeave * 0.34;
          if (_wAmt > 0.005) {
            vec3 _dPosX = dFdx(vViewPosition);
            vec3 _dPosY = dFdy(vViewPosition);
            float _dW_x = dFdx(_giWeaveRelief);
            float _dW_y = dFdy(_giWeaveRelief);
            vec3 _r1 = cross(_dPosY, normal);
            vec3 _r2 = cross(normal, _dPosX);
            float _det = dot(_dPosX, _r1);
            if (abs(_det) > 1e-8) {
              vec3 _surfGrad = sign(_det) * (_dW_x * _r1 + _dW_y * _r2);
              normal = normalize(abs(_det) * normal - _wAmt * _surfGrad);
            }
          }
        }
        #endif
        `,
      );
    }

    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <dithering_fragment>",
      `
      {
        // Serious Photorealistic Tekken PBR Film Finish (ZERO black outlines, ZERO manga hatching!)
        vec3 baseCol = gl_FragColor.rgb;
        float lum = dot(baseCol, vec3(0.2126, 0.7152, 0.0722));

        // 1. Subtle studio contrast sculpting & gentle deep-shadow lift (keeps skin and fabric rich and grounded)
        float midStep = smoothstep(0.10, 0.46, lum);
        baseCol = mix(baseCol * vec3(0.95, 0.96, 1.01), baseCol * vec3(1.015, 1.005, 0.99), midStep);
        baseCol = max(baseCol, baseCol * 0.96 + vec3(uShadowLift * 0.24, uShadowLift * 0.24, uShadowLift * 0.25));

        // 2. Natural Physical Fresnel Studio Rim Highlight (realistic backlight grazing off muscles & cotton shoulders)
        vec3 nView = normalize(vNormal);
        vec3 vDir = normalize(vViewPosition);
        float ndotv = clamp(abs(dot(nView, vDir)), 0.0, 1.0);
        float fresnel = pow(1.0 - ndotv, 3.6);
        float headroom = clamp(1.0 - lum * 0.72, 0.14, 1.0);

        float keyRimDir = smoothstep(-0.10, 0.65, nView.y * 0.72 - nView.x * 0.45);
        vec3 studioWarmRim = vec3(0.96, 0.92, 0.86);
        baseCol += studioWarmRim * fresnel * keyRimDir * headroom * uRimBoost;

        float fillRimDir = smoothstep(-0.08, 0.68, nView.x * 0.72 + nView.y * 0.22);
        vec3 studioCoolRim = vec3(0.72, 0.80, 0.92);
        baseCol += studioCoolRim * fresnel * fillRimDir * headroom * uCoolRimBoost;

        gl_FragColor.rgb = baseCol;
      }
      #include <dithering_fragment>
      `,
    );
  };
}

// ---------------------------------------------------------------- Procedural PBR Texture Generators (Zero 404s!)

let cachedMaps: {
  skinNormal: THREE.CanvasTexture;
  skinRoughness: THREE.CanvasTexture;
  giDiffuse: THREE.CanvasTexture;
  giNormal: THREE.CanvasTexture;
  giRoughness: THREE.CanvasTexture;
  beltNormal: THREE.CanvasTexture;
  beltRoughness: THREE.CanvasTexture;
  hairNormal: THREE.CanvasTexture;
} | null = null;

function makeCanvas(size: number) {
  const cv = document.createElement("canvas");
  cv.width = cv.height = size;
  const ctx = cv.getContext("2d")!;
  return { cv, ctx };
}

function toTexture(cv: HTMLCanvasElement, repeatX: number, repeatY: number, srgb: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/** Generates fine organic skin micro-pores + subtle glistening sweat micro-droplet roughness & normal maps */
function buildSkinMaps() {
  const size = 256;
  const { cv: nCv, ctx: nCtx } = makeCanvas(size);
  const { cv: rCv, ctx: rCtx } = makeCanvas(size);

  // Base neutral normal (128, 128, 255)
  nCtx.fillStyle = "rgb(128,128,255)";
  nCtx.fillRect(0, 0, size, size);

  // Base semi-moist skin roughness (~0.52 -> 132), with soft lower-roughness micro-sweat sheen spots (~0.24 -> 62)
  rCtx.fillStyle = "rgb(136,136,136)";
  rCtx.fillRect(0, 0, size, size);

  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // Micro skin pores & natural dermal grain
  for (let i = 0; i < 2400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 0.6 + rand() * 1.1;
    const dx = Math.round(128 + (rand() - 0.5) * 26);
    const dy = Math.round(128 + (rand() - 0.5) * 26);
    nCtx.fillStyle = `rgb(${dx},${dy},248)`;
    nCtx.fillRect(x, y, rad, rad);

    const rv = Math.round(126 + (rand() - 0.5) * 24);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, rad * 1.4, rad * 1.4);
  }

  // Subtle moist sweat sheen patches & delicate fine sweat beads (pele pouco úmida com suor bem suave!)
  for (let i = 0; i < 52; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rad = 5 + rand() * 15;
    const grad = rCtx.createRadialGradient(x, y, 0.5, x, y, rad);
    grad.addColorStop(0, "rgba(64, 64, 64, 0.55)");
    grad.addColorStop(0.55, "rgba(92, 92, 92, 0.28)");
    grad.addColorStop(1, "rgba(136, 136, 136, 0)");
    rCtx.fillStyle = grad;
    rCtx.beginPath();
    rCtx.arc(x, y, rad, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Tiny delicate glistening sweat beads on normal + roughness
  for (let i = 0; i < 65; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const rx = 1.0 + rand() * 1.4;
    const ry = rx * (1.1 + rand() * 0.55);
    // Slightly glossy roughness dot
    rCtx.fillStyle = "rgba(48, 48, 48, 0.65)";
    rCtx.beginPath();
    rCtx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    rCtx.fill();

    // Subtle normal dome highlight
    const ng = nCtx.createLinearGradient(x - rx, y - ry, x + rx, y + ry);
    ng.addColorStop(0, "rgb(106, 108, 252)");
    ng.addColorStop(1, "rgb(150, 148, 252)");
    nCtx.fillStyle = ng;
    nCtx.beginPath();
    nCtx.ellipse(x, y, rx * 0.85, ry * 0.85, 0, 0, Math.PI * 2);
    nCtx.fill();
  }

  return {
    skinNormal: toTexture(nCv, 3, 3, false),
    skinRoughness: toTexture(rCv, 3, 3, false),
  };
}

/** Generates authentic Japanese heavy cotton sashiko/karate-gi weave albedo, normal & roughness maps */
function buildGiMaps() {
  const size = 256;
  const { cv: dCv, ctx: dCtx } = makeCanvas(size);
  const { cv: nCv, ctx: nCtx } = makeCanvas(size);
  const { cv: rCv, ctx: rCtx } = makeCanvas(size);

  // Warm off-white cotton base (color multiplied by character gi tint)
  dCtx.fillStyle = "#f4f2ec";
  dCtx.fillRect(0, 0, size, size);

  nCtx.fillStyle = "rgb(128,128,255)";
  nCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = "rgb(218,218,218)";
  rCtx.fillRect(0, 0, size, size);

  // Heavy woven cotton twill / rice-grain sashiko grid
  const step = 4;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const alt = ((x / step) + (y / step)) % 2 === 0;
      const shade = alt ? 248 : 231;
      dCtx.fillStyle = `rgb(${shade},${shade - 2},${shade - 6})`;
      dCtx.fillRect(x, y, step - 1, step - 1);

      // Thread seam groove
      dCtx.fillStyle = "rgba(182, 176, 166, 0.45)";
      dCtx.fillRect(x + step - 1, y, 1, step);
      dCtx.fillRect(x, y + step - 1, step, 1);

      // Normal map bevel for crisp cotton weave under directional key light
      nCtx.fillStyle = alt ? "rgb(148,136,248)" : "rgb(110,120,248)";
      nCtx.fillRect(x, y, step - 1, step - 1);
      nCtx.fillStyle = "rgb(128,104,232)";
      nCtx.fillRect(x, y + step - 1, step, 1);

      const rv = alt ? 210 : 234;
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(x, y, step, step);
    }
  }

  // Subtle fabric fold / organic cloth tonal variation
  for (let i = 0; i < 18; i++) {
    const y = (i / 18) * size;
    const g = dCtx.createLinearGradient(0, y, 0, y + 18);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(0.5, "rgba(115,108,98,0.06)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    dCtx.fillStyle = g;
    dCtx.fillRect(0, y, size, 18);
  }

  return {
    giDiffuse: toTexture(dCv, 5, 5, true),
    giNormal: toTexture(nCv, 5, 5, false),
    giRoughness: toTexture(rCv, 5, 5, false),
  };
}

/** Generates multi-row stitched heavy karate obi belt normal & roughness maps */
function buildBeltMaps() {
  const size = 256;
  const { cv: nCv, ctx: nCtx } = makeCanvas(size);
  const { cv: rCv, ctx: rCtx } = makeCanvas(size);

  nCtx.fillStyle = "rgb(128,128,255)";
  nCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = "rgb(200,200,200)";
  rCtx.fillRect(0, 0, size, size);

  // Horizontal heavy parallel stitch lines across the obi belt
  const rows = 10;
  for (let r = 0; r < rows; r++) {
    const y = Math.round(((r + 0.5) / rows) * size);
    for (let x = 0; x < size; x += 8) {
      nCtx.fillStyle = "rgb(128,168,242)";
      nCtx.fillRect(x, y - 2, 5, 2);
      nCtx.fillStyle = "rgb(128,92,242)";
      nCtx.fillRect(x, y + 1, 5, 2);
      rCtx.fillStyle = "rgb(176,176,176)";
      rCtx.fillRect(x, y - 1, 5, 3);
    }
  }

  return {
    beltNormal: toTexture(nCv, 2, 1, false),
    beltRoughness: toTexture(rCv, 2, 1, false),
  };
}

/** Generates directional hair strand normal map */
function buildHairMap() {
  const size = 256;
  const { cv, ctx } = makeCanvas(size);
  ctx.fillStyle = "rgb(128,128,255)";
  ctx.fillRect(0, 0, size, size);
  for (let x = 0; x < size; x += 3) {
    const dir = (x % 6 === 0) ? 156 : 102;
    ctx.fillStyle = `rgb(${dir},128,248)`;
    ctx.fillRect(x, 0, 2, size);
  }
  return toTexture(cv, 3, 2, false);
}

export function getSharedPBRMaps() {
  if (!cachedMaps) {
    const skin = buildSkinMaps();
    const gi = buildGiMaps();
    const belt = buildBeltMaps();
    const hairNormal = buildHairMap();
    cachedMaps = { ...skin, ...gi, ...belt, hairNormal };
  }
  return cachedMaps;
}

/** Creates a realistic martial-artist skin PBR material with subtle moist sweat sheen & anime shadow hatching */
export function createSkinMaterial(
  baseSkinRGB: [number, number, number],
  useVertexColors = false,
): THREE.MeshPhysicalMaterial {
  const maps = getSharedPBRMaps();
  const sCol = new THREE.Color().setRGB(baseSkinRGB[0], baseSkinRGB[1], baseSkinRGB[2], THREE.SRGBColorSpace);
  const mat = new THREE.MeshPhysicalMaterial({
    color: useVertexColors ? 0xffffff : sCol,
    vertexColors: useVertexColors,
    normalMap: maps.skinNormal,
    normalScale: new THREE.Vector2(0.38, 0.38),
    roughnessMap: maps.skinRoughness,
    roughness: 0.56,
    metalness: 0.02,
    // Subtle moist sweat film (pele pouco úmida, suor bem suave — never oily plastic!)
    clearcoat: 0.28,
    clearcoatRoughness: 0.32,
    sheen: 0.12,
    sheenRoughness: 0.62,
    sheenColor: new THREE.Color(0xf4ccb4),
    envMapIntensity: 0.62,
  });
  applyAnimeInkShader(mat, {
    inkStrength: 0.46,
    hatchStrength: 0.38,
    hatchScale: 0.66,
    shadowLift: 0.05,
    rimBoost: 0.44,
    coolRimBoost: 0.38,
  });
  return mat;
}

/** Creates heavy Japanese cotton karate gi material with proper weave & anime shadow hatching */
export function createGiMaterial(
  giColorHex = 0xeae5da,
  useVertexColors = false,
): THREE.MeshPhysicalMaterial {
  const maps = getSharedPBRMaps();
  const mat = new THREE.MeshPhysicalMaterial({
    color: useVertexColors ? 0xffffff : new THREE.Color(giColorHex),
    vertexColors: useVertexColors,
    map: maps.giDiffuse,
    normalMap: maps.giNormal,
    normalScale: new THREE.Vector2(0.76, 0.76),
    roughnessMap: maps.giRoughness,
    roughness: 0.90,
    metalness: 0.0,
    sheen: 0.28,
    sheenRoughness: 0.78,
    sheenColor: new THREE.Color(0xf5f0e8),
    envMapIntensity: 0.45,
    side: THREE.DoubleSide,
  });
  applyAnimeInkShader(mat, {
    inkStrength: 0.52,
    hatchStrength: 0.44,
    hatchScale: 0.60,
    shadowLift: 0.04,
    rimBoost: 0.36,
    coolRimBoost: 0.40,
  });
  return mat;
}

/** Creates heavy stitched karate obi belt material */
export function createBeltMaterial(
  beltRGB: [number, number, number],
  useVertexColors = false,
): THREE.MeshPhysicalMaterial {
  const maps = getSharedPBRMaps();
  const bCol = new THREE.Color().setRGB(beltRGB[0], beltRGB[1], beltRGB[2], THREE.SRGBColorSpace);
  const mat = new THREE.MeshPhysicalMaterial({
    color: useVertexColors ? 0xffffff : bCol,
    vertexColors: useVertexColors,
    normalMap: maps.beltNormal,
    normalScale: new THREE.Vector2(0.88, 0.88),
    roughnessMap: maps.beltRoughness,
    roughness: 0.84,
    metalness: 0.03,
    sheen: 0.22,
    sheenRoughness: 0.82,
    envMapIntensity: 0.42,
    side: THREE.DoubleSide,
  });
  applyAnimeInkShader(mat, {
    inkStrength: 0.44,
    hatchStrength: 0.28,
    hatchScale: 0.62,
    shadowLift: 0.04,
    rimBoost: 0.38,
    coolRimBoost: 0.34,
  });
  return mat;
}

/** Creates natural matte sculpted hair material (no glossy helmet sheen!) */
export function createHairMaterial(hairHex = 0x161418): THREE.MeshPhysicalMaterial {
  const maps = getSharedPBRMaps();
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(hairHex),
    normalMap: maps.hairNormal,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.74,
    metalness: 0.02,
    clearcoat: 0.04,
    clearcoatRoughness: 0.68,
    envMapIntensity: 0.35,
  });
  applyAnimeInkShader(mat, {
    inkStrength: 0.48,
    hatchStrength: 0.30,
    hatchScale: 0.68,
    shadowLift: 0.04,
    rimBoost: 0.46,
    coolRimBoost: 0.38,
  });
  return mat;
}
