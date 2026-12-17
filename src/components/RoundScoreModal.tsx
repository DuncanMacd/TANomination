import { ArrowRight, RotateCcw, Settings2, Trophy } from 'lucide-react';
import { SUIT_META, type RoomSnapshot } from '../shared/gameTypes.ts';
import { ScoreSheet } from './ScoreSheet.tsx';

interface RoundScoreModalProps {
  snapshot: RoomSnapshot;
  onNextRound: () => void;
  onRestartMatch: () => void;
  onReturnToLobby: () => void;
}

export function RoundScoreModal({
  snapshot,
  onNextRound,
  onRestartMatch,
  onReturnToLobby,
}: RoundScoreModalProps) {
  const isGameOver = snapshot.phase === 'GAME_OVER';
  const summary = snapshot.latestRoundSummary;
  if (!summary) return null;

  const nextDealer =
    snapshot.seats[(snapshot.dealerIndex + 1) % snapshot.rules.maxPlayers];
  const nextHandSize = Math.max(1, snapshot.currentHandSize - 1);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isGameOver ? 'Match complete scoresheet' : 'Round scoresheet'}
    >
      <div className="w-full max-w-2xl rounded-2xl bg-[#072617]/96 border border-[#D9A441]/35 p-4 sm:p-6 shadow-[0_28px_72px_rgba(0,0,0,0.65)] max-h-[92dvh] flex flex-col">
        <div className="shrink-0 flex items-start justify-between gap-4">
          <div>
            {isGameOver && (
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#E5C277] mb-1">
                <Trophy className="w-4 h-4" />
                <span>Match Complete</span>
              </div>
            )}
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#FCFBF7] [text-wrap:balance]">
              {isGameOver
                ? snapshot.winnerNames.length === 1
                  ? `${snapshot.winnerNames[0]} Wins`
                  : `Tie: ${snapshot.winnerNames.join(' & ')}`
                : `Round ${summary.roundNumber} Complete`}
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-[#9EC0AD]">
              {summary.handSize} {summary.handSize === 1 ? 'card' : 'cards'} dealt
              <span aria-hidden="true"> · </span>
              Trump:{' '}
              {summary.trumpSuit
                ? `${SUIT_META[summary.trumpSuit].symbol} ${SUIT_META[summary.trumpSuit].label}`
                : 'No Trump'}
              <span aria-hidden="true"> · </span>
              Round {snapshot.roundNumber} of {snapshot.totalRounds}
            </p>
          </div>
        </div>

        {/* Full Match Score Sheet (pinned header, auto-scrolled to latest round) */}
        <div className="mt-4 flex-1 min-h-0 flex flex-col border-y border-[#FCFBF7]/12">
          <ScoreSheet
            seats={snapshot.seats}
            roundHistory={snapshot.roundHistory}
            mySeatIndex={snapshot.mySeatIndex}
            winnerNames={isGameOver ? snapshot.winnerNames : []}
            highlightLatestRound
            className="flex-1 min-h-0"
          />
        </div>

        <div className="shrink-0 mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#9EC0AD]">
          <span className="inline-flex items-center gap-1.5">
            <span className="relative inline-flex items-center justify-center px-1.5 py-0.5 text-[11px] font-mono-tabular font-semibold text-[#FCFBF7]">
              <svg
                viewBox="0 0 40 24"
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 w-full h-full"
                preserveAspectRatio="none"
              >
                <path
                  d="M 9 3.5 C 18 1.2, 33 2, 37.5 10 C 40 15.5, 33 22, 20 22.5 C 7.5 23, 1.5 18.5, 2.5 11.5 C 3.5 6.2, 10 3.2, 17 2.8"
                  fill="none"
                  stroke="#34D399"
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
              <span className="relative z-10">12</span>
            </span>
            <span>Circled = made bid (10 + tricks)</span>
          </span>
          <span aria-hidden="true">·</span>
          <span>Uncircled = missed (tricks won only)</span>
        </div>

        <div className="shrink-0 mt-4 pt-4 border-t border-[#FCFBF7]/12 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {!isGameOver && nextDealer && (
            <span className="text-xs text-[#A5C4B2]">
              Next: <strong className="text-[#FCFBF7]">{nextHandSize} {nextHandSize === 1 ? 'card (Final)' : 'cards'}</strong>
              <span aria-hidden="true"> · </span>
              Dealer: <strong className="text-[#FCFBF7]">{nextDealer.name}</strong>
            </span>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 sm:ml-auto">
            {snapshot.isHost ? (
              <>
                <button
                  type="button"
                  onClick={onReturnToLobby}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0F3C26] hover:bg-[#155033] border border-[#FCFBF7]/15 text-sm font-medium text-[#D5E3DB] inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Settings2 className="w-4 h-4" />
                  <span>Table Lobby</span>
                </button>

                {isGameOver ? (
                  <button
                    type="button"
                    onClick={onRestartMatch}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#D9A441] hover:bg-[#E5B558] text-[#132018] text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Play Again</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onNextRound}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#D9A441] hover:bg-[#E5B558] text-[#132018] text-sm font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <span>
                      Deal {nextHandSize} {nextHandSize === 1 ? 'Card (Final)' : 'Cards'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </>
            ) : (
              <span className="text-sm text-[#E5C277]">
                {isGameOver
                  ? 'Waiting for host to start a new match…'
                  : 'Waiting for host to deal next round…'}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
