import { fireEvent, render, screen } from "@testing-library/react";
import PropertiesPanel from "../PropertiesPanel";
import DeviceTransformPanel from "./DeviceTransformPanel";

const device = {
  id: "device-1",
  name: "Router",
  transform: {
    position: [1, 2, 3],
    rotation: [0, Math.PI / 2, 0],
    scale: [1, 1, 1],
  },
  model: "Cisco ISR",
  kind: "router",
  ports: new Map(),
  interfaces: new Map(),
};

test("edits position, degree-based rotation, and scale through the shared transform callback", () => {
  const onChange = jest.fn();
  render(
    <DeviceTransformPanel
      device={device}
      mode="translate"
      onModeChange={jest.fn()}
      onChange={onChange}
    />
  );

  fireEvent.change(screen.getByRole("spinbutton", { name: "Position (m) X" }), {
    target: { value: "4.5" },
  });
  expect(onChange).toHaveBeenLastCalledWith("device-1", {
    position: [4.5, 2, 3],
    rotation: [0, Math.PI / 2, 0],
    scale: [1, 1, 1],
  });

  fireEvent.change(screen.getByRole("spinbutton", { name: "Rotation (°) Y" }), {
    target: { value: "180" },
  });
  expect(onChange.mock.calls[1][1].rotation).toEqual([0, Math.PI, 0]);

  fireEvent.change(screen.getByRole("spinbutton", { name: "Scale Z" }), {
    target: { value: "1.5" },
  });
  expect(onChange.mock.calls[2][1].scale).toEqual([1, 1, 1.5]);
});

test("keeps transform controls in the selected device Properties panel", () => {
  const { rerender } = render(
    <PropertiesPanel
      device={device}
      showSpatialTransform
      gizmoMode="translate"
      onGizmoModeChange={jest.fn()}
      onTransformChange={jest.fn()}
    />
  );

  expect(screen.getByRole("region", { name: "Properties" }))
    .toContainElement(screen.getByRole("region", { name: "Device transform" }));

  rerender(<PropertiesPanel device={null} showSpatialTransform />);
  expect(screen.queryByRole("region", { name: "Device transform" })).not.toBeInTheDocument();
});
