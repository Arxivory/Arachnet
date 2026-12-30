import { act, fireEvent, render, screen } from "@testing-library/react";
import { ViewController } from "../../core/rendering-engine";
import Toolbar from "../Toolbar/Toolbar";
import Workspace from "./Workspace";
import { ApplicationStateManager } from "../state/application-state-manager";

jest.mock("./LogicalModeView", () => (props) => (
  <>
    <div>Logical topology canvas</div>
    {Object.keys(props.crossFloorConnections ?? {}).map((deviceId) => (
      <button
        key={deviceId}
        type="button"
        onClick={() => props.onShowCrossFloorConnections(deviceId)}
      >
        Open other-floor connections
      </button>
    ))}
  </>
));
jest.mock("./PhysicalModeView", () => () => <div>Physical floorplan canvas</div>);
jest.mock("./CadModeView", () => (props) => (
  <div
    data-testid="cad-canvas"
    data-engineering-detail={String(props.engineeringDetail)}
    data-selected-pathway={props.selectedPathwayElement?.id ?? ""}
    data-selected-link={props.selectedLinkId ?? ""}
  >
    3D CAD canvas
    <button
      type="button"
      onClick={() => props.onSelectPathwayElement?.("junction", "junction-1")}
    >
      Select pathway junction
    </button>
    <button type="button" onClick={props.onClosePathwayEditor}>
      Close pathway editor
    </button>
  </div>
));
jest.mock("./InteractiveModeView", () => (props) => (
  <div
    data-testid="interactive-canvas"
    data-engineering-detail={String(props.engineeringDetail)}
    data-selected-link={props.selectedLinkId ?? ""}
  >
    Interactive building canvas
  </div>
));

function renderWorkspace() {
  const controller = new ViewController({ floorId: "floor-1" });
  render(
    <>
      <Toolbar viewController={controller} />
      <Workspace viewController={controller} />
    </>
  );
  return controller;
}

