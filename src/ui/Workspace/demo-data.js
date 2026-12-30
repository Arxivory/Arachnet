import * as THREE from "three";
import { createEngineeringPathwayModel } from "./pathway-visualization";
import { getInteractiveFloorTileTexture } from "./interactive-scene-style";

export const DEMO_FLOORS = [
  { id: "floor-1", label: "Floor 1", zMin: 0, zMax: 3.2 },
  { id: "floor-2", label: "Floor 2", zMin: 3.2, zMax: 6.4 },
  { id: "floor-3", label: "Floor 3", zMin: 6.4, zMax: 9.6 },
];

export const DEMO_FLOORPLAN_PIXELS_PER_METER = 50;

const TRAY_X = [1, 6, 10, 14, 19];
const TRAY_Y = [1, 6, 11];

export function createDemoConduitNetwork(floors = DEMO_FLOORS) {
  const junctions = [];
  const segments = [];

  floors.forEach((floor, floorIndex) => {
    const ceilingZ = floor.zMin + 2.9;
    for (const x of TRAY_X) {
      for (const y of TRAY_Y) {
        junctions.push({
          id: `${floor.id}-tray-${x}-${y}`,
          kind: x === 1 && y === 1 ? "riser-drop" : "tray-intersection",
          floorId: floor.id,
          position: [x, y, ceilingZ],
        });
      }
    }

    for (const x of TRAY_X) {
      for (let index = 0; index < TRAY_Y.length - 1; index += 1) {
        segments.push({
          id: `${floor.id}-tray-y-${x}-${TRAY_Y[index]}-${TRAY_Y[index + 1]}`,
          startJunctionId: `${floor.id}-tray-${x}-${TRAY_Y[index]}`,
          endJunctionId: `${floor.id}-tray-${x}-${TRAY_Y[index + 1]}`,
          conduitType: "metal-tray",
          capacityMm2: 10000,
          maxFillRatio: 0.4,
        });
      }
    }
    for (const y of TRAY_Y) {
      for (let index = 0; index < TRAY_X.length - 1; index += 1) {
        segments.push({
          id: `${floor.id}-tray-x-${TRAY_X[index]}-${TRAY_X[index + 1]}-${y}`,
          startJunctionId: `${floor.id}-tray-${TRAY_X[index]}-${y}`,
          endJunctionId: `${floor.id}-tray-${TRAY_X[index + 1]}-${y}`,
          conduitType: "metal-tray",
          capacityMm2: 10000,
          maxFillRatio: 0.4,
        });
      }
    }

    const riserBaseId = `${floor.id}-riser-base`;
    const trayRiserId = `${floor.id}-tray-1-1`;
    junctions.push({
      id: riserBaseId,
      kind: "riser-drop",
      floorId: floor.id,
      position: [1, 1, floor.zMin + 0.2],
    });
    segments.push({
      id: `${floor.id}-riser`,
      startJunctionId: riserBaseId,
      endJunctionId: trayRiserId,
      conduitType: "riser",
      capacityMm2: 10000,
      maxFillRatio: 0.4,
    });

    if (floorIndex > 0) {
      const previousFloor = floors[floorIndex - 1];
      segments.push({
        id: `${previousFloor.id}-${floor.id}-vertical-riser`,
        startJunctionId: `${previousFloor.id}-riser-base`,
        endJunctionId: riserBaseId,
        conduitType: "riser",
        capacityMm2: 10000,
        maxFillRatio: 0.4,
      });
    }
  });

  return { junctions, segments };
}

export const DEMO_DEVICE_SEEDS = [
  { id: "core-sw", name: "Core switch", kind: "switch", floorId: "floor-1", floorplanPosition: [212, 300], position: [4, 6, 0.4] },
  { id: "edge-rtr", name: "Edge router", kind: "router", floorId: "floor-1", floorplanPosition: [500, 204], position: [10, 8, 0.4] },
  { id: "ap-1", name: "Access point", kind: "wireless-ap", floorId: "floor-1", floorplanPosition: [740, 396], position: [15, 4, 2.8] },
  { id: "sw-2", name: "Access switch", kind: "switch", floorId: "floor-2", floorplanPosition: [260, 204], position: [5, 8, 0.4] },
  { id: "ap-2", name: "Access point", kind: "wireless-ap", floorId: "floor-2", floorplanPosition: [692, 300], position: [14, 6, 2.8] },
  { id: "pc-2", name: "Workstation", kind: "pc", floorId: "floor-2", floorplanPosition: [788, 444], position: [16, 3, 0.4] },
  { id: "sw-3", name: "Access switch", kind: "switch", floorId: "floor-3", floorplanPosition: [260, 300], position: [5, 6, 0.4] },
  { id: "server-3", name: "Server", kind: "server", floorId: "floor-3", floorplanPosition: [692, 204], position: [14, 8, 0.4] },
  { id: "ap-3", name: "Access point", kind: "wireless-ap", floorId: "floor-3", floorplanPosition: [740, 444], position: [15, 3, 2.8] },
];

