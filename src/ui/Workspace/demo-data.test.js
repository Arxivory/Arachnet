import * as THREE from "three";
import {
  createDemoFloorModel,
  createDemoLinkModel,
  createSpatialPathwayModel,
  DEMO_DEVICE_SEEDS,
  DEMO_FLOORS,
} from "./demo-data";
import {
  createCablePreviewIndex,
  createPathwayPreviewIndex,
  updateCableJunctionPreview,
  updatePathwayJunctionPreview,
} from "./pathway-visualization";

test("demo floorplan placements use the same inverted world-Y axis as the plan projection", () => {
  for (const device of DEMO_DEVICE_SEEDS) {
    expect(device.floorplanPosition[0])
      .toBeCloseTo(20 + device.position[0] * 48);
    expect(device.floorplanPosition[1])
      .toBeCloseTo(588 - device.position[1] * 48);
  }
});

test("renders spatial device transforms on their CAD objects and makes them pickable", () => {
  const device = {
    id: "placed-router",
    name: "Placed router",
    kind: "router",
    floorId: "floor-1",
    transform: {
      position: [4, 5, 0.7],
      rotation: [0.1, 0.2, 0.3],
      scale: [1, 1.2, 0.8],
    },
  };
  const model = createDemoFloorModel("floor-1", [device]);
  const deviceObject = model.children.find(({ userData }) => userData.deviceId === device.id);

  expect(deviceObject.position.toArray()).toEqual([4, 5, 0.7]);
  expect(deviceObject.rotation.toArray()).toEqual([0.1, 0.2, 0.3, "XYZ"]);
  expect(deviceObject.scale.toArray()).toEqual([1, 1.2, 0.8]);
});

test("applies the tiled floor and bright wall finish only when interactive styling is requested", () => {
  const standard = createDemoFloorModel("floor-1", []);
  const interactive = createDemoFloorModel(
    "floor-1",
    [],
    [],
    undefined,
    null,
    {},
    { interactiveStyle: true }
  );

  expect(standard.children[0].material.map).toBeNull();
  expect(interactive.children[0].material.map.isDataTexture).toBe(true);
  expect(interactive.children[1].material.color.getHex()).toBe(0xf7f7f4);
});

test("renders profile GLB models under the device transform with owned geometry clones", () => {
  const sourceModel = new THREE.Group();
  const sourceMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 2, 3),
    new THREE.MeshStandardMaterial({ color: 0x123456 })
  );
  sourceModel.add(sourceMesh);
  const device = {
    id: "glb-router",
    name: "GLB router",
    kind: "router",
    profileId: "isr-4331",
    floorId: "floor-1",
    transform: {
      position: [4, 5, 0.7],
      rotation: [0.1, 0.2, 0.3],
      scale: [1, 1.2, 0.8],
    },
  };
  const model = createDemoFloorModel(
    "floor-1",
    [device],
    [],
    undefined,
    null,
    { "isr-4331": sourceModel }
  );
  const deviceObject = model.children.find(({ userData }) => userData.deviceId === device.id);
  const modelOrientation = deviceObject.children[0];
  const renderedMesh = modelOrientation.children[0].children[0];

  expect(deviceObject.position.toArray()).toEqual([4, 5, 0.7]);
  expect(modelOrientation.rotation.x).toBeCloseTo(Math.PI / 2);
  expect(new THREE.Vector3(0, 1, 0).applyEuler(modelOrientation.rotation).z)
    .toBeCloseTo(1);
  expect(renderedMesh).not.toBe(sourceMesh);
  expect(renderedMesh.geometry).not.toBe(sourceMesh.geometry);
  expect(renderedMesh.material).not.toBe(sourceMesh.material);
});

test("keeps per-floor cable geometry in local 3D space while clipping risers at floor bounds", () => {
  const link = {
    id: "cross-floor",
    status: "up",
    routePoints: [[2, 3, 2.5], [2, 3, 4.5]],
  };
  const floorOne = createDemoFloorModel("floor-1", [], [link]);
  const floorTwo = createDemoFloorModel("floor-2", [], [link]);
  let floorOneCable;
  let floorTwoCable;
  floorOne.traverse((object) => {
    if (object.name === "cable:cross-floor") floorOneCable = object;
  });
  floorTwo.traverse((object) => {
    if (object.name === "cable:cross-floor") floorTwoCable = object;
  });

  expect(Array.from(floorOneCable.geometry.attributes.position.array).map((value) =>
    Number(value.toFixed(3))
  )).toEqual([
    2, 3, 2.5, 2, 3, 3.2,
  ]);
  expect(Array.from(floorTwoCable.geometry.attributes.position.array).map((value) =>
    Number(value.toFixed(3))
  )).toEqual([
    2, 3, 0, 2, 3, 1.3,
  ]);
});

