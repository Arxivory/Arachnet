import { ApplicationStateManager } from "./application-state-manager";

describe("ApplicationStateManager", () => {
  test("supports a fresh workspace with no preloaded floors or network topology", () => {
    const state = new ApplicationStateManager({ floors: [], seedDemoTopology: false });
    const snapshot = state.getSnapshot();

    expect(snapshot.floors).toEqual([]);
    expect(snapshot.devices).toEqual([]);
    expect(snapshot.links).toEqual([]);
    expect(snapshot.junctions).toEqual([]);
    expect(snapshot.pathwayReadiness).toMatchObject({
      pathwayCount: 0,
      routeablePathwayCount: 0,
      available: false,
    });

  });

  test("selects cables exclusively and clears selection when the selected cable is disconnected", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    const first = state.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    const second = state.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    const link = state.connectEthernet(
      [...first.ports.values()][0].id,
      [...second.ports.values()][0].id,
      { autoRoute: false }
    );

    state.selectLink(link.id);
    expect(state.getSnapshot()).toMatchObject({
      selectedDeviceId: null,
      selectedPathwayElement: null,
      selectedLinkId: link.id,
    });

    state.disconnectEthernet(link.id);
    expect(state.getSnapshot().selectedLinkId).toBeNull();
  });

  test("stores imported BIM floors and maps graph nodes to application floor ids", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });

    state.addBimImport({
      id: "import-1",
      sourceFilename: "building.ifc",
      floors: [{
        id: "bim-import-1-floor-guid",
        sourceFloorId: "floor-guid",
        label: "Level 1",
        zMin: 0,
        zMax: 3.2,
      }],
      graph: {
        schema_version: "1.0.0",
        coordinate_system: "ifc-world",
        length_unit: "m",
        nodes: [{
          id: "junction-1",
          node_type: "junction",
          position_m: [1, 2, 3],
          kind: "intersection",
          floor_id: "floor-guid",
          source_ifc_guids: [],
        }],
        edges: [],
        diagnostics: [],
      },
    });

    expect(state.getSnapshot().floors.at(-1)).toMatchObject({
      id: "bim-import-1-floor-guid",
      label: "Level 1",
    });
    expect(state.getSnapshot().bimImports[0].nodes[0]).toMatchObject({
      id: "junction-1",
      floor_id: "bim-import-1-floor-guid",
    });
  });

  test("leaves a cable un-routed when its imported floor has no extracted pathways", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    state.addBimImport({
      id: "import-1",
      sourceFilename: "building.ifc",
      floors: [{
        id: "bim-import-1-floor-guid",
        sourceFloorId: "floor-guid",
        label: "Level 1",
        zMin: 0,
        zMax: 3.2,
      }],
      graph: { nodes: [], edges: [] },
    });
    const first = state.addDeviceFromProfile("generic-desktop-pc", "bim-import-1-floor-guid");
    const second = state.addDeviceFromProfile("generic-desktop-pc", "bim-import-1-floor-guid");

    const link = state.connectEthernet(
      [...first.ports.values()][0].id,
      [...second.ports.values()][0].id,
      { autoRoute: false }
    );
    expect(link.routingAlgorithm).toBeNull();
    expect(state.getPathwayReadiness("bim-import-1-floor-guid")).toMatchObject({
      pathwayCount: 0,
      routeablePathwayCount: 0,
      available: false,
    });
    expect(() => state.routeCables({ floorId: "bim-import-1-floor-guid" }))
      .toThrow(/No pathway segments/);
  });

  test("draws a measured manual pathway and routes pending cables along it", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    state.addBimImport({
      id: "import-1",
      sourceFilename: "building.ifc",
      floors: [{
        id: "bim-import-1-floor-guid",
        sourceFloorId: "floor-guid",
        label: "Level 1",
        zMin: 0,
        zMax: 3.2,
      }],
      graph: { nodes: [], edges: [] },
    });
    const first = state.addDeviceFromProfile("generic-desktop-pc", "bim-import-1-floor-guid");
    const second = state.addDeviceFromProfile("generic-desktop-pc", "bim-import-1-floor-guid");
    const link = state.connectEthernet(
      [...first.ports.values()][0].id,
      [...second.ports.values()][0].id,
      { autoRoute: false }
    );

    state.addManualPathway({
      floorId: "bim-import-1-floor-guid",
      points: [[3, 3, 0.5], [5, 3, 0.5], [7, 3, 0.5]],
      conduitType: "metal-tray",
      capacityMm2: 1000,
    });
    expect([...state.conduitRouter.junctions.values()].filter(
      ({ floorId }) => floorId === "bim-import-1-floor-guid"
    )).toHaveLength(3);
    const result = state.routeCables({ floorId: "bim-import-1-floor-guid" });

    expect(result).toMatchObject({ routedCount: 1, overLengthCount: 0 });
    expect(link.routingAlgorithm).toBe("astar-3d");
    expect(link.conduitSegmentIds).toHaveLength(2);
    expect(state.getSnapshot().manualPathways).toHaveLength(1);
    expect(state.getSnapshot().pathwayReadiness).toMatchObject({ available: true });
  });

  test("keeps a manual pathway and its junctions on the selected floor at shared elevations", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    state.addBimImport({
      id: "import-1",
      sourceFilename: "building.ifc",
      floors: [
        {
          id: "bim-floor-1",
          sourceFloorId: "floor-guid-1",
          label: "Level 1",
          zMin: 0,
          zMax: 3.2,
        },
        {
          id: "bim-floor-2",
          sourceFloorId: "floor-guid-2",
          label: "Level 2",
          zMin: 3.2,
          zMax: 6.4,
        },
      ],
      graph: { nodes: [], edges: [] },
    });

    state.addManualPathway({
      floorId: "bim-floor-1",
      points: [[3, 3, 3.2], [5, 3, 3.2]],
      conduitType: "metal-tray",
      capacityMm2: 1000,
    });
    const first = state.addDeviceFromProfile("generic-desktop-pc", "bim-floor-1");
    const second = state.addDeviceFromProfile("generic-desktop-pc", "bim-floor-1");
    state.connectEthernet(
      [...first.ports.values()][0].id,
      [...second.ports.values()][0].id,
      { autoRoute: false }
    );

    expect([...state.conduitRouter.junctions.values()]
      .filter(({ floorId }) => floorId === "bim-floor-1")).toHaveLength(2);
    expect(state.routeCables({ floorId: "bim-floor-1" }))
      .toMatchObject({ routedCount: 1 });
  });

  test("reports a manually drawn riser as available from each connected floor", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    state.addBimImport({
      id: "import-1",
      sourceFilename: "building.ifc",
      floors: [
        {
          id: "bim-floor-1",
          sourceFloorId: "floor-guid-1",
          label: "Level 1",
          zMin: 0,
          zMax: 3.2,
        },
        {
          id: "bim-floor-2",
          sourceFloorId: "floor-guid-2",
          label: "Level 2",
          zMin: 3.2,
          zMax: 6.4,
        },
      ],
      graph: { nodes: [], edges: [] },
    });

    state.addManualPathway({
      floorId: "bim-floor-1",
      points: [[2, 2, 2.9], [2, 2, 3.5]],
      conduitType: "riser",
      capacityMm2: 1000,
    });

    expect(state.getPathwayReadiness("bim-floor-1")).toMatchObject({
      routeablePathwayCount: 1,
      available: true,
    });
    expect(state.getPathwayReadiness("bim-floor-2")).toMatchObject({
      routeablePathwayCount: 1,
      available: true,
    });
  });

  test("requires measured area and enforces the pathway fill ceiling", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    expect(() => state.addManualPathway({
      floorId: "floor-1",
      points: [[1, 1, 2.9], [2, 1, 2.9]],
      conduitType: "pvc-conduit",
      capacityMm2: 0,
    })).toThrow(/verified internal cross-sectional area/);
    expect(() => state.addManualPathway({
      floorId: "floor-1",
      points: [[1, 1, 2.9], [2, 1, 2.9]],
      conduitType: "pvc-conduit",
      capacityMm2: 100,
      maxFillRatio: 0.41,
    })).toThrow(/40% design ceiling/);
  });

  test("edits a pathway junction and updates an existing cable route without rerouting", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    state.addBimImport({
      id: "import-1",
      sourceFilename: "building.ifc",
      floors: [{
        id: "path-floor",
        sourceFloorId: "floor-guid",
        label: "Path floor",
        zMin: 0,
        zMax: 3.2,
      }],
      graph: { nodes: [], edges: [] },
    });
    const first = state.addDeviceFromProfile("generic-desktop-pc", "path-floor");
    const second = state.addDeviceFromProfile("generic-desktop-pc", "path-floor");
    state.connectEthernet(
      [...first.ports.values()][0].id,
      [...second.ports.values()][0].id,
      { autoRoute: false }
    );
    state.addManualPathway({
      floorId: "path-floor",
      points: [[3, 3, 0.5], [5, 3, 0.5], [7, 3, 0.5]],
      conduitType: "metal-tray",
      capacityMm2: 1000,
    });
    state.routeCables({ floorId: "path-floor" });
    const junctionId = "manual-pathway-1:junction-2";
    const routeSpy = jest.spyOn(state.conduitRouter, "route");

    state.selectPathwayElement("junction", junctionId);
    state.updatePathwayJunctionPosition(junctionId, [5, 4, 0.5]);

    expect(routeSpy).not.toHaveBeenCalled();
    expect(state.getSnapshot().selectedPathwayElement).toEqual({
      type: "junction",
      id: junctionId,
    });
    expect(state.getSnapshot().junctions.find(({ id }) => id === junctionId))
      .toMatchObject({ editable: true, position: [5, 4, 0.5], floorId: "path-floor" });
    expect(state.getSnapshot().pathways.find(({ id }) =>
      id === "manual-pathway-1:segment-junction-1-junction-2"
    ).end).toEqual([5, 4, 0.5]);
    const link = state.getSnapshot().links[0];
    expect(link.routePoints).toContainEqual([5, 4, 0.5]);

    state.deletePathwayJunction(junctionId);
    expect(state.getSnapshot().manualPathways[0].points).toEqual([
      [3, 3, 0.5],
      [7, 3, 0.5],
    ]);
    expect(state.getSnapshot().pathways
      .filter(({ sourceType }) => sourceType === "manual")
      .map(({ id }) => id)).toEqual([
      "manual-pathway-1:segment-junction-1-junction-3",
    ]);
    expect(state.getSnapshot().links[0]).toMatchObject({
      routingAlgorithm: null,
      routePoints: [],
    });
  });

  test("edits and deletes imported BIM pathway nodes and their connected edges", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    state.addBimImport({
      id: "import-1",
      sourceFilename: "building.ifc",
      floors: [{
        id: "bim-floor",
        sourceFloorId: "floor-guid",
        label: "BIM floor",
        zMin: 0,
        zMax: 3.2,
      }],
      graph: {
        nodes: [
          { id: "a", position_m: [0, 0, 1], floor_id: "floor-guid" },
          { id: "b", position_m: [2, 0, 1], floor_id: "floor-guid" },
        ],
        edges: [{
          id: "edge-ab",
          source: "a",
          target: "b",
          floor_id: "floor-guid",
          conduit_type: "metal-tray",
          capacity_mm2: 1000,
          max_fill_ratio: 0.4,
        }],
      },
    });

    state.updatePathwayJunctionPosition("import-1:a", [0, 1, 1]);
    state.updatePathwaySegment("import-1:edge-ab", { capacityMm2: 1200 });

    expect(state.getSnapshot().junctions.find(({ id }) => id === "import-1:a").position)
      .toEqual([0, 1, 1]);
    expect(state.getSnapshot().pathways.find(({ id }) => id === "import-1:edge-ab").capacityMm2)
      .toBe(1200);
    state.selectPathwayElement("junction", "import-1:a");
    state.deletePathwayJunction("import-1:a");
    expect(state.getSnapshot().junctions.some(({ id }) => id === "import-1:a")).toBe(false);
    expect(state.getSnapshot().pathways.some(({ id }) => id === "import-1:edge-ab")).toBe(false);
    expect(state.getSnapshot().selectedPathwayElement).toBeNull();
  });

  test("seeds the workspace with real networking devices and links", () => {
    const state = new ApplicationStateManager();
    const snapshot = state.getSnapshot();

    expect(snapshot.devices).toHaveLength(9);
    expect(snapshot.links).toHaveLength(6);
    expect(snapshot.devices.find(({ id }) => id === "core-sw")).toMatchObject({
      kind: "switch",
      profileId: "catalyst-9200l-24t-4g",
    });
    expect(snapshot.devices.find(({ id }) => id === "core-sw").ports.size).toBe(28);
    expect(snapshot.devices.find(({ id }) => id === "edge-rtr").interfaces.size).toBe(3);
    expect(snapshot.links.every((link) => link.kind === "ethernet")).toBe(true);
    expect(snapshot.links.find(({ id }) => id === "link-core-router").floorId).toBe("floor-1");
    expect(snapshot.links.find(({ id }) => id === "link-sw2-pc").status).toBe("down");
    expect(snapshot.links.every((link) => link.routingAlgorithm === "astar-3d")).toBe(true);
    expect(snapshot.links.every((link) => link.conduitSegmentIds.length > 0)).toBe(true);
    expect(snapshot.links.every((link) =>
      link.maxConduitFillRatio > 0 && link.maxConduitFillRatio <= 0.4
    )).toBe(true);
    expect(snapshot.links.find(({ id }) => id === "link-core-router").planarLengthMeters)
      .toBeLessThan(snapshot.links.find(({ id }) => id === "link-core-router").routedLengthMeters);
  });

  test("adds profile-backed devices and publishes changes to subscribers", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    const listener = jest.fn();
    const unsubscribe = state.subscribe(listener);

    const device = state.addDeviceFromProfile("catalyst-9300-48t", "floor-2", {
      floorplanPosition: [425, 280],
    });

    expect(device.profileId).toBe("catalyst-9300-48t");
    expect(device.ports.size).toBe(48);
    expect(state.getSnapshot()).toMatchObject({
      selectedDeviceId: device.id,
      placements: {
        [device.id]: {
          floorplanPosition: [425, 280],
          logicalPosition: null,
        },
      },
    });
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    state.selectDevice(null);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  test("tracks selection, 2D placement, renaming, and spatial transform edits", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    const device = state.addDeviceFromProfile("isr-4331", "floor-1");
    const listener = jest.fn();
    state.subscribe(listener);

    state.moveDeviceInView(device.id, "logical-2d", [120, 240]);
    state.moveDeviceInView(device.id, "floorplan-2d", [400, 310]);
    state.renameDevice(device.id, "North Wing Router");
    state.setDevicePosition(device.id, 2, 5.2);
    state.selectDevice(device.id);

    expect(state.getSnapshot().placements[device.id]).toEqual({
      floorplanPosition: [400, 310],
      logicalPosition: [120, 240],
    });
    expect(device.name).toBe("North Wing Router");
    expect(device.transform.position).toEqual([8, 6.2, 5.2]);
    expect(state.getSnapshot().selectedDeviceId).toBe(device.id);
    expect(listener).toHaveBeenCalledTimes(4);
  });

  test("synchronizes Physical placements and 3D transforms without changing Logical placement", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    const device = state.addDeviceFromProfile("isr-4331", "floor-1", {
      floorplanPosition: [500, 250],
      logicalPosition: [120, 240],
    });

    expect(device.transform.position).toEqual([10, 5, 0.4]);
    state.setDeviceTransform(device.id, {
      position: [12, 7, 2.4],
      rotation: [0.1, 0.2, 0.3],
      scale: [1, 1.2, 0.8],
    });

    expect(device.transform).toEqual({
      position: [12, 7, 2.4],
      rotation: [0.1, 0.2, 0.3],
      scale: [1, 1.2, 0.8],
    });
    expect(state.getSnapshot().placements[device.id]).toEqual({
      floorplanPosition: [600, 350],
      logicalPosition: [120, 240],
    });

    state.moveDeviceInView(device.id, "floorplan-2d", [725, 425]);
    expect(device.transform.position).toEqual([14.5, 8.5, 2.4]);
    expect(state.getSnapshot().placements[device.id]).toEqual({
      floorplanPosition: [725, 425],
      logicalPosition: [120, 240],
    });
  });

  test("uses the floor-plan inverse projection for Physical drag coordinates", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    const device = state.addDeviceFromProfile("isr-4331", "floor-1", {
      floorplanPosition: [400, 300],
      spatialPosition: [8, 6, 0.4],
    });

    state.moveDeviceInView(device.id, "floorplan-2d", [650, 180], [13, 8.5]);

    expect(device.transform.position).toEqual([13, 8.5, 0.4]);
    expect(state.getSnapshot().placements[device.id].floorplanPosition).toEqual([650, 180]);
  });

  test("rejects non-positive device scales", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    const device = state.addDeviceFromProfile("isr-4331", "floor-1");

    expect(() => state.setDeviceTransform(device.id, {
      position: device.transform.position,
      rotation: device.transform.rotation,
      scale: [1, 0, 1],
    })).toThrow(/Scale must be three finite positive numbers/);
  });

  test("keeps Physical placement edits when the previous cable route becomes unavailable", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    state.addBimImport({
      id: "route-import",
      sourceFilename: "routes.ifc",
      floors: [{
        id: "route-floor",
        sourceFloorId: "route-floor-source",
        label: "Route floor",
        zMin: 0,
        zMax: 3.2,
      }],
      graph: { nodes: [], edges: [] },
    });
    state.addManualPathway({
      floorId: "route-floor",
      points: [[2, 2, 0.4], [4, 2, 0.4]],
      conduitType: "metal-tray",
      capacityMm2: 1000,
    });
    state.addManualPathway({
      floorId: "route-floor",
      points: [[10, 2, 0.4], [12, 2, 0.4]],
      conduitType: "metal-tray",
      capacityMm2: 1000,
    });
    const first = state.addDeviceFromProfile("generic-desktop-pc", "route-floor", {
      floorplanPosition: [150, 100],
    });
    const second = state.addDeviceFromProfile("generic-desktop-pc", "route-floor", {
      floorplanPosition: [200, 100],
    });
    const link = state.connectEthernet(
      [...first.ports.values()][0].id,
      [...second.ports.values()][0].id
    );
    const previouslyUsedSegments = [...link.conduitSegmentIds];

    const result = state.moveDeviceInView(first.id, "floorplan-2d", [500, 100]);

    expect(first.transform.position).toEqual([10, 2, 0.4]);
    expect(state.getSnapshot().placements[first.id].floorplanPosition).toEqual([500, 100]);
    expect(link).toMatchObject({
      routingAlgorithm: null,
      routePoints: [],
      junctionIds: [],
      conduitSegmentIds: [],
    });
    expect(previouslyUsedSegments.every((id) =>
      state.conduitRouter.getSegmentFillRatio(id) === 0
    )).toBe(true);
    expect(result.routingWarning).toMatch(/placement was saved.*route.*could not be maintained/i);
  });

  test("connects actual ports and interfaces, computes separate 2D and routed 3D lengths, and releases reservations", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    const first = state.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    const second = state.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    const portA = [...first.ports.values()][0];
    const portB = [...second.ports.values()][0];
    const link = state.connectEthernet(portA.id, portB.id);
    const firstInterface = [...first.interfaces.values()][0];

    expect(link.routingAlgorithm).toBe("astar-3d");
    expect(link.routePoints).toHaveLength(link.junctionIds.length + 2);
    expect(portA.linkId).toBe(link.id);
    expect(firstInterface.isOperational(portA)).toBe(true);
    expect(state.getSnapshot().links[0]).toMatchObject({
      floorId: "floor-1",
      planarDistanceUnit: "m",
      endpointA: { deviceId: first.id, portId: portA.id },
    });
    expect(state.getSnapshot().links[0].planarLengthMeters)
      .not.toBe(state.getSnapshot().links[0].routedLengthMeters);

    state.setEthernetLinkStatus(link.id, "down");
    expect(firstInterface.isOperational(portA)).toBe(false);
    state.setEthernetLinkStatus(link.id, "up");
    expect(firstInterface.isOperational(portA)).toBe(true);

    state.disconnectEthernet(link.id);
    expect(portA.linkId).toBeNull();
    expect(firstInterface.isOperational(portA)).toBe(false);
    expect(state.conduitRouter.reservations.has(link.id)).toBe(false);
    expect(state.getSnapshot().links).toHaveLength(0);
  });

  test("connects devices across floors and publishes both endpoint floors", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    const floorOneDevice = state.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    const floorTwoDevice = state.addDeviceFromProfile("generic-desktop-pc", "floor-2");
    const [portA] = floorOneDevice.ports.values();
    const [portB] = floorTwoDevice.ports.values();

    const link = state.connectEthernet(portA.id, portB.id);
    const publishedLink = state.getSnapshot().links[0];

    expect(link.routePoints.length).toBeGreaterThan(2);
    expect(publishedLink).toMatchObject({
      floorId: null,
      planarLengthMeters: null,
      endpointA: { deviceId: floorOneDevice.id, floorId: "floor-1" },
      endpointB: { deviceId: floorTwoDevice.id, floorId: "floor-2" },
    });
  });

  test("applies interface addressing and switch VLAN settings to the forwarding devices", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    const source = state.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    const destination = state.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    const networkSwitch = state.addDeviceFromProfile("catalyst-9200l-24t-4g", "floor-1");
    const sourceInterface = [...source.interfaces.values()][0];
    const destinationInterface = [...destination.interfaces.values()][0];
    const switchPorts = [...networkSwitch.ports.values()];
    state.connectEthernet([...source.ports.values()][0].id, switchPorts[0].id);
    state.connectEthernet([...destination.ports.values()][0].id, switchPorts[1].id);

    state.configureInterface(source.id, sourceInterface.id, {
      ipv4Addresses: ["192.168.10.10/24"],
    });
    state.configureInterface(destination.id, destinationInterface.id, {
      ipv4Addresses: ["192.168.10.20/24"],
    });
    const portModes = [...networkSwitch.ports.keys()].map((portId) => ({
      portId,
      mode: "access",
      accessVlan: 1,
    }));
    portModes[0].accessVlan = 10;
    portModes[1].accessVlan = 10;
    state.configureSwitch(networkSwitch.id, {
      vlans: [{ id: 1, name: "default" }, { id: 10, name: "users" }],
      portModes,
      stpPriority: 4096,
    });

    const result = state.ping(source.id, sourceInterface.id, "192.168.10.20", { count: 1 });
    expect(result[0].status).toBe("reply");
    expect(sourceInterface.ipv4Addresses).toEqual(["192.168.10.10/24"]);
    expect(networkSwitch.portModes.get(switchPorts[0].id)).toEqual({
      mode: "access",
      accessVlan: 10,
    });
    expect(networkSwitch.spanningTree.priority).toBe(4096);

    portModes[1].accessVlan = 1;
    state.configureSwitch(networkSwitch.id, {
      vlans: [{ id: 1, name: "default" }, { id: 10, name: "users" }],
      portModes,
      stpPriority: 4096,
    });
    expect(state.ping(source.id, sourceInterface.id, "192.168.10.20", { count: 1 })[0].status)
      .toBe("timeout");
  });

  test("assigns an IPv4 address and prefix to a switch SVI and answers a host ping", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    const host = state.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    const networkSwitch = state.addDeviceFromProfile("catalyst-9200l-24t-4g", "floor-1");
    const hostInterface = [...host.interfaces.values()][0];
    const switchPort = [...networkSwitch.ports.values()][0];
    state.connectEthernet([...host.ports.values()][0].id, switchPort.id);
    state.configureInterface(host.id, hostInterface.id, {
      ipv4Addresses: ["192.168.10.10/24"],
    });

    state.configureSwitch(networkSwitch.id, {
      vlans: [{ id: 1, name: "default" }],
      portModes: [...networkSwitch.ports.keys()].map((portId) => ({
        portId,
        mode: "access",
        accessVlan: 1,
      })),
      sviAddresses: [{ vlanId: 1, address: "192.168.10.1/24" }],
      stpPriority: 32768,
    });

    const svi = networkSwitch.vlanInterfaces.get(1);
    expect(svi.ipv4Addresses).toEqual(["192.168.10.1/24"]);
    expect(svi.lineStatus).toBe("up");
    expect(state.ping(host.id, hostInterface.id, "192.168.10.1", { count: 1 })[0])
      .toMatchObject({ status: "reply", responderIp: "192.168.10.1" });
  });

  test("validates IP configuration and installs router static routes in the FIB", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    const pc = state.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    const router = state.addDeviceFromProfile("isr-4331", "floor-1");
    const pcInterface = [...pc.interfaces.values()][0];
    const routerInterface = [...router.interfaces.values()][0];

    state.configureInterface(pc.id, pcInterface.id, {
      ipv4Addresses: ["10.0.0.2/24"],
      defaultGateway: "10.0.0.1",
    });
    expect(() => state.configureInterface(router.id, routerInterface.id, {
      ipv4Addresses: ["10.0.0.2/24"],
    })).toThrow(/already configured/);
    expect(() => state.configureInterface(pc.id, pcInterface.id, {
      ipv4Addresses: ["10.0.0.2/24"],
      defaultGateway: "192.0.2.1",
    })).toThrow(/on a configured interface network/);

    state.configureStaticRoutes(router.id, [{
      destination: "192.0.2.0/24",
      nextHop: "10.0.0.2",
      interfaceId: routerInterface.id,
    }]);
    expect(router.fib.lookup("192.0.2.10")).toMatchObject({
      type: "static",
      interfaceId: routerInterface.id,
    });
  });

  test("reports an unreachable ping when the source has no route", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    const pc = state.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    const networkSwitch = state.addDeviceFromProfile("catalyst-9200l-24t-4g", "floor-1");
    const networkInterface = [...pc.interfaces.values()][0];
    state.connectEthernet(
      [...pc.ports.values()][0].id,
      [...networkSwitch.ports.values()][0].id
    );
    state.configureInterface(pc.id, networkInterface.id, {
      ipv4Addresses: ["10.0.0.2/24"],
    });

    expect(state.ping(pc.id, networkInterface.id, "203.0.113.1", { count: 1 })[0])
      .toMatchObject({ status: "unreachable", reason: "no-route" });
  });

  test("routes cross-floor links through a riser and reroutes when a device moves in 3D", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });
    const first = state.addDeviceFromProfile("generic-desktop-pc", "floor-1");
    const second = state.addDeviceFromProfile("generic-desktop-pc", "floor-3");
    const portA = [...first.ports.values()][0];
    const portB = [...second.ports.values()][0];
    const link = state.connectEthernet(portA.id, portB.id);
    const originalRoute = link.routePoints.map((point) => [...point]);

    expect(link.conduitSegmentIds.some((id) => id.includes("vertical-riser"))).toBe(true);
    expect(state.getSnapshot().links[0].planarLengthMeters).toBeNull();

    state.setDevicePosition(first.id, 0, 8);

    expect(link.routePoints[0]).toEqual([8, 3, 0.4]);
    expect(link.routePoints).not.toEqual(originalRoute);
  });

  test("rejects unknown profiles, floors, devices, and invalid placements", () => {
    const state = new ApplicationStateManager({ seedDemoTopology: false });

    expect(() => state.addDeviceFromProfile("invalid", "floor-1")).toThrow(/Unknown hardware profile/);
    expect(() => state.addDeviceFromProfile("isr-4331", "invalid-floor")).toThrow(/Unknown floor/);
    expect(() => state.selectDevice("missing")).toThrow(/Unknown network device/);
    expect(() => state.moveDeviceInView("missing", "logical-2d", [0, 0])).toThrow(/Unknown network device/);
    expect(() => state.moveDeviceInView(
      state.addDeviceFromProfile("isr-4331", "floor-1").id,
      "logical-2d",
      [Number.NaN, 0]
    )).toThrow(/finite/);
  });
});
