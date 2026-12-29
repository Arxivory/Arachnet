import {
  clampGridDivisions,
  createPathwayGrid,
  getPathwayDrawingBounds,
  isInsidePathwayBounds,
  rotateDraftPoints,
  snapPositionToGrid,
} from "./pathway-drawing";

test("clamps grid division count to supported limits", () => {
  expect(clampGridDivisions(1)).toBe(2);
  expect(clampGridDivisions(201)).toBe(200);
  expect(clampGridDivisions("20.6")).toBe(21);
  expect(clampGridDivisions("invalid")).toBe(2);
});

test("uses the building bounds with a margin and a bounded demo fallback", () => {
  expect(getPathwayDrawingBounds(
    { id: "floor-1" },
    [],
    [{ floorId: "floor-1", position: [4, 5, 0] }],
    []
  )).toEqual({ minX: -0.5, maxX: 20.5, minY: -0.5, maxY: 12.5 });
  expect(getPathwayDrawingBounds({ id: "floor-1" })).toEqual({
    minX: 0,
    maxX: 20,
    minY: 0,
    maxY: 12,
  });
});

test("snaps placement to the configured grid and rejects positions beyond its bounds", () => {
  const bounds = { minX: 0, maxX: 20, minY: 0, maxY: 12 };
  expect(snapPositionToGrid([3.2, 4.9, 2.7], bounds, 20))
    .toEqual([3, 5, 2.7]);
  expect(isInsidePathwayBounds([20, 12, 0], bounds)).toBe(true);
  expect(isInsidePathwayBounds([20.1, 12, 0], bounds)).toBe(false);
});

test("rotates draft coordinates around their first junction without changing elevation", () => {
  expect(rotateDraftPoints([[1, 1, 2], [2, 1, 3]], 90)[1][0]).toBeCloseTo(1);
  expect(rotateDraftPoints([[1, 1, 2], [2, 1, 3]], 90)[1][1]).toBeCloseTo(2);
  expect(rotateDraftPoints([[1, 1, 2], [2, 1, 3]], 90)[1][2]).toBe(3);
});

test("creates a finite grid with a configurable division limit", () => {
  const grid = createPathwayGrid(
    { minX: 0, maxX: 20, minY: 0, maxY: 12 },
    20,
    2.9
  );

  expect(grid.name).toBe("manual pathway drawing grid");
  expect(grid.geometry.getAttribute("position").count).toBeGreaterThan(0);
  expect(Array.from(grid.geometry.getAttribute("position").array)
    .every(Number.isFinite)).toBe(true);
});
