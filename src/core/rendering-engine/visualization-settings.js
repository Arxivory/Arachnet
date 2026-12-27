import * as THREE from "three";

export const IFC_APPEARANCE_MODES = {
  ORIGINAL: "original",
  ARCHITECTURAL: "architectural",
};

export const RENDER_PROFILES = {
  performance: {
    label: "Performance",
    pixelRatio: 1,
    toneMappingExposure: 1,
    shadows: false,
  },
  balanced: {
    label: "Balanced",
    pixelRatio: 1.5,
    toneMappingExposure: 1,
    shadows: false,
  },
  quality: {
    label: "Quality",
    pixelRatio: 2,
    toneMappingExposure: 1.05,
    shadows: true,
  },
};

const IFC_CATEGORY_COLORS = [
  { match: /^IfcWall/, color: 0xebebeb },
  { match: /^IfcDoor/, color: 0x9a7554 },
  { match: /^IfcWindow/, color: 0x93c5fd },
  { match: /^IfcColumn/, color: 0xa8b0bb },
];

export function ifcCategoryColor(ifcType, predefinedType = "") {
  if (ifcType === "IfcCovering" && (predefinedType ?? "").toUpperCase() === "CEILING") {
    return 0xf1f5f9;
  }
  if (ifcType === "IfcSlab" || ifcType === "IfcCovering") return 0x94a3b8;
  return IFC_CATEGORY_COLORS.find(({ match }) => match.test(ifcType ?? ""))?.color ?? null;
}

export function attachIfcMetadata(root, renderedElements = {}) {
  root.traverse((object) => {
    if (!object.isMesh || !object.name) return;
    const match = object.name.match(/^(.*?)::material-(\d+)$/);
    const guid = match?.[1] ?? object.name;
    const record = renderedElements[guid];
    if (!record) return;
    const materialIndex = match ? Number(match[2]) : null;
    object.userData.ifcElement = {
      ...record,
      guid,
      material: record.materials?.find(({ index }) => index === materialIndex) ?? null,
    };
  });
  return root;
}

export class MaterialManager {
  constructor() {
    this.originalMaterials = new WeakMap();
    this.preparedMeshes = new WeakSet();
  }

  apply(root, appearanceMode = IFC_APPEARANCE_MODES.ORIGINAL) {
    if (!Object.values(IFC_APPEARANCE_MODES).includes(appearanceMode)) {
      throw new TypeError(`Unknown IFC appearance mode: ${appearanceMode}`);
    }
    root.traverse((object) => {
      if (!object.isMesh || !object.userData.ifcElement) return;
      this.prepareMesh(object);
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      const originals = this.originalMaterials.get(object) ?? [];
      materials.forEach((material, index) => {
        const original = originals[index];
        if (!material?.color || !original) return;
        if (appearanceMode === IFC_APPEARANCE_MODES.ORIGINAL) {
          material.color.copy(original.color);
          material.vertexColors = original.vertexColors;
          return;
        }
        const categoryColor = ifcCategoryColor(
          object.userData.ifcElement.ifc_type,
          object.userData.ifcElement.predefined_type
        );
        if (categoryColor !== null) {
          material.color.setHex(categoryColor);
          material.vertexColors = false;
        }
      });
    });
  }

  prepareMesh(mesh) {
    if (this.preparedMeshes.has(mesh)) return;
    const sourceMaterials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const clonedMaterials = sourceMaterials.map((material) => material.clone());
    mesh.material = Array.isArray(mesh.material) ? clonedMaterials : clonedMaterials[0];
    this.originalMaterials.set(
      mesh,
      clonedMaterials.map((material) => ({
        color: material.color?.clone() ?? new THREE.Color(0xffffff),
        vertexColors: material.vertexColors,
      }))
    );
    this.preparedMeshes.add(mesh);
  }
}

export function configureRenderer(renderer, profileName = "balanced") {
  const profile = RENDER_PROFILES[profileName];
  if (!profile) throw new TypeError(`Unknown rendering profile: ${profileName}`);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.pixelRatio));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = profile.toneMappingExposure;
  renderer.shadowMap.enabled = profile.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  return profile;
}

export function configureSceneShadows(scene, enabled) {
  scene.traverse((object) => {
    if (!object.isMesh) return;
    object.castShadow = enabled;
    object.receiveShadow = enabled;
  });
}
