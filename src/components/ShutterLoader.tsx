import React from 'react';
import {motion, useReducedMotion} from 'motion/react';

export const OtherHalfBrandIcon: React.FC<{className?: string}> = ({
  className = 'w-7 h-7',
}) => (
  <svg
    viewBox="0 0 64 64"
    fill="none"
    aria-hidden="true"
    className={className}
  >
    {/* Minimalist camera housing + shutter iris */}
    <rect
      x="12"
      y="9"
      width="40"
      height="20"
      rx="3"
      stroke="currentColor"
      strokeWidth="2.8"
      fill="#FAF8F5"
    />
    <path
      d="M23 9L25.5 5H38.5L41 9"
      stroke="currentColor"
      strokeWidth="2.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <circle cx="32" cy="19" r="5.5" stroke="currentColor" strokeWidth="2.4" />
    <circle cx="32" cy="19" r="1.8" fill="currentColor" />
    <circle cx="45" cy="14" r="1.6" fill="currentColor" />

    {/* Joined zero-gap 4x2 photobooth strip emerging below */}
    <rect
      x="19"
      y="29"
      width="26"
      height="30"
      stroke="currentColor"
      strokeWidth="2.6"
      fill="#FAF8F5"
    />
    <line
      x1="32"
      y1="29"
      x2="32"
      y2="52"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeDasharray="2.5 2"
    />
    <line x1="19" y1="36.8" x2="45" y2="36.8" stroke="currentColor" strokeWidth="1.8" />
    <line x1="19" y1="44.5" x2="45" y2="44.5" stroke="currentColor" strokeWidth="1.8" />
    <line x1="19" y1="52" x2="45" y2="52" stroke="currentColor" strokeWidth="2" />
    {/* Signature mini star */}
    <path
      d="M32 53.5L32.7 55L34.3 54.6L33.2 55.8L34.4 56.8L32.8 56.7L33 58.1L32 57L31 58.1L31.2 56.7L29.6 56.8L30.8 55.8L29.7 54.6L31.3 55L32 53.5Z"
      fill="currentColor"
    />
  </svg>
);

interface ShutterLoaderProps {
  label?: string;
  compact?: boolean;
  variant?: 'dark' | 'light';
  className?: string;
}

export const ShutterLoader: React.FC<ShutterLoaderProps> = ({
  label = 'other half',
  compact = false,
  variant = 'dark',
  className = '',
}) => {
  const prefersReduced = useReducedMotion();
  const colorClass = variant === 'light' ? 'text-white' : 'text-[#111111]';
  const sizeClass = compact ? 'w-11 h-11' : 'w-14 h-14';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-3 ${colorClass} ${className}`}
    >
      <svg
        viewBox="0 0 64 64"
        fill="none"
        aria-hidden="true"
        className={`${sizeClass} shrink-0`}
      >
        {/* Minimalist viewfinder corner brackets */}
        <path
          d="M8 18V8H18M46 8H56V18M56 46V56H46M18 56H8V46"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="square"
        />
        {/* Vertical center-seam tick marks */}
        <line
          x1="32"
          y1="6"
          x2="32"
          y2="13"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeOpacity="0.65"
        />
        <line
          x1="32"
          y1="51"
          x2="32"
          y2="58"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeOpacity="0.65"
        />

        {/* Outer iris bezel */}
        <circle
          cx="32"
          cy="32"
          r="17"
          stroke="currentColor"
          strokeWidth="2"
        />

        {/* Rotating 6-blade geometric shutter iris */}
        <motion.g
          animate={
            prefersReduced
              ? undefined
              : {
                  rotate: [0, 360],
                  scale: [1, 0.92, 1],
                }
          }
          transition={{
            rotate: {repeat: Infinity, duration: 2.8, ease: 'linear'},
            scale: {repeat: Infinity, duration: 1.4, ease: 'easeInOut'},
          }}
          style={{transformOrigin: '32px 32px'}}
        >
          {[0, 60, 120, 180, 240, 300].map((deg) => (
            <path
              key={deg}
              d="M32 15L40 28.5L29 29.5Z"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinejoin="round"
              transform={`rotate(${deg} 32 32)`}
            />
          ))}
          <circle
            cx="32"
            cy="32"
            r="4.2"
            stroke="currentColor"
            strokeWidth="1.8"
          />
        </motion.g>
      </svg>

      {label && (
        <div className="flex flex-col text-left">
          <span className="font-display text-sm font-bold uppercase tracking-[0.14em] leading-none">
            {label}
          </span>
          {!compact && (
            <span className="mt-1 font-mono text-xs uppercase tracking-[0.12em] opacity-65">
              EXPOSING FRAME...
            </span>
          )}
        </div>
      )}
    </div>
  );
};
