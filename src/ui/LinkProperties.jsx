import { useState } from "react";
import { Power, Unplug } from "lucide-react";

function physicalDistance(link) {
  if (Number.isFinite(link.routedLengthMeters)) return link.routedLengthMeters;
  if (!Array.isArray(link.routePoints) || link.routePoints.length < 2) return null;
  return link.routePoints.slice(1).reduce((total, point, index) => {
    const previous = link.routePoints[index];
    return total + Math.hypot(
      point[0] - previous[0],
      point[1] - previous[1],
      point[2] - previous[2]
    );
  }, 0);
}

export default function LinkProperties({
  link,
  showPhysicalMeasurement = false,
  onDisconnect,
  onSetStatus,
}) {
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const distance = physicalDistance(link);

  function toggleStatus() {
    try {
      onSetStatus?.(link.id, link.status === "up" ? "down" : "up");
      setError("");
      setNotice(link.status === "up" ? "Cable disabled." : "Cable enabled.");
    } catch (statusError) {
      setNotice("");
      setError(statusError.message);
    }
  }

  function disconnect() {
    try {
      onDisconnect?.(link.id);
      setError("");
      setNotice("Cable disconnected.");
    } catch (disconnectError) {
      setNotice("");
      setError(disconnectError.message);
    }
  }

  return (
    <div className="properties-group link-properties">
      <h4>{link.id}</h4>
      <span className="property-detail">Status: {link.status}</span>
      <span className="property-detail">
        Source: {link.endpointA?.deviceName ?? "Unknown"}
        {link.endpointA?.portName ? ` · ${link.endpointA.portName}` : ""}
      </span>
      <span className="property-detail">
        Destination: {link.endpointB?.deviceName ?? "Unknown"}
        {link.endpointB?.portName ? ` · ${link.endpointB.portName}` : ""}
      </span>
      <span className="property-detail">
        Planar Distance: {Number.isFinite(link.planarLengthMeters)
          ? `${link.planarLengthMeters.toFixed(2)} m`
          : "Not available"}
      </span>
      {showPhysicalMeasurement && (
        <span className="property-detail">
          Physical Measurement Distance: {distance === null ? "Not routed" : `${distance.toFixed(2)} m`}
        </span>
      )}
      <span className="property-detail">
        Negotiated speed: {link.negotiatedSpeedMbps ?? "—"} Mbps
      </span>
      <span className="property-detail">
        Maximum pathway fill: {Number.isFinite(link.maxConduitFillRatio)
          ? `${(link.maxConduitFillRatio * 100).toFixed(1)}%`
          : "Not routed"}
      </span>
      <div className="link-property-actions">
        <button type="button" onClick={toggleStatus}>
          <Power size={14} aria-hidden="true" />
          {link.status === "up" ? "Disable cable" : "Enable cable"}
        </button>
        <button type="button" onClick={disconnect}>
          <Unplug size={14} aria-hidden="true" />
          Disconnect cable
        </button>
      </div>
      {error && <p className="property-error" role="alert">{error}</p>}
      {notice && <p className="property-detail" role="status">{notice}</p>}
    </div>
  );
}
