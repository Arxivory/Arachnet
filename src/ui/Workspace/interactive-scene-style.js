import * as THREE from "three";

const MAX_ROOM_LIGHTS = 8;
const MAX_LIGHTS_PER_FLOOR = 3;
const styledTileMaterials = new WeakSet();
let floorTileTexture;

export function createInteractiveEnvironmentTexture() {
  const width = 128;
  const height = 64;
  const data = new Uint8Array(width * height * 4);

  for (let y = 0; y < height; y += 1) {
    const vertical = y / height;
    for (let x = 0; x < width; x += 1) {
      const horizontal = x / width;
      const isWindow = (horizontal > 0.18 && horizontal < 0.28) ||
        (horizontal > 0.68 && horizontal < 0.78);
      const brightness = isWindow
        ? 248
        : vertical < 0.35
          ? 205
          : vertical < 0.67
            ? 166
            : 132;
      const index = (y * width + x) * 4;
      data[index] = Math.min(255, brightness + 4);
      data[index + 1] = brightness;
      data[index + 2] = Math.max(0, brightness - 8);
      data[index + 3] = 255;
    }
  }

  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function getInteractiveFloorTileTexture() {
  if (floorTileTexture) return floorTileTexture;

  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const grout = x < 2 || y < 2;
      const tileVariation = (x > 34) !== (y > 34) ? 3 : 0;
      const base = grout ? 147 : 201 + tileVariation;
      const index = (y * size + x) * 4;
      data[index] = base;
      data[index + 1] = base - 2;
      data[index + 2] = base - 8;
      data[index + 3] = 255;
    }
  }

  floorTileTexture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  floorTileTexture.wrapS = THREE.RepeatWrapping;
  floorTileTexture.wrapT = THREE.RepeatWrapping;
  floorTileTexture.repeat.set(20, 12);
  floorTileTexture.colorSpace = THREE.SRGBColorSpace;
  floorTileTexture.needsUpdate = true;
  return floorTileTexture;
}

function installTilePattern(material) {
  if (!material.isMeshStandardMaterial && !material.isMeshPhysicalMaterial) return;
  if (styledTileMaterials.has(material)) return;

  const originalCompile = material.onBeforeCompile;
  const originalCacheKey = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    originalCompile.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      "#include <common>\nvarying vec3 vArachnetWorldPosition;"
    ).replace(
      "#include <worldpos_vertex>",
      "#include <worldpos_vertex>\nvArachnetWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;"
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <common>",
      "#include <common>\nvarying vec3 vArachnetWorldPosition;"
    ).replace(
      "#include <color_fragment>",
      `#include <color_fragment>
      vec2 tilePosition = vArachnetWorldPosition.xy / 1.2;
      vec2 tileEdge = abs(fract(tilePosition) - 0.5);
      float groutLine = 1.0 - smoothstep(0.475, 0.495, max(tileEdge.x, tileEdge.y));
      float tileTone = mod(floor(tilePosition.x) + floor(tilePosition.y), 2.0) * 0.025;
      diffuseColor.rgb *= 0.96 + tileTone;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3), groutLine * 0.18);`
    );
  };
  material.customProgramCacheKey = () =>
    `${originalCacheKey}|arachnet-interactive-tile-v1`;
  material.needsUpdate = true;
  styledTileMaterials.add(material);
}

export function applyInteractiveIfcMaterialStyle(root) {
  root.traverse((object) => {
    if (!object.isMesh || !object.userData.ifcElement) return;
    const ifcType = object.userData.ifcElement.ifc_type ?? "";
    const predefinedType = (object.userData.ifcElement.predefined_type ?? "").toUpperCase();
    const isWall = /^IfcWall/.test(ifcType);
    const isFloor = (
      ifcType === "IfcSlab" && (!predefinedType || predefinedType === "FLOOR")
    ) || (
      ifcType === "IfcCovering" && (!predefinedType || predefinedType === "FLOOR")
    );
    if (!isWall && !isFloor) return;

    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.forEach((material) => {
      if (isWall) {
        material.color?.lerp(new THREE.Color(0xf7f7f4), 0.55);
        material.roughness = 0.88;
        material.metalness = 0;
      } else {
        material.color?.lerp(new THREE.Color(0xc9c2b5), 0.35);
        material.roughness = 0.38;
        material.metalness = 0.06;
        installTilePattern(material);
      }
    });
  });
}

function seededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

function hashString(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function createInteractiveLightRig(floorContents) {
  const candidates = floorContents.map(({ floor, content }) => {
    const bounds = new THREE.Box3().setFromObject(content);
    const size = bounds.getSize(new THREE.Vector3());
    return {
      floor,
      bounds,
      size,
      area: Math.max(size.x * size.y, 1),
    };
  }).filter(({ bounds }) => !bounds.isEmpty());

  const rig = new THREE.Group();
  rig.name = "interactive room lighting";
  if (candidates.length === 0) return rig;

  const selected = candidates.length <= MAX_ROOM_LIGHTS
    ? candidates
    : Array.from({ length: MAX_ROOM_LIGHTS }, (_, index) =>
      candidates[Math.round(index * (candidates.length - 1) / (MAX_ROOM_LIGHTS - 1))]
    );
  const lightBudget = Math.min(MAX_ROOM_LIGHTS, selected.length * MAX_LIGHTS_PER_FLOOR);
  const lightCounts = selected.map(() => 1);
  let remaining = lightBudget - lightCounts.length;

  while (remaining > 0) {
    const floorIndex = selected.reduce((bestIndex, candidate, index) => {
      if (lightCounts[index] >= MAX_LIGHTS_PER_FLOOR) return bestIndex;
      if (bestIndex < 0) return index;
      return candidate.area / lightCounts[index] >
        selected[bestIndex].area / lightCounts[bestIndex]
        ? index
        : bestIndex;
    }, -1);
    if (floorIndex < 0) break;
    lightCounts[floorIndex] += 1;
    remaining -= 1;
  }

  const fixtureCount = lightCounts.reduce((total, count) => total + count, 0);
  const fixtures = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.42, 0.16, 0.025),
    new THREE.MeshBasicMaterial({ color: 0xfff1d8 }),
    fixtureCount
  );
  fixtures.name = "soft ceiling fixtures";

  const matrix = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3(1, 1, 1);
  const quaternion = new THREE.Quaternion();
  let fixtureIndex = 0;

  selected.forEach((candidate, floorIndex) => {
    const { bounds, size, floor } = candidate;
    const random = seededRandom(hashString(floor.id));
    const ceilingZ = Math.min(
      bounds.max.z - 0.18,
      floor.zMin + (floor.zMax - floor.zMin) * 0.88
    );
    for (let lightIndex = 0; lightIndex < lightCounts[floorIndex]; lightIndex += 1) {
      position.set(
        bounds.min.x + size.x * (0.2 + random() * 0.6),
        bounds.min.y + size.y * (0.2 + random() * 0.6),
        ceilingZ
      );
      const light = new THREE.PointLight(0xffebcc, 24, 10, 2);
      light.position.copy(position);
      rig.add(light);

      matrix.compose(position, quaternion, scale);
      fixtures.setMatrixAt(fixtureIndex, matrix);
      fixtureIndex += 1;
    }
  });

  fixtures.instanceMatrix.needsUpdate = true;
  rig.add(fixtures);
  return rig;
}
