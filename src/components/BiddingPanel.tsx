import { AlertCircle } from 'lucide-react';
import { SUIT_META, type RoomSnapshot } from '../shared/gameTypes.ts';
import { playBidClick } from '../utils/soundFx.ts';

interface BiddingPanelProps {
  snapshot: RoomSnapshot;
  onPlaceBid: (bid: number) => void;
}

export function BiddingPanel({ snapshot, onPlaceBid }: BiddingPanelProps) {
  const isMyTurn = snapshot.activeTurnIndex === snapshot.mySeatIndex;
  const activeSeat = snapshot.seats[snapshot.activeTurnIndex];
  const dealerSeat = snapshot.seats[snapshot.dealerIndex];
  const handSize = snapshot.currentHandSize;
  const forbidden = snapshot.forbiddenDealerBid;
  const isDealer = snapshot.mySeatIndex === snapshot.dealerIndex;
  const trumpLabel = snapshot.trumpSuit
    ? `${SUIT_META[snapshot.trumpSuit].symbol} ${SUIT_META[snapshot.trumpSuit].label}`
    : 'No Trump';

  const bidOptions = Array.from({ length: handSize + 1 }, (_, i) => i);

  const handleSelect = (bid: number) => {
    if (!isMyTurn) return;
    if (forbidden !== null && bid === forbidden) return;
    playBidClick();
    onPlaceBid(bid);
  };

  return (
    <div className="w-full max-w-md mx-auto rounded-2xl bg-[#072617]/92 backdrop-blur-md border border-[#D9A441]/35 p-4 sm:p-5 shadow-[0_18px_48px_rgba(0,0,0,0.48)]">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="font-display text-lg sm:text-xl font-semibold text-[#FCFBF7]">
          {isMyTurn ? 'Place Your Bid' : `Waiting for ${activeSeat?.name ?? 'Player'}`}
        </h2>
        <span className="text-xs font-mono-tabular text-[#E5C277] whitespace-nowrap">
          Bids {snapshot.totalBidsSoFar} / {handSize}
        </span>
      </div>

      <p className="mt-1 text-xs text-[#A5C4B2]">
        Trump: <span className="text-[#FCFBF7] font-medium">{trumpLabel}</span>
        <span aria-hidden="true"> · </span>
        Dealer: <span className="text-[#FCFBF7] font-medium">{dealerSeat?.name}</span>
        {handSize === 1 && (
          <>
            <span aria-hidden="true"> · </span>
            <span className="text-[#E5C277] font-medium">Final 1-card round</span>
          </>
        )}
      </p>

      {isMyTurn ? (
        <>
          <div
            className={[
              'mt-3.5 grid gap-1.5 sm:gap-2',
              bidOptions.length <= 2
                ? 'grid-cols-2'
                : bidOptions.length <= 4
                ? 'grid-cols-4'
                : 'grid-cols-6',
            ].join(' ')}
          >
            {bidOptions.map((val) => {
              const isForbidden = forbidden !== null && val === forbidden;
              return (
                <button
                  key={val}
                  type="button"
                  disabled={isForbidden}
                  onClick={() => handleSelect(val)}
                  title={
                    isForbidden
                      ? `Dealer cannot bid ${val} (total bids cannot equal ${handSize})`
                      : `Bid ${val} ${val === 1 ? 'trick' : 'tricks'}`
                  }
                  className={[
                    'min-h-[44px] rounded-xl font-mono-tabular text-sm sm:text-base font-semibold transition-all',
                    isForbidden
                      ? 'bg-[#3F1616]/55 border border-[#F87171]/35 text-[#FCA5A5]/65 line-through cursor-not-allowed'
                      : 'bg-[#124B30] hover:bg-[#D9A441] hover:text-[#132018] active:scale-[0.96] border border-[#FCFBF7]/15 text-[#FCFBF7] cursor-pointer',
                  ].join(' ')}
                >
                  {val}
                </button>
              );
            })}
          </div>

          {isDealer && forbidden !== null ? (
            <div className="mt-3 flex items-start gap-2 text-xs text-[#FCD34D]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Dealer rule: you cannot bid <strong className="font-mono-tabular">{forbidden}</strong>{' '}
                because total bids cannot equal {handSize}.
              </span>
            </div>
          ) : (
            <p className="mt-3 text-xs text-[#9EC0AD]">
              Bid 0 to {handSize}. Exact bid scores <span className="font-mono-tabular text-[#FCFBF7]">10 + tricks</span>.
            </p>
          )}
        </>
      ) : (
        <div className="mt-3.5 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-[#CFE0D6] border-t border-[#FCFBF7]/10 pt-3">
          {snapshot.seats.map((seat) => (
            <span key={seat.seatIndex} className="tabular-nums whitespace-nowrap">
              <span className={seat.seatIndex === snapshot.activeTurnIndex ? 'text-[#E5C277] font-semibold' : ''}>
                {seat.name}
              </span>
              {': '}
              <strong className="font-mono-tabular text-[#FCFBF7]">
                {seat.bid !== null ? seat.bid : '—'}
              </strong>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
