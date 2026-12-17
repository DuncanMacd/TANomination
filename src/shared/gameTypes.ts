export type Suit = 'spades' | 'hearts' | 'clubs' | 'diamonds';

export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;

export interface Card {
  id: string;
  suit: Suit;
  rank: Rank;
}

export type PlayerCount = 3 | 4 | 5 | 6;

export type TrumpMode = 'TURNED_CARD' | 'ROTATING' | 'FIXED' | 'NONE';

export type GamePhase =
  | 'LOBBY'
  | 'BIDDING'
  | 'PLAYING'
  | 'TRICK_RESOLVE'
  | 'ROUND_SUMMARY'
  | 'GAME_OVER';

export interface RuleConfig {
  maxPlayers: PlayerCount;
  /** Starting cards per hand on Round 1; decreases by 1 each round down to 1. */
  handSize: number;
  trumpMode: TrumpMode;
  fixedTrumpSuit: Suit;
}

export interface TrickPlay {
  seatIndex: number;
  playerName: string;
  card: Card;
}

export interface CompletedTrick {
  trickNumber: number;
  plays: TrickPlay[];
  winnerSeatIndex: number;
  winnerName: string;
  winningCardId: string;
}

export interface RoundScoreRow {
  seatIndex: number;
  name: string;
  isBot: boolean;
  bid: number;
  tricksWon: number;
  madeBid: boolean;
  roundPoints: number;
  totalScore: number;
}

export interface RoundSummary {
  roundNumber: number;
  handSize: number;
  trumpSuit: Suit | null;
  dealerName: string;
  rows: RoundScoreRow[];
}

export type BotId = 'david' | 'mark' | 'craig' | 'duncan' | 'derek' | 'dean';

export interface BotProfile {
  id: BotId;
  name: string;
  tagline: string;
}

export const BOT_PROFILES: BotProfile[] = [
  { id: 'david', name: 'David', tagline: 'Exact probability · Full memory' },
  { id: 'mark', name: 'Mark', tagline: 'Low bidder · Full memory' },
  { id: 'craig', name: 'Craig', tagline: 'High bidder · Short memory' },
  { id: 'duncan', name: 'Duncan', tagline: 'Adaptive · Short-suits & trump leads' },
  { id: 'derek', name: 'Derek', tagline: 'Slightly high · Spoiler when busted' },
  { id: 'dean', name: 'Dean', tagline: 'Slightly low · Steady & sensible' },
];

export interface PublicSeat {
  seatIndex: number;
  name: string;
  isBot: boolean;
  botId: BotId | null;
  connected: boolean;
  isHost: boolean;
  cardCount: number;
  bid: number | null;
  tricksWon: number;
  totalScore: number;
  lastRoundPoints: number | null;
}

export interface RoomSnapshot {
  roomCode: string;
  phase: GamePhase;
  rules: RuleConfig;
  roundNumber: number;
  totalRounds: number;
  currentHandSize: number;
  dealerIndex: number;
  activeTurnIndex: number;
  mySeatIndex: number;
  isHost: boolean;
  trumpSuit: Suit | null;
  turnedTrumpCard: Card | null;
  undealtCount: number;
  currentTrick: TrickPlay[];
  ledSuit: Suit | null;
  trickNumber: number;
  trickWinnerSeatIndex: number | null;
  trickWinnerName: string | null;
  winningCardId: string | null;
  lastCompletedTrick: CompletedTrick | null;
  seats: PublicSeat[];
  myHand: Card[];
  legalCardIds: string[];
  forbiddenDealerBid: number | null;
  totalBidsSoFar: number;
  bidsSubmittedCount: number;
  roundHistory: RoundSummary[];
  latestRoundSummary: RoundSummary | null;
  winnerNames: string[];
}

export const SUIT_ORDER: Suit[] = ['spades', 'hearts', 'clubs', 'diamonds'];

export const SUIT_META: Record<
  Suit,
  { symbol: string; label: string; isRed: boolean }
> = {
  spades: { symbol: '♠', label: 'Spades', isRed: false },
  hearts: { symbol: '♥', label: 'Hearts', isRed: true },
  clubs: { symbol: '♣', label: 'Clubs', isRed: false },
  diamonds: { symbol: '♦', label: 'Diamonds', isRed: true },
};

export const RANK_LABELS: Record<Rank, string> = {
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
  10: '10',
  11: 'J',
  12: 'Q',
  13: 'K',
  14: 'A',
};

export const MIN_HAND_SIZE = 2;

/**
 * Maximum equal cards per player while leaving at least 1 card
 * from the 52-card deck to turn face-up as trumps.
 */
export function getMaxHandSize(playerCount: PlayerCount): number {
  return Math.floor(51 / playerCount);
}

/**
 * Sensible default hand size per player count (e.g., 10 for 3–5P instead of 17).
 */
export function getDefaultHandSize(playerCount: PlayerCount): number {
  if (playerCount === 6) return 8;
  return 10;
}

export const DEFAULT_RULES: RuleConfig = {
  maxPlayers: 4,
  handSize: 10,
  trumpMode: 'TURNED_CARD',
  fixedTrumpSuit: 'spades',
};

export interface RulePreset {
  id: string;
  label: string;
  description: string;
  rules: RuleConfig;
}

export const RULE_PRESETS: RulePreset[] = [
  {
    id: 'classic-4p',
    label: 'Classic 4P',
    description: '4 players · 10 → 1 cards · Turned trump',
    rules: {
      maxPlayers: 4,
      handSize: 10,
      trumpMode: 'TURNED_CARD',
      fixedTrumpSuit: 'spades',
    },
  },
  {
    id: 'quick-3p',
    label: '3-Player Parlor',
    description: '3 players · 10 → 1 cards · Turned trump',
    rules: {
      maxPlayers: 3,
      handSize: 10,
      trumpMode: 'TURNED_CARD',
      fixedTrumpSuit: 'spades',
    },
  },
  {
    id: 'full-6p',
    label: '6-Player Table',
    description: '6 players · 8 → 1 cards · Turned trump',
    rules: {
      maxPlayers: 6,
      handSize: 8,
      trumpMode: 'TURNED_CARD',
      fixedTrumpSuit: 'spades',
    },
  },
  {
    id: 'quick-sprint',
    label: 'Quick 5-Card',
    description: '4 players · 5 → 1 cards · Turned trump',
    rules: {
      maxPlayers: 4,
      handSize: 5,
      trumpMode: 'TURNED_CARD',
      fixedTrumpSuit: 'spades',
    },
  },
];
