import { useState } from "react";
import { Cable, Laptop, MapPin, Monitor, Network, Router, Server, Wifi } from "lucide-react";

const DEVICE_ICONS = {
  switch: Network,
  router: Router,
  "wireless-ap": Wifi,
  pc: Monitor,
  laptop: Laptop,
  server: Server,
};

function floorLabel(floors, floorId) {
  return floors.find(({ id }) => id === floorId)?.label ?? "Unassigned";
}

export default function HierarchyPanel({
  devices = [],
  junctions = [],
  pathways = [],
  links = [],
  floors = [],
  groupByFloor = false,
  selectedDeviceId = null,
  selectedPathwayElement = null,
  selectedLinkId = null,
  onSelectDevice,
  onSelectPathwayElement,
  onSelectLink,
}) {
  const [activeTab, setActiveTab] = useState("devices");
  const groupedDevices = groupByFloor
    ? floors.map((floor) => ({
      floor,
      devices: devices.filter((device) => device.floorId === floor.id),
    })).filter(({ devices: floorDevices }) => floorDevices.length > 0)
    : [{ floor: null, devices }];
  const pathwayJunctions = groupByFloor
    ? junctions.filter((junction) =>
      junction.floorId === null || floors.some((floor) =>
        floor.id === junction.floorId
      )
    )
    : junctions;

  return (
    <section className="hierarchy-panel" aria-label="Hierarchy">
      <h3>Hierarchy</h3>
      <hr className="header-separator" />
      <div className="hierarchy-tabs" role="tablist" aria-label="Hierarchy items">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "devices"}
          onClick={() => setActiveTab("devices")}
        >
          Devices
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "pathways"}
          onClick={() => setActiveTab("pathways")}
        >
          Pathways ({junctions.length + pathways.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "cables"}
          onClick={() => setActiveTab("cables")}
        >
          Cables ({links.length})
        </button>
      </div>
      {activeTab === "devices" && (
        devices.length === 0 ? (
          <p className="hierarchy-empty">No network devices</p>
        ) : groupedDevices.map(({ floor, devices: floorDevices }) => (
          <div className="hierarchy-floor-group" key={floor?.id ?? "active-floor"}>
            {floor && <h4 className="hierarchy-floor-title">{floor.label}</h4>}
            <ul className="hierarchy-device-list">
              {floorDevices.map((device) => {
                const Icon = DEVICE_ICONS[device.kind] ?? Network;
                const model = device.model !== "generic" ? device.model : device.name;
                return (
                  <li key={device.id} className="hierarchy-device-item">
                    <button
                      type="button"
                      className={`tree-item-row${selectedDeviceId === device.id ? " selected-bg" : ""}`}
                      aria-pressed={selectedDeviceId === device.id}
                      onClick={() => onSelectDevice?.(device.id)}
                    >
                      <Icon className="tree-icon" size={14} aria-hidden="true" />
                      <span>{model}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}
      {activeTab === "pathways" && (
        <div className="hierarchy-pathway-list" role="tabpanel">
          {pathwayJunctions.length === 0 && pathways.length === 0 ? (
            <p className="hierarchy-empty">No cable pathways</p>
          ) : (
            <>
              {pathwayJunctions.length > 0 && (
                <div className="hierarchy-floor-group">
                  <h4 className="hierarchy-floor-title">Junctions</h4>
                  <ul className="hierarchy-device-list">
                    {pathwayJunctions.map((junction) => (
                      <li key={junction.id} className="hierarchy-device-item">
                        <button
                          type="button"
                          className={`tree-item-row${selectedPathwayElement?.type === "junction" &&
                            selectedPathwayElement.id === junction.id ? " selected-bg" : ""}`}
                          aria-pressed={selectedPathwayElement?.type === "junction" &&
                            selectedPathwayElement.id === junction.id}
                          onClick={() => onSelectPathwayElement?.("junction", junction.id)}
                        >
                          <MapPin className="tree-icon" size={14} aria-hidden="true" />
                          <span>{junction.id}</span>
                          <small>{floorLabel(floors, junction.floorId)}</small>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {pathways.length > 0 && (
                <div className="hierarchy-floor-group">
                  <h4 className="hierarchy-floor-title">Segments</h4>
                  <ul className="hierarchy-device-list">
                    {pathways.map((pathway) => (
                      <li key={pathway.id} className="hierarchy-device-item">
                        <button
                          type="button"
                          className={`tree-item-row${selectedPathwayElement?.type === "segment" &&
                            selectedPathwayElement.id === pathway.id ? " selected-bg" : ""}`}
                          aria-pressed={selectedPathwayElement?.type === "segment" &&
                            selectedPathwayElement.id === pathway.id}
                          onClick={() => onSelectPathwayElement?.("segment", pathway.id)}
                        >
                          <Cable className="tree-icon" size={14} aria-hidden="true" />
                          <span>{pathway.conduitType} · {pathway.id}</span>
                          <small>{floorLabel(floors, pathway.floorId)}</small>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </div>
      )}
      {activeTab === "cables" && (
        <div className="hierarchy-pathway-list" role="tabpanel">
          {links.length === 0 ? (
            <p className="hierarchy-empty">No cables</p>
          ) : (
            <ul className="hierarchy-device-list">
              {links.map((link) => (
                <li key={link.id} className="hierarchy-device-item">
                  <button
                    type="button"
                    className={`tree-item-row${selectedLinkId === link.id ? " selected-bg" : ""}`}
                    aria-pressed={selectedLinkId === link.id}
                    onClick={() => onSelectLink?.(link.id)}
                  >
                    <Cable className="tree-icon" size={14} aria-hidden="true" />
                    <span>
                      {link.endpointA?.deviceName ?? "Unknown"} ↔ {link.endpointB?.deviceName ?? "Unknown"}
                    </span>
                    <small>{link.status}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
