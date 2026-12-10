import React from 'react';

interface PoseGuideOverlayProps {
  poseIndex: number;
  side: 'left' | 'right';
}

export const PoseGuideOverlay: React.FC<PoseGuideOverlayProps> = ({
  poseIndex,
  side,
}) => {
  const isRight = side === 'right';

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    >
      {/* Center seam alignment marker */}
      <div
        className={`absolute top-2 bottom-2 w-[2px] border-dashed border-white/75 ${
          isRight ? 'left-0 border-l-2' : 'right-0 border-r-2'
        }`}
      />

      <svg
        viewBox="0 0 200 180"
        fill="none"
        className="h-full w-full drop-shadow-[0_0_6px_rgba(255,255,255,0.6)]"
      >
        <g transform={isRight ? 'translate(200, 0) scale(-1, 1)' : undefined}>
          {poseIndex === 0 && (
            /* Pose 1: Leaning toward center seam forming half a heart at the edge */
            <g
              stroke="rgba(255,255,255,0.9)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="6 4"
            >
              {/* Head leaning gently toward center seam */}
              <ellipse cx="110" cy="64" rx="22" ry="27" transform="rotate(8 110 64)" />
              {/* Shoulders */}
              <path d="M52 178 C54 134 78 112 110 112 C136 112 152 128 158 155" />
              {/* Half-heart arm & curved fingers touching x=196 */}
              <path
                d="M150 132 C164 114 176 82 196 86 C198 112 184 136 196 154"
                strokeDasharray="none"
                strokeWidth="3"
              />
              {/* Subtle half-heart guide curve */}
              <path
                d="M196 90 C176 68 154 88 166 114 C174 130 188 142 196 148"
                stroke="rgba(255,255,255,0.45)"
                strokeWidth="1.75"
              />
            </g>
          )}

          {poseIndex === 1 && (
            /* Pose 2: Playful shrug / hands-up reaction leaning slightly away */
            <g
              stroke="rgba(255,255,255,0.9)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="6 4"
            >
              {/* Head tilted slightly away from seam */}
              <ellipse cx="88" cy="66" rx="22" ry="27" transform="rotate(-9 88 66)" />
              {/* Shrugged shoulders */}
              <path d="M36 178 C40 132 64 114 90 114 C118 114 138 134 142 178" />
              {/* Left raised palm shrug */}
              <path
                d="M46 136 L34 106 M26 104 L42 100"
                strokeDasharray="none"
                strokeWidth="2.75"
              />
              {/* Right raised palm shrug */}
              <path
                d="M132 134 L148 104 M140 100 L156 102"
                strokeDasharray="none"
                strokeWidth="2.75"
              />
            </g>
          )}

          {poseIndex === 2 && (
            /* Pose 3: Cozy chin-rest / peace sign angled toward partner */
            <g
              stroke="rgba(255,255,255,0.9)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="6 4"
            >
              {/* Head angled gently toward partner */}
              <ellipse cx="104" cy="65" rx="22" ry="27" transform="rotate(6 104 65)" />
              {/* Shoulders */}
              <path d="M46 178 C50 132 76 112 106 112 C136 112 158 134 162 178" />
              {/* Hand near cheek/chin + V peace fingers */}
              <path
                d="M132 146 L136 106 M136 106 L128 86 M136 106 L146 86"
                strokeDasharray="none"
                strokeWidth="2.75"
              />
            </g>
          )}

          {poseIndex === 3 && (
            /* Pose 4: Pointing / cheering across into partner's box */
            <g
              stroke="rgba(255,255,255,0.9)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="6 4"
            >
              {/* Head leaning forward toward seam */}
              <ellipse cx="96" cy="64" rx="22" ry="27" transform="rotate(7 96 64)" />
              {/* Shoulders */}
              <path d="M40 178 C44 132 68 112 96 112 C124 112 146 132 150 178" />
              {/* Extended arm pointing across seam */}
              <path
                d="M130 132 L188 102 M178 96 L190 102 L182 112"
                strokeDasharray="none"
                strokeWidth="3"
              />
              {/* Cheering sparkle arcs near pointer */}
              <path
                d="M168 78 L174 70 M184 82 L192 78"
                strokeDasharray="none"
                strokeWidth="2"
              />
            </g>
          )}
        </g>
      </svg>
    </div>
  );
};
