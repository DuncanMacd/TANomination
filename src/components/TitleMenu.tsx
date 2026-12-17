import { useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Minus,
  Play,
  Plus,
  Users,
} from 'lucide-react';
import {
  BOT_PROFILES,
  MIN_HAND_SIZE,
  getDefaultHandSize,
  getMaxHandSize,
  type Card,
  type PlayerCount,
} from '../shared/gameTypes.ts';
import { PlayingCard } from './PlayingCard.tsx';

interface TitleMenuProps {
  initialName: string;
  initialRoomCode: string;
  connected: boolean;
  busy: boolean;
  error: string | null;
  onCreateRoom: (playerName: string) => void;
  onQuickPlayBots: (playerName: string, botCount: number, handSize: number) => void;
  onJoinRoom: (playerName: string, roomCode: string) => void;
  onOpenSimulation?: () => void;
}

const SHOWCASE_CARDS: Card[] = [
  { id: 'demo-s-14', suit: 'spades', rank: 14 },
  { id: 'demo-h-13', suit: 'hearts', rank: 13 },
  { id: 'demo-d-12', suit: 'diamonds', rank: 12 },
];

const BOT_COUNT_OPTIONS = [2, 3, 4, 5] as const;

function formatBotNameList(names: string[]): string {
  if (names.length === 0) return 'the bot roster';
  if (names.length === 1) return names[0];
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

export function TitleMenu({
  initialName,
  initialRoomCode,
  connected,
  busy,
  error,
  onCreateRoom,
  onQuickPlayBots,
  onJoinRoom,
  onOpenSimulation,
}: TitleMenuProps) {
  const [name, setName] = useState(initialName);
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [showRules, setShowRules] = useState(false);
  const [soloSetupOpen, setSoloSetupOpen] = useState(false);
  const [botCount, setBotCount] = useState<2 | 3 | 4 | 5>(3);
  const [soloHandSize, setSoloHandSize] = useState<number>(10);
  const secretTapTimesRef = useRef<number[]>([]);

  const handleSecretTaTap = () => {
    if (!onOpenSimulation) return;
    const now = Date.now();
    const recent = secretTapTimesRef.current.filter((t) => now - t < 2500);
    recent.push(now);
    if (recent.length >= 5) {
      secretTapTimesRef.current = [];
      onOpenSimulation();
    } else {
      secretTapTimesRef.current = recent;
    }
  };

  const effectiveName = name.trim() || 'Player';
  const totalPlayers = (botCount + 1) as PlayerCount;
  const maxSoloHand = getMaxHandSize(totalPlayers);

  const handleSelectBotCount = (count: 2 | 3 | 4 | 5) => {
    setBotCount(count);
    const nextTotal = (count + 1) as PlayerCount;
    setSoloHandSize(getDefaultHandSize(nextTotal));
  };

  const handleJoinSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!roomCode.trim()) return;
    onJoinRoom(effectiveName, roomCode.trim().toUpperCase());
  };

  return (
    <div className="min-h-full w-full felt-surface flex flex-col items-center justify-center px-4 py-8 sm:px-6 lg:px-10">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
        {/* Left editorial parlor showcase */}
        <div className="lg:col-span-6 flex flex-col items-center lg:items-start text-center lg:text-left">
          <div className="flex items-center justify-center lg:justify-start -space-x-5 mb-6" aria-hidden="true">
            <div className="-rotate-12 translate-y-2">
              <PlayingCard card={SHOWCASE_CARDS[0]} size="sm" />
            </div>
            <div className="z-10 -translate-y-1">
              <PlayingCard card={SHOWCASE_CARDS[1]} size="sm" isTrump />
            </div>
            <div className="rotate-12 translate-y-2">
              <PlayingCard card={SHOWCASE_CARDS[2]} size="sm" />
            </div>
          </div>

          <h1
            aria-label="TA Nomination"
            className="font-display text-5xl sm:text-6xl lg:text-[4.25rem] font-semibold tracking-tight text-[#FCFBF7] leading-none pt-3"
          >
            <span
              onClick={handleSecretTaTap}
              className="relative inline-block select-none"
            >
              <span
                aria-hidden="true"
                className="absolute -top-[0.36em] -left-[0.18em] -rotate-[14deg] font-display text-[0.45em] font-bold tracking-[0.06em] text-[#E5C277] drop-shadow-[0_2px_8px_rgba(3,20,12,0.92)] select-none"
              >
                TA
              </span>
              N
            </span>
            omination
          </h1>

          <p className="mt-3 text-base sm:text-lg text-[#D5E3DB] max-w-md leading-relaxed">
            A contract trick-taking card table for 3 to 6 players. Bid your tricks,
            follow suit, and drag cards directly onto the felt from any phone or computer.
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-center lg:justify-start gap-x-3 gap-y-1 text-xs sm:text-sm text-[#A5C4B2]">
            <span>3 to 6 Players</span>
            <span aria-hidden="true">·</span>
            <span>Turned Trump Card</span>
            <span aria-hidden="true">·</span>
            <span>Dealer Bid Rule</span>
            <span aria-hidden="true">·</span>
            <span>{BOT_PROFILES.length} Distinct Bot Personalities</span>
          </div>

          <button
            type="button"
            onClick={() => setShowRules((v) => !v)}
            className="mt-6 inline-flex items-center gap-2 text-sm font-medium text-[#E5C277] hover:text-[#FCFBF7] transition-colors min-h-[44px] whitespace-nowrap cursor-pointer"
          >
            <span>{showRules ? 'Hide rules summary' : 'Read the rules'}</span>
            {showRules ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>

          {showRules && (
            <div className="mt-2 w-full max-w-md text-left text-sm text-[#D5E3DB] space-y-2.5 border-t border-[#FCFBF7]/15 pt-4">
              <p>
                <strong className="text-[#FCFBF7] font-semibold">Deal &amp; Trumps:</strong>{' '}
                Each player starts with an equal hand and the next card turns face-up for trumps. Each round deals 1 fewer card until the final 1-card round.
              </p>
              <p>
                <strong className="text-[#FCFBF7] font-semibold">Bidding:</strong>{' '}
                Starting left of the dealer, bid how many tricks you expect to win (0 is allowed). The dealer cannot choose the bid that makes total bids equal the cards dealt.
              </p>
              <p>
                <strong className="text-[#FCFBF7] font-semibold">Play &amp; Scoring:</strong>{' '}
                Follow the led suit if you can; otherwise trump or discard. Hit your exact bid for <span className="font-mono-tabular text-[#FCFBF7]">10 + tricks</span> points; miss it and you score only the tricks you won.
              </p>
            </div>
          )}
        </div>

        {/* Right parlor entry panel */}
        <div className="lg:col-span-6 w-full max-w-md mx-auto lg:ml-auto">
          <div className="rounded-2xl bg-[#072617]/88 backdrop-blur-md border border-[#D9A441]/25 p-6 sm:p-8 shadow-[0_24px_60px_rgba(0,0,0,0.45)]">
            {soloSetupOpen ? (
              <div>
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setSoloSetupOpen(false)}
                    className="min-h-[44px] -ml-2 px-2 rounded-lg text-sm font-medium text-[#B4CEBF] hover:text-[#FCFBF7] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back</span>
                  </button>
                  <span className="text-xs text-[#9EC0AD] tabular-nums">
                    {totalPlayers} players total
                  </span>
                </div>

                <h2 className="mt-2 font-display text-2xl font-semibold text-[#FCFBF7]">
                  Solo vs. Bots
                </h2>
                <p className="mt-1 text-xs text-[#A5C4B2] leading-relaxed">
                  Choose how many opponents to face. Bots are picked randomly from{' '}
                  {formatBotNameList(BOT_PROFILES.map((b) => b.name))}—excluding your own name.
                </p>

                <div className="mt-5">
                  <label
                    htmlFor="solo-player-name"
                    className="block text-sm font-medium text-[#CFE0D6] mb-1.5"
                  >
                    Your Display Name
                  </label>
                  <input
                    id="solo-player-name"
                    type="text"
                    maxLength={18}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Duncan"
                    autoComplete="nickname"
                    className="w-full min-h-[48px] rounded-xl bg-[#041A10]/85 border border-[#FCFBF7]/15 px-4 text-base text-[#FCFBF7] placeholder:text-[#7E9E8C] focus:outline-none focus:border-[#D9A441] transition-colors"
                  />
                </div>

                <div className="mt-5">
                  <div className="flex items-baseline justify-between gap-2 mb-2">
                    <span className="text-sm font-medium text-[#FCFBF7]">Number of Bots</span>
                    <span className="text-xs text-[#9EC0AD]">2 to 5 opponents</span>
                  </div>
                  <div className="grid grid-cols-4 gap-2 p-1 rounded-xl bg-[#041A10]/90 border border-[#FCFBF7]/10">
                    {BOT_COUNT_OPTIONS.map((count) => {
                      const selected = botCount === count;
                      return (
                        <button
                          key={count}
                          type="button"
                          onClick={() => handleSelectBotCount(count)}
                          className={[
                            'min-h-[44px] rounded-lg text-sm font-semibold tabular-nums transition-colors whitespace-nowrap cursor-pointer',
                            selected
                              ? 'bg-[#FCFBF7] text-[#092416] shadow-sm'
                              : 'text-[#B5CFC0] hover:text-[#FCFBF7]',
                          ].join(' ')}
                        >
                          {count} Bots
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="mt-5">
                  <div className="flex items-baseline justify-between gap-2 mb-2">
                    <span className="text-sm font-medium text-[#FCFBF7]">Starting Cards</span>
                    <span className="text-xs font-mono-tabular text-[#E5C277]">
                      {soloHandSize} of {maxSoloHand} max
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={soloHandSize <= MIN_HAND_SIZE}
                      onClick={() =>
                        setSoloHandSize((h) => Math.max(MIN_HAND_SIZE, h - 1))
                      }
                      aria-label="Decrease starting cards"
                      className="w-11 h-11 rounded-xl bg-[#041A10]/90 border border-[#FCFBF7]/15 flex items-center justify-center text-[#FCFBF7] hover:border-[#D9A441] disabled:opacity-35 cursor-pointer shrink-0"
                    >
                      <Minus className="w-4 h-4" />
                    </button>

                    <input
                      type="range"
                      min={MIN_HAND_SIZE}
                      max={maxSoloHand}
                      step={1}
                      value={soloHandSize}
                      onChange={(e) => setSoloHandSize(Number(e.target.value))}
                      aria-label="Starting cards per hand"
                      className="flex-1 accent-[#D9A441] h-2 cursor-pointer"
                    />

                    <button
                      type="button"
                      disabled={soloHandSize >= maxSoloHand}
                      onClick={() =>
                        setSoloHandSize((h) => Math.min(maxSoloHand, h + 1))
                      }
                      aria-label="Increase starting cards"
                      className="w-11 h-11 rounded-xl bg-[#041A10]/90 border border-[#FCFBF7]/15 flex items-center justify-center text-[#FCFBF7] hover:border-[#D9A441] disabled:opacity-35 cursor-pointer shrink-0"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="mt-1.5 text-xs text-[#9EC0AD] tabular-nums">
                    {soloHandSize} rounds · Counts down {soloHandSize} to 1 card
                  </p>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="mt-4 rounded-xl bg-[#7F1D1D]/45 border border-[#F87171]/40 px-4 py-3 text-sm text-[#FECACA]"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="button"
                  disabled={!connected || busy}
                  onClick={() =>
                    onQuickPlayBots(effectiveName, botCount, Math.min(soloHandSize, maxSoloHand))
                  }
                  className="mt-6 w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#D9A441] hover:bg-[#E5B558] active:scale-[0.99] disabled:opacity-50 text-[#132018] font-semibold text-sm flex items-center justify-center gap-2 transition-all whitespace-nowrap cursor-pointer"
                >
                  <Play className="w-4 h-4 shrink-0" />
                  <span>Deal Against {botCount} Bots</span>
                </button>
              </div>
            ) : (
              <div>
                <div className="flex items-baseline justify-between gap-4">
                  <h2 className="font-display text-2xl font-semibold text-[#FCFBF7]">
                    Take a Seat
                  </h2>
                  {!connected && (
                    <span className="text-xs text-[#E5C277] whitespace-nowrap">
                      Connecting…
                    </span>
                  )}
                </div>

                <div className="mt-5">
                  <label
                    htmlFor="player-name"
                    className="block text-sm font-medium text-[#CFE0D6] mb-1.5"
                  >
                    Your Display Name
                  </label>
                  <input
                    id="player-name"
                    type="text"
                    maxLength={18}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Duncan"
                    autoComplete="nickname"
                    className="w-full min-h-[48px] rounded-xl bg-[#041A10]/85 border border-[#FCFBF7]/15 px-4 text-base text-[#FCFBF7] placeholder:text-[#7E9E8C] focus:outline-none focus:border-[#D9A441] transition-colors"
                  />
                </div>

                {error && (
                  <div
                    role="alert"
                    className="mt-4 rounded-xl bg-[#7F1D1D]/45 border border-[#F87171]/40 px-4 py-3 text-sm text-[#FECACA]"
                  >
                    {error}
                  </div>
                )}

                <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    disabled={!connected || busy}
                    onClick={() => onCreateRoom(effectiveName)}
                    className="min-h-[48px] px-4 py-3 rounded-xl bg-[#D9A441] hover:bg-[#E5B558] active:scale-[0.99] disabled:opacity-50 text-[#132018] font-semibold text-sm flex items-center justify-center gap-2 transition-all whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span>Create Table</span>
                  </button>

                  <button
                    type="button"
                    disabled={!connected || busy}
                    onClick={() => setSoloSetupOpen(true)}
                    className="min-h-[48px] px-4 py-3 rounded-xl bg-[#134E32] hover:bg-[#196240] active:scale-[0.99] disabled:opacity-50 border border-[#FCFBF7]/15 text-[#FCFBF7] font-semibold text-sm flex items-center justify-center gap-2 transition-all whitespace-nowrap cursor-pointer"
                  >
                    <Play className="w-4 h-4 shrink-0" />
                    <span>Solo vs. Bots</span>
                  </button>
                </div>

                <div className="my-6 flex items-center gap-3 text-xs text-[#8EB09C]">
                  <div className="h-px flex-1 bg-[#FCFBF7]/12" />
                  <span>or join with a room code</span>
                  <div className="h-px flex-1 bg-[#FCFBF7]/12" />
                </div>

                <form onSubmit={handleJoinSubmit} className="flex items-stretch gap-2.5">
                  <input
                    type="text"
                    maxLength={4}
                    value={roomCode}
                    onChange={(e) =>
                      setRoomCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                    }
                    placeholder="ABCD"
                    aria-label="4-letter room code"
                    className="flex-1 min-w-0 min-h-[48px] rounded-xl bg-[#041A10]/85 border border-[#FCFBF7]/15 px-4 text-center font-mono-tabular text-lg tracking-[0.25em] uppercase text-[#FCFBF7] placeholder:text-[#6B8B79] focus:outline-none focus:border-[#D9A441] transition-colors"
                  />
                  <button
                    type="submit"
                    disabled={!connected || busy || roomCode.trim().length < 4}
                    className="min-h-[48px] px-5 rounded-xl bg-[#FCFBF7] hover:bg-[#EFECE3] disabled:opacity-40 text-[#0B2618] font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Users className="w-4 h-4 shrink-0" />
                    <span>Join</span>
                  </button>
                </form>

                <p className="mt-5 text-xs text-[#8EB09C] leading-relaxed">
                  Testing on one PC? Open extra tabs in this browser to play as separate players,
                  or scan the lobby QR code from a phone.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
