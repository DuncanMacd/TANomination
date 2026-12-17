import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Bot,
  Check,
  Copy,
  LogOut,
  Minus,
  Play,
  Plus,
  User,
  UserPlus,
} from 'lucide-react';
import {
  BOT_PROFILES,
  MIN_HAND_SIZE,
  RULE_PRESETS,
  SUIT_META,
  SUIT_ORDER,
  getMaxHandSize,
  type PlayerCount,
  type RoomSnapshot,
  type RuleConfig,
  type Suit,
  type TrumpMode,
} from '../shared/gameTypes.ts';

interface RoomLobbyProps {
  snapshot: RoomSnapshot;
  error: string | null;
  onUpdateRules: (partial: Partial<RuleConfig>) => void;
  onToggleBot: (seatIndex: number) => void;
  onFillBots: () => void;
  onStartGame: () => void;
  onLeaveRoom: () => void;
}

const PLAYER_COUNTS: PlayerCount[] = [3, 4, 5, 6];
const TRUMP_MODES: { value: TrumpMode; label: string }[] = [
  { value: 'TURNED_CARD', label: 'Turned Card' },
  { value: 'ROTATING', label: 'Rotating' },
  { value: 'FIXED', label: 'Fixed Suit' },
  { value: 'NONE', label: 'No Trump' },
];

