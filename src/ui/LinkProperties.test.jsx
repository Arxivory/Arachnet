import { fireEvent, render, screen } from "@testing-library/react";
import LinkProperties from "./LinkProperties";

const link = {
  id: "cable-1",
  status: "up",
  endpointA: { deviceName: "Switch A", portName: "Gi0/1" },
  endpointB: { deviceName: "Switch B", portName: "Gi0/2" },
  routedLengthMeters: 12.345,
  planarLengthMeters: 8.5,
  negotiatedSpeedMbps: 1000,
  maxConduitFillRatio: 0.25,
};

test("shows cable endpoints, actions, and physical measurement when requested", () => {
  const onDisconnect = jest.fn();
  const onSetStatus = jest.fn();
  render(
    <LinkProperties
      link={link}
      showPhysicalMeasurement
      onDisconnect={onDisconnect}
      onSetStatus={onSetStatus}
    />
  );

  expect(screen.getByText("Source: Switch A · Gi0/1")).toBeInTheDocument();
  expect(screen.getByText("Destination: Switch B · Gi0/2")).toBeInTheDocument();
  expect(screen.getByText("Physical Measurement Distance: 12.35 m")).toBeInTheDocument();
  expect(screen.getByText("Planar Distance: 8.50 m")).toBeInTheDocument();
  expect(screen.getByText("Maximum pathway fill: 25.0%")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Disable cable" }));
  expect(onSetStatus).toHaveBeenCalledWith("cable-1", "down");
  fireEvent.click(screen.getByRole("button", { name: "Disconnect cable" }));
  expect(onDisconnect).toHaveBeenCalledWith("cable-1");
});

test("does not show the physical measurement in non-3D modes", () => {
  render(<LinkProperties link={link} />);
  expect(screen.queryByText(/Physical Measurement Distance/)).not.toBeInTheDocument();
});
