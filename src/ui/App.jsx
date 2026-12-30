import { useEffect, useMemo, useRef, useState } from "react";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader";
import Topbar from "./Topbar";
import Toolbar from "./Toolbar/Toolbar";
import ObjectLibrary from "./ObjectLibrary";
import Workspace from "./Workspace/Workspace";
import HierarchyPanel from "./HierarchyPanel";
import PropertiesPanel from "./PropertiesPanel";
import ConsoleSimulationLogs from "./logs/ConsoleSimulationLogs";
import { VIEW_MODES, ViewController } from "../core/rendering-engine";
import { attachIfcMetadata } from "../core/rendering-engine/visualization-settings";
import { ApplicationStateManager } from "./state/application-state-manager";
import useApplicationState from "./state/useApplicationState";
import { useViewState } from "./Workspace/useViewState";
import { pythonServices } from "../services/python-services";

function parseGlb(data) {
  return new Promise((resolve, reject) => {
    new GLTFLoader().parse(data, "", resolve, reject);
  });
}

export default function App() {
  const [stateManager] = useState(() => new ApplicationStateManager({
    floors: [],
    seedDemoTopology: false,
  }));
  const applicationState = useApplicationState(stateManager);
  const [deviceModels, setDeviceModels] = useState({});
  const requestedDeviceModelPaths = useRef(new Set());
  const loadedDeviceModelsByPath = useRef(new Map());
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    const profilesToLoad = new Map();
    for (const device of applicationState.devices) {
      const modelPath = device.hardwareProfile?.model3D;
      if (typeof modelPath !== "string" || modelPath.trim() === "") continue;
      if (deviceModels[device.profileId]) continue;
      const profileIds = profilesToLoad.get(modelPath) ?? [];
      profileIds.push(device.profileId);
      profilesToLoad.set(modelPath, profileIds);
    }

    const profilesAlreadyLoaded = {};
    for (const [modelPath, profileIds] of profilesToLoad) {
      const loadedModel = loadedDeviceModelsByPath.current.get(modelPath);
      if (!loadedModel) continue;
      for (const profileId of profileIds) profilesAlreadyLoaded[profileId] = loadedModel;
    }
    if (Object.keys(profilesAlreadyLoaded).length > 0) {
      setDeviceModels((current) => ({ ...current, ...profilesAlreadyLoaded }));
    }

    const loader = new GLTFLoader();
    for (const [modelPath, profileIds] of profilesToLoad) {
      if (loadedDeviceModelsByPath.current.has(modelPath) ||
        requestedDeviceModelPaths.current.has(modelPath)) continue;
      requestedDeviceModelPaths.current.add(modelPath);
      const assetPath = modelPath.replace(/^\/+/, "");
      loader.load(
        `${process.env.PUBLIC_URL}/${assetPath}`,
        (gltf) => {
          loadedDeviceModelsByPath.current.set(modelPath, gltf.scene);
          if (!mounted.current) return;
          setDeviceModels((current) => {
            const next = { ...current };
            for (const profileId of profileIds) next[profileId] = gltf.scene;
            return next;
          });
        },
        undefined,
        (error) => {
          console.warn(`Unable to load device model "${assetPath}"; using the fallback model.`, error);
        }
      );
    }
  }, [applicationState.devices, deviceModels]);
  const [viewController] = useState(() => new ViewController());
  const viewState = useViewState(viewController);
  const visibleDevices = viewState.mode === "interactive"
    ? applicationState.devices
    : applicationState.devices.filter((device) => device.floorId === viewState.floorId);
  const selectedDevice = visibleDevices.find(
    ({ id }) => id === applicationState.selectedDeviceId
  ) ?? null;
  const selectedPathwayElement = applicationState.selectedPathwayElement;
  const selectedLink = applicationState.links.find(
    ({ id }) => id === applicationState.selectedLinkId
  ) ?? null;
  const selectedJunction = selectedPathwayElement?.type === "junction"
    ? applicationState.junctions.find(({ id }) => id === selectedPathwayElement.id) ?? null
    : null;
  const connectedPathways = useMemo(() => {
    if (!selectedJunction) return [];
    const connectedIds = new Set(selectedJunction.connectedSegmentIds ?? []);
    return applicationState.pathways.filter(({ id }) => connectedIds.has(id));
  }, [applicationState.pathways, selectedJunction]);
  const selectedPathway = selectedPathwayElement?.type === "segment"
    ? applicationState.pathways.find(({ id }) => id === selectedPathwayElement.id) ?? null
    : null;
  const hierarchyJunctions = useMemo(() => {
    if (viewState.mode === VIEW_MODES.INTERACTIVE) return applicationState.junctions;
    return applicationState.junctions.filter((junction) =>
      junction.floorId === viewState.floorId
    );
  }, [applicationState.junctions, viewState.floorId, viewState.mode]);
  const hierarchyPathways = useMemo(() => {
    if (viewState.mode === VIEW_MODES.INTERACTIVE) return applicationState.pathways;
    const floorJunctionIds = new Set(hierarchyJunctions.map(({ id }) => id));
    return applicationState.pathways.filter((pathway) =>
      pathway.floorId === viewState.floorId ||
      floorJunctionIds.has(pathway.startJunctionId) ||
      floorJunctionIds.has(pathway.endJunctionId)
    );
  }, [applicationState.pathways, hierarchyJunctions, viewState.floorId, viewState.mode]);
  const [interactionMode, setInteractionMode] = useState("select");
  const [importedModels, setImportedModels] = useState([]);
  const [pathwayEditorActive, setPathwayEditorActive] = useState(false);
  const [engineeringDetail, setEngineeringDetail] = useState(false);
  const [gizmoMode, setGizmoMode] = useState("translate");
  const [ifcAppearance, setIfcAppearance] = useState("original");
  const [renderProfile, setRenderProfile] = useState("balanced");

  async function importBim(file, { signal, onJobUpdate } = {}) {
    const result = await pythonServices.bimIngestion.uploadIfc(file, { signal, onJobUpdate });
    const sourceFloors = [...(result.job.metadata.floors ?? result.manifest.floors ?? [])];
    if (result.models.some((model) => !model.floor_id)) {
      sourceFloors.push({
        id: "__unassigned__",
        name: "Unassigned geometry",
        elevation_m: 0,
      });
    }
    const floorIdBySourceId = new Map(sourceFloors.map((floor) => [
      floor.id,
      `bim-${result.job.id}-${floor.id}`,
    ]));
    const importedFloors = sourceFloors.map((floor, index) => {
      const zMin = floor.elevation_m ?? index * 3.2;
      return {
        id: floorIdBySourceId.get(floor.id),
        sourceFloorId: floor.id,
        label: floor.name || `Floor ${index + 1}`,
        zMin,
        zMax: zMin + 3.2,
        isBimImported: true,
      };
    });
    const loadedModels = await Promise.all(result.models.map(async (model) => {
      const gltf = await parseGlb(model.data);
      attachIfcMetadata(gltf.scene, result.manifest.rendered_elements);
      return {
        id: `${result.job.id}-${model.filename}`,
        floorId: floorIdBySourceId.get(model.floor_id ?? "__unassigned__") ?? null,
        object3D: gltf.scene,
      };
    }));
    stateManager.addBimImport({
      id: result.job.id,
      sourceFilename: result.job.source_filename,
      floors: importedFloors,
      graph: result.graph,
      diagnostics: result.job.diagnostics,
    });
    setImportedModels((current) => [...current, ...loadedModels]);
    if (importedFloors.length > 0) {
      viewController.setMode(VIEW_MODES.CAD, { floorId: importedFloors[0].id });
    }
    return {
      floorCount: importedFloors.length,
      nodeCount: result.graph.nodes.length,
      edgeCount: result.graph.edges.length,
      unassignedModelCount: result.models.filter((model) => !model.floor_id).length,
    };
  }

  function openPathwayEditor() {
    const floorId = viewState.floorId ?? applicationState.floors[0]?.id;
    if (!floorId) return;
    setPathwayEditorActive(true);
    viewController.setMode(VIEW_MODES.CAD, { floorId });
  }

  function routeCables() {
    const floorId = viewState.floorId;
    if (!floorId) {
      return {
        needsPathways: true,
        message: "Import a BIM file to add a floor before routing cables.",
      };
    }
    const readiness = stateManager.getPathwayReadiness(floorId);
    if (!readiness.available) {
      openPathwayEditor();
      return {
        needsPathways: true,
        message: readiness.uncalibratedPathwayCount > 0
          ? "Extracted pathways have no verified capacity. Add a pathway with measured capacity before routing."
          : "No pathway segments on this floor. Draw pathways in 3D before routing.",
      };
    }
    setPathwayEditorActive(false);
    return stateManager.routeCables({ floorId });
  }

  return (
    <div className="app">
      <Topbar />
      <Toolbar
        viewController={viewController}
        interactionMode={interactionMode}
        onInteractionModeChange={setInteractionMode}
        onImportBim={importBim}
        onRouteCables={routeCables}
        onDrawPathway={openPathwayEditor}
        onClosePathwayEditor={() => setPathwayEditorActive(false)}
        pathwayReadiness={stateManager.getPathwayReadiness(viewState.floorId)}
        engineeringDetail={engineeringDetail}
        onEngineeringDetailChange={setEngineeringDetail}
      />
      <div className="main-layout">
        <ObjectLibrary/>
        <div className="workspace-column">
          <Workspace
            viewController={viewController}
            floors={applicationState.floors}
            interactionMode={interactionMode}
            devices={applicationState.devices}
            links={applicationState.links}
            importedModels={importedModels}
            deviceModels={deviceModels}
            junctions={applicationState.junctions}
            pathways={applicationState.pathways}
            selectedPathwayElement={selectedPathwayElement}
            selectedLinkId={applicationState.selectedLinkId}
            engineeringDetail={engineeringDetail}
            ifcAppearance={ifcAppearance}
            onIfcAppearanceChange={setIfcAppearance}
            renderProfile={renderProfile}
            onRenderProfileChange={setRenderProfile}
            pathwayEditorActive={pathwayEditorActive}
            onClosePathwayEditor={() => setPathwayEditorActive(false)}
            placements={applicationState.placements}
            selectedDeviceId={applicationState.selectedDeviceId}
            gizmoMode={gizmoMode}
            onSelectDevice={(deviceId) => stateManager.selectDevice(deviceId)}
            onSelectPathwayElement={(type, id) => stateManager.selectPathwayElement(type, id)}
            onSelectLink={(linkId) => stateManager.selectLink(linkId)}
            onTransformPathwayJunction={(junctionId, position) =>
              stateManager.updatePathwayJunctionPosition(junctionId, position)}
            onMoveDevice={(deviceId, coordinateSpace, position, spatialPosition) =>
              stateManager.moveDeviceInView(deviceId, coordinateSpace, position, spatialPosition)}
            onTransformChange={(deviceId, transform) =>
              stateManager.setDeviceTransform(deviceId, transform)}
            onAddDevice={(profileId, floorId, placement) =>
              stateManager.addDeviceFromProfile(profileId, floorId, placement)}
            onConnectEthernet={(portAId, portBId, options) =>
              stateManager.connectEthernet(portAId, portBId, {
                ...options,
                autoRoute: false,
              })}
            onAddManualPathway={(pathway) => stateManager.addManualPathway(pathway)}
          />
          <ConsoleSimulationLogs />
        </div>
        <div className="right-panel">
          <HierarchyPanel
            devices={visibleDevices}
            junctions={hierarchyJunctions}
            pathways={hierarchyPathways}
            floors={applicationState.floors}
            groupByFloor={viewState.mode === "interactive"}
            selectedDeviceId={applicationState.selectedDeviceId}
            selectedPathwayElement={applicationState.selectedPathwayElement}
            links={applicationState.links}
            selectedLinkId={applicationState.selectedLinkId}
            onSelectDevice={(deviceId) => stateManager.selectDevice(deviceId)}
            onSelectPathwayElement={(type, id) => stateManager.selectPathwayElement(type, id)}
            onSelectLink={(linkId) => stateManager.selectLink(linkId)}
          />
          <PropertiesPanel
            device={selectedDevice}
            link={selectedLink}
            junction={selectedJunction}
            pathway={selectedPathway}
            connectedPathways={connectedPathways}
            floors={stateManager.floors}
            links={applicationState.links}
            showPhysicalMeasurement={
              viewState.mode === VIEW_MODES.CAD || viewState.mode === VIEW_MODES.INTERACTIVE
            }
            onDisconnectLink={(linkId) => stateManager.disconnectEthernet(linkId)}
            onSetLinkStatus={(linkId, status) =>
              stateManager.setEthernetLinkStatus(linkId, status)}
            onRename={(deviceId, name) => stateManager.renameDevice(deviceId, name)}
            onPositionChange={(deviceId, axis, value) =>
              stateManager.setDevicePosition(deviceId, axis, value)}
            onTransformChange={(deviceId, transform) =>
              stateManager.setDeviceTransform(deviceId, transform)}
            gizmoMode={gizmoMode}
            onGizmoModeChange={setGizmoMode}
            showSpatialTransform={
              viewState.mode === VIEW_MODES.CAD || viewState.mode === VIEW_MODES.INTERACTIVE
            }
            onInterfaceAdminChange={(deviceId, interfaceId, enabled) =>
              stateManager.setInterfaceAdminEnabled(deviceId, interfaceId, enabled)}
            onApplyInterface={(deviceId, interfaceId, config) =>
              stateManager.configureInterface(deviceId, interfaceId, config)}
            onApplySwitch={(deviceId, config) =>
              stateManager.configureSwitch(deviceId, config)}
            onApplyRoutes={(deviceId, routes) =>
              stateManager.configureStaticRoutes(deviceId, routes)}
            onPing={(deviceId, interfaceId, destinationIp, options) =>
              stateManager.ping(deviceId, interfaceId, destinationIp, options)}
            pingResults={applicationState.pingResults}
            onPathwayPositionChange={(junctionId, position) =>
              stateManager.updatePathwayJunctionPosition(junctionId, position)}
            onUpdatePathway={(segmentId, updates) =>
              stateManager.updatePathwaySegment(segmentId, updates)}
            onDeletePathwayJunction={(junctionId) =>
              stateManager.deletePathwayJunction(junctionId)}
            onDeletePathway={(segmentId) =>
              stateManager.deletePathwaySegment(segmentId)}
          />
        </div>
      </div>
    </div>
  );
}