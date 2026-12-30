import { fireEvent, render, screen } from "@testing-library/react";
import * as THREE from "three";
import LogicalModeView from "./LogicalModeView";
import PhysicalModeView from "./PhysicalModeView";
import { ApplicationStateManager } from "../state/application-state-manager";

const canvasContext = {
  setTransform: jest.fn(),
  clearRect: jest.fn(),
  scale: jest.fn(),
  beginPath: jest.fn(),
  moveTo: jest.fn(),
  lineTo: jest.fn(),
  stroke: jest.fn(),
};

beforeAll(() => {
  Object.defineProperty(window, "PointerEvent", { configurable: true, value: MouseEvent });
});

beforeEach(() => {
  jest.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(canvasContext);
});

afterEach(() => {
  jest.restoreAllMocks();
});

afterAll(() => {
  delete window.PointerEvent;
});

const router = {
  id: "router-1",
  name: "Edge router",
  model: "Cisco 1941",
  kind: "router",
  ports: new Map([["router-port", {}]]),
  floorplanPosition: [500, 300],
};

test("renders Logical nodes as library-style device tiles and pans the grid and topology together", () => {
  const { container } = render(
    <LogicalModeView devices={[router]} links={[]} interactionMode="pan" />
  );
  const surface = container.querySelector(".logical-surface");
  const node = screen.getAllByRole("button", { name: "Cisco 1941 network device" })[0];

  expect(node).toHaveClass("device-tile");
  expect(node.querySelector("svg")).toBeInTheDocument();

  fireEvent.pointerDown(surface, { button: 0, pointerId: 1, clientX: 10, clientY: 20 });
  fireEvent.pointerMove(surface, { pointerId: 1, clientX: 35, clientY: 45 });

  expect(surface).toHaveClass("is-panning");
  expect(surface).toHaveStyle({ "--grid-x": "25px", "--grid-y": "25px" });
  expect(container.querySelector(".logical-content")).toHaveStyle({
    transform: "translate(25px, 25px)",
  });
});

test("renders Physical nodes as library-style device tiles and supports pan mode", () => {
  const { container } = render(
    <PhysicalModeView
      floor={{ label: "Floor 1" }}
      devices={[router]}
      links={[]}
      placements={{ "router-1": { floorplanPosition: [500, 300] } }}
      interactionMode="pan"
    />
  );
  const surface = container.querySelector(".physical-surface");
  const node = screen.getByRole("button", { name: "Cisco 1941 network device" });

  expect(node).toHaveClass("device-tile");
  fireEvent.pointerDown(surface, { button: 0, pointerId: 2, clientX: 5, clientY: 8 });
  fireEvent.pointerMove(surface, { pointerId: 2, clientX: 15, clientY: 18 });

  expect(surface).toHaveClass("is-panning");
  expect(container.querySelector(".physical-content")).toHaveStyle({
    transform: "translate(10px, 10px)",
  });
});

test("does not substitute the demo plan when imported floor geometry is unavailable", () => {
  const { container } = render(
    <PhysicalModeView
      floor={{ label: "Imported Level 1", isBimImported: true }}
      devices={[]}
      links={[]}
    />
  );

  expect(container.querySelector(".floorplan-underlay")).not.toBeInTheDocument();
  expect(screen.getByText(/No usable floor-plan geometry/)).toBeInTheDocument();
});

test("projects only the current imported floor model into the Physical plan", () => {
  const floorId = "bim-import-floor-1";
  const floorModel = new THREE.Group();
  floorModel.add(new THREE.Mesh(new THREE.BoxGeometry(8, 5, 3)));
  canvasContext.stroke.mockClear();

  const { container } = render(
    <PhysicalModeView
      floor={{
        id: floorId,
        label: "Imported Level 1",
        zMin: 0,
        zMax: 3.2,
        isBimImported: true,
      }}
      devices={[]}
      links={[]}
      importedModels={[{ floorId, object3D: floorModel }]}
    />
  );

  expect(container.querySelector(".floorplan-underlay")).not.toBeInTheDocument();
  expect(screen.queryByText(/No usable floor-plan geometry/)).not.toBeInTheDocument();
  expect(canvasContext.stroke).toHaveBeenCalled();
});

