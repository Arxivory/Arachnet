import { useEffect, useState } from "react";

const AXES = ["X", "Y", "Z"];

function readVectorInput(device, field, axis, value) {
  const next = [...device.transform[field]];
  next[axis] = field === "rotation" ? (Number(value) * Math.PI) / 180 : Number(value);
  return { ...device.transform, [field]: next };
}

export default function DeviceTransformPanel({
  device,
  mode,
  onModeChange,
  onChange,
}) {
  const [error, setError] = useState("");
  useEffect(() => setError(""), [device?.id]);

  return (
    <section className="device-transform-panel" aria-label="Device transform">
      <header>
        <div>
          <strong>Device transform</strong>
          <span>{device.name}</span>
        </div>
        <div className="device-transform-panel-actions">
          <label>
            Gizmo
            <select aria-label="Transform gizmo mode" value={mode} onChange={(event) => onModeChange(event.target.value)}>
              <option value="translate">Position</option>
              <option value="rotate">Rotation</option>
              <option value="scale">Scale</option>
            </select>
          </label>
        </div>
      </header>
      {[
        ["position", "Position (m)", 0.1, device.transform.position],
        ["rotation", "Rotation (°)", 1, device.transform.rotation.map((value) => (value * 180) / Math.PI)],
        ["scale", "Scale", 0.1, device.transform.scale ?? [1, 1, 1]],
      ].map(([field, label, step, values]) => (
        <fieldset key={field}>
          <legend>{label}</legend>
          {values.map((value, axis) => (
            <label key={AXES[axis]}>
              {AXES[axis]}
              <input
                aria-label={`${label} ${AXES[axis]}`}
                type="number"
                step={step}
                min={field === "scale" ? "0.01" : undefined}
                value={Number(value.toFixed(3))}
                onChange={(event) => {
                  if (event.target.value === "") return;
                  try {
                    const result = onChange?.(
                      device.id,
                      readVectorInput(device, field, axis, event.target.value)
                    );
                    setError(result?.routingWarning ?? "");
                  } catch (changeError) {
                    setError(changeError.message);
                  }
                }}
              />
            </label>
          ))}
        </fieldset>
      ))}
      {error && <span className="device-transform-error" role="alert">{error}</span>}
      <small>
        Rotation is shown in degrees. X/Y position syncs with Physical mode at 50 plan units per meter.
        Scale defaults to 1× and does not change hardware specifications.
      </small>
    </section>
  );
}
