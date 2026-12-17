import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Copy,
  Minus,
  Play,
  Plus,
  Square,
} from 'lucide-react';
import { getEnabledBots, type BotConfig } from '../shared/botTable.ts';
import {
  MIN_HAND_SIZE,
  getDefaultHandSize,
  getMaxHandSize,
  type PlayerCount,
} from '../shared/gameTypes.ts';
import {
  combineFormatStats,
  computeDisplayMetrics,
  createSimulationRunner,
  formatResultsAsPlainText,
  getFullTablePlayerCount,
  type BotDisplayMetrics,
  type SimSuiteMode,
  type SimulationRunner,
  type SimulationSnapshot,
} from '../shared/monteCarlo.ts';

interface BotSimulationLabProps {
  onExit: () => void;
}

type ResultTab = 'full' | 'four' | 'combined';
type SortKey =
  | 'winRatePct'
  | 'avgMatchScore'
  | 'exactBidPct'
  | 'overBidPct'
  | 'underBidPct'
  | 'avgBidDiff';

const MATCH_COUNT_OPTIONS = [50, 200, 500, 1000] as const;

function describeBiddingStyle(bot: BotConfig): string {
  const b = bot.bidding;
  if (b.adaptive.enabled) {
    return `Adaptive (start ${b.adaptive.initialBias >= 0 ? '+' : ''}${b.adaptive.initialBias.toFixed(2)})`;
  }
  if (b.model === 'exact') return 'Exact hypergeometric';
  if (b.model === 'low-certainty') return 'Low-certainty floor';
  const sign = b.baseOffset >= 0 ? '+' : '';
  return `Rough (${sign}${b.baseOffset.toFixed(2)})`;
}

function describeMemory(bot: BotConfig): string {
  const voids =
    bot.memory.voidMemory === 'all'
      ? 'All voids'
      : `Last ${bot.memory.voidMemory} void${bot.memory.voidMemory === 1 ? '' : 's'}`;
  return `${bot.memory.probabilityAccuracy === 'exact' ? 'Exact odds' : 'Rough odds'} · ${voids}`;
}