test("previews Physical drags locally and commits only once when released", () => {
  const onMoveDevice = jest.fn();
  render(
    <PhysicalModeView
      floor={{ id: "floor-1", label: "Floor 1" }}
      devices={[{ ...router, floorId: "floor-1" }]}
      links={[]}
      placements={{ "router-1": { floorplanPosition: [500, 300] } }}
      onMoveDevice={onMoveDevice}
    />
  );
  const node = screen.getByRole("button", { name: "Cisco 1941 network device" });

  fireEvent.pointerDown(node, { button: 0, pointerId: 25, clientX: 450, clientY: 280 });
  fireEvent.pointerMove(node, { pointerId: 25, clientX: 470, clientY: 290 });
  expect(onMoveDevice).not.toHaveBeenCalled();
  fireEvent.pointerUp(node, { pointerId: 25, clientX: 470, clientY: 290 });

  expect(onMoveDevice).toHaveBeenCalledTimes(1);
  expect(onMoveDevice).toHaveBeenCalledWith(
    "router-1",
    "floorplan-2d",
    expect.any(Array),
    expect.any(Array)
  );
});

test("renders and moves Physical devices through the imported floor's world projection", () => {
  const floorId = "bim-import-floor-1";
  const floorModel = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(20, 10, 3));
  mesh.position.set(15, 7, 1.5);
  floorModel.add(mesh);
  const onMoveDevice = jest.fn();
  const device = {
    ...router,
    floorId,
    transform: { position: [15, 7, 0.4] },
  };
  const { container } = render(
    <PhysicalModeView
      floor={{ id: floorId, label: "Imported Level 1", isBimImported: true }}
      devices={[device]}
      links={[]}
      importedModels={[{ floorId, object3D: floorModel }]}
      onMoveDevice={onMoveDevice}
    />
  );

  const node = screen.getByRole("button", { name: "Cisco 1941 network device" });
  const nodeContainer = node.parentElement;
  expect(Number.parseFloat(nodeContainer.style.left)).toBeCloseTo(450);
  expect(Number.parseFloat(nodeContainer.style.top)).toBeCloseTo(280);

  fireEvent.pointerDown(node, { button: 0, pointerId: 24, clientX: 450, clientY: 280 });
  fireEvent.pointerMove(node, { pointerId: 24, clientX: 495, clientY: 320 });
  fireEvent.pointerUp(node, { pointerId: 24, clientX: 495, clientY: 320 });

  const [, , , spatialPosition] = onMoveDevice.mock.calls.at(-1);
  expect(spatialPosition[0]).toBeCloseTo(5 + (550 - 12) / 48.8);
  expect(spatialPosition[1]).toBeCloseTo(12 - (342.857142857 - 56) / 48.8);
});

test("groups overlapping Physical devices and lets the user inspect and select each one", () => {
  const devices = [
    { ...router, id: "router-1", name: "Router One", floorId: "floor-1" },
    { ...router, id: "switch-1", name: "Switch One", floorId: "floor-1", kind: "switch" },
  ];
  const onSelectDevice = jest.fn();
  const onMoveDevice = jest.fn();
  render(
    <PhysicalModeView
      floor={{ id: "floor-1", label: "Floor 1" }}
      devices={devices}
      links={[{
        id: "link-1",
        endpointA: { deviceId: "router-1" },
        endpointB: { deviceId: "switch-1", deviceName: "Switch One", portName: "Gi0/1" },
      }]}
      placements={{
        "router-1": { floorplanPosition: [500, 300] },
        "switch-1": { floorplanPosition: [500, 300] },
      }}
      onSelectDevice={onSelectDevice}
      onMoveDevice={onMoveDevice}
    />
  );

  fireEvent.click(screen.getByRole("button", { name: "2 stacked or overlapping network devices" }));
  expect(screen.getByRole("dialog", { name: "Overlapping devices" })).toBeInTheDocument();
  expect(screen.getByText(/Switch One · Gi0\/1/)).toBeInTheDocument();
  fireEvent.click(screen.getAllByRole("button", { name: "Unstack device" })[0]);
  expect(onMoveDevice).toHaveBeenCalledWith(
    "router-1",
    "floorplan-2d",
    expect.any(Array),
    expect.any(Array)
  );
  fireEvent.click(screen.getByRole("button", { name: /Router One/ }));

  expect(onSelectDevice).toHaveBeenCalledWith("router-1");
  expect(screen.queryByRole("dialog", { name: "Overlapping devices" })).not.toBeInTheDocument();
});

