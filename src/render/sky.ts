import * as THREE from 'three/webgpu';
import { cameraPosition, positionWorld } from 'three/tsl';
import { skyColour } from './look';

/** The dome behind everything. It moves with the camera, so it never nears. */
export class Sky {
  private readonly dome: THREE.Mesh;

  constructor(scene: THREE.Scene) {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: false, depthTest: false });
    m.colorNode = skyColour(positionWorld.sub(cameraPosition));
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(500, 24, 16), m);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    scene.add(this.dome);
  }

  /** `heading` is the camera's yaw in radians. `time` is run time in seconds. */
  update(camera: THREE.Camera, heading: number, time: number): void {
    void heading;
    void time;
    this.dome.position.copy(camera.position);
  }
}
