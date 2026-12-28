import * as THREE from "three";

const AXIS_Y = new THREE.Vector3(0, 1, 0);
const MIN_SEGMENT_LENGTH = 1e-5;

function createMaterials() {
  return {
    conduit: new THREE.MeshStandardMaterial({
      color: 0x475569,
      metalness: 0.62,
      roughness: 0.38,
    }),
    pvc: new THREE.MeshStandardMaterial({
      color: 0x2563eb,
      metalness: 0.05,
      roughness: 0.48,
    }),
    tray: new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.78,
      roughness: 0.32,
    }),
    trayEdge: new THREE.MeshStandardMaterial({
      color: 0x64748b,
      metalness: 0.78,
      roughness: 0.3,
    }),
    slot: new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.55,
      roughness: 0.48,
    }),
    fitting: new THREE.MeshStandardMaterial({
      color: 0xb6c1cd,
      metalness: 0.8,
      roughness: 0.28,
    }),
    fastener: new THREE.MeshStandardMaterial({
      color: 0x475569,
      metalness: 0.85,
      roughness: 0.24,
    }),
  };
}

function addBox(parent, name, size, position, material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.name = name;
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

function createSegmentFrame(start, end) {
  const startVector = new THREE.Vector3(...start);
  const endVector = new THREE.Vector3(...end);
  const direction = endVector.clone().sub(startVector);
  const length = direction.length();
  if (length <= MIN_SEGMENT_LENGTH) return null;
  direction.normalize();

  const frame = new THREE.Group();
  frame.position.copy(startVector).add(endVector).multiplyScalar(0.5);
  frame.quaternion.setFromUnitVectors(AXIS_Y, direction);
  frame.userData.length = length;
  frame.userData.baseLength = length;
  frame.userData.startPosition = startVector.toArray();
  frame.userData.endPosition = endVector.toArray();
  frame.userData.isPathwayFrame = true;
  return frame;
}

function addCylinder(parent, name, length, radius, material, position = [0, 0, 0]) {
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, length, 16),
    material
  );
  mesh.name = name;
  mesh.position.set(...position);
  parent.add(mesh);
  return mesh;
}

function addConduit(parent, pathway, materials) {
  const frame = createSegmentFrame(pathway.start, pathway.end);
  if (!frame) return null;
  frame.userData.startJunctionId = pathway.startJunctionId;
  frame.userData.endJunctionId = pathway.endJunctionId;
  const length = frame.userData.length;
  const radius = pathway.conduitType === "pvc-conduit" ? 0.025 : 0.022;
  const material = pathway.conduitType === "pvc-conduit" ? materials.pvc : materials.conduit;
  addCylinder(frame, "conduit-body", length, radius, material);
  const couplingLength = Math.min(0.09, length * 0.12);
  for (const y of [-length / 2 + couplingLength / 2, length / 2 - couplingLength / 2]) {
    addCylinder(frame, "conduit-coupling", couplingLength, radius * 1.22, materials.fitting, [0, y, 0]);
  }
  parent.add(frame);
  return frame;
}

function addCableTray(parent, pathway, materials, ladder = false) {
  const frame = createSegmentFrame(pathway.start, pathway.end);
  if (!frame) return null;
  frame.userData.startJunctionId = pathway.startJunctionId;
  frame.userData.endJunctionId = pathway.endJunctionId;
  const length = frame.userData.length;
  const width = 0.3;
  const railHeight = 0.055;
  const wallThickness = 0.006;
  const baseThickness = 0.004;

  if (ladder) {
    for (const x of [-width / 2 + 0.015, width / 2 - 0.015]) {
      addBox(frame, "ladder-side-rail", [0.03, length, railHeight], [x, 0, railHeight / 2], materials.trayEdge);
    }
    const rungSpacing = 0.25;
    const rungCount = Math.max(1, Math.floor(length / rungSpacing));
    for (let index = 0; index <= rungCount; index += 1) {
      const y = -length / 2 + (length * index) / rungCount;
      addBox(frame, "ladder-rung", [width - 0.045, 0.014, 0.014], [0, y, 0.007], materials.fitting);
    }
  } else {
    addBox(
      frame,
      "tray-bottom",
      [width - wallThickness * 2, length, baseThickness],
      [0, 0, baseThickness / 2],
      materials.tray
    );
    for (const x of [-width / 2 + wallThickness / 2, width / 2 - wallThickness / 2]) {
      addBox(
        frame,
        "tray-side-rail",
        [wallThickness, length, railHeight],
        [x, 0, railHeight / 2],
        materials.trayEdge
      );
      addBox(
        frame,
        "tray-lip",
        [0.012, length, 0.008],
        [x + Math.sign(x) * 0.008, 0, railHeight],
        materials.fitting
      );
    }
    const perforationSpacing = 0.24;
    const perforationCount = Math.floor(length / perforationSpacing);
    for (let index = 0; index < perforationCount; index += 1) {
      const y = -length / 2 + (length * (index + 0.5)) / perforationCount;
      for (const x of [-0.07, 0.07]) {
        addBox(frame, "tray-perforation", [0.032, 0.09, 0.001], [x, y, baseThickness + 0.001], materials.slot);
      }
    }
  }
  parent.add(frame);
  return frame;
}

