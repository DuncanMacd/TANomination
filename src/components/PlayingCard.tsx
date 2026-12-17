import { useState } from 'react';
import { RANK_LABELS, SUIT_META, type Card } from '../shared/gameTypes.ts';

const CARD_BACK_IMAGE = '/src/assets/images/card_back_emerald_gold_1797287361342.jpg';

interface PlayingCardProps {
  card: Card;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  isTrump?: boolean;
  isWinner?: boolean;
  isPlayable?: boolean;
  isDimmed?: boolean;
  isDragging?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<PlayingCardProps['size']>, string> = {
  xs: 'w-11 h-[62px] rounded-md',
  sm: 'w-14 h-20 sm:w-16 sm:h-[92px] rounded-lg',
  md: 'w-[68px] h-[98px] sm:w-[82px] sm:h-[118px] rounded-xl',
  lg: 'w-[76px] h-[110px] sm:w-[92px] sm:h-[132px] rounded-xl',
};

export function PlayingCard({
  card,
  size = 'md',
  isTrump = false,
  isWinner = false,
  isPlayable = false,
  isDimmed = false,
  isDragging = false,
  className = '',
}: PlayingCardProps) {
  const suitInfo = SUIT_META[card.suit];
  const rankLabel = RANK_LABELS[card.rank];
  const inkColor = suitInfo.isRed ? 'text-[#C81E2B]' : 'text-[#181B20]';
  const isCourt = card.rank >= 11;

  return (
    <div
      className={[
        'relative select-none overflow-hidden bg-[#FCFBF7] transition-shadow duration-150',
        SIZE_CLASSES[size],
        isWinner
          ? 'ring-2 ring-[#D9A441] shadow-[0_0_24px_rgba(217,164,65,0.55)] border border-[#D9A441]'
          : isDragging
          ? 'ring-2 ring-[#D9A441] shadow-[0_20px_36px_rgba(0,0,0,0.48)] border border-[#D9A441]'
          : isTrump
          ? 'border border-[#D9A441]/75 shadow-[0_6px_16px_rgba(0,0,0,0.34)]'
          : 'border border-[#DCD4C3] shadow-[0_6px_16px_rgba(0,0,0,0.32)]',
        isPlayable && !isDragging ? 'hover:border-[#D9A441]' : '',
        isDimmed ? 'brightness-[0.76] saturate-[0.7]' : '',
        className,
      ].join(' ')}
      aria-label={`${rankLabel} of ${suitInfo.label}${isTrump ? ' (Trump)' : ''}`}
    >
      {/* Subtle ivory paper sheen */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/75 via-transparent to-[#E9E1D0]/45" />

      {/* Inner hairline border on trump cards */}
      {isTrump && (
        <div className="pointer-events-none absolute inset-[3px] rounded-[inherit] border border-[#D9A441]/40" />
      )}

      {/* Top-left rank & suit index */}
      <div
        className={[
          'absolute top-1 left-1.5 flex flex-col items-center leading-none',
          inkColor,
        ].join(' ')}
      >
        <span
          className={[
            'font-bold tracking-tight tabular-nums',
            size === 'xs'
              ? 'text-[11px]'
              : size === 'sm'
              ? 'text-[13px] sm:text-sm'
              : size === 'lg'
              ? 'text-base sm:text-lg'
              : 'text-sm sm:text-base',
          ].join(' ')}
        >
          {rankLabel}
        </span>
        <span
          className={
            size === 'xs'
              ? 'text-[10px] -mt-0.5'
              : size === 'sm'
              ? 'text-xs -mt-0.5'
              : 'text-sm sm:text-base -mt-0.5'
          }
          aria-hidden="true"
        >
          {suitInfo.symbol}
        </span>
      </div>

      {/* Center suit emblem */}
      <div
        className={[
          'absolute inset-0 flex flex-col items-center justify-center pointer-events-none',
          inkColor,
        ].join(' ')}
      >
        {isCourt && size !== 'xs' ? (
          <div className="flex flex-col items-center justify-center">
            <span
              className={[
                'font-display font-semibold leading-none',
                size === 'sm' ? 'text-lg sm:text-xl' : 'text-2xl sm:text-3xl',
              ].join(' ')}
            >
              {rankLabel}
            </span>
            <span
              className={[
                'leading-none -mt-0.5 opacity-90',
                size === 'sm' ? 'text-sm' : 'text-lg sm:text-xl',
              ].join(' ')}
              aria-hidden="true"
            >
              {suitInfo.symbol}
            </span>
          </div>
        ) : (
          <span
            className={[
              'leading-none',
              size === 'xs'
                ? 'text-lg'
                : size === 'sm'
                ? 'text-2xl sm:text-3xl'
                : size === 'lg'
                ? 'text-3xl sm:text-4xl'
                : 'text-3xl sm:text-[34px]',
            ].join(' ')}
            aria-hidden="true"
          >
            {suitInfo.symbol}
          </span>
        )}
      </div>

      {/* Bottom-right inverted index (hidden on xs) */}
      {size !== 'xs' && (
        <div
          className={[
            'absolute bottom-1 right-1.5 flex flex-col items-center leading-none rotate-180',
            inkColor,
          ].join(' ')}
          aria-hidden="true"
        >
          <span
            className={
              size === 'sm'
                ? 'text-[12px] sm:text-xs font-bold tabular-nums'
                : 'text-xs sm:text-sm font-bold tabular-nums'
            }
          >
            {rankLabel}
          </span>
          <span className={size === 'sm' ? 'text-[11px] -mt-0.5' : 'text-xs -mt-0.5'}>
            {suitInfo.symbol}
          </span>
        </div>
      )}
    </div>
  );
}

interface CardBackProps {
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

export function CardBack({ size = 'sm', className = '' }: CardBackProps) {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div
      className={[
        'relative select-none overflow-hidden bg-[#FCFBF7] p-[2px] border border-[#DFD7C6] shadow-[0_4px_12px_rgba(0,0,0,0.34)]',
        SIZE_CLASSES[size],
        className,
      ].join(' ')}
      aria-hidden="true"
    >
      <div className="relative h-full w-full overflow-hidden rounded-[calc(inherit-2px)] card-back-fallback">
        {!imgFailed && (
          <img
            src={CARD_BACK_IMAGE}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover scale-[1.22] pointer-events-none"
          />
        )}
      </div>
    </div>
  );
}
