import { Physical2DRenderer } from "./physical-2d-renderer";

test("draws the selected physical cable with a distinct underlay", () => {
  const strokes = [];
  const context = {
    setTransform: jest.fn(),
    clearRect: jest.fn(),
    scale: jest.fn(),
    beginPath: jest.fn(),
    moveTo: jest.fn(),
    lineTo: jest.fn(),
    stroke() {
      strokes.push({ color: this.strokeStyle, width: this.lineWidth });
    },
  };
  const renderer = new Physical2DRenderer({
    getContext: () => context,
    width: 100,
    height: 100,
  });

  renderer.render({
    links: [{
      id: "cable-1",
      status: "up",
      floorplanPoints: [[0, 0], [10, 10]],
    }],
    transform: { toViewport: (point) => point },
  }, { selectedLinkId: "cable-1" });

  expect(strokes).toEqual([
    { color: "rgba(125, 211, 252, 0.48)", width: 5 },
    { color: "#0284c7", width: 2 },
  ]);
});
