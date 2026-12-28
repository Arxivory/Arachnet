import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { TransformControls } from "three/examples/jsm/controls/TransformControls";
import { Cad3DRenderer } from "../../core/rendering-engine";
import {
  IFC_APPEARANCE_MODES,
  MaterialManager,
} from "../../core/rendering-engine/visualization-settings";
import { createDemoFloorModel, createSpatialPathwayModel } from "./demo-data";
import VisualizationControls from "./VisualizationControls";
import {
  createCablePreviewIndex,
  createPathwayPreviewIndex,
  updateCableJunctionPreview,
  updatePathwayJunctionPreview,
} from "./pathway-visualization";

function disposeObject(object) {
  object?.traverse((child) => {
    child.geometry?.dispose?.();
    if (Array.isArray(child.material)) child.material.forEach((material) => material.dispose());
    else child.material?.dispose?.();
  });
}

function disposeIfcOverrides(root) {
  root?.traverse((child) => {
    if (!child.isMesh || !child.userData.ifcElement) return;
    if (Array.isArray(child.material)) child.material.forEach((material) => material.dispose());
    else child.material?.dispose?.();
  });
}

function captureCamera(renderer) {
  return {
    position: renderer.camera.position.toArray(),
    target: renderer.controls.target.toArray(),
    zoom: renderer.camera.zoom,
  };
}

function restoreCamera(renderer, state) {
  renderer.camera.position.fromArray(state.position);
  renderer.controls.target.fromArray(state.target);
  renderer.camera.zoom = state.zoom;
  renderer.camera.updateProjectionMatrix();
  renderer.controls.update();
  renderer.render();
}

