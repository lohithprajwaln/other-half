import React from 'react';
import {AnimatePresence, motion, useReducedMotion} from 'motion/react';

interface KineticLinesProps {
  lines: string[];
  className?: string;
}

export const KineticHeadline: React.FC<KineticLinesProps> = ({
  lines,
  className = '',
}) => {
  const prefersReduced = useReducedMotion();
  const key = lines.join('|');

  return (
    <AnimatePresence mode="wait">
      <motion.h1
        key={key}
        initial="hidden"
        animate="visible"
        exit="exit"
        className={`font-display font-bold uppercase leading-[0.9] tracking-tight text-[#111111] ${className}`}
      >
        {lines.map((line, lineIdx) => (
          <span key={`${line}-${lineIdx}`} className="block overflow-visible">
            {line.split(' ').map((word, wordIdx) => {
              const idx = lineIdx * 3 + wordIdx;
              const tilt = idx % 2 === 0 ? -2.5 : 2.5;
              return (
                <motion.span
                  key={`${word}-${idx}`}
                  initial={
                    prefersReduced
                      ? {opacity: 0}
                      : {opacity: 0, y: 16, rotate: tilt, scale: 0.92}
                  }
                  animate={
                    prefersReduced
                      ? {opacity: 1}
                      : {
                          opacity: 1,
                          y: [0, -1.8, 0],
                          rotate: [tilt * 0.45, -tilt * 0.45, tilt * 0.45],
                          scale: 1,
                          transition: {
                            opacity: {duration: 0.28, delay: idx * 0.05},
                            scale: {
                              type: 'spring',
                              stiffness: 340,
                              damping: 20,
                              delay: idx * 0.05,
                            },
                            y: {
                              repeat: Infinity,
                              duration: 2.6 + (idx % 3) * 0.25,
                              ease: 'easeInOut',
                              delay: idx * 0.14,
                            },
                            rotate: {
                              repeat: Infinity,
                              duration: 3.1 + (idx % 2) * 0.4,
                              ease: 'easeInOut',
                              delay: idx * 0.12,
                            },
                          },
                        }
                  }
                  exit={{opacity: 0, y: -10, transition: {duration: 0.14}}}
                  whileHover={{
                    rotate: tilt * 1.15,
                    scale: 1.04,
                    transition: {type: 'spring', stiffness: 450, damping: 16},
                  }}
                  whileTap={{
                    scale: 0.94,
                    rotate: -tilt,
                    transition: {type: 'spring', stiffness: 500, damping: 18},
                  }}
                  className="inline-block mr-[0.22em] last:mr-0 cursor-pointer select-none will-change-transform"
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
  const prefersReduced = useReducedMotion();
  const words = text.split(' ');

  return (
    <AnimatePresence mode="wait">
      <motion.h2
        key={poseKey}
        className={`font-display font-bold uppercase tracking-tight text-[#111111] ${
          beatActive && !prefersReduced ? 'animate-beat-bounce' : ''
        } ${className}`}
      >
        {words.map((word, idx) => {
          const tilt = idx % 2 === 0 ? -2.5 : 2.5;
          return (
            <motion.span
              key={`${word}-${idx}`}
              initial={
                prefersReduced
                  ? {opacity: 0}
                  : {opacity: 0, y: 14, rotate: tilt, scale: 0.9}
              }
              animate={
                prefersReduced
                  ? {opacity: 1}
                  : {
                      opacity: 1,
                      y: [0, beatActive ? -3 : -1.5, 0],
                      rotate: [tilt * 0.5, -tilt * 0.5, tilt * 0.5],
                      scale: 1,
                      transition: {
                        opacity: {duration: 0.24, delay: idx * 0.04},
                        scale: {
                          type: 'spring',
                          stiffness: 360,
                          damping: 20,
                          delay: idx * 0.04,
                        },
                        y: {
                          repeat: Infinity,
                          duration: beatActive ? 0.56 : 2.4 + (idx % 3) * 0.25,
                          ease: 'easeInOut',
                          delay: idx * 0.08,
                        },
                        rotate: {
                          repeat: Infinity,
                          duration: 2.8 + (idx % 2) * 0.35,
                          ease: 'easeInOut',
                          delay: idx * 0.1,
                        },
                      },
                    }
              }
              exit={{opacity: 0, y: -8, transition: {duration: 0.12}}}
              whileHover={{
                rotate: tilt * 1.2,
                y: -3,
                transition: {type: 'spring', stiffness: 480, damping: 16},
              }}
              whileTap={{
                scale: 0.93,
                rotate: -tilt,
                transition: {type: 'spring', stiffness: 520, damping: 18},
              }}
              className="inline-block mr-[0.22em] last:mr-0 cursor-pointer select-none will-change-transform"
            >
              {word}
            </motion.span>
          );
        })}
      </motion.h2>
    </AnimatePresence>
  );
};
