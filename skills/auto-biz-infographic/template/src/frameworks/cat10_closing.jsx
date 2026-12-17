import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {SPRING_SMOOTH, SPRING_SNAPPY, THEME} from '../theme';
import {cueAt, SafeCarImg, useBeat} from './shared';

// 46. category_rewrite: Convergence blades + dual-car throne clash + discussion hook
export const CategoryRewrite = ({scene}) => {
  const frame = useCurrentFrame();
  const d = scene.data || {};
  const bTop = useBeat(cueAt(scene, 0, 0.3), SPRING_SNAPPY);
  const bMid = useBeat(cueAt(scene, 1, 2.5), SPRING_SNAPPY);
  const bClash = useBeat(cueAt(scene, 2, 5.0), SPRING_SMOOTH);
  const bHook = useBeat(cueAt(scene, 3, 7.5), SPRING_SNAPPY);
  const dash = (frame * 8) % 44;
  const blades = d.blades || [
    {t: '错位定价', s: '降维打法', col: THEME.lime},
    {t: '短板标配', s: '入门即高配', col: THEME.cyan},
    {t: '生态体验', s: '拒绝凑合感', col: THEME.coral},
  ];

  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 390, left: 48, right: 48, display: 'flex', flexDirection: 'column', gap: 28, alignItems: 'center'}}>
        <div style={{width: '100%', borderRadius: 22, backgroundColor: 'rgba(13,25,50,0.92)', border: `2px solid ${THEME.coral}`, padding: '24px 28px', textAlign: 'center', fontSize: 34, fontWeight: 900, color: THEME.white, opacity: bTop.s}}>
          {d.thesis || '行业竞争逻辑已经彻底改写'}
        </div>
        <div style={{display: 'flex', gap: 20, width: '100%', opacity: bMid.s}}>
          {blades.map((b, i) => (
            <div key={i} style={{flex: 1, borderRadius: 20, backgroundColor: 'rgba(10,20,42,0.9)', border: `2px solid ${b.col}`, padding: '20px 14px', textAlign: 'center'}}>
              <div style={{fontSize: 28, fontWeight: 900, color: b.col}}>{b.t}</div>
              <div style={{fontSize: 21, fontWeight: 700, color: THEME.muted, marginTop: 8}}>{b.s}</div>
            </div>
          ))}
        </div>
        <svg width="960" height="62" viewBox="0 0 960 62" style={{opacity: bClash.s}}>
          <line x1="160" y1="0" x2="480" y2="56" stroke={THEME.lime} strokeWidth="4.5" strokeDasharray="14 10" strokeDashoffset={-dash} />
          <line x1="480" y1="0" x2="480" y2="56" stroke={THEME.cyan} strokeWidth="4.5" strokeDasharray="14 10" strokeDashoffset={-dash} />
          <line x1="800" y1="0" x2="480" y2="56" stroke={THEME.coral} strokeWidth="4.5" strokeDasharray="14 10" strokeDashoffset={-dash} />
        </svg>
        <div style={{width: '100%', borderRadius: 28, background: 'linear-gradient(135deg, rgba(22,46,78,0.92), rgba(10,20,42,0.95))', border: `2.5px solid ${THEME.lime}`, padding: '26px 32px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', opacity: bClash.s}}>
          <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', width: 320}}>
            <SafeCarImg src={d.leftImage} style={{width: 270, height: 'auto'}} />
            <div style={{fontSize: 25, fontWeight: 800, color: THEME.lime, marginTop: 8}}>{d.leftLabel || '破局主角'}</div>
          </div>
          <div style={{fontSize: 52, fontWeight: 900, color: THEME.lime}}>VS</div>
          <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', width: 320}}>
            <SafeCarImg src={d.rightImage} style={{width: 270, height: 'auto'}} />
            <div style={{fontSize: 25, fontWeight: 800, color: THEME.coral, marginTop: 8}}>{d.rightLabel || '行业标杆'}</div>
          </div>
        </div>
        <div style={{width: '100%', borderRadius: 26, background: `linear-gradient(135deg, ${THEME.lime}, #B4E828)`, color: THEME.ink, padding: '30px 36px', textAlign: 'center', opacity: bHook.s}}>
          <div style={{fontSize: 40, fontWeight: 900}}>{d.question || '你觉得下一位被改写格局的标杆是谁？'}</div>
          <div style={{fontSize: 28, fontWeight: 800, opacity: 0.85, marginTop: 8}}>评论区聊聊你的看法 ↓</div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 47. verdict_scale: Tilting commercial value balance scale
