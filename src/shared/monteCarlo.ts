import {
  choosePersonalityBotBid,
  choosePersonalityBotCard,
  updateBotAdaptiveBias,
  type VoidObservation,
} from './botAI.ts';
import { getEnabledBots, type BotConfig } from './botTable.ts';
import {
  DEFAULT_RULES,
  getDefaultHandSize,
  type Card,
  type PlayerCount,
  type RuleConfig,
  type Suit,
  type TrickPlay,
} from './gameTypes.ts';
import {
  calculateRoundPoints,
  clampHandSize,
  dealRound,
  getForbiddenDealerBid,
  getLegalCardIds,
  resolveTrickWinner,
} from './ruleEngine.ts';

export type SimSuiteMode = 'both' | 'full' | 'four';
export type SimFormatKey = 'full' | 'four';

export interface SimulationConfig {
  suiteMode: SimSuiteMode;
  matchesPerFormat: number;
  handSizeFull: number;
  handSizeFour: number;
  bots?: BotConfig[];
}

export interface BotFormatStats {
  botId: string;
  name: string;
  tagline: string;
  matchesPlayed: number;
  winCredits: number;
  outrightWins: number;
  totalMatchPoints: number;
  roundsPlayed: number;
  exactBids: number;
  overBids: number;
  underBids: number;
  totalBidSum: number;
  totalTricksSum: number;
}

export interface BotDisplayMetrics {
  botId: string;
  name: string;
  tagline: string;
  matchesPlayed: number;
  roundsPlayed: number;
  outrightWins: number;
  winRatePct: number;
  avgMatchScore: number;
  avgRoundPoints: number;
  exactBidPct: number;
  overBidPct: number;
  underBidPct: number;
  avgBidDiff: number;
}

export interface FormatRunResult {
  format: SimFormatKey;
  label: string;
  playerCount: PlayerCount;
  startingHandSize: number;
  matchesCompleted: number;
  targetMatches: number;
  stats: BotFormatStats[];
}

export interface SimulationSnapshot {
  full: FormatRunResult | null;
  four: FormatRunResult | null;
  completedMatches: number;
  totalTargetMatches: number;
  elapsedMs: number;
  done: boolean;
  cancelled: boolean;
}

export interface SimulationRunner {
  getSnapshot: () => SimulationSnapshot;
  runBatch: (batchSize: number) => SimulationSnapshot;
  cancel: () => SimulationSnapshot;
}

