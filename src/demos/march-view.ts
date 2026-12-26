import type { RealmView, Stage } from './realmview';

/** How March looks, on top of what every land has. */
export class MarchView implements RealmView {
  constructor(_stage: Stage) { /* Nothing of its own yet. */ }
  show(_on: boolean): void { /* As above. */ }
  reset(): void { /* As above. */ }
  update(): void { /* As above. */ }
}
