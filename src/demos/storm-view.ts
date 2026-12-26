import type { RealmView, Stage } from './realmview';

/** How Storm looks, on top of what every land has. */
export class StormView implements RealmView {
  constructor(_stage: Stage) { /* Nothing of its own yet. */ }
  show(_on: boolean): void { /* As above. */ }
  reset(): void { /* As above. */ }
  update(): void { /* As above. */ }
}
