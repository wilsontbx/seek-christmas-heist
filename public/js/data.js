// Game content — edit freely.

export const PHASES = [
  { id: 'setup', label: 'Setup' },
  { id: 'round1', label: 'R1 · Acquisition' },
  { id: 'round2', label: 'R2 · Betrayal' },
  { id: 'round3', label: 'R3 · Final Heartbreak' },
  { id: 'final', label: 'Final' },
];

export const PHASE_TITLES = {
  setup: { title: 'The Great Christmas Heist', sub: 'Choose wisely. Trust nobody. Nothing is yours until the game is over.' },
  round1: { title: 'Round 1 — The Acquisition', sub: 'The illusion of ownership.' },
  round2: { title: 'Round 2 — The Betrayal', sub: 'One person’s happiness is another person’s opportunity.' },
  round3: { title: 'Round 3 — The Final Heartbreak', sub: 'Nothing is yours until the game is over.' },
  final: { title: 'Final Ownership', sub: 'No further exchanges. Merry Christmas!' },
};

export const SCRIPT = {
  opening: {
    title: 'Welcome, thieves 🎄',
    text: 'Tonight is about greed, betrayal and questionable friendships. Remember: nothing is yours until we say the game is over.',
  },
  r1end: {
    title: 'Congratulations! 🎁',
    text: 'Everyone has a Christmas gift. Whether you’ll actually be bringing it home is an entirely different matter.',
  },
  heist: {
    title: 'The heist isn’t over yet',
    text: 'Before we take the photo, there’s just one small thing I forgot to mention. The heist isn’t over yet. Some of you look very pleased with your gifts. That might have been a little premature.',
  },
};

export const HOUSE_RULES = [
  'A steal is always an exchange. The victim receives the thief’s gift.',
  'Everyone must always have exactly one gift.',
  'No permanent locking or limits on how often a gift can be stolen.',
  'No retaliation unless permitted by a card.',
  'If a card cannot be executed, draw a replacement.',
  'The Game Masters have the final say.',
];

export const CHAOS_TYPES = {
  steal: { label: 'Steal / swap with anyone', icon: '🦹', target: 6 },
  force: { label: 'Force two others to swap', icon: '🎭', target: 3 },
  conditional: { label: 'Conditional swap', icon: '❓', target: 3 },
  pass: { label: 'Pass gifts left / right', icon: '🔄', target: 2 },
  challenge: { label: 'Challenge / chance', icon: '🎲', target: 2 },
  protect: { label: 'Protect / block a steal', icon: '🛡️', target: 2 },
  reverse: { label: 'Reverse / undo exchange', icon: '⏪', target: 2 },
};

// Placeholder wording — replace with the real printed cards once the deck arrives.
export const DEFAULT_CHAOS = [
  { type: 'steal', title: 'Grinch Grab', text: 'Steal! Exchange your gift with any player you choose.', qty: 6 },
  { type: 'force', title: 'Puppet Master', text: 'Choose two other players. They must swap gifts with each other.', qty: 3 },
  { type: 'conditional', title: 'Seeing Red', text: 'Swap with anyone wearing red. If nobody is, nothing happens.', qty: 1 },
  { type: 'conditional', title: 'Size Matters', text: 'Swap with the player holding the smallest gift.', qty: 1 },
  { type: 'conditional', title: 'Birthday Bandit', text: 'Swap with the player whose birthday is closest to today.', qty: 1 },
  { type: 'pass', title: 'Pass Left', text: 'Everyone passes their gift to the LEFT.', qty: 1 },
  { type: 'pass', title: 'Pass Right', text: 'Everyone passes their gift to the RIGHT.', qty: 1 },
  { type: 'challenge', title: 'Rock, Paper, Scissors', text: 'Challenge any player. If you win, swap gifts with them.', qty: 1 },
  { type: 'challenge', title: 'Flip of Fate', text: 'Call heads or tails. Win: swap with anyone. Lose: nothing happens.', qty: 1 },
  { type: 'protect', title: 'Snow Shield', text: 'Keep face up. Block one steal against you this round.', qty: 2, keep: true },
  { type: 'reverse', title: 'Rewind', text: 'Reverse the most recent exchange.', qty: 2 },
];

// What the console offers when a Heist Card is played.
export const HEIST_ACTIONS = {
  override: 'Exchange with anyone (no protection)',
  karma: 'Reclaim a gift stolen from you',
  collateral: 'Rotate 3 gifts (you + 2 others)',
  force: 'Force two others to swap',
  pass: 'Everyone passes left / right',
  dice: 'Roll a die — X random players shuffle gifts',
  judge: 'Another player (the Judge) decides who you swap with',
  group: 'Group shuffle — GM ticks who it applies to',
  mostrobbed: 'Auto: swap with the most-robbed player',
  topthief: 'Auto: swap with the biggest thief',
  hottest: 'Auto: take the most-stolen gift',
  homesick: 'Auto: take back the gift you unwrapped',
  roulette: 'Spin the wheel — swap with whoever it lands on',
  snowglobe: 'Shuffle EVERY gift in the room',
  rewind: 'Undo the last 3 exchanges',
  miracle: 'Nothing happens — end the game',
  custom: 'Custom — GM resolves with free tools',
};

