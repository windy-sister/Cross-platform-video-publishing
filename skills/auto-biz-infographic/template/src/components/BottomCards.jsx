import React from 'react';
import {interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {SPRING_SNAPPY, THEME} from '../theme';

// Dynamic count-up display triggered at the exact spoken appearFrame
const KineticValue = ({value, appearFrame = 8}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const m = String(value).match(/^([^\d.-]*)([\d.]+)(.*)$/);
  if (!m) return <>{value}</>;
  const [, pre, numStr, suf] = m;
  const target = parseFloat(numStr);
  const decimals = numStr.includes('.') ? numStr.split('.')[1].length : 0;
  const localFrame = Math.max(0, frame - appearFrame);
  const p =
    frame < appearFrame
      ? 0
      : spring({frame: localFrame, fps, config: {damping: 20, stiffness: 110, mass: 0.9}});
  const cur = target * p;
  const formatted = decimals > 0 ? cur.toFixed(decimals) : Math.round(cur).toLocaleString('en-US');
  return (
    <>
      {pre}
      {formatted}
      {suf}
    </>
  );
};

// Brief highlight pulse when a card pops in on its spoken cue
function useCueEntrance(appearSec, fallbackSec) {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const sec = typeof appearSec === 'number' ? appearSec : fallbackSec;
  const appearFrame = Math.max(0, Math.round(sec * fps));
  const local = frame - appearFrame;
  const s =
    local < 0
      ? 0
      : spring({frame: local, fps, config: SPRING_SNAPPY});
  const flash =
    local < 0
      ? 0
      : interpolate(local, [0, 8, 34], [0, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return {s, appearFrame, flash};
}

export const BottomCards = ({bottom}) => {
  if (!bottom) return null;

  if (bottom.type === 'kpi3') {
    const items = bottom.items || [];
    return (
      <div style={{display: 'flex', gap: 22, width: '100%', height: 228}}>
        {items.map((item, idx) => (
          <KpiCard key={idx} item={item} idx={idx} />
        ))}
      </div>
    );
  }

  if (bottom.type === 'compare2') {
    return <Compare2Cards left={bottom.left || {}} right={bottom.right || {}} />;
  }

  return <BannerCard bottom={bottom} />;
};

const KpiCard = ({item, idx}) => {
  const {s, appearFrame, flash} = useCueEntrance(item.appearSec, 0.15 + idx * 0.5);
  const border = item.accent === 'lime' ? THEME.lime : item.accent === 'coral' ? THEME.coral : THEME.cyan;
  const glowColor =
    item.accent === 'lime'
      ? 'rgba(217, 255, 77, 0.48)'
      : item.accent === 'coral'
      ? 'rgba(242, 153, 74, 0.45)'
      : 'rgba(79, 209, 197, 0.45)';

  return (
    <div
      style={{
        flex: 1,
        borderRadius: 24,
        background: 'linear-gradient(180deg, rgba(24, 41, 78, 0.92) 0%, rgba(12, 22, 46, 0.95) 100%)',
        border: `2px solid ${border}`,
        boxShadow: `0 12px 30px rgba(0,0,0,0.35), 0 0 ${Math.round(36 * flash)}px ${glowColor}, inset 0 1px 0 rgba(255,255,255,0.2)`,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
        transform: `translateY(${interpolate(s, [0, 1], [44, 0])}px) scale(${interpolate(s, [0, 1], [0.88, 1])})`,
        opacity: s,
      }}
    >
      <div style={{fontSize: 48, fontWeight: 900, color: border, letterSpacing: -0.5}}>
        <KineticValue value={item.value} appearFrame={appearFrame} />
      </div>
      <div style={{fontSize: 25, fontWeight: 700, color: THEME.muted}}>{item.label}</div>
    </div>
  );
};

const Compare2Cards = ({left, right}) => {
  const entL = useCueEntrance(left.appearSec, 0.15);
  const entR = useCueEntrance(right.appearSec, 1.0);
  const leftIsCoral = left.variant === 'coral';
  const rightIsLime = right.variant === 'lime';

  const cardStyle = (isLime, ent) =>
    isLime
      ? {
          flex: 1,
          borderRadius: 26,
          background: `linear-gradient(135deg, ${THEME.lime} 0%, #B8EB2D 100%)`,
          color: THEME.ink,
          padding: '26px 28px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'center',
          textAlign: 'center',
          gap: 14,
          transform: `translateY(${interpolate(ent.s, [0, 1], [44, 0])}px) scale(${interpolate(ent.s, [0, 1], [0.9, 1])})`,
          opacity: ent.s,
          boxShadow: `0 14px 36px ${THEME.limeGlow}, 0 0 ${Math.round(38 * ent.flash)}px rgba(217,255,77,0.55)`,
        }
      : {
          flex: 1,
          borderRadius: 26,
          background: 'linear-gradient(180deg, rgba(24, 40, 74, 0.92) 0%, rgba(13, 23, 46, 0.95) 100%)',
          border: `2px solid ${THEME.coral}`,
          padding: '26px 28px',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          alignItems: 'center',
          textAlign: 'center',
          gap: 14,
          transform: `translateY(${interpolate(ent.s, [0, 1], [44, 0])}px) scale(${interpolate(ent.s, [0, 1], [0.9, 1])})`,
          opacity: ent.s,
          boxShadow: `0 12px 30px rgba(0,0,0,0.35), 0 0 ${Math.round(32 * ent.flash)}px rgba(242,153,74,0.45), inset 0 1px 0 rgba(255,255,255,0.16)`,
        };

  const lLime = !leftIsCoral;
  const rLime = rightIsLime;

  return (
    <div style={{display: 'flex', gap: 24, width: '100%', height: 242}}>
      <div style={cardStyle(lLime, entL)}>
        <div style={{fontSize: 37, fontWeight: 900, color: lLime ? THEME.ink : THEME.coral}}>{left.title}</div>
        <div style={{fontSize: 25, fontWeight: 700, color: lLime ? THEME.ink : THEME.muted, opacity: lLime ? 0.86 : 1}}>
          {left.desc}
        </div>
      </div>
      <div style={cardStyle(rLime, entR)}>
        <div style={{fontSize: 37, fontWeight: 900, color: rLime ? THEME.ink : THEME.coral}}>{right.title}</div>
        <div style={{fontSize: 25, fontWeight: 700, color: rLime ? THEME.ink : THEME.muted, opacity: rLime ? 0.86 : 1}}>
          {right.desc}
        </div>
      </div>
    </div>
  );
};

const BannerCard = ({bottom}) => {
  const {s, flash} = useCueEntrance(bottom.appearSec, 0.2);
  return (
    <div
      style={{
        width: '100%',
        height: 226,
        borderRadius: 28,
        background: `linear-gradient(135deg, ${THEME.lime} 0%, #B4E828 100%)`,
        color: THEME.ink,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 14,
        padding: '24px 36px',
        textAlign: 'center',
        transform: `translateY(${interpolate(s, [0, 1], [34, 0])}px) scale(${interpolate(s, [0, 1], [0.9, 1])})`,
        opacity: s,
        boxShadow: `0 16px 42px ${THEME.limeGlow}, 0 0 ${Math.round(40 * flash)}px rgba(217,255,77,0.6)`,
      }}
    >
      <div style={{fontSize: 44, fontWeight: 900}}>{bottom.title}</div>
      {bottom.desc ? <div style={{fontSize: 28, fontWeight: 700, opacity: 0.84}}>{bottom.desc}</div> : null}
    </div>
  );
};