test("asks before stacking devices dropped on another Physical device", () => {
  const onMoveDevice = jest.fn();
  render(
    <PhysicalModeView
      floor={{ id: "floor-1", label: "Floor 1" }}
      devices={[
        { ...router, id: "router-1", floorId: "floor-1" },
        { ...router, id: "switch-1", name: "Switch One", kind: "switch", floorId: "floor-1" },
      ]}
      links={[]}
      placements={{
        "router-1": { floorplanPosition: [500, 300] },
        "switch-1": { floorplanPosition: [650, 300] },
      }}
      onMoveDevice={onMoveDevice}
    />
  );

  const node = screen.getAllByRole("button", { name: "Cisco 1941 network device" })[0];
  fireEvent.pointerDown(node, { button: 0, pointerId: 12, clientX: 450, clientY: 280 });
  fireEvent.pointerMove(node, { pointerId: 12, clientX: 585, clientY: 280 });
  expect(onMoveDevice).not.toHaveBeenCalled();
  fireEvent.pointerUp(node, { pointerId: 12, clientX: 585, clientY: 280 });

  expect(screen.getByRole("dialog", { name: "Confirm stacking" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Stack devices" }));
  expect(onMoveDevice).toHaveBeenLastCalledWith(
    "router-1",
    "floorplan-2d",
    [650, 300],
    [13.125, 6]
  );
});

test("moves a stacked Physical group as one unit", () => {
  const onMoveDevice = jest.fn();
  render(
    <PhysicalModeView
      floor={{ id: "floor-1", label: "Floor 1" }}
      devices={[
        { ...router, id: "router-1", floorId: "floor-1" },
        { ...router, id: "switch-1", name: "Switch One", kind: "switch", floorId: "floor-1" },
      ]}
      links={[]}
      placements={{
        "router-1": { floorplanPosition: [500, 300] },
        "switch-1": { floorplanPosition: [500, 300] },
      }}
      onMoveDevice={onMoveDevice}
    />
  );

  const stack = screen.getByRole("button", { name: "2 stacked or overlapping network devices" });
  fireEvent.pointerDown(stack, { button: 0, pointerId: 13, clientX: 450, clientY: 280 });
  fireEvent.pointerMove(stack, { pointerId: 13, clientX: 480, clientY: 300 });
  expect(onMoveDevice).not.toHaveBeenCalled();
  fireEvent.pointerUp(stack, { pointerId: 13, clientX: 480, clientY: 300 });

  expect(onMoveDevice).toHaveBeenCalledWith(
    "router-1",
    "floorplan-2d",
    expect.any(Array),
    expect.any(Array)
  );
  expect(onMoveDevice).toHaveBeenCalledWith(
    "switch-1",
    "floorplan-2d",
    expect.any(Array),
    expect.any(Array)
  );
  expect(screen.queryByRole("dialog", { name: "Overlapping devices" })).not.toBeInTheDocument();
});

test("connects devices with the Logical cable tool by selecting free ports", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    const first = state.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    const second = state.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    const snapshot = state.getSnapshot();
    const { container } = render(
      <LogicalModeView
        devices={snapshot.devices}
        links={snapshot.links}
        placements={snapshot.placements}
        onConnectEthernet={(portAId, portBId, options) =>
          state.connectEthernet(portAId, portBId, options)}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Cable" }));
    const deviceNodes = container.querySelectorAll(".network-device-node");
    fireEvent.pointerDown(deviceNodes[0], { button: 0, pointerId: 1 });
    fireEvent.click(screen.getByRole("button", { name: /GigabitEthernet0\/0 · copper/ }));
    fireEvent.pointerDown(deviceNodes[1], { button: 0, pointerId: 2 });
    fireEvent.click(screen.getByRole("button", { name: /GigabitEthernet0\/0 · copper/ }));

    expect(state.getSnapshot().links).toHaveLength(1);
    expect([...first.ports.values()][0].linkId).toBe(state.getSnapshot().links[0].id);
    expect([...second.ports.values()][0].linkId).toBe(state.getSnapshot().links[0].id);
    expect(container.querySelector(".logical-cable-status")).toHaveTextContent("Cable connected");
});

test("shows port indicators when hovering a logical cable", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    const first = state.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    const second = state.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    state.connectEthernet([...first.ports.values()][0].id, [...second.ports.values()][0].id);
    const snapshot = state.getSnapshot();
    const { container } = render(
      <LogicalModeView devices={snapshot.devices} links={snapshot.links} placements={snapshot.placements} />
    );
    const linkHitArea = container.querySelector(".logical-links-overlay line");

    fireEvent.mouseEnter(linkHitArea);

    expect(container.querySelectorAll(".logical-link-port-indicator")).toHaveLength(2);
    expect(container.querySelector(".logical-link-hover-label")).toHaveTextContent("GigabitEthernet0/0");
});

test("selects logical and physical cables from their rendered line hit areas", () => {
    const logicalState = new ApplicationStateManager({ seedDemoTopology: false });
    const logicalA = logicalState.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    const logicalB = logicalState.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    logicalState.connectEthernet(
      [...logicalA.ports.values()][0].id,
      [...logicalB.ports.values()][0].id,
      { autoRoute: false }
    );
    const logicalLink = logicalState.getSnapshot().links[0];
    const onSelectLogicalLink = jest.fn();
    const { container, rerender } = render(
      <LogicalModeView
        devices={logicalState.getSnapshot().devices}
        links={[logicalLink]}
        onSelectLink={onSelectLogicalLink}
      />
    );
    fireEvent.click(container.querySelector(".logical-links-overlay line"));
    expect(onSelectLogicalLink).toHaveBeenCalledWith(logicalLink.id);
    rerender(
      <LogicalModeView
        devices={logicalState.getSnapshot().devices}
        links={[logicalLink]}
        selectedLinkId={logicalLink.id}
      />
    );
    expect(container.querySelector(".logical-link-selected")).toBeInTheDocument();

    const onSelectPhysicalLink = jest.fn();
    const physicalLink = {
      id: "physical-cable",
      floorId: "floor-1",
      floorplanPoints: [[100, 100], [400, 300]],
      endpointA: { deviceName: "A" },
      endpointB: { deviceName: "B" },
    };
    const physical = render(
      <PhysicalModeView
        floor={{ id: "floor-1", label: "Floor 1" }}
        devices={[]}
        links={[physicalLink]}
        onSelectLink={onSelectPhysicalLink}
      />
    );
    fireEvent.click(physical.container.querySelector(".physical-link-hit"));
    expect(onSelectPhysicalLink).toHaveBeenCalledWith("physical-cable");
  });

test("keeps the Logical cable tool active while changing floors", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    const first = state.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    const second = state.addDeviceFromProfile("generic-desktop-pc", "floor-2");
    const allDevices = [first, second];
    const { container, rerender } = render(
      <LogicalModeView
        devices={[first]}
        allDevices={allDevices}
        links={[]}
        onConnectEthernet={(portAId, portBId, options) =>
          state.connectEthernet(portAId, portBId, options)}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Cable" }));
    fireEvent.pointerDown(container.querySelector(".network-device-node"), {
      button: 0,
      pointerId: 1,
    });
    fireEvent.click(screen.getByRole("button", { name: /GigabitEthernet0\/0 · copper/ }));

    rerender(
      <LogicalModeView
        devices={[second]}
        allDevices={allDevices}
        links={[]}
        onConnectEthernet={(portAId, portBId, options) =>
          state.connectEthernet(portAId, portBId, options)}
      />
    );

    expect(screen.getByRole("button", { name: "Cancel cable" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.pointerDown(container.querySelector(".network-device-node"), {
      button: 0,
      pointerId: 2,
    });
    fireEvent.click(screen.getByRole("button", { name: /GigabitEthernet0\/0 · copper/ }));

    expect(state.getSnapshot().links[0]).toMatchObject({
      floorId: null,
      endpointA: { floorId: "floor-1" },
      endpointB: { floorId: "floor-2" },
    });
});

test("shows a device-level indicator for links to other floors", () => {
    const onShowCrossFloorConnections = jest.fn();
    render(
      <LogicalModeView
        devices={[router]}
        links={[]}
        crossFloorConnections={{
          [router.id]: [{ linkId: "cross-link", floorId: "floor-2" }],
        }}
        onShowCrossFloorConnections={onShowCrossFloorConnections}
      />
    );

    fireEvent.click(screen.getByRole("button", {
      name: "1 other-floor connection for Edge router",
    }));
    expect(onShowCrossFloorConnections).toHaveBeenCalledWith(router.id);
});

test("deselects devices when the Logical or Physical workspace background is clicked", () => {
    const onSelectLogical = jest.fn();
    const logical = render(
      <LogicalModeView
        devices={[router]}
        links={[]}
        onSelectDevice={onSelectLogical}
      />
    );
    fireEvent.click(logical.container.querySelector(".logical-surface"));
    expect(onSelectLogical).toHaveBeenCalledWith(null);
    onSelectLogical.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Cisco 1941 network device" }));
    expect(onSelectLogical).not.toHaveBeenCalled();

    logical.unmount();
    const onSelectPhysical = jest.fn();
    const physical = render(
      <PhysicalModeView
        floor={{ label: "Floor 1" }}
        devices={[router]}
        links={[]}
        placements={{ "router-1": { floorplanPosition: [500, 300] } }}
        onSelectDevice={onSelectPhysical}
      />
    );
    fireEvent.click(physical.container.querySelector(".physical-surface"));
    expect(onSelectPhysical).toHaveBeenCalledWith(null);
    onSelectPhysical.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Cisco 1941 network device" }));
    expect(onSelectPhysical).not.toHaveBeenCalled();
});
