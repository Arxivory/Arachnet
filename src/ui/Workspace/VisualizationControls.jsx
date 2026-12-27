import { RENDER_PROFILES } from "../../core/rendering-engine/visualization-settings";

export default function VisualizationControls({
  ifcAppearance,
  onIfcAppearanceChange,
  renderProfile,
  onRenderProfileChange,
}) {
  return (
    <section className="visualization-controls" aria-label="Visualization settings">
      <label>
        IFC appearance
        <select
          aria-label="IFC appearance"
          value={ifcAppearance}
          onChange={(event) => onIfcAppearanceChange?.(event.target.value)}
        >
          <option value="original">Original BIM materials</option>
          <option value="architectural">Architectural presets</option>
        </select>
      </label>
      <label>
        Rendering
        <select
          aria-label="Rendering profile"
          value={renderProfile}
          onChange={(event) => onRenderProfileChange?.(event.target.value)}
        >
          {Object.entries(RENDER_PROFILES).map(([id, profile]) => (
            <option key={id} value={id}>{profile.label}</option>
          ))}
        </select>
      </label>
    </section>
  );
}
