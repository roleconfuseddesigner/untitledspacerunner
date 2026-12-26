// Only for the 3D picture of the old city: which of its buildings stand. The city
// has no buildings to buy any more; `home.ts` holds the rules. Drop this file once
// nothing draws from it.
export type BuildingId = 'storm' | 'lookout' | 'bell' | 'smith' | 'observatory' | 'wall' | 'dock';
export const TOWN: readonly { id: BuildingId; colour: number }[] = [
  { id: 'storm', colour: 0xffe9a0 }, { id: 'lookout', colour: 0x6dffc4 }, { id: 'bell', colour: 0xb8a0ff }, { id: 'smith', colour: 0xff8a4a },
  { id: 'observatory', colour: 0x7ab8ff }, { id: 'wall', colour: 0xff6a7a }, { id: 'dock', colour: 0xffd98a },
];
