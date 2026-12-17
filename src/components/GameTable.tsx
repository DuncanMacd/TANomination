import { useCallback, useMemo, useRef, useState } from 'react';
import {
  Bot,
  ListOrdered,
  LogOut,
  Settings2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  SUIT_META,
  type Card,
  type PublicSeat,
  type RoomSnapshot,
} from '../shared/gameTypes.ts';
import { BiddingPanel } from './BiddingPanel.tsx';
import { DraggableHand } from './DraggableHand.tsx';
import { CardBack, PlayingCard } from './PlayingCard.tsx';
import { RoundScoreModal } from './RoundScoreModal.tsx';
import { ScoreSheet } from './ScoreSheet.tsx';

interface GameTableProps {
  snapshot: RoomSnapshot;
  muted: boolean;
  connected: boolean;
  onToggleMute: () => void;
  onPlaceBid: (bid: number) => void;
  onPlayCard: (cardId: string) => void;
  onNextRound: () => void;
  onRestartMatch: () => void;
  onReturnToLobby: () => void;
  onLeaveRoom: () => void;
}

/**
 * Returns clockwise perimeter positions (percent x, y) for 2 to 5 opponents
 * around the desktop emerald felt table (with the local player anchored at South).
 */
function getDesktopOpponentPositions(
  opponentCount: number
): Array<{ left: string; top: string }> {
  switch (opponentCount) {
    case 2: // 3 players
      return [
        { left: '18%', top: '26%' },
        { left: '82%', top: '26%' },
      ];
    case 3: // 4 players
      return [
        { left: '11%', top: '48%' },
        { left: '50%', top: '12%' },
        { left: '89%', top: '48%' },
      ];
    case 4: // 5 players
      return [
        { left: '11%', top: '54%' },
        { left: '29%', top: '14%' },
        { left: '71%', top: '14%' },
        { left: '89%', top: '54%' },
      ];
    default: // 6 players (5 opponents)
      return [
        { left: '10%', top: '58%' },
        { left: '20%', top: '18%' },
        { left: '50%', top: '10%' },
        { left: '80%', top: '18%' },
        { left: '90%', top: '58%' },
      ];
  }
}

