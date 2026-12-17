import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type RefObject,
} from 'react';
import { PlayingCard } from './PlayingCard.tsx';
import type { Card, Suit } from '../shared/gameTypes.ts';
import { playCardSlide, playInvalidBump } from '../utils/soundFx.ts';

interface DraggableHandProps {
  cards: Card[];
  legalCardIds: string[];
  trumpSuit: Suit | null;
  canPlay: boolean;
  isBiddingPhase: boolean;
  dropZoneRef: RefObject<HTMLDivElement | null>;
  onPlayCard: (cardId: string) => void;
  onInvalidCardAttempt: (card: Card) => void;
  onDragStateChange: (dragging: boolean, overDropZone: boolean) => void;
}

interface ActiveDrag {
  cardId: string;
  pointerId: number;
  startX: number;
  startY: number;
  dx: number;
  dy: number;
  overDropZone: boolean;
  moved: boolean;
}

export function DraggableHand({
  cards,
  legalCardIds,
  trumpSuit,
  canPlay,
  isBiddingPhase,
  dropZoneRef,
  onPlayCard,
  onInvalidCardAttempt,
  onDragStateChange,
}: DraggableHandProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState(375);
  const [drag, setDrag] = useState<ActiveDrag | null>(null);
  const [shakingCardId, setShakingCardId] = useState<string | null>(null);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const lastTapRef = useRef<{ cardId: string; time: number } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => setContainerWidth(el.clientWidth || 375);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset drag state cleanly if turn ends or cards change
  useEffect(() => {
    if (!canPlay && drag) {
      setDrag(null);
      onDragStateChange(false, false);
    }
  }, [canPlay, drag, onDragStateChange]);

  const legalSet = new Set(legalCardIds);

  const checkOverDropZone = (clientX: number, clientY: number, dy: number): boolean => {
    const zone = dropZoneRef.current;
    if (zone) {
      const rect = zone.getBoundingClientRect();
      // Generous forgiving margin around the felt center drop zone
      const margin = 36;
      if (
        clientX >= rect.left - margin &&
        clientX <= rect.right + margin &&
        clientY >= rect.top - margin &&
        clientY <= rect.bottom + margin
      ) {
        return true;
      }
    }
    // Also allow natural upward thumb flick/drag onto the table
    return dy < -95;
  };

  const triggerShake = (card: Card) => {
    playInvalidBump();
    setShakingCardId(card.id);
    onInvalidCardAttempt(card);
    window.setTimeout(() => {
      setShakingCardId((prev) => (prev === card.id ? null : prev));
    }, 260);
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>, card: Card) => {
    if (!canPlay) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const isLegal = legalSet.has(card.id);
    if (!isLegal) {
      e.preventDefault();
      triggerShake(card);
      return;
    }

    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    playCardSlide();

    const nextDrag: ActiveDrag = {
      cardId: card.id,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      dx: 0,
      dy: 0,
      overDropZone: false,
      moved: false,
    };
    setDrag(nextDrag);
    onDragStateChange(true, false);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    e.preventDefault();

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const moved = drag.moved || Math.hypot(dx, dy) > 8;
    const overDropZone = checkOverDropZone(e.clientX, e.clientY, dy);

    if (overDropZone !== drag.overDropZone) {
      onDragStateChange(true, overDropZone);
    }

    setDrag({
      ...drag,
      dx,
      dy,
      moved,
      overDropZone,
    });
  };

  const finishDrag = (e: PointerEvent<HTMLDivElement>, card: Card, cancelled: boolean) => {
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const wasOver = !cancelled && drag.overDropZone;
    const wasTap = !cancelled && !drag.moved;

    setDrag(null);
    onDragStateChange(false, false);

    if (wasOver) {
      setSelectedCardId(null);
      onPlayCard(card.id);
      return;
    }

    // Accessible double-tap / double-click fallback for quick desktop/tap play
    if (wasTap) {
      const now = Date.now();
      const prev = lastTapRef.current;
      if (prev && prev.cardId === card.id && now - prev.time < 380) {
        lastTapRef.current = null;
        setSelectedCardId(null);
        onPlayCard(card.id);
      } else {
        lastTapRef.current = { cardId: card.id, time: now };
        setSelectedCardId((curr) => (curr === card.id ? null : card.id));
      }
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>, card: Card) => {
    if (!canPlay) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (legalSet.has(card.id)) {
        onPlayCard(card.id);
      } else {
        triggerShake(card);
      }
    }
  };

  // On narrow mobile screens with >10 cards (e.g., 3-player 12–17 card hands),
  // split into 2 comfortable overlapping rows so every card stays easy to grab.
  const isCompactPhone = containerWidth < 540;
  const shouldSplitRows = isCompactPhone && cards.length > 9;
  const rows: Card[][] = shouldSplitRows
    ? [
        cards.slice(0, Math.ceil(cards.length / 2)),
        cards.slice(Math.ceil(cards.length / 2)),
      ]
    : [cards];

  const cardWidthPx = isCompactPhone ? 68 : 82;

  const renderRow = (rowCards: Card[], rowIndex: number) => {
    const count = rowCards.length;
    const availableWidth = Math.max(240, containerWidth - 24);
    const idealStep = isCompactPhone ? 46 : 58;
    const step =
      count <= 1
        ? 0
        : Math.min(idealStep, Math.max(24, (availableWidth - cardWidthPx) / (count - 1)));
    const totalRowWidth = cardWidthPx + Math.max(0, count - 1) * step;

    return (
      <div
        key={rowIndex}
        className={[
          'relative mx-auto flex items-end',
          shouldSplitRows && rowIndex === 0 ? 'h-[82px] -mb-6 z-10' : 'h-[112px] sm:h-[132px] z-20',
        ].join(' ')}
        style={{ width: `${totalRowWidth}px` }}
      >
        {rowCards.map((card, idx) => {
          const isLegal = legalSet.has(card.id);
          const isDimmed = canPlay && !isBiddingPhase && !isLegal;
          const isDraggingThis = drag?.cardId === card.id;
          const isShaking = shakingCardId === card.id;
          const isSelected = selectedCardId === card.id && canPlay && isLegal;

          // Subtle fan arc & rotation when in single row
          const mid = (count - 1) / 2;
          const offsetFromMid = idx - mid;
          const maxAngle = count > 10 ? 7 : 10;
          const angle = shouldSplitRows
            ? offsetFromMid * 1.1
            : count > 1
            ? (offsetFromMid / Math.max(1, mid)) * maxAngle
            : 0;
          const arcLift = shouldSplitRows
            ? 0
            : Math.abs(offsetFromMid) * (count > 10 ? 1.4 : 2.2);

          const baseLiftY = isSelected ? -14 : canPlay && isLegal ? -4 : 0;

          const transformStyle = isDraggingThis
            ? `translate3d(${drag.dx}px, ${drag.dy - 24}px, 0) scale(1.08)`
            : `translate3d(0, ${arcLift + baseLiftY}px, 0) rotate(${angle}deg)`;

          return (
            <div
              key={card.id}
              role="button"
              tabIndex={canPlay ? 0 : -1}
              aria-disabled={!canPlay || !isLegal}
              onPointerDown={(e) => handlePointerDown(e, card)}
              onPointerMove={handlePointerMove}
              onPointerUp={(e) => finishDrag(e, card, false)}
              onPointerCancel={(e) => finishDrag(e, card, true)}
              onKeyDown={(e) => handleKeyDown(e, card)}
              style={{
                left: `${idx * step}px`,
                zIndex: isDraggingThis ? 100 : isSelected ? 40 : idx + 1,
                transform: transformStyle,
                transition: isDraggingThis
                  ? 'none'
                  : 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1)',
              }}
              className={[
                'absolute bottom-0 touch-none select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441] rounded-xl',
                canPlay && isLegal ? 'cursor-grab active:cursor-grabbing' : '',
                canPlay && !isLegal ? 'cursor-not-allowed' : '',
                isShaking ? 'animate-card-shake' : '',
              ].join(' ')}
            >
              <PlayingCard
                card={card}
                size="md"
                isTrump={trumpSuit !== null && card.suit === trumpSuit}
                isPlayable={canPlay && isLegal}
                isDimmed={isDimmed}
                isDragging={isDraggingThis}
              />
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      className="w-full max-w-4xl mx-auto px-3 pt-1 pb-2 touch-none select-none"
      aria-label="Your hand"
    >
      {cards.length === 0 ? (
        <div className="h-[104px] flex items-center justify-center text-sm text-[#9EC0AD]">
          Hand complete
        </div>
      ) : (
        <div className="flex flex-col items-center">
          {rows.map((rowCards, rowIdx) => renderRow(rowCards, rowIdx))}
        </div>
      )}
    </div>
  );
}
