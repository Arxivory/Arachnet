import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { TransformControls } from "three/examples/jsm/controls/TransformControls";
import { FpsController, MultiFloorWorld } from "../../core/rendering-engine";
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

export default function InteractiveModeView({
  devices,
  deviceModels = {},
  links = [],
  floors = DEMO_FLOORS,
  importedModels = [],
  junctions = [],
  pathways = [],
  engineeringDetail = false,
  selectedDeviceId = null,
  gizmoMode = "translate",
  onSelectDevice,
  onTransformChange,
  active = false,
}) {
  const canvasRef = useRef(null);
  const rendererRef = useRef(null);
  const worldRef = useRef(null);
  const resizeRef = useRef(null);
  const controllerRef = useRef(null);
  const transformControlsRef = useRef(null);
  const modelsRef = useRef([]);
  const deviceModelsRef = useRef([]);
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
  const devicesByIdRef = useRef(new Map(devices.map((device) => [device.id, device])));
  devicesRef.current = devices;
  deviceAssetsRef.current = deviceModels;
  linksRef.current = links;
  floorsRef.current = floors;
  importedModelsRef.current = importedModels;
  junctionsRef.current = junctions;
  pathwaysRef.current = pathways;
  onTransformChangeRef.current = onTransformChange;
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
      renderer.setPixelRatio(window.devicePixelRatio || 1);
      renderer.setClearColor(0xe2e8f0);
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xffffff, 0x64748b, 2));
      const light = new THREE.DirectionalLight(0xffffff, 2);
      light.position.set(12, -8, 24);
      scene.add(light);

      const world = new MultiFloorWorld(renderer, { scene });
      world.setFloors(floorsRef.current);
      world.camera.position.set(24, -25, 16);
      world.camera.lookAt(10, 6, 4);

      rendererRef.current = renderer;
      worldRef.current = world;
      controllerRef.current = new FpsController({ moveSpeed: 5 });
      const transformControls = new TransformControls(world.camera, canvas);
      world.scene.add(transformControls.getHelper());
      transformControls.addEventListener("change", () => world.render());
      transformControls.addEventListener("dragging-changed", (event) => {
        if (event.value) controllerRef.current?.keys.clear();
        if (event.value || !transformControls.object) return;
        const object = transformControls.object;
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
      disposeObject(linkModelRef.current);
      linkModelRef.current = null;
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
    try {
      const currentFloors = floorsRef.current;
      const currentImportedModels = importedModelsRef.current;
      transformControlsRef.current?.detach();
      world.setFloors(currentFloors);
      const nextContents = currentFloors.map((floor) => {
        const content = new THREE.Group();
        for (const importedModel of currentImportedModels.filter((item) => item.floorId === floor.id)) {
          content.add(importedModel.object3D.clone(true));
        }
        const model = createDemoFloorModel(
          floor.id,
          devicesRef.current,
          [],
          currentFloors,
          selectedDeviceId,
          deviceAssetsRef.current
        );
        const pathwayModel = createSpatialPathwayModel(
          junctionsRef.current,
          pathwaysRef.current,
          floor,
          { engineeringDetail }
        );
        content.add(model, pathwayModel);
        return { content, owned: [model, pathwayModel] };
      });
      nextContents.forEach(({ content }, index) => {
        const floorId = currentFloors[index].id;
        world.setFloorContent(floorId, [content]);
      });
      if (importedGeometryKey && framedImportKeyRef.current !== importedGeometryKey) {
        const bounds = new THREE.Box3().setFromObject(world.scene);
        if (!bounds.isEmpty()) {
          const center = bounds.getCenter(new THREE.Vector3());
          const size = bounds.getSize(new THREE.Vector3());
          const distance = Math.max(size.x, size.y, size.z, 10);
          world.camera.position.copy(center).add(
            new THREE.Vector3(distance, -distance, distance * 0.75)
          );
          world.camera.lookAt(center);
        }
        framedImportKeyRef.current = importedGeometryKey;
      }
      modelsRef.current.forEach(disposeObject);
      modelsRef.current = nextContents.flatMap(({ owned }) => owned);
      deviceModelsRef.current = nextContents.map(({ owned }) => owned[0]);
      if (linkModelRef.current) world.scene.remove(linkModelRef.current);
      disposeObject(linkModelRef.current);
      linkModelRef.current = createDemoLinkModel(linksRef.current);
      world.addGlobalContent(linkModelRef.current);
      setRenderError("");
    } catch (error) {
      setRenderError(error.message);
    }
  }, [
    deviceGeometryKey,
    deviceModels,
    engineeringDetail,
    floorGeometryKey,
    importedGeometryKey,
    linkGeometryKey,
    pathwayGeometryKey,
    selectedDeviceId,
  ]);

  useEffect(() => {
    const controls = transformControlsRef.current;
    if (!controls) return;
    controls.detach();
    controls.setMode(gizmoMode);
    if (selectedDeviceId) {
      for (const model of deviceModelsRef.current) {
        model.traverse((object) => {
          if (object.userData.deviceId === selectedDeviceId) controls.attach(object);
        });
      }
    }
    worldRef.current?.render();
  }, [deviceGeometryKey, gizmoMode, selectedDeviceId]);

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
      {renderError && <p className="render-error" role="status">Interactive 3D unavailable: {renderError}</p>}
      {transformWarning && <p className="render-error" role="status">{transformWarning}</p>}
    </div>
  );
}
