import {
  SUIT_ORDER,
  type BotId,
  type Card,
  type PlayerCount,
  type Rank,
  type Suit,
  type TrickPlay,
} from './gameTypes.ts';
import { doesCardBeat, resolveTrickWinner } from './ruleEngine.ts';

export interface VoidObservation {
  seatIndex: number;
  suit: Suit;
  seq: number;
}

export interface BotSeatObservation {
  seatIndex: number;
  cardCount: number;
  bid: number | null;
  tricksWon: number;
}

export interface BotBidContext {
  botId: BotId;
  seatIndex: number;
  hand: Card[];
  trumpSuit: Suit | null;
  turnedTrumpCard: Card | null;
  handSize: number;
  playerCount: PlayerCount;
  forbiddenBid: number | null;
  previousBids: (number | null)[];
  /** Adaptive bidding bias carried across rounds (used by Duncan). */
  adaptiveBias: number;
}

export interface BotPlayContext {
  botId: BotId;
  seatIndex: number;
  hand: Card[];
  legalCardIds: string[];
  currentTrick: TrickPlay[];
  playedCardsThisRound: Card[];
  turnedTrumpCard: Card | null;
  trumpSuit: Suit | null;
  seats: BotSeatObservation[];
  voidEvents: VoidObservation[];
  handSize: number;
}

const ALL_RANKS: Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

/**
 * Exact hypergeometric probability that ZERO of `targetCount` specific cards
 * appear in a sample of `sampleSize` drawn without replacement from `populationSize`.
 */
export function probNoneInSample(
  populationSize: number,
  targetCount: number,
  sampleSize: number
): number {
  if (targetCount <= 0 || sampleSize <= 0) return 1;
  if (populationSize <= 0) return 1;
  if (sampleSize > populationSize - targetCount) return 0;

  let prob = 1;
  for (let i = 0; i < targetCount; i++) {
    prob *= (populationSize - sampleSize - i) / (populationSize - i);
  }
  return Math.max(0, Math.min(1, prob));
}

/**
 * Exact probability that AT LEAST ONE of `targetCount` cards appears in `sampleSize`.
 */
export function probAtLeastOneInSample(
  populationSize: number,
  targetCount: number,
  sampleSize: number
): number {
  return 1 - probNoneInSample(populationSize, targetCount, sampleSize);
}

/**
 * Builds the set of unseen cards (strictly non-cheating: only excludes the bot's own hand,
 * the face-up turned trump card, and cards already played in tricks this round).
 */
function getUnseenCards(
  hand: Card[],
  turnedTrumpCard: Card | null,
  playedCardsThisRound: Card[]
): Card[] {
  const knownIds = new Set<string>();
  for (const c of hand) knownIds.add(c.id);
  if (turnedTrumpCard) knownIds.add(turnedTrumpCard.id);
  for (const c of playedCardsThisRound) knownIds.add(c.id);

  const unseen: Card[] = [];
  for (const suit of SUIT_ORDER) {
    for (const rank of ALL_RANKS) {
      const id = `${suit}-${rank}`;
      if (!knownIds.has(id)) {
        unseen.push({ id, suit, rank });
      }
    }
  }
  return unseen;
}

/**
 * Returns the remembered void suits per seat based on each bot's memory model:
 * - David, Mark, Derek, Dean: remember ALL players who failed to follow suit.
 * - Duncan: remembers the last TWO players who became short-suited.
 * - Craig: remembers only the LAST player to become short-suited.
 */
export function getRememberedVoids(
  botId: BotId,
  voidEvents: VoidObservation[]
): Map<number, Set<Suit>> {
  const result = new Map<number, Set<Suit>>();
  if (voidEvents.length === 0) return result;

  const sorted = [...voidEvents].sort((a, b) => a.seq - b.seq);

  if (botId === 'craig' || botId === 'duncan') {
    const limit = botId === 'craig' ? 1 : 2;
    const recentPlayers: number[] = [];
    for (let i = sorted.length - 1; i >= 0; i--) {
      const seat = sorted[i].seatIndex;
      if (!recentPlayers.includes(seat)) {
        recentPlayers.push(seat);
        if (recentPlayers.length >= limit) break;
      }
    }
    const allowedSeats = new Set(recentPlayers);
    for (const ev of sorted) {
      if (allowedSeats.has(ev.seatIndex)) {
        if (!result.has(ev.seatIndex)) result.set(ev.seatIndex, new Set());
        result.get(ev.seatIndex)!.add(ev.suit);
      }
    }
    return result;
  }

  // David, Mark, Derek, Dean remember every player who failed to follow suit
  for (const ev of sorted) {
    if (!result.has(ev.seatIndex)) result.set(ev.seatIndex, new Set());
    result.get(ev.seatIndex)!.add(ev.suit);
  }
  return result;
}

function resolveForbiddenBid(
  rawEstimate: number,
  handSize: number,
  forbiddenBid: number | null,
  preferLower: boolean
): number {
  let bid = Math.max(0, Math.min(handSize, Math.round(rawEstimate)));
  if (forbiddenBid !== null && bid === forbiddenBid) {
    const goUp = preferLower ? false : rawEstimate >= forbiddenBid;
    if (goUp && bid + 1 <= handSize) {
      bid = bid + 1;
    } else if (!goUp && bid - 1 >= 0) {
      bid = bid - 1;
    } else if (bid + 1 <= handSize) {
      bid = bid + 1;
    } else if (bid - 1 >= 0) {
      bid = bid - 1;
    }
  }
  return bid;
}

/**
 * Exact hypergeometric probability of drawing EXACTLY `k` target cards
 * in a sample of `sampleSize` drawn without replacement from `populationSize`.
 */
