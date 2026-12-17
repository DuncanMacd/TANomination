/**
 * ============================================================================
 * TA NOMINATION — OWNER BOT CONFIGURATION TABLE
 * ============================================================================
 *
 * This file is the single source of truth for all AI bots.
 * As the owner, you can:
 *   1. Tune any bot's bidding, memory, leading, or play-style numbers below.
 *   2. Rename a bot by changing its `name` (human-name collision avoidance
 *      and lobby/title screens update automatically).
 *   3. Bench a bot temporarily by setting `enabled: false`.
 *   4. Add a brand-new bot by duplicating any entry in `BOT_TABLE` with a
 *      unique `id` and `name`. No other files need to be changed.
 * ============================================================================
 */

export type BidEvaluationModel = 'exact' | 'rough' | 'low-certainty';
export type ProbabilityAccuracy = 'exact' | 'rough';
export type VoidMemoryMode = 'all' | number;
export type TrumpLeadStyle = 'only-when-forced' | 'flexible' | 'tactical';
export type ShortSuitMode = 'none' | 'aggressive' | 'ruff-setup';
export type BustedPlayStyle = 'normal' | 'spoiler' | 'sensible-duck';
export type BidOffsetScaleMode = 'none' | 'standard' | 'tight-short-hands';
export type PreviousBidTriggerMode = 'any-deviation' | 'two-sided-count';

export interface AdaptiveBiddingConfig {
  /** If true, this bot shifts next round's bid based on prior round over/under-performance. */
  enabled: boolean;
  /** Starting bias on Round 1 (negative = starts cautious/low, positive = starts bold/high). */
  initialBias: number;
  /** Added to bias per trick of (tricksWon - bid) after each round. */
  stepPerTrickDiff: number;
  /** Multiplier applied when the bot hits its exact bid (drifts gently back toward 0). */
  exactHitDecay: number;
  /** Lowest allowed adaptive bias. */
  minBias: number;
  /** Highest allowed adaptive bias. */
  maxBias: number;
}

export interface PreviousBidReactionConfig {
  /**
   * 'any-deviation'  -> reacts as soon as 1+ previous bid is above/below expected average.
   * 'two-sided-count' -> reacts only once `minCount` prior bids are below (or above) expected average.
   */
  triggerMode: PreviousBidTriggerMode;
  /** Number of prior bids required on the same side of average (1 for Duncan, 2 for others). */
  minCount: number;
  /** Upward nudge sensitivity when prior bids are below average expected. */
  weightWhenLow: number;
  /** Downward nudge sensitivity when prior bids are above average expected. */
  weightWhenHigh: number;
  /** Maximum absolute bid adjustment on normal/long hands. */
  maxShift: number;
  /** Scales the adjustment cap down proportionally on short hands (`handSize * handSizeCapRatio`). */
  handSizeCapRatio: number;
  /** Minimum cap on 1-card final rounds so borderline cards can still respond cleanly. */
  minHandCap: number;
}

export interface BotBiddingConfig {
  /** Hand evaluation engine: 'exact' (hypergeometric), 'rough', or 'low-certainty'. */
  model: BidEvaluationModel;
  /** Static bid offset added before rounding (positive = bids higher, negative = bids lower). */
  baseOffset: number;
  /** How `baseOffset` scales down on shorter hands. */
  offsetScaleMode: BidOffsetScaleMode;
  /** Symmetric random variance (+/- jitter / 2) added to bid estimate for human feel. */
  jitter: number;
  /** Used by 'low-certainty' model: `Math.floor(certain + floorBias + prevAdj)`. */
  floorBias: number;
  /** When forced off a forbidden dealer bid, prefer shifting lower if true. */
  preferLowerOnDealerTie: boolean;
  /** Optional cap limiting bid to at most `ceil(base + max(0, prevAdj)) + upperCapOverBase`. */
  upperCapOverBase: number | null;
  /** Cross-round adaptive bidding settings (used by Duncan, or any bot you enable it on). */
  adaptive: AdaptiveBiddingConfig;
}

