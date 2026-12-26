import * as THREE from "three";

const DEFAULT_BOUNDS = { x: 0, y: 0, width: 1000, height: 600 };
const EDGE_THRESHOLD_DEGREES = 20;
const PLAN_MARGIN = 12;
const FALLBACK_WORLD_BOUNDS = { minX: 0, minY: 0, maxX: 20, maxY: 12 };

export function createFloorplanProjection(
  objects,
  targetBounds = DEFAULT_BOUNDS
) {
  const meshes = [];
  const worldBounds = new THREE.Box3();

  for (const object of objects) {
    object.updateWorldMatrix(true, true);
    object.traverse((child) => {
      if (!child.isMesh || !child.geometry?.attributes?.position) return;
      const bounds = new THREE.Box3().setFromObject(child);
      worldBounds.union(bounds);
      meshes.push(child);
    });
  }

  const hasGeometry = meshes.length > 0 && !worldBounds.isEmpty();
  const geometryWidth = hasGeometry ? worldBounds.max.x - worldBounds.min.x : 0;
  const geometryHeight = hasGeometry ? worldBounds.max.y - worldBounds.min.y : 0;
  const useGeometry = hasGeometry && geometryWidth > 0 && geometryHeight > 0;
  const minX = useGeometry ? worldBounds.min.x : FALLBACK_WORLD_BOUNDS.minX;
  const minY = useGeometry ? worldBounds.min.y : FALLBACK_WORLD_BOUNDS.minY;
  const maxX = useGeometry ? worldBounds.max.x : FALLBACK_WORLD_BOUNDS.maxX;
  const maxY = useGeometry ? worldBounds.max.y : FALLBACK_WORLD_BOUNDS.maxY;
  const width = maxX - minX;
  const height = maxY - minY;
  const scale = Math.min(
    (targetBounds.width - PLAN_MARGIN * 2) / width,
    (targetBounds.height - PLAN_MARGIN * 2) / height
  );
  const renderedWidth = width * scale;
  const renderedHeight = height * scale;
  const offsetX = targetBounds.x + (targetBounds.width - renderedWidth) / 2;
  const offsetY = targetBounds.y + (targetBounds.height - renderedHeight) / 2;
  const toFloorplan = ([x, y]) => [
    offsetX + (x - minX) * scale,
    offsetY + (maxY - y) * scale,
  ];
  const toWorld = ([x, y]) => [
    minX + (x - offsetX) / scale,
    maxY - (y - offsetY) / scale,
  ];
  const lines = [];

  if (useGeometry) {
    for (const mesh of meshes) {
      const edges = new THREE.EdgesGeometry(mesh.geometry, EDGE_THRESHOLD_DEGREES);
      const positions = edges.attributes.position;
      if (!positions) {
        edges.dispose();
        continue;
      }
      for (let index = 0; index < positions.count; index += 2) {
        const start = new THREE.Vector3().fromBufferAttribute(positions, index)
          .applyMatrix4(mesh.matrixWorld);
        const end = new THREE.Vector3().fromBufferAttribute(positions, index + 1)
          .applyMatrix4(mesh.matrixWorld);
        const projectedStart = toFloorplan([start.x, start.y]);
        const projectedEnd = toFloorplan([end.x, end.y]);
        if (Math.hypot(
          projectedEnd[0] - projectedStart[0],
          projectedEnd[1] - projectedStart[1]
        ) <= 0.01) continue;
        lines.push([projectedStart, projectedEnd]);
      }
      edges.dispose();
    }
  }

  return { lines, toFloorplan, toWorld };
}

export function projectFloorplanEdges(objects, targetBounds = DEFAULT_BOUNDS) {
  return createFloorplanProjection(objects, targetBounds).lines;
}