export function GameTable({
  snapshot,
  muted,
  connected,
  onToggleMute,
  onPlaceBid,
  onPlayCard,
  onNextRound,
  onRestartMatch,
  onReturnToLobby,
  onLeaveRoom,
}: GameTableProps) {
  const dropZoneRef = useRef<HTMLDivElement | null>(null);
  const [dragVisual, setDragVisual] = useState({ dragging: false, overDropZone: false });
  const [ruleHint, setRuleHint] = useState<string | null>(null);
  const [showScoreDrawer, setShowScoreDrawer] = useState(false);

  const hintTimerRef = useRef<number | null>(null);

  const showTempHint = useCallback((msg: string) => {
    setRuleHint(msg);
    if (hintTimerRef.current) {
      window.clearTimeout(hintTimerRef.current);
    }
    hintTimerRef.current = window.setTimeout(() => {
      setRuleHint(null);
      hintTimerRef.current = null;
    }, 2400);
  }, []);

  const handleInvalidCardAttempt = useCallback(
    (_card: Card) => {
      if (snapshot.ledSuit) {
        const suit = SUIT_META[snapshot.ledSuit];
        showTempHint(`Must follow ${suit.symbol} ${suit.label}`);
      } else {
        showTempHint('Wait for your turn to play');
      }
    },
    [snapshot.ledSuit, showTempHint]
  );

  const handleDragStateChange = useCallback((dragging: boolean, overDropZone: boolean) => {
    setDragVisual((prev) =>
      prev.dragging === dragging && prev.overDropZone === overDropZone
        ? prev
        : { dragging, overDropZone }
    );
  }, []);

  // Order opponents clockwise starting from the seat to our left
  const opponents = useMemo(() => {
    const total = snapshot.seats.length;
    const list: PublicSeat[] = [];
    for (let offset = 1; offset < total; offset++) {
      const idx = (snapshot.mySeatIndex + offset) % total;
      list.push(snapshot.seats[idx]);
    }
    return list;
  }, [snapshot.seats, snapshot.mySeatIndex]);

  const mySeat = snapshot.seats[snapshot.mySeatIndex];
  const activeSeat = snapshot.seats[snapshot.activeTurnIndex];
  const isMyPlayTurn =
    snapshot.phase === 'PLAYING' && snapshot.activeTurnIndex === snapshot.mySeatIndex;
  const isMyBidTurn =
    snapshot.phase === 'BIDDING' && snapshot.activeTurnIndex === snapshot.mySeatIndex;

  const trumpMeta = snapshot.trumpSuit ? SUIT_META[snapshot.trumpSuit] : null;
  const desktopPositions = getDesktopOpponentPositions(opponents.length);

  const renderSeatCard = (seat: PublicSeat, compact: boolean) => {
    const isActive =
      (snapshot.phase === 'BIDDING' || snapshot.phase === 'PLAYING') &&
      snapshot.activeTurnIndex === seat.seatIndex;
    const isDealer = snapshot.dealerIndex === seat.seatIndex;
    const isTrickWinner =
      snapshot.phase === 'TRICK_RESOLVE' &&
      snapshot.trickWinnerSeatIndex === seat.seatIndex;

    const contractStatus =
      seat.bid === null
        ? 'Bidding'
        : `${seat.tricksWon} / ${seat.bid}`;

    const bidMet = seat.bid !== null && seat.tricksWon === seat.bid;
    const bidBust = seat.bid !== null && seat.tricksWon > seat.bid;

    return (
      <div
        className={[
          'rounded-xl backdrop-blur-md transition-all duration-150',
          compact ? 'px-2.5 py-1.5 min-w-0' : 'px-3.5 py-2.5 w-[164px]',
          isTrickWinner
            ? 'bg-[#2C240E]/90 border border-[#D9A441] shadow-[0_0_20px_rgba(217,164,65,0.4)]'
            : isActive
            ? 'bg-[#0C3723]/92 border border-[#D9A441] shadow-[0_0_16px_rgba(217,164,65,0.25)]'
            : 'bg-[#062214]/82 border border-[#FCFBF7]/14',
        ].join(' ')}
      >
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <div className="flex items-center gap-1.5 min-w-0">
            {seat.isBot && (
              <Bot className="w-3.5 h-3.5 text-[#9EC0AD] shrink-0" aria-label="Bot" />
            )}
            <span className="text-xs sm:text-sm font-semibold text-[#FCFBF7] truncate">
              {seat.name}
            </span>
          </div>

          {isDealer && (
            <span
              className="w-5 h-5 rounded-full bg-[#D9A441] text-[#132018] text-[10px] font-bold flex items-center justify-center shrink-0"
              title="Dealer"
            >
              D
            </span>
          )}
        </div>

        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] sm:text-xs tabular-nums">
          <span
            className={
              bidBust
                ? 'text-[#FCA5A5] font-medium'
                : bidMet
                ? 'text-[#34D399] font-medium'
                : 'text-[#B4CEBF]'
            }
          >
            {seat.bid !== null ? `Won ${contractStatus}` : 'Bid —'}
          </span>
          <span className="font-mono-tabular text-[#E5C277]">{seat.totalScore} pts</span>
        </div>

        {!compact && (
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#8EB09C]">
            <span>
              {seat.cardCount} {seat.cardCount === 1 ? 'card' : 'cards'}
            </span>
            <span>
              {!seat.connected
                ? 'Reconnecting'
                : isActive
                ? snapshot.phase === 'BIDDING'
                  ? 'Bidding…'
                  : 'Playing…'
                : isTrickWinner
                ? 'Won trick'
                : ''}
            </span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="h-dvh w-full felt-surface flex flex-col overflow-hidden select-none">
      {/* Compact Single-Row Top HUD (stays well below 15% mobile viewport cap) */}
      <header className="shrink-0 h-12 sm:h-14 px-3 sm:px-6 bg-[#051F13]/82 backdrop-blur-md border-b border-[#FCFBF7]/12 flex items-center justify-between gap-3 z-30">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 text-xs sm:text-sm">
          <span className="font-mono-tabular font-semibold text-[#FCFBF7] tracking-wider whitespace-nowrap shrink-0">
            {snapshot.roomCode}
          </span>
          <span className="text-[#FCFBF7]/30" aria-hidden="true">·</span>
          <span className="text-[#CFE0D6] tabular-nums whitespace-nowrap shrink-0">
            R{snapshot.roundNumber}/{snapshot.totalRounds}
          </span>
          <span className="text-[#FCFBF7]/30" aria-hidden="true">·</span>
          <span className="text-[#E5C277] tabular-nums whitespace-nowrap shrink-0">
            {snapshot.currentHandSize} {snapshot.currentHandSize === 1 ? 'card' : 'cards'}
          </span>
          <span className="text-[#FCFBF7]/30" aria-hidden="true">·</span>
          <span className="whitespace-nowrap shrink-0 font-medium text-[#FCFBF7]">
            {trumpMeta ? (
              <>
                <span className={trumpMeta.isRed ? 'text-[#F87171]' : 'text-[#FCFBF7]'}>
                  {trumpMeta.symbol}
                </span>{' '}
                <span className="hidden xs:inline">{trumpMeta.label}</span>
              </>
            ) : (
              'No Trump'
            )}
          </span>
          {snapshot.phase !== 'BIDDING' && (
            <>
              <span className="hidden md:inline text-[#FCFBF7]/30" aria-hidden="true">·</span>
              <span className="hidden md:inline text-[#9EC0AD] tabular-nums whitespace-nowrap">
                Total Bids: {snapshot.totalBidsSoFar} / {snapshot.currentHandSize}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {!connected && (
            <span className="mr-2 text-xs font-medium text-[#FCD34D] whitespace-nowrap">
              Reconnecting…
            </span>
          )}

          <button
            type="button"
            onClick={() => setShowScoreDrawer(true)}
            aria-label="Open scoreboard"
            className="min-h-[44px] min-w-[44px] px-2.5 rounded-lg text-[#D5E3DB] hover:text-[#FCFBF7] hover:bg-[#FCFBF7]/10 flex items-center justify-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
          >
            <ListOrdered className="w-4 h-4" />
            <span className="hidden sm:inline">Scores</span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
            className="min-h-[44px] min-w-[44px] rounded-lg text-[#D5E3DB] hover:text-[#FCFBF7] hover:bg-[#FCFBF7]/10 flex items-center justify-center transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>

          {snapshot.isHost && (
            <button
              type="button"
              onClick={onReturnToLobby}
              aria-label="Return to table lobby"
              title="Table Lobby & Rules"
              className="min-h-[44px] min-w-[44px] px-2.5 rounded-lg text-[#D5E3DB] hover:text-[#FCFBF7] hover:bg-[#FCFBF7]/10 flex items-center justify-center gap-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer"
            >
              <Settings2 className="w-4 h-4" />
              <span className="hidden sm:inline">Lobby</span>
            </button>
          )}

          <button
            type="button"
            onClick={onLeaveRoom}
            aria-label="Leave table"
            title="Leave Table"
            className="min-h-[44px] min-w-[44px] rounded-lg text-[#D5E3DB] hover:text-[#FCA5A5] hover:bg-[#FCFBF7]/10 flex items-center justify-center transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Mobile & Tablet Compact Opponent Strip (< lg) */}
      <div className="lg:hidden shrink-0 px-3 pt-2.5 pb-1 z-20">
        <div
          className={[
            'grid gap-1.5 max-w-2xl mx-auto',
            opponents.length === 2
              ? 'grid-cols-2'
              : opponents.length === 3
              ? 'grid-cols-3'
              : opponents.length === 4
              ? 'grid-cols-2 sm:grid-cols-4'
              : 'grid-cols-3 sm:grid-cols-5',
          ].join(' ')}
        >
          {opponents.map((seat) => (
            <div key={seat.seatIndex}>{renderSeatCard(seat, true)}</div>
          ))}
        </div>
      </div>

      {/* Main Felt Playing Arena */}
      <main className="relative flex-1 min-h-0 w-full max-w-[1400px] mx-auto px-3 sm:px-6 flex items-center justify-center">
        {/* Desktop Perimeter Opponents (lg+) */}
        <div className="hidden lg:block pointer-events-none absolute inset-0">
          {opponents.map((seat, idx) => {
            const pos = desktopPositions[idx] ?? { left: '50%', top: '12%' };
            const visibleBacks = Math.min(5, seat.cardCount);
            return (
              <div
                key={seat.seatIndex}
                style={{ left: pos.left, top: pos.top }}
                className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1.5 pointer-events-auto"
              >
                {renderSeatCard(seat, false)}
                {visibleBacks > 0 && (
                  <div className="flex items-center -space-x-7 opacity-90" aria-hidden="true">
                    {Array.from({ length: visibleBacks }).map((_, i) => (
                      <CardBack key={i} size="xs" />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Center Table: Turned Trump Deck Stub + Active Trick Drop Zone / Bidding Panel */}
        <div className="relative z-10 w-full flex flex-col items-center justify-center gap-3">
          {snapshot.phase === 'BIDDING' ? (
            <div className="w-full flex flex-col sm:flex-row items-center justify-center gap-4 px-2">
              {snapshot.turnedTrumpCard && (
                <div className="flex sm:flex-col items-center gap-2.5 shrink-0">
                  <div className="relative flex items-center">
                    {snapshot.undealtCount > 0 && (
                      <div className="-mr-7 rotate-[-6deg] opacity-85" aria-hidden="true">
                        <CardBack size="sm" />
                      </div>
                    )}
                    <div className="relative z-10 rotate-[3deg]">
                      <PlayingCard card={snapshot.turnedTrumpCard} size="sm" isTrump />
                    </div>
                  </div>
                  <div className="text-left sm:text-center">
                    <p className="text-xs font-semibold text-[#E5C277]">Turned Trump</p>
                    <p className="text-[11px] text-[#A5C4B2]">
                      {trumpMeta ? `${trumpMeta.symbol} ${trumpMeta.label}` : 'No Trump'}
                    </p>
                  </div>
                </div>
              )}

              <BiddingPanel snapshot={snapshot} onPlaceBid={onPlaceBid} />
            </div>
          ) : (
            <div className="w-full max-w-2xl flex flex-col items-center justify-center gap-2.5">
              {/* Trick Winner Announcement or Subtle Trick Metadata */}
              <div className="min-h-[26px] flex items-center justify-center text-center">
                {snapshot.phase === 'TRICK_RESOLVE' && snapshot.trickWinnerName ? (
                  <p className="font-display text-base sm:text-lg font-semibold text-[#E5C277]">
                    {snapshot.trickWinnerName} won trick {snapshot.trickNumber}
                  </p>
                ) : snapshot.ledSuit ? (
                  <p className="text-xs sm:text-sm text-[#B4CEBF]">
                    Trick {snapshot.trickNumber} of {snapshot.currentHandSize}
                    <span aria-hidden="true"> · </span>
                    Led suit:{' '}
                    <span className="font-semibold text-[#FCFBF7]">
                      {SUIT_META[snapshot.ledSuit].symbol} {SUIT_META[snapshot.ledSuit].label}
                    </span>
                  </p>
                ) : (
                  <p className="text-xs sm:text-sm text-[#B4CEBF]">
                    Trick {snapshot.trickNumber} of {snapshot.currentHandSize}
                    <span aria-hidden="true"> · </span>
                    {isMyPlayTurn
                      ? 'Your lead — drag any card onto the table'
                      : `${activeSeat?.name ?? 'Player'} leads`}
                  </p>
                )}
              </div>

              {/* Drop Zone + Turned Trump Stub Row */}
              <div className="w-full flex items-center justify-center gap-3 sm:gap-6">
                {/* Active Center Trick Drop Zone */}
                <div
                  ref={dropZoneRef}
                  className={[
                    'relative flex-1 max-w-[460px] min-h-[152px] sm:min-h-[196px] rounded-3xl px-3 py-4 flex flex-col items-center justify-center transition-all duration-150',
                    dragVisual.overDropZone
                      ? 'bg-[#10B981]/18 border-2 border-dashed border-[#34D399] shadow-[0_0_32px_rgba(16,185,129,0.28)] scale-[1.01]'
                      : dragVisual.dragging
                      ? 'bg-[#D9A441]/10 border-2 border-dashed border-[#D9A441]/75'
                      : 'bg-[#051F13]/32 border border-[#FCFBF7]/12',
                  ].join(' ')}
                >
                  {snapshot.currentTrick.length === 0 ? (
                    <div className="text-center pointer-events-none px-4">
                      <p className="text-sm font-medium text-[#D5E3DB]">
                        {dragVisual.overDropZone
                          ? 'Release to play card'
                          : isMyPlayTurn
                          ? 'Drop a card here to lead'
                          : 'Waiting for lead card…'}
                      </p>
                      {isMyPlayTurn && !dragVisual.dragging && (
                        <p className="mt-1 text-xs text-[#8EB09C]">
                          Drag from your hand or double-tap a card
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
                      {snapshot.currentTrick.map((play) => {
                        const isWinningCard =
                          snapshot.phase === 'TRICK_RESOLVE' &&
                          snapshot.winningCardId === play.card.id;
                        return (
                          <div
                            key={play.card.id}
                            className="flex flex-col items-center gap-1 transition-transform duration-150"
                          >
                            <PlayingCard
                              card={play.card}
                              size={snapshot.rules.maxPlayers >= 5 ? 'sm' : 'md'}
                              isTrump={
                                snapshot.trumpSuit !== null &&
                                play.card.suit === snapshot.trumpSuit
                              }
                              isWinner={isWinningCard}
                            />
                            <span
                              className={[
                                'text-[11px] font-medium max-w-[72px] truncate',
                                isWinningCard ? 'text-[#E5C277] font-semibold' : 'text-[#CFE0D6]',
                              ].join(' ')}
                            >
                              {play.playerName}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {dragVisual.overDropZone && snapshot.currentTrick.length > 0 && (
                    <div className="mt-2 text-xs font-semibold text-[#6EE7B7] pointer-events-none">
                      Release to play
                    </div>
                  )}
                </div>

                {/* Turned Trump Card & Undealt Stub (compact side display) */}
                {snapshot.turnedTrumpCard && (
                  <div className="hidden sm:flex flex-col items-center gap-1.5 shrink-0">
                    <div className="relative flex items-center">
                      {snapshot.undealtCount > 0 && (
                        <div className="-mr-7 -rotate-6 opacity-80" aria-hidden="true">
                          <CardBack size="xs" />
                        </div>
                      )}
                      <div className="relative z-10 rotate-3">
                        <PlayingCard card={snapshot.turnedTrumpCard} size="xs" isTrump />
                      </div>
                    </div>
                    <span className="text-[11px] text-[#E5C277] font-medium whitespace-nowrap">
                      Trump {trumpMeta?.symbol}
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>

      {/* Bottom Player Status & Ergonomic Drag-and-Drop Hand */}
      <footer className="shrink-0 z-20 bg-gradient-to-t from-[#041A10]/95 via-[#051F13]/78 to-transparent pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        {/* Inline Rule Hint or Turn Status */}
        <div className="max-w-4xl mx-auto px-4 mb-1.5 flex items-center justify-between gap-3 text-xs sm:text-sm">
          <div className="flex items-center gap-2 min-w-0">
            {mySeat && (
              <>
                <span className="font-semibold text-[#FCFBF7] truncate">
                  {mySeat.name}
                </span>
                {snapshot.dealerIndex === snapshot.mySeatIndex && (
                  <span
                    className="w-5 h-5 rounded-full bg-[#D9A441] text-[#132018] text-[10px] font-bold flex items-center justify-center shrink-0"
                    title="You are the dealer"
                  >
                    D
                  </span>
                )}
                <span className="text-[#FCFBF7]/30" aria-hidden="true">·</span>
                <span className="tabular-nums text-[#CFE0D6] whitespace-nowrap">
                  {mySeat.bid !== null
                    ? `Won ${mySeat.tricksWon} / Bid ${mySeat.bid}`
                    : 'Bid —'}
                </span>
                <span className="hidden sm:inline text-[#FCFBF7]/30" aria-hidden="true">·</span>
                <span className="hidden sm:inline font-mono-tabular text-[#E5C277] whitespace-nowrap">
                  {mySeat.totalScore} pts
                </span>
              </>
            )}
          </div>

          <div className="text-right min-w-0">
            {ruleHint ? (
              <span role="status" className="font-semibold text-[#FCA5A5] whitespace-nowrap">
                {ruleHint}
              </span>
            ) : isMyPlayTurn ? (
              <span className="font-semibold text-[#E5C277] whitespace-nowrap">
                Your turn · Drag card to table
              </span>
            ) : isMyBidTurn ? (
              <span className="font-semibold text-[#E5C277] whitespace-nowrap">
                Your turn to bid
              </span>
            ) : snapshot.phase === 'PLAYING' ? (
              <span className="text-[#9EC0AD] truncate">
                {activeSeat?.name}&apos;s turn…
              </span>
            ) : null}
          </div>
        </div>

        <DraggableHand
          cards={snapshot.myHand}
          legalCardIds={snapshot.legalCardIds}
          trumpSuit={snapshot.trumpSuit}
          canPlay={isMyPlayTurn}
          isBiddingPhase={snapshot.phase === 'BIDDING'}
          dropZoneRef={dropZoneRef}
          onPlayCard={onPlayCard}
          onInvalidCardAttempt={handleInvalidCardAttempt}
          onDragStateChange={handleDragStateChange}
        />
      </footer>

      {/* Round Summary / Game Over Modal */}
      {(snapshot.phase === 'ROUND_SUMMARY' || snapshot.phase === 'GAME_OVER') && (
        <RoundScoreModal
          snapshot={snapshot}
          onNextRound={onNextRound}
          onRestartMatch={onRestartMatch}
          onReturnToLobby={onReturnToLobby}
        />
      )}

      {/* Live Scoreboard & History Drawer */}
      {showScoreDrawer && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs"
          onClick={() => setShowScoreDrawer(false)}
        >
          <div
            className="w-full max-w-lg h-full bg-[#072617] border-l border-[#D9A441]/25 p-4 sm:p-6 flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="shrink-0 flex items-center justify-between gap-4 pb-4 border-b border-[#FCFBF7]/12">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#FCFBF7]">
                  Score Sheet
                </h2>
                <p className="text-xs text-[#9EC0AD] mt-0.5">
                  Round {snapshot.roundNumber} of {snapshot.totalRounds} · {snapshot.currentHandSize}{' '}
                  {snapshot.currentHandSize === 1 ? 'card' : 'cards'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowScoreDrawer(false)}
                aria-label="Close scoreboard"
                className="min-h-[44px] min-w-[44px] rounded-lg text-[#CFE0D6] hover:text-[#FCFBF7] hover:bg-[#FCFBF7]/10 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="mt-4 flex-1 min-h-0 flex flex-col">
              <ScoreSheet
                seats={snapshot.seats}
                roundHistory={snapshot.roundHistory}
                mySeatIndex={snapshot.mySeatIndex}
                winnerNames={snapshot.phase === 'GAME_OVER' ? snapshot.winnerNames : []}
                highlightLatestRound={
                  snapshot.phase === 'ROUND_SUMMARY' || snapshot.phase === 'GAME_OVER'
                }
                className="flex-1 min-h-0"
                activeRound={
                  snapshot.phase === 'BIDDING' ||
                  snapshot.phase === 'PLAYING' ||
                  snapshot.phase === 'TRICK_RESOLVE'
                    ? {
                        roundNumber: snapshot.roundNumber,
                        handSize: snapshot.currentHandSize,
                        trumpSuit: snapshot.trumpSuit,
                      }
                    : null
                }
              />
            </div>

            <div className="shrink-0 mt-5 pt-4 border-t border-[#FCFBF7]/12 text-xs text-[#9EC0AD] space-y-1.5 leading-relaxed">
              <p className="font-semibold text-[#FCFBF7]">Scoring &amp; Play Rules</p>
              <p>Circled scores show rounds where a player made their exact bid (10 + tricks).</p>
              <p>Missed bids score only tricks won. Follow suit if able, otherwise trump or discard.</p>
              <p>
                Dealer cannot bid the value that makes total bids equal {snapshot.currentHandSize} this round.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