function probExactlyKInSample(
  populationSize: number,
  targetCount: number,
  sampleSize: number,
  k: number
): number {
  if (k < 0 || k > targetCount || k > sampleSize) return 0;
  const nonTarget = populationSize - targetCount;
  const nonTargetNeeded = sampleSize - k;
  if (nonTargetNeeded > nonTarget) return 0;
  if (populationSize <= 0) return k === 0 ? 1 : 0;

  const logComb = (n: number, r: number): number => {
    if (r < 0 || r > n) return -Infinity;
    const m = Math.min(r, n - r);
    let acc = 0;
    for (let i = 1; i <= m; i++) {
      acc += Math.log(n - m + i) - Math.log(i);
    }
    return acc;
  };

  const logP =
    logComb(targetCount, k) +
    logComb(nonTarget, nonTargetNeeded) -
    logComb(populationSize, sampleSize);
  return Math.max(0, Math.min(1, Math.exp(logP)));
}

/**
 * Exact probability-based hand evaluation for David (zero cheating).
 * Evaluates every card in David's hand using exact hypergeometric probabilities:
 * - Exact odds that higher unseen cards in the same suit were dealt to opponents
 * - Exact odds that an opponent is void/short in a side suit and holds a trump to ruff
 * - Multi-round suit establishment (guarded Kings, A-K, A-Q-x, length winners)
 * - Trump honors, trump length control, and ruffing power from short side suits
 * - Competition scaling across 3 to 6 players
 */
