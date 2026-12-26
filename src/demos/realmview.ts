import type * as THREE from 'three/webgpu';
import type { Post } from '../render/post';
import type { Core } from './core';
import { DrownedView } from './drowned-view';
import { MarchView } from './march-view';
import { DROWNED, DUSK, STORM } from './realm';
import type { Route } from './route';
import type { Sparks } from './sparks';
import { StormView } from './storm-view';

// What one world shows that no other does: its machines, its water, its boss.
// It reads the rules and never changes them.

export interface Stage { scene: THREE.Scene; route: Route; sparks: Sparks; post: Post; camera: THREE.PerspectiveCamera; drawn: boolean }
export interface RealmView {
  /** Only one world shows at a time. */
  show(on: boolean): void;
  /** A fresh stretch has been built. */
  reset(g: Core): void;
  /** Once a picture, after the camera has moved and before anything is drawn. */
  update(g: Core, dt: number, time: number): void;
}
/** Each is heavy, so it is made the first time you go there, and kept. */
export function realmView(land: number, stage: Stage): RealmView | null {
  return land === DUSK ? new MarchView(stage) : land === DROWNED ? new DrownedView(stage) : land === STORM ? new StormView(stage) : null;
}
