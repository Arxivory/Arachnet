import * as THREE from "three";
import {
  configureRenderer,
  configureSceneShadows,
  RENDER_PROFILES,
} from "../visualization-settings";

export class MultiFloorWorld {
  constructor(renderer, { scene = new THREE.Scene(), camera = null } = {}) {
    if (!renderer?.render) throw new TypeError("MultiFloorWorld requires a Three.js renderer.");
    this.renderer = renderer;
    this.renderProfile = RENDER_PROFILES.balanced;
    this.scene = scene;
    this.camera = camera ?? new THREE.PerspectiveCamera(75, 1, 0.1, 10000);
    this.camera.up.set(0, 0, 1);
    this.floorRoots = new Map();
  }

  setFloors(floors) {
    const floorIds = new Set(floors.map((floor) => floor.id));
    for (const [floorId, root] of this.floorRoots) {
      if (floorIds.has(floorId)) continue;
      this.scene.remove(root);
      this.floorRoots.delete(floorId);
    }
    for (const floor of floors) {
      if (!floor?.id) throw new TypeError("Every world floor requires an id.");
      if (!this.floorRoots.has(floor.id)) {
        const root = new THREE.Group();
        root.name = `floor:${floor.id}`;
        root.userData.floorId = floor.id;
        this.floorRoots.set(floor.id, root);
        this.scene.add(root);
      }
    }
  }

  setFloorContent(floorId, objects = []) {
    const root = this.floorRoots.get(floorId);
    if (!root) throw new Error(`Unknown world floor: ${floorId}`);
    root.clear();
    for (const object of objects) {
      if (!object?.isObject3D) throw new TypeError("World floor content must be Three.js Object3D instances.");
      root.add(object);
    }
    configureSceneShadows(root, this.renderProfile.shadows);
  }

  setRenderingProfile(profileName, { shadows } = {}) {
    const profile = { ...configureRenderer(this.renderer, profileName) };
    if (shadows !== undefined) {
      profile.shadows = Boolean(shadows);
      this.renderer.shadowMap.enabled = profile.shadows;
    }
    this.renderProfile = profile;
    configureSceneShadows(this.scene, profile.shadows);
    return profile;
  }

  addGlobalContent(object) {
    if (!object?.isObject3D) throw new TypeError("Global world content must be a Three.js Object3D.");
    this.scene.add(object);
  }

  frameCameraToFloors({ padding = 1.15, minimumDistance = 5 } = {}) {
    if (!Number.isFinite(padding) || padding < 1) {
      throw new TypeError("Camera framing padding must be at least 1.");
    }
    if (!Number.isFinite(minimumDistance) || minimumDistance <= 0) {
      throw new TypeError("Camera framing minimum distance must be positive.");
    }
    const bounds = new THREE.Box3();
    for (const root of this.floorRoots.values()) bounds.expandByObject(root);
    if (bounds.isEmpty()) return false;

    const center = bounds.getCenter(new THREE.Vector3());
    const radius = Math.max(bounds.getSize(new THREE.Vector3()).length() / 2, 0.1);
    const halfFov = THREE.MathUtils.degToRad(this.camera.fov / 2);
    const distance = Math.max(minimumDistance, radius / Math.sin(halfFov) * padding);
    const viewDirection = new THREE.Vector3(1, -1, 0.75).normalize();
    this.camera.position.copy(center).addScaledVector(viewDirection, distance);
    this.camera.lookAt(center);
    this.camera.near = Math.max(0.01, distance / 10000);
    this.camera.far = Math.max(distance * 10, 1000);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
    return true;
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    for (const root of this.floorRoots.values()) this.scene.remove(root);
    this.floorRoots.clear();
  }
}
