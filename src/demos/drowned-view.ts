import type { RealmView, Stage } from './realmview';

/** How Drowned looks, on top of what every land has. */
export class DrownedView implements RealmView {
  constructor(_stage: Stage) { /* Nothing of its own yet. */ }
  show(_on: boolean): void { /* As above. */ }
  reset(): void { /* As above. */ }
  update(): void { /* As above. */ }
}