test("retains complete global coordinates for multi-floor interactive cable paths", () => {
  const model = createDemoLinkModel([{
    id: "riser",
    status: "down",
    routePoints: [[1, 1, 0.2], [1, 1, 3.5], [4, 1, 6.1]],
  }], "riser");
  const cable = model.children[0];
  const highlight = model.children.find(({ name }) => name === "cable-highlight:riser");

  expect(Array.from(cable.geometry.attributes.position.array).map((value) =>
    Number(value.toFixed(3))
  )).toEqual([
    1, 1, 0.2,
    1, 1, 3.5,
    4, 1, 6.1,
  ]);
  expect(cable.material.color.getHex()).toBe(0x94a3b8);
  expect(cable.userData.linkId).toBe("riser");
  expect(highlight.isLine).toBe(true);
  expect(highlight.material.depthTest).toBe(false);
  expect(highlight.material.opacity).toBeLessThan(1);
  expect(Array.from(highlight.geometry.attributes.position.array))
    .toEqual(Array.from(cable.geometry.attributes.position.array));
  expect(highlight.renderOrder).toBeGreaterThan(cable.renderOrder);
});

test("adds an occlusion-independent highlight to the selected floor cable", () => {
  const model = createDemoFloorModel(
    "floor-1",
    [],
    [{
      id: "cable-floor",
      status: "up",
      routePoints: [[2, 3, 1], [4, 3, 1], [5, 4, 1]],
    }],
    undefined,
    null,
    {},
    { selectedLinkId: "cable-floor" }
  );
  const highlight = model.getObjectByName("cable-highlight:cable-floor");

  expect(highlight.isLineSegments).toBe(true);
  expect(highlight.material.depthTest).toBe(false);
  expect(highlight.material.opacity).toBeLessThan(1);
  expect(highlight.geometry.attributes.position.count).toBe(4);
});

test("keeps schematic cable pathway lines as the default visualization", () => {
  const model = createSpatialPathwayModel([], [{
    id: "tray-1",
    floorId: "floor-1",
    conduitType: "metal-tray",
    start: [0, 0, 2],
    end: [2, 0, 2],
    startJunctionId: "a",
    endJunctionId: "b",
  }], DEMO_FLOORS[0]);

  expect(model.children).toHaveLength(1);
  expect(model.children[0].isLine).toBe(true);
});

test("updates only connected pathway and cable geometry during junction drag previews", () => {
  const junctions = [
    { id: "a", position: [0, 0, 2], editable: true },
    { id: "b", position: [2, 0, 2], editable: true },
  ];
  const pathwayModel = createSpatialPathwayModel(junctions, [{
    id: "tray-1",
    floorId: "floor-1",
    conduitType: "metal-tray",
    start: junctions[0].position,
    end: junctions[1].position,
    startJunctionId: "a",
    endJunctionId: "b",
  }], DEMO_FLOORS[0]);
  const pathwayIndex = createPathwayPreviewIndex(pathwayModel);
  const cableModel = createDemoLinkModel([{
    id: "link-1",
    status: "up",
    routePoints: [[0, 0, 2], [2, 0, 2], [4, 0, 2]],
    junctionIds: ["b"],
  }]);
  const cableIndex = createCablePreviewIndex(cableModel);

  updatePathwayJunctionPreview(pathwayIndex, "b", [2, 1, 2]);
  updateCableJunctionPreview(cableIndex, "b", [2, 1, 2]);

  const line = pathwayModel.children.find((child) => child.isLine);
  expect(line.geometry.getAttribute("position").getY(1)).toBe(1);
  expect(pathwayModel.children.find((child) => child.userData.junctionId === "b").position.y)
    .toBe(1);
  const cable = cableModel.children[0];
  expect(cable.geometry.getAttribute("position").getY(1)).toBe(1);
});

