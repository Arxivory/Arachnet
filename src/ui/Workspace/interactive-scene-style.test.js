import * as THREE from "three";
import {
  applyInteractiveIfcMaterialStyle,
  createInteractiveEnvironmentTexture,
  createInteractiveLightRig,
} from "./interactive-scene-style";

test("creates a static reflection environment with color-managed pixels", () => {
  const environment = createInteractiveEnvironmentTexture();

  expect(environment.mapping).toBe(THREE.EquirectangularReflectionMapping);
  expect(environment.colorSpace).toBe(THREE.SRGBColorSpace);
  expect(environment.image.width).toBe(128);
  expect(environment.image.height).toBe(64);
  environment.dispose();
});

test("creates deterministic room lights with a strict scene-wide cap", () => {
  const floors = Array.from({ length: 10 }, (_, index) => {
    const content = new THREE.Group();
    content.add(new THREE.Mesh(new THREE.BoxGeometry(8, 6, 3)));
    return {
      floor: { id: `floor-${index}`, zMin: index * 3, zMax: (index + 1) * 3 },
      content,
    };
  });

  const firstRig = createInteractiveLightRig(floors);
  const secondRig = createInteractiveLightRig(floors);
  const firstPositions = firstRig.children
    .filter((child) => child.isPointLight)
    .map((light) => light.position.toArray());
  const secondPositions = secondRig.children
    .filter((child) => child.isPointLight)
    .map((light) => light.position.toArray());

  expect(firstPositions).toHaveLength(8);
  expect(firstPositions).toEqual(secondPositions);
  expect(firstRig.children.find((child) => child.isInstancedMesh).count).toBe(8);
});

test("brightens IFC walls and gives floor slabs a low-cost tile pattern", () => {
  const wall = new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({ color: 0x333333, metalness: 0.6 })
  );
  wall.userData.ifcElement = { ifc_type: "IfcWall" };
  const floor = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  floor.userData.ifcElement = { ifc_type: "IfcSlab", predefined_type: "FLOOR" };
  const ceiling = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  ceiling.userData.ifcElement = { ifc_type: "IfcCovering", predefined_type: "CEILING" };
  const root = new THREE.Group();
  root.add(wall, floor, ceiling);

  applyInteractiveIfcMaterialStyle(root);

  expect(wall.material.color.r).toBeGreaterThan(new THREE.Color(0x333333).r);
  expect(wall.material.metalness).toBe(0);
  expect(floor.material.roughness).toBe(0.38);
  expect(floor.material.customProgramCacheKey()).toContain("interactive-tile");
  expect(ceiling.material.customProgramCacheKey()).not.toContain("interactive-tile");
});
