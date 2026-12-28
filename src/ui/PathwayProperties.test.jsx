import { fireEvent, render, screen } from "@testing-library/react";
import PathwayProperties from "./PathwayProperties";

test("commits an edited junction position and exposes point deletion", () => {
  const onPositionChange = jest.fn();
  const onDeleteJunction = jest.fn();
  render(
    <PathwayProperties
      junction={{
        id: "junction-1",
        floorId: "floor-1",
        position: [1, 2, 3],
        connectedSegmentIds: ["segment-1"],
        editable: true,
      }}
      floors={[{ id: "floor-1", label: "Level 1" }]}
      onPositionChange={onPositionChange}
      onDeleteJunction={onDeleteJunction}
    />
  );

  fireEvent.change(screen.getByRole("spinbutton", { name: "Junction position X" }), {
    target: { value: "4.5" },
  });
  fireEvent.blur(screen.getByRole("spinbutton", { name: "Junction position X" }));
  expect(onPositionChange).toHaveBeenCalledWith("junction-1", [4.5, 2, 3]);
  fireEvent.click(screen.getByRole("button", { name: "Delete point" }));
  expect(onDeleteJunction).toHaveBeenCalledWith("junction-1");
});

test("saves pathway capacity and fill settings", () => {
  const onUpdatePathway = jest.fn();
  render(
    <PathwayProperties
      pathway={{
        id: "segment-1",
        floorId: "floor-1",
        conduitType: "metal-tray",
        capacityMm2: 1000,
        maxFillRatio: 0.4,
        usedCrossSectionMm2: 100,
        editable: true,
      }}
      floors={[{ id: "floor-1", label: "Level 1" }]}
      onUpdatePathway={onUpdatePathway}
    />
  );

  fireEvent.change(screen.getByRole("spinbutton", { name: "Verified capacity (mm²)" }), {
    target: { value: "1500" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save pathway settings" }));
  expect(onUpdatePathway).toHaveBeenCalledWith("segment-1", {
    conduitType: "metal-tray",
    capacityMm2: 1500,
    maxFillRatio: 0.4,
  });
});

test("edits a connected segment configuration while a junction is selected", () => {
  const onUpdatePathway = jest.fn();
  render(
    <PathwayProperties
      junction={{
        id: "junction-1",
        floorId: "floor-1",
        position: [1, 2, 3],
        connectedSegmentIds: ["segment-1"],
        editable: true,
      }}
      connectedPathways={[{
        id: "segment-1",
        floorId: "floor-1",
        conduitType: "metal-tray",
        capacityMm2: 1000,
        maxFillRatio: 0.4,
        usedCrossSectionMm2: 0,
        editable: true,
      }]}
      floors={[{ id: "floor-1", label: "Level 1" }]}
      onUpdatePathway={onUpdatePathway}
    />
  );

  fireEvent.click(screen.getByText(/metal-tray · segment-1/));
  fireEvent.change(screen.getByRole("spinbutton", { name: "Verified capacity (mm²)" }), {
    target: { value: "1800" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save pathway settings" }));

  expect(onUpdatePathway).toHaveBeenCalledWith("segment-1", {
    conduitType: "metal-tray",
    capacityMm2: 1800,
    maxFillRatio: 0.4,
  });
});
