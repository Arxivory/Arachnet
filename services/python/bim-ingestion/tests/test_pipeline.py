import json
import struct
from types import SimpleNamespace

import ifcopenshell.api
import numpy as np
import trimesh

from bim_ingestion.pipeline import (
    IngestionError,
    _simplify_mesh,
    _storey_elevation,
    _surface_material_records,
    _validate_export_vertices,
    ingest_ifc,
)


def reject_nonstandard_json_constant(value: str) -> None:
    raise ValueError(f"Invalid JSON constant: {value}")


def test_simplifies_large_render_mesh() -> None:
    mesh = trimesh.creation.icosphere(subdivisions=4)

    simplified = _simplify_mesh(mesh, "synthetic-guid")

    assert not simplified.is_empty
    assert len(simplified.faces) < len(mesh.faces)
    assert len(simplified.faces) <= len(mesh.faces) * 0.55


def test_rejects_non_finite_or_unrepresentable_glb_vertices() -> None:
    with np.testing.assert_raises_regex(IngestionError, "non-finite vertex coordinates"):
        _validate_export_vertices(np.array([[0.0, float("nan"), 0.0]]), "bad-guid")

    with np.testing.assert_raises_regex(IngestionError, "outside the GLB numeric range"):
        _validate_export_vertices(np.array([[1e100, 0.0, 0.0]]), "large-guid")


def test_non_finite_ifc_values_are_normalized_before_manifest_export() -> None:
    elevation = _storey_elevation(SimpleNamespace(Elevation=float("nan")), 1.0)
    materials = _surface_material_records(SimpleNamespace(materials=[
        SimpleNamespace(
            diffuse=SimpleNamespace(r=lambda: float("nan"), g=lambda: 0.2, b=lambda: 0.1),
            transparency=float("nan"),
            name="Invalid style",
        )
    ]))

    assert elevation is None
    assert materials[0]["color_source"] == "fallback"
    assert materials[0]["transparency"] == 0.0
    assert all(np.isfinite(materials[0]["color"]))


def create_minimal_ifc(path) -> None:
    model = ifcopenshell.api.run("project.create_file")
    project = ifcopenshell.api.run(
        "root.create_entity",
        model,
        ifc_class="IfcProject",
        name="ArachNet test building",
    )
    units = [
        ifcopenshell.api.run("unit.add_si_unit", model, unit_type=unit_type)
        for unit_type in ("LENGTHUNIT", "AREAUNIT", "VOLUMEUNIT")
    ]
    ifcopenshell.api.run("unit.assign_unit", model, units=units)
    model_context = ifcopenshell.api.run(
        "context.add_context",
        model,
        context_type="Model",
    )
    body_context = ifcopenshell.api.run(
        "context.add_context",
        model,
        context_type="Model",
        context_identifier="Body",
        target_view="MODEL_VIEW",
        parent=model_context,
    )
    site = ifcopenshell.api.run("root.create_entity", model, ifc_class="IfcSite", name="Site")
    building = ifcopenshell.api.run(
        "root.create_entity",
        model,
        ifc_class="IfcBuilding",
        name="Building",
    )
    storey = ifcopenshell.api.run(
        "root.create_entity",
        model,
        ifc_class="IfcBuildingStorey",
        name="Floor 1",
    )
    storey.Elevation = 0.0
    for parent, child in (
        (project, site),
        (site, building),
        (building, storey),
    ):
        ifcopenshell.api.run(
            "aggregate.assign_object",
            model,
            products=[child],
            relating_object=parent,
        )

    wall = ifcopenshell.api.run(
        "root.create_entity",
        model,
        ifc_class="IfcWall",
        name="Test wall",
    )
    representation = ifcopenshell.api.run(
        "geometry.add_wall_representation",
        model,
        context=body_context,
        length=4.0,
        height=3.0,
        thickness=0.2,
    )
    ifcopenshell.api.run(
        "geometry.assign_representation",
        model,
        product=wall,
        representation=representation,
    )
    style = ifcopenshell.api.run("style.add_style", model, name="Warm brick")
    ifcopenshell.api.run(
        "style.add_surface_style",
        model,
        style=style,
        ifc_class="IfcSurfaceStyleShading",
        attributes={
            "SurfaceColour": {
                "Name": None,
                "Red": 0.7,
                "Green": 0.2,
                "Blue": 0.1,
            },
            "Transparency": 0.25,
        },
    )
    ifcopenshell.api.style.assign_representation_styles(
        model,
        shape_representation=representation,
        styles=[style],
    )
    ifcopenshell.api.run("geometry.edit_object_placement", model, product=wall)
    ifcopenshell.api.run(
        "spatial.assign_container",
        model,
        products=[wall],
        relating_structure=storey,
    )
    model.write(str(path))


def test_ingests_ifc_geometry_into_floor_glb_and_wired_graph_artifacts(tmp_path) -> None:
    source_path = tmp_path / "source.ifc"
    output_dir = tmp_path / "artifacts"
    create_minimal_ifc(source_path)

    result = ingest_ifc(source_path, output_dir)

    assert result.metadata["ifc_schema"] == "IFC4"
    assert result.metadata["floor_count"] == 1
    assert result.metadata["rendered_element_count"] >= 1
    assert result.metadata["graph_schema_version"] == "1.0.0"
    assert result.metadata["routeable_conduit_edge_count"] == 0
    assert result.metadata["uncalibrated_conduit_edge_count"] == 0
    assert result.floors[0]["name"] == "Floor 1"
    assert any(item["code"] == "no_cable_pathways" for item in result.diagnostics)

    glb_artifact = next(item for item in result.artifacts if item["kind"] == "glb")
    glb_data = (output_dir / glb_artifact["filename"]).read_bytes()
    json_chunk_length = struct.unpack_from("<I", glb_data, 12)[0]
    glb_json = glb_data[20:20 + json_chunk_length].decode("utf-8").rstrip()
    json.loads(glb_json, parse_constant=reject_nonstandard_json_constant)
    scene = trimesh.load(output_dir / glb_artifact["filename"], file_type="glb")
    assert isinstance(scene, trimesh.Scene)
    assert len(scene.geometry) >= 1
    assert all(len(mesh.visual.vertex_colors) > 0 for mesh in scene.geometry.values())
    rendered_color = next(iter(scene.geometry.values())).visual.vertex_colors[0].tolist()
    assert rendered_color[:3] == [178, 51, 26]
    assert 190 <= rendered_color[3] <= 192

    manifest = json.loads(
        (output_dir / "manifest.json").read_text(encoding="utf-8"),
        parse_constant=reject_nonstandard_json_constant,
    )
    graph = json.loads(
        (output_dir / "spatial-graph.json").read_text(encoding="utf-8"),
        parse_constant=reject_nonstandard_json_constant,
    )
    assert manifest["coordinates"]["length_unit"] == "m"
    assert manifest["floors"][0]["id"] == result.floors[0]["id"]
    rendered_guid, rendered_wall = next(iter(manifest["rendered_elements"].items()))
    assert rendered_wall["express_id"] is not None
    assert rendered_wall["ifc_type"] == "IfcWall"
    assert "predefined_type" in rendered_wall
    assert rendered_wall["materials"][0]["transparency"] == 0.25
    assert rendered_wall["materials"][0]["color"][:3] == [0.7, 0.2, 0.1]
    assert any(rendered_guid in node for node in scene.graph.nodes)
    assert graph["schema_version"] == "1.0.0"
    assert graph["edges"] == []
