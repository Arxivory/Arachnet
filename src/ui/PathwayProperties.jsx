import { useEffect, useState } from "react";

const PATHWAY_TYPES = [
  ["pvc-conduit", "PVC conduit"],
  ["metal-conduit", "Metal conduit"],
  ["metal-tray", "Cable tray"],
  ["ladder-rack", "Ladder rack"],
  ["riser", "Vertical riser"],
  ["conduit", "Extracted conduit"],
];

function PathwaySegmentSettings({ pathway, onUpdate, onDelete }) {
  const [values, setValues] = useState({
    conduitType: pathway.conduitType,
    capacityMm2: pathway.capacityMm2 ?? "",
    maxFillRatio: pathway.maxFillRatio,
  });
  const [error, setError] = useState("");

  useEffect(() => {
    setValues({
      conduitType: pathway.conduitType,
      capacityMm2: pathway.capacityMm2 ?? "",
      maxFillRatio: pathway.maxFillRatio,
    });
  }, [pathway.conduitType, pathway.capacityMm2, pathway.maxFillRatio]);

  function save() {
    try {
      onUpdate?.(pathway.id, {
        conduitType: values.conduitType,
        capacityMm2: values.capacityMm2 === "" ? null : Number(values.capacityMm2),
        maxFillRatio: Number(values.maxFillRatio),
      });
      setError("");
    } catch (caughtError) {
      setError(caughtError.message);
    }
  }

  return (
    <div className="pathway-segment-settings">
      <label>
        Pathway type
        <select
          value={values.conduitType}
          disabled={!pathway.editable}
          onChange={(event) => setValues((current) => ({
            ...current,
            conduitType: event.target.value,
          }))}
        >
          {PATHWAY_TYPES.map(([id, label]) => (
            <option key={id} value={id}>{label}</option>
          ))}
        </select>
      </label>
      <label>
        Verified capacity (mm²)
        <input
          type="number"
          min="1"
          step="1"
          value={values.capacityMm2}
          placeholder="Not verified"
          disabled={!pathway.editable}
          onChange={(event) => setValues((current) => ({
            ...current,
            capacityMm2: event.target.value,
          }))}
        />
      </label>
      <label>
        Maximum fill ratio
        <input
          type="number"
          min="0.01"
          max="0.4"
          step="0.01"
          value={values.maxFillRatio}
          disabled={!pathway.editable}
          onChange={(event) => setValues((current) => ({
            ...current,
            maxFillRatio: event.target.value,
          }))}
        />
      </label>
      <span className="property-detail">
        Current fill: {pathway.capacityMm2
          ? `${((pathway.usedCrossSectionMm2 / pathway.capacityMm2) * 100).toFixed(1)}%`
          : "Uncalibrated"}
      </span>
      <button
        type="button"
        className="configure-device-button"
        disabled={!pathway.editable}
        onClick={save}
      >
        Save pathway settings
      </button>
      {onDelete && (
        <button
          type="button"
          className="delete-pathway-button"
          disabled={!pathway.editable}
          onClick={() => onDelete(pathway.id)}
        >
          Delete pathway
        </button>
      )}
      {error && <p className="property-error" role="alert">{error}</p>}
    </div>
  );
}

export default function PathwayProperties({
  junction,
  pathway,
  connectedPathways = [],
  floors,
  onPositionChange,
  onUpdatePathway,
  onDeleteJunction,
  onDeletePathway,
}) {
  const [positionDraft, setPositionDraft] = useState(null);
  const [error, setError] = useState("");

  const junctionPositionKey = junction?.position?.join(",") ?? "";
  useEffect(() => {
    setPositionDraft(junctionPositionKey
      ? junctionPositionKey.split(",")
      : null);
    setError("");
  }, [junction?.id, junctionPositionKey]);

  const floor = floors.find(({ id }) =>
    id === (junction?.floorId ?? pathway?.floorId)
  );

  function commitPosition() {
    if (!junction || !positionDraft ||
      positionDraft.some((coordinate) => coordinate === "" || !Number.isFinite(Number(coordinate)))) return;
    try {
      onPositionChange?.(junction.id, positionDraft.map(Number));
      setError("");
    } catch (caughtError) {
      setError(caughtError.message);
      setPositionDraft([...junction.position]);
    }
  }

  return (
    <div className="properties-group pathway-properties">
      <strong>{junction ? "Pathway junction" : "Pathway segment"}</strong>
      <span className="property-detail">ID: {junction?.id ?? pathway?.id}</span>
      <span className="property-detail">Floor: {floor?.label ?? "Unassigned"}</span>
      {junction && (
        <>
          <span className="property-detail">
            Connected pathways: {junction.connectedSegmentIds?.length ?? 0}
          </span>
          <h3>Position (meters)</h3>
          <div className="transform-grid pathway-position-grid">
            {positionDraft?.map((value, axis) => (
              <label key={axis}>
                {"XYZ"[axis]}
                <input
                  type="number"
                  step="0.05"
                  aria-label={axis === 2 ? "Junction elevation" : `Junction position ${"XY"[axis]}`}
                  value={value}
                  disabled={!junction.editable}
                  onChange={(event) => setPositionDraft((current) =>
                    current.map((coordinate, index) =>
                      index === axis ? event.target.value : coordinate
                    )
                  )}
                  onBlur={commitPosition}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                  }}
                />
              </label>
            ))}
          </div>
          <button
            type="button"
            className="delete-pathway-button"
            disabled={!junction.editable}
            onClick={() => onDeleteJunction?.(junction.id)}
          >
            Delete point
          </button>
          {connectedPathways.length > 0 && (
            <div className="connected-pathway-settings">
              <strong>Connected pathway settings</strong>
              {connectedPathways.map((connectedPathway) => (
                <details key={connectedPathway.id}>
                  <summary>{connectedPathway.conduitType} · {connectedPathway.id}</summary>
                  <PathwaySegmentSettings
                    pathway={connectedPathway}
                    onUpdate={onUpdatePathway}
                    onDelete={onDeletePathway}
                  />
                </details>
              ))}
            </div>
          )}
        </>
      )}
      {pathway && (
        <>
          <PathwaySegmentSettings
            pathway={pathway}
            onUpdate={onUpdatePathway}
            onDelete={onDeletePathway}
          />
        </>
      )}
      {error && <p className="property-error" role="alert">{error}</p>}
    </div>
  );
}
