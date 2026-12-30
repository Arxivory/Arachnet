import { fireEvent, render, screen, within } from "@testing-library/react";
import HierarchyPanel from "./HierarchyPanel";

test("switches to a floor-labeled pathway list and selects a junction", () => {
  const onSelectPathwayElement = jest.fn();
  render(
    <HierarchyPanel
      devices={[]}
      floors={[{ id: "floor-1", label: "Level 1" }]}
      junctions={[{
        id: "manual-pathway-1:junction-1",
        floorId: "floor-1",
        editable: true,
      }]}
      pathways={[{
        id: "manual-pathway-1:segment-1",
        floorId: "floor-1",
        conduitType: "metal-tray",
      }]}
      onSelectPathwayElement={onSelectPathwayElement}
    />
  );

  fireEvent.click(screen.getByRole("tab", { name: /Pathways/ }));
  const pathwayTab = screen.getByRole("tabpanel");
  expect(within(pathwayTab).getAllByText("Level 1")).toHaveLength(2);
  fireEvent.click(within(pathwayTab).getByRole("button", {
    name: /manual-pathway-1:junction-1/,
  }));

  expect(onSelectPathwayElement).toHaveBeenCalledWith(
    "junction",
    "manual-pathway-1:junction-1"
  );
});

test("lists cables in a separate hierarchy tab and selects a cable", () => {
  const onSelectLink = jest.fn();
  render(
    <HierarchyPanel
      links={[{
        id: "cable-1",
        status: "up",
        endpointA: { deviceName: "Switch A" },
        endpointB: { deviceName: "Router B" },
      }]}
      selectedLinkId="cable-1"
      onSelectLink={onSelectLink}
    />
  );

  fireEvent.click(screen.getByRole("tab", { name: "Cables (1)" }));
  const cable = screen.getByRole("button", { name: /Switch A.*Router B.*up/ });
  expect(cable).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(cable);

  expect(onSelectLink).toHaveBeenCalledWith("cable-1");
});