export interface BotMemoryConfig {
  /** 'exact' uses hypergeometric card-play odds; 'rough' uses linear estimates. */
  probabilityAccuracy: ProbabilityAccuracy;
  /** 'all' remembers every short-suited player; a number (e.g. 1 or 2) remembers only the last N players. */
  voidMemory: VoidMemoryMode;
}

export interface BotPlayConfig {
  /**
   * 'only-when-forced' -> never leads trumps if any non-trump card is available.
   * 'flexible'         -> leads whichever card best fits the hand/contract.
   * 'tactical'         -> leads high trumps to win or low trumps to pressure vulnerable opponents.
   */
  trumpLeadStyle: TrumpLeadStyle;
  /** For 'tactical' trump leads: minimum win probability to lead highest trump when needing tricks. */
  tacticalHighTrumpWinProb: number;
  /** For 'tactical' trump leads: maximum rank (2..14) for a low trump spoiler lead. */
  tacticalLowTrumpMaxRank: number;
  /**
   * 'none'       -> standard leading/discarding.
   * 'aggressive' -> actively short-suits a substantially shorter non-trump suit on leads & discards.
   * 'ruff-setup' -> when chasing tricks with no strong lead, leads/discards a short suit to create ruffs.
   */
  shortSuitMode: ShortSuitMode;
  /** For 'ruff-setup': lead a short suit if best non-trump win probability is below this threshold. */
  ruffSetupMaxLeadWinProb: number;
  /** For 'ruff-setup': never sacrifice a card higher than this rank (11 = Jack) to create a void. */
  ruffSetupMaxCardRank: number;
  /**
   * 'normal'        -> standard ducking when busted.
   * 'spoiler'       -> actively tries to bust opponents on their bid or steal tricks from those chasing.
   * 'sensible-duck' -> plays calmly and ducks cleanly without griefing when busted.
   */
  bustedPlayStyle: BustedPlayStyle;
  /** When winning a trick, spend the cheapest card whose win probability is within this margin of the best. */
  winHoldMargin: number;
}

export interface BotConfig {
  id: string;
  name: string;
  tagline: string;
  enabled: boolean;
  bidding: BotBiddingConfig;
  previousBidReaction: PreviousBidReactionConfig;
  memory: BotMemoryConfig;
  play: BotPlayConfig;
}

/**
 * Shared baseline card-strength weights used by the 'rough' and 'low-certainty'
 * bidding evaluators. Adjust gently (e.g. +/- 0.03 to 0.08) for global calibration.
 */
export const SHARED_BID_WEIGHTS = {
  rough: {
    sideAce: 0.86,
    sideGuardedKing: 0.56,
    sideBareKing: 0.3,
    sideGuardedQueen: 0.32,
    sideBareQueen: 0.13,
    sideGuardedJack: 0.14,
    trumpAce: 0.98,
    trumpKing: 0.84,
    trumpQueen: 0.66,
    trumpJack: 0.48,
    trumpNineTen: 0.34,
    trumpLow: 0.2,
    trumpLengthFloor: 0.46,
    voidShortageWeight: 0.9,
    singletonShortageWeight: 0.5,
  },
  lowCertainty: {
    trumpAce: 1.0,
    trumpKing: 0.92,
    trumpKingTwoCard: 0.9,
    trumpQueen: 0.74,
    trumpQueenTwoCard: 0.76,
    trumpJack: 0.54,
    trumpJackTwoCard: 0.58,
    trumpNinePlusTwoCard: 0.85,
    trumpFourthPlusLength: 0.58,
    trumpOtherLow: 0.04,
    sideAce: 0.94,
    sideGuardedKing: 0.64,
    sideBareKing: 0.28,
    sideDoubleGuardedQueen: 0.38,
    voidShortageWeight: 0.45,
    singletonShortageWeight: 0.18,
  },
} as const;

const ADAPTIVE_OFF: AdaptiveBiddingConfig = {
  enabled: false,
  initialBias: 0,
  stepPerTrickDiff: 0.32,
  exactHitDecay: 0.85,
  minBias: -1.05,
  maxBias: 1.15,
};

