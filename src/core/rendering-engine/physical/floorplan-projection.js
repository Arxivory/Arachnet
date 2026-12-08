import * as THREE from "three";

const DEFAULT_BOUNDS = { x: 0, y: 0, width: 1000, height: 600 };
const EDGE_THRESHOLD_DEGREES = 20;
const PLAN_MARGIN = 12;

export function projectFloorplanEdges(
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

  if (meshes.length === 0 || worldBounds.isEmpty()) return [];
  const width = worldBounds.max.x - worldBounds.min.x;
  const height = worldBounds.max.y - worldBounds.min.y;
  if (width <= 0 || height <= 0) return [];

  const scale = Math.min(
    (targetBounds.width - PLAN_MARGIN * 2) / width,
    (targetBounds.height - PLAN_MARGIN * 2) / height
  );
  const renderedWidth = width * scale;
  const renderedHeight = height * scale;
  const offsetX = targetBounds.x + (targetBounds.width - renderedWidth) / 2;
  const offsetY = targetBounds.y + (targetBounds.height - renderedHeight) / 2;
  const project = (point) => [
    offsetX + (point.x - worldBounds.min.x) * scale,
    offsetY + (worldBounds.max.y - point.y) * scale,
  ];
  const lines = [];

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
      const projectedStart = project(start);
      const projectedEnd = project(end);
      if (Math.hypot(
        projectedEnd[0] - projectedStart[0],
        projectedEnd[1] - projectedStart[1]
      ) <= 0.01) continue;
      lines.push([projectedStart, projectedEnd]);
    }
    edges.dispose();
  }

  return lines;
}
