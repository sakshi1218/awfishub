'use client';

import React from 'react';
import { motion, useReducedMotion } from 'framer-motion';

type HomeSpotlightProps = {
  gradientFirst?: string;
  gradientSecond?: string;
  gradientThird?: string;
  translateY?: number;
  width?: number;
  height?: number;
  smallWidth?: number;
  duration?: number;
  xOffset?: number;
};

/**
 * Left + right animated spotlight beams (Aceternity "Spotlight New" style).
 * Used only on the founder home page.
 */
export default function HomeSpotlight({
  gradientFirst = 'radial-gradient(68.54% 68.72% at 55.02% 31.46%, hsla(270, 100%, 88%, .18) 0, hsla(270, 100%, 60%, .05) 50%, hsla(270, 100%, 45%, 0) 80%)',
  gradientSecond = 'radial-gradient(50% 50% at 50% 50%, hsla(270, 100%, 88%, .14) 0, hsla(270, 100%, 60%, .05) 80%, transparent 100%)',
  gradientThird = 'radial-gradient(50% 50% at 50% 50%, hsla(270, 100%, 88%, .10) 0, hsla(270, 100%, 45%, .04) 80%, transparent 100%)',
  translateY = -350,
  width = 560,
  height = 1380,
  smallWidth = 240,
  duration = 7,
  xOffset = 100,
}: HomeSpotlightProps = {}) {
  const reduceMotion = useReducedMotion();
  const beamTransition = {
    duration,
    repeat: Infinity,
    repeatType: 'reverse' as const,
    ease: 'easeInOut' as const,
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 1.5 }}
      className="founder-spotlight"
      aria-hidden="true"
    >
      <motion.div
        animate={reduceMotion ? undefined : { x: [0, xOffset, 0] }}
        transition={beamTransition}
        className="founder-spotlight-side founder-spotlight-left"
      >
        <div
          style={{ transform: `translateY(${translateY}px) rotate(-45deg)`, background: gradientFirst, width, height }}
          className="founder-spotlight-beam left-0"
        />
        <div
          style={{ transform: 'rotate(-45deg) translate(5%, -50%)', background: gradientSecond, width: smallWidth, height, transformOrigin: 'top left' }}
          className="founder-spotlight-beam left-0"
        />
        <div
          style={{ transform: 'rotate(-45deg) translate(-180%, -70%)', background: gradientThird, width: smallWidth, height, transformOrigin: 'top left' }}
          className="founder-spotlight-beam left-0"
        />
      </motion.div>

      <motion.div
        animate={reduceMotion ? undefined : { x: [0, -xOffset, 0] }}
        transition={beamTransition}
        className="founder-spotlight-side founder-spotlight-right"
      >
        <div
          style={{ transform: `translateY(${translateY}px) rotate(45deg)`, background: gradientFirst, width, height }}
          className="founder-spotlight-beam right-0"
        />
        <div
          style={{ transform: 'rotate(45deg) translate(-5%, -50%)', background: gradientSecond, width: smallWidth, height, transformOrigin: 'top right' }}
          className="founder-spotlight-beam right-0"
        />
        <div
          style={{ transform: 'rotate(45deg) translate(180%, -70%)', background: gradientThird, width: smallWidth, height, transformOrigin: 'top right' }}
          className="founder-spotlight-beam right-0"
        />
      </motion.div>
    </motion.div>
  );
}
