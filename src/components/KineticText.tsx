import React from 'react';
import {AnimatePresence, motion} from 'motion/react';

interface KineticLinesProps {
  lines: string[];
  className?: string;
}

export const KineticHeadline: React.FC<KineticLinesProps> = ({
  lines,
  className = '',
}) => {
  const key = lines.join('|');
  return (
    <AnimatePresence mode="wait">
      <motion.h1
        key={key}
        initial="hidden"
        animate="visible"
        exit="exit"
        className={`font-display font-bold uppercase leading-[0.88] tracking-tight text-[#111111] ${className}`}
      >
        {lines.map((line, lineIdx) => (
          <span key={`${line}-${lineIdx}`} className="block overflow-visible">
            {line.split(' ').map((word, wordIdx) => {
              const idx = lineIdx * 3 + wordIdx;
              const tilt = idx % 2 === 0 ? -2.4 : 2.4;
              return (
                <motion.span
                  key={`${word}-${idx}`}
                  variants={{
                    hidden: {opacity: 0, y: 16, rotate: tilt, scale: 0.94},
                    visible: {
                      opacity: 1,
                      y: 0,
                      rotate: 0,
                      scale: 1,
                      transition: {
                        type: 'spring',
                        stiffness: 340,
                        damping: 22,
                        delay: idx * 0.055,
                      },
                    },
                    exit: {
                      opacity: 0,
                      y: -10,
                      transition: {duration: 0.14},
                    },
                  }}
                  whileHover={{
                    rotate: tilt * 0.85,
                    scale: 1.03,
                    transition: {type: 'spring', stiffness: 450, damping: 18},
                  }}
                  className="inline-block mr-[0.22em] last:mr-0 cursor-default"
                >
                  {word}
                </motion.span>
              );
            })}
          </span>
        ))}
      </motion.h1>
    </AnimatePresence>
  );
};

interface KineticLyricProps {
  text: string;
  poseKey: string | number;
  beatActive?: boolean;
  className?: string;
}

export const KineticLyric: React.FC<KineticLyricProps> = ({
  text,
  poseKey,
  beatActive = false,
  className = '',
}) => {
  const words = text.split(' ');
  return (
    <AnimatePresence mode="wait">
      <motion.h2
        key={poseKey}
        initial="hidden"
        animate="visible"
        exit="exit"
        className={`font-display font-bold uppercase tracking-tight text-[#111111] ${
          beatActive ? 'animate-beat-bounce' : ''
        } ${className}`}
      >
        {words.map((word, idx) => {
          const tilt = idx % 2 === 0 ? -2.8 : 2.8;
          return (
            <motion.span
              key={`${word}-${idx}`}
              variants={{
                hidden: {opacity: 0, y: 14, rotate: tilt, scale: 0.92},
                visible: {
                  opacity: 1,
                  y: 0,
                  rotate: 0,
                  scale: 1,
                  transition: {
                    type: 'spring',
                    stiffness: 360,
                    damping: 21,
                    delay: idx * 0.04,
                  },
                },
                exit: {
                  opacity: 0,
                  y: -8,
                  transition: {duration: 0.12},
                },
              }}
              whileHover={{
                rotate: tilt,
                y: -2,
                transition: {type: 'spring', stiffness: 480, damping: 16},
              }}
              whileTap={{scale: 0.95}}
              className="inline-block mr-[0.22em] last:mr-0 cursor-default"
            >
              {word}
            </motion.span>
          );
        })}
      </motion.h2>
    </AnimatePresence>
  );
};