describe("rendering workspace UI", () => {
  test("shows a clean empty state when no BIM floors are loaded", () => {
    const controller = new ViewController();
    render(<Workspace viewController={controller} floors={[]} />);

    expect(screen.getByText("No building loaded")).toBeInTheDocument();
    expect(screen.getByText(/Import a BIM file to add floors/)).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Floor navigator" })).not.toBeInTheDocument();
    expect(screen.queryByText("Logical topology canvas")).not.toBeInTheDocument();
  });

  test("keeps the active renderer full-bleed with only compact floating floor controls", () => {
    renderWorkspace();
    const workspace = screen.getByRole("main", { name: "logical workspace" });
    const viewport = workspace.querySelector(".workspace-viewport");
    const floorNavigator = screen.getByRole("navigation", { name: "Floor navigator" });

    expect(workspace).toContainElement(viewport);
    expect(workspace).toContainElement(floorNavigator);
    expect(workspace.querySelector(".viewport-heading")).not.toBeInTheDocument();
    expect(screen.queryByText("Floor-isolated view")).not.toBeInTheDocument();
  });

  test("switches modes and updates active toolbar state", () => {
    renderWorkspace();

    expect(screen.getByText("Logical topology canvas")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Logical" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Select" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Pan" })).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(screen.getByRole("button", { name: "Physical" }));
    expect(screen.getByText("Physical floorplan canvas")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Physical" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "3D" }));
    expect(screen.getByText("3D CAD canvas")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pan" })).not.toBeInTheDocument();
  });

  test("passes engineering-detail preference to both 3D renderers", () => {
    const controller = new ViewController({ floorId: "floor-1" });
    render(
      <Workspace
        viewController={controller}
        engineeringDetail
      />
    );

    expect(screen.getByTestId("cad-canvas")).toHaveAttribute("data-engineering-detail", "true");
    act(() => controller.setMode("interactive"));
    expect(screen.getByTestId("interactive-canvas"))
      .toHaveAttribute("data-engineering-detail", "true");
  });

  test("passes pathway selection into CAD and routes workspace point selections upward", () => {
    const controller = new ViewController({ floorId: "floor-1" });
    const onSelectPathwayElement = jest.fn();
    render(
      <Workspace
        viewController={controller}
        selectedPathwayElement={{ type: "junction", id: "junction-1" }}
        onSelectPathwayElement={onSelectPathwayElement}
      />
    );

    expect(screen.getByTestId("cad-canvas")).toHaveAttribute(
      "data-selected-pathway",
      "junction-1"
    );
    act(() => controller.setMode("cad"));
    fireEvent.click(screen.getByRole("button", { name: "Select pathway junction" }));
    expect(onSelectPathwayElement).toHaveBeenCalledWith("junction", "junction-1");
  });

  test("propagates selected cable identity to all floor and building views", () => {
    const controller = new ViewController({ floorId: "floor-1" });
    render(
      <Workspace
        viewController={controller}
        selectedLinkId="cable-1"
      />
    );

    expect(screen.getByTestId("cad-canvas")).toHaveAttribute("data-selected-link", "cable-1");
    act(() => controller.setMode("interactive"));
    expect(screen.getByTestId("interactive-canvas"))
      .toHaveAttribute("data-selected-link", "cable-1");
  });

  test("forwards the pathway editor close callback into the CAD view", () => {
    const controller = new ViewController({ floorId: "floor-1" });
    const onClosePathwayEditor = jest.fn();
    render(
      <Workspace
        viewController={controller}
        pathwayEditorActive
        onClosePathwayEditor={onClosePathwayEditor}
      />
    );

    act(() => controller.setMode("cad"));
    fireEvent.click(screen.getByRole("button", { name: "Close pathway editor" }));

    expect(onClosePathwayEditor).toHaveBeenCalledTimes(1);
  });

  test("floor selection is available for floor modes and remembered after Interactive", () => {
    const controller = renderWorkspace();

    fireEvent.click(screen.getByRole("button", { name: "Physical" }));
    fireEvent.click(screen.getByRole("button", { name: /Floor 2/ }));
    expect(controller.state.floorId).toBe("floor-2");
    expect(screen.getByRole("button", { name: "Floor 2" })).toHaveAttribute("aria-current", "true");

    fireEvent.click(screen.getByRole("button", { name: "Interactive" }));
    expect(screen.getByText("Interactive building canvas")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Floor navigator" })).not.toBeInTheDocument();
    expect(screen.getByRole("main", { name: "interactive workspace" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "3D" }));
    expect(controller.state.floorId).toBe("floor-2");
    expect(screen.getByRole("navigation", { name: "Floor navigator" })).toBeInTheDocument();
    expect(screen.getByText("3D CAD canvas")).toBeInTheDocument();
    expect(screen.queryByText("ARACHNET · DIGITAL TWIN")).not.toBeInTheDocument();
  });

  test("opens cross-floor link navigation and moves to the connected device floor", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    const floorOneDevice = state.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    const floorTwoDevice = state.addDeviceFromProfile("generic-desktop-pc", "floor-2");
    state.connectEthernet(
      [...floorOneDevice.ports.values()][0].id,
      [...floorTwoDevice.ports.values()][0].id
    );
    const controller = new ViewController({ floorId: "floor-1" });
    const onSelectDevice = jest.fn();
    const snapshot = state.getSnapshot();

    render(
      <Workspace
        viewController={controller}
        devices={snapshot.devices}
        links={snapshot.links}
        placements={snapshot.placements}
        onSelectDevice={onSelectDevice}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Open other-floor connections" }));
    expect(screen.getByRole("dialog", { name: "Other-floor links" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Desktop PC.*Floor 2/ }));

    expect(controller.state.floorId).toBe("floor-2");
    expect(onSelectDevice).toHaveBeenCalledWith(floorTwoDevice.id);
  });
});