function evaluateExactBidForDavid(ctx: BotBidContext): number {
  const { hand, trumpSuit, turnedTrumpCard, handSize, playerCount } = ctx;
  const unseen = getUnseenCards(hand, turnedTrumpCard, []);
  const population = unseen.length;
  const opponentsCount = playerCount - 1;
  const dealtToOthers = opponentsCount * handSize;
  const pCardDealt = dealtToOthers / Math.max(1, population);

  // Exact single-card probability for the dramatic 1-card final round
  if (handSize === 1 && hand.length === 1) {
    const card = hand[0];
    const unseenTrumps = trumpSuit
      ? unseen.filter((c) => c.suit === trumpSuit)
      : [];
    const isTrump = trumpSuit !== null && card.suit === trumpSuit;

    if (isTrump) {
      const higherUnseenTrumps = unseenTrumps.filter((c) => c.rank > card.rank).length;
      return probNoneInSample(population, higherUnseenTrumps, opponentsCount);
    }

    // Non-trump on a 1-card round: any opponent holding a trump beats us automatically,
    // and we can only win if we lead (or follow the led suit) and no higher card of our suit is dealt.
    const higherSameSuit = unseen.filter(
      (c) => c.suit === card.suit && c.rank > card.rank
    ).length;
    const pBeatAllIfOurSuitLed = probNoneInSample(
      population,
      unseenTrumps.length + higherSameSuit,
      opponentsCount
    );
    // Approximate chance our suit is led (100% if we lead; otherwise small chance leader holds same suit)
    const isFirstBidder = ctx.previousBids.every((b) => b === null);
    const pOurSuitActive = isFirstBidder
      ? 1
      : probAtLeastOneInSample(
          population,
          unseen.filter((c) => c.suit === card.suit).length,
          1
        );
    return pBeatAllIfOurSuitLed * pOurSuitActive;
  }

  // Player-count pressure: 2 opponents (3P) gives cards noticeably more breathing room than 5 opponents (6P)
  const sideCompetition = Math.pow(3 / opponentsCount, 0.55);
  const trumpCompetition = Math.pow(3 / opponentsCount, 0.35);

  const unseenTrumps = trumpSuit
    ? unseen.filter((c) => c.suit === trumpSuit)
    : [];
  const expTotalOppTrumps = unseenTrumps.length * pCardDealt;
  const expAvgOppTrumps = expTotalOppTrumps / Math.max(1, opponentsCount);
  const pOneOppHasTrump = trumpSuit
    ? probAtLeastOneInSample(population, unseenTrumps.length, handSize)
    : 0;

  let expectedTricks = 0;

  // 1. Evaluate side-suit cards (and collect ruffing potential for trumps)
  let totalRuffChances = 0;

  for (const suit of SUIT_ORDER) {
    if (suit === trumpSuit) continue;
    const mySuitCards = hand
      .filter((c) => c.suit === suit)
      .sort((a, b) => b.rank - a.rank);
    const myCount = mySuitCards.length;
    const unseenInSuit = unseen.filter((c) => c.suit === suit);
    const unseenCount = unseenInSuit.length;

    // Track short-suit ruffing opportunities (when trumps exist)
    if (trumpSuit) {
      const suitActivity = Math.min(1, (unseenCount * pCardDealt) / Math.max(1.6, opponentsCount));
      if (myCount === 0 && handSize >= 3) {
        totalRuffChances += 1.15 * suitActivity * trumpCompetition;
      } else if (myCount === 1 && handSize >= 5) {
        totalRuffChances += 0.72 * suitActivity * trumpCompetition;
      } else if (myCount === 2 && handSize >= 8 && playerCount <= 4) {
        totalRuffChances += 0.25 * suitActivity * trumpCompetition;
      }
    }

    if (myCount === 0) continue;

    // Exact probability a single opponent holds 0, <=1, or <=2 cards of this suit
    const pOpp0 = probNoneInSample(population, unseenCount, handSize);
    const pOpp1 = probExactlyKInSample(population, unseenCount, handSize, 1);
    const pOpp2 = probExactlyKInSample(population, unseenCount, handSize, 2);

    // Probability NO opponent is void & ruffs on trick 1, 2, or 3 of this suit
    const pSafeR1 = trumpSuit
      ? Math.pow(1 - pOpp0 * pOneOppHasTrump * 0.76, opponentsCount)
      : 1;
    const pSafeR2 = trumpSuit
      ? Math.pow(1 - Math.min(1, pOpp0 + pOpp1) * pOneOppHasTrump * 0.68, opponentsCount)
      : 1;
    const pSafeR3 = trumpSuit
      ? Math.pow(1 - Math.min(1, pOpp0 + pOpp1 + pOpp2) * pOneOppHasTrump * 0.62, opponentsCount)
      : 1;

    const expOppCardsInSuit = unseenCount * pCardDealt;
    const suitFollowReach = (roundIdx: number): number => {
      if (roundIdx === 0) return 1;
      const needed = roundIdx * opponentsCount * 0.75;
      return Math.min(1, expOppCardsInSuit / Math.max(0.9, needed));
    };

    for (let idx = 0; idx < mySuitCards.length; idx++) {
      const card = mySuitCards[idx];
      const higherUnseen = unseenInSuit.filter((c) => c.rank > card.rank).length;
      const pNoHigherDealt = probNoneInSample(population, higherUnseen, dealtToOthers);
      const expHigherDealt = higherUnseen * pCardDealt;

      const pSafe = idx === 0 ? pSafeR1 : idx === 1 ? pSafeR2 : pSafeR3;
      const reach = suitFollowReach(idx);

      let rawWinProb = 0;

      if (higherUnseen === 0) {
        rawWinProb = idx === 0 ? 0.94 : idx === 1 ? 0.86 : 0.72;
      } else {
        const guardsBehind = myCount - 1 - idx;
        const canWaitOutHigher = guardsBehind >= Math.max(1, Math.round(expHigherDealt));

        if (higherUnseen === 1) {
          const waitProb = (canWaitOutHigher ? 0.6 : guardsBehind >= 1 ? 0.42 : 0.16) * sideCompetition;
          rawWinProb = pNoHigherDealt * 0.92 + (1 - pNoHigherDealt) * Math.min(0.78, waitProb);
        } else if (higherUnseen === 2) {
          const pAtMostOneHigher =
            pNoHigherDealt + probExactlyKInSample(population, 2, dealtToOthers, 1);
          const guardedVal = (guardsBehind >= 2 ? 0.46 : guardsBehind === 1 ? 0.24 : 0.06) * sideCompetition;
          rawWinProb =
            pNoHigherDealt * 0.88 +
            Math.max(0, pAtMostOneHigher - pNoHigherDealt) *
              Math.min(0.68, (guardsBehind >= 1 ? 0.48 : 0.14) * sideCompetition) +
            (1 - pAtMostOneHigher) * Math.min(0.6, guardedVal);
        } else if (higherUnseen === 3) {
          const guardedVal = (guardsBehind >= 2 ? 0.24 : guardsBehind === 1 ? 0.1 : 0.02) * sideCompetition;
          rawWinProb = pNoHigherDealt * 0.82 + (1 - pNoHigherDealt) * Math.min(0.4, guardedVal);
        } else if (!trumpSuit && idx >= 3 && myCount >= 5) {
          rawWinProb = 0.48 * sideCompetition;
        } else if (card.rank >= 10 && guardsBehind >= 2) {
          rawWinProb = 0.08 * sideCompetition;
        }
      }

      expectedTricks += Math.min(0.95, rawWinProb) * pSafe * reach;
    }
  }

  // 2. Evaluate trump suit cards (rank dominance + length control + ruffing tricks)
  if (trumpSuit) {
    const myTrumps = hand
      .filter((c) => c.suit === trumpSuit)
      .sort((a, b) => b.rank - a.rank);

    let trumpTricks = 0;
    let remainingRuffs = totalRuffChances;

    for (let idx = 0; idx < myTrumps.length; idx++) {
      const card = myTrumps[idx];
      const higherUnseen = unseenTrumps.filter((c) => c.rank > card.rank).length;
      const pNoHigherDealt = probNoneInSample(population, higherUnseen, dealtToOthers);
      const expHigherDealt = higherUnseen * pCardDealt;

      let rankProb = 0;
      if (higherUnseen === 0) {
        rankProb = 0.99;
      } else {
        const effectiveHigher = Math.max(0, expHigherDealt - idx * 0.55);
        const fallThrough = Math.max(0, 0.8 * trumpCompetition - effectiveHigher * 0.22);
        rankProb = pNoHigherDealt * 0.96 + (1 - pNoHigherDealt) * Math.min(0.85, fallThrough);
      }

      const lengthProb =
        myTrumps.length > expAvgOppTrumps + 0.45 && idx >= Math.floor(expAvgOppTrumps)
          ? Math.min(0.84, (0.48 + (myTrumps.length - expAvgOppTrumps) * 0.18) * trumpCompetition)
          : 0;

      let ruffProb = 0;
      if (remainingRuffs > 0.15) {
        const useRuff = Math.min(1, remainingRuffs);
        remainingRuffs -= useRuff * 0.9;
        const overRuffDiscount = Math.max(0.45, 1 - expHigherDealt * 0.09);
        ruffProb = useRuff * 0.62 * overRuffDiscount;
      }

      const combined = Math.min(
        0.99,
        Math.max(rankProb, lengthProb, ruffProb, rankProb * 0.6 + ruffProb * 0.42)
      );
      trumpTricks += combined;
    }

    expectedTricks += Math.min(myTrumps.length, trumpTricks);
  }

  return Math.max(0, Math.min(handSize, expectedTricks));
}

/**
 * Rough probability hand evaluation used by Craig, Duncan, Derek, and Dean.
 * Calibrated around the true `handSize / playerCount` average across 3–6 players
 * before each bot's personality offset is applied.
 */
