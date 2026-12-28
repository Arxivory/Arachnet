import * as THREE from "three";
import { MultiFloorWorld } from "./multi-floor-world";

test("keeps shadows disabled when the quality profile is used with the interactive override", () => {
  const renderer = {
    shadowMap: {},
    setPixelRatio: jest.fn(),
    render: jest.fn(),
  };
  const world = new MultiFloorWorld(renderer);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  world.setFloors([{ id: "floor-1" }]);
  world.setFloorContent("floor-1", [mesh]);

  const profile = world.setRenderingProfile("quality", { shadows: false });

  expect(profile.shadows).toBe(false);
  expect(renderer.shadowMap.enabled).toBe(false);
  expect(mesh.castShadow).toBe(false);
  expect(mesh.receiveShadow).toBe(false);
  world.dispose();
});