function shuffleArray<T>(items: readonly T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function generateCombinations<T>(items: readonly T[], k: number): T[][] {
  const result: T[][] = [];
  if (k <= 0 || k > items.length) return result;
  const current: T[] = [];
  const backtrack = (start: number) => {
    if (current.length === k) {
      result.push([...current]);
      return;
    }
    const needed = k - current.length;
    for (let i = start; i <= items.length - needed; i++) {
      current.push(items[i]);
      backtrack(i + 1);
      current.pop();
    }
  };
  backtrack(0);
  return result;
}

/**
 * Builds a fair, balanced schedule of bot subsets for a given table size.
 * - Randomizes seat order on every match to remove positional bias.
 * - Cycles uniformly through combinations when roster > tableSize so every bot
 *   plays an equal number of matches against balanced opponent mixes.
 */
export function buildBalancedSchedule(
  bots: readonly BotConfig[],
  tableSize: PlayerCount,
  matchCount: number
): BotConfig[][] {
  if (bots.length === 0 || matchCount <= 0) return [];

  if (bots.length <= tableSize) {
    // If fewer enabled bots exist than tableSize, pad safely by repeating shuffled roster entries
    const schedule: BotConfig[][] = [];
    for (let m = 0; m < matchCount; m++) {
      const seated: BotConfig[] = [];
      while (seated.length < tableSize) {
        const shuffled = shuffleArray(bots);
        for (const b of shuffled) {
          if (seated.length < tableSize) seated.push(b);
        }
      }
      schedule.push(shuffleArray(seated));
    }
    return schedule;
  }

  // Exact balanced combination cycling when roster size is <= 10 (max C(10,4) = 210)
  if (bots.length <= 10) {
    const allCombos = generateCombinations(bots, tableSize);
    const schedule: BotConfig[][] = [];
    let pool: BotConfig[][] = [];
    for (let m = 0; m < matchCount; m++) {
      if (pool.length === 0) {
        pool = shuffleArray(allCombos);
      }
      const combo = pool.pop()!;
      schedule.push(shuffleArray(combo));
    }
    return schedule;
  }

  // Large custom roster (>10 bots): balance play counts greedily with random tie-breaks
  const counts = new Map<string, number>(bots.map((b) => [b.id, 0]));
  const schedule: BotConfig[][] = [];
  for (let m = 0; m < matchCount; m++) {
    const ordered = shuffleArray(bots).sort(
      (a, b) => (counts.get(a.id) ?? 0) - (counts.get(b.id) ?? 0)
    );
    const chosen = ordered.slice(0, tableSize);
    for (const b of chosen) {
      counts.set(b.id, (counts.get(b.id) ?? 0) + 1);
    }
    schedule.push(shuffleArray(chosen));
  }
  return schedule;
}

function createEmptyStatsMap(bots: readonly BotConfig[]): Map<string, BotFormatStats> {
  const map = new Map<string, BotFormatStats>();
  for (const bot of bots) {
    map.set(bot.id, {
      botId: bot.id,
      name: bot.name,
      tagline: bot.tagline,
      matchesPlayed: 0,
      winCredits: 0,
      outrightWins: 0,
      totalMatchPoints: 0,
      roundsPlayed: 0,
      exactBids: 0,
      overBids: 0,
      underBids: 0,
      totalBidSum: 0,
      totalTricksSum: 0,
    });
  }
  return map;
}

/**
 * Simulates one full countdown match (startingHandSize -> 1) using the exact
 * game rule engine and table-driven bot AI, then records statistics directly
 * into the provided stats map.
 */
export function simulateSingleMatch(
  seatedBots: readonly BotConfig[],
  startingHandSize: number,
  initialDealerIndex: number,
  statsMap: Map<string, BotFormatStats>
): void {
  const playerCount = seatedBots.length as PlayerCount;
  const clampedStart = clampHandSize(playerCount, startingHandSize);
  const rules: RuleConfig = {
    ...DEFAULT_RULES,
    maxPlayers: playerCount,
    handSize: clampedStart,
  };

  const matchScores = new Array<number>(playerCount).fill(0);
  const adaptiveBiases = seatedBots.map((cfg) =>
    cfg.bidding.adaptive.enabled ? cfg.bidding.adaptive.initialBias : 0
  );

  for (let roundNumber = 1; roundNumber <= rules.handSize; roundNumber++) {
    const deal = dealRound(rules, roundNumber);
    const dealerIndex = (initialDealerIndex + roundNumber - 1) % playerCount;
    const hands: Card[][] = deal.hands.map((h) => [...h]);
    const bids: (number | null)[] = new Array<number | null>(playerCount).fill(null);

    // Bidding phase clockwise from left of dealer
    for (let offset = 1; offset <= playerCount; offset++) {
      const seatIndex = (dealerIndex + offset) % playerCount;
      const cfg = seatedBots[seatIndex];
      const forbiddenBid = getForbiddenDealerBid(deal.handSize, bids, seatIndex, dealerIndex);
      const chosenBid = choosePersonalityBotBid({
        botId: cfg.id,
        botConfig: cfg,
        seatIndex,
        hand: hands[seatIndex],
        trumpSuit: deal.trumpSuit,
        turnedTrumpCard: deal.turnedTrumpCard,
        handSize: deal.handSize,
        playerCount,
        forbiddenBid,
        previousBids: bids,
        adaptiveBias: adaptiveBiases[seatIndex],
      });
      bids[seatIndex] = chosenBid;
    }

    // Play phase: deal.handSize tricks
    const tricksWon = new Array<number>(playerCount).fill(0);
    const playedCardsThisRound: Card[] = [];
    let voidEvents: VoidObservation[] = [];
    let voidSeq = 0;
    let leaderIndex = (dealerIndex + 1) % playerCount;

    for (let trick = 0; trick < deal.handSize; trick++) {
      const currentTrick: TrickPlay[] = [];
      for (let offset = 0; offset < playerCount; offset++) {
        const seatIndex = (leaderIndex + offset) % playerCount;
        const cfg = seatedBots[seatIndex];
        const ledSuit: Suit | null =
          currentTrick.length > 0 ? currentTrick[0].card.suit : null;
        const legalCardIds = getLegalCardIds(hands[seatIndex], ledSuit);

        const chosenCard = choosePersonalityBotCard({
          botId: cfg.id,
          botConfig: cfg,
          seatIndex,
          hand: hands[seatIndex],
          legalCardIds,
          currentTrick,
          playedCardsThisRound,
          turnedTrumpCard: deal.turnedTrumpCard,
          trumpSuit: deal.trumpSuit,
          seats: seatedBots.map((_, idx) => ({
            seatIndex: idx,
            cardCount: hands[idx].length,
            bid: bids[idx],
            tricksWon: tricksWon[idx],
          })),
          voidEvents,
          handSize: deal.handSize,
        });

        const playedCard = chosenCard ?? hands[seatIndex][0];
        const removeIdx = hands[seatIndex].findIndex((c) => c.id === playedCard.id);
        if (removeIdx !== -1) {
          hands[seatIndex].splice(removeIdx, 1);
        }
        playedCardsThisRound.push(playedCard);

        // Record observed void identically to live server RoomManager
        if (ledSuit && playedCard.suit !== ledSuit) {
          voidSeq += 1;
          voidEvents = voidEvents.filter(
            (ev) => !(ev.seatIndex === seatIndex && ev.suit === ledSuit)
          );
          voidEvents.push({ seatIndex, suit: ledSuit, seq: voidSeq });
        }

        currentTrick.push({
          seatIndex,
          playerName: cfg.name,
          card: playedCard,
        });
      }

      const winningPlay = resolveTrickWinner(currentTrick, deal.trumpSuit);
      tricksWon[winningPlay.seatIndex] += 1;
      leaderIndex = winningPlay.seatIndex;
    }

    // Score round & update adaptive biases
    for (let seatIndex = 0; seatIndex < playerCount; seatIndex++) {
      const cfg = seatedBots[seatIndex];
      const bid = bids[seatIndex] ?? 0;
      const won = tricksWon[seatIndex];
      const pts = calculateRoundPoints(bid, won);
      matchScores[seatIndex] += pts;

      if (cfg.bidding.adaptive.enabled) {
        adaptiveBiases[seatIndex] = updateBotAdaptiveBias(
          cfg.id,
          adaptiveBiases[seatIndex],
          bid,
          won,
          cfg
        );
      }

      const entry = statsMap.get(cfg.id);
      if (entry) {
        entry.roundsPlayed += 1;
        entry.totalBidSum += bid;
        entry.totalTricksSum += won;
        if (won === bid) {
          entry.exactBids += 1;
        } else if (won < bid) {
          entry.overBids += 1;
        } else {
          entry.underBids += 1;
        }
      }
    }
  }

  // Record match totals & win credits (fractional split on ties)
  const topScore = Math.max(...matchScores);
  const winnerIndices: number[] = [];
  for (let i = 0; i < playerCount; i++) {
    if (matchScores[i] === topScore) winnerIndices.push(i);
  }
  const creditPerWinner = 1 / winnerIndices.length;

  for (let seatIndex = 0; seatIndex < playerCount; seatIndex++) {
    const cfg = seatedBots[seatIndex];
    const entry = statsMap.get(cfg.id);
    if (!entry) continue;
    entry.matchesPlayed += 1;
    entry.totalMatchPoints += matchScores[seatIndex];
    if (matchScores[seatIndex] === topScore) {
      entry.winCredits += creditPerWinner;
      if (winnerIndices.length === 1) {
        entry.outrightWins += 1;
      }
    }
  }
}

/**
 * Resolves the effective player count for the "Full Table" format based on
 * how many bots are currently enabled in BOT_TABLE (clamped to 3..6).
 */
export function getFullTablePlayerCount(enabledBotCount: number): PlayerCount {
  return Math.max(3, Math.min(6, enabledBotCount)) as PlayerCount;
}

/**
 * Creates a chunked Monte Carlo runner so the UI can drive matches smoothly
 * across frames with live progress updates and instant cancellation.
 */
export function createSimulationRunner(config: SimulationConfig): SimulationRunner {
  const activeBots = (config.bots && config.bots.length > 0 ? config.bots : getEnabledBots());
  const matchesPerFormat = Math.max(1, Math.round(config.matchesPerFormat));

  interface ActiveFormatJob {
    format: SimFormatKey;
    label: string;
    playerCount: PlayerCount;
    startingHandSize: number;
    schedule: BotConfig[][];
    statsMap: Map<string, BotFormatStats>;
    completed: number;
  }

  const jobs: ActiveFormatJob[] = [];

  if (config.suiteMode === 'both' || config.suiteMode === 'full') {
    const fullCount = getFullTablePlayerCount(activeBots.length);
    const fullHandSize = clampHandSize(
      fullCount,
      config.handSizeFull || getDefaultHandSize(fullCount)
    );
    jobs.push({
      format: 'full',
      label: `${fullCount}-Player Full Table`,
      playerCount: fullCount,
      startingHandSize: fullHandSize,
      schedule: buildBalancedSchedule(activeBots, fullCount, matchesPerFormat),
      statsMap: createEmptyStatsMap(activeBots),
      completed: 0,
    });
  }

  if (config.suiteMode === 'both' || config.suiteMode === 'four') {
    const fourCount: PlayerCount = activeBots.length >= 4 ? 4 : 3;
    const fourHandSize = clampHandSize(
      fourCount,
      config.handSizeFour || getDefaultHandSize(fourCount)
    );
    jobs.push({
      format: 'four',
      label: `${fourCount}-Player Balanced`,
      playerCount: fourCount,
      startingHandSize: fourHandSize,
      schedule: buildBalancedSchedule(activeBots, fourCount, matchesPerFormat),
      statsMap: createEmptyStatsMap(activeBots),
      completed: 0,
    });
  }

  const totalTargetMatches = jobs.reduce((sum, j) => sum + j.schedule.length, 0);
  const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
  let completedMatches = 0;
  let cancelled = false;
  let jobIdx = 0;

  const getElapsedMs = () => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return Math.max(0, Math.round(now - startedAt));
  };

  const toFormatResult = (job: ActiveFormatJob | undefined): FormatRunResult | null => {
    if (!job) return null;
    return {
      format: job.format,
      label: job.label,
      playerCount: job.playerCount,
      startingHandSize: job.startingHandSize,
      matchesCompleted: job.completed,
      targetMatches: job.schedule.length,
      stats: activeBots.map((b) => ({ ...job.statsMap.get(b.id)! })),
    };
  };

  const getSnapshot = (): SimulationSnapshot => {
    const fullJob = jobs.find((j) => j.format === 'full');
    const fourJob = jobs.find((j) => j.format === 'four');
    return {
      full: toFormatResult(fullJob),
      four: toFormatResult(fourJob),
      completedMatches,
      totalTargetMatches,
      elapsedMs: getElapsedMs(),
      done: cancelled || completedMatches >= totalTargetMatches,
      cancelled,
    };
  };

  const runBatch = (batchSize: number): SimulationSnapshot => {
    if (cancelled || completedMatches >= totalTargetMatches) {
      return getSnapshot();
    }

    let remaining = Math.max(1, batchSize);
    while (remaining > 0 && jobIdx < jobs.length) {
      const job = jobs[jobIdx];
      if (job.completed >= job.schedule.length) {
        jobIdx += 1;
        continue;
      }

      const seated = job.schedule[job.completed];
      const initialDealer = job.completed % job.playerCount;
      simulateSingleMatch(seated, job.startingHandSize, initialDealer, job.statsMap);
      job.completed += 1;
      completedMatches += 1;
      remaining -= 1;

      if (job.completed >= job.schedule.length) {
        jobIdx += 1;
      }
    }

    return getSnapshot();
  };

  const cancel = (): SimulationSnapshot => {
    cancelled = true;
    return getSnapshot();
  };

  return {
    getSnapshot,
    runBatch,
    cancel,
  };
}

