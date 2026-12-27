import * as THREE from "three";
import {
  IFC_APPEARANCE_MODES,
  MaterialManager,
  attachIfcMetadata,
  ifcCategoryColor,
} from "./visualization-settings";

test("attaches IFC material-group identity and the matching material record", () => {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({ color: 0xaabbcc })
  );
  mesh.name = "wall-guid::material-1";
  root.add(mesh);

  attachIfcMetadata(root, {
    "wall-guid": {
      express_id: 42,
      ifc_type: "IfcWall",
      materials: [{ index: 1, name: "Paint", color: [0.7, 0.2, 0.1, 0.75] }],
    },
  });

  expect(mesh.userData.ifcElement).toMatchObject({
    guid: "wall-guid",
    express_id: 42,
    ifc_type: "IfcWall",
    material: { index: 1, name: "Paint" },
  });
});

test("applies architectural category colors and restores original IFC colors", () => {
  const root = new THREE.Group();
  const sourceMaterial = new THREE.MeshStandardMaterial({
    color: 0xaabbcc,
    vertexColors: true,
  });
  const wall = new THREE.Mesh(new THREE.BoxGeometry(), sourceMaterial);
  wall.userData.ifcElement = { ifc_type: "IfcWall" };
  root.add(wall);
  const manager = new MaterialManager();

  manager.apply(root, IFC_APPEARANCE_MODES.ARCHITECTURAL);
  expect(wall.material.color.getHex()).toBe(ifcCategoryColor("IfcWall"));
  expect(wall.material.vertexColors).toBe(false);
  expect(wall.material).not.toBe(sourceMaterial);

  manager.apply(root, IFC_APPEARANCE_MODES.ORIGINAL);
  expect(wall.material.color.getHex()).toBe(0xaabbcc);
  expect(wall.material.vertexColors).toBe(true);
  expect(sourceMaterial.color.getHex()).toBe(0xaabbcc);
});

test("uses IFC predefined type to distinguish ceilings from floor slabs", () => {
  expect(ifcCategoryColor("IfcCovering", "CEILING")).toBe(0xf1f5f9);
  expect(ifcCategoryColor("IfcSlab", "FLOOR")).toBe(0x94a3b8);
});