/**
 * ============================================================================
 * MASTER BOT ROSTER TABLE
 * ============================================================================
 * Edit values below to fine-tune any bot, rename a bot, or add new bots.
 */
export const BOT_TABLE: BotConfig[] = [
  {
    id: 'david',
    name: 'David',
    tagline: 'Exact probability · Full memory',
    enabled: true,
    bidding: {
      model: 'exact',
      baseOffset: 0.14,
      offsetScaleMode: 'standard',
      jitter: 0.26,
      floorBias: 0,
      preferLowerOnDealerTie: false,
      upperCapOverBase: null,
      adaptive: ADAPTIVE_OFF,
    },
    previousBidReaction: {
      triggerMode: 'two-sided-count',
      minCount: 2,
      weightWhenLow: 0.36,
      weightWhenHigh: 0.36,
      maxShift: 0.85,
      handSizeCapRatio: 0.24,
      minHandCap: 0.24,
    },
    memory: {
      probabilityAccuracy: 'exact',
      voidMemory: 'all',
    },
    play: {
      trumpLeadStyle: 'only-when-forced',
      tacticalHighTrumpWinProb: 0.72,
      tacticalLowTrumpMaxRank: 9,
      shortSuitMode: 'none',
      ruffSetupMaxLeadWinProb: 0.5,
      ruffSetupMaxCardRank: 11,
      bustedPlayStyle: 'normal',
      winHoldMargin: 0.12,
    },
  },
  {
    id: 'mark',
    name: 'Mark',
    tagline: 'Low bidder · Full memory',
    enabled: true,
    bidding: {
      model: 'low-certainty',
      baseOffset: 0.3,
      offsetScaleMode: 'standard',
      jitter: 0,
      floorBias: 0.22,
      preferLowerOnDealerTie: true,
      upperCapOverBase: null,
      adaptive: ADAPTIVE_OFF,
    },
    previousBidReaction: {
      triggerMode: 'two-sided-count',
      minCount: 2,
      weightWhenLow: 0.4,
      weightWhenHigh: 0.36,
      maxShift: 0.85,
      handSizeCapRatio: 0.24,
      minHandCap: 0.24,
    },
    memory: {
      probabilityAccuracy: 'rough',
      voidMemory: 'all',
    },
    play: {
      trumpLeadStyle: 'only-when-forced',
      tacticalHighTrumpWinProb: 0.72,
      tacticalLowTrumpMaxRank: 9,
      shortSuitMode: 'none',
      ruffSetupMaxLeadWinProb: 0.5,
      ruffSetupMaxCardRank: 11,
      bustedPlayStyle: 'normal',
      winHoldMargin: 0.12,
    },
  },
  {
    id: 'craig',
    name: 'Craig',
    tagline: 'High bidder · Short memory',
    enabled: true,
    bidding: {
      model: 'rough',
      baseOffset: 0.4,
      offsetScaleMode: 'tight-short-hands',
      jitter: 0.12,
      floorBias: 0,
      preferLowerOnDealerTie: false,
      upperCapOverBase: 1,
      adaptive: ADAPTIVE_OFF,
    },
    previousBidReaction: {
      triggerMode: 'two-sided-count',
      minCount: 2,
      weightWhenLow: 0.3,
      weightWhenHigh: 0.42,
      maxShift: 0.85,
      handSizeCapRatio: 0.24,
      minHandCap: 0.24,
    },
    memory: {
      probabilityAccuracy: 'rough',
      voidMemory: 1,
    },
    play: {
      trumpLeadStyle: 'only-when-forced',
      tacticalHighTrumpWinProb: 0.72,
      tacticalLowTrumpMaxRank: 9,
      shortSuitMode: 'ruff-setup',
      ruffSetupMaxLeadWinProb: 0.5,
      ruffSetupMaxCardRank: 11,
      bustedPlayStyle: 'normal',
      winHoldMargin: 0.12,
    },
  },
  {
    id: 'duncan',
    name: 'Duncan',
    tagline: 'Adaptive · Short-suits & trump leads',
    enabled: true,
    bidding: {
      model: 'rough',
      baseOffset: 0.4,
      offsetScaleMode: 'standard',
      jitter: 0.56,
      floorBias: 0,
      preferLowerOnDealerTie: false,
      upperCapOverBase: null,
      adaptive: {
        enabled: true,
        initialBias: -0.35,
        stepPerTrickDiff: 0.45,
        exactHitDecay: 0.85,
        minBias: -0.35,
        maxBias: 1.15,
      },
    },
    previousBidReaction: {
      triggerMode: 'any-deviation',
      minCount: 1,
      weightWhenLow: 0.4,
      weightWhenHigh: 0.4,
      maxShift: 0.85,
      handSizeCapRatio: 0.28,
      minHandCap: 0.26,
    },
    memory: {
      probabilityAccuracy: 'rough',
      voidMemory: 2,
    },
    play: {
      trumpLeadStyle: 'tactical',
      tacticalHighTrumpWinProb: 0.72,
      tacticalLowTrumpMaxRank: 9,
      shortSuitMode: 'aggressive',
      ruffSetupMaxLeadWinProb: 0.5,
      ruffSetupMaxCardRank: 11,
      bustedPlayStyle: 'normal',
      winHoldMargin: 0.12,
    },
  },
  {
    id: 'derek',
    name: 'Derek',
    tagline: 'Slightly high · Spoiler when busted',
    enabled: true,
    bidding: {
      model: 'rough',
      baseOffset: 0.42,
      offsetScaleMode: 'standard',
      jitter: 0.18,
      floorBias: 0,
      preferLowerOnDealerTie: false,
      upperCapOverBase: null,
      adaptive: ADAPTIVE_OFF,
    },
    previousBidReaction: {
      triggerMode: 'two-sided-count',
      minCount: 2,
      weightWhenLow: 0.38,
      weightWhenHigh: 0.38,
      maxShift: 0.85,
      handSizeCapRatio: 0.24,
      minHandCap: 0.24,
    },
    memory: {
      probabilityAccuracy: 'rough',
      voidMemory: 'all',
    },
    play: {
      trumpLeadStyle: 'flexible',
      tacticalHighTrumpWinProb: 0.72,
      tacticalLowTrumpMaxRank: 9,
      shortSuitMode: 'none',
      ruffSetupMaxLeadWinProb: 0.5,
      ruffSetupMaxCardRank: 11,
      bustedPlayStyle: 'spoiler',
      winHoldMargin: 0.12,
    },
  },
  {
    id: 'dean',
    name: 'Dean',
    tagline: 'Slightly low · Steady & sensible',
    enabled: true,
    bidding: {
      model: 'rough',
      baseOffset: -0.42,
      offsetScaleMode: 'standard',
      jitter: 0.18,
      floorBias: 0,
      preferLowerOnDealerTie: true,
      upperCapOverBase: null,
      adaptive: ADAPTIVE_OFF,
    },
    previousBidReaction: {
      triggerMode: 'two-sided-count',
      minCount: 2,
      weightWhenLow: 0.38,
      weightWhenHigh: 0.38,
      maxShift: 0.85,
      handSizeCapRatio: 0.24,
      minHandCap: 0.24,
    },
    memory: {
      probabilityAccuracy: 'rough',
      voidMemory: 'all',
    },
    play: {
      trumpLeadStyle: 'flexible',
      tacticalHighTrumpWinProb: 0.72,
      tacticalLowTrumpMaxRank: 9,
      shortSuitMode: 'none',
      ruffSetupMaxLeadWinProb: 0.5,
      ruffSetupMaxCardRank: 11,
      bustedPlayStyle: 'sensible-duck',
      winHoldMargin: 0.12,
    },
  },
];

/** Returns all currently enabled bots from the master roster table. */
export function getEnabledBots(): BotConfig[] {
  const active = BOT_TABLE.filter((b) => b.enabled);
  return active.length > 0 ? active : BOT_TABLE;
}

/** Resolves a bot's full configuration row by ID (falling back safely to the first enabled bot). */
export function getBotConfig(botId: string | null | undefined): BotConfig {
  if (botId) {
    const found = BOT_TABLE.find((b) => b.id === botId);
    if (found) return found;
  }
  return getEnabledBots()[0];
}
