import { useLayoutEffect, useRef } from 'react';
import {
  SUIT_META,
  type PublicSeat,
  type RoundSummary,
  type Suit,
} from '../shared/gameTypes.ts';

interface ScoreSheetProps {
  seats: PublicSeat[];
  roundHistory: RoundSummary[];
  mySeatIndex: number;
  winnerNames?: string[];
  highlightLatestRound?: boolean;
  /** Optional wrapper classes (e.g. flex-1 min-h-0) for vertical scroll sizing */
  className?: string;
  /** Optional in-progress round row shown in the live scoreboard drawer */
  activeRound?: {
    roundNumber: number;
    handSize: number;
    trumpSuit: Suit | null;
  } | null;
}

function abbreviateName(name: string, maxChars: number): string {
  const trimmed = name.trim();
  if (trimmed.length <= maxChars) return trimmed;
  const words = trimmed.split(/\s+/);
  if (words.length >= 2) {
    if (words[0].length <= maxChars) return words[0];
    if (maxChars >= 3) {
      return `${words[0].slice(0, maxChars - 1)}${words[words.length - 1][0]}`;
    }
  }
  return trimmed.slice(0, maxChars);
}

/**
 * Crisp playing-card suit vector graphic for the scoresheet's trump column.
 */
function TrumpSuitGraphic({ suit }: { suit: Suit | null }) {
  if (!suit) {
    return (
      <span
        className="text-[10px] font-mono-tabular font-semibold text-[#8EB09C] leading-none"
        title="No Trump"
      >
        NT
      </span>
    );
  }

  const label = SUIT_META[suit].label;

  if (suit === 'spades') {
    return (
      <svg
        viewBox="0 0 24 24"
        aria-label={label}
        className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-[#FCFBF7]"
        fill="currentColor"
      >
        <path d="M12 2C9.2 6.1 4 9.7 4 14.1c0 2.5 1.9 4.3 4.2 4.3 1.4 0 2.5-.6 3.2-1.6-.2 1.6-.8 3-2 4.2h5.2c-1.2-1.2-1.8-2.6-2-4.2.7 1 1.8 1.6 3.2 1.6 2.3 0 4.2-1.8 4.2-4.3C20 9.7 14.8 6.1 12 2z" />
      </svg>
    );
  }

  if (suit === 'hearts') {
    return (
      <svg
        viewBox="0 0 24 24"
        aria-label={label}
        className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-[#EF4444]"
        fill="currentColor"
      >
        <path d="M12 21.3C10.5 19.9 3.5 14.4 3.5 8.8 3.5 5.6 5.9 3.3 8.8 3.3c1.6 0 2.7.8 3.2 1.9.5-1.1 1.6-1.9 3.2-1.9 2.9 0 5.3 2.3 5.3 5.5 0 5.6-7 11.1-8.5 12.5z" />
      </svg>
    );
  }

  if (suit === 'diamonds') {
    return (
      <svg
        viewBox="0 0 24 24"
        aria-label={label}
        className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-[#EF4444]"
        fill="currentColor"
      >
        <path d="M12 2.2 20 12l-8 9.8L4 12 12 2.2z" />
      </svg>
    );
  }

  // Clubs
  return (
    <svg
      viewBox="0 0 24 24"
      aria-label={label}
      className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-[#FCFBF7]"
      fill="currentColor"
    >
      <path d="M12 3.2a3.7 3.7 0 0 0-3.1 5.7A3.8 3.8 0 0 0 4 12.6a3.8 3.8 0 0 0 3.8 3.8c1.3 0 2.4-.6 3.1-1.5-.2 1.7-.7 3.2-1.8 4.4h5.8c-1.1-1.2-1.6-2.7-1.8-4.4.7.9 1.8 1.5 3.1 1.5a3.8 3.8 0 0 0 3.8-3.8 3.8 3.8 0 0 0-4.9-3.7A3.7 3.7 0 0 0 12 3.2z" />
    </svg>
  );
}

/**
 * Hand-drawn style crisp ring around a score when a player "goes up" (hits their exact bid).
 */
function CircledScore({ value, isLatest }: { value: number; isLatest: boolean }) {
  return (
    <span className="relative inline-flex items-center justify-center px-1.5 sm:px-2 py-0.5 min-w-[1.85rem] sm:min-w-[2.35rem]">
      <svg
        viewBox="0 0 54 32"
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 w-full h-full overflow-visible"
        preserveAspectRatio="none"
      >
        <path
          d="M 12 4.5 C 24 1.5, 45 2.5, 50.5 13 C 54 20.5, 45 29.5, 27 30 C 10 30.5, 2 24.5, 3.5 15.5 C 4.8 8.2, 13 4.2, 23 3.5"
          fill="none"
          stroke="#34D399"
          strokeOpacity={isLatest ? 0.95 : 0.78}
          strokeWidth="2.1"
          strokeLinecap="round"
        />
      </svg>
      <span
        className={[
          'relative z-10 font-mono-tabular font-semibold leading-none',
          isLatest ? 'text-[#FCFBF7]' : 'text-[#E9F5EE]',
        ].join(' ')}
      >
        {value}
      </span>
    </span>
  );
}

export function ScoreSheet({
  seats,
  roundHistory,
  mySeatIndex,
  winnerNames = [],
  highlightLatestRound = true,
  className = '',
  activeRound = null,
}: ScoreSheetProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const playerCount = seats.length;
  const mobileMaxChars = playerCount >= 6 ? 4 : playerCount === 5 ? 5 : 7;
  const desktopMaxChars = playerCount >= 6 ? 8 : 11;
  const compactMode = playerCount >= 5;

  const latestRoundNumber =
    roundHistory.length > 0 ? roundHistory[roundHistory.length - 1].roundNumber : null;

  const tableMinWidthClass =
    playerCount >= 6
      ? 'min-w-[448px]'
      : playerCount === 5
      ? 'min-w-[376px]'
      : 'min-w-full';

  // Automatically scroll to the latest round at the bottom whenever the sheet opens or updates
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [roundHistory.length, activeRound?.roundNumber]);

  const totalBodyRows = roundHistory.length + (activeRound ? 1 : 0);

  return (
    <div ref={scrollRef} className={`w-full overflow-auto ${className}`}>
      <table
        className={`w-full ${tableMinWidthClass} table-fixed border-separate border-spacing-0 text-center`}
      >
        <colgroup>
          <col className="w-[54px] sm:w-[64px]" />
          {seats.map((seat) => (
            <col key={seat.seatIndex} />
          ))}
        </colgroup>

        {/* Single-row sticky header so Deal + Player Names + Bid/Score stay pinned while scrolling */}
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky top-0 z-20 p-0 bg-[#072617] border-b-2 border-[#D9A441]/35 border-r-2 border-r-[#D9A441]/35 align-bottom"
              title="Hands dealt and trump suit"
            >
              <div className="flex flex-col justify-between h-full">
                <span className="py-2 pr-1.5 text-[10px] sm:text-xs font-medium text-[#8EB09C] text-left border-b border-[#FCFBF7]/20">
                  Deal
                </span>
                <span className="py-1 pr-1.5 text-[9px] sm:text-[11px] font-normal text-[#729380] text-left">
                  Trump
                </span>
              </div>
            </th>

            {seats.map((seat, idx) => {
              const isMe = seat.seatIndex === mySeatIndex;
              const isWinner = winnerNames.includes(seat.name);
              const isLast = idx === seats.length - 1;
              const shortMobile = abbreviateName(seat.name, mobileMaxChars);
              const shortDesktop = abbreviateName(seat.name, desktopMaxChars);

              return (
                <th
                  key={seat.seatIndex}
                  scope="col"
                  title={`${seat.name}${isMe ? ' (You)' : ''} — Total: ${seat.totalScore} pts`}
                  className={[
                    'sticky top-0 z-20 p-0 align-bottom border-b-2 border-[#D9A441]/35',
                    isMe ? 'bg-[#0C2F1E]' : 'bg-[#072617]',
                    !isLast ? 'border-r border-[#FCFBF7]/30' : '',
                  ].join(' ')}
                >
                  <div className="flex flex-col">
                    {/* Player Name */}
                    <div className="py-2 px-1 border-b border-[#FCFBF7]/20 min-w-0">
                      <span
                        className={[
                          'block w-full truncate font-semibold leading-tight',
                          compactMode ? 'text-[11px] sm:text-sm' : 'text-xs sm:text-sm',
                          isWinner || isMe ? 'text-[#E5C277]' : 'text-[#FCFBF7]',
                        ].join(' ')}
                      >
                        <span className="sm:hidden">{shortMobile}</span>
                        <span className="hidden sm:inline">{shortDesktop}</span>
                      </span>
                    </div>

                    {/* Split Sub-header: Bid | Score */}
                    <div className="grid grid-cols-[34%_66%] items-center text-[9px] sm:text-[11px] font-normal text-[#8EB09C]">
                      <span className="py-1 border-r border-[#FCFBF7]/15">
                        <span className="sm:hidden">B</span>
                        <span className="hidden sm:inline">Bid</span>
                      </span>
                      <span className="py-1">
                        <span className="sm:hidden">Tot</span>
                        <span className="hidden sm:inline">Score</span>
                      </span>
                    </div>
                  </div>
                </th>
              );
            })}
          </tr>
        </thead>

        <tbody>
          {roundHistory.map((hist, rowIndex) => {
            const isLatest =
              highlightLatestRound && hist.roundNumber === latestRoundNumber;
            const isLastRow = rowIndex === totalBodyRows - 1;
            const trumpMeta = hist.trumpSuit ? SUIT_META[hist.trumpSuit] : null;
            const rowBySeat = new Map(hist.rows.map((r) => [r.seatIndex, r]));
            const rowBottomBorder = !isLastRow ? 'border-b border-[#FCFBF7]/12' : '';

            return (
              <tr
                key={hist.roundNumber}
                className={isLatest ? 'bg-[#D9A441]/[0.09]' : ''}
              >
                {/* Left column: Number of hands dealt + Trump suit graphic */}
                <td
                  className={`py-1.5 sm:py-2 pr-1.5 border-r-2 border-[#D9A441]/35 whitespace-nowrap ${rowBottomBorder}`}
                  title={`Round ${hist.roundNumber}: ${hist.handSize} ${
                    hist.handSize === 1 ? 'card' : 'cards'
                  } dealt · ${trumpMeta ? `${trumpMeta.label} trumps` : 'No Trump'} · Dealer: ${
                    hist.dealerName
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 pr-0.5">
                    <span
                      className={[
                        'font-mono-tabular text-xs sm:text-sm min-w-[1.25rem] text-right',
                        isLatest ? 'text-[#FCFBF7] font-semibold' : 'text-[#CFE0D6]',
                      ].join(' ')}
                    >
                      {hist.handSize}
                    </span>
                    <TrumpSuitGraphic suit={hist.trumpSuit} />
                  </div>
                </td>

                {/* Player Columns: Left = Bid, Right = Running Total (circled if madeBid) */}
                {seats.map((seat, idx) => {
                  const row = rowBySeat.get(seat.seatIndex);
                  const isMe = seat.seatIndex === mySeatIndex;
                  const isLast = idx === seats.length - 1;

                  if (!row) {
                    return (
                      <td
                        key={seat.seatIndex}
                        className={[
                          'p-0',
                          rowBottomBorder,
                          !isLast ? 'border-r border-[#FCFBF7]/30' : '',
                          isMe ? 'bg-[#FCFBF7]/[0.04]' : '',
                        ].join(' ')}
                      >
                        <div className="grid grid-cols-[34%_66%] items-center min-h-[36px] sm:min-h-[40px]">
                          <span className="border-r border-[#FCFBF7]/15 text-[#729380]">—</span>
                          <span className="text-[#729380]">—</span>
                        </div>
                      </td>
                    );
                  }

                  return (
                    <td
                      key={seat.seatIndex}
                      title={`${row.name} · Round ${hist.roundNumber}: Bid ${row.bid}, Won ${
                        row.tricksWon
                      } (${row.madeBid ? 'Made' : 'Missed'}, +${row.roundPoints} pts) → Total ${
                        row.totalScore
                      }`}
                      className={[
                        'p-0',
                        rowBottomBorder,
                        !isLast ? 'border-r border-[#FCFBF7]/30' : '',
                        isMe ? 'bg-[#FCFBF7]/[0.04]' : '',
                      ].join(' ')}
                    >
                      <div className="grid grid-cols-[34%_66%] items-stretch min-h-[36px] sm:min-h-[40px]">
                        {/* Left sub-column: Bid */}
                        <div
                          className={[
                            'flex items-center justify-center border-r border-[#FCFBF7]/15 font-mono-tabular',
                            compactMode ? 'text-[10px] sm:text-xs' : 'text-[11px] sm:text-xs',
                            isLatest ? 'text-[#CFE0D6]' : 'text-[#8EB09C]',
                          ].join(' ')}
                        >
                          {row.bid}
                        </div>

                        {/* Right sub-column: Running Total (circled if player went up) */}
                        <div className="flex items-center justify-center px-0.5 text-xs sm:text-sm">
                          {row.madeBid ? (
                            <CircledScore value={row.totalScore} isLatest={isLatest} />
                          ) : (
                            <span
                              className={[
                                'font-mono-tabular leading-none',
                                isLatest ? 'text-[#D5E3DB]' : 'text-[#9EC0AD]',
                              ].join(' ')}
                            >
                              {row.totalScore}
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                  );
                })}
              </tr>
            );
          })}

          {/* Optional Active In-Progress Round Row (for mid-hand Scoreboard Drawer) */}
          {activeRound && (
            <tr className="bg-[#FCFBF7]/[0.03]">
              <td
                className="py-1.5 sm:py-2 pr-1.5 border-r-2 border-[#D9A441]/35 whitespace-nowrap"
                title={`Current round: ${activeRound.handSize} ${
                  activeRound.handSize === 1 ? 'card' : 'cards'
                } dealt · ${
                  activeRound.trumpSuit
                    ? `${SUIT_META[activeRound.trumpSuit].label} trumps`
                    : 'No Trump'
                }`}
              >
                <div className="flex items-center justify-between gap-1 pr-0.5">
                  <span className="font-mono-tabular text-xs sm:text-sm font-semibold text-[#E5C277] min-w-[1.25rem] text-right">
                    {activeRound.handSize}
                  </span>
                  <TrumpSuitGraphic suit={activeRound.trumpSuit} />
                </div>
              </td>
              {seats.map((seat, idx) => {
                const isMe = seat.seatIndex === mySeatIndex;
                const isLast = idx === seats.length - 1;
                return (
                  <td
                    key={seat.seatIndex}
                    className={[
                      'p-0',
                      !isLast ? 'border-r border-[#FCFBF7]/30' : '',
                      isMe ? 'bg-[#FCFBF7]/[0.04]' : '',
                    ].join(' ')}
                  >
                    <div className="grid grid-cols-[34%_66%] items-stretch min-h-[36px] sm:min-h-[40px]">
                      <div className="flex items-center justify-center border-r border-[#FCFBF7]/15 font-mono-tabular text-[11px] sm:text-xs text-[#E5C277]">
                        {seat.bid !== null ? seat.bid : '—'}
                      </div>
                      <div className="flex items-center justify-center font-mono-tabular text-[11px] text-[#729380]">
                        ·
                      </div>
                    </div>
                  </td>
                );
              })}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
