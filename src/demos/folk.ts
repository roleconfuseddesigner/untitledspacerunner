// Everyone you can bring home. They sit in cages out there until you shoot one
// open. Each is a name, one line, and one new toy for your runs. No story: only
// a mood. The order is the order they turn up in, unless you follow a rumour.

export type FolkId = 'ines' | 'seven' | 'odile' | 'brask' | 'mirele' | 'pell' | 'hollis' | 'cass' | 'juno' | 'ondra' | 'wren' | 'dov' | 'marlow' | 'ysolde' | 'bram' | 'teo' | 'aune' | 'kit' | 'lio' | 'sabela';
export interface Folk {
  id: FolkId; name: string; trade: string;
  /** All they ever say about themselves. */
  line: string;
  /** What changes in your runs from now on, in plain words. */
  toy: string;
  /** The world they are held in, as in LANDS. */
  land: number;
  /** One of the six painted people, or a silhouette of this build. */
  look: 'shipwright' | 'builder' | 'cleaner' | 'gatekeeper' | 'veiled' | 'pilot' | 'tall' | 'small' | 'broad' | 'hooded';
}
export const FOLK: readonly Folk[] = [
  { id: 'ines', name: 'Ines', trade: 'Shipwright', look: 'shipwright', land: 0, line: 'I can hear what’s wrong with it from here.', toy: 'The workshop opens. A titan’s core becomes a ship part' },
  { id: 'seven', name: 'Seven', trade: 'Cleans', look: 'cleaner', land: 0, line: 'There is a great deal to sweep.', toy: 'Blades join the cards' },
  { id: 'odile', name: 'Odile', trade: 'Keeps the records', look: 'veiled', land: 0, line: 'I wrote down everyone who left.', toy: 'The observatory opens. Follow rumours' },
  { id: 'brask', name: 'Brask', trade: 'Mason', look: 'builder', land: 0, line: 'Stone doesn’t hurry. Nor do I.', toy: 'A run of kills makes your guns break stone' },
  { id: 'mirele', name: 'Mirele', trade: 'Rang the bells', look: 'tall', land: 0, line: 'They still ring. You have to be very close.', toy: 'Shock wave joins the cards' },
  { id: 'juno', name: 'Juno', trade: 'Minds the gates', look: 'gatekeeper', land: 4, line: 'Every door is somebody’s way home.', toy: 'Flying through a gate deals you a card' },
  { id: 'ondra', name: 'Ondra', trade: 'Diver', look: 'small', land: 4, line: 'It’s quieter down there. I miss it.', toy: 'Your guns reach full length underwater' },
  { id: 'pell', name: 'Pell', trade: 'Mixed the powder', look: 'broad', land: 4, line: 'Most of my eyebrows came back.', toy: 'Overdrive joins your double taps' },
  { id: 'hollis', name: 'Hollis', trade: 'Used to fly', look: 'pilot', land: 4, line: 'One more. Then I’ll sit down.', toy: 'Flies beside you until the first titan' },
  { id: 'cass', name: 'Cass', trade: 'Plays cards', look: 'hooded', land: 4, line: 'Don’t look at it yet.', toy: 'A fourth card, face down' },
  { id: 'teo', name: 'Teo', trade: 'Flew kites', look: 'small', land: 5, line: 'You let the string out slowly.', toy: 'Lightning joins the cards' },
  { id: 'wren', name: 'Wren', trade: 'Mends clocks', look: 'tall', land: 5, line: 'It was always going to be late.', toy: 'Slow time joins your double taps' },
  { id: 'marlow', name: 'Marlow', trade: 'Smith', look: 'broad', land: 5, line: 'Hot, then patient. That’s all it is.', toy: 'Fused weapons go off twice as often' },
  { id: 'dov', name: 'Dov', trade: 'Counts things', look: 'hooded', land: 5, line: 'There were nineteen. Now there’s you.', toy: 'Strike cards you don’t want out of the deck' },
  { id: 'aune', name: 'Aune', trade: 'Keeps vows', look: 'veiled', land: 5, line: 'Say it once. Then do it.', toy: 'Vows. Keep one, and its rare card joins the deck' },
  { id: 'ysolde', name: 'Ysolde', trade: 'Made the armour', look: 'tall', land: 0, line: 'It only has to hold once.', toy: 'A fifth weapon slot' },
  { id: 'kit', name: 'Kit', trade: 'Hides on ships', look: 'small', land: 4, line: 'I wasn’t touching anything.', toy: 'Numbers climb past five, up to seven' },
  { id: 'bram', name: 'Bram', trade: 'Grows things', look: 'broad', land: 5, line: 'It’ll come back. Things do.', toy: 'Once a run, your ship gets back up' },
  { id: 'sabela', name: 'Sabela', trade: 'Draws maps', look: 'hooded', land: 4, line: 'That part was blank when I started.', toy: 'A third way opens after a titan' },
  { id: 'lio', name: 'Lio', trade: 'Paints', look: 'small', land: 5, line: 'Hold still. Or don’t.', toy: 'Choose the colour of your flame' },
];
export const folk = (id: FolkId): Folk => FOLK.find((f) => f.id === id)!;

/** Everything the picture of the city needs to know. The rules work it out from the save. */
export interface CityState {
  /** 0 is dark and swallowed by the forest, 1 is whole. Light you bring home moves it. */
  wake: number;
  /** One part of the city for each world's boss, in the order of `BOSS_LANDS`. */
  parts: readonly [boolean, boolean, boolean];
  /** Everyone home, in the order they came. */
  people: readonly FolkId[];
  /** The three places that wake with their keeper: Ines, Odile, and the third boss. */
  workshop: boolean; observatory: boolean; tower: boolean;
}
export const BOSS_LANDS = [0, 4, 5] as const;