export default function CadModeView({
  floor,
  floors,
  devices,
  deviceModels = {},
  links = [],
  importedModels = [],
  junctions = [],
  pathways = [],
  engineeringDetail = false,
  ifcAppearance = IFC_APPEARANCE_MODES.ORIGINAL,
  onIfcAppearanceChange,
  renderProfile = "balanced",
  onRenderProfileChange,
  pathwayEditorActive = false,
  selectedDeviceId = null,
  selectedPathwayElement = null,
  gizmoMode = "translate",
  onSelectDevice,
  onSelectPathwayElement,
  onTransformPathwayJunction,
  onTransformChange,
  onAddManualPathway,
  onClosePathwayEditor,
}) {
  const canvasRef = useRef(null);
  const rendererRef = useRef(null);
  const transformControlsRef = useRef(null);
  const currentFloorId = useRef(null);
  const cameraByFloor = useRef(new Map());
  const materialManagerRef = useRef(new MaterialManager());
  const modelRef = useRef(null);
  const importedModelRef = useRef(null);
  const pathwayModelRef = useRef(null);
  const pathwayPreviewIndexRef = useRef(null);
  const cablePreviewIndexRef = useRef(null);
  const previewRef = useRef(null);
  const devicesRef = useRef(devices);
  const junctionsRef = useRef(junctions);
  const linksRef = useRef(links);
  const floorsRef = useRef(floors);
  const importedModelsRef = useRef(importedModels);
  const onTransformChangeRef = useRef(onTransformChange);
  const onTransformPathwayJunctionRef = useRef(onTransformPathwayJunction);
  const pathwayEditorActiveRef = useRef(pathwayEditorActive);
  devicesRef.current = devices;
  junctionsRef.current = junctions;
  linksRef.current = links;
  floorsRef.current = floors;
  importedModelsRef.current = importedModels;
  onTransformChangeRef.current = onTransformChange;
  onTransformPathwayJunctionRef.current = onTransformPathwayJunction;
  pathwayEditorActiveRef.current = pathwayEditorActive;
  const [renderError, setRenderError] = useState("");
  const [transformWarning, setTransformWarning] = useState("");
  const [pathwayType, setPathwayType] = useState("metal-tray");
  const [capacityMm2, setCapacityMm2] = useState("");
  const [drawElevation, setDrawElevation] = useState(
    Math.max(floor.zMin, floor.zMax - 0.3)
  );
  const [draftPoints, setDraftPoints] = useState([]);
  const [editorError, setEditorError] = useState("");
  const deviceGeometryKey = useMemo(() => JSON.stringify(devices.map((device) => ({
    id: device.id,
    kind: device.kind,
    floorId: device.floorId,
    position: device.transform?.position ?? device.position,
    rotation: device.transform?.rotation,
    scale: device.transform?.scale,
  }))), [devices]);
  const linkGeometryKey = useMemo(() => JSON.stringify(links.map((link) => ({
    id: link.id,
    status: link.status,
    routePoints: link.routePoints,
  }))), [links]);
  const importedGeometryKey = useMemo(() => JSON.stringify(
    importedModels.map(({ id, floorId }) => ({ id, floorId }))
  ), [importedModels]);

  useEffect(() => {
    if (draftPoints.length === 0) {
      setDrawElevation(Math.max(floor.zMin, floor.zMax - 0.3));
    }
  }, [floor.id, floor.zMin, floor.zMax, draftPoints.length]);

  useEffect(() => {
    try {
      rendererRef.current = new Cad3DRenderer(canvasRef.current);
      const controls = new TransformControls(rendererRef.current.camera, canvasRef.current);
      rendererRef.current.scene.add(controls.getHelper());
      controls.addEventListener("change", () => {
        const object = controls.object;
        if (object?.userData.junctionId) {
          updatePathwayJunctionPreview(
            pathwayPreviewIndexRef.current,
            object.userData.junctionId,
            object.position.toArray()
          );
          updateCableJunctionPreview(
            cablePreviewIndexRef.current,
            object.userData.junctionId,
            [
              object.position.x,
              object.position.y,
              object.position.z - (modelRef.current?.position.z ?? 0),
            ]
          );
        }
        rendererRef.current?.render();
      });
      controls.addEventListener("dragging-changed", (event) => {
        if (rendererRef.current) rendererRef.current.controls.enabled =
          !event.value && !pathwayEditorActiveRef.current;
        if (event.value || !controls.object) return;
        const object = controls.object;
        if (object.userData.junctionId) {
          try {
            onTransformPathwayJunctionRef.current?.(
              object.userData.junctionId,
              object.position.toArray()
            );
            setRenderError("");
          } catch (error) {
            const junction = junctionsRef.current.find(
              ({ id }) => id === object.userData.junctionId
            );
            if (junction) object.position.fromArray(junction.position);
            setRenderError(error.message);
          }
          return;
        }
        try {
          const result = onTransformChangeRef.current?.(object.userData.deviceId, {
            position: object.position.toArray(),
            rotation: object.rotation.toArray().slice(0, 3),
            scale: object.scale.toArray(),
          });
          setTransformWarning(result?.routingWarning ?? "");
        } catch (error) {
          const device = devicesRef.current.find(({ id }) => id === object.userData.deviceId);
          if (device) {
            object.position.fromArray(device.transform.position);
            object.rotation.fromArray(device.transform.rotation);
            object.scale.fromArray(device.transform.scale ?? [1, 1, 1]);
          }
          setRenderError(error.message);
        }
      });
      transformControlsRef.current = controls;
      setRenderError("");
    } catch (error) {
      setRenderError(error.message);
    }

    return () => {
      disposeObject(modelRef.current);
      disposeObject(pathwayModelRef.current);
      disposeIfcOverrides(importedModelRef.current);
      disposeObject(previewRef.current);
      transformControlsRef.current?.detach();
      transformControlsRef.current?.dispose();
      if (transformControlsRef.current?.getHelper()) {
        rendererRef.current?.scene.remove(transformControlsRef.current.getHelper());
      }
      transformControlsRef.current = null;
      rendererRef.current?.dispose();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    rendererRef.current?.setRenderingProfile(renderProfile);
  }, [renderProfile]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;

    if (currentFloorId.current) {
      cameraByFloor.current.set(currentFloorId.current, captureCamera(renderer));
    }

    const previousModel = modelRef.current;
    const previousPathwayModel = pathwayModelRef.current;
    const previousImportedModel = importedModelRef.current;
    transformControlsRef.current?.detach();
    const model = createDemoFloorModel(
      floor.id,
      devicesRef.current,
      linksRef.current,
      floorsRef.current,
      selectedDeviceId,
      deviceModels
    );
    const importedModel = new THREE.Group();
    for (const item of importedModelsRef.current.filter((model) => model.floorId === floor.id)) {
      const object3D = item.object3D.clone(true);
      materialManagerRef.current.apply(object3D, ifcAppearance);
      importedModel.add(object3D);
    }
    const pathwayModel = createSpatialPathwayModel(junctions, pathways, floor, {
      engineeringDetail,
      selectedJunctionId: selectedPathwayElement?.type === "junction"
        ? selectedPathwayElement.id
        : null,
    });
    renderer.setFloor(
      floor.id,
      [{ floorId: floor.id, object3D: importedModel }, { floorId: floor.id, object3D: model }, {
        floorId: floor.id,
        object3D: pathwayModel,
      }],
      { frame: false }
    );
    const savedCamera = cameraByFloor.current.get(floor.id);
    if (savedCamera) restoreCamera(renderer, savedCamera);
    else renderer.frameFloor();
    modelRef.current = model;
    importedModelRef.current = importedModel;
    pathwayModelRef.current = pathwayModel;
    pathwayPreviewIndexRef.current = createPathwayPreviewIndex(pathwayModel);
    cablePreviewIndexRef.current = createCablePreviewIndex(model);
    currentFloorId.current = floor.id;
    disposeObject(previousModel);
    disposeObject(previousPathwayModel);
    disposeIfcOverrides(previousImportedModel);
    setRenderError("");
  }, [
    deviceGeometryKey,
    deviceModels,
    engineeringDetail,
    ifcAppearance,
    floor,
    importedGeometryKey,
    junctions,
    linkGeometryKey,
    pathways,
    selectedPathwayElement,
    selectedDeviceId,
  ]);

  useEffect(() => {
    const controls = transformControlsRef.current;
    const model = modelRef.current;
    if (!controls || !model) return;
    controls.detach();
    if (!pathwayEditorActive && selectedPathwayElement?.type === "junction") {
      controls.setMode("translate");
      pathwayModelRef.current?.traverse((object) => {
        if (object.userData.junctionId === selectedPathwayElement.id &&
          object.name.startsWith("junction:") && object.userData.editable) {
          controls.attach(object);
        }
      });
    } else if (!pathwayEditorActive && selectedDeviceId) {
      controls.setMode(gizmoMode);
      model.traverse((object) => {
        if (object.userData.deviceId === selectedDeviceId) controls.attach(object);
      });
    }
    rendererRef.current?.render();
  }, [
    deviceGeometryKey,
    floor.id,
    gizmoMode,
    pathwayEditorActive,
    selectedDeviceId,
    selectedPathwayElement,
    pathways,
    junctions,
  ]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return undefined;
    renderer.controls.enabled = !pathwayEditorActive &&
      !transformControlsRef.current?.dragging;
    if (transformControlsRef.current) {
      transformControlsRef.current.enabled = !pathwayEditorActive;
    }
    return () => {
      renderer.controls.enabled = true;
    };
  }, [pathwayEditorActive]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return undefined;
    disposeObject(previewRef.current);
    previewRef.current = null;
    if (draftPoints.length > 0) {
      const preview = new THREE.Group();
      const positions = draftPoints.map((point) => new THREE.Vector3(...point));
      if (positions.length > 1) {
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(positions),
          new THREE.LineBasicMaterial({ color: 0xf97316 })
        );
        preview.add(line);
      }
      for (const point of positions) {
        const marker = new THREE.Mesh(
          new THREE.SphereGeometry(0.09, 8, 6),
          new THREE.MeshBasicMaterial({ color: 0xf97316 })
        );
        marker.position.copy(point);
        preview.add(marker);
      }
      renderer.scene.add(preview);
      previewRef.current = preview;
      renderer.render();
    }
    return () => {
      if (previewRef.current) {
        renderer.scene.remove(previewRef.current);
        disposeObject(previewRef.current);
        previewRef.current = null;
        renderer.render();
      }
    };
  }, [draftPoints]);

  function addDraftPoint(event) {
    if (!pathwayEditorActive) return;
    const canvas = canvasRef.current;
    const renderer = rendererRef.current;
    if (!canvas || !renderer) return;
    const bounds = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -((event.clientY - bounds.top) / bounds.height) * 2 + 1
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, renderer.camera);
    const workplane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -drawElevation);
    const position = raycaster.ray.intersectPlane(workplane, new THREE.Vector3());
    if (!position) {
      setEditorError("Could not place a junction on that view plane.");
      return;
    }

    setDraftPoints((current) => [...current, position.toArray()]);
    setEditorError("");
  }

  function selectWorkspaceElement(event) {
    if (pathwayEditorActive || !canvasRef.current || !rendererRef.current) return;
    const bounds = canvasRef.current.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -((event.clientY - bounds.top) / bounds.height) * 2 + 1
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, rendererRef.current.camera);
    const pathwayHit = raycaster.intersectObject(pathwayModelRef.current, true)
      .find(({ object }) => {
        let current = object;
        while (current && !current.userData.junctionId) current = current.parent;
        return Boolean(current?.userData.junctionId);
      });
    if (pathwayHit) {
      let selectedObject = pathwayHit.object;
      while (selectedObject && !selectedObject.userData.junctionId) selectedObject = selectedObject.parent;
      onSelectPathwayElement?.("junction", selectedObject.userData.junctionId);
      return;
    }
    const hit = raycaster.intersectObject(modelRef.current, true)
      .find(({ object }) => {
        let current = object;
        while (current && !current.userData.deviceId) current = current.parent;
        return Boolean(current?.userData.deviceId);
      });
    let selectedObject = hit?.object;
    while (selectedObject && !selectedObject.userData.deviceId) selectedObject = selectedObject.parent;
    onSelectDevice?.(selectedObject?.userData.deviceId ?? null);
  }

  function savePathway() {
    try {
      onAddManualPathway?.({
        floorId: floor.id,
        points: draftPoints,
        conduitType: pathwayType,
        capacityMm2: Number(capacityMm2),
        maxFillRatio: 0.4,
      });
      setDraftPoints([]);
      setEditorError("");
      return true;
    } catch (error) {
      setEditorError(error.message);
      return false;
    }
  }

  function finishEditing() {
    if (draftPoints.length >= 2 && !savePathway()) return;
    setDraftPoints([]);
    setEditorError("");
    onClosePathwayEditor?.();
  }

  return (
    <div className={`render-surface cad-surface${pathwayEditorActive ? " pathway-editing" : ""}`}>
      <canvas
        ref={canvasRef}
        className="render-canvas cad-orbit-canvas"
        aria-label={`${floor.label} 3D CAD view`}
        title="Drag to orbit · Scroll to zoom · Right-drag to pan"
        onClick={pathwayEditorActive ? addDraftPoint : selectWorkspaceElement}
      />
      <VisualizationControls
        ifcAppearance={ifcAppearance}
        onIfcAppearanceChange={onIfcAppearanceChange}
        renderProfile={renderProfile}
        onRenderProfileChange={onRenderProfileChange}
      />
      {pathwayEditorActive && (
        <section className="pathway-editor" aria-label="Manual pathway editor">
          <strong>Draw 3D cable pathway</strong>
          <label>
            Pathway type
            <select value={pathwayType} onChange={(event) => setPathwayType(event.target.value)}>
              <option value="pvc-conduit">PVC conduit</option>
              <option value="metal-conduit">Metal conduit</option>
              <option value="metal-tray">Cable tray</option>
              <option value="ladder-rack">Ladder rack</option>
              <option value="riser">Vertical riser</option>
            </select>
          </label>
          <label>
            Verified internal area (mm²)
            <input
              type="number"
              min="1"
              step="1"
              value={capacityMm2}
              onChange={(event) => setCapacityMm2(event.target.value)}
              placeholder="Measure / enter capacity"
            />
          </label>
          <label>
            Junction elevation (m)
            <input
              type="number"
              step="0.05"
              value={drawElevation}
              onChange={(event) => setDrawElevation(Number(event.target.value))}
            />
          </label>
          <p>
            Click to add junctions and change elevation for risers. Save pathway adds it to the graph;
            Done saves any current draft and closes the editor.
          </p>
          <div className="pathway-editor-actions">
            <button type="button" onClick={() => setDraftPoints((points) => points.slice(0, -1))}>
              Undo point
            </button>
            <button type="button" onClick={savePathway} disabled={draftPoints.length < 2}>
              Save pathway
            </button>
            <button type="button" onClick={() => setDraftPoints([])}>
              Clear
            </button>
            <button type="button" onClick={finishEditing}>
              Done
            </button>
          </div>
          <span>{draftPoints.length} junctions · 40% maximum pathway fill</span>
          {editorError && <p className="pathway-editor-error" role="alert">{editorError}</p>}
        </section>
      )}
      {renderError && <p className="render-error" role="status">3D view unavailable: {renderError}</p>}
      {transformWarning && <p className="render-error" role="status">{transformWarning}</p>}
    </div>
  );
}