function evaluateRoughBidBase(ctx: BotBidContext): number {
  const { hand, trumpSuit, handSize, playerCount } = ctx;
  const opponentsCount = playerCount - 1;
  const roughDealtRatio = Math.min(
    1,
    (opponentsCount * handSize) / Math.max(1, 52 - handSize)
  );
  const strengthBoost = 1 + (1 - roughDealtRatio) * 0.36;
  const playerScale = Math.pow(4 / playerCount, 0.82);

  let est = 0;
  const trumps = trumpSuit
    ? hand.filter((c) => c.suit === trumpSuit).sort((a, b) => b.rank - a.rank)
    : [];

  let sideShortage = 0;
  for (const suit of SUIT_ORDER) {
    if (suit === trumpSuit) continue;
    const suitCards = hand
      .filter((c) => c.suit === suit)
      .sort((a, b) => b.rank - a.rank);

    if (trumpSuit) {
      if (suitCards.length === 0 && handSize >= 3) sideShortage += 0.9;
      else if (suitCards.length === 1 && handSize >= 5) sideShortage += 0.5;
    }

    for (let idx = 0; idx < suitCards.length; idx++) {
      const card = suitCards[idx];
      const guarded = suitCards.length >= idx + 2;
      if (card.rank === 14) est += 0.86 * Math.pow(4 / playerCount, 0.45);
      else if (card.rank === 13) est += (guarded ? 0.56 : 0.3) * strengthBoost * playerScale;
      else if (card.rank === 12) est += (guarded ? 0.32 : 0.13) * strengthBoost * playerScale;
      else if (card.rank === 11 && guarded) est += 0.14 * strengthBoost * playerScale;
    }
  }

  if (trumpSuit) {
    let trumpCredit = 0;
    for (let idx = 0; idx < trumps.length; idx++) {
      const card = trumps[idx];
      let val = 0;
      if (card.rank === 14) val = 0.98;
      else if (card.rank === 13) val = 0.84 * Math.min(1.1, strengthBoost) * Math.pow(4 / playerCount, 0.3);
      else if (card.rank === 12) val = 0.66 * Math.min(1.12, strengthBoost) * Math.pow(4 / playerCount, 0.45);
      else if (card.rank === 11) val = 0.48 * Math.min(1.14, strengthBoost) * Math.pow(4 / playerCount, 0.55);
      else if (card.rank >= 9) val = 0.34 * Math.min(1.15, strengthBoost) * playerScale;
      else val = 0.2 * Math.min(1.15, strengthBoost) * playerScale;

      if (idx >= 2 && trumps.length >= 3) {
        val = Math.max(val, 0.46 * playerScale);
      }
      if (sideShortage > 0.25 && val < 0.65) {
        const bonus = Math.min(0.3, sideShortage * 0.3) * Math.pow(4 / playerCount, 0.4);
        val = Math.min(0.8, val + bonus);
        sideShortage = Math.max(0, sideShortage - 0.75);
      }
      trumpCredit += Math.min(0.98, val);
    }
    est += Math.min(trumps.length, trumpCredit);
  }

  return Math.max(0, Math.min(handSize, est));
}

/**
 * Mark's specialized conservative low bidder:
 * - Bids 1 for Ace of trumps, and with Ace + 9 of trumps still only bids 1
 *   (unless only 2 cards were dealt).
 * - Counts solid winners (high trumps, trump length, side Aces, guarded Kings)
 *   conservatively so he reliably bids low without blindly bidding 0 on strong hands.
 */
function evaluateMarkLowBid(ctx: BotBidContext): number {
  const { hand, trumpSuit, handSize, playerCount } = ctx;
  const playerScale = Math.pow(4 / playerCount, 0.45);
  let certain = 0;

  for (const suit of SUIT_ORDER) {
    const suitCards = hand
      .filter((c) => c.suit === suit)
      .sort((a, b) => b.rank - a.rank);

    const isTrump = trumpSuit !== null && suit === trumpSuit;

    for (let idx = 0; idx < suitCards.length; idx++) {
      const card = suitCards[idx];
      if (isTrump) {
        if (card.rank === 14) {
          certain += 1.0;
        } else if (card.rank === 13) {
          certain += handSize <= 2 ? 0.9 : 0.84 * Math.min(1.05, playerScale);
        } else if (card.rank === 12) {
          certain += handSize <= 2 ? 0.76 : 0.58 * playerScale;
        } else if (card.rank === 11) {
          certain += handSize <= 2 ? 0.58 : 0.36 * playerScale;
        } else if (handSize <= 2 && card.rank >= 9) {
          // Explicit rule: with Ace & 9 of trumps on a 2-card deal, Mark can count the 9 too
          certain += 0.85;
        } else if (idx >= 3 && suitCards.length >= 4) {
          // Only counts extra low trumps when holding 4+ trumps
          certain += 0.32 * playerScale;
        } else {
          // On normal hands, Mark refuses to count medium/low trumps like a 9
          certain += 0.04;
        }
      } else {
        const guarded = suitCards.length >= idx + 2;
        if (card.rank === 14) {
          certain += 0.86 * Math.min(1.05, playerScale);
        } else if (card.rank === 13 && guarded) {
          certain += 0.48 * playerScale;
        } else if (card.rank === 13) {
          certain += 0.22 * playerScale;
        } else if (card.rank === 12 && suitCards.length >= idx + 3) {
          certain += 0.22 * playerScale;
        }
      }
    }
  }

  return Math.max(0, certain);
}

/**
 * Computes how previous bids in the current round influence a bot's bid:
 * - Duncan reacts whenever previous bids are below or above the expected average.
 * - All other bots react once at least two previous bids are below average expected
 *   (nudging higher) or at least two previous bids are above average expected (nudging lower).
 */
