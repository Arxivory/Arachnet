import * as THREE from "three";
import { projectFloorplanEdges } from "./floorplan-projection";

test("projects imported mesh edges into a bounded top-down floor plan", () => {
  const floorModel = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(10, 4, 3));
  mesh.position.set(5, 8, 1.5);
  floorModel.add(mesh);

  const lines = projectFloorplanEdges([floorModel]);
  const coordinates = lines.flat(2);
  const xCoordinates = coordinates.filter((_, index) => index % 2 === 0);
  const yCoordinates = coordinates.filter((_, index) => index % 2 === 1);

  expect(lines.length).toBeGreaterThan(0);
  expect(Math.min(...xCoordinates)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...xCoordinates)).toBeLessThanOrEqual(1000);
  expect(Math.min(...yCoordinates)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...yCoordinates)).toBeLessThanOrEqual(600);
});

test("returns no floor plan when no mesh geometry is available", () => {
  expect(projectFloorplanEdges([])).toEqual([]);
});
