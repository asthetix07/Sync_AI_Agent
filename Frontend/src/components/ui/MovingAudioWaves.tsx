"use client";

import React from "react";
import { motion } from "framer-motion";

interface MovingAudioWavesProps {
  /** Compact ("sm") for inline play buttons, "md" for horizontal modal, "lg" for tall modal. */
  size?: "sm" | "md" | "lg";
  /** Optional normalized mic input level (0..1) for live voice-reactive bars. */
  audioLevel?: number;
}

const BAR_CONFIG = [
  { mult: 0.45, minSm: 4, maxSm: 10, minMd: 6, maxMd: 16, minLg: 10, maxLg: 26, delay: 0 },
  { mult: 0.85, minSm: 6, maxSm: 15, minMd: 9, maxMd: 24, minLg: 16, maxLg: 42, delay: 0.12 },
  { mult: 1.0, minSm: 8, maxSm: 16, minMd: 11, maxMd: 28, minLg: 22, maxLg: 52, delay: 0.24 },
  { mult: 0.75, minSm: 5, maxSm: 14, minMd: 8, maxMd: 22, minLg: 14, maxLg: 38, delay: 0.16 },
  { mult: 0.5, minSm: 4, maxSm: 11, minMd: 6, maxMd: 18, minLg: 10, maxLg: 28, delay: 0.08 },
];

/**
 * Animated moving audio waveform bars.
 * When `audioLevel` is passed, bars react to live microphone input;
 * otherwise they animate continuously for response audio playback.
 */
export default function MovingAudioWaves({
  size = "sm",
  audioLevel,
}: MovingAudioWavesProps) {
  const isLiveMic = typeof audioLevel === "number";
  const isLarge = size === "lg";
  const isMedium = size === "md";

  const containerClass = isLarge
    ? "gap-1.5 h-14"
    : isMedium
      ? "gap-1 h-7"
      : "gap-[2px] h-4 w-4";

  const barWidthClass = isLarge ? "w-1.5" : isMedium ? "w-[3px]" : "w-[2px]";

  return (
    <span
      className={`inline-flex items-center justify-center ${containerClass}`}
      aria-hidden="true"
    >
      {BAR_CONFIG.map((bar, idx) => {
        const minH = isLarge ? bar.minLg : isMedium ? bar.minMd : bar.minSm;
        const maxH = isLarge ? bar.maxLg : isMedium ? bar.maxMd : bar.maxSm;

        if (isLiveMic) {
          const span = maxH - minH;
          const height = Math.max(
            minH,
            Math.round(minH + audioLevel * span * bar.mult)
          );
          return (
            <motion.span
              key={idx}
              className={`${barWidthClass} rounded-full bg-gradient-to-t from-blue-600 to-sky-300`}
              animate={{
                height: `${height}px`,
                opacity: 0.7 + audioLevel * 0.3,
              }}
              transition={{ duration: 0.08, ease: "easeOut" }}
            />
          );
        }

        const midH = Math.round((minH + maxH) / 2);

        return (
          <motion.span
            key={idx}
            className={`${barWidthClass} rounded-full bg-gradient-to-t from-blue-600 to-sky-400`}
            animate={{
              height: [minH, maxH, midH, maxH - 2, minH],
            }}
            transition={{
              duration: 0.9,
              repeat: Infinity,
              ease: "easeInOut",
              delay: bar.delay,
            }}
          />
        );
      })}
    </span>
  );
}