export function BotSimulationLab({ onExit }: BotSimulationLabProps) {
  const enabledBots = useMemo(() => getEnabledBots(), []);
  const fullPlayerCount = useMemo(
    () => getFullTablePlayerCount(enabledBots.length),
    [enabledBots.length]
  );
  const fourPlayerCount: PlayerCount = enabledBots.length >= 4 ? 4 : 3;

  const maxHandFull = getMaxHandSize(fullPlayerCount);
  const maxHandFour = getMaxHandSize(fourPlayerCount);

  const [suiteMode, setSuiteMode] = useState<SimSuiteMode>('both');
  const [matchesPerFormat, setMatchesPerFormat] = useState<number>(200);
  const [handSizeFull, setHandSizeFull] = useState<number>(() =>
    getDefaultHandSize(fullPlayerCount)
  );
  const [handSizeFour, setHandSizeFour] = useState<number>(() =>
    getDefaultHandSize(fourPlayerCount)
  );

  const [running, setRunning] = useState(false);
  const [snapshot, setSnapshot] = useState<SimulationSnapshot | null>(null);
  const [activeTab, setActiveTab] = useState<ResultTab>('full');
  const [sortKey, setSortKey] = useState<SortKey>('avgMatchScore');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [copied, setCopied] = useState(false);

  const runnerRef = useRef<SimulationRunner | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearScheduledTick = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearScheduledTick();
      runnerRef.current?.cancel();
    };
  }, [clearScheduledTick]);

  const handleStop = useCallback(() => {
    clearScheduledTick();
    if (runnerRef.current) {
      const stopped = runnerRef.current.cancel();
      setSnapshot(stopped);
    }
    setRunning(false);
  }, [clearScheduledTick]);

  const handleStart = useCallback(() => {
    clearScheduledTick();
    runnerRef.current?.cancel();

    const runner = createSimulationRunner({
      suiteMode,
      matchesPerFormat,
      handSizeFull,
      handSizeFour,
      bots: enabledBots,
    });
    runnerRef.current = runner;
    setCopied(false);
    setRunning(true);

    if (suiteMode === 'four') {
      setActiveTab('four');
    } else {
      setActiveTab('full');
    }

    setSnapshot(runner.getSnapshot());

    // Keep each UI tick brisk (~6-10 matches per frame depending on hand size)
    const batchSize = Math.max(4, Math.min(12, Math.round(70 / Math.max(handSizeFull, handSizeFour))));

    const step = () => {
      if (!runnerRef.current) return;
      const next = runnerRef.current.runBatch(batchSize);
      setSnapshot(next);
      if (next.done) {
        setRunning(false);
        timerRef.current = null;
      } else {
        timerRef.current = setTimeout(step, 0);
      }
    };

    timerRef.current = setTimeout(step, 0);
  }, [
    clearScheduledTick,
    enabledBots,
    handSizeFour,
    handSizeFull,
    matchesPerFormat,
    suiteMode,
  ]);

  const handleSort = useCallback(
    (key: SortKey) => {
      if (sortKey === key) {
        setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
      } else {
        setSortKey(key);
        setSortDir('desc');
      }
    },
    [sortKey]
  );

  const handleCopyResults = useCallback(async () => {
    if (!snapshot || snapshot.completedMatches === 0) return;
    const text = formatResultsAsPlainText(snapshot);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  }, [snapshot]);

  const availableTabs = useMemo<{ key: ResultTab; label: string }[]>(() => {
    if (!snapshot) return [];
    const tabs: { key: ResultTab; label: string }[] = [];
    if (snapshot.full) {
      tabs.push({ key: 'full', label: snapshot.full.label });
    }
    if (snapshot.four) {
      tabs.push({ key: 'four', label: snapshot.four.label });
    }
    if (snapshot.full && snapshot.four) {
      tabs.push({ key: 'combined', label: 'Combined' });
    }
    return tabs;
  }, [snapshot]);

  const resolvedTab: ResultTab = useMemo(() => {
    if (availableTabs.some((t) => t.key === activeTab)) return activeTab;
    return availableTabs[0]?.key ?? 'full';
  }, [activeTab, availableTabs]);

  const activeTableData = useMemo<{
    meta: string;
    rows: BotDisplayMetrics[];
  } | null>(() => {
    if (!snapshot) return null;

    let rawStats = null;
    let meta = '';

    if (resolvedTab === 'full' && snapshot.full) {
      rawStats = snapshot.full.stats;
      meta = `${snapshot.full.matchesCompleted} of ${snapshot.full.targetMatches} matches · ${snapshot.full.playerCount} players · ${snapshot.full.startingHandSize}→1 cards`;
    } else if (resolvedTab === 'four' && snapshot.four) {
      rawStats = snapshot.four.stats;
      meta = `${snapshot.four.matchesCompleted} of ${snapshot.four.targetMatches} matches · ${snapshot.four.playerCount} players · ${snapshot.four.startingHandSize}→1 cards`;
    } else if (resolvedTab === 'combined' && snapshot.full && snapshot.four) {
      rawStats = combineFormatStats(snapshot.full, snapshot.four);
      meta = `${snapshot.completedMatches} total matches across ${snapshot.full.playerCount}P & ${snapshot.four.playerCount}P tables`;
    }

    if (!rawStats) return null;

    const metrics = rawStats.map(computeDisplayMetrics);
    const mult = sortDir === 'desc' ? -1 : 1;
    metrics.sort((a, b) => {
      const diff = (a[sortKey] - b[sortKey]) * mult;
      if (Math.abs(diff) > 1e-9) return diff;
      return b.avgMatchScore - a.avgMatchScore;
    });

    return { meta, rows: metrics };
  }, [resolvedTab, snapshot, sortDir, sortKey]);

  const progressPct = useMemo(() => {
    if (!snapshot || snapshot.totalTargetMatches <= 0) return 0;
    return Math.min(
      100,
      Math.round((snapshot.completedMatches / snapshot.totalTargetMatches) * 100)
    );
  }, [snapshot]);

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return null;
    return sortDir === 'desc' ? (
      <ArrowDown className="w-3.5 h-3.5 text-[#E5C277] shrink-0" />
    ) : (
      <ArrowUp className="w-3.5 h-3.5 text-[#E5C277] shrink-0" />
    );
  };

  return (
    <div className="min-h-full w-full felt-surface text-[#FCFBF7] px-4 py-6 sm:px-6 lg:px-10">
      <div className="w-full max-w-6xl mx-auto">
        {/* Top bar: single row, clear navigation + primary action */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#FCFBF7]/12">
          <div className="flex items-center gap-4 min-w-0">
            <button
              type="button"
              onClick={() => {
                handleStop();
                onExit();
              }}
              className="min-h-[44px] px-3 -ml-3 rounded-lg text-sm font-medium text-[#B5CFC0] hover:text-[#FCFBF7] inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Back to Table</span>
            </button>
            <div className="h-5 w-px bg-[#FCFBF7]/15 shrink-0" aria-hidden="true" />
            <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#FCFBF7] truncate">
              Bot Simulation Lab
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {snapshot && snapshot.completedMatches > 0 && (
              <button
                type="button"
                onClick={handleCopyResults}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#041A10]/85 hover:bg-[#0B2E1D] border border-[#FCFBF7]/15 text-sm font-medium text-[#D5E3DB] hover:text-[#FCFBF7] inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-[#10B981] shrink-0" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 shrink-0" />
                    <span>Copy Results</span>
                  </>
                )}
              </button>
            )}

            {running ? (
              <button
                type="button"
                onClick={handleStop}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#991B1B] hover:bg-[#B91C1C] text-sm font-semibold text-[#FCFBF7] inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Square className="w-4 h-4 fill-current shrink-0" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStart}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#D9A441] hover:bg-[#E5B558] active:scale-[0.99] text-sm font-semibold text-[#132018] inline-flex items-center gap-2 transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current shrink-0" />
                <span>Run Simulation</span>
              </button>
            )}
          </div>
        </header>

        {/* Quiet metadata line describing current source table */}
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-[#A5C4B2]">
          <span>{enabledBots.length} enabled bots from botTable.ts</span>
          <span aria-hidden="true">·</span>
          <span>Exact countdown rules &amp; dealer restriction</span>
          <span aria-hidden="true">·</span>
          <span>Balanced rotating seats &amp; opponent schedules</span>
        </div>

        {/* Main single-elevation parlor workbench container */}
        <main className="mt-5 rounded-2xl bg-[#072617]/90 border border-[#FCFBF7]/12 overflow-hidden">
          {/* Controls bar */}
          <section className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 items-end">
            {/* Suite format selector */}
            <div className="lg:col-span-5">
              <span className="block text-xs font-medium text-[#A5C4B2] mb-2">
                Table Formats
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#041A10]/90 border border-[#FCFBF7]/10">
                {(
                  [
                    { id: 'both', label: 'Both Formats' },
                    { id: 'full', label: `${fullPlayerCount}-Player Full` },
                    { id: 'four', label: `${fourPlayerCount}-Player Mix` },
                  ] as const
                ).map((opt) => {
                  const selected = suiteMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={running}
                      onClick={() => setSuiteMode(opt.id)}
                      className={[
                        'min-h-[40px] px-2.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap truncate cursor-pointer disabled:opacity-50',
                        selected
                          ? 'bg-[#FCFBF7] text-[#092416]'
                          : 'text-[#B5CFC0] hover:text-[#FCFBF7]',
                      ].join(' ')}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Match count presets */}
            <div className="lg:col-span-4">
              <span className="block text-xs font-medium text-[#A5C4B2] mb-2">
                Matches per Format
              </span>
              <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#041A10]/90 border border-[#FCFBF7]/10">
                {MATCH_COUNT_OPTIONS.map((count) => {
                  const selected = matchesPerFormat === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      disabled={running}
                      onClick={() => setMatchesPerFormat(count)}
                      className={[
                        'min-h-[40px] px-2 rounded-lg text-xs sm:text-sm font-mono-tabular font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50',
                        selected
                          ? 'bg-[#FCFBF7] text-[#092416]'
                          : 'text-[#B5CFC0] hover:text-[#FCFBF7]',
                      ].join(' ')}
                    >
                      {count}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Starting hand size steppers */}
            <div className="lg:col-span-3 flex items-end gap-3">
              {(suiteMode === 'both' || suiteMode === 'full') && (
                <div className="flex-1 min-w-0">
                  <span className="block text-xs font-medium text-[#A5C4B2] mb-2 whitespace-nowrap">
                    {fullPlayerCount}P Cards
                  </span>
                  <div className="flex items-center justify-between gap-1 p-1 rounded-xl bg-[#041A10]/90 border border-[#FCFBF7]/10">
                    <button
                      type="button"
                      disabled={running || handSizeFull <= MIN_HAND_SIZE}
                      onClick={() => setHandSizeFull((h) => Math.max(MIN_HAND_SIZE, h - 1))}
                      aria-label="Decrease full-table starting cards"
                      className="w-9 h-9 rounded-lg flex items-center justify-center text-[#FCFBF7] hover:bg-[#FCFBF7]/10 disabled:opacity-35 cursor-pointer shrink-0"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono-tabular text-sm font-semibold text-[#FCFBF7] px-1">
                      {handSizeFull}
                    </span>
                    <button
                      type="button"
                      disabled={running || handSizeFull >= maxHandFull}
                      onClick={() => setHandSizeFull((h) => Math.min(maxHandFull, h + 1))}
                      aria-label="Increase full-table starting cards"
                      className="w-9 h-9 rounded-lg flex items-center justify-center text-[#FCFBF7] hover:bg-[#FCFBF7]/10 disabled:opacity-35 cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {(suiteMode === 'both' || suiteMode === 'four') && (
                <div className="flex-1 min-w-0">
                  <span className="block text-xs font-medium text-[#A5C4B2] mb-2 whitespace-nowrap">
                    {fourPlayerCount}P Cards
                  </span>
                  <div className="flex items-center justify-between gap-1 p-1 rounded-xl bg-[#041A10]/90 border border-[#FCFBF7]/10">
                    <button
                      type="button"
                      disabled={running || handSizeFour <= MIN_HAND_SIZE}
                      onClick={() => setHandSizeFour((h) => Math.max(MIN_HAND_SIZE, h - 1))}
                      aria-label="Decrease 4-player starting cards"
                      className="w-9 h-9 rounded-lg flex items-center justify-center text-[#FCFBF7] hover:bg-[#FCFBF7]/10 disabled:opacity-35 cursor-pointer shrink-0"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="font-mono-tabular text-sm font-semibold text-[#FCFBF7] px-1">
                      {handSizeFour}
                    </span>
                    <button
                      type="button"
                      disabled={running || handSizeFour >= maxHandFour}
                      onClick={() => setHandSizeFour((h) => Math.min(maxHandFour, h + 1))}
                      aria-label="Increase 4-player starting cards"
                      className="w-9 h-9 rounded-lg flex items-center justify-center text-[#FCFBF7] hover:bg-[#FCFBF7]/10 disabled:opacity-35 cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Progress strip when a run is active or finished */}
          {snapshot && (
            <section className="px-5 sm:px-6 py-4 border-t border-[#FCFBF7]/10 bg-[#051F13]/75">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
                <div className="flex items-center gap-2.5 text-[#CFE0D6]">
                  <span className="font-medium text-[#FCFBF7]">
                    {running
                      ? 'Simulating matches…'
                      : snapshot.cancelled
                        ? 'Simulation stopped early'
                        : 'Simulation complete'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    {snapshot.completedMatches} / {snapshot.totalTargetMatches} matches
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular text-[#A5C4B2]">
                    {(snapshot.elapsedMs / 1000).toFixed(1)}s
                  </span>
                </div>
                <span className="font-mono-tabular font-semibold text-[#E5C277]">
                  {progressPct}%
                </span>
              </div>

              <div className="mt-2.5">
                <svg
                  viewBox="0 0 100 2"
                  preserveAspectRatio="none"
                  role="progressbar"
                  aria-valuenow={progressPct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Simulation progress"
                  className="w-full h-1.5 rounded-full overflow-hidden block"
                >
                  <rect width="100" height="2" fill="rgba(252,251,247,0.12)" />
                  <rect width={progressPct} height="2" fill="#D9A441" />
                </svg>
              </div>
            </section>
          )}

          {/* Results table or pre-run roster preview */}
          <section className="border-t border-[#FCFBF7]/10">
            {activeTableData && snapshot && snapshot.completedMatches > 0 ? (
              <div>
                {/* Format switcher & metadata */}
                <div className="px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4 border-b border-[#FCFBF7]/10">
                  {availableTabs.length > 1 ? (
                    <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#041A10]/90 border border-[#FCFBF7]/10">
                      {availableTabs.map((tab) => {
                        const isActive = resolvedTab === tab.key;
                        return (
                          <button
                            key={tab.key}
                            type="button"
                            onClick={() => setActiveTab(tab.key)}
                            className={[
                              'min-h-[38px] px-3.5 rounded-lg text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer',
                              isActive
                                ? 'bg-[#FCFBF7] text-[#092416]'
                                : 'text-[#B5CFC0] hover:text-[#FCFBF7]',
                            ].join(' ')}
                          >
                            {tab.label}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <h2 className="font-display text-lg font-semibold text-[#FCFBF7]">
                      {availableTabs[0]?.label ?? 'Results'}
                    </h2>
                  )}

                  <span className="text-xs sm:text-sm text-[#A5C4B2] font-mono-tabular">
                    {activeTableData.meta}
                  </span>
                </div>

                {/* High-density sortable stats grid */}
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#FCFBF7]/12 text-xs font-medium text-[#A5C4B2]">
                        <th className="py-3 pl-5 sm:pl-6 pr-2 w-10">#</th>
                        <th className="py-3 px-3">Bot</th>
                        <th className="py-3 px-3 text-right whitespace-nowrap">Matches</th>
                        <th className="py-3 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('winRatePct')}
                            className="inline-flex items-center justify-end gap-1 hover:text-[#FCFBF7] transition-colors cursor-pointer"
                          >
                            <span>Win %</span>
                            {renderSortIcon('winRatePct')}
                          </button>
                        </th>
                        <th className="py-3 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('avgMatchScore')}
                            className="inline-flex items-center justify-end gap-1 hover:text-[#FCFBF7] transition-colors cursor-pointer"
                          >
                            <span>Avg Score</span>
                            {renderSortIcon('avgMatchScore')}
                          </button>
                        </th>
                        <th className="py-3 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('exactBidPct')}
                            className="inline-flex items-center justify-end gap-1 hover:text-[#FCFBF7] transition-colors cursor-pointer"
                          >
                            <span>Exact Bid %</span>
                            {renderSortIcon('exactBidPct')}
                          </button>
                        </th>
                        <th className="py-3 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('overBidPct')}
                            className="inline-flex items-center justify-end gap-1 hover:text-[#FCFBF7] transition-colors cursor-pointer"
                          >
                            <span>Over-Bid %</span>
                            {renderSortIcon('overBidPct')}
                          </button>
                        </th>
                        <th className="py-3 px-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('underBidPct')}
                            className="inline-flex items-center justify-end gap-1 hover:text-[#FCFBF7] transition-colors cursor-pointer"
                          >
                            <span>Under-Bid %</span>
                            {renderSortIcon('underBidPct')}
                          </button>
                        </th>
                        <th className="py-3 pl-3 pr-5 sm:pr-6 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSort('avgBidDiff')}
                            className="inline-flex items-center justify-end gap-1 hover:text-[#FCFBF7] transition-colors cursor-pointer"
                          >
                            <span>Bid Diff</span>
                            {renderSortIcon('avgBidDiff')}
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#FCFBF7]/8 text-sm">
                      {activeTableData.rows.map((row, idx) => {
                        const isLeader = idx === 0 && row.matchesPlayed > 0;
                        const diffPrefix = row.avgBidDiff > 0.005 ? '+' : '';
                        const diffColor =
                          row.avgBidDiff > 0.08
                            ? 'text-[#F5B084]'
                            : row.avgBidDiff < -0.08
                              ? 'text-[#8FD8B4]'
                              : 'text-[#CFE0D6]';

                        return (
                          <tr
                            key={row.botId}
                            className="hover:bg-[#FCFBF7]/[0.03] transition-colors"
                          >
                            <td className="py-3.5 pl-5 sm:pl-6 pr-2 font-mono-tabular text-xs text-[#8EB09C]">
                              {idx + 1}
                            </td>
                            <td className="py-3.5 px-3">
                              <div className="font-semibold text-[#FCFBF7] leading-snug">
                                {row.name}
                              </div>
                              <div className="text-xs text-[#9EC0AD] leading-snug">
                                {row.tagline}
                              </div>
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono-tabular text-[#CFE0D6]">
                              {row.matchesPlayed}
                            </td>
                            <td
                              title={`${row.outrightWins} outright wins`}
                              className={[
                                'py-3.5 px-3 text-right font-mono-tabular font-semibold',
                                isLeader ? 'text-[#E5C277]' : 'text-[#FCFBF7]',
                              ].join(' ')}
                            >
                              {row.winRatePct.toFixed(1)}%
                            </td>
                            <td
                              className={[
                                'py-3.5 px-3 text-right font-mono-tabular font-semibold',
                                isLeader ? 'text-[#E5C277]' : 'text-[#FCFBF7]',
                              ].join(' ')}
                            >
                              {row.avgMatchScore.toFixed(1)}
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono-tabular text-[#8FD8B4]">
                              {row.exactBidPct.toFixed(1)}%
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono-tabular text-[#F5B084]">
                              {row.overBidPct.toFixed(1)}%
                            </td>
                            <td className="py-3.5 px-3 text-right font-mono-tabular text-[#CFE0D6]">
                              {row.underBidPct.toFixed(1)}%
                            </td>
                            <td
                              className={`py-3.5 pl-3 pr-5 sm:pr-6 text-right font-mono-tabular ${diffColor}`}
                            >
                              {diffPrefix}
                              {row.avgBidDiff.toFixed(2)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Concise metric definitions footer */}
                <div className="px-5 sm:px-6 py-3.5 border-t border-[#FCFBF7]/10 text-xs text-[#8EB09C] flex flex-wrap gap-x-4 gap-y-1">
                  <span>Win % splits tied 1st place equally</span>
                  <span aria-hidden="true">·</span>
                  <span>Over-Bid = fell short of bid</span>
                  <span aria-hidden="true">·</span>
                  <span>Under-Bid = won extra tricks</span>
                  <span aria-hidden="true">·</span>
                  <span>Bid Diff = avg (bid − tricks won)</span>
                </div>
              </div>
            ) : (
              /* Empty state: shows live roster loaded from botTable.ts before first run */
              <div>
                <div className="px-5 sm:px-6 py-4 border-b border-[#FCFBF7]/10 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-lg font-semibold text-[#FCFBF7]">
                    Active Bot Roster
                  </h2>
                  <span className="text-xs sm:text-sm text-[#A5C4B2]">
                    Choose a format above and click Run Simulation to benchmark these bots
                  </span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left border-collapse">
                    <thead>
                      <tr className="border-b border-[#FCFBF7]/12 text-xs font-medium text-[#A5C4B2]">
                        <th className="py-3 pl-5 sm:pl-6 pr-3">Bot</th>
                        <th className="py-3 px-3">Bidding Model</th>
                        <th className="py-3 px-3">Prior-Bid Trigger</th>
                        <th className="py-3 px-3">Memory</th>
                        <th className="py-3 pl-3 pr-5 sm:pr-6">Play Style</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#FCFBF7]/8 text-sm">
                      {enabledBots.map((bot) => (
                        <tr key={bot.id} className="hover:bg-[#FCFBF7]/[0.03] transition-colors">
                          <td className="py-3 pl-5 sm:pl-6 pr-3">
                            <div className="font-semibold text-[#FCFBF7]">{bot.name}</div>
                            <div className="text-xs text-[#9EC0AD]">{bot.tagline}</div>
                          </td>
                          <td className="py-3 px-3 text-xs sm:text-sm text-[#D5E3DB] font-mono-tabular">
                            {describeBiddingStyle(bot)}
                          </td>
                          <td className="py-3 px-3 text-xs sm:text-sm text-[#CFE0D6]">
                            {bot.previousBidReaction.triggerMode === 'any-deviation'
                              ? `1+ prior bid`
                              : `${bot.previousBidReaction.minCount}+ same-side bids`}
                          </td>
                          <td className="py-3 px-3 text-xs sm:text-sm text-[#CFE0D6]">
                            {describeMemory(bot)}
                          </td>
                          <td className="py-3 pl-3 pr-5 sm:pr-6 text-xs sm:text-sm text-[#CFE0D6]">
                            {bot.play.trumpLeadStyle} · {bot.play.shortSuitMode}
                            {bot.play.bustedPlayStyle !== 'normal'
                              ? ` · ${bot.play.bustedPlayStyle}`
                              : ''}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </main>
      </div>
    </div>
  );
}
