import * as THREE from "three";
import type { BoltBatch } from "@/lib/vfx/bolts";
import { ARC_FRAG, ARC_VERT } from "./toonShaders";

/** Draws every piece in a batch of bolts with one instanced mesh, in two colours round a white core. */
export function arcMesh(batch: BoltBatch, glow: THREE.Vector3, sheath: THREE.Vector3) {
  const quadGeo = new THREE.PlaneGeometry(1, 1);
  const geo = new THREE.InstancedBufferGeometry();
  geo.index = quadGeo.index;
  geo.setAttribute("position", quadGeo.getAttribute("position"));
  const attr = (array: Float32Array) => new THREE.InstancedBufferAttribute(array, 4).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute("iSeg", attr(batch.seg));
  geo.setAttribute("iInfo", attr(batch.info));
  geo.instanceCount = 0;
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      vertexShader: ARC_VERT,
      fragmentShader: ARC_FRAG,
      uniforms: { uGlow: { value: glow }, uSheath: { value: sheath } },
      transparent: true,
      depthTest: false,
      depthWrite: false,
      premultipliedAlpha: true,
      // The brighter of the two, not the sum: overlapping glows don't pile up.
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  return mesh;
}

/** Sends the batch to the GPU. Call after changing it. */
export function uploadArcs(mesh: THREE.Mesh, batch: BoltBatch) {
  const geo = mesh.geometry as THREE.InstancedBufferGeometry;
  geo.instanceCount = batch.count;
  for (const name of ["iSeg", "iInfo"]) {
    const attr = geo.getAttribute(name) as THREE.InstancedBufferAttribute;
    attr.clearUpdateRanges();
    attr.addUpdateRange(0, batch.count * 4);
    attr.needsUpdate = true;
  }
}