export const DEMO_LINK_SEEDS = [
  { id: "link-core-router", deviceAId: "core-sw", deviceBId: "edge-rtr", status: "up" },
  { id: "link-core-ap", deviceAId: "core-sw", deviceBId: "ap-1", status: "up" },
  { id: "link-sw2-ap", deviceAId: "sw-2", deviceBId: "ap-2", status: "up" },
  { id: "link-sw2-pc", deviceAId: "sw-2", deviceBId: "pc-2", status: "down" },
  { id: "link-sw3-server", deviceAId: "sw-3", deviceBId: "server-3", status: "up" },
  { id: "link-sw3-ap", deviceAId: "sw-3", deviceBId: "ap-3", status: "up" },
];

const DEVICE_COLORS = {
  switch: 0x2563eb,
  router: 0x7c3aed,
  "wireless-ap": 0x0891b2,
  pc: 0x16a34a,
  server: 0xea580c,
};
const DEVICE_MODEL_Y_UP_TO_Z_UP = Math.PI / 2;

function addBox(group, x, y, z, width, depth, height, color, material = {}) {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(width, depth, height),
    new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...material })
  );
  mesh.position.set(x, y, z + height / 2);
  group.add(mesh);
  return mesh;
}

function cloneDeviceModel(model) {
  const clone = model.clone(true);
  clone.traverse((object) => {
    if (!object.isMesh) return;
    object.geometry = object.geometry.clone();
    object.material = Array.isArray(object.material)
      ? object.material.map((material) => material.clone())
      : object.material.clone();
  });
  return clone;
}

const LINK_COLORS = {
  up: 0x0284c7,
  down: 0x94a3b8,
  "err-disabled": 0xdc2626,
};

function clippedSegment(start, end, lowerZ, upperZ) {
  const deltaZ = end[2] - start[2];
  if (Math.abs(deltaZ) < 1e-9) {
    return start[2] < lowerZ || start[2] > upperZ ? null : [start, end];
  }
  const firstT = (lowerZ - start[2]) / deltaZ;
  const secondT = (upperZ - start[2]) / deltaZ;
  const t0 = Math.max(0, Math.min(firstT, secondT));
  const t1 = Math.min(1, Math.max(firstT, secondT));
  if (t0 > t1) return null;
  const pointAt = (t) => [
    start[0] + (end[0] - start[0]) * t,
    start[1] + (end[1] - start[1]) * t,
    start[2] + deltaZ * t,
  ];
  return [pointAt(t0), pointAt(t1)];
}

function addCableSelectionHighlight(group, geometry, linkId, lineSegments = false) {
  const material = new THREE.LineBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.88,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const HighlightLine = lineSegments ? THREE.LineSegments : THREE.Line;
  const highlight = new HighlightLine(geometry.clone(), material);
  highlight.name = `cable-highlight:${linkId}`;
  highlight.userData.linkId = linkId;
  highlight.renderOrder = 20;
  group.add(highlight);
}

