import type { Home } from './town';

// Who lives here. They were here before you, or came up the stairs when they saw
// the lamps. They are tired, and careful, and not unkind. Each tells you more as
// you do more, a little at a time, and never the same thing twice.

export type PersonId = 'ines' | 'brask' | 'seven' | 'odile' | 'hollis';
/** What they do for you, besides talk. */
export type Work = 'forge' | 'build' | 'records' | 'vows' | null;
export interface Say { /** Said once this is true, and the one before has been said. */ when: (h: Home) => boolean; lines: readonly string[] }
export interface Person { id: PersonId; name: string; trade: string; work: Work; /** Buildings before they turn up. */ from: number; says: readonly Say[]; /** When there is nothing new. */ idle: readonly string[] }

const always = (): boolean => true;
export const PEOPLE: readonly Person[] = [
  {
    id: 'ines', name: 'Ines', trade: 'Shipwright', work: 'forge', from: 0,
    says: [
      { when: always, lines: ['You landed it. Most don’t, the first time.', 'I’m Ines. I keep the pad clear and the ship in one piece. Don’t thank me yet.', 'Shoot the bright seams in the cliffs and bring me the ore. Bring me what a titan keeps where a heart would be. I’ll make something of it.'] },
      { when: (h) => h.owned.length > 0, lines: ['That will hold. It held for whoever wore it before.', 'I don’t ask metal where it’s been. You shouldn’t either.'] },
      { when: (h) => h.downs > 0, lines: ['You brought one down. We heard it from here.', 'They were built to guard this place, you know. Nobody ever told them to stop.'] },
      { when: (h) => new Set(['kestrel', 'bastion', 'halberd', 'reliquary'].filter((s) => h.owned.filter((p) => p.startsWith(s)).length === 3)).size > 0, lines: ['A full set. The last time I saw one of those, it was leaving.', 'Come back in it. That’s all I ask.'] },
      { when: (h) => h.best >= 600, lines: ['Home with the sun. I’d stopped expecting that of anyone.', 'My arm was a door, once. The door of a ship that came home.', 'There. Now you know.'] },
    ],
    idle: ['It’ll fly.', 'Mind the left engine. It sulks.', 'You’re letting the cold in.', 'Ore. Cores. Or let me work.'],
  },
  {
    id: 'brask', name: 'Brask', trade: 'Mason', work: 'build', from: 0,
    says: [
      { when: always, lines: ['Careful at the edge. There’s no floor down there. Only cloud, and what fell.', 'Brask. I put stones back on top of each other.', 'Bring light, and I’ll give it somewhere to live.'] },
      { when: (h) => h.built.length >= 1, lines: ['First lamp in eleven years.', 'I stood under it a while. You don’t need to mention that to Ines.'] },
      { when: (h) => h.built.length >= 3, lines: ['People see lamps from further off than you’d think.', 'Someone came up the south stair last night. Didn’t speak. Ate, though.'] },
      { when: (h) => h.built.length >= 5, lines: ['I built walls for the ones who lived up top. They paid well.', 'The walls were fine. It was the people who gave way.'] },
      { when: (h) => h.built.length >= 7, lines: ['That was the last of the old plans. I’d drawn no further.', 'I’ll need more paper, then.'] },
    ],
    idle: ['Still standing.', 'It’s not much. It’s more than yesterday.', 'Stone doesn’t hurry. Nor do I.', 'Wind’s up. Good for the mortar.'],
  },
  {
    id: 'seven', name: 'Seven', trade: 'Keeps the records', work: 'records', from: 1,
    says: [
      { when: always, lines: ['Good day. This unit cleans. There is a great deal to clean.', 'The family is expected back. The family has been expected for forty-one years.', 'I also write things down. When two of your weapons become one, I will note it. If that is useful.'] },
      { when: (h) => h.found.length >= 3, lines: ['I have recorded your combinations.', 'I have also recorded the noise. The noise was considerable.'] },
      { when: (h) => h.built.length >= 4, lines: ['A child asked for my name. I said Seven.', 'Seven is my size. I did not correct it.'] },
      { when: (h) => h.found.length >= 10, lines: ['My records are nearly full. I have decided to forget the shopping lists.', 'It was a large decision. I wanted someone to know.'] },
      { when: (h) => h.best >= 600, lines: ['You came back before dark. I had not laid a place for you.', 'I have now.'] },
    ],
    idle: ['The floor is clean. Please continue.', 'It is quiet. I have noted it.', 'Nobody has rung the bell. I check.', 'I remain available.'],
  },
  {
    id: 'odile', name: 'Odile', trade: 'Keeps the vows', work: 'vows', from: 2,
    says: [
      { when: always, lines: ['I kept the names here, when there were names to keep.', 'Pilots swore to things before they flew. Small things. It gave them a reason to look around.', 'Keep a vow, and I’ll show you what the old pilots knew.'] },
      { when: (h) => h.feats.length >= 1, lines: ['You kept one. I’ve put it beside the others. It looks less lonely.', 'If there is a card you never want to see, strike it out. I’ll leave it out of the sky.'] },
      { when: (h) => h.feats.length >= 3, lines: ['I cover my face because someone here would know it.', 'They would be kind about it. I couldn’t bear that.'] },
      { when: (h) => h.feats.length >= 6, lines: ['Six. Only one other ever kept all six.', 'No, I won’t say who. You’ve met.'] },
    ],
    idle: ['Go carefully.', 'I have written down that you left. I’d like to write the other half.', 'The wind reads faster than I do.', 'Say it out loud. It counts for more.'],
  },
  {
    id: 'hollis', name: 'Hollis', trade: 'Used to fly', work: null, from: 4,
    says: [
      { when: always, lines: ['That’s my ship you’re flying. Was. Keep it.', 'I took the long road once. Straight on, every time, until the sky went thin.', 'It pays, out there. That’s the trouble with it.'] },
      { when: (h) => h.best >= 300, lines: ['Five minutes out. That’s where I turned round, the last time.', 'I’ve wondered about minute six ever since.'] },
      { when: (h) => h.best >= 600, lines: ['So it just ends, out there? The day ends, and you come home?', 'Huh. All these years I thought it was me.'] },
    ],
    idle: ['Go on. You’re losing the morning.', 'I listen for the engines. Old habit.', 'She pulls left when she’s happy.', 'Nothing. Just looking.'],
  },
];
export const person = (id: PersonId): Person => PEOPLE.find((p) => p.id === id)!;
/** Who has come to live here so far. */
export const living = (h: Home): Person[] => PEOPLE.filter((p) => h.built.length >= p.from);
/** What they would say next, if there is something new. */
export function news(h: Home, id: PersonId): Say | null {
  const next = person(id).says[h.told[id]];
  return next?.when(h) ? next : null;
}