export const VerdictScale = ({scene}) => {
  const d = scene.data || {};
  const b0 = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const tilt = interpolate(b0.s, [0, 1], [0, -11]);
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 520, left: 60, right: 60, display: 'flex', flexDirection: 'column', alignItems: 'center'}}>
        <div style={{width: 860, height: 14, borderRadius: 999, backgroundColor: THEME.cyan, transform: `rotate(${tilt}deg)`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', position: 'relative'}}>
          <div style={{position: 'absolute', left: 10, bottom: 26, width: 320, borderRadius: 20, backgroundColor: THEME.lime, color: THEME.ink, padding: '22px 20px', textAlign: 'center', fontSize: 32, fontWeight: 900}}>{d.winSide || '真实产品力 + 精准刀法'}</div>
          <div style={{position: 'absolute', right: 10, bottom: 26, width: 300, borderRadius: 20, backgroundColor: 'rgba(18,26,48,0.92)', border: `2px solid ${THEME.coral}`, color: THEME.coral, padding: '22px 20px', textAlign: 'center', fontSize: 30, fontWeight: 900}}>{d.loseSide || '旧有先发红利'}</div>
        </div>
        <div style={{width: 0, height: 0, borderLeft: '46px solid transparent', borderRight: '46px solid transparent', borderBottom: `86px solid ${THEME.cyan}`, marginTop: 18}} />
      </div>
      <div style={{position: 'absolute', top: 1180, left: 52, right: 52, borderRadius: 26, backgroundColor: 'rgba(12,24,48,0.92)', border: `2px solid ${THEME.lime}`, padding: '32px 36px', textAlign: 'center', fontSize: 38, fontWeight: 900, color: THEME.lime}}>
        {d.verdict || '天平已彻底倒向更懂中国家庭的精准产品'}
      </div>
    </AbsoluteFill>
  );
};