function addFloorCableRoutes(group, floor, links, selectedLinkId = null) {
  for (const link of links) {
    if (!Array.isArray(link.routePoints) || link.routePoints.length < 2) continue;
    const points = [];
    const junctionVertexMap = {};
    for (let index = 0; index < link.routePoints.length - 1; index += 1) {
      const segment = clippedSegment(
        link.routePoints[index],
        link.routePoints[index + 1],
        floor.zMin,
        floor.zMax
      );
      if (!segment) continue;
      segment.forEach((point, segmentPointIndex) => {
        const vertexIndex = points.length;
        const [x, y, z] = point;
        const vector = new THREE.Vector3(x, y, z - floor.zMin);
        points.push(vector);
        (link.junctionIds ?? []).forEach((junctionId, junctionIndex) => {
          const routePoint = link.routePoints[junctionIndex + 1];
          if (routePoint && Math.hypot(
            routePoint[0] - x,
            routePoint[1] - y,
            routePoint[2] - z
          ) < 1e-6) {
            junctionVertexMap[junctionId] ??= [];
            junctionVertexMap[junctionId].push(vertexIndex);
          }
        });
      });
    }
    if (points.length < 2) continue;
    const geometry = new THREE.BufferGeometry().setFromPoints(points);
    const material = new THREE.LineBasicMaterial({
      color: LINK_COLORS[link.status] ?? LINK_COLORS.down,
      linewidth: 2,
    });
    const cable = new THREE.LineSegments(geometry, material);
    cable.name = `cable:${link.id}`;
    cable.userData.linkId = link.id;
    cable.userData.junctionVertexMap = junctionVertexMap;
    group.add(cable);
    if (selectedLinkId === link.id) {
      addCableSelectionHighlight(group, geometry, link.id, true);
    }
  }
}

const PATHWAY_COLORS = {
  "pvc-conduit": 0x2563eb,
  "metal-conduit": 0x475569,
  "metal-tray": 0x0f766e,
  "ladder-rack": 0x7c3aed,
  riser: 0xea580c,
  conduit: 0x64748b,
};

export function createSpatialPathwayModel(
  junctions = [],
  pathways = [],
  floor,
  { engineeringDetail = false, selectedJunctionId = null } = {}
) {
  const group = engineeringDetail
    ? createEngineeringPathwayModel(junctions, pathways, floor)
    : new THREE.Group();
  group.name = `${floor.label} cable pathways`;
  const visibleJunctionIds = new Set();
  for (const pathway of pathways) {
    if (pathway.floorId && pathway.floorId !== floor.id && pathway.conduitType !== "riser") continue;
    if (engineeringDetail) {
      visibleJunctionIds.add(pathway.startJunctionId);
      visibleJunctionIds.add(pathway.endJunctionId);
      continue;
    }
    const clipped = clippedSegment(pathway.start, pathway.end, floor.zMin, floor.zMax);
    if (!clipped || Math.hypot(
      clipped[1][0] - clipped[0][0],
      clipped[1][1] - clipped[0][1],
      clipped[1][2] - clipped[0][2]
    ) < 1e-6) continue;
    const geometry = new THREE.BufferGeometry().setFromPoints(
      clipped.map((point) => new THREE.Vector3(...point))
    );
    const material = new THREE.LineBasicMaterial({
      color: PATHWAY_COLORS[pathway.conduitType] ?? PATHWAY_COLORS.conduit,
    });
    const line = new THREE.Line(geometry, material);
    line.name = `pathway:${pathway.id}`;
    line.userData.pathwayVertexMap = {};
    for (const [junctionId, endpoint, vertexIndex] of [
      [pathway.startJunctionId, pathway.start, 0],
      [pathway.endJunctionId, pathway.end, 1],
    ]) {
      if (Math.hypot(
        clipped[vertexIndex][0] - endpoint[0],
        clipped[vertexIndex][1] - endpoint[1],
        clipped[vertexIndex][2] - endpoint[2]
      ) < 1e-6) {
        line.userData.pathwayVertexMap[junctionId] = [vertexIndex];
      }
    }
    group.add(line);
    visibleJunctionIds.add(pathway.startJunctionId);
    visibleJunctionIds.add(pathway.endJunctionId);
  }

  for (const junction of junctions) {
    if (!visibleJunctionIds.has(junction.id)) continue;
    if (junction.floorId && junction.floorId !== floor.id &&
      (junction.position[2] < floor.zMin || junction.position[2] > floor.zMax)) continue;
    const material = new THREE.MeshBasicMaterial({
      color: junction.id === selectedJunctionId
        ? 0xf97316
        : junction.kind === "riser-drop" ? PATHWAY_COLORS.riser : 0x0f172a,
    });
    const marker = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), material);
    marker.position.set(...junction.position);
    marker.name = `junction:${junction.id}`;
    marker.userData.junctionId = junction.id;
    marker.userData.editable = junction.editable ?? false;
    group.add(marker);
  }
  return group;
}

