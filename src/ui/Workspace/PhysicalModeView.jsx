import { useEffect, useMemo, useRef, useState } from "react";
import {
  createFloorplanProjection,
  FloorplanTransform,
  Physical2DRenderer,
} from "../../core/rendering-engine";
import DeviceNode from "./DeviceNode";
import { readDeviceProfileId } from "./device-drag-data";
import usePanInteraction from "./usePanInteraction";

const PLAN_BOUNDS = { x: 0, y: 0, width: 1000, height: 600 };
const EMPTY_PLACEMENTS = {};
const EMPTY_IMPORTED_MODELS = [];

export default function PhysicalModeView({
  floor,
  devices,
  links,
  importedModels = EMPTY_IMPORTED_MODELS,
  placements = EMPTY_PLACEMENTS,
  crossFloorConnections = EMPTY_PLACEMENTS,
  selectedDeviceId,
  selectedLinkId = null,
  interactionMode = "select",
  onSelectDevice,
  onSelectLink,
  onMoveDevice,
  onAddDevice,
  onShowCrossFloorConnections,
}) {
  const canvasRef = useRef(null);
  const stackDragRef = useRef(null);
  const stackWasDraggedRef = useRef(false);
  const [renderError, setRenderError] = useState("");
  const [interactionError, setInteractionError] = useState("");
  const [stackedDeviceIds, setStackedDeviceIds] = useState(null);
  const [draggingDeviceId, setDraggingDeviceId] = useState(null);
  const [previewPositions, setPreviewPositions] = useState({});
  const [pendingStack, setPendingStack] = useState(null);
  const [viewport, setViewport] = useState({ width: 900, height: 560 });
  const { offset, isPanning, handlers } = usePanInteraction(interactionMode);
  const transform = useMemo(() => new FloorplanTransform(
    PLAN_BOUNDS,
    { x: 0, y: 0, width: viewport.width, height: viewport.height },
    { preserveAspectRatio: false }
  ), [viewport]);
  const floorplanProjection = useMemo(() => createFloorplanProjection(
    importedModels
      .filter((model) => model.floorId === floor.id)
      .map((model) => model.object3D)
  ), [floor.id, importedModels]);
  const floorplanLines = floorplanProjection.lines;
  const projectedLinks = useMemo(() => {
    const devicesById = new Map(devices.map((device) => [device.id, device]));
    return links.map((link) => {
      const deviceA = devicesById.get(link.endpointA?.deviceId);
      const deviceB = devicesById.get(link.endpointB?.deviceId);
      if (deviceA?.floorId !== floor.id || deviceB?.floorId !== floor.id) return link;
      const positionA = deviceA?.transform?.position;
      const positionB = deviceB?.transform?.position;
      if (!positionA || !positionB) return link;
      return {
        ...link,
        floorplanPoints: [
          floorplanProjection.toFloorplan(positionA),
          floorplanProjection.toFloorplan(positionB),
        ],
      };
    });
  }, [devices, floorplanProjection, floor, links]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const surface = canvas.parentElement;
    if (!surface) return undefined;
    const measure = () => {
      const bounds = surface.getBoundingClientRect();
      const nextViewport = {
        width: Math.max(1, bounds.width || 900),
        height: Math.max(1, bounds.height || 560),
      };
      setViewport((current) => (
        current.width === nextViewport.width && current.height === nextViewport.height
          ? current
          : nextViewport
      ));
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(surface);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || viewport.width <= 0 || viewport.height <= 0) return;
    try {
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(viewport.width * ratio);
      canvas.height = Math.round(viewport.height * ratio);
      new Physical2DRenderer(canvas).render(
        { links: projectedLinks, transform, floorplanLines },
        { pixelRatio: ratio, renderDevices: false, selectedLinkId }
      );
      setRenderError("");
    } catch (error) {
      setRenderError(error.message);
    }
  }, [floorplanLines, projectedLinks, selectedLinkId, transform, viewport]);

  const positionedDevices = useMemo(() => devices.flatMap((device) => {
    const spatialPosition = device.transform?.position;
    const floorplanPosition = spatialPosition
      ? floorplanProjection.toFloorplan(spatialPosition)
      : placements[device.id]?.floorplanPosition;
    if (!Array.isArray(floorplanPosition)) return [];
    const [x, y] = previewPositions[device.id] ?? transform.toViewport(floorplanPosition);
    return [{ device, x, y }];
  }), [devices, floorplanProjection, placements, previewPositions, transform]);
  const positionedGroups = useMemo(() => {
    const remaining = new Set(positionedDevices.map((_, index) => index));
    const groups = [];
    while (remaining.size > 0) {
      const firstIndex = remaining.values().next().value;
      remaining.delete(firstIndex);
      const group = [positionedDevices[firstIndex]];
      const queue = [positionedDevices[firstIndex]];
      while (queue.length > 0) {
        const current = queue.pop();
        for (const index of [...remaining]) {
          const candidate = positionedDevices[index];
          if (candidate.device.id === draggingDeviceId || current.device.id === draggingDeviceId) continue;
          if (Math.abs(candidate.x - current.x) >= 70 ||
            Math.abs(candidate.y - current.y) >= 68) continue;
          remaining.delete(index);
          group.push(candidate);
          queue.push(candidate);
        }
      }
      groups.push(group);
    }
    return groups;
  }, [draggingDeviceId, positionedDevices]);
  const stackedDevices = stackedDeviceIds
    ? devices.filter(({ id }) => stackedDeviceIds.includes(id))
    : [];

  function handleDrop(event) {
    event.preventDefault();
    try {
      const profileId = readDeviceProfileId(event.dataTransfer);
      if (!profileId) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      const viewportPoint = [
        event.clientX - bounds.left - offset.x,
        event.clientY - bounds.top - offset.y,
      ];
      const collision = positionedDevices.find(({ x, y }) =>
        Math.abs(x - viewportPoint[0]) < 70 && Math.abs(y - viewportPoint[1]) < 68
      );
      if (collision) {
        setPendingStack({
          type: "new",
          profileId,
          deviceName: profileId,
          collisionName: collision.device.name,
          target: transform.toFloorplan(viewportPoint),
        });
        return;
      }
      const floorplanPosition = transform.toFloorplan(viewportPoint);
      onAddDevice?.(profileId, {
        floorplanPosition,
        spatialPosition: [
          ...floorplanProjection.toWorld(floorplanPosition),
          0.4,
        ],
      });
      setInteractionError("");
    } catch (error) {
      setInteractionError(error.message);
    }
  }

  function handleWorkspaceClick(event) {
    if (interactionMode !== "select") return;
    if (event.target.closest(
      ".network-device-node, .cross-floor-device-indicator, .stacked-device-node, .stacked-device-backdrop"
    )) return;
    onSelectDevice?.(null);
  }

  function commitDeviceMove(deviceId, viewportPosition) {
    try {
      const floorplanPosition = transform.toFloorplan(viewportPosition);
      const result = onMoveDevice?.(
        deviceId,
        "floorplan-2d",
        floorplanPosition,
        floorplanProjection.toWorld(floorplanPosition)
      );
      if (result?.routingWarning) setInteractionError(result.routingWarning);
    } catch (error) {
      setInteractionError(error.message);
    }
  }

  function finishDeviceDrag(deviceId, targetViewPosition, originViewPosition) {
    setDraggingDeviceId(null);
    setPreviewPositions((current) => {
      const next = { ...current };
      delete next[deviceId];
      return next;
    });
    if (targetViewPosition[0] === originViewPosition[0] &&
      targetViewPosition[1] === originViewPosition[1]) return;
    const collision = positionedDevices.find(({ device, x, y }) =>
      device.id !== deviceId &&
      Math.abs(x - targetViewPosition[0]) < 70 &&
      Math.abs(y - targetViewPosition[1]) < 68
    );
    if (!collision) {
      commitDeviceMove(deviceId, targetViewPosition);
      return;
    }

    const origin = transform.toFloorplan(originViewPosition);
    const target = transform.toFloorplan(targetViewPosition);
    setPendingStack({
      type: "move",
      deviceId,
      deviceName: devices.find(({ id }) => id === deviceId)?.name ?? "Device",
      collisionName: collision.device.name,
      origin,
      target,
    });
  }

  function moveStack(group, event) {
    const drag = stackDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - drag.clientX;
    const deltaY = event.clientY - drag.clientY;
    if (Math.hypot(deltaX, deltaY) > 4) stackWasDraggedRef.current = true;
    if (!stackWasDraggedRef.current) return;
    setPreviewPositions(Object.fromEntries(drag.items.map((item) => [
      item.deviceId,
      [item.x + deltaX, item.y + deltaY],
    ])));
  }

  function finishStackDrag(event) {
    const drag = stackDragRef.current;
    if (drag?.pointerId !== event.pointerId) return;
    const deltaX = event.clientX - drag.clientX;
    const deltaY = event.clientY - drag.clientY;
    stackDragRef.current = null;
    if (stackWasDraggedRef.current) {
      for (const item of drag.items) {
        commitDeviceMove(item.deviceId, [item.x + deltaX, item.y + deltaY]);
      }
    }
    setPreviewPositions((current) => {
      const next = { ...current };
      for (const item of drag.items) delete next[item.deviceId];
      return next;
    });
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  return (
    <div
      className={`render-surface physical-surface${interactionMode === "pan" ? " pan-enabled" : ""}${isPanning ? " is-panning" : ""}`}
      {...handlers}
      onClick={handleWorkspaceClick}
      onDragOver={(event) => event.preventDefault()}
      onDrop={handleDrop}
    >
      <div className="physical-content" style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}>
        {!floor.isBimImported && (
          <svg className="floorplan-underlay" viewBox="0 0 1000 600" preserveAspectRatio="none" aria-hidden="true">
            <rect x="48" y="46" width="904" height="508" rx="3" />
            <path d="M330 46V230H48M330 230H580V46M580 230V390H952M48 390H330V554M580 390V554" />
            <path d="M200 46V138M460 230V390M790 46V230M790 390V554" />
          </svg>
        )}
        <canvas ref={canvasRef} className="render-canvas" aria-label={`${floor.label} physical network plan`} />
        <svg
          className="physical-links-overlay"
          viewBox={`0 0 ${viewport.width} ${viewport.height}`}
          role="group"
          aria-label="Physical network cables"
        >
          {projectedLinks.map((link) => {
            if (!Array.isArray(link.floorplanPoints) || link.floorplanPoints.length < 2) return null;
            const start = transform.toViewport(link.floorplanPoints[0]);
            const end = transform.toViewport(link.floorplanPoints[link.floorplanPoints.length - 1]);
            return (
              <line
                key={link.id}
                x1={start[0]}
                y1={start[1]}
                x2={end[0]}
                y2={end[1]}
                className="physical-link-hit"
                aria-label={`Cable ${link.endpointA?.deviceName} to ${link.endpointB?.deviceName}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectLink?.(link.id);
                }}
              />
            );
          })}
        </svg>
        {floor.isBimImported && floorplanLines.length === 0 && (
          <p className="bim-floorplan-notice" role="status">
            No usable floor-plan geometry was found for this level.
          </p>
        )}
        {positionedGroups.map((group) => group.length === 1 ? (
          <DeviceNode
            key={group[0].device.id}
            device={group[0].device}
            crossFloorConnections={crossFloorConnections[group[0].device.id]}
            label={group[0].device.name}
            x={group[0].x}
            y={group[0].y}
            selected={selectedDeviceId === group[0].device.id}
            interactionMode={interactionMode}
            onSelect={onSelectDevice}
            onMoveStart={(deviceId) => {
              setInteractionError("");
              setDraggingDeviceId(deviceId);
            }}
            onMove={(deviceId, position) => {
              setPreviewPositions((current) => ({ ...current, [deviceId]: position }));
            }}
            onMoveEnd={(deviceId, position, origin) => finishDeviceDrag(deviceId, position, origin)}
            onShowCrossFloorConnections={onShowCrossFloorConnections}
          />
        ) : (
          <button
            key={group.map(({ device }) => device.id).join(":")}
            type="button"
            className="stacked-device-node"
            style={{ left: group[0].x, top: group[0].y }}
            aria-label={`${group.length} stacked or overlapping network devices`}
            title="Drag to move the stack; click to inspect or unstack devices"
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              event.stopPropagation();
              stackWasDraggedRef.current = false;
              stackDragRef.current = {
                pointerId: event.pointerId,
                clientX: event.clientX,
                clientY: event.clientY,
                items: group.map(({ device, x, y }) => ({ deviceId: device.id, x, y })),
              };
              event.currentTarget.setPointerCapture?.(event.pointerId);
            }}
            onPointerMove={(event) => moveStack(group, event)}
            onPointerUp={finishStackDrag}
            onPointerCancel={finishStackDrag}
            onClick={() => {
              if (stackWasDraggedRef.current) {
                stackWasDraggedRef.current = false;
                return;
              }
              setStackedDeviceIds(group.map(({ device }) => device.id));
            }}
          >
            <strong>Stacked</strong>
            <span>{group.length} devices</span>
          </button>
        ))}
      </div>
      {stackedDevices.length > 0 && (
        <div className="stacked-device-backdrop">
          <section className="stacked-device-dialog" role="dialog" aria-modal="true" aria-labelledby="stacked-device-title">
            <header>
              <div>
                <strong id="stacked-device-title">Overlapping devices</strong>
                <span>Drag the stack to move it, or select a device to inspect or unstack it.</span>
              </div>
              <button type="button" aria-label="Close stacked devices" onClick={() => setStackedDeviceIds(null)}>
                ×
              </button>
            </header>
            <ul>
              {stackedDevices.map((device) => {
                const deviceLinks = links.filter((link) =>
                  link.endpointA?.deviceId === device.id || link.endpointB?.deviceId === device.id
                );
                return (
                  <li key={device.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectDevice?.(device.id);
                        setStackedDeviceIds(null);
                      }}
                    >
                      <strong>{device.name}</strong>
                      <span>{device.model !== "generic" ? device.model : device.kind}</span>
                    </button>
                    <small>
                      {deviceLinks.length === 0
                        ? "No connected links"
                        : deviceLinks.map((link) => {
                          const peer = link.endpointA?.deviceId === device.id
                            ? link.endpointB
                            : link.endpointA;
                          return `${peer?.deviceName ?? "Network device"} · ${peer?.portName ?? "Port"}`;
                        }).join(" | ")}
                    </small>
                    <button
                      type="button"
                      className="stacked-device-unstack"
                      onClick={() => {
                        const index = stackedDevices.findIndex(({ id }) => id === device.id);
                        const groupPosition = positionedDevices.find(({ device: item }) => item.id === device.id);
                        if (!groupPosition) return;
                        const destination = [
                          groupPosition.x + (index % 2 === 0 ? 90 : -90),
                          groupPosition.y + 90 * (Math.floor(index / 2) + 1),
                        ];
                        commitDeviceMove(device.id, destination);
                      }}
                    >
                      Unstack device
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      )}
      {pendingStack && (
        <div className="stacked-device-backdrop">
          <section className="stacked-device-dialog" role="dialog" aria-modal="true" aria-labelledby="stack-confirm-title">
            <header>
              <div>
                <strong id="stack-confirm-title">Confirm stacking</strong>
                <span>{pendingStack.deviceName} will overlap {pendingStack.collisionName} in Physical mode.</span>
              </div>
            </header>
            <div className="stack-confirm-actions">
              <button type="button" onClick={() => setPendingStack(null)}>Cancel</button>
              <button
                type="button"
                onClick={() => {
                  try {
                    if (pendingStack.type === "new") {
                      onAddDevice?.(pendingStack.profileId, {
                        floorplanPosition: pendingStack.target,
                        spatialPosition: [
                          ...floorplanProjection.toWorld(pendingStack.target),
                          0.4,
                        ],
                      });
                    } else {
                      commitDeviceMove(
                        pendingStack.deviceId,
                        transform.toViewport(pendingStack.target)
                      );
                    }
                    setPendingStack(null);
                  } catch (error) {
                    setInteractionError(error.message);
                  }
                }}
              >
                Stack devices
              </button>
            </div>
          </section>
        </div>
      )}
      {renderError && <p className="render-error" role="status">Physical view could not render: {renderError}</p>}
      {interactionError && <p className="render-error" role="status">{interactionError}</p>}
    </div>
  );
}