function addRiser(parent, pathway, materials) {
  const frame = createSegmentFrame(pathway.start, pathway.end);
  if (!frame) return null;
  frame.userData.startJunctionId = pathway.startJunctionId;
  frame.userData.endJunctionId = pathway.endJunctionId;
  const length = frame.userData.length;
  const pipeCount = 3;
  const spacing = 0.075;
  const radius = 0.02;
  for (let index = 0; index < pipeCount; index += 1) {
    const x = (index - (pipeCount - 1) / 2) * spacing;
    addCylinder(frame, "riser-conduit", length, radius, materials.conduit, [x, 0, 0]);
    const collarLength = Math.min(0.055, length * 0.08);
    for (const y of [-length / 2 + collarLength / 2, length / 2 - collarLength / 2]) {
      addCylinder(
        frame,
        "riser-collar",
        collarLength,
        radius * 1.2,
        materials.fitting,
        [x, y, 0]
      );
    }
  }
  const supportCount = Math.floor(length / 1.2);
  for (let index = 1; index <= supportCount; index += 1) {
    const y = -length / 2 + (length * index) / (supportCount + 1);
    addBox(frame, "riser-support", [spacing * (pipeCount + 1), 0.035, 0.035], [0, y, -0.02], materials.trayEdge);
  }
  parent.add(frame);
  return frame;
}

function addJunctionFittings(parent, junctions, pathways, materials) {
  const degreeByJunction = new Map();
  const kindsByJunction = new Map();
  for (const pathway of pathways) {
    for (const junctionId of [pathway.startJunctionId, pathway.endJunctionId]) {
      if (!junctionId) continue;
      degreeByJunction.set(junctionId, (degreeByJunction.get(junctionId) ?? 0) + 1);
      const kinds = kindsByJunction.get(junctionId) ?? new Set();
      kinds.add(pathway.conduitType);
      kindsByJunction.set(junctionId, kinds);
    }
  }

  for (const junction of junctions) {
    const degree = degreeByJunction.get(junction.id) ?? 0;
    if (degree < 2) continue;
    const kinds = kindsByJunction.get(junction.id);
    const position = new THREE.Vector3(...junction.position);
    if ([...kinds].some((kind) => kind === "metal-tray" || kind === "ladder-rack")) {
      const fitting = new THREE.Mesh(
        new THREE.BoxGeometry(0.34, 0.34, degree > 2 ? 0.025 : 0.018),
        materials.fitting
      );
      fitting.name = degree > 2 ? "tray-intersection-fitting" : "tray-bend-fitting";
      fitting.userData.junctionId = junction.id;
      fitting.userData.junctionOffset = [0, 0, 0.035];
      fitting.position.copy(position).add(new THREE.Vector3(0, 0, 0.035));
      parent.add(fitting);
      for (const [x, y] of [[-0.13, -0.13], [-0.13, 0.13], [0.13, -0.13], [0.13, 0.13]]) {
        const bolt = new THREE.Mesh(
          new THREE.CylinderGeometry(0.008, 0.008, 0.006, 8),
          materials.fastener
        );
        bolt.name = "fitting-fastener";
        bolt.userData.junctionId = junction.id;
        bolt.userData.junctionOffset = [x, y, 0.05];
        bolt.position.copy(position).add(new THREE.Vector3(x, y, 0.05));
        parent.add(bolt);
      }
    } else {
      const fitting = new THREE.Mesh(
        new THREE.SphereGeometry(degree > 2 ? 0.045 : 0.035, 12, 8),
        materials.fitting
      );
      fitting.name = degree > 2 ? "conduit-junction-fitting" : "conduit-elbow-fitting";
      fitting.userData.junctionId = junction.id;
      fitting.position.copy(position);
      parent.add(fitting);
    }
  }
}