// The cards with inDeck: true go in the random draw; the rest are extras — switch them on in Setup,
// or pick any of them on the spot during Round 3.
export const DEFAULT_HEIST = [
  { id: 'override', action: 'override', inDeck: false, title: 'THE OVERRIDE', icon: '⚡', text: 'Exchange your gift with anyone. No protection can stop you.' },
  { id: 'karma', action: 'karma', inDeck: true, title: 'KARMA IS A B*TCH', icon: '☯️', text: 'Reclaim a gift previously stolen from you by exchanging with its current holder. If none was stolen from you, nothing happens.' },
  { id: 'collateral', action: 'collateral', inDeck: true, title: 'COLLATERAL DAMAGE', icon: '💥', text: 'Choose two other players. Rotate the three gifts in either direction of your choice.' },
  { id: 'miracle', action: 'miracle', inDeck: false, title: 'CHRISTMAS MIRACLE', icon: '🌟', text: 'Nothing happens. Everyone keeps their current gift. End the game immediately.' },
  { id: 'dice', action: 'dice', inDeck: true, title: 'ROLL OF FATE', icon: '🎲', text: 'Roll the die. That many players are picked at random — and their gifts get shuffled between them.' },
  { id: 'judge', action: 'judge', inDeck: true, title: 'THE JUDGE', icon: '⚖️', text: 'Choose another player to be the Judge. The Judge decides who you must swap gifts with — no appeals.' },
  { id: 'seek', action: 'group', inDeck: true, who: 'wearing a SEEK T-shirt', title: 'SEEK SQUAD', icon: '👕', text: 'Everyone wearing a SEEK T-shirt — stand up! You all shuffle your gifts with each other.' },
  { id: 'sleigh', action: 'pass', inDeck: false, title: 'SLEIGH RIDE', icon: '🛷', text: 'Everyone passes their gift one seat. You choose the direction.' },
  { id: 'doublecross', action: 'force', inDeck: false, title: 'THE DOUBLE CROSS', icon: '🎭', text: 'Choose two other players. They must swap gifts with each other.' },
  { id: 'vote', action: 'custom', inDeck: false, title: 'PUBLIC VOTE', icon: '🗳️', text: 'On the count of three, everyone points at the gift they want most. You swap with whoever holds the winner.' },
  // The nasty extras — tick them in Setup, or pick one on the spot.
  { id: 'kickdown', action: 'mostrobbed', inDeck: false, title: 'KICK THEM WHILE THEY’RE DOWN', icon: '🥾', text: 'Swap with the player who has been robbed the most tonight. Yes, really.' },
  { id: 'thiefofthieves', action: 'topthief', inDeck: false, title: 'THIEF OF THIEVES', icon: '🦝', text: 'The biggest thief of the night gets a taste of their own medicine — you swap with them.' },
  { id: 'mostwanted', action: 'hottest', inDeck: false, title: 'MOST WANTED', icon: '🎯', text: 'Take the most-stolen gift of the night from whoever is holding it right now.' },
  { id: 'finders', action: 'homesick', inDeck: false, title: 'FINDERS KEEPERS', icon: '🏠', text: 'Take back the very gift you unwrapped in Round 1 — from whoever has it now.' },
  { id: 'roulette', action: 'roulette', inDeck: false, title: 'GIFT ROULETTE', icon: '🎰', text: 'Spin the wheel. You swap with whoever it lands on — no matter what they are holding.' },
  { id: 'snowglobe', action: 'snowglobe', inDeck: false, title: 'SNOW GLOBE', icon: '❄️', text: 'Shake it up! Every single gift in the room is shuffled at random. Nobody keeps what they have.' },
  { id: 'timemachine', action: 'rewind', inDeck: false, title: 'TIME MACHINE', icon: '⏳', text: 'The last 3 exchanges of the night never happened. Hope you liked what you had before.' },
  { id: 'dictator', action: 'custom', inDeck: false, title: 'THE DICTATOR', icon: '👑', text: 'Pick any three players (you may include yourself) and hand out their three gifts however you like.' },
  { id: 'takeover', action: 'custom', inDeck: false, title: 'HOSTILE TAKEOVER', icon: '💼', text: 'Swap with anyone you like — then your victim must immediately swap with someone else of their choice.' },
];

export const SAMPLE_NAMES = ['Alex', 'Bella', 'Chen', 'Daniel', 'Eve', 'Farah', 'Gavin', 'Hui Min', 'Ivan', 'Jas', 'Kumar', 'Lina'];
