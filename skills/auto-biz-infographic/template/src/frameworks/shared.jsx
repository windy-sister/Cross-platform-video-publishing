import React from 'react';
import {Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {SPRING_SNAPPY, THEME} from '../theme';

// Cue-driven spring + brief entrance highlight flash
export function useBeat(sec, config = SPRING_SNAPPY) {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const startF = Math.max(0, Math.round((sec || 0) * fps));
  const local = frame - startF;
  if (local < 0) return {s: 0, flash: 0, local};
  const s = spring({frame: local, fps, config});
  const flash = interpolate(local, [0, 8, 32], [0, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return {s, flash, local};
}

export function cueAt(scene, idx, fallback) {
  const arr = scene?.cuesSec || [];
  if (typeof arr[idx] === 'number') return arr[idx];
  return fallback;
}

export function resolveColor(accent) {
  if (accent === 'coral') return THEME.coral;
  if (accent === 'cyan') return THEME.cyan;
  if (accent === 'red') return THEME.red;
  if (accent === 'white') return THEME.white;
  return THEME.lime;
}

export const FloatStat = ({value, label, accent = 'lime', appearSec = 0.2}) => {
  const {s, flash, local} = useBeat(appearSec, SPRING_SNAPPY);
  const {fps} = useVideoConfig();
  const col = resolveColor(accent);
  const glow =
    accent === 'coral' ? 'rgba(242,153,74,0.42)' : accent === 'cyan' ? 'rgba(79,209,197,0.42)' : 'rgba(217,255,77,0.45)';
  let shown = value;
  const m = String(value ?? '').match(/^([^\d.-]*)([\d.]+)(.*)$/);
  if (m && local >= 0) {
    const [, pre, numStr, suf] = m;
    const dec = numStr.includes('.') ? numStr.split('.')[1].length : 0;
    const cp = spring({frame: local, fps, config: {damping: 20, stiffness: 115, mass: 0.9}});
    const val = parseFloat(numStr) * cp;
    shown = `${pre}${dec > 0 ? val.toFixed(dec) : Math.round(val)}${suf}`;
  }
  return (
    <div
      style={{
        flex: 1,
        borderRadius: 20,
        background: 'linear-gradient(180deg, rgba(16, 30, 60, 0.86) 0%, rgba(8, 16, 36, 0.92) 100%)',
        border: `1.5px solid ${col}`,
        boxShadow: `0 12px 30px rgba(0,0,0,0.4), 0 0 ${Math.round(34 * flash)}px ${glow}`,
        padding: '20px 14px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
        transform: `translateY(${interpolate(s, [0, 1], [38, 0])}px) scale(${interpolate(s, [0, 1], [0.88, 1])})`,
        opacity: s,
      }}
    >
      <div style={{fontSize: 42, fontWeight: 900, color: col, lineHeight: 1.05}}>{shown}</div>
      <div style={{fontSize: 22, fontWeight: 700, color: THEME.muted, textAlign: 'center'}}>{label}</div>
    </div>
  );
};

export const SafeCarImg = ({src, style}) => {
  if (!src) {
    return (
      <div
        style={{
          width: style?.width || 360,
          height: 150,
          borderRadius: 22,
          border: `2px dashed rgba(79,209,197,0.5)`,
          backgroundColor: 'rgba(14,28,56,0.65)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: THEME.cyan,
          fontSize: 24,
          fontWeight: 800,
        }}
      >
        实车衍生素材占位
      </div>
    );
  }
  return <Img src={staticFile(src)} style={style} />;
};

// Micro-interactive tap ripple pulse fired when a spoken beat lands
export const TapRipple = ({local, color = THEME.lime, size = 88}) => {
  if (local < 0 || local > 34) return null;
  const p = local / 34;
  return (
    <div
      style={{
        position: 'absolute',
        left: '50%',
        top: '50%',
        width: size * (0.4 + p * 1.4),
        height: size * (0.4 + p * 1.4),
        transform: 'translate(-50%, -50%)',
        borderRadius: '50%',
        border: `3px solid ${color}`,
        opacity: (1 - p) * 0.75,
        pointerEvents: 'none',
      }}
    />
  );
};

// Dim-to-Ignite state machine (learned from full-frame forensic study):
// Card rests in low-contrast dim navy before `igniteSec`, then snaps into bright spotlight on exact spoken beat
export function useIgnite(igniteSec) {
  const {s, flash, local} = useBeat(igniteSec, SPRING_SNAPPY);
  return {
    ignited: s > 0.05,
    progress: s,
    flash,
    local,
    dimOpacity: interpolate(s, [0, 1], [0.48, 1]),
  };
}
