import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { TransformControls } from "three/examples/jsm/controls/TransformControls";
import { FpsController, MultiFloorWorld } from "../../core/rendering-engine";
import {
  IFC_APPEARANCE_MODES,
  MaterialManager,
} from "../../core/rendering-engine/visualization-settings";
import VisualizationControls from "./VisualizationControls";
import {
  applyInteractiveIfcMaterialStyle,
  createInteractiveEnvironmentTexture,
  createInteractiveLightRig,
} from "./interactive-scene-style";
import {
  createCablePreviewIndex,
  createPathwayPreviewIndex,
  updateCableJunctionPreview,
  updatePathwayJunctionPreview,
} from "./pathway-visualization";
import {
  createDemoFloorModel,
  createDemoLinkModel,
  createSpatialPathwayModel,
  DEMO_FLOORS,
} from "./demo-data";

function disposeObject(object) {
  if (!object) return;
  object.traverse((child) => {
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

export default function InteractiveModeView({
  devices,
  deviceModels = {},
  links = [],
  floors = DEMO_FLOORS,
  importedModels = [],
  junctions = [],
  pathways = [],
  selectedLinkId = null,
  engineeringDetail = false,
  ifcAppearance = IFC_APPEARANCE_MODES.ORIGINAL,
  onIfcAppearanceChange,
  renderProfile = "balanced",
  onRenderProfileChange,
  selectedDeviceId = null,
  selectedPathwayElement = null,
  gizmoMode = "translate",
  onSelectDevice,
  onSelectPathwayElement,
  onSelectLink,
  onTransformPathwayJunction,
  onTransformChange,
  active = false,
}) {
  const canvasRef = useRef(null);
  const rendererRef = useRef(null);
  const worldRef = useRef(null);
  const resizeRef = useRef(null);
  const controllerRef = useRef(null);
  const transformControlsRef = useRef(null);
  const environmentTextureRef = useRef(null);
  const lightRigRef = useRef(null);
  const materialManagerRef = useRef(new MaterialManager());
  const importedModelClonesRef = useRef([]);
  const modelsRef = useRef([]);
  const deviceModelsRef = useRef([]);
  const pathwayModelsRef = useRef([]);
  const pathwayPreviewIndexesRef = useRef([]);
  const cablePreviewIndexRef = useRef(null);
  const deviceAssetsRef = useRef(deviceModels);
  const linkModelRef = useRef(null);
  const framedImportKeyRef = useRef("");
  const devicesRef = useRef(devices);
  const linksRef = useRef(links);
  const floorsRef = useRef(floors);
  const importedModelsRef = useRef(importedModels);
  const junctionsRef = useRef(junctions);
  const pathwaysRef = useRef(pathways);
  const onTransformChangeRef = useRef(onTransformChange);
  const onTransformPathwayJunctionRef = useRef(onTransformPathwayJunction);
  const devicesByIdRef = useRef(new Map(devices.map((device) => [device.id, device])));
  devicesRef.current = devices;
  deviceAssetsRef.current = deviceModels;
  linksRef.current = links;
  floorsRef.current = floors;
  importedModelsRef.current = importedModels;
  junctionsRef.current = junctions;
  pathwaysRef.current = pathways;
  onTransformChangeRef.current = onTransformChange;
  onTransformPathwayJunctionRef.current = onTransformPathwayJunction;
  devicesByIdRef.current = new Map(devices.map((device) => [device.id, device]));
  const floorGeometryKey = useMemo(() => JSON.stringify(
    floors.map(({ id, zMin, zMax }) => ({ id, zMin, zMax }))
  ), [floors]);
  const importedGeometryKey = useMemo(() => JSON.stringify(
    importedModels.map(({ id, floorId }) => ({ id, floorId }))
  ), [importedModels]);
  const pathwayGeometryKey = useMemo(() => JSON.stringify(pathways.map((pathway) => ({
    id: pathway.id,
    start: pathway.start,
    end: pathway.end,
    conduitType: pathway.conduitType,
  }))), [pathways]);
  const [renderError, setRenderError] = useState("");
  const [transformWarning, setTransformWarning] = useState("");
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

  useEffect(() => {
    const canvas = canvasRef.current;
    let resizeObserver;
    let resize;
    try {
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
      renderer.setClearColor(0xe2e8f0);
      const scene = new THREE.Scene();
      scene.environment = createInteractiveEnvironmentTexture();
      scene.environmentIntensity = 0.7;
      environmentTextureRef.current = scene.environment;
      scene.add(new THREE.AmbientLight(0xffffff, 0.7));
      scene.add(new THREE.HemisphereLight(0xfff8ef, 0x8e8a84, 1.8));
      const keyLight = new THREE.DirectionalLight(0xfff4e8, 2.2);
      keyLight.position.set(12, -8, 24);
      keyLight.castShadow = false;
      scene.add(keyLight);

      const world = new MultiFloorWorld(renderer, { scene });
      world.setFloors(floorsRef.current);
      world.camera.position.set(24, -25, 16);
      world.camera.lookAt(10, 6, 4);

      rendererRef.current = renderer;
      worldRef.current = world;
      controllerRef.current = new FpsController({ moveSpeed: 5 });
      const transformControls = new TransformControls(world.camera, canvas);
      world.scene.add(transformControls.getHelper());
      transformControls.addEventListener("change", () => {
        const object = transformControls.object;
        if (object?.userData.junctionId) {
          for (const pathwayIndex of pathwayPreviewIndexesRef.current) {
            updatePathwayJunctionPreview(
              pathwayIndex,
              object.userData.junctionId,
              object.position.toArray()
            );
          }
          updateCableJunctionPreview(
            cablePreviewIndexRef.current,
            object.userData.junctionId,
            object.position.toArray()
          );
        }
        world.render();
      });
      transformControls.addEventListener("dragging-changed", (event) => {
        if (event.value) controllerRef.current?.keys.clear();
        if (event.value || !transformControls.object) return;
        const object = transformControls.object;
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
          const device = devicesByIdRef.current.get(object.userData.deviceId);
          if (device) {
            object.position.fromArray(device.transform.position);
            object.rotation.fromArray(device.transform.rotation);
            object.scale.fromArray(device.transform.scale ?? [1, 1, 1]);
          }
          setRenderError(error.message);
        }
      });
      transformControlsRef.current = transformControls;
      resize = () => {
        const bounds = canvas.getBoundingClientRect();
        const width = Math.max(bounds.width || 900, 1);
        const height = Math.max(bounds.height || 560, 1);
        renderer.setSize(width, height, false);
        world.camera.aspect = width / height;
        world.camera.updateProjectionMatrix();
      };
      resizeRef.current = resize;
      resize();
      resizeObserver = typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(resize);
      resizeObserver?.observe(canvas);
      window.addEventListener("resize", resize);
      setRenderError("");
    } catch (error) {
      rendererRef.current?.dispose();
      rendererRef.current = null;
      worldRef.current?.dispose();
      worldRef.current = null;
      resizeRef.current = null;
      setRenderError(error.message);
    }

    return () => {
      controllerRef.current?.stop();
      transformControlsRef.current?.detach();
      transformControlsRef.current?.dispose();
      if (transformControlsRef.current?.getHelper()) {
        worldRef.current?.scene.remove(transformControlsRef.current.getHelper());
      }
      transformControlsRef.current = null;
      if (linkModelRef.current) worldRef.current?.scene.remove(linkModelRef.current);
      worldRef.current?.dispose();
      modelsRef.current.forEach(disposeObject);
      modelsRef.current = [];
      deviceModelsRef.current = [];
      pathwayModelsRef.current = [];
      pathwayPreviewIndexesRef.current = [];
      cablePreviewIndexRef.current = null;
      importedModelClonesRef.current.forEach(disposeIfcOverrides);
      importedModelClonesRef.current = [];
      disposeObject(linkModelRef.current);
      linkModelRef.current = null;
      if (lightRigRef.current) {
        worldRef.current?.scene.remove(lightRigRef.current);
        disposeObject(lightRigRef.current);
        lightRigRef.current = null;
      }
      if (worldRef.current?.scene) worldRef.current.scene.environment = null;
      environmentTextureRef.current?.dispose();
      environmentTextureRef.current = null;
      rendererRef.current?.dispose();
      rendererRef.current = null;
      worldRef.current = null;
      controllerRef.current = null;
      resizeRef.current = null;
      resizeObserver?.disconnect();
      if (resize) window.removeEventListener("resize", resize);
    };
  }, []);

  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    world.setRenderingProfile(renderProfile, { shadows: false });
    resizeRef.current?.();
    world.render();
  }, [renderProfile]);

  useEffect(() => {
    const world = worldRef.current;
    if (!world) return;
    try {
      const currentFloors = floorsRef.current;
      const currentImportedModels = importedModelsRef.current;
      const previousImportedModels = importedModelClonesRef.current;
      transformControlsRef.current?.detach();
      world.setFloors(currentFloors);
      const nextImportedModels = [];
      const nextContents = currentFloors.map((floor) => {
        const content = new THREE.Group();
        for (const importedModel of currentImportedModels.filter((item) => item.floorId === floor.id)) {
          const object3D = importedModel.object3D.clone(true);
          materialManagerRef.current.apply(object3D, ifcAppearance);
          applyInteractiveIfcMaterialStyle(object3D);
          nextImportedModels.push(object3D);
          content.add(object3D);
        }
        const model = createDemoFloorModel(
          floor.id,
          devicesRef.current,
          [],
          currentFloors,
          selectedDeviceId,
          deviceAssetsRef.current,
          { interactiveStyle: true }
        );
        const pathwayModel = createSpatialPathwayModel(
          junctionsRef.current,
          pathwaysRef.current,
          floor,
          {
            engineeringDetail,
            selectedJunctionId: selectedPathwayElement?.type === "junction"
              ? selectedPathwayElement.id
              : null,
          }
        );
        content.add(model, pathwayModel);
        return { content, owned: [model, pathwayModel], pathwayModel };
      });
      nextContents.forEach(({ content }, index) => {
        const floorId = currentFloors[index].id;
        world.setFloorContent(floorId, [content]);
      });
      if (lightRigRef.current) {
        world.scene.remove(lightRigRef.current);
        disposeObject(lightRigRef.current);
      }
      lightRigRef.current = createInteractiveLightRig(
        nextContents.map(({ content }, index) => ({
          floor: currentFloors[index],
          content,
        }))
      );
      world.scene.add(lightRigRef.current);
      modelsRef.current.forEach(disposeObject);
      modelsRef.current = nextContents.flatMap(({ owned }) => owned);
      deviceModelsRef.current = nextContents.map(({ owned }) => owned[0]);
      pathwayModelsRef.current = nextContents.map(({ pathwayModel }) => pathwayModel);
      pathwayPreviewIndexesRef.current = pathwayModelsRef.current.map(createPathwayPreviewIndex);
      previousImportedModels.forEach(disposeIfcOverrides);
      importedModelClonesRef.current = nextImportedModels;
      if (linkModelRef.current) world.scene.remove(linkModelRef.current);
      disposeObject(linkModelRef.current);
      linkModelRef.current = createDemoLinkModel(linksRef.current, selectedLinkId);
      cablePreviewIndexRef.current = createCablePreviewIndex(linkModelRef.current);
      world.addGlobalContent(linkModelRef.current);
      if (framedImportKeyRef.current !== importedGeometryKey &&
        world.frameCameraToFloors()) {
        framedImportKeyRef.current = importedGeometryKey;
      }
      setRenderError("");
    } catch (error) {
      setRenderError(error.message);
    }
  }, [
    deviceGeometryKey,
    deviceModels,
    engineeringDetail,
    ifcAppearance,
    floorGeometryKey,
    importedGeometryKey,
    linkGeometryKey,
    pathwayGeometryKey,
    selectedDeviceId,
    selectedPathwayElement,
    selectedLinkId,
  ]);

  useEffect(() => {
    const controls = transformControlsRef.current;
    if (!controls) return;
    controls.detach();
    if (selectedPathwayElement?.type === "junction") {
      controls.setMode("translate");
      const marker = pathwayModelsRef.current
        .map((model) => {
          let found = null;
          model.traverse((object) => {
            if (!found && object.userData.junctionId === selectedPathwayElement.id &&
              object.userData.editable) {
              found = object;
            }
          });
          return found;
        })
        .find(Boolean);
      if (marker) controls.attach(marker);
    } else if (selectedDeviceId) {
      controls.setMode(gizmoMode);
      for (const model of deviceModelsRef.current) {
        model.traverse((object) => {
          if (object.userData.deviceId === selectedDeviceId) controls.attach(object);
        });
      }
    }
    worldRef.current?.render();
  }, [deviceGeometryKey, gizmoMode, selectedDeviceId, selectedPathwayElement]);

  useEffect(() => {
    if (!active || !worldRef.current || !controllerRef.current) return undefined;
    const canvas = canvasRef.current;
    const world = worldRef.current;
    const controller = controllerRef.current;
    let frameId;
    try {
      resizeRef.current?.();
      controller.start(world.camera, canvas);
      world.render();
      const clock = new THREE.Clock();
      const animate = () => {
        frameId = window.requestAnimationFrame(animate);
        controller.update(Math.min(clock.getDelta(), 0.05));
        world.render();
      };
      animate();
    } catch (error) {
      controller.stop();
      setRenderError(error.message);
    }

    return () => {
      if (frameId) window.cancelAnimationFrame(frameId);
      controller.stop();
    };
  }, [active]);

  function selectDevice(event) {
    const canvas = canvasRef.current;
    const world = worldRef.current;
    if (!canvas || !world) return;
    const bounds = canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -((event.clientY - bounds.top) / bounds.height) * 2 + 1
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, world.camera);
    raycaster.params.Line.threshold = 0.12;
    const cableHit = raycaster.intersectObject(linkModelRef.current, true)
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
      event.preventDefault();
      if (canvas.ownerDocument.pointerLockElement === canvas) {
        canvas.ownerDocument.exitPointerLock?.();
      }
      return;
    }
    const pathwayHit = raycaster.intersectObjects(pathwayModelsRef.current, true)
      .find(({ object }) => {
        let current = object;
        while (current && !current.userData.junctionId) current = current.parent;
        return Boolean(current?.userData.junctionId);
      });
    if (pathwayHit) {
      let selectedObject = pathwayHit.object;
      while (selectedObject && !selectedObject.userData.junctionId) selectedObject = selectedObject.parent;
      onSelectPathwayElement?.("junction", selectedObject.userData.junctionId);
      event.preventDefault();
      if (canvas.ownerDocument.pointerLockElement === canvas) {
        canvas.ownerDocument.exitPointerLock?.();
      }
      return;
    }
    const hit = raycaster.intersectObjects(deviceModelsRef.current, true).find(({ object }) => {
      let current = object;
      while (current && !current.userData.deviceId) current = current.parent;
      return Boolean(current?.userData.deviceId);
    });
    if (hit) {
      let selectedObject = hit.object;
      while (selectedObject && !selectedObject.userData.deviceId) selectedObject = selectedObject.parent;
      if (selectedObject?.userData.deviceId) {
        event.preventDefault();
        if (canvas.ownerDocument.pointerLockElement === canvas) {
          canvas.ownerDocument.exitPointerLock?.();
        }
        onSelectDevice?.(selectedObject.userData.deviceId);
      }
    } else if (selectedDeviceId) {
      event.preventDefault();
    }
  }

  return (
    <div className="render-surface interactive-surface">
      <canvas
        ref={canvasRef}
        className="render-canvas"
        aria-label="Interactive multi-floor building view"
        title="Click to capture the pointer. Move with W, A, S, D; use Space and Shift to change height."
        onClickCapture={selectDevice}
      />
      <VisualizationControls
        ifcAppearance={ifcAppearance}
        onIfcAppearanceChange={onIfcAppearanceChange}
        renderProfile={renderProfile}
        onRenderProfileChange={onRenderProfileChange}
      />
      {renderError && <p className="render-error" role="status">Interactive 3D unavailable: {renderError}</p>}
      {transformWarning && <p className="render-error" role="status">{transformWarning}</p>}
    </div>
  );
}