// 48. quote_spotlight: Visual hero closing (NO redundant quotation marks!)
export const QuoteSpotlight = ({scene}) => {
  const d = scene.data || {};
  const b0 = useBeat(cueAt(scene, 0, 0.15), SPRING_SMOOTH);
  const b1 = useBeat(cueAt(scene, 1, 1.8), SPRING_SMOOTH);
  return (
    <AbsoluteFill>
      {d.heroImage ? (
        <div
          style={{
            position: 'absolute',
            top: 410,
            left: 56,
            right: 56,
            height: 620,
            borderRadius: 30,
            overflow: 'hidden',
            opacity: b0.s,
            transform: `scale(${interpolate(b0.s, [0, 1], [1.03, 1])})`,
            boxShadow: '0 28px 64px rgba(0,0,0,0.62)',
            border: '1px solid rgba(140,168,200,0.2)',
          }}
        >
          <SafeCarImg src={d.heroImage} style={{width: '100%', height: '100%', objectFit: 'cover'}} />
          <div style={{position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(7,14,26,0.06) 40%, rgba(7,14,26,0.92) 100%)'}} />
        </div>
      ) : null}
      <div
        style={{
          position: 'absolute',
          top: d.heroImage ? 1085 : 540,
          left: 72,
          right: 72,
          textAlign: 'center',
          opacity: b1.s,
          transform: `translateY(${interpolate(b1.s, [0, 1], [24, 0])}px)`,
        }}
      >
        <div style={{width: 72, height: 4, borderRadius: 99, backgroundColor: THEME.lime, margin: '0 auto 28px'}} />
        <div style={{fontSize: 44, fontWeight: 900, color: THEME.white, lineHeight: 1.42}}>
          {d.quote || '真正颠覆市场的，从来不是低价内卷，而是用同价位给到越级体验。'}
        </div>
        <div style={{fontSize: 25, fontWeight: 700, color: THEME.muted, marginTop: 24}}>
          {d.author || '商业复盘'}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 49. next_target_radar: Crosshair target lock-on interactive closing
export const NextTargetRadar = ({scene}) => {
  const frame = useCurrentFrame();
  const d = scene.data || {};
  const rot = (frame * 1.2) % 360;
  const b0 = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const b1 = useBeat(cueAt(scene, 1, 2.0), SPRING_SNAPPY);
  return (
    <AbsoluteFill>
      <svg width="640" height="640" viewBox="0 0 640 640" style={{position: 'absolute', top: 430, left: 220, opacity: b0.s}}>
        <g transform={`rotate(${rot} 320 320)`}>
          <circle cx="320" cy="320" r="260" fill="none" stroke={THEME.lime} strokeWidth="4" strokeDasharray="36 22" />
        </g>
        <circle cx="320" cy="320" r="170" fill="none" stroke={THEME.cyan} strokeWidth="3" />
        <line x1="320" y1="30" x2="320" y2="610" stroke="rgba(79,209,197,0.45)" strokeWidth="2.5" />
        <line x1="30" y1="320" x2="610" y2="320" stroke="rgba(79,209,197,0.45)" strokeWidth="2.5" />
        <text x="320" y="338" textAnchor="middle" fill={THEME.lime} fontSize="72" fontWeight="900">NEXT ?</text>
      </svg>
      <div style={{position: 'absolute', top: 1180, left: 52, right: 52, borderRadius: 28, background: `linear-gradient(135deg, ${THEME.lime}, #B4E828)`, color: THEME.ink, padding: '32px 36px', textAlign: 'center', opacity: b1.s}}>
        <div style={{fontSize: 42, fontWeight: 900}}>{d.question || '下一位被撕开口子的行业标杆会是谁？'}</div>
        <div style={{fontSize: 28, fontWeight: 800, opacity: 0.85, marginTop: 8}}>评论区留下你的预测 ↓</div>
      </div>
    </AbsoluteFill>
  );
};

// 50. checklist_summary: 3 checked commercial takeaways + closing CTA
export const ChecklistSummary = ({scene}) => {
  const d = scene.data || {};
  const checks = d.checks || [
    '先找准对手最难立刻改掉的体验软肋',
    '用越级空间或核心架构形成第一眼反差',
    '补齐智能化与口碑闭环，让用户用脚投票',
  ];
  const bCta = useBeat(cueAt(scene, 3, 3.2), SPRING_SNAPPY);
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 430, left: 52, right: 52, display: 'flex', flexDirection: 'column', gap: 28}}>
        {checks.map((txt, i) => {
          const b = useBeat(cueAt(scene, i, 0.25 + i * 0.85), SPRING_SNAPPY);
          return (
            <div key={i} style={{borderRadius: 22, backgroundColor: 'rgba(12,24,48,0.92)', border: `2px solid ${THEME.lime}`, padding: '28px 30px', display: 'flex', alignItems: 'center', gap: 22, opacity: b.s}}>
              <div style={{width: 56, height: 56, borderRadius: 16, backgroundColor: THEME.lime, color: THEME.ink, fontSize: 34, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0}}>✓</div>
              <div style={{fontSize: 32, fontWeight: 900, color: THEME.white}}>{txt}</div>
            </div>
          );
        })}
      </div>
      <div style={{position: 'absolute', top: 1200, left: 52, right: 52, borderRadius: 26, background: `linear-gradient(135deg, ${THEME.lime}, #B4E828)`, color: THEME.ink, padding: '28px 34px', textAlign: 'center', opacity: bCta.s}}>
        <div style={{fontSize: 38, fontWeight: 900}}>{d.cta || '点赞收藏，下期继续拆解下一个爆款密码'}</div>
      </div>
    </AbsoluteFill>
  );
};