test("resizes engineering-detail pathway frames when a junction is dragged", () => {
  const junctions = [
    { id: "a", position: [0, 0, 2], editable: true },
    { id: "b", position: [2, 0, 2], editable: true },
  ];
  const model = createSpatialPathwayModel(junctions, [{
    id: "tray-1",
    floorId: "floor-1",
    conduitType: "metal-tray",
    start: junctions[0].position,
    end: junctions[1].position,
    startJunctionId: "a",
    endJunctionId: "b",
  }], DEMO_FLOORS[0], { engineeringDetail: true });
  const index = createPathwayPreviewIndex(model);
  let frame;
  model.traverse((object) => {
    if (object.userData.isPathwayFrame) frame = object;
  });

  updatePathwayJunctionPreview(index, "b", [2, 2, 2]);

  expect(frame.scale.y).toBeCloseTo(Math.sqrt(2));
  expect(frame.position.toArray()).toEqual([1, 1, 2]);
});

test("renders tray bends/intersections and ladder rack with engineering-style fittings", () => {
  const junctions = [
    { id: "a", position: [0, 0, 2] },
    { id: "b", position: [2, 0, 2] },
    { id: "c", position: [2, 2, 2] },
    { id: "d", position: [2, -2, 2] },
  ];
  const model = createSpatialPathwayModel(junctions, [
    {
      id: "tray-a",
      floorId: "floor-1",
      conduitType: "metal-tray",
      start: junctions[0].position,
      end: junctions[1].position,
      startJunctionId: "a",
      endJunctionId: "b",
    },
    {
      id: "tray-b",
      floorId: "floor-1",
      conduitType: "metal-tray",
      start: junctions[1].position,
      end: junctions[2].position,
      startJunctionId: "b",
      endJunctionId: "c",
    },
    {
      id: "tray-c",
      floorId: "floor-1",
      conduitType: "metal-tray",
      start: junctions[1].position,
      end: junctions[3].position,
      startJunctionId: "b",
      endJunctionId: "d",
    },
    {
      id: "ladder",
      floorId: "floor-1",
      conduitType: "ladder-rack",
      start: [0, 3, 2],
      end: [1, 3, 2],
      startJunctionId: "e",
      endJunctionId: "f",
    },
  ], DEMO_FLOORS[0], { engineeringDetail: true });
  const names = [];
  model.traverse((object) => names.push(object.name));

  expect(names).toContain("tray-bottom");
  expect(names).toContain("tray-perforation");
  expect(names).toContain("tray-intersection-fitting");
  expect(names).toContain("fitting-fastener");
  expect(names).toContain("ladder-side-rail");
  expect(names).toContain("ladder-rung");
});

test("renders couplings, elbows, and supported parallel conduits for pipe and riser runs", () => {
  const junctions = [
    { id: "a", position: [0, 0, 2] },
    { id: "b", position: [1, 0, 2] },
    { id: "c", position: [1, 1, 2] },
  ];
  const model = createSpatialPathwayModel(junctions, [
    {
      id: "pipe-a",
      floorId: "floor-1",
      conduitType: "metal-conduit",
      start: junctions[0].position,
      end: junctions[1].position,
      startJunctionId: "a",
      endJunctionId: "b",
    },
    {
      id: "pipe-b",
      floorId: "floor-1",
      conduitType: "metal-conduit",
      start: junctions[1].position,
      end: junctions[2].position,
      startJunctionId: "b",
      endJunctionId: "c",
    },
    {
      id: "riser",
      floorId: "floor-1",
      conduitType: "riser",
      start: [3, 3, 0],
      end: [3, 3, 3],
      startJunctionId: "d",
      endJunctionId: "e",
    },
  ], DEMO_FLOORS[0], { engineeringDetail: true });
  const names = [];
  model.traverse((object) => names.push(object.name));

  expect(names.filter((name) => name === "conduit-body")).toHaveLength(2);
  expect(names.filter((name) => name === "conduit-coupling")).toHaveLength(4);
  expect(names).toContain("conduit-elbow-fitting");
  expect(names.filter((name) => name === "riser-conduit")).toHaveLength(3);
  expect(names).toContain("riser-support");
});