export function calculatePreviousBidAdjustment(
  botId: BotId,
  previousBids: (number | null)[],
  handSize: number,
  playerCount: PlayerCount,
  baseEstimate: number
): number {
  const submitted = previousBids.filter((b): b is number => b !== null);
  if (submitted.length === 0 || handSize <= 0) return 0;

  const avgExpectedPerPlayer = handSize / playerCount;
  const expectedTotalSoFar = submitted.length * avgExpectedPerPlayer;
  const bidsSoFar = submitted.reduce((sum, b) => sum + b, 0);
  // Positive => prior bids are below expected (more unclaimed tricks -> nudge UP)
  // Negative => prior bids are above expected (stiffer competition -> nudge DOWN)
  const deviation = expectedTotalSoFar - bidsSoFar;
  if (Math.abs(deviation) < 1e-6) return 0;

  const remainingBidders = Math.max(1, playerCount - submitted.length);

  if (botId === 'duncan') {
    const rawShift = (deviation / remainingBidders) * 0.52;
    const cap = Math.min(1.05, Math.max(0.26, handSize * 0.28));
    let adj = Math.max(-cap, Math.min(cap, rawShift));
    if (handSize === 1 && baseEstimate <= 0.08 && adj > 0) adj = 0;
    return adj;
  }

  const belowCount = submitted.filter((b) => b < avgExpectedPerPlayer - 1e-6).length;
  const aboveCount = submitted.filter((b) => b > avgExpectedPerPlayer + 1e-6).length;

  const triggerUp = belowCount >= 2 && deviation > 0;
  const triggerDown = aboveCount >= 2 && deviation < 0;
  if (!triggerUp && !triggerDown) {
    return 0;
  }

  let weight = 0.38;
  if (botId === 'mark') {
    weight = triggerDown ? 0.36 : 0.24;
  } else if (botId === 'craig') {
    weight = triggerDown ? 0.42 : 0.3;
  } else if (botId === 'david') {
    weight = 0.36;
  }

  const rawShift = (deviation / remainingBidders) * weight;
  const cap = Math.min(0.85, Math.max(0.24, handSize * 0.24));
  let adj = Math.max(-cap, Math.min(cap, rawShift));
  if (handSize === 1 && baseEstimate <= 0.08 && adj > 0) adj = 0;
  return adj;
}

export function choosePersonalityBotBid(ctx: BotBidContext): number {
  const { botId, handSize, playerCount, forbiddenBid, adaptiveBias, previousBids } = ctx;

  if (botId === 'david') {
    const exact = evaluateExactBidForDavid(ctx);
    const prevAdj = calculatePreviousBidAdjustment(botId, previousBids, handSize, playerCount, exact);
    const adjusted = Math.max(0, Math.min(handSize, exact + prevAdj));
    return resolveForbiddenBid(adjusted, handSize, forbiddenBid, false);
  }

  if (botId === 'mark') {
    const certain = evaluateMarkLowBid(ctx);
    const prevAdj = calculatePreviousBidAdjustment(botId, previousBids, handSize, playerCount, certain);
    const lowEst = Math.max(0, Math.min(handSize, Math.floor(certain + 0.16 + prevAdj)));
    return resolveForbiddenBid(lowEst, handSize, forbiddenBid, true);
  }

  const base = evaluateRoughBidBase(ctx);
  const prevAdj = calculatePreviousBidAdjustment(botId, previousBids, handSize, playerCount, base);
  // Scale personality offsets gently for very short hands (e.g., 2-card deals)
  const avgTricks = handSize / playerCount;
  const offsetScale = Math.min(1, Math.max(0.35, avgTricks / 2.2));

  if (botId === 'craig') {
    // Always bids a bit high, but not ridiculously so, adjusted when 2+ prior bids skew above/below average
    const trickScale = Math.min(1, Math.max(0.16, avgTricks / 2.2));
    const optimism = (0.34 + Math.random() * 0.12) * trickScale;
    const raw = Math.max(0, Math.min(handSize, base + optimism + prevAdj));
    const upperCap = Math.min(handSize, Math.ceil(base + Math.max(0, prevAdj)) + 1);
    const capped = Math.min(upperCap, raw);
    return resolveForbiddenBid(capped, handSize, forbiddenBid, false);
  }

  if (botId === 'duncan') {
    // Starts low, adapts across rounds, and reacts to any prior bid deviation in the current round
    const est = Math.max(
      0,
      Math.min(handSize, base + adaptiveBias * offsetScale + prevAdj + (Math.random() - 0.5) * 0.22)
    );
    return resolveForbiddenBid(est, handSize, forbiddenBid, adaptiveBias + prevAdj < 0);
  }

  if (botId === 'derek') {
    // Bids a little high
    const est = Math.max(
      0,
      Math.min(handSize, base + 0.42 * offsetScale + prevAdj + (Math.random() - 0.5) * 0.18)
    );
    return resolveForbiddenBid(est, handSize, forbiddenBid, false);
  }

  // Dean: bids a little low
  const est = Math.max(
    0,
    Math.min(handSize, base - 0.42 * offsetScale + prevAdj + (Math.random() - 0.5) * 0.18)
  );
  return resolveForbiddenBid(est, handSize, forbiddenBid, true);
}

/**
 * Updates Duncan's adaptive bidding bias after a completed round.
 * e.g., if Duncan bid 2 and won 4, his bias increases for the next round.
 */
export function updateDuncanBias(
  currentBias: number,
  bid: number,
  tricksWon: number
): number {
  const diff = tricksWon - bid;
  if (diff === 0) {
    // Gentle drift slightly toward neutral when accurate
    return currentBias * 0.85;
  }
  const next = currentBias + diff * 0.32;
  return Math.max(-1.05, Math.min(1.15, next));
}

/**
 * Computes the probability that a card played right now will hold up as the trick winner
 * against all remaining players yet to act in this trick, without cheating.
 */
