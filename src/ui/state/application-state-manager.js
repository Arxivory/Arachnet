import {
  DeviceCatalog,
  ConduitRouter,
  EthernetInterface,
  Laptop,
  NetworkManager,
  NetworkTopology,
  PC,
  PhysicalPort,
  Router,
  Server,
  StaticRoute,
  Switch,
  WirelessAP,
} from "../../core/networking-system";
import { ipv4PrefixContains, ipv4ToInt, parseIpv4Cidr } from "../../core/networking-system/engine/utils/ipv4";
import {
  DEMO_DEVICE_SEEDS,
  DEMO_FLOORS,
  DEMO_LINK_SEEDS,
} from "../Workspace/demo-data";
import { createDemoConduitNetwork, DEMO_FLOORPLAN_PIXELS_PER_METER } from "../Workspace/demo-data";

const DEMO_CABLE_DIAMETER_MM = 6.5;
const MANUAL_PATHWAY_TYPES = new Set([
  "pvc-conduit",
  "metal-conduit",
  "metal-tray",
  "ladder-rack",
  "riser",
]);

function cableAreaMm2(diameterMm) {
  if (!Number.isFinite(diameterMm) || diameterMm <= 0) {
    throw new TypeError("Cable diameter must be a positive number of millimeters.");
  }
  return Math.PI * (diameterMm / 2) ** 2;
}

const DEVICE_CLASSES = {
  switch: Switch,
  router: Router,
  "wireless-ap": WirelessAP,
  pc: PC,
  laptop: Laptop,
  server: Server,
};

const DEMO_PROFILE_IDS = {
  "core-sw": "catalyst-9200l-24t-4g",
  "edge-rtr": "isr-4331",
  "ap-1": "generic-access-point",
  "sw-2": "catalyst-9300-48t",
  "ap-2": "generic-access-point",
  "pc-2": "generic-desktop-pc",
  "sw-3": "catalyst-2924-xl",
  "server-3": "generic-server",
  "ap-3": "generic-access-point",
};

function simulatedMacAddress(deviceId) {
  let hash = 2166136261;
  for (let index = 0; index < deviceId.length; index += 1) {
    hash = Math.imul(hash ^ deviceId.charCodeAt(index), 16777619);
  }
  const suffix = (hash >>> 0).toString(16).padStart(8, "0").slice(-8);
  return `02:00:${suffix.slice(0, 2)}:${suffix.slice(2, 4)}:${suffix.slice(4, 6)}:${suffix.slice(6, 8)}`;
}

function addDefaultEthernetPort(device) {
  if (device.ports.size > 0) return;
  const portId = `${device.id}-port-1`;
  device.addPort(new PhysicalPort({
    id: portId,
    name: "GigabitEthernet0/0",
    supportedSpeedsMbps: [10, 100, 1000],
    supportedDuplexModes: ["full"],
  }));
  device.addInterface(new EthernetInterface({
    id: `${device.id}-interface-1`,
    name: "GigabitEthernet0/0",
    physicalPortId: portId,
    macAddress: simulatedMacAddress(device.id),
  }));
}

function createInstance(profileId, options) {
  const profile = DeviceCatalog.getProfile(profileId);
  const DeviceClass = DEVICE_CLASSES[profile.kind];
  if (!DeviceClass) throw new TypeError(`Unsupported device kind in profile ${profileId}.`);
  return new DeviceClass({ ...options, profileId });
}

function validateViewPosition(position, field) {
  if (!Array.isArray(position) || position.length !== 2 ||
    position.some((value) => !Number.isFinite(value))) {
    throw new TypeError(`${field} must be a finite [x, y] pair.`);
  }
  return [...position];
}

function validateTransformVector(value, field, { positive = false } = {}) {
  if (!Array.isArray(value) || value.length !== 3 ||
    value.some((part) => !Number.isFinite(part) || (positive && part <= 0))) {
    throw new TypeError(`${field} must be three finite${positive ? " positive" : ""} numbers.`);
  }
  return [...value];
}

function isUnavailableConduitRoute(error) {
  return error instanceof Error && (
    error.message.includes("No conduit route is available") ||
    error.message.includes("No structural junctions are available") ||
    error.message.includes("Cannot route without structural junctions")
  );
}

export class ApplicationStateManager {
  constructor({ floors = DEMO_FLOORS, seedDemoTopology = true } = {}) {
    this.floors = floors.map((floor) => ({ ...floor }));
    this.floorById = new Map(this.floors.map((floor) => [floor.id, floor]));
    this.networkManager = new NetworkManager(new NetworkTopology());
    this.conduitRouter = new ConduitRouter(createDemoConduitNetwork(this.floors));
    this.bimImports = [];
    this.manualPathways = [];
    this.placements = new Map();
    this.listeners = new Set();
    this.selectedDeviceId = null;
    this.selectedPathwayElement = null;
    this.selectedLinkId = null;
    this.nextDeviceNumber = 1;
    this.nextLinkNumber = 1;
    this.nextManualPathwayNumber = 1;
    this.nextPingSequence = 1;
    this.pingResults = [];
    this.snapshot = null;

    if (seedDemoTopology) this.loadDemoTopology();
    this.publish();
    this.subscribe = this.subscribe.bind(this);
    this.getSnapshot = this.getSnapshot.bind(this);
  }

  loadDemoTopology() {
    for (const seed of DEMO_DEVICE_SEEDS) {
      const profileId = DEMO_PROFILE_IDS[seed.id];
      let device;
      if (profileId) {
        device = createInstance(profileId, {
          id: seed.id,
          name: seed.name,
          floorId: seed.floorId,
          position: seed.position,
        });
      } else {
        const DeviceClass = DEVICE_CLASSES[seed.kind];
        if (!DeviceClass) throw new TypeError(`Unsupported demo device kind: ${seed.kind}.`);
        device = new DeviceClass({
          id: seed.id,
          name: seed.name,
          floorId: seed.floorId,
          position: seed.position,
        });
        addDefaultEthernetPort(device);
      }
      this.networkManager.addDevice(device);
      this.placements.set(device.id, {
        floorplanPosition: [...seed.floorplanPosition],
        logicalPosition: null,
      });
    }

    const nextPortByDeviceId = new Map();
    for (const seedLink of DEMO_LINK_SEEDS) {
      const deviceA = this.networkManager.topology.devices.get(seedLink.deviceAId);
      const deviceB = this.networkManager.topology.devices.get(seedLink.deviceBId);
      if (!deviceA || !deviceB) {
        throw new Error(`Demo link ${seedLink.id} references an unknown device.`);
      }
      const portA = this.getNextAvailablePort(deviceA, nextPortByDeviceId);
      const portB = this.getNextAvailablePort(deviceB, nextPortByDeviceId);
      const link = this.createPlannedLink({
        id: seedLink.id,
        portAId: portA.id,
        portBId: portB.id,
      });
      if (seedLink.status === "down") this.networkManager.setPortStatus(portA.id, "down");
      if (link.status !== seedLink.status && seedLink.status !== "down") {
        throw new Error(`Unable to initialize demo link ${seedLink.id}.`);
      }
    }
  }