export function createEngineeringPathwayModel(junctions = [], pathways = [], floor) {
  const group = new THREE.Group();
  group.name = `${floor.label} engineering cable pathways`;
  const visiblePathways = pathways.filter((pathway) =>
    (!pathway.floorId || pathway.floorId === floor.id || pathway.conduitType === "riser") &&
    Math.max(pathway.start[2], pathway.end[2]) >= floor.zMin &&
    Math.min(pathway.start[2], pathway.end[2]) <= floor.zMax
  );
  if (visiblePathways.length === 0) return group;
  const materials = createMaterials();
  const visibleJunctionIds = new Set();

  for (const pathway of visiblePathways) {
    const segment = new THREE.Group();
    segment.name = `pathway:${pathway.id}`;
    segment.userData.pathwayStartJunctionId = pathway.startJunctionId;
    segment.userData.pathwayEndJunctionId = pathway.endJunctionId;
    switch (pathway.conduitType) {
      case "pvc-conduit":
      case "metal-conduit":
      case "conduit":
        addConduit(segment, pathway, materials);
        break;
      case "metal-tray":
        addCableTray(segment, pathway, materials);
        break;
      case "ladder-rack":
        addCableTray(segment, pathway, materials, true);
        break;
      case "riser":
        addRiser(segment, pathway, materials);
        break;
      default:
        addConduit(segment, pathway, materials);
    }
    group.add(segment);
    visibleJunctionIds.add(pathway.startJunctionId);
    visibleJunctionIds.add(pathway.endJunctionId);
  }

  addJunctionFittings(
    group,
    junctions.filter((junction) => visibleJunctionIds.has(junction.id)),
    visiblePathways,
    materials
  );
  return group;
}

export function createPathwayPreviewIndex(root) {
  const index = {
    junctionObjects: new Map(),
    frames: new Map(),
    lines: new Map(),
  };
  root?.traverse((object) => {
    if (object.userData.junctionId) {
      const objects = index.junctionObjects.get(object.userData.junctionId) ?? [];
      objects.push(object);
      index.junctionObjects.set(object.userData.junctionId, objects);
    }
    if (object.userData.isPathwayFrame) {
      for (const junctionId of [
        object.userData.startJunctionId,
        object.userData.endJunctionId,
      ]) {
        if (!junctionId) continue;
        const frames = index.frames.get(junctionId) ?? [];
        frames.push(object);
        index.frames.set(junctionId, frames);
      }
    }
    if (object.isLine && object.userData.pathwayVertexMap) {
      for (const junctionId of Object.keys(object.userData.pathwayVertexMap)) {
        const lines = index.lines.get(junctionId) ?? [];
        lines.push(object);
        index.lines.set(junctionId, lines);
      }
    }
  });
  return index;
}

export function updatePathwayJunctionPreview(index, junctionId, nextPosition) {
  const position = new THREE.Vector3(...nextPosition);
  for (const object of index?.junctionObjects.get(junctionId) ?? []) {
    object.position.copy(position).add(
      new THREE.Vector3(...(object.userData.junctionOffset ?? [0, 0, 0]))
    );
  }
  for (const object of index?.frames.get(junctionId) ?? []) {
    const start = new THREE.Vector3(...object.userData.startPosition);
    const end = new THREE.Vector3(...object.userData.endPosition);
    if (object.userData.startJunctionId === junctionId) start.copy(position);
    if (object.userData.endJunctionId === junctionId) end.copy(position);
    const direction = end.clone().sub(start);
    const length = direction.length();
    if (length <= MIN_SEGMENT_LENGTH) continue;
    object.position.copy(start).add(end).multiplyScalar(0.5);
    object.quaternion.setFromUnitVectors(AXIS_Y, direction.normalize());
    object.scale.y = length / object.userData.baseLength;
    object.userData.startPosition = start.toArray();
    object.userData.endPosition = end.toArray();
  }
  for (const object of index?.lines.get(junctionId) ?? []) {
    const indices = object.userData.pathwayVertexMap[junctionId] ?? [];
    const attribute = object.geometry.getAttribute("position");
    for (const vertexIndex of indices) {
      attribute.setXYZ(vertexIndex, position.x, position.y, position.z);
    }
    attribute.needsUpdate = true;
    object.geometry.computeBoundingSphere();
  }
}

export function createCablePreviewIndex(root) {
  const index = new Map();
  root?.traverse((object) => {
    for (const junctionId of Object.keys(object.userData.junctionVertexMap ?? {})) {
      const objects = index.get(junctionId) ?? [];
      objects.push(object);
      index.set(junctionId, objects);
    }
  });
  return index;
}

export function updateCableJunctionPreview(index, junctionId, nextPosition) {
  const position = new THREE.Vector3(...nextPosition);
  for (const object of index?.get(junctionId) ?? []) {
    const indices = object.userData.junctionVertexMap?.[junctionId] ?? [];
    if (indices.length === 0 || !object.geometry) continue;
    const attribute = object.geometry.getAttribute("position");
    for (const index of indices) attribute.setXYZ(index, position.x, position.y, position.z);
    attribute.needsUpdate = true;
    object.geometry.computeBoundingSphere();
  }
}
