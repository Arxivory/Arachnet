import * as THREE from "three";
import {
  createDemoFloorModel,
  createDemoLinkModel,
  createSpatialPathwayModel,
  DEMO_DEVICE_SEEDS,
  DEMO_FLOORS,
} from "./demo-data";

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
  }]);
  const cable = model.children[0];

  expect(Array.from(cable.geometry.attributes.position.array).map((value) =>
    Number(value.toFixed(3))
  )).toEqual([
    1, 1, 0.2,
    1, 1, 3.5,
    4, 1, 6.1,
  ]);
  expect(cable.material.color.getHex()).toBe(0x94a3b8);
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