  getNextAvailablePort(device, nextPortByDeviceId) {
    let portIndex = nextPortByDeviceId.get(device.id) ?? 0;
    const ports = [...device.ports.values()];
    while (portIndex < ports.length && ports[portIndex].linkId) portIndex += 1;
    if (portIndex >= ports.length) {
      throw new Error(`Demo topology requires another Ethernet port on ${device.name}.`);
    }
    nextPortByDeviceId.set(device.id, portIndex + 1);
    return ports[portIndex];
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSnapshot() {
    return this.snapshot;
  }

  publish() {
    const devices = [...this.networkManager.topology.devices.values()];
    const links = [...this.networkManager.topology.links.values()].map((link) => {
      const deviceA = this.networkManager.findDeviceForPort(link.portAId);
      const deviceB = this.networkManager.findDeviceForPort(link.portBId);
      const positionA = this.placements.get(deviceA.id)?.floorplanPosition;
      const positionB = this.placements.get(deviceB.id)?.floorplanPosition;
      const floorId = deviceA.floorId === deviceB.floorId ? deviceA.floorId : null;
      const floorplanPoints = floorId && positionA && positionB
        ? [[...positionA], [...positionB]]
        : [];
      const portA = this.networkManager.findPort(link.portAId);
      const portB = this.networkManager.findPort(link.portBId);
      const planarLengthMeters = floorId
        ? Math.hypot(
          deviceB.transform.position[0] - deviceA.transform.position[0],
          deviceB.transform.position[1] - deviceA.transform.position[1]
        )
        : null;
      const maxConduitFillRatio = link.conduitSegmentIds.length > 0
        ? Math.max(...link.conduitSegmentIds.map((id) =>
          this.conduitRouter.getSegmentFillRatio(id)
        ))
        : null;
      return {
        ...link,
        floorId,
        floorplanPoints,
        planarLengthMeters,
        planarDistanceUnit: planarLengthMeters === null ? null : "m",
        routedLengthMeters: link.routedLengthMeters,
        channelLengthMeters: link.channelLengthMeters,
        distanceComplianceStatus: link.distanceComplianceStatus,
        maxConduitFillRatio,
        endpointA: {
          deviceId: deviceA.id,
          deviceName: deviceA.name,
          floorId: deviceA.floorId,
          portId: portA.id,
          portName: portA.name,
          interfaceName: [...deviceA.interfaces.values()]
            .find((networkInterface) => networkInterface.physicalPortId === portA.id)?.name ?? null,
        },
        endpointB: {
          deviceId: deviceB.id,
          deviceName: deviceB.name,
          floorId: deviceB.floorId,
          portId: portB.id,
          portName: portB.name,
          interfaceName: [...deviceB.interfaces.values()]
            .find((networkInterface) => networkInterface.physicalPortId === portB.id)?.name ?? null,
        },
      };
    });

    const junctions = [...this.conduitRouter.junctions.values()].map((junction) => ({
      ...junction,
      position: [...junction.position],
      sourceReferences: (junction.sourceReferences ?? []).map((reference) => ({ ...reference })),
      editable: (junction.sourceReferences ?? []).length > 0,
      connectedSegmentIds: (this.conduitRouter.adjacency.get(junction.id) ?? [])
        .map((segment) => segment.id),
    }));
    const junctionById = new Map(junctions.map((junction) => [junction.id, junction]));
    const pathways = [...this.conduitRouter.segments.values()].map((segment) => ({
      id: segment.id,
      floorId: segment.floorId ?? null,
      conduitType: segment.conduitType ?? "conduit",
      sourceType: segment.manualPathwayId ? "manual" : segment.sourceImportId ? "bim" : "demo",
      sourceId: segment.manualPathwayId ?? segment.sourceEdgeId ?? segment.id,
      editable: Boolean(segment.manualPathwayId || segment.sourceImportId),
      capacityMm2: segment.capacityMm2,
      maxFillRatio: segment.maxFillRatio,
      usedCrossSectionMm2: segment.usedCrossSectionMm2 ?? 0,
      start: [...junctionById.get(segment.startJunctionId).position],
      end: [...junctionById.get(segment.endJunctionId).position],
      startJunctionId: segment.startJunctionId,
      endJunctionId: segment.endJunctionId,
    }));
    this.snapshot = {
      floors: this.floors.map((floor) => ({ ...floor })),
      devices,
      links,
      junctions,
      pathways,
      pathwayReadiness: this.getPathwayReadiness(),
      manualPathways: this.manualPathways.map((pathway) => ({
        ...pathway,
        points: pathway.points.map((point) => [...point]),
      })),
      bimImports: this.bimImports.map((bimImport) => ({
        ...bimImport,
        floors: bimImport.floors.map((floor) => ({ ...floor })),
        nodes: bimImport.nodes.map((node) => ({ ...node, position_m: [...node.position_m] })),
        edges: bimImport.edges.map((edge) => ({ ...edge })),
        diagnostics: bimImport.diagnostics.map((diagnostic) => ({ ...diagnostic })),
      })),
      placements: Object.fromEntries([...this.placements].map(([id, placement]) => [
        id,
        {
          floorplanPosition: placement.floorplanPosition
            ? [...placement.floorplanPosition]
            : null,
          logicalPosition: placement.logicalPosition
            ? [...placement.logicalPosition]
            : null,
        },
      ])),
      selectedDeviceId: this.selectedDeviceId,
      selectedPathwayElement: this.selectedPathwayElement
        ? { ...this.selectedPathwayElement }
        : null,
      selectedLinkId: this.selectedLinkId,
      pingResults: this.pingResults.map((result) => ({ ...result })),
    };
    this.listeners.forEach((listener) => listener());
  }

  addBimImport({ id, sourceFilename, floors, graph, diagnostics = [] }) {
    if (!id || this.bimImports.some((item) => item.id === id)) {
      throw new Error(`Invalid or duplicate BIM import id: ${id}`);
    }
    if (!Array.isArray(floors) || !Array.isArray(graph?.nodes) || !Array.isArray(graph?.edges)) {
      throw new TypeError("A BIM import requires floors and a spatial graph with nodes and edges.");
    }
    const floorIds = new Set(this.floorById.keys());
    const addedFloorIds = new Set();
    for (const floor of floors) {
      if (!floor?.id || !floor?.sourceFloorId || !floor?.label ||
        !Number.isFinite(floor.zMin) || !Number.isFinite(floor.zMax) ||
        floor.zMax <= floor.zMin || floorIds.has(floor.id)) {
        throw new TypeError(`Invalid or duplicate BIM floor: ${floor?.id ?? "(unknown)"}`);
      }
      floorIds.add(floor.id);
      addedFloorIds.add(floor.id);
    }
    const floorIdBySourceId = new Map(floors.map((floor) => [floor.sourceFloorId, floor.id]));
    const imported = {
      id,
      sourceFilename,
      schemaVersion: graph.schema_version,
      coordinateSystem: graph.coordinate_system,
      lengthUnit: graph.length_unit,
      floors: floors.map((floor) => ({ ...floor })),
      nodes: graph.nodes.map((node) => ({
        ...node,
        position_m: [...node.position_m],
        floor_id: floorIdBySourceId.get(node.floor_id) ?? null,
      })),
      edges: graph.edges.map((edge) => ({
        ...edge,
        floor_id: floorIdBySourceId.get(edge.floor_id) ?? null,
      })),
      diagnostics: [...diagnostics, ...(graph.diagnostics ?? [])].map((diagnostic) => ({ ...diagnostic })),
    };
    for (const floor of imported.floors) {
      const importedFloor = { ...floor, isBimImported: true };
      this.floors.push(importedFloor);
      this.floorById.set(importedFloor.id, importedFloor);
    }
    this.bimImports.push(imported);
    try {
      this.rebuildConduitRouter();
    } catch (error) {
      this.bimImports.pop();
      this.floors = this.floors.filter((floor) => !addedFloorIds.has(floor.id));
      this.floorById = new Map(this.floors.map((floor) => [floor.id, floor]));
      throw error;
    }
    this.publish();
    return imported;
  }

  createConduitRouter() {
    const demoFloors = this.floors.filter((floor) => !floor.isBimImported);
    const demoNetwork = createDemoConduitNetwork(demoFloors);
    const junctions = [...demoNetwork.junctions];
    const segments = [...demoNetwork.segments];

    for (const bimImport of this.bimImports) {
      const junctionIdBySourceId = new Map();
      for (const node of bimImport.nodes) {
        const junctionId = `${bimImport.id}:${node.id}`;
        junctionIdBySourceId.set(node.id, junctionId);
        junctions.push({
          id: junctionId,
          kind: node.kind,
          floorId: node.floor_id,
          position: [...node.position_m],
          sourceReferences: [{ kind: "bim", importId: bimImport.id, nodeId: node.id }],
        });
      }
      for (const edge of bimImport.edges) {
        const startJunctionId = junctionIdBySourceId.get(edge.source);
        const endJunctionId = junctionIdBySourceId.get(edge.target);
        if (!startJunctionId || !endJunctionId) {
          throw new TypeError(`BIM pathway ${edge.id} references an unknown junction.`);
        }
        segments.push({
          id: `${bimImport.id}:${edge.id}`,
          floorId: edge.floor_id,
          startJunctionId,
          endJunctionId,
          conduitType: edge.conduit_type ?? "conduit",
          capacityMm2: edge.capacity_mm2,
          maxFillRatio: edge.max_fill_ratio ?? 0.4,
          sourceImportId: bimImport.id,
          sourceEdgeId: edge.id,
        });
      }
    }

    for (const pathway of this.manualPathways) {
      const sourceImport = this.bimImports.find((bimImport) =>
        bimImport.floors.some((floor) => floor.id === pathway.floorId)
      );
      const pathwayFloors = sourceImport
        ? this.floors.filter((floor) =>
          sourceImport.floors.some((importedFloor) => importedFloor.id === floor.id)
        )
        : this.floors.filter((floor) => !floor.isBimImported);
      const selectedFloor = this.floorById.get(pathway.floorId);
      pathwayFloors.sort((left, right) => right.zMin - left.zMin);
      const nodeIds = pathway.points.map((position, index) => {
        const pointFloor = pathway.conduitType !== "riser"
          ? null
          : index === 0 && selectedFloor.zMin <= position[2] &&
            position[2] <= selectedFloor.zMax
            ? selectedFloor
            : pathwayFloors.find((floor) =>
              position[2] >= floor.zMin && position[2] <= floor.zMax
            );
        const floorId = pointFloor?.id ?? pathway.floorId;
        const existing = junctions.find((junction) =>
          junction.floorId === floorId &&
          Math.hypot(
            junction.position[0] - position[0],
            junction.position[1] - position[1],
            junction.position[2] - position[2]
          ) <= 0.1
        );
        const sourceReference = {
          kind: "manual",
          pathwayId: pathway.id,
          pointIndex: index,
        };
        if (existing) {
          if (pathway.conduitType === "riser") existing.kind = "riser-drop";
          existing.sourceReferences ??= [];
          existing.sourceReferences.push(sourceReference);
          return existing.id;
        }
        const id = pathway.pointIds?.[index] ?? `${pathway.id}:junction-${index + 1}`;
        junctions.push({
          id,
          kind: pathway.conduitType === "riser" ? "riser-drop"
            : index === 0 || index === pathway.points.length - 1 ? "segment-end"
              : "intersection",
          floorId,
          position: [...position],
          sourceReferences: [sourceReference],
        });
        return id;
      });
      const junctionById = new Map(junctions.map((junction) => [junction.id, junction]));
      for (let index = 0; index < pathway.points.length - 1; index += 1) {
        const startJunction = junctionById.get(nodeIds[index]);
        const endJunction = junctionById.get(nodeIds[index + 1]);
        const segmentFloorId = startJunction.floorId === endJunction.floorId
          ? startJunction.floorId
          : pathway.floorId;
        const startPointId = nodeIds[index].slice(nodeIds[index].lastIndexOf(":") + 1);
        const endPointId = nodeIds[index + 1].slice(nodeIds[index + 1].lastIndexOf(":") + 1);
        segments.push({
          id: `${pathway.id}:segment-${startPointId}-${endPointId}`,
          floorId: segmentFloorId,
          startJunctionId: nodeIds[index],
          endJunctionId: nodeIds[index + 1],
          conduitType: pathway.conduitType,
          capacityMm2: pathway.capacityMm2,
          maxFillRatio: pathway.maxFillRatio,
          manualPathwayId: pathway.id,
        });
      }
    }

    return new ConduitRouter({ junctions, segments });
  }

  rebuildConduitRouter({ rerouteExisting = true, discardInvalidRoutes = false } = {}) {
    const nextRouter = this.createConduitRouter();
    if (!rerouteExisting) {
      const invalidRoutes = new Set();
      for (const link of this.networkManager.topology.links.values()) {
        if (!link.routingAlgorithm) continue;
        const valid = link.junctionIds.every((id) => nextRouter.junctions.has(id)) &&
          link.conduitSegmentIds.every((id) => nextRouter.segments.has(id));
        if (!valid) {
          if (!discardInvalidRoutes) {
            throw new Error(`Pathway edit would invalidate the existing route for ${link.id}.`);
          }
          invalidRoutes.add(link);
          continue;
        }
        nextRouter.reserveRoute(link.id, {
          segmentIds: link.conduitSegmentIds,
        }, link.cableAreaMm2);
      }

      this.conduitRouter = nextRouter;
      for (const link of this.networkManager.topology.links.values()) {
        if (invalidRoutes.has(link)) {
          link.routePoints = [];
          link.junctionIds = [];
          link.conduitSegmentIds = [];
          link.routingAlgorithm = null;
          continue;
        }
        if (!link.routingAlgorithm) continue;
        link.routePoints = [
          link.routePoints[0],
          ...link.junctionIds.map((id) => [...nextRouter.junctions.get(id).position]),
          link.routePoints[link.routePoints.length - 1],
        ];
      }
      return;
    }

    const routeUpdates = [];
    for (const link of this.networkManager.topology.links.values()) {
      if (!link.routingAlgorithm) continue;
      const deviceA = this.networkManager.findDeviceForPort(link.portAId);
      const deviceB = this.networkManager.findDeviceForPort(link.portBId);
      const route = nextRouter.route(
        this.worldPosition(deviceA),
        this.worldPosition(deviceB),
        {
          cableAreaMm2: link.cableAreaMm2,
          floorId: deviceA.floorId === deviceB.floorId ? deviceA.floorId : null,
        }
      );
      nextRouter.reserveRoute(link.id, route, link.cableAreaMm2);
      routeUpdates.push({ link, route });
    }
    this.conduitRouter = nextRouter;
    for (const { link, route } of routeUpdates) {
      link.routePoints = route.routePoints;
      link.junctionIds = route.junctionIds;
      link.conduitSegmentIds = route.segmentIds;
      link.routingAlgorithm = route.algorithm;
    }
  }

  getPathwayReadiness(floorId = null) {
    const segments = [...this.conduitRouter.segments.values()].filter((segment) =>
      floorId === null ||
      segment.floorId === floorId ||
      this.conduitRouter.junctions.get(segment.startJunctionId)?.floorId === floorId ||
      this.conduitRouter.junctions.get(segment.endJunctionId)?.floorId === floorId
    );
    const routeablePathwayCount = segments.filter((segment) =>
      Number.isFinite(segment.capacityMm2)
    ).length;
    const uncalibratedPathwayCount = segments.length - routeablePathwayCount;
    return {
      floorId,
      pathwayCount: segments.length,
      routeablePathwayCount,
      uncalibratedPathwayCount,
      available: routeablePathwayCount > 0,
    };
  }

  addManualPathway({ floorId, points, conduitType, capacityMm2, maxFillRatio = 0.4 }) {
    if (!this.floorById.has(floorId)) throw new Error(`Unknown floor: ${floorId}`);
    if (!MANUAL_PATHWAY_TYPES.has(conduitType)) {
      throw new TypeError(`Unsupported pathway type: ${conduitType}`);
    }
    if (!Array.isArray(points) || points.length < 2) {
      throw new TypeError("A pathway requires at least two 3D junction coordinates.");
    }
    const normalizedPoints = points.map((point, index) => {
      if (!Array.isArray(point) || point.length !== 3 ||
        point.some((coordinate) => !Number.isFinite(coordinate))) {
        throw new TypeError(`Pathway point ${index + 1} must be a finite [x, y, z] coordinate in meters.`);
      }
      return [...point];
    });
    if (conduitType !== "riser" && normalizedPoints.some((point, index) =>
      index > 0 && Math.abs(point[2] - normalizedPoints[index - 1][2]) > 0.1
    )) {
      throw new TypeError("Use the riser pathway type for vertical floor-to-floor transitions.");
    }
    if (normalizedPoints.some((point, index) =>
      index > 0 && point.every((coordinate, axis) => coordinate === normalizedPoints[index - 1][axis])
    )) {
      throw new TypeError("A pathway cannot contain zero-length segments.");
    }
    if (!Number.isFinite(capacityMm2) || capacityMm2 <= 0) {
      throw new TypeError("Enter the pathway's verified internal cross-sectional area in mm².");
    }
    if (!Number.isFinite(maxFillRatio) || maxFillRatio <= 0 || maxFillRatio > 0.4) {
      throw new RangeError("Pathway fill ratio must be positive and no greater than the 40% design ceiling.");
    }

    const pathway = {
      id: `manual-pathway-${this.nextManualPathwayNumber}`,
      floorId,
      conduitType,
      capacityMm2,
      maxFillRatio,
      points: normalizedPoints,
      pointIds: normalizedPoints.map((_, index) =>
        `manual-pathway-${this.nextManualPathwayNumber}:junction-${index + 1}`
      ),
    };
    this.nextManualPathwayNumber += 1;
    this.manualPathways.push(pathway);
    try {
      this.rebuildConduitRouter();
    } catch (error) {
      this.manualPathways.pop();
      this.nextManualPathwayNumber -= 1;
      throw error;
    }
    this.publish();
    return pathway;
  }

  routeCables({ floorId = null } = {}) {
    const readiness = this.getPathwayReadiness(floorId);
    if (!readiness.available) {
      throw new Error(readiness.uncalibratedPathwayCount > 0
        ? "Pathways were extracted, but their usable cross-sectional capacities are unknown. Draw a pathway with verified capacity before routing."
        : "No pathway segments are available. Draw the cable pathways before routing.");
    }
    const pendingLinks = [...this.networkManager.topology.links.values()].filter((link) => {
      if (link.routingAlgorithm) return false;
      if (floorId === null) return true;
      const deviceA = this.networkManager.findDeviceForPort(link.portAId);
      const deviceB = this.networkManager.findDeviceForPort(link.portBId);
      return deviceA.floorId === floorId || deviceB.floorId === floorId;
    });
    const routeUpdates = [];
    try {
      for (const link of pendingLinks) {
        const deviceA = this.networkManager.findDeviceForPort(link.portAId);
        const deviceB = this.networkManager.findDeviceForPort(link.portBId);
        const route = this.conduitRouter.route(
          this.worldPosition(deviceA),
          this.worldPosition(deviceB),
          {
            cableAreaMm2: link.cableAreaMm2,
            floorId: deviceA.floorId === deviceB.floorId ? deviceA.floorId : null,
          }
        );
        this.conduitRouter.reserveRoute(link.id, route, link.cableAreaMm2);
        routeUpdates.push({ link, route });
      }
    } catch (error) {
      routeUpdates.forEach(({ link }) => this.conduitRouter.releaseRoute(link.id));
      throw error;
    }
    for (const { link, route } of routeUpdates) {
      link.routePoints = route.routePoints;
      link.junctionIds = route.junctionIds;
      link.conduitSegmentIds = route.segmentIds;
      link.routingAlgorithm = route.algorithm;
    }
    this.publish();
    return {
      routedCount: routeUpdates.length,
      overLengthCount: routeUpdates.filter(({ route }) =>
        route.distanceComplianceStatus === "violated"
      ).length,
    };
  }

  worldPosition(device) {
    const floor = this.floorById.get(device.floorId);
    if (!floor) throw new Error(`Device ${device.id} has no known floor for spatial routing.`);
    const [x, y, z] = device.transform.position;
    return [x, y, z + floor.zMin];
  }

  createPlannedLink({
    id,
    portAId,
    portBId,
    cableType = "cat6",
    cableDiameterMm = DEMO_CABLE_DIAMETER_MM,
    status = "up",
    autoRoute = true,
  }) {
    const deviceA = this.networkManager.findDeviceForPort(portAId);
    const deviceB = this.networkManager.findDeviceForPort(portBId);
    const area = cableAreaMm2(cableDiameterMm);
    const route = autoRoute
      ? this.conduitRouter.route(
        this.worldPosition(deviceA),
        this.worldPosition(deviceB),
        {
          cableAreaMm2: area,
          floorId: deviceA.floorId === deviceB.floorId ? deviceA.floorId : null,
        }
      )
      : null;
    if (route) this.conduitRouter.reserveRoute(id, route, area);
    try {
      const link = this.networkManager.connectEthernet({
        id,
        portAId,
        portBId,
        cableType,
        routePoints: route?.routePoints,
        junctionIds: route?.junctionIds,
        conduitSegmentIds: route?.segmentIds,
        routingAlgorithm: route?.algorithm,
        cableAreaMm2: area,
      });
      if (status === "down") this.networkManager.setPortStatus(portAId, "down");
      return link;
    } catch (error) {
      if (route) this.conduitRouter.releaseRoute(id);
      throw error;
    }
  }

  connectEthernet(portAId, portBId, {
    cableType = "cat6",
    cableDiameterMm = DEMO_CABLE_DIAMETER_MM,
    autoRoute = true,
  } = {}) {
    const id = `link-${this.nextLinkNumber}`;
    const link = this.createPlannedLink({
      id,
      portAId,
      portBId,
      cableType,
      cableDiameterMm,
      autoRoute,
    });
    this.nextLinkNumber += 1;
    this.publish();
    return link;
  }

  disconnectEthernet(linkId) {
    const link = this.networkManager.disconnectEthernet(linkId);
    this.conduitRouter.releaseRoute(linkId);
    if (this.selectedLinkId === linkId) this.selectedLinkId = null;
    this.publish();
    return link;
  }

  setEthernetLinkStatus(linkId, status) {
    const link = this.networkManager.topology.links.get(linkId);
    if (!link) throw new Error(`Unknown network link: ${linkId}`);
    this.networkManager.setPortStatus(link.portAId, status);
    this.publish();
    return link;
  }

  selectDevice(deviceId) {
    if (deviceId !== null && !this.networkManager.topology.devices.has(deviceId)) {
      throw new Error(`Unknown network device: ${deviceId}`);
    }
    if (this.selectedDeviceId === deviceId && !this.selectedPathwayElement &&
      this.selectedLinkId === null) return;
    this.selectedDeviceId = deviceId;
    this.selectedPathwayElement = null;
    this.selectedLinkId = null;
    this.publish();
  }

  selectLink(linkId) {
    if (linkId !== null && !this.networkManager.topology.links.has(linkId)) {
      throw new Error(`Unknown network link: ${linkId}`);
    }
    if (this.selectedLinkId === linkId && this.selectedDeviceId === null &&
      !this.selectedPathwayElement) return;
    this.selectedDeviceId = null;
    this.selectedPathwayElement = null;
    this.selectedLinkId = linkId;
    this.publish();
  }

  selectPathwayElement(type, id) {
    if (!["junction", "segment"].includes(type)) {
      throw new TypeError(`Unsupported pathway selection type: ${type}`);
    }
    const collection = type === "junction"
      ? this.conduitRouter.junctions
      : this.conduitRouter.segments;
    if (!collection.has(id)) throw new Error(`Unknown pathway ${type}: ${id}`);
    if (this.selectedPathwayElement?.type === type &&
      this.selectedPathwayElement.id === id && this.selectedDeviceId === null &&
      this.selectedLinkId === null) return;
    this.selectedDeviceId = null;
    this.selectedLinkId = null;
    this.selectedPathwayElement = { type, id };
    this.publish();
  }

  updatePathwayJunctionPosition(junctionId, position) {
    const junction = this.conduitRouter.junctions.get(junctionId);
    if (!junction) throw new Error(`Unknown pathway junction: ${junctionId}`);
    if (!junction.sourceReferences?.length) {
      throw new TypeError(`Pathway junction ${junctionId} is not editable.`);
    }
    const nextPosition = validateTransformVector(position, "Pathway junction position");
    const affectedManualPathways = new Map();
    for (const reference of junction.sourceReferences) {
      if (reference.kind !== "manual") continue;
      const pathway = this.manualPathways.find((item) => item.id === reference.pathwayId);
      if (!pathway) throw new Error(`Unknown manual pathway: ${reference.pathwayId}`);
      const points = affectedManualPathways.get(pathway.id) ?? pathway.points.map((point) => [...point]);
      points[reference.pointIndex] = nextPosition;
      affectedManualPathways.set(pathway.id, points);
    }
    for (const [pathwayId, points] of affectedManualPathways) {
      const pathway = this.manualPathways.find((item) => item.id === pathwayId);
      if (pathway.conduitType !== "riser" && points.some((point) =>
        Math.abs(point[2] - points[0][2]) > 0.1
      )) {
        throw new TypeError("Only riser pathways can contain junctions at different elevations.");
      }
    }

    junction.position = nextPosition;
    for (const reference of junction.sourceReferences) {
      if (reference.kind === "manual") {
        const pathway = this.manualPathways.find((item) => item.id === reference.pathwayId);
        pathway.points[reference.pointIndex] = [...nextPosition];
      } else if (reference.kind === "bim") {
        const bimImport = this.bimImports.find((item) => item.id === reference.importId);
        const node = bimImport?.nodes.find((item) => item.id === reference.nodeId);
        if (!node) throw new Error(`Unknown BIM pathway junction: ${reference.nodeId}`);
        node.position_m = [...nextPosition];
      }
    }
    for (const segment of this.conduitRouter.segments.values()) {
      if (segment.startJunctionId !== junctionId && segment.endJunctionId !== junctionId) continue;
      const start = this.conduitRouter.junctions.get(segment.startJunctionId).position;
      const end = this.conduitRouter.junctions.get(segment.endJunctionId).position;
      segment.lengthMeters = Math.hypot(
        end[0] - start[0],
        end[1] - start[1],
        end[2] - start[2]
      );
    }
    for (const link of this.networkManager.topology.links.values()) {
      const junctionIndex = link.junctionIds.indexOf(junctionId);
      if (junctionIndex >= 0) link.routePoints[junctionIndex + 1] = [...nextPosition];
    }
    this.publish();
  }

  updatePathwaySegment(segmentId, updates) {
    const segment = this.conduitRouter.segments.get(segmentId);
    if (!segment) throw new Error(`Unknown pathway segment: ${segmentId}`);
    if (!segment.manualPathwayId && !segment.sourceImportId) {
      throw new TypeError(`Pathway segment ${segmentId} is not editable.`);
    }
    const nextConduitType = updates.conduitType ?? segment.conduitType;
    const nextCapacity = updates.capacityMm2 === undefined
      ? segment.capacityMm2
      : updates.capacityMm2;
    const nextFillRatio = updates.maxFillRatio ?? segment.maxFillRatio;
    if (!MANUAL_PATHWAY_TYPES.has(nextConduitType) &&
      nextConduitType !== "conduit") {
      throw new TypeError(`Unsupported pathway type: ${nextConduitType}`);
    }
    if (nextCapacity !== null && (!Number.isFinite(nextCapacity) || nextCapacity <= 0)) {
      throw new TypeError("Pathway capacity must be a positive number of square millimeters.");
    }
    if (!Number.isFinite(nextFillRatio) || nextFillRatio <= 0 || nextFillRatio > 0.4) {
      throw new RangeError("Pathway fill ratio must be positive and no greater than the 40% design ceiling.");
    }

    let source;
    if (segment.manualPathwayId) {
      source = this.manualPathways.find((item) => item.id === segment.manualPathwayId);
    } else {
      const bimImport = this.bimImports.find((item) => item.id === segment.sourceImportId);
      source = bimImport?.edges.find((item) => item.id === segment.sourceEdgeId);
    }
    if (!source) throw new Error(`Could not find the source for pathway segment ${segmentId}.`);
    const previous = {
      conduitType: source.conduitType ?? source.conduit_type ?? "conduit",
      capacityMm2: source.capacityMm2 ?? source.capacity_mm2 ?? null,
      maxFillRatio: source.maxFillRatio ?? source.max_fill_ratio ?? 0.4,
    };
    if (segment.manualPathwayId) {
      Object.assign(source, {
        conduitType: nextConduitType,
        capacityMm2: nextCapacity,
        maxFillRatio: nextFillRatio,
      });
    } else {
      Object.assign(source, {
        conduit_type: nextConduitType,
        capacity_mm2: nextCapacity,
        max_fill_ratio: nextFillRatio,
      });
    }
    try {
      this.rebuildConduitRouter({ rerouteExisting: false });
    } catch (error) {
      if (segment.manualPathwayId) {
        Object.assign(source, previous);
      } else {
        Object.assign(source, {
          conduit_type: previous.conduitType,
          capacity_mm2: previous.capacityMm2,
          max_fill_ratio: previous.maxFillRatio,
        });
      }
      throw error;
    }
    this.publish();
  }

  deletePathwayJunction(junctionId) {
    const junction = this.conduitRouter.junctions.get(junctionId);
    if (!junction) throw new Error(`Unknown pathway junction: ${junctionId}`);
    if (!junction.sourceReferences?.length) {
      throw new TypeError(`Pathway junction ${junctionId} is not editable.`);
    }
    const refs = junction.sourceReferences.map((reference) => ({ ...reference }));
    for (const reference of refs) {
      if (reference.kind === "manual") {
        const pathwayIndex = this.manualPathways.findIndex((item) => item.id === reference.pathwayId);
        if (pathwayIndex < 0) continue;
        const pathway = this.manualPathways[pathwayIndex];
        pathway.points.splice(reference.pointIndex, 1);
        pathway.pointIds?.splice(reference.pointIndex, 1);
        if (pathway.points.length < 2) this.manualPathways.splice(pathwayIndex, 1);
      } else if (reference.kind === "bim") {
        const bimImport = this.bimImports.find((item) => item.id === reference.importId);
        if (!bimImport) continue;
        bimImport.nodes = bimImport.nodes.filter((node) => node.id !== reference.nodeId);
        bimImport.edges = bimImport.edges.filter((edge) =>
          edge.source !== reference.nodeId && edge.target !== reference.nodeId
        );
      }
    }
    try {
      this.rebuildConduitRouter({
        rerouteExisting: false,
        discardInvalidRoutes: true,
      });
    } catch (error) {
      throw error;
    }
    this.selectedPathwayElement = null;
    this.publish();
  }

  deletePathwaySegment(segmentId) {
    const segment = this.conduitRouter.segments.get(segmentId);
    if (!segment) throw new Error(`Unknown pathway segment: ${segmentId}`);
    if (segment.manualPathwayId) {
      this.manualPathways = this.manualPathways.filter(
        (pathway) => pathway.id !== segment.manualPathwayId
      );
    } else if (segment.sourceImportId) {
      const bimImport = this.bimImports.find((item) => item.id === segment.sourceImportId);
      if (!bimImport) throw new Error(`Unknown BIM import: ${segment.sourceImportId}`);
      bimImport.edges = bimImport.edges.filter((edge) => edge.id !== segment.sourceEdgeId);
    } else {
      throw new TypeError(`Pathway segment ${segmentId} is not editable.`);
    }
    this.rebuildConduitRouter({ rerouteExisting: false, discardInvalidRoutes: true });
    this.selectedPathwayElement = null;
    this.publish();
  }

  addDeviceFromProfile(profileId, floorId, placement = {}) {
    if (!this.floorById.has(floorId)) throw new Error(`Unknown floor: ${floorId}`);
    const profile = DeviceCatalog.getProfile(profileId);
    const floorplanPosition = placement.floorplanPosition
      ? validateViewPosition(placement.floorplanPosition, "Floorplan placement")
      : null;
    const logicalPosition = placement.logicalPosition
      ? validateViewPosition(placement.logicalPosition, "Logical placement")
      : null;
    const explicitSpatialPosition = placement.spatialPosition
      ? validateTransformVector(placement.spatialPosition, "Spatial placement")
      : null;
    const number = this.nextDeviceNumber;
    const id = `device-${number}`;
    this.nextDeviceNumber += 1;
    const existingModelCount = [...this.networkManager.topology.devices.values()]
      .filter((device) => device.model === profile.model).length;
    const name = existingModelCount > 0
      ? `${profile.model} ${existingModelCount + 1}`
      : profile.model;
    const fallbackPosition = this.nextSpatialPosition(floorId);
    const spatialPosition = explicitSpatialPosition ?? (floorplanPosition
      ? [
        floorplanPosition[0] / DEMO_FLOORPLAN_PIXELS_PER_METER,
        floorplanPosition[1] / DEMO_FLOORPLAN_PIXELS_PER_METER,
        fallbackPosition[2],
      ]
      : fallbackPosition);
    const device = createInstance(profileId, {
      id,
      name,
      floorId,
      position: spatialPosition,
    });

    this.networkManager.addDevice(device);
    this.placements.set(device.id, {
      floorplanPosition: floorplanPosition
        ? floorplanPosition
        : this.nextFloorplanPosition(spatialPosition),
      logicalPosition,
    });
    this.selectedDeviceId = device.id;
    this.publish();
    return device;
  }

  nextFloorplanPosition(spatialPosition) {
    return [
      spatialPosition[0] * DEMO_FLOORPLAN_PIXELS_PER_METER,
      spatialPosition[1] * DEMO_FLOORPLAN_PIXELS_PER_METER,
    ];
  }

  nextSpatialPosition(floorId) {
    const count = [...this.networkManager.topology.devices.values()]
      .filter((device) => device.floorId === floorId).length;
    return [3 + (count % 4) * 4, 3 + Math.floor(count / 4) * 3, 0.4];
  }

  moveDeviceInView(deviceId, coordinateSpace, position, spatialPosition = null) {
    const device = this.networkManager.topology.devices.get(deviceId);
    const placement = this.placements.get(deviceId);
    if (!device || !placement) throw new Error(`Unknown network device: ${deviceId}`);
    if (!["logical-2d", "floorplan-2d"].includes(coordinateSpace)) {
      throw new TypeError(`Unsupported 2D coordinate space: ${coordinateSpace}`);
    }
    if (!Array.isArray(position) || position.length !== 2 ||
      position.some((value) => !Number.isFinite(value))) {
      throw new TypeError("Device view position must be a finite [x, y] pair.");
    }
    if (coordinateSpace === "logical-2d") {
      placement.logicalPosition = [...position];
    } else {
      const nextSpatialPosition = spatialPosition
        ? validateViewPosition(spatialPosition, "Spatial placement")
        : [
          position[0] / DEMO_FLOORPLAN_PIXELS_PER_METER,
          position[1] / DEMO_FLOORPLAN_PIXELS_PER_METER,
        ];
      const previousPosition = [...device.transform.position];
      const previousFloorplanPosition = [...placement.floorplanPosition];
      placement.floorplanPosition = [...position];
      device.transform.position[0] = nextSpatialPosition[0];
      device.transform.position[1] = nextSpatialPosition[1];
      let routingWarning = null;
      try {
        this.rerouteLinksForDevice(deviceId);
      } catch (error) {
        routingWarning = this.invalidateUnavailableRoutes(deviceId, error);
        if (!routingWarning) {
          device.transform.position = previousPosition;
          placement.floorplanPosition = previousFloorplanPosition;
          throw error;
        }
      }
      this.publish();
      return routingWarning ? { routingWarning } : undefined;
    }
    this.publish();
    return undefined;
  }

  renameDevice(deviceId, name) {
    const device = this.networkManager.topology.devices.get(deviceId);
    if (!device) throw new Error(`Unknown network device: ${deviceId}`);
    const normalizedName = name.trim();
    if (!normalizedName) throw new TypeError("Device name cannot be empty.");
    if (device.name === normalizedName) return;
    device.name = normalizedName;
    this.publish();
  }

  setDevicePosition(deviceId, axis, value) {
    const device = this.networkManager.topology.devices.get(deviceId);
    if (!device) throw new Error(`Unknown network device: ${deviceId}`);
    if (!Number.isInteger(axis) || axis < 0 || axis > 2 || !Number.isFinite(value)) {
      throw new TypeError("Device position requires a valid axis and finite value.");
    }
    if (device.transform.position[axis] === value) return;
    const previousPosition = [...device.transform.position];
    const placement = this.placements.get(deviceId);
    const previousFloorplanPosition = placement?.floorplanPosition
      ? [...placement.floorplanPosition]
      : null;
    device.transform.position[axis] = value;
    if (axis < 2 && placement?.floorplanPosition) {
      placement.floorplanPosition[axis] = value * DEMO_FLOORPLAN_PIXELS_PER_METER;
    }
    let routingWarning = null;
    try {
      this.rerouteLinksForDevice(deviceId);
    } catch (error) {
      routingWarning = this.invalidateUnavailableRoutes(deviceId, error);
      if (!routingWarning) {
        device.transform.position = previousPosition;
        if (placement && previousFloorplanPosition) {
          placement.floorplanPosition = previousFloorplanPosition;
        }
        throw error;
      }
    }
    this.publish();
    return routingWarning ? { routingWarning } : undefined;
  }

  setDeviceTransform(deviceId, transform) {
    const device = this.networkManager.topology.devices.get(deviceId);
    if (!device) throw new Error(`Unknown network device: ${deviceId}`);
    if (!transform || typeof transform !== "object") {
      throw new TypeError("Device transform must include position, rotation, and scale vectors.");
    }
    const nextTransform = {
      position: validateTransformVector(transform.position, "Position"),
      rotation: validateTransformVector(transform.rotation, "Rotation"),
      scale: validateTransformVector(transform.scale, "Scale", { positive: true }),
    };
    const previousTransform = {
      position: [...device.transform.position],
      rotation: [...device.transform.rotation],
      scale: [...device.transform.scale],
    };
    const placement = this.placements.get(deviceId);
    const previousFloorplanPosition = placement?.floorplanPosition
      ? [...placement.floorplanPosition]
      : null;
    const positionChanged = nextTransform.position.some(
      (value, axis) => value !== previousTransform.position[axis]
    );
    Object.assign(device.transform, nextTransform);
    if (placement?.floorplanPosition) {
      placement.floorplanPosition = [
        nextTransform.position[0] * DEMO_FLOORPLAN_PIXELS_PER_METER,
        nextTransform.position[1] * DEMO_FLOORPLAN_PIXELS_PER_METER,
      ];
    }
    let routingWarning = null;
    try {
      if (positionChanged) this.rerouteLinksForDevice(deviceId);
    } catch (error) {
      routingWarning = this.invalidateUnavailableRoutes(deviceId, error);
      if (!routingWarning) {
        Object.assign(device.transform, previousTransform);
        if (placement && previousFloorplanPosition) {
          placement.floorplanPosition = previousFloorplanPosition;
        }
        throw error;
      }
    }
    this.publish();
    return routingWarning ? { routingWarning } : undefined;
  }

  invalidateUnavailableRoutes(deviceId, error) {
    if (!isUnavailableConduitRoute(error)) return null;
    const links = [...this.networkManager.topology.links.values()].filter((link) =>
      link.routingAlgorithm && (
        this.networkManager.findDeviceForPort(link.portAId).id === deviceId ||
        this.networkManager.findDeviceForPort(link.portBId).id === deviceId
      )
    );
    if (links.length === 0) return null;
    for (const link of links) {
      this.conduitRouter.releaseRoute(link.id);
      link.routePoints = [];
      link.junctionIds = [];
      link.conduitSegmentIds = [];
      link.routingAlgorithm = null;
    }
    return `Device placement was saved, but ${links.length} cable route${links.length === 1 ? "" : "s"} could not be maintained (${error.message}). Adjust the pathways and route cables again.`;
  }

  setInterfaceAdminEnabled(deviceId, interfaceId, enabled) {
    const networkInterface = this.networkManager.setInterfaceAdminEnabled(
      deviceId,
      interfaceId,
      enabled
    );
    this.publish();
    return networkInterface;
  }

  configureInterface(deviceId, interfaceId, { ipv4Addresses, defaultGateway = "" }) {
    const device = this.networkManager.topology.devices.get(deviceId);
    if (!device) throw new Error(`Unknown network device: ${deviceId}`);
    const networkInterface = device.interfaces.get(interfaceId);
    if (!networkInterface) throw new Error(`Unknown network interface: ${interfaceId}`);
    if (!Array.isArray(ipv4Addresses)) {
      throw new TypeError("IPv4 addresses must be provided as a list of CIDR prefixes.");
    }

    const normalizedAddresses = ipv4Addresses.map((address) => {
      const parsed = parseIpv4Cidr(address.trim());
      return `${parsed.address}/${parsed.prefixLength}`;
    });
    if (new Set(normalizedAddresses.map((address) => address.split("/")[0])).size !==
      normalizedAddresses.length) {
      throw new TypeError("An interface cannot have duplicate IPv4 addresses.");
    }

    const gateway = defaultGateway.trim() || null;
    if (device.kind === "router" && gateway) {
      throw new TypeError("Configure router gateways as static routes, not interface default gateways.");
    }
    if (gateway) {
      ipv4ToInt(gateway);
      if (!normalizedAddresses.some((address) => ipv4PrefixContains(address, gateway))) {
        throw new TypeError("The default gateway must be on a configured interface network.");
      }
    }

    const configuredAddresses = new Set(normalizedAddresses.map((address) => address.split("/")[0]));
    for (const otherDevice of this.networkManager.topology.devices.values()) {
      for (const otherInterface of otherDevice.interfaces.values()) {
        if (otherInterface === networkInterface) continue;
        if (otherInterface.ipv4Addresses.some((address) =>
          configuredAddresses.has(address.split("/")[0])
        )) {
          throw new TypeError("An IPv4 address is already configured on another interface.");
        }
      }
    }

    networkInterface.ipv4Addresses = normalizedAddresses;
    networkInterface.defaultGateway = gateway;
    this.networkManager.emit("interface-addresses-changed", { device, networkInterface });
    this.publish();
    return networkInterface;
  }

  configureSwitch(deviceId, { vlans, portModes, sviAddresses = [], stpPriority }) {
    const device = this.networkManager.topology.devices.get(deviceId);
    if (!device) throw new Error(`Unknown network device: ${deviceId}`);
    if (device.kind !== "switch") throw new TypeError("VLAN and STP settings require a switch.");
    if (!Array.isArray(vlans) || !Array.isArray(portModes)) {
      throw new TypeError("Switch configuration requires VLAN and port-mode lists.");
    }
    if (!Number.isInteger(stpPriority) || stpPriority < 0 || stpPriority > 61440 ||
      stpPriority % 4096 !== 0) {
      throw new RangeError("STP priority must be a multiple of 4096 from 0 through 61440.");
    }

    const vlanMap = new Map();
    for (const vlan of vlans) {
      if (!Number.isInteger(vlan.id) || vlan.id < 1 || vlan.id > 4094 ||
        typeof vlan.name !== "string" || !vlan.name.trim() || vlanMap.has(vlan.id)) {
        throw new TypeError("VLANs require unique IDs from 1 through 4094 and non-empty names.");
      }
      vlanMap.set(vlan.id, { id: vlan.id, name: vlan.name.trim() });
    }
    if (!vlanMap.has(1)) throw new TypeError("VLAN 1 must remain configured.");

    const sviMap = new Map();
    for (const setting of sviAddresses) {
      if (!vlanMap.has(setting.vlanId) || sviMap.has(setting.vlanId)) {
        throw new TypeError(`Invalid or duplicate SVI VLAN: ${setting.vlanId}`);
      }
      if (!setting.address) continue;
      const parsedAddress = parseIpv4Cidr(setting.address);
      if (parsedAddress.prefixLength === 0) {
        throw new TypeError("An SVI prefix length must be from 1 through 32.");
      }
      sviMap.set(setting.vlanId, `${parsedAddress.address}/${parsedAddress.prefixLength}`);
    }
    const sviIps = new Set([...sviMap.values()].map((address) => address.split("/")[0]));
    if (sviIps.size !== sviMap.size) {
      throw new TypeError("Switch SVIs cannot have duplicate IPv4 addresses.");
    }
    for (const otherDevice of this.networkManager.topology.devices.values()) {
      for (const networkInterface of otherDevice.interfaces.values()) {
        if (otherDevice === device && networkInterface.vlanId != null) continue;
        if (networkInterface.ipv4Addresses.some((address) => sviIps.has(address.split("/")[0]))) {
          throw new TypeError("An IPv4 address is already configured on another interface.");
        }
      }
    }

    const modeMap = new Map();
    if (portModes.length !== device.ports.size) {
      throw new TypeError("Every switch port must have a VLAN mode configured.");
    }
    for (const setting of portModes) {
      if (!device.ports.has(setting.portId) || modeMap.has(setting.portId)) {
        throw new TypeError(`Invalid or duplicate switch port: ${setting.portId}`);
      }
      if (setting.mode === "access") {
        if (!vlanMap.has(setting.accessVlan)) {
          throw new TypeError(`Access VLAN ${setting.accessVlan} is not defined.`);
        }
        modeMap.set(setting.portId, { mode: "access", accessVlan: setting.accessVlan });
      } else if (setting.mode === "trunk") {
        if (!Array.isArray(setting.allowedVlans) ||
          !setting.allowedVlans.includes(setting.nativeVlan) ||
          setting.allowedVlans.some((vlanId) => !vlanMap.has(vlanId))) {
          throw new TypeError("A trunk must allow its native VLAN and only configured VLANs.");
        }
        modeMap.set(setting.portId, {
          mode: "trunk",
          allowedVlans: [...new Set(setting.allowedVlans)].sort((a, b) => a - b),
          nativeVlan: setting.nativeVlan,
        });
      } else {
        throw new TypeError(`Unsupported switch port mode: ${setting.mode}`);
      }
    }

    for (const vlanId of device.vlans.keys()) {
      if (!vlanMap.has(vlanId)) device.removeVlan(vlanId);
    }
    for (const vlan of vlanMap.values()) {
      device.vlans.set(vlan.id, vlan);
      device.ensureVlanInterface(vlan.id);
      device.configureSvi(vlan.id, sviMap.get(vlan.id) ?? "");
    }
    device.vlans = vlanMap;
    device.portModes = modeMap;
    for (const vlanId of device.vlanInterfaces.keys()) device.syncVlanInterfaceState(vlanId);
    device.spanningTree.priority = stpPriority;
    device.spanningTree.recomputeRoot();
    this.networkManager.emit("switch-configuration-changed", { device });
    this.publish();
    return device;
  }

  configureStaticRoutes(deviceId, routes) {
    const device = this.networkManager.topology.devices.get(deviceId);
    if (!device) throw new Error(`Unknown network device: ${deviceId}`);
    if (device.kind !== "router") throw new TypeError("Static routes require a router.");
    if (!Array.isArray(routes)) throw new TypeError("Static routes must be provided as a list.");

    const configuredRoutes = routes.map((route) => {
      const configured = new StaticRoute(route);
      if (configured.interfaceId && !device.interfaces.has(configured.interfaceId)) {
        throw new TypeError(`Unknown route interface: ${configured.interfaceId}`);
      }
      return configured;
    });
    const staticEntries = configuredRoutes.map((route) => ({ ...route, type: "static" }));
    device.staticRoutes = configuredRoutes;
    device.rib.routes = [
      ...device.rib.routes.filter((route) => route.type === "connected"),
      ...staticEntries,
    ];
    device.fib.replaceRoutes(device.rib.getRoutes());
    this.publish();
    return configuredRoutes;
  }

  ping(deviceId, interfaceId, destinationIp, { count = 4, ttl = 64 } = {}) {
    if (!Number.isInteger(count) || count < 1 || count > 10) {
      throw new RangeError("Ping count must be an integer from 1 through 10.");
    }
    ipv4ToInt(destinationIp);
    if (!Number.isInteger(ttl) || ttl < 1 || ttl > 255) {
      throw new RangeError("Ping TTL must be an integer from 1 through 255.");
    }

    const results = [];
    for (let index = 0; index < count; index += 1) {
      const sequence = this.nextPingSequence;
      this.nextPingSequence += 1;
      try {
        results.push(this.networkManager.ping(deviceId, interfaceId, destinationIp, {
          ttl,
          sequence,
        }));
      } catch (error) {
        if (error.message.startsWith("No route to ")) {
          const device = this.networkManager.topology.devices.get(deviceId);
          const networkInterface = device?.interfaces.get(interfaceId);
          results.push({
            status: "unreachable",
            sourceIp: networkInterface?.ipv4Addresses[0]?.split("/")[0] ?? null,
            destinationIp,
            sequence,
            roundTripTimeMs: null,
            reason: "no-route",
            transmissions: 0,
          });
        } else {
          throw error;
        }
      }
    }
    this.pingResults = [...results, ...this.pingResults].slice(0, 50);
    this.publish();
    return results;
  }

  rerouteLinksForDevice(deviceId) {
    const connectedLinks = [...this.networkManager.topology.links.values()].filter((link) =>
      link.routingAlgorithm && (
        this.networkManager.findDeviceForPort(link.portAId).id === deviceId ||
        this.networkManager.findDeviceForPort(link.portBId).id === deviceId
      )
    );
    if (connectedLinks.length === 0) return;

    const previousRoutes = connectedLinks.map((link) => ({
      link,
      routePoints: link.routePoints.map((point) => [...point]),
      junctionIds: [...link.junctionIds],
      conduitSegmentIds: [...link.conduitSegmentIds],
      routingAlgorithm: link.routingAlgorithm,
    }));
    connectedLinks.forEach(({ id }) => this.conduitRouter.releaseRoute(id));

    try {
      for (const link of connectedLinks) {
        const deviceA = this.networkManager.findDeviceForPort(link.portAId);
        const deviceB = this.networkManager.findDeviceForPort(link.portBId);
        const route = this.conduitRouter.route(
          this.worldPosition(deviceA),
          this.worldPosition(deviceB),
          {
            cableAreaMm2: link.cableAreaMm2,
            floorId: deviceA.floorId === deviceB.floorId ? deviceA.floorId : null,
          }
        );
        this.conduitRouter.reserveRoute(link.id, route, link.cableAreaMm2);
        link.routePoints = route.routePoints;
        link.junctionIds = route.junctionIds;
        link.conduitSegmentIds = route.segmentIds;
        link.routingAlgorithm = route.algorithm;
      }
    } catch (error) {
      connectedLinks.forEach(({ id }) => this.conduitRouter.releaseRoute(id));
      for (const previous of previousRoutes) {
        previous.link.routePoints = previous.routePoints;
        previous.link.junctionIds = previous.junctionIds;
        previous.link.conduitSegmentIds = previous.conduitSegmentIds;
        previous.link.routingAlgorithm = previous.routingAlgorithm;
        this.conduitRouter.reserveRoute(
          previous.link.id,
          { segmentIds: previous.conduitSegmentIds },
          previous.link.cableAreaMm2
        );
      }
      throw error;
    }
  }
}