function estimateTrickWinProbability(
  candidate: Card,
  ctx: BotPlayContext,
  rememberedVoids: Map<number, Set<Suit>>,
  useExactMath: boolean
): number {
  const { currentTrick, trumpSuit, seats, seatIndex, hand, turnedTrumpCard, playedCardsThisRound } =
    ctx;

  const isLeading = currentTrick.length === 0;
  const ledSuit = isLeading ? candidate.suit : currentTrick[0].card.suit;

  // If following, first check if candidate even beats the current winning play
  if (!isLeading) {
    const currWinner = resolveTrickWinner(currentTrick, trumpSuit);
    if (!doesCardBeat(candidate, currWinner.card, ledSuit, trumpSuit)) {
      return 0;
    }
  }

  // Determine which seats still have to play after us in this trick
  const alreadyPlayed = new Set(currentTrick.map((p) => p.seatIndex));
  alreadyPlayed.add(seatIndex);
  const remainingOpponents = seats.filter((s) => !alreadyPlayed.has(s.seatIndex));
  if (remainingOpponents.length === 0) {
    return 1; // Last to play and currently winning!
  }

  const unseen = getUnseenCards(hand, turnedTrumpCard, playedCardsThisRound);
  const population = unseen.length;
  if (population === 0) return 1;

  const candidateIsTrump = trumpSuit !== null && candidate.suit === trumpSuit;
  const higherSameSuit = unseen.filter(
    (c) => c.suit === candidate.suit && c.rank > candidate.rank
  ).length;
  const unseenTrumps = trumpSuit
    ? unseen.filter((c) => c.suit === trumpSuit).length
    : 0;
  const unseenLedSuit = unseen.filter((c) => c.suit === ledSuit).length;

  let probAllLose = 1;

  for (const opp of remainingOpponents) {
    const oppCards = opp.cardCount;
    const oppVoids = rememberedVoids.get(opp.seatIndex);
    const knownVoidInLed = oppVoids?.has(ledSuit) ?? false;
    const knownVoidInTrump = trumpSuit ? oppVoids?.has(trumpSuit) ?? false : true;

    let pOppBeats = 0;

    if (candidateIsTrump) {
      if (!knownVoidInTrump && higherSameSuit > 0) {
        pOppBeats = useExactMath
          ? probAtLeastOneInSample(population, higherSameSuit, oppCards)
          : Math.min(0.95, (higherSameSuit * oppCards) / Math.max(1, population));
      }
    } else {
      // Candidate is ledSuit (non-trump)
      if (knownVoidInLed) {
        // Opponent cannot follow suit: can beat us only if they hold a trump
        if (trumpSuit && !knownVoidInTrump && unseenTrumps > 0) {
          pOppBeats = useExactMath
            ? probAtLeastOneInSample(population, unseenTrumps, oppCards)
            : Math.min(0.9, (unseenTrumps * oppCards) / Math.max(1, population));
        }
      } else {
        // Opponent might follow with a higher led-suit card, OR be secretly void in ledSuit and trump
        const pHasHigherLed =
          higherSameSuit > 0
            ? useExactMath
              ? probAtLeastOneInSample(population, higherSameSuit, oppCards)
              : Math.min(0.95, (higherSameSuit * oppCards) / Math.max(1, population))
            : 0;

        let pSecretRuff = 0;
        if (trumpSuit && !knownVoidInTrump && unseenTrumps > 0) {
          const pVoid = useExactMath
            ? probNoneInSample(population, unseenLedSuit, oppCards)
            : Math.max(0, 1 - (unseenLedSuit * oppCards) / Math.max(1, population));
          const pHasTrump = useExactMath
            ? probAtLeastOneInSample(population, unseenTrumps, oppCards)
            : Math.min(0.9, (unseenTrumps * oppCards) / Math.max(1, population));
          pSecretRuff = pVoid * pHasTrump;
        }

        pOppBeats = Math.min(0.98, pHasHigherLed + (1 - pHasHigherLed) * pSecretRuff);
      }
    }

    probAllLose *= 1 - pOppBeats;
  }

  return Math.max(0, Math.min(1, probAllLose));
}

/**
 * Identifies a non-trump suit that Duncan should try to short-suit himself in
 * when he holds substantially fewer cards in that suit than in his other suits.
 */
function findShortSuitTargetForDuncan(hand: Card[], trumpSuit: Suit | null): Suit | null {
  const myTrumps = trumpSuit ? hand.filter((c) => c.suit === trumpSuit).length : 0;
  if (myTrumps === 0) return null; // Short-suiting only helps if you hold trumps

  const sideCounts: Array<{ suit: Suit; count: number; maxRank: number }> = [];
  for (const s of SUIT_ORDER) {
    if (s === trumpSuit) continue;
    const cards = hand.filter((c) => c.suit === s);
    if (cards.length > 0) {
      sideCounts.push({
        suit: s,
        count: cards.length,
        maxRank: Math.max(...cards.map((c) => c.rank)),
      });
    }
  }

  if (sideCounts.length < 2) return null;
  sideCounts.sort((a, b) => a.count - b.count);

  const shortest = sideCounts[0];
  const longest = sideCounts[sideCounts.length - 1];

  // Substantially fewer cards than other suits (e.g. 1 vs 3+, or 2 vs 4+)
  if (shortest.count <= 2 && longest.count - shortest.count >= 2) {
    return shortest.suit;
  }
  return null;
}

/**
 * Checks if any opponent is on a delicate contract (e.g., met their bid or bid 0
 * or still tightly chasing their bid) where a trump lead or spoiler card can cause trouble.
 */
function findVulnerableOpponents(
  seats: BotSeatObservation[],
  mySeatIndex: number
): {
  atTargetOrZero: BotSeatObservation[];
  needingTricks: BotSeatObservation[];
} {
  const atTargetOrZero: BotSeatObservation[] = [];
  const needingTricks: BotSeatObservation[] = [];

  for (const s of seats) {
    if (s.seatIndex === mySeatIndex || s.bid === null) continue;
    if (s.tricksWon === s.bid) {
      atTargetOrZero.push(s);
    } else if (s.tricksWon < s.bid && s.tricksWon + s.cardCount >= s.bid) {
      needingTricks.push(s);
    }
  }
  return { atTargetOrZero, needingTricks };
}