/**
 * Converts raw accumulated counters into display-ready percentages & averages.
 */
export function computeDisplayMetrics(stat: BotFormatStats): BotDisplayMetrics {
  const matches = stat.matchesPlayed;
  const rounds = stat.roundsPlayed;
  return {
    botId: stat.botId,
    name: stat.name,
    tagline: stat.tagline,
    matchesPlayed: matches,
    roundsPlayed: rounds,
    outrightWins: stat.outrightWins,
    winRatePct: matches > 0 ? (stat.winCredits / matches) * 100 : 0,
    avgMatchScore: matches > 0 ? stat.totalMatchPoints / matches : 0,
    avgRoundPoints: rounds > 0 ? stat.totalMatchPoints / rounds : 0,
    exactBidPct: rounds > 0 ? (stat.exactBids / rounds) * 100 : 0,
    overBidPct: rounds > 0 ? (stat.overBids / rounds) * 100 : 0,
    underBidPct: rounds > 0 ? (stat.underBids / rounds) * 100 : 0,
    avgBidDiff: rounds > 0 ? (stat.totalBidSum - stat.totalTricksSum) / rounds : 0,
  };
}

/**
 * Merges stats from both 6-player and 4-player runs into a combined summary.
 */
export function combineFormatStats(
  full: FormatRunResult | null,
  four: FormatRunResult | null
): BotFormatStats[] {
  const merged = new Map<string, BotFormatStats>();
  const addList = (list: BotFormatStats[] | undefined) => {
    if (!list) return;
    for (const s of list) {
      const existing = merged.get(s.botId);
      if (!existing) {
        merged.set(s.botId, { ...s });
      } else {
        existing.matchesPlayed += s.matchesPlayed;
        existing.winCredits += s.winCredits;
        existing.outrightWins += s.outrightWins;
        existing.totalMatchPoints += s.totalMatchPoints;
        existing.roundsPlayed += s.roundsPlayed;
        existing.exactBids += s.exactBids;
        existing.overBids += s.overBids;
        existing.underBids += s.underBids;
        existing.totalBidSum += s.totalBidSum;
        existing.totalTricksSum += s.totalTricksSum;
      }
    }
  };
  addList(full?.stats);
  addList(four?.stats);
  return Array.from(merged.values());
}

