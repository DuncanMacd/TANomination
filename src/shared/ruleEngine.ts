import {
  MIN_HAND_SIZE,
  SUIT_ORDER,
  getMaxHandSize,
  type Card,
  type PlayerCount,
  type Rank,
  type RuleConfig,
  type Suit,
  type TrickPlay,
  type TrumpMode,
} from './gameTypes.ts';

const ALL_RANKS: Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUIT_ORDER) {
    for (const rank of ALL_RANKS) {
      deck.push({
        id: `${suit}-${rank}`,
        suit,
        rank,
      });
    }
  }
  return deck;
}

export function shuffleDeck(cards: Card[]): Card[] {
  const copy = [...cards];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function clampHandSize(playerCount: PlayerCount, handSize: number): number {
  const max = getMaxHandSize(playerCount);
  const rounded = Math.round(handSize);
  return Math.max(MIN_HAND_SIZE, Math.min(max, rounded));
}

export function sanitizeRuleConfig(partial: Partial<RuleConfig>, base: RuleConfig): RuleConfig {
  const validCounts: PlayerCount[] = [3, 4, 5, 6];
  const maxPlayers =
    partial.maxPlayers && validCounts.includes(partial.maxPlayers)
      ? partial.maxPlayers
      : base.maxPlayers;

  const requestedHandSize =
    typeof partial.handSize === 'number' ? partial.handSize : base.handSize;

  const handSize = clampHandSize(maxPlayers, requestedHandSize);

  const validTrumpModes: TrumpMode[] = ['TURNED_CARD', 'ROTATING', 'FIXED', 'NONE'];
  const trumpMode =
    partial.trumpMode && validTrumpModes.includes(partial.trumpMode)
      ? partial.trumpMode
      : base.trumpMode;

  const fixedTrumpSuit =
    partial.fixedTrumpSuit && SUIT_ORDER.includes(partial.fixedTrumpSuit)
      ? partial.fixedTrumpSuit
      : base.fixedTrumpSuit;

  return {
    maxPlayers,
    handSize,
    trumpMode,
    fixedTrumpSuit,
  };
}

/**
 * Returns the number of cards dealt to each player on a given 1-indexed round.
 * Decreases by 1 each round until the final 1-card round.
 */
export function getRoundHandSize(startingHandSize: number, roundNumber: number): number {
  return Math.max(1, startingHandSize - (roundNumber - 1));
}

/**
 * Sorts a hand cleanly by suit (alternating black/red order so suits are visually distinct)
 * and ascending rank within each suit.
 */
export function sortHand(cards: Card[], trumpSuit: Suit | null): Card[] {
  const suitOrder = [...SUIT_ORDER];
  if (trumpSuit) {
    const idx = suitOrder.indexOf(trumpSuit);
    if (idx !== -1) {
      suitOrder.splice(idx, 1);
      suitOrder.push(trumpSuit);
    }
  }
  return [...cards].sort((a, b) => {
    const suitDiff = suitOrder.indexOf(a.suit) - suitOrder.indexOf(b.suit);
    if (suitDiff !== 0) return suitDiff;
    return a.rank - b.rank;
  });
}

export interface DealResult {
  hands: Card[][];
  handSize: number;
  turnedTrumpCard: Card | null;
  trumpSuit: Suit | null;
  undealtCount: number;
}

export function dealRound(rules: RuleConfig, roundNumber: number): DealResult {
  const deck = shuffleDeck(createDeck());
  const startingHand = clampHandSize(rules.maxPlayers, rules.handSize);
  const handSize = getRoundHandSize(startingHand, roundNumber);
  const hands: Card[][] = Array.from({ length: rules.maxPlayers }, () => []);

  let cursor = 0;
  for (let c = 0; c < handSize; c++) {
    for (let p = 0; p < rules.maxPlayers; p++) {
      hands[p].push(deck[cursor++]);
    }
  }

  let turnedTrumpCard: Card | null = null;
  let trumpSuit: Suit | null = null;

  if (rules.trumpMode === 'TURNED_CARD') {
    turnedTrumpCard = deck[cursor++] ?? null;
    trumpSuit = turnedTrumpCard ? turnedTrumpCard.suit : null;
  } else if (rules.trumpMode === 'ROTATING') {
    trumpSuit = SUIT_ORDER[(roundNumber - 1) % SUIT_ORDER.length];
  } else if (rules.trumpMode === 'FIXED') {
    trumpSuit = rules.fixedTrumpSuit;
  } else {
    trumpSuit = null;
  }

  const undealtCount = Math.max(0, deck.length - cursor);
  const sortedHands = hands.map((h) => sortHand(h, trumpSuit));

  return {
    hands: sortedHands,
    handSize,
    turnedTrumpCard,
    trumpSuit,
    undealtCount,
  };
}

/**
 * Dealer restriction rule:
 * The dealer (last to bid) cannot choose the bid that would make the total bids
 * equal the number of cards dealt to each player.
 */
export function getForbiddenDealerBid(
  handSize: number,
  bids: (number | null)[],
  biddingSeatIndex: number,
  dealerIndex: number
): number | null {
  if (biddingSeatIndex !== dealerIndex) {
    return null;
  }
  const sumOthers = bids.reduce<number>((sum, b, idx) => {
    if (idx === dealerIndex || b === null) return sum;
    return sum + b;
  }, 0);
  const forbidden = handSize - sumOthers;
  if (forbidden >= 0 && forbidden <= handSize) {
    return forbidden;
  }
  return null;
}

export function isValidBid(
  bid: number,
  handSize: number,
  forbiddenDealerBid: number | null
): boolean {
  if (!Number.isInteger(bid)) return false;
  if (bid < 0 || bid > handSize) return false;
  if (forbiddenDealerBid !== null && bid === forbiddenDealerBid) return false;
  return true;
}

/**
 * Core trick-taking legality:
 * Must follow led suit if holding any card of that suit;
 * otherwise any trump or discard is legal.
 */
export function getLegalCardIds(hand: Card[], ledSuit: Suit | null): string[] {
  if (!ledSuit) {
    return hand.map((c) => c.id);
  }
  const matching = hand.filter((c) => c.suit === ledSuit);
  if (matching.length > 0) {
    return matching.map((c) => c.id);
  }
  return hand.map((c) => c.id);
}

/**
 * Returns true if candidate card beats the current winning card given ledSuit and trumpSuit.
 */
export function doesCardBeat(
  candidate: Card,
  currentWinner: Card,
  ledSuit: Suit,
  trumpSuit: Suit | null
): boolean {
  const candidateIsTrump = trumpSuit !== null && candidate.suit === trumpSuit;
  const winnerIsTrump = trumpSuit !== null && currentWinner.suit === trumpSuit;

  if (candidateIsTrump && !winnerIsTrump) return true;
  if (!candidateIsTrump && winnerIsTrump) return false;
  if (candidateIsTrump && winnerIsTrump) {
    return candidate.rank > currentWinner.rank;
  }

  // Neither is trump: only led suit can win
  const candidateFollows = candidate.suit === ledSuit;
  const winnerFollows = currentWinner.suit === ledSuit;
  if (candidateFollows && !winnerFollows) return true;
  if (candidateFollows && winnerFollows) {
    return candidate.rank > currentWinner.rank;
  }
  return false;
}

export function resolveTrickWinner(
  plays: TrickPlay[],
  trumpSuit: Suit | null
): TrickPlay {
  if (plays.length === 0) {
    throw new Error('Cannot resolve an empty trick');
  }
  const ledSuit = plays[0].card.suit;
  let winner = plays[0];
  for (let i = 1; i < plays.length; i++) {
    if (doesCardBeat(plays[i].card, winner.card, ledSuit, trumpSuit)) {
      winner = plays[i];
    }
  }
  return winner;
}

/**
 * Exact contract scoring:
 * - Bid made (tricksWon === bid): 10 + tricksWon
 * - Bid missed (tricksWon !== bid): tricksWon
 */
export function calculateRoundPoints(bid: number, tricksWon: number): number {
  if (tricksWon === bid) {
    return 10 + tricksWon;
  }
  return tricksWon;
}

/**
 * Smart contract-aware bot bidding heuristic.
 * Respects hand strength, player count pressure, and the dealer forbidden-bid rule.
 */
export function chooseBotBid(
  hand: Card[],
  trumpSuit: Suit | null,
  handSize: number,
  playerCount: PlayerCount,
  forbiddenBid: number | null
): number {
  let expected = 0;
  const trumpCards = trumpSuit ? hand.filter((c) => c.suit === trumpSuit) : [];
  const pressureFactor = 4 / playerCount; // Slightly more conservative in 5–6 player games

  for (const card of hand) {
    const isTrump = trumpSuit !== null && card.suit === trumpSuit;
    if (isTrump) {
      if (card.rank === 14) expected += 0.95;
      else if (card.rank === 13) expected += 0.8;
      else if (card.rank === 12) expected += 0.62;
      else if (card.rank === 11) expected += 0.45;
      else if (card.rank >= 9) expected += 0.25;
      else expected += 0.12;
    } else {
      if (card.rank === 14) expected += 0.72 * pressureFactor;
      else if (card.rank === 13) expected += 0.42 * pressureFactor;
      else if (card.rank === 12) expected += 0.18 * pressureFactor;
    }
  }

  // Long trump suit bonus
  if (trumpCards.length >= 4) {
    expected += (trumpCards.length - 3) * 0.35;
  }

  // Small natural variance so bots don't feel robotic
  const jitter = (Math.random() - 0.5) * 0.45;
  let bid = Math.round(expected + jitter);
  bid = Math.max(0, Math.min(handSize, bid));

  if (forbiddenBid !== null && bid === forbiddenBid) {
    // Shift toward the side closer to the raw expectation
    const goUp = expected + jitter >= forbiddenBid;
    if (goUp && bid + 1 <= handSize) {
      bid = bid + 1;
    } else if (bid - 1 >= 0) {
      bid = bid - 1;
    } else if (bid + 1 <= handSize) {
      bid = bid + 1;
    }
  }

  return bid;
}

/**
 * Smart contract-aware bot card play:
 * - If still needing tricks (tricksWon < bid): tries to win efficiently (lowest winning card)
 *   or dumps lowest losing non-trump card.
 * - If already met or exceeded bid (tricksWon >= bid): tries to duck safely by shedding
 *   the highest losing card (or leading the lowest non-trump card).
 */
export function chooseBotCard(
  hand: Card[],
  legalCardIds: string[],
  currentTrick: TrickPlay[],
  trumpSuit: Suit | null,
  bid: number | null,
  tricksWon: number
): Card {
  const legalCards = hand.filter((c) => legalCardIds.includes(c.id));
  if (legalCards.length === 0) {
    return hand[0];
  }
  if (legalCards.length === 1) {
    return legalCards[0];
  }

  const needTricks = bid !== null && tricksWon < bid;

  // Leading a trick
  if (currentTrick.length === 0) {
    const nonTrumps = legalCards.filter((c) => c.suit !== trumpSuit);
    const pool = nonTrumps.length > 0 ? nonTrumps : legalCards;

    if (needTricks) {
      // Lead strongest card (prefer high off-suit Ace/King, else highest card)
      const highOffSuit = nonTrumps.filter((c) => c.rank >= 13);
      if (highOffSuit.length > 0) {
        return [...highOffSuit].sort((a, b) => b.rank - a.rank)[0];
      }
      return [...legalCards].sort((a, b) => {
        const aTrump = a.suit === trumpSuit ? 1 : 0;
        const bTrump = b.suit === trumpSuit ? 1 : 0;
        if (bTrump !== aTrump) return bTrump - aTrump;
        return b.rank - a.rank;
      })[0];
    } else {
      // Ducking: lead lowest non-trump card (or lowest card overall)
      return [...pool].sort((a, b) => a.rank - b.rank)[0];
    }
  }

  // Following a trick
  const ledSuit = currentTrick[0].card.suit;
  const currentWinningPlay = resolveTrickWinner(currentTrick, trumpSuit);

  const winningCards = legalCards.filter((c) =>
    doesCardBeat(c, currentWinningPlay.card, ledSuit, trumpSuit)
  );
  const losingCards = legalCards.filter(
    (c) => !doesCardBeat(c, currentWinningPlay.card, ledSuit, trumpSuit)
  );

  if (needTricks) {
    if (winningCards.length > 0) {
      // Win with the cheapest winning card (prefer non-trump over trump, then lowest rank)
      return [...winningCards].sort((a, b) => {
        const aTrump = a.suit === trumpSuit ? 1 : 0;
        const bTrump = b.suit === trumpSuit ? 1 : 0;
        if (aTrump !== bTrump) return aTrump - bTrump;
        return a.rank - b.rank;
      })[0];
    }
    // Cannot win: shed lowest non-trump discard
    return [...losingCards].sort((a, b) => {
      const aTrump = a.suit === trumpSuit ? 1 : 0;
      const bTrump = b.suit === trumpSuit ? 1 : 0;
      if (aTrump !== bTrump) return aTrump - bTrump;
      return a.rank - b.rank;
    })[0];
  } else {
    // Already made bid (or overbid): avoid winning!
    if (losingCards.length > 0) {
      // Safely shed the highest dangerous card that still loses this trick
      return [...losingCards].sort((a, b) => {
        const aTrump = a.suit === trumpSuit ? 1 : 0;
        const bTrump = b.suit === trumpSuit ? 1 : 0;
        if (bTrump !== aTrump) return bTrump - aTrump;
        return b.rank - a.rank;
      })[0];
    }
    // Forced to win: play the lowest winning card to minimize pain
    return [...winningCards].sort((a, b) => a.rank - b.rank)[0];
  }
}
