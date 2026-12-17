import React from 'react';
import {AbsoluteFill, useCurrentFrame} from 'remotion';

// Persistent 60fps deep-navy architectural blueprint backdrop (zero background text/numbers)
const MOTES = Array.from({length: 18}, (_, i) => ({
  x: ((i * 197 + 83) % 980) + 50,
  y: ((i * 311 + 120) % 1720) + 100,
  r: 2.2 + (i % 4) * 1.4,
  sp: 0.35 + (i % 5) * 0.16,
  lime: i % 3 === 0,
}));

export const GlobalBackdrop = () => {
  const frame = useCurrentFrame();
  const gx1 = 540 + Math.sin(frame * 0.008) * 240;
  const gy1 = 620 + Math.cos(frame * 0.0065) * 180;
  const gx2 = 540 + Math.cos(frame * 0.007) * 280;
  const gy2 = 1320 + Math.sin(frame * 0.0055) * 160;
  const gridShiftY = (frame * 0.45) % 64;

  return (
    <AbsoluteFill
      style={{
        backgroundColor: '#060C1C',
        backgroundImage: [
          `radial-gradient(circle 680px at ${gx1}px ${gy1}px, rgba(42, 92, 178, 0.28) 0%, transparent 72%)`,
          `radial-gradient(circle 540px at ${gx2}px ${gy2}px, rgba(79, 209, 197, 0.13) 0%, transparent 70%)`,
          'linear-gradient(180deg, #070E21 0%, #0A1530 48%, #050B19 100%)',
        ].join(', '),
        overflow: 'hidden',
      }}
    >
      {/* Slowly drifting infinite architectural blueprint grid */}
      <svg width="1080" height="1920" style={{position: 'absolute', inset: 0, pointerEvents: 'none'}}>
        <defs>
          <pattern id="globalGridV6" width="64" height="64" patternUnits="userSpaceOnUse" patternTransform={`translate(0 ${gridShiftY})`}>
            <path d="M 64 0 L 0 0 0 64" fill="none" stroke="rgba(96, 146, 224, 0.085)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="1080" height="1920" fill="url(#globalGridV6)" />
        {MOTES.map((m, i) => {
          const cy = ((m.y - frame * m.sp) % 1920 + 1920) % 1920;
          const op = 0.14 + 0.14 * Math.sin(frame * 0.03 + i);
          return (
            <circle
              key={i}
              cx={m.x}
              cy={cy}
              r={m.r}
              fill={m.lime ? '#D9FF4D' : '#4FD1C5'}
              fillOpacity={op}
            />
          );
        })}
      </svg>

      {/* Subtle cinema edge vignette */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: 'radial-gradient(ellipse at 50% 48%, transparent 55%, rgba(2, 6, 16, 0.62) 100%)',
          pointerEvents: 'none',
        }}
      />
    </AbsoluteFill>
  );
};
