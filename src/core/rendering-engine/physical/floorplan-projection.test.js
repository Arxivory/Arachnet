import * as THREE from "three";
import {
  createFloorplanProjection,
  projectFloorplanEdges,
} from "./floorplan-projection";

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

test("maps device world positions to the same flipped and scaled floor-plan coordinates", () => {
  const floorModel = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(20, 10, 3));
  mesh.position.set(15, 7, 1.5);
  floorModel.add(mesh);

  const projection = createFloorplanProjection([floorModel]);
  const planPosition = projection.toFloorplan([15, 7]);
  const worldPosition = projection.toWorld(planPosition);

  expect(planPosition[1]).toBeCloseTo(300);
  expect(worldPosition[0]).toBeCloseTo(15);
  expect(worldPosition[1]).toBeCloseTo(7);
  expect(projection.toFloorplan([15, 8])[1]).toBeLessThan(planPosition[1]);
});