export function choosePersonalityBotCard(ctx: BotPlayContext): Card {
  const {
    botId,
    seatIndex,
    hand,
    legalCardIds,
    currentTrick,
    trumpSuit,
    seats,
    voidEvents,
  } = ctx;

  const legalCards = hand.filter((c) => legalCardIds.includes(c.id));
  if (legalCards.length <= 1) {
    return legalCards[0] ?? hand[0];
  }

  const mySeat = seats.find((s) => s.seatIndex === seatIndex);
  const bid = mySeat?.bid ?? 0;
  const tricksWon = mySeat?.tricksWon ?? 0;
  const remainingTricks = hand.length;

  const needTricks = tricksWon < bid;
  const isBusted = tricksWon > bid || tricksWon + remainingTricks < bid;
  const useExactMath = botId === 'david';
  const rememberedVoids = getRememberedVoids(botId, voidEvents);

  const isLeading = currentTrick.length === 0;

  // =========================================================================
  // 1. LEADING A TRICK
  // =========================================================================
  if (isLeading) {
    const nonTrumps = trumpSuit
      ? legalCards.filter((c) => c.suit !== trumpSuit)
      : legalCards;
    const trumps = trumpSuit
      ? legalCards.filter((c) => c.suit === trumpSuit)
      : [];

    // David, Mark, and Craig ONLY lead trumps when no other cards are available
    const strictNoTrumpLead = botId === 'david' || botId === 'mark' || botId === 'craig';
    const leadPool = strictNoTrumpLead && nonTrumps.length > 0 ? nonTrumps : legalCards;

    // --- DUNCAN's special leading rules ---
    if (botId === 'duncan') {
      // 1) Lead high trump if good chance of winning the trick (and we still need tricks)
      if (needTricks && trumps.length > 0) {
        const bestTrump = [...trumps].sort((a, b) => b.rank - a.rank)[0];
        const winProb = estimateTrickWinProbability(bestTrump, ctx, rememberedVoids, false);
        if (winProb >= 0.72) {
          return bestTrump;
        }
      }

      // 2) Lead low trump if there is a chance to cause problems for another player
      const { atTargetOrZero, needingTricks } = findVulnerableOpponents(seats, seatIndex);
      if (
        trumps.length > 0 &&
        (!needTricks || trumps.length >= 2) &&
        (atTargetOrZero.length > 0 || (needingTricks.length > 0 && trumps.length >= 2))
      ) {
        const lowTrump = [...trumps].sort((a, b) => a.rank - b.rank)[0];
        if (lowTrump.rank <= 9) {
          return lowTrump;
        }
      }

      // 3) Attempt to short-suit himself if holding substantially fewer cards of one non-trump suit
      const shortSuit = findShortSuitTargetForDuncan(hand, trumpSuit);
      if (shortSuit) {
        const shortCards = nonTrumps.filter((c) => c.suit === shortSuit);
        if (shortCards.length > 0) {
          return [...shortCards].sort((a, b) => a.rank - b.rank)[0];
        }
      }
    }

    // --- DEREK's spoiler leading when busted ---
    if (botId === 'derek' && isBusted) {
      const { atTargetOrZero, needingTricks } = findVulnerableOpponents(seats, seatIndex);
      if (atTargetOrZero.length > 0) {
        // Force an unwanted trick onto an opponent sitting right on their bid:
        // lead our lowest card in a suit that target opponent is NOT known to be void in
        const scoredSpoiler = leadPool.map((card) => {
          const targetNotVoid = atTargetOrZero.some(
            (opp) => !(rememberedVoids.get(opp.seatIndex)?.has(card.suit) ?? false)
          );
          const winProb = estimateTrickWinProbability(card, ctx, rememberedVoids, false);
          // Prefer low winProb (so we lose the trick to them) + suit they must follow
          return {
            card,
            score: (targetNotVoid ? 1.0 : 0) + (1 - winProb) * 1.4 - card.rank * 0.02,
          };
        });
        scoredSpoiler.sort((a, b) => b.score - a.score);
        return scoredSpoiler[0].card;
      }
      if (needingTricks.length > 0) {
        // Steal a trick away from someone who still needs tricks
        const scoredSteal = leadPool.map((card) => ({
          card,
          score: estimateTrickWinProbability(card, ctx, rememberedVoids, false),
        }));
        scoredSteal.sort((a, b) => b.score - a.score);
        return scoredSteal[0].card;
      }
    }

    // --- Standard probability-driven leading (exact for David, rough for Mark/Craig/Duncan/Derek/Dean) ---
    const scored = leadPool.map((card) => {
      const winProb = estimateTrickWinProbability(card, ctx, rememberedVoids, useExactMath);
      return { card, winProb };
    });

    if (needTricks) {
      // Pick the card with the highest chance of winning
      scored.sort((a, b) => {
        if (Math.abs(b.winProb - a.winProb) > 0.04) return b.winProb - a.winProb;
        return b.card.rank - a.card.rank;
      });

      // Craig chases his slightly high bid smartly: if he has no strong non-trump winner to cash
      // and holds trumps, lead a low card from a short non-trump suit to set up a ruffing void
      // (while still strictly obeying his rule of never leading trumps when other cards exist).
      if (botId === 'craig' && scored[0].winProb < 0.5 && trumps.length > 0 && nonTrumps.length > 1) {
        const suitGroups = SUIT_ORDER.filter((s) => s !== trumpSuit)
          .map((s) => nonTrumps.filter((c) => c.suit === s).sort((a, b) => a.rank - b.rank))
          .filter((cards) => cards.length > 0 && cards.length <= 2 && cards[cards.length - 1].rank <= 11);
        if (suitGroups.length > 0) {
          suitGroups.sort((a, b) => a.length - b.length || a[0].rank - b[0].rank);
          return suitGroups[0][0];
        }
      }

      return scored[0].card;
    } else {
      // Want to duck safely: pick the card with the LOWEST chance of accidentally winning
      scored.sort((a, b) => {
        if (Math.abs(a.winProb - b.winProb) > 0.04) return a.winProb - b.winProb;
        // Prefer shedding lower non-trump cards so we stay safe
        const aTrump = a.card.suit === trumpSuit ? 1 : 0;
        const bTrump = b.card.suit === trumpSuit ? 1 : 0;
        if (aTrump !== bTrump) return aTrump - bTrump;
        return a.card.rank - b.card.rank;
      });
      return scored[0].card;
    }
  }

  // =========================================================================
  // 2. FOLLOWING / DISCARDING / TRUMPING IN AN ACTIVE TRICK
  // =========================================================================
  const ledSuit = currentTrick[0].card.suit;
  const currentWinningPlay = resolveTrickWinner(currentTrick, trumpSuit);
  const canFollowLed = legalCards.some((c) => c.suit === ledSuit);

  const winningCards = legalCards.filter((c) =>
    doesCardBeat(c, currentWinningPlay.card, ledSuit, trumpSuit)
  );
  const losingCards = legalCards.filter(
    (c) => !doesCardBeat(c, currentWinningPlay.card, ledSuit, trumpSuit)
  );

  // --- DEREK's spoiler play when busted ---
  if (botId === 'derek' && isBusted) {
    const winnerSeat = seats.find((s) => s.seatIndex === currentWinningPlay.seatIndex);
    const winnerAlreadyAtBid =
      winnerSeat && winnerSeat.bid !== null && winnerSeat.tricksWon === winnerSeat.bid;
    const winnerNeedsTrick =
      winnerSeat &&
      winnerSeat.bid !== null &&
      winnerSeat.tricksWon < winnerSeat.bid &&
      winnerSeat.tricksWon + winnerSeat.cardCount >= winnerSeat.bid;

    // If an opponent on their exact bid is currently winning, DO NOT overtake them — let them bust!
    if (winnerAlreadyAtBid && losingCards.length > 0) {
      return [...losingCards].sort((a, b) => b.rank - a.rank)[0];
    }

    // If an opponent who needs this trick is currently winning, try to steal it away!
    if (winnerNeedsTrick && winningCards.length > 0) {
      const scored = winningCards.map((c) => ({
        card: c,
        winProb: estimateTrickWinProbability(c, ctx, rememberedVoids, false),
      }));
      scored.sort((a, b) => b.winProb - a.winProb);
      return scored[0].card;
    }
  }

  // --- DEAN plays sensibly when busted (avoids griefing, just ducks cleanly) ---
  if (botId === 'dean' && isBusted && losingCards.length > 0) {
    return [...losingCards].sort((a, b) => {
      const aTrump = a.suit === trumpSuit ? 1 : 0;
      const bTrump = b.suit === trumpSuit ? 1 : 0;
      if (aTrump !== bTrump) return aTrump - bTrump;
      return a.rank - b.rank;
    })[0];
  }

  if (needTricks) {
    if (winningCards.length > 0) {
      // Score winning cards by probability of holding up against players still to act
      const scoredWins = winningCards.map((card) => ({
        card,
        winProb: estimateTrickWinProbability(card, ctx, rememberedVoids, useExactMath),
        isTrump: trumpSuit !== null && card.suit === trumpSuit,
      }));

      // Prefer a card with strong win probability while spending the cheapest card that achieves it
      const maxProb = Math.max(...scoredWins.map((s) => s.winProb));
      const strongEnough = scoredWins.filter((s) => s.winProb >= maxProb - 0.12);

      strongEnough.sort((a, b) => {
        // Save trumps if a non-trump wins with comparable probability
        if (a.isTrump !== b.isTrump) return a.isTrump ? 1 : -1;
        // Spend the lowest winning rank that gets the job done
        return a.card.rank - b.card.rank;
      });
      return strongEnough[0].card;
    }

    // Cannot win this trick -> discard!
    // Duncan tries to short-suit himself when discarding off-suit
    if (botId === 'duncan' && !canFollowLed) {
      const shortSuit = findShortSuitTargetForDuncan(hand, trumpSuit);
      if (shortSuit) {
        const shortDiscards = losingCards.filter((c) => c.suit === shortSuit);
        if (shortDiscards.length > 0) {
          return [...shortDiscards].sort((a, b) => a.rank - b.rank)[0];
        }
      }
    }

    // Craig opens a ruffing void when discarding off-suit if he holds trumps and still needs tricks
    if (botId === 'craig' && !canFollowLed && trumpSuit) {
      const hasTrumps = hand.some((c) => c.suit === trumpSuit);
      if (hasTrumps) {
        const voidable = SUIT_ORDER.filter((s) => s !== trumpSuit)
          .map((s) => losingCards.filter((c) => c.suit === s).sort((a, b) => a.rank - b.rank))
          .filter((cards) => cards.length === 1 && cards[0].rank <= 11);
        if (voidable.length > 0) {
          voidable.sort((a, b) => a[0].rank - b[0].rank);
          return voidable[0][0];
        }
      }
    }

    // Shed lowest losing non-trump card
    return [...losingCards].sort((a, b) => {
      const aTrump = a.suit === trumpSuit ? 1 : 0;
      const bTrump = b.suit === trumpSuit ? 1 : 0;
      if (aTrump !== bTrump) return aTrump - bTrump;
      return a.rank - b.rank;
    })[0];
  } else {
    // Already met bid (or overbid): duck safely!
    if (losingCards.length > 0) {
      // Duncan still likes to short-suit himself while safely ducking off-suit
      if (botId === 'duncan' && !canFollowLed) {
        const shortSuit = findShortSuitTargetForDuncan(hand, trumpSuit);
        if (shortSuit) {
          const shortDiscards = losingCards.filter((c) => c.suit === shortSuit);
          if (shortDiscards.length > 0) {
            return [...shortDiscards].sort((a, b) => b.rank - a.rank)[0];
          }
        }
      }

      // Safely dump the highest dangerous card that still loses this trick
      return [...losingCards].sort((a, b) => {
        const aTrump = a.suit === trumpSuit ? 1 : 0;
        const bTrump = b.suit === trumpSuit ? 1 : 0;
        // Prefer shedding dangerous high non-trumps first, or high losing trumps if safe
        if (bTrump !== aTrump) return bTrump - aTrump;
        return b.rank - a.rank;
      })[0];
    }

    // Forced to beat the current trick: play the card with the LOWEST probability of staying winner
    // (hoping a player behind us overtakes it!)
    const scoredForced = winningCards.map((card) => ({
      card,
      winProb: estimateTrickWinProbability(card, ctx, rememberedVoids, useExactMath),
    }));
    scoredForced.sort((a, b) => {
      if (Math.abs(a.winProb - b.winProb) > 0.05) return a.winProb - b.winProb;
      return a.card.rank - b.card.rank;
    });
    return scoredForced[0].card;
  }
}