export function RoomLobby({
  snapshot,
  error,
  onUpdateRules,
  onToggleBot,
  onFillBots,
  onStartGame,
  onLeaveRoom,
}: RoomLobbyProps) {
  const [copied, setCopied] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?room=${snapshot.roomCode}`
      : '';

  useEffect(() => {
    if (!inviteUrl) return;
    let active = true;
    QRCode.toDataURL(inviteUrl, {
      width: 148,
      margin: 1,
      color: {
        dark: '#0A2E1D',
        light: '#FCFBF7',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [inviteUrl]);

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const { rules, seats, isHost } = snapshot;
  const maxHand = getMaxHandSize(rules.maxPlayers);
  const emptySeatCount = seats.filter((s) => !s.isBot && !s.name).length;
  const totalDealt = rules.maxPlayers * rules.handSize;
  const trumpCardCount = rules.trumpMode === 'TURNED_CARD' ? 1 : 0;
  const undealtCards = Math.max(0, 52 - totalDealt - trumpCardCount);

  return (
    <div className="min-h-full w-full felt-surface flex flex-col">
      {/* Compact Top Header */}
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between gap-4 border-b border-[#FCFBF7]/10">
        <div className="flex items-baseline gap-3 min-w-0">
          <span className="font-display text-xl sm:text-2xl font-semibold text-[#FCFBF7] whitespace-nowrap shrink-0">
            <span className="text-[#E5C277] mr-1">TA</span>Nomination
          </span>
          <span className="hidden sm:inline text-sm text-[#9EC0AD] truncate">
            Table Lobby · Room {snapshot.roomCode}
          </span>
        </div>

        <button
          type="button"
          onClick={onLeaveRoom}
          className="min-h-[44px] px-3.5 py-2 rounded-xl text-sm font-medium text-[#D5E3DB] hover:text-[#FCFBF7] hover:bg-[#FCFBF7]/10 flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Leave</span>
        </button>
      </header>

      {/* Main Lobby Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {error && (
          <div
            role="alert"
            className="mb-6 rounded-xl bg-[#7F1D1D]/55 border border-[#F87171]/40 px-4 py-3 text-sm text-[#FECACA]"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
          {/* Left Column: Invite & Seated Players */}
          <section className="lg:col-span-5 rounded-2xl bg-[#072617]/86 backdrop-blur-md border border-[#D9A441]/20 p-5 sm:p-6 shadow-[0_18px_48px_rgba(0,0,0,0.38)]">
            <div className="flex items-start justify-between gap-4 pb-5 border-b border-[#FCFBF7]/12">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#A5C4B2]">Room Code</p>
                <p className="mt-1 font-mono-tabular text-3xl sm:text-4xl font-semibold tracking-[0.22em] text-[#FCFBF7]">
                  {snapshot.roomCode}
                </p>
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="mt-3 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#11452B] hover:bg-[#175938] border border-[#FCFBF7]/15 text-xs sm:text-sm font-medium text-[#FCFBF7] inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                >
                  {copied ? (
                    <>
                      <Check className="w-4 h-4 text-[#10B981]" />
                      <span>Invite Link Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-[#E5C277]" />
                      <span>Copy Invite Link</span>
                    </>
                  )}
                </button>
              </div>

              {qrDataUrl && (
                <div className="shrink-0 flex flex-col items-center">
                  <div className="p-2 rounded-xl bg-[#FCFBF7] shadow-md">
                    <img
                      src={qrDataUrl}
                      alt={`QR code to join room ${snapshot.roomCode}`}
                      className="w-24 h-24 sm:w-28 sm:h-28 block"
                    />
                  </div>
                  <span className="mt-1.5 text-[11px] text-[#9EC0AD] text-center">
                    Scan on phone
                  </span>
                </div>
              )}
            </div>

            <div className="mt-5 flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#FCFBF7]">
                  Seats ({seats.filter((s) => s.isBot || s.name).length}/{rules.maxPlayers})
                </h2>
                <p className="text-xs text-[#9EC0AD] mt-0.5">
                  Order around the table runs clockwise
                </p>
              </div>

              {isHost && emptySeatCount > 0 && (
                <button
                  type="button"
                  onClick={onFillBots}
                  className="min-h-[44px] px-3 py-2 rounded-lg text-xs font-medium text-[#E5C277] hover:bg-[#D9A441]/12 transition-colors whitespace-nowrap cursor-pointer"
                >
                  Fill with Bots
                </button>
              )}
            </div>

            <ul className="mt-4 divide-y divide-[#FCFBF7]/10">
              {seats.map((seat) => {
                const isOccupiedHuman = !seat.isBot && Boolean(seat.name);
                const isMe = seat.seatIndex === snapshot.mySeatIndex;
                return (
                  <li
                    key={seat.seatIndex}
                    className="py-3 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={[
                          'w-9 h-9 rounded-full flex items-center justify-center shrink-0 border text-sm font-mono-tabular',
                          isOccupiedHuman
                            ? 'bg-[#124B30] border-[#D9A441]/45 text-[#FCFBF7]'
                            : seat.isBot
                            ? 'bg-[#0C3522] border-[#FCFBF7]/15 text-[#E5C277]'
                            : 'bg-[#051F13] border-dashed border-[#FCFBF7]/20 text-[#729380]',
                        ].join(' ')}
                      >
                        {seat.isBot ? (
                          <Bot className="w-4 h-4" />
                        ) : isOccupiedHuman ? (
                          <User className="w-4 h-4" />
                        ) : (
                          <span>{seat.seatIndex + 1}</span>
                        )}
                      </div>

                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[#FCFBF7] truncate">
                          {seat.name || `Open Seat ${seat.seatIndex + 1}`}
                        </p>
                        <p className="text-xs text-[#9EC0AD] truncate">
                          {isOccupiedHuman
                            ? [
                                isMe ? 'You' : null,
                                seat.isHost ? 'Host' : 'Player',
                                !seat.connected ? 'Reconnecting' : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')
                            : seat.isBot
                            ? `Bot · ${
                                BOT_PROFILES.find((p) => p.id === seat.botId)?.tagline ??
                                'AI opponent'
                              }`
                            : 'Waiting for player or bot'}
                        </p>
                      </div>
                    </div>

                    {isHost && !isOccupiedHuman && (
                      <button
                        type="button"
                        onClick={() => onToggleBot(seat.seatIndex)}
                        className="min-h-[44px] px-3 py-2 rounded-lg text-xs font-medium text-[#D5E3DB] hover:text-[#FCFBF7] hover:bg-[#FCFBF7]/10 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {seat.isBot ? (
                          <span>Remove</span>
                        ) : (
                          <>
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>Add Bot</span>
                          </>
                        )}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {/* Right Column: Table Rules Customizer */}
          <section className="lg:col-span-7 rounded-2xl bg-[#072617]/86 backdrop-blur-md border border-[#D9A441]/20 p-5 sm:p-6 shadow-[0_18px_48px_rgba(0,0,0,0.38)]">
            <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 border-b border-[#FCFBF7]/12">
              <h2 className="font-display text-xl font-semibold text-[#FCFBF7]">
                Table Rules
              </h2>
              <span className="text-xs text-[#9EC0AD]">
                {isHost ? 'Host controls · Synced live' : 'Configured by host'}
              </span>
            </div>

            {/* Starter Presets */}
            {isHost && (
              <div className="mt-4">
                <p className="text-xs font-medium text-[#A5C4B2] mb-2">Quick Presets</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {RULE_PRESETS.map((preset) => {
                    const isActive =
                      preset.rules.maxPlayers === rules.maxPlayers &&
                      preset.rules.handSize === rules.handSize &&
                      preset.rules.trumpMode === rules.trumpMode;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => onUpdateRules(preset.rules)}
                        className={[
                          'min-h-[44px] px-3 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer border',
                          isActive
                            ? 'bg-[#D9A441]/20 border-[#D9A441] text-[#FCFBF7]'
                            : 'bg-[#051F13]/80 border-[#FCFBF7]/12 text-[#CFE0D6] hover:border-[#FCFBF7]/30',
                        ].join(' ')}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="mt-6 space-y-6">
              {/* Player Count (3-6) */}
              <div>
                <div className="flex items-baseline justify-between gap-2 mb-2">
                  <span className="text-sm font-medium text-[#FCFBF7]">Players</span>
                  <span className="text-xs text-[#9EC0AD]">
                    3 to 6 seats · Max {maxHand} cards each
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2 p-1 rounded-xl bg-[#041A10]/90 border border-[#FCFBF7]/10">
                  {PLAYER_COUNTS.map((count) => {
                    const selected = rules.maxPlayers === count;
                    return (
                      <button
                        key={count}
                        type="button"
                        disabled={!isHost}
                        onClick={() => onUpdateRules({ maxPlayers: count })}
                        className={[
                          'min-h-[44px] rounded-lg text-sm font-semibold tabular-nums transition-colors whitespace-nowrap',
                          selected
                            ? 'bg-[#FCFBF7] text-[#092416] shadow-sm'
                            : 'text-[#B5CFC0] hover:text-[#FCFBF7]',
                          !isHost ? 'cursor-default' : 'cursor-pointer',
                        ].join(' ')}
                      >
                        {count} Players
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Starting Cards Per Hand */}
              <div>
                <div className="flex items-baseline justify-between gap-2 mb-2">
                  <span className="text-sm font-medium text-[#FCFBF7]">
                    Starting Cards Per Hand
                  </span>
                  <span className="text-xs font-mono-tabular text-[#E5C277]">
                    {rules.handSize} of {maxHand} max · {rules.handSize} rounds
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={!isHost || rules.handSize <= MIN_HAND_SIZE}
                    onClick={() =>
                      onUpdateRules({ handSize: Math.max(MIN_HAND_SIZE, rules.handSize - 1) })
                    }
                    aria-label="Decrease cards per hand"
                    className="w-11 h-11 rounded-xl bg-[#041A10]/90 border border-[#FCFBF7]/15 flex items-center justify-center text-[#FCFBF7] hover:border-[#D9A441] disabled:opacity-35 cursor-pointer shrink-0"
                  >
                    <Minus className="w-4 h-4" />
                  </button>

                  <input
                    type="range"
                    min={MIN_HAND_SIZE}
                    max={maxHand}
                    step={1}
                    disabled={!isHost}
                    value={rules.handSize}
                    onChange={(e) => onUpdateRules({ handSize: Number(e.target.value) })}
                    aria-label="Cards per hand"
                    className="flex-1 accent-[#D9A441] h-2 cursor-pointer disabled:cursor-default"
                  />

                  <button
                    type="button"
                    disabled={!isHost || rules.handSize >= maxHand}
                    onClick={() =>
                      onUpdateRules({ handSize: Math.min(maxHand, rules.handSize + 1) })
                    }
                    aria-label="Increase cards per hand"
                    className="w-11 h-11 rounded-xl bg-[#041A10]/90 border border-[#FCFBF7]/15 flex items-center justify-center text-[#FCFBF7] hover:border-[#D9A441] disabled:opacity-35 cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>

                <p className="mt-2 text-xs text-[#9EC0AD] tabular-nums">
                  Round 1 deals {totalDealt} ({rules.maxPlayers} × {rules.handSize})
                  {trumpCardCount > 0 ? ' · 1 turned trump' : ''}
                  {` · ${undealtCards} undealt`}
                </p>
                <p className="mt-1 text-xs text-[#8EB09C] tabular-nums">
                  Countdown: deals {rules.handSize}
                  {rules.handSize > 2 ? ` → ${rules.handSize - 1} → … → 1` : ' → 1'} card per player
                  · Dealer rotates clockwise each round
                </p>
              </div>

              {/* Trump Rule */}
              <div>
                <div className="flex items-baseline justify-between gap-2 mb-2">
                  <span className="text-sm font-medium text-[#FCFBF7]">Trump Suit</span>
                  <span className="text-xs text-[#9EC0AD]">
                    {rules.trumpMode === 'TURNED_CARD'
                      ? 'Next card after dealing flips face-up'
                      : rules.trumpMode === 'ROTATING'
                      ? 'Cycles ♠ ♥ ♣ ♦ each round'
                      : rules.trumpMode === 'FIXED'
                      ? `Always ${SUIT_META[rules.fixedTrumpSuit].label}`
                      : 'Highest card of led suit wins'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-1 rounded-xl bg-[#041A10]/90 border border-[#FCFBF7]/10">
                  {TRUMP_MODES.map((m) => {
                    const selected = rules.trumpMode === m.value;
                    return (
                      <button
                        key={m.value}
                        type="button"
                        disabled={!isHost}
                        onClick={() => onUpdateRules({ trumpMode: m.value })}
                        className={[
                          'min-h-[44px] px-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap',
                          selected
                            ? 'bg-[#FCFBF7] text-[#092416] shadow-sm'
                            : 'text-[#B5CFC0] hover:text-[#FCFBF7]',
                          !isHost ? 'cursor-default' : 'cursor-pointer',
                        ].join(' ')}
                      >
                        {m.label}
                      </button>
                    );
                  })}
                </div>

                {rules.trumpMode === 'FIXED' && (
                  <div className="mt-2.5 grid grid-cols-4 gap-2">
                    {SUIT_ORDER.map((suit: Suit) => {
                      const meta = SUIT_META[suit];
                      const selected = rules.fixedTrumpSuit === suit;
                      return (
                        <button
                          key={suit}
                          type="button"
                          disabled={!isHost}
                          onClick={() => onUpdateRules({ fixedTrumpSuit: suit })}
                          className={[
                            'min-h-[44px] rounded-xl border text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap',
                            selected
                              ? 'bg-[#FCFBF7] border-[#D9A441] text-[#181B20]'
                              : 'bg-[#041A10]/80 border-[#FCFBF7]/12 text-[#D5E3DB] hover:border-[#FCFBF7]/30',
                            !isHost ? 'cursor-default' : 'cursor-pointer',
                          ].join(' ')}
                        >
                          <span className={meta.isRed ? 'text-[#C81E2B]' : ''}>
                            {meta.symbol}
                          </span>
                          <span>{meta.label}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

            </div>

            {/* Scoring & Bidding Contract Summary */}
            <div className="mt-6 pt-5 border-t border-[#FCFBF7]/12 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="text-xs text-[#A5C4B2] leading-relaxed max-w-md">
                <span className="text-[#FCFBF7] font-medium">Contract scoring:</span> Exact bid
                scores <span className="font-mono-tabular text-[#FCFBF7]">10 + tricks</span>;
                missed bid scores tricks won. Dealer cannot make total bids equal the cards dealt each round.
              </div>

              {isHost ? (
                <button
                  type="button"
                  onClick={onStartGame}
                  className="min-h-[48px] px-6 py-3 rounded-xl bg-[#D9A441] hover:bg-[#E5B558] active:scale-[0.99] text-[#132018] font-semibold text-sm flex items-center justify-center gap-2 transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-lg"
                >
                  <Play className="w-4 h-4 shrink-0" />
                  <span>
                    {emptySeatCount > 0
                      ? `Deal with ${emptySeatCount} ${emptySeatCount === 1 ? 'Bot' : 'Bots'}`
                      : 'Deal Round 1'}
                  </span>
                </button>
              ) : (
                <span className="text-sm font-medium text-[#E5C277] whitespace-nowrap">
                  Waiting for host to deal…
                </span>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
