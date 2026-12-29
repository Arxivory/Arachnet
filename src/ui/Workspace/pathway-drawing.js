import * as THREE from "three";

export const GRID_DIVISIONS_MIN = 2;
export const GRID_DIVISIONS_MAX = 200;

export function clampGridDivisions(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return GRID_DIVISIONS_MIN;
  return Math.min(GRID_DIVISIONS_MAX, Math.max(GRID_DIVISIONS_MIN, Math.round(parsed)));
}

export function getPathwayDrawingBounds(floor, importedModels = [], devices = [], pathways = []) {
  const bounds = new THREE.Box2();
  let hasFloorModel = false;
  const addPosition = (position) => {
    if (Array.isArray(position) && position.length >= 2 &&
      Number.isFinite(position[0]) && Number.isFinite(position[1])) {
      bounds.expandByPoint(new THREE.Vector2(position[0], position[1]));
    }
  };

  for (const model of importedModels) {
    if (model.floorId !== floor.id || !model.object3D) continue;
    const modelBounds = new THREE.Box3().setFromObject(model.object3D);
    if (!modelBounds.isEmpty()) {
      hasFloorModel = true;
      bounds.expandByPoint(new THREE.Vector2(modelBounds.min.x, modelBounds.min.y));
      bounds.expandByPoint(new THREE.Vector2(modelBounds.max.x, modelBounds.max.y));
    }
  }
  for (const device of devices) {
    if (device.floorId === floor.id) addPosition(device.transform?.position ?? device.position);
  }
  for (const pathway of pathways) {
    if (pathway.floorId !== floor.id) continue;
    addPosition(pathway.start);
    addPosition(pathway.end);
  }

  if (bounds.isEmpty()) {
    bounds.min.set(0, 0);
    bounds.max.set(20, 12);
  } else {
    if (!hasFloorModel) {
      bounds.expandByPoint(new THREE.Vector2(0, 0));
      bounds.expandByPoint(new THREE.Vector2(20, 12));
    }
    bounds.expandByScalar(0.5);
  }
  if (bounds.max.x - bounds.min.x < 1) bounds.max.x = bounds.min.x + 1;
  if (bounds.max.y - bounds.min.y < 1) bounds.max.y = bounds.min.y + 1;

  return {
    minX: bounds.min.x,
    maxX: bounds.max.x,
    minY: bounds.min.y,
    maxY: bounds.max.y,
  };
}

export function snapPositionToGrid(position, bounds, divisions) {
  const spacing = Math.max(
    bounds.maxX - bounds.minX,
    bounds.maxY - bounds.minY
  ) / clampGridDivisions(divisions);
  return [
    THREE.MathUtils.clamp(
      bounds.minX + Math.round((position[0] - bounds.minX) / spacing) * spacing,
      bounds.minX,
      bounds.maxX
    ),
    THREE.MathUtils.clamp(
      bounds.minY + Math.round((position[1] - bounds.minY) / spacing) * spacing,
      bounds.minY,
      bounds.maxY
    ),
    position[2],
  ];
}

export function rotateDraftPoints(points, degrees) {
  if (points.length < 2 || !Number.isFinite(degrees)) return points.map((point) => [...point]);
  const radians = THREE.MathUtils.degToRad(degrees);
  const cosine = Math.cos(radians);
  const sine = Math.sin(radians);
  const [originX, originY] = points[0];
  return points.map(([x, y, z], index) => {
    if (index === 0) return [x, y, z];
    const offsetX = x - originX;
    const offsetY = y - originY;
    return [
      originX + offsetX * cosine - offsetY * sine,
      originY + offsetX * sine + offsetY * cosine,
      z,
    ];
  });
}

export function createPathwayGrid(bounds, divisions, elevation) {
  const normalizedDivisions = clampGridDivisions(divisions);
  const spacing = Math.max(
    bounds.maxX - bounds.minX,
    bounds.maxY - bounds.minY
  ) / normalizedDivisions;
  const points = [];
  for (let x = bounds.minX; x <= bounds.maxX + spacing * 0.001; x += spacing) {
    points.push(x, bounds.minY, elevation, x, bounds.maxY, elevation);
  }
  for (let y = bounds.minY; y <= bounds.maxY + spacing * 0.001; y += spacing) {
    points.push(bounds.minX, y, elevation, bounds.maxX, y, elevation);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  const grid = new THREE.LineSegments(
    geometry,
    new THREE.LineBasicMaterial({
      color: 0x64748b,
      transparent: true,
      opacity: 0.24,
      depthWrite: false,
    })
  );
  grid.name = "manual pathway drawing grid";
  grid.renderOrder = 2;
  return grid;
}

export function isInsidePathwayBounds(position, bounds) {
  return position[0] >= bounds.minX && position[0] <= bounds.maxX &&
    position[1] >= bounds.minY && position[1] <= bounds.maxY;
}
