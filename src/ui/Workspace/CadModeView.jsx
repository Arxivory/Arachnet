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
import {
  clampGridDivisions,
  createPathwayGrid,
  GRID_DIVISIONS_MAX,
  GRID_DIVISIONS_MIN,
  getPathwayDrawingBounds,
  isInsidePathwayBounds,
  rotateDraftPoints,
  snapPositionToGrid,
} from "./pathway-drawing";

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
  selectedLinkId = null,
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
  onSelectLink,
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
  const gridRef = useRef(null);
  const cursorRef = useRef(null);
  const snapMarkerRef = useRef(null);
  const cursorLineRef = useRef(null);
  const devicesRef = useRef(devices);
  const junctionsRef = useRef(junctions);
  const linksRef = useRef(links);
  const floorsRef = useRef(floors);
  const importedModelsRef = useRef(importedModels);
  const onTransformChangeRef = useRef(onTransformChange);
  const onTransformPathwayJunctionRef = useRef(onTransformPathwayJunction);
  const pathwayEditorActiveRef = useRef(pathwayEditorActive);
  const drawingModeRef = useRef("draw");
  devicesRef.current = devices;
  junctionsRef.current = junctions;
  linksRef.current = links;
  floorsRef.current = floors;
  importedModelsRef.current = importedModels;
  onTransformChangeRef.current = onTransformChange;
  onTransformPathwayJunctionRef.current = onTransformPathwayJunction;
  pathwayEditorActiveRef.current = pathwayEditorActive;
  const [drawingMode, setDrawingMode] = useState("draw");
  const [gridVisible, setGridVisible] = useState(true);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [snapToJunctions, setSnapToJunctions] = useState(true);
  const [gridDivisions, setGridDivisions] = useState(20);
  const [coordinateX, setCoordinateX] = useState(0);
  const [coordinateY, setCoordinateY] = useState(0);
  const [rotationDegrees, setRotationDegrees] = useState(0);
  drawingModeRef.current = drawingMode;
  const [renderError, setRenderError] = useState("");
  const [transformWarning, setTransformWarning] = useState("");
  const [pathwayType, setPathwayType] = useState("metal-tray");
  const [capacityMm2, setCapacityMm2] = useState("");
  const [drawElevation, setDrawElevation] = useState(
    Math.max(floor.zMin, floor.zMax - 0.3)
  );
  const [draftPoints, setDraftPoints] = useState([]);
  const [editorError, setEditorError] = useState("");
  const drawingBounds = useMemo(
    () => getPathwayDrawingBounds(floor, importedModels, devices, pathways),
    [devices, floor, importedModels, pathways]
  );
  const drawingBoundsKey = useMemo(() => JSON.stringify(drawingBounds), [drawingBounds]);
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
      setDrawingMode("draw");
      setRotationDegrees(0);
    }
  }, [floor.id, floor.zMin, floor.zMax, draftPoints.length]);

  useEffect(() => {
    if (pathwayEditorActive && draftPoints.length === 0) setDrawingMode("draw");
  }, [draftPoints.length, pathwayEditorActive]);

  useEffect(() => {
    if (draftPoints.length > 0) return;
    setCoordinateX(Number(((drawingBounds.minX + drawingBounds.maxX) / 2).toFixed(3)));
    setCoordinateY(Number(((drawingBounds.minY + drawingBounds.maxY) / 2).toFixed(3)));
  }, [
    drawingBounds.maxX,
    drawingBounds.maxY,
    drawingBounds.minX,
    drawingBounds.minY,
    draftPoints.length,
  ]);

  useEffect(() => {
    try {
      rendererRef.current = new Cad3DRenderer(canvasRef.current);
      const cursor = new THREE.Mesh(
        new THREE.SphereGeometry(0.085, 10, 8),
        new THREE.MeshBasicMaterial({ color: 0x2563eb, depthTest: false })
      );
      cursor.name = "pathway drawing cursor";
      cursor.renderOrder = 5;
      cursor.visible = false;
      rendererRef.current.scene.add(cursor);
      cursorRef.current = cursor;
      const snapMarker = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 12, 8),
        new THREE.MeshBasicMaterial({ color: 0x22c55e, wireframe: true, depthTest: false })
      );
      snapMarker.name = "pathway junction snap highlight";
      snapMarker.renderOrder = 6;
      snapMarker.visible = false;
      rendererRef.current.scene.add(snapMarker);
      snapMarkerRef.current = snapMarker;
      const cursorLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
        new THREE.LineBasicMaterial({
          color: 0x2563eb,
          transparent: true,
          opacity: 0.72,
          depthTest: false,
        })
      );
      cursorLine.name = "pathway drawing preview segment";
      cursorLine.renderOrder = 5;
      cursorLine.visible = false;
      rendererRef.current.scene.add(cursorLine);
      cursorLineRef.current = cursorLine;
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
          !event.value && (
            !pathwayEditorActiveRef.current || drawingModeRef.current === "view"
          );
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
      disposeObject(gridRef.current);
      [cursorRef.current, snapMarkerRef.current, cursorLineRef.current].forEach((object) => {
        if (!object) return;
        rendererRef.current?.scene.remove(object);
        disposeObject(object);
      });
      gridRef.current = null;
      cursorRef.current = null;
      snapMarkerRef.current = null;
      cursorLineRef.current = null;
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
      deviceModels,
      { selectedLinkId }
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
    selectedLinkId,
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
    renderer.controls.enabled = (!pathwayEditorActive || drawingMode === "view") &&
      !transformControlsRef.current?.dragging;
    if (transformControlsRef.current) {
      transformControlsRef.current.enabled = !pathwayEditorActive;
    }
    return () => {
      renderer.controls.enabled = true;
    };
  }, [drawingMode, pathwayEditorActive]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return undefined;
    if (!pathwayEditorActive || drawingMode !== "draw") {
      if (cursorRef.current) cursorRef.current.visible = false;
      if (snapMarkerRef.current) snapMarkerRef.current.visible = false;
      if (cursorLineRef.current) cursorLineRef.current.visible = false;
    }
    if (gridRef.current) {
      renderer.scene.remove(gridRef.current);
      disposeObject(gridRef.current);
      gridRef.current = null;
    }
    if (pathwayEditorActive && drawingMode === "draw" && gridVisible) {
      gridRef.current = createPathwayGrid(
        drawingBounds,
        gridDivisions,
        drawElevation - 0.015
      );
      renderer.scene.add(gridRef.current);
    }
    renderer.render();
    return () => {
      if (gridRef.current) {
        renderer.scene.remove(gridRef.current);
        disposeObject(gridRef.current);
        gridRef.current = null;
        renderer.render();
      }
    };
  }, [
    drawingBounds,
    drawingBoundsKey,
    drawingMode,
    drawElevation,
    gridDivisions,
    gridVisible,
    pathwayEditorActive,
  ]);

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

  function getDraftPosition(event) {
    const canvas = canvasRef.current;
    const renderer = rendererRef.current;
    if (!canvas || !renderer) return null;
    const bounds = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -((event.clientY - bounds.top) / bounds.height) * 2 + 1
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, renderer.camera);
    const workplane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -drawElevation);
    const position = raycaster.ray.intersectPlane(workplane, new THREE.Vector3());
    if (!position || !isInsidePathwayBounds(position.toArray(), drawingBounds)) return null;

    if (snapToJunctions) {
      let nearest = null;
      let nearestDistance = Infinity;
      for (const junction of junctionsRef.current) {
        if (junction.floorId !== floor.id) continue;
        if (pathwayType !== "riser" && Math.abs(junction.position[2] - drawElevation) > 0.1) continue;
        const projected = new THREE.Vector3(...junction.position).project(renderer.camera);
        const screenX = bounds.left + ((projected.x + 1) * bounds.width) / 2;
        const screenY = bounds.top + ((1 - projected.y) * bounds.height) / 2;
        const distance = Math.hypot(event.clientX - screenX, event.clientY - screenY);
        if (distance <= 16 && distance < nearestDistance) {
          nearest = junction;
          nearestDistance = distance;
        }
      }
      if (nearest) return new THREE.Vector3(...nearest.position);
    }

    const placement = snapToGrid
      ? snapPositionToGrid(position.toArray(), drawingBounds, gridDivisions)
      : position.toArray();
    return isInsidePathwayBounds(placement, drawingBounds)
      ? new THREE.Vector3(...placement)
      : null;
  }

  function updateDrawingCursor(event) {
    if (!pathwayEditorActive || drawingMode !== "draw") return;
    const position = getDraftPosition(event);
    if (!position) {
      if (cursorRef.current) cursorRef.current.visible = false;
      if (snapMarkerRef.current) snapMarkerRef.current.visible = false;
      if (cursorLineRef.current) cursorLineRef.current.visible = false;
      rendererRef.current?.render();
      return;
    }

    if (cursorRef.current) {
      cursorRef.current.position.copy(position);
      cursorRef.current.visible = true;
    }
    const snappedJunction = snapToJunctions
      ? junctionsRef.current.find((junction) =>
        junction.floorId === floor.id &&
        Math.hypot(
          junction.position[0] - position.x,
          junction.position[1] - position.y,
          junction.position[2] - position.z
        ) < 1e-6
      )
      : null;
    if (snapMarkerRef.current) {
      snapMarkerRef.current.visible = Boolean(snappedJunction);
      if (snappedJunction) snapMarkerRef.current.position.fromArray(snappedJunction.position);
    }
    if (cursorLineRef.current) {
      const lastPoint = draftPoints[draftPoints.length - 1];
      cursorLineRef.current.visible = Boolean(lastPoint);
      if (lastPoint) {
        const attribute = cursorLineRef.current.geometry.getAttribute("position");
        attribute.setXYZ(0, ...lastPoint);
        attribute.setXYZ(1, position.x, position.y, position.z);
        attribute.needsUpdate = true;
        cursorLineRef.current.geometry.computeBoundingSphere();
      }
    }
    rendererRef.current?.render();
  }

  function addDraftPosition(position) {
    if (!position || !isInsidePathwayBounds(position, drawingBounds)) {
      setEditorError("Choose a junction within the building grid bounds.");
      return;
    }
    setCoordinateX(Number(position[0].toFixed(3)));
    setCoordinateY(Number(position[1].toFixed(3)));
    setDraftPoints((current) => [...current, [...position]]);
    setEditorError("");
  }

  function addDraftPoint(event) {
    if (!pathwayEditorActive || drawingMode !== "draw") return;
    const position = getDraftPosition(event);
    if (!position) {
      setEditorError("Place the junction inside the visible grid bounds.");
      return;
    }
    addDraftPosition(position.toArray());
  }

  function addCoordinatePoint() {
    if (String(coordinateX).trim() === "" || String(coordinateY).trim() === "") {
      setEditorError("Enter both X and Y coordinates.");
      return;
    }
    const position = [Number(coordinateX), Number(coordinateY), drawElevation];
    if (!position.every(Number.isFinite) || !isInsidePathwayBounds(position, drawingBounds)) {
      setEditorError("Coordinates must be within the building grid bounds.");
      return;
    }
    const snappedPosition = snapToGrid
      ? snapPositionToGrid(position, drawingBounds, gridDivisions)
      : position;
    addDraftPosition(snappedPosition);
  }

  function applyDraftRotation() {
    const angle = Number(rotationDegrees);
    if (!Number.isFinite(angle) || angle < -360 || angle > 360) {
      setEditorError("Draft rotation must be between -360° and 360°.");
      return;
    }
    const rotated = rotateDraftPoints(draftPoints, angle);
    if (rotated.some((point) => !isInsidePathwayBounds(point, drawingBounds))) {
      setEditorError("Rotation would move a junction outside the building grid bounds.");
      return;
    }
    setDraftPoints(rotated);
    setRotationDegrees(0);
    setEditorError("");
  }

  function selectWorkspaceElement(event) {
    if ((pathwayEditorActive && drawingMode !== "view") ||
      !canvasRef.current || !rendererRef.current) return;
    const bounds = canvasRef.current.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -((event.clientY - bounds.top) / bounds.height) * 2 + 1
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, rendererRef.current.camera);
    raycaster.params.Line.threshold = 0.12;
    const cableHit = raycaster.intersectObject(modelRef.current, true)
      .find(({ object }) => {
        let current = object;
        while (current && !current.userData.linkId) current = current.parent;
        return Boolean(current?.userData.linkId);
      });
    if (cableHit) {
      let selectedCable = cableHit.object;
      while (selectedCable && !selectedCable.userData.linkId) {
        selectedCable = selectedCable.parent;
      }
      onSelectLink?.(selectedCable.userData.linkId);
      return;
    }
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
        className={`render-canvas cad-orbit-canvas pathway-canvas-${drawingMode}`}
        aria-label={`${floor.label} 3D CAD view`}
        title={pathwayEditorActive && drawingMode === "draw"
          ? "Click to place pathway junctions"
          : "Drag to orbit · Scroll to zoom · Right-drag to pan"}
        onClick={pathwayEditorActive && drawingMode === "draw"
          ? addDraftPoint
          : selectWorkspaceElement}
        onPointerMove={updateDrawingCursor}
        onPointerLeave={() => {
          if (cursorRef.current) cursorRef.current.visible = false;
          if (snapMarkerRef.current) snapMarkerRef.current.visible = false;
          if (cursorLineRef.current) cursorLineRef.current.visible = false;
          rendererRef.current?.render();
        }}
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
          <div className="pathway-editor-modes" role="group" aria-label="Pathway editor interaction mode">
            <button
              type="button"
              aria-pressed={drawingMode === "draw"}
              onClick={() => setDrawingMode("draw")}
            >
              Drawing mode
            </button>
            <button
              type="button"
              aria-pressed={drawingMode === "view"}
              onClick={() => setDrawingMode("view")}
            >
              Viewing mode
            </button>
          </div>
          <div className="pathway-editor-toggles">
            <label>
              <input
                type="checkbox"
                checked={gridVisible}
                onChange={(event) => setGridVisible(event.target.checked)}
              />
              Show grid
            </label>
            <label>
              <input
                type="checkbox"
                checked={snapToGrid}
                onChange={(event) => setSnapToGrid(event.target.checked)}
              />
              Snap to grid
            </label>
            <label>
              <input
                type="checkbox"
                checked={snapToJunctions}
                onChange={(event) => setSnapToJunctions(event.target.checked)}
              />
              Snap to saved junctions
            </label>
          </div>
          <label>
            Grid divisions ({GRID_DIVISIONS_MIN}–{GRID_DIVISIONS_MAX})
            <input
              type="number"
              min={GRID_DIVISIONS_MIN}
              max={GRID_DIVISIONS_MAX}
              step="1"
              value={gridDivisions}
              onChange={(event) => setGridDivisions(clampGridDivisions(event.target.value))}
            />
          </label>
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
              min={floor.zMin}
              max={floor.zMax}
              step="0.05"
              value={drawElevation}
              onChange={(event) => {
                const elevation = Number(event.target.value);
                if (Number.isFinite(elevation) &&
                  elevation >= floor.zMin && elevation <= floor.zMax) {
                  setDrawElevation(elevation);
                }
              }}
            />
          </label>
          <fieldset className="pathway-coordinate-fields">
            <legend>Precise placement (m)</legend>
            <label>
              X
              <input
                type="number"
                min={drawingBounds.minX}
                max={drawingBounds.maxX}
                step="0.1"
                value={coordinateX}
                onChange={(event) => setCoordinateX(event.target.value)}
              />
            </label>
            <label>
              Y
              <input
                type="number"
                min={drawingBounds.minY}
                max={drawingBounds.maxY}
                step="0.1"
                value={coordinateY}
                onChange={(event) => setCoordinateY(event.target.value)}
              />
            </label>
            <button type="button" onClick={addCoordinatePoint}>Add at coordinates</button>
          </fieldset>
          <div className="pathway-rotation-control">
            <label>
              Rotate draft (°)
              <input
                type="number"
                min="-360"
                max="360"
                step="1"
                value={rotationDegrees}
                onChange={(event) => setRotationDegrees(event.target.value)}
              />
            </label>
            <button
              type="button"
              onClick={applyDraftRotation}
              disabled={draftPoints.length < 2}
            >
              Apply rotation
            </button>
          </div>
          <p>
            Grid covers X {drawingBounds.minX.toFixed(2)}–{drawingBounds.maxX.toFixed(2)} m
            {" · "}Y {drawingBounds.minY.toFixed(2)}–{drawingBounds.maxY.toFixed(2)} m.
            {drawingMode === "draw"
              ? " Click to place; green highlight snaps to a saved junction."
              : " Orbit, pan, and zoom to inspect the space."}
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