/**
 * Formats a simulation snapshot into an aligned plain-text leaderboard
 * suitable for pasting into tuning notes.
 */
export function formatResultsAsPlainText(snapshot: SimulationSnapshot): string {
  const sections: string[] = [];

  const renderSection = (title: string, stats: BotFormatStats[]) => {
    const metrics = stats
      .map(computeDisplayMetrics)
      .sort((a, b) => b.avgMatchScore - a.avgMatchScore);
    const lines: string[] = [
      title,
      'Bot          Matches   Win %   Avg Pts   Exact %   Over %   Under %   Bid Diff',
      '------------------------------------------------------------------------------',
    ];
    for (const m of metrics) {
      const nameCol = m.name.padEnd(12);
      const matchCol = String(m.matchesPlayed).padStart(7);
      const winCol = `${m.winRatePct.toFixed(1)}%`.padStart(8);
      const ptsCol = m.avgMatchScore.toFixed(1).padStart(9);
      const exactCol = `${m.exactBidPct.toFixed(1)}%`.padStart(9);
      const overCol = `${m.overBidPct.toFixed(1)}%`.padStart(9);
      const underCol = `${m.underBidPct.toFixed(1)}%`.padStart(9);
      const sign = m.avgBidDiff >= 0 ? '+' : '';
      const diffCol = `${sign}${m.avgBidDiff.toFixed(2)}`.padStart(10);
      lines.push(
        `${nameCol}${matchCol}${winCol}${ptsCol}${exactCol}${overCol}${underCol}${diffCol}`
      );
    }
    sections.push(lines.join('\n'));
  };

  if (snapshot.full && snapshot.full.matchesCompleted > 0) {
    renderSection(
      `${snapshot.full.label} (${snapshot.full.matchesCompleted} matches, ${snapshot.full.startingHandSize}->1 cards)`,
      snapshot.full.stats
    );
  }
  if (snapshot.four && snapshot.four.matchesCompleted > 0) {
    renderSection(
      `${snapshot.four.label} (${snapshot.four.matchesCompleted} matches, ${snapshot.four.startingHandSize}->1 cards)`,
      snapshot.four.stats
    );
  }

  return `TA Nomination — Monte Carlo Bot Simulation (${(snapshot.elapsedMs / 1000).toFixed(1)}s)\n\n${sections.join('\n\n')}`;
}