export function createDemoLinkModel(links = [], selectedLinkId = null) {
  const group = new THREE.Group();
  group.name = "network cable routes";
  for (const link of links) {
    if (!Array.isArray(link.routePoints) || link.routePoints.length < 2) continue;
    const geometry = new THREE.BufferGeometry().setFromPoints(
      link.routePoints.map((point) => new THREE.Vector3(...point))
    );
    const material = new THREE.LineBasicMaterial({
      color: LINK_COLORS[link.status] ?? LINK_COLORS.down,
      linewidth: 2,
    });
    const cable = new THREE.Line(geometry, material);
    cable.name = `cable:${link.id}`;
    cable.userData.linkId = link.id;
    cable.userData.junctionVertexMap = Object.fromEntries(
      (link.junctionIds ?? []).map((junctionId, index) => [junctionId, [index + 1]])
    );
    group.add(cable);
    if (selectedLinkId === link.id) {
      addCableSelectionHighlight(group, geometry, link.id);
    }
  }
  return group;
}

export function createDemoFloorModel(
  floorId,
  devices = DEMO_DEVICE_SEEDS,
  links = [],
  floors = DEMO_FLOORS,
  selectedDeviceId = null,
  deviceModels = {},
  { interactiveStyle = false, selectedLinkId = null } = {}
) {
  const floor = floors.find((item) => item.id === floorId);
  if (!floor) throw new Error(`Unknown floor: ${floorId}`);
  const group = new THREE.Group();
  group.name = `${floor.label} network overlay`;
  group.position.z = floor.zMin;

  if (DEMO_FLOORS.some((item) => item.id === floorId)) {
    addBox(
      group,
      10,
      6,
      0,
      20,
      12,
      0.15,
      interactiveStyle ? 0xffffff : 0xdbe4ec,
      interactiveStyle
        ? {
          map: getInteractiveFloorTileTexture(),
          roughness: 0.38,
          metalness: 0.04,
        }
        : {}
    );
    const wallColor = interactiveStyle ? 0xf7f7f4 : 0xcbd5e1;
    const wallMaterial = interactiveStyle ? { roughness: 0.88 } : {};
    addBox(group, 10, 0, 0, 20, 0.18, 3.2, wallColor, wallMaterial);
    addBox(group, 10, 12, 0, 20, 0.18, 3.2, wallColor, wallMaterial);
    addBox(group, 0, 6, 0, 0.18, 12, 3.2, wallColor, wallMaterial);
    addBox(group, 20, 6, 0, 0.18, 12, 3.2, wallColor, wallMaterial);
    addBox(group, 6, 4.1, 0, 0.12, 3.8, 3.2, wallColor, wallMaterial);
    addBox(group, 14, 7.8, 0, 0.12, 4.2, 3.2, wallColor, wallMaterial);
  }

  for (const device of devices.filter((item) => item.floorId === floorId)) {
    const [x, y, z] = device.transform?.position ?? device.position;
    const rotation = device.transform?.rotation ?? [0, 0, 0];
    const scale = device.transform?.scale ?? [1, 1, 1];
    const wireless = device.kind === "wireless-ap";
    const deviceGroup = new THREE.Group();
    deviceGroup.name = `${device.name} (${device.id})`;
    deviceGroup.userData.deviceId = device.id;
    deviceGroup.position.set(x, y, z);
    deviceGroup.rotation.set(...rotation);
    deviceGroup.scale.set(...scale);
    const deviceModel = deviceModels[device.profileId];
    if (deviceModel) {
      const modelOrientation = new THREE.Group();
      modelOrientation.rotation.x = DEVICE_MODEL_Y_UP_TO_Z_UP;
      modelOrientation.add(cloneDeviceModel(deviceModel));
      deviceGroup.add(modelOrientation);
    } else {
      addBox(
        deviceGroup,
        0,
        0,
        0,
        wireless ? 0.65 : 0.9,
        wireless ? 0.65 : 0.6,
        wireless ? 0.12 : 0.45,
        DEVICE_COLORS[device.kind],
        device.id === selectedDeviceId
          ? {
            emissive: 0x1d4ed8,
            emissiveIntensity: 0.25,
            ...(interactiveStyle ? { roughness: 0.48, metalness: 0.22 } : {}),
          }
          : interactiveStyle ? { roughness: 0.48, metalness: 0.22 } : {}
      );
    }
    group.add(deviceGroup);
  }
  addFloorCableRoutes(group, floor, links, selectedLinkId);
  return group;
}
