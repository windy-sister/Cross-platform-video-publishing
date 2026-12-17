import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {SPRING_SMOOTH, SPRING_SNAPPY, THEME} from '../theme';
import {cueAt, FloatStat, resolveColor, SafeCarImg, useBeat} from './shared';

// 01. surge_curve: Edge-to-edge neon surge curve + car riding peak + benchmark line
export const SurgeCurve = ({scene}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const d = scene.data || {};
  const c0 = cueAt(scene, 0, 0.15);
  const c1 = cueAt(scene, 1, 2.8);
  const c2 = cueAt(scene, 2, 5.2);
  const f1 = Math.round(c0 * fps);
  const f2 = Math.round(c1 * fps);
  const f3 = Math.round(c2 * fps);
  const p =
    frame < f2
      ? interpolate(frame, [f1, f1 + 36], [0, 0.36], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})
      : frame < f3
      ? interpolate(frame, [f2, f2 + 38], [0.36, 0.72], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})
      : interpolate(frame, [f3, f3 + 42], [0.72, 1.0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const b2 = useBeat(c1, SPRING_SNAPPY);
  const b3 = useBeat(c2, SPRING_SNAPPY);
  const pathLen = 1120;
  const dPath = 'M 45 1160 C 260 1120, 430 950, 580 770 C 730 590, 870 515, 1020 465';
  const carX = interpolate(p, [0, 0.55, 1], [100, 540, 855]);
  const carY = interpolate(p, [0, 0.55, 1], [1095, 750, 475]);
  const stats = d.stats || [
    {value: '25.35万', label: '首发门槛', accent: 'cyan'},
    {value: '20万+', label: '爆发节点', accent: 'coral'},
    {value: '28.9万', label: '巅峰大定', accent: 'lime'},
  ];

  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', left: 56, top: 385, zIndex: 10}}>
        <div style={{fontSize: 30, fontWeight: 800, color: THEME.muted}}>{d.metricLabel || '核心增长数据冲顶'}</div>
        <div style={{fontSize: 144, fontWeight: 900, color: THEME.lime, lineHeight: 1.0, marginTop: 8, textShadow: `0 0 44px ${THEME.limeGlow}`}}>
          {d.metricValue || `${(28.9 * p).toFixed(1)}万`}
        </div>
      </div>
      <svg width="1080" height="1920" style={{position: 'absolute', inset: 0, pointerEvents: 'none'}}>
        {[580, 780, 980, 1180].map((y, i) => (
          <line key={i} x1="40" y1={y} x2="1040" y2={y} stroke="rgba(120,158,220,0.12)" strokeWidth="2" />
        ))}
        {d.benchmarkLabel ? (
          <g opacity={b2.s}>
            <line x1="40" y1="690" x2="1040" y2="690" stroke={THEME.coral} strokeWidth="3" strokeDasharray="14 12" />
            <text x="64" y="672" fill={THEME.coral} fontSize="26" fontWeight="900">{d.benchmarkLabel}</text>
          </g>
        ) : null}
        <path d={dPath} fill="none" stroke={THEME.lime} strokeOpacity="0.24" strokeWidth="32" strokeLinecap="round" strokeDasharray={pathLen} strokeDashoffset={pathLen * (1 - p)} />
        <path d={dPath} fill="none" stroke={THEME.lime} strokeWidth="11" strokeLinecap="round" strokeDasharray={pathLen} strokeDashoffset={pathLen * (1 - p)} />
        {b3.s > 0.05 ? <circle cx="1020" cy="465" r="18" fill={THEME.white} stroke={THEME.lime} strokeWidth="6" opacity={b3.s} /> : null}
      </svg>
      {d.carImage ? (
        <div style={{position: 'absolute', left: carX - 160, top: carY - 76, transform: 'rotate(-18deg)'}}>
          <SafeCarImg src={d.carImage} style={{width: 330, height: 'auto', filter: 'drop-shadow(0 22px 24px rgba(0,0,0,0.72))'}} />
        </div>
      ) : null}
      <div style={{position: 'absolute', top: 1320, left: 48, right: 48, display: 'flex', gap: 20}}>
        {stats.map((st, i) => (
          <FloatStat key={i} value={st.value} label={st.label} accent={st.accent} appearSec={cueAt(scene, i, 0.2 + i * 1.4)} />
        ))}
      </div>
    </AbsoluteFill>
  );
};

// 02. bar_race_h: Horizontal animated ranking race bars
export const BarRaceH = ({scene}) => {
  const d = scene.data || {};
  const rows = d.rows || [
    {name: '领跑车型 A', val: '5.2万台', pct: 0.96, accent: 'lime'},
    {name: '标杆车型 B', val: '4.1万台', pct: 0.78, accent: 'cyan'},
    {name: '竞品车型 C', val: '2.6万台', pct: 0.52, accent: 'coral'},
    {name: '竞品车型 D', val: '1.8万台', pct: 0.36, accent: 'coral'},
  ];
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 410, left: 52, right: 52, display: 'flex', flexDirection: 'column', gap: 34}}>
        {rows.map((r, i) => {
          const b = useBeat(cueAt(scene, i, 0.2 + i * 0.7), SPRING_SMOOTH);
          const col = resolveColor(r.accent);
          return (
            <div key={i} style={{display: 'flex', flexDirection: 'column', gap: 12, opacity: b.s}}>
              <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline'}}>
                <span style={{fontSize: 34, fontWeight: 900, color: i === 0 ? THEME.lime : THEME.white}}>
                  0{i + 1} · {r.name}
                </span>
                <span style={{fontSize: 38, fontWeight: 900, color: col}}>{r.val}</span>
              </div>
              <div style={{width: '100%', height: 42, borderRadius: 999, backgroundColor: 'rgba(18,34,66,0.82)', overflow: 'hidden', padding: 5}}>
                <div style={{width: `${Math.max(6, Math.round(r.pct * 100 * b.s))}%`, height: '100%', borderRadius: 999, backgroundColor: col, boxShadow: i === 0 ? `0 0 24px ${THEME.limeGlow}` : 'none'}} />
              </div>
            </div>
          );
        })}
      </div>
      {d.footnote ? (
        <div style={{position: 'absolute', top: 1350, left: 52, right: 52, borderRadius: 22, backgroundColor: 'rgba(12,24,48,0.9)', border: `2px solid ${THEME.lime}`, padding: '24px 30px', textAlign: 'center', fontSize: 32, fontWeight: 900, color: THEME.lime}}>
          {d.footnote}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

// 03. bar_columns_v: Vertical step explosion columns + YoY growth callout
export const BarColumnsV = ({scene}) => {
  const d = scene.data || {};
  const cols = d.columns || [
    {label: 'Q1', val: '1.2万', pct: 0.30, accent: 'cyan'},
    {label: 'Q2', val: '2.5万', pct: 0.52, accent: 'cyan'},
    {label: 'Q3', val: '3.9万', pct: 0.76, accent: 'coral'},
    {label: 'Q4', val: '5.4万', pct: 0.98, accent: 'lime'},
  ];
  const badgeBeat = useBeat(cueAt(scene, cols.length - 1, 2.2), SPRING_SNAPPY);
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 430, left: 56, right: 56, height: 760, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-around', borderBottom: '3px solid rgba(120,158,220,0.35)', paddingBottom: 20}}>
        {cols.map((col, i) => {
          const b = useBeat(cueAt(scene, i, 0.2 + i * 0.65), SPRING_SMOOTH);
          const color = resolveColor(col.accent);
          const h = Math.round(580 * col.pct * b.s);
          return (
            <div key={i} style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, width: 175}}>
              <div style={{fontSize: 34, fontWeight: 900, color, opacity: b.s}}>{col.val}</div>
              <div style={{width: 120, height: h, borderRadius: '20px 20px 6px 6px', background: `linear-gradient(180deg, ${color} 0%, rgba(12,24,48,0.85) 100%)`, border: `2px solid ${color}`, boxShadow: i === cols.length - 1 ? `0 0 32px ${THEME.limeGlow}` : 'none'}} />
              <div style={{fontSize: 28, fontWeight: 800, color: THEME.muted}}>{col.label}</div>
            </div>
          );
        })}
      </div>
      <div style={{position: 'absolute', top: 1280, left: 52, right: 52, borderRadius: 24, background: `linear-gradient(135deg, ${THEME.lime}, #B4E828)`, color: THEME.ink, padding: '28px 34px', textAlign: 'center', opacity: badgeBeat.s, transform: `scale(${interpolate(badgeBeat.s, [0, 1], [0.9, 1])})`}}>
        <div style={{fontSize: 40, fontWeight: 900}}>{d.summary || '连续四个周期阶梯式暴涨，彻底撕开市场缺口'}</div>
      </div>
    </AbsoluteFill>
  );
};

// 04. cliff_drop: Challengers' 3-month cliff-drop curve + editorial stamps
export const CliffDrop = ({scene}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const d = scene.data || {};
  const b0 = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const b1 = useBeat(cueAt(scene, 1, 2.0), SPRING_SNAPPY);
  const b2 = useBeat(cueAt(scene, 2, 3.6), SPRING_SNAPPY);
  const dropStart = Math.round(cueAt(scene, 0, 0.2) * fps);
  const dropP = interpolate(frame, [dropStart + 6, dropStart + 68], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 410, left: 52, right: 52, opacity: b0.s}}>
        <div style={{fontSize: 38, fontWeight: 900, color: THEME.red}}>{d.chartTitle || '上市即巅峰 · 三个月后断崖回落'}</div>
        <svg width="976" height="580" viewBox="0 0 976 580" style={{marginTop: 20}}>
          {[90, 220, 350, 480].map((y, i) => (
            <line key={i} x1="20" y1={y} x2="956" y2={y} stroke="rgba(120,158,220,0.15)" strokeWidth="2" />
          ))}
          <path d="M 45 160 C 175 65, 310 110, 450 280 C 600 445, 760 465, 930 490" fill="none" stroke="rgba(255,107,87,0.22)" strokeWidth="26" strokeLinecap="round" strokeDasharray="1160" strokeDashoffset={1160 * (1 - dropP)} />
          <path d="M 45 160 C 175 65, 310 110, 450 280 C 600 445, 760 465, 930 490" fill="none" stroke={THEME.red} strokeWidth="10" strokeLinecap="round" strokeDasharray="1160" strokeDashoffset={1160 * (1 - dropP)} />
          <text x="45" y="545" fill={THEME.muted} fontSize="26" fontWeight="700">{d.x1 || '首月冲高'}</text>
          <text x="488" y="545" fill={THEME.red} fontSize="28" fontWeight="900" textAnchor="middle">{d.x2 || '3 个月断崖'}</text>
          <text x="930" y="545" fill={THEME.muted} fontSize="26" fontWeight="700" textAnchor="end">{d.x3 || '半年后'}</text>
        </svg>
        <div style={{position: 'absolute', right: 32, top: 140, backgroundColor: 'rgba(255,76,60,0.22)', border: `2px solid ${THEME.red}`, color: THEME.white, fontSize: 34, fontWeight: 900, padding: '14px 28px', borderRadius: 16, transform: `rotate(-3deg) scale(${interpolate(b1.s, [0, 1], [1.35, 1])})`, opacity: b1.s}}>
          {d.stamp1 || '“谁打谁翻车”'}
        </div>
        <div style={{position: 'absolute', left: 48, top: 410, backgroundColor: 'rgba(242,153,74,0.18)', border: `2px solid ${THEME.coral}`, color: THEME.coral, fontSize: 30, fontWeight: 900, padding: '12px 24px', borderRadius: 16, transform: `rotate(2deg) scale(${interpolate(b2.s, [0, 1], [1.3, 1])})`, opacity: b2.s}}>
          {d.stamp2 || '“纯堆料也难撼动”'}
        </div>
      </div>
      <div style={{position: 'absolute', top: 1240, left: 52, right: 52, display: 'flex', gap: 22}}>
        <FloatStat value={d.stat1Val || 'TOP 1'} label={d.stat1Lbl || '旧霸主护城河'} accent="coral" appearSec={cueAt(scene, 0, 0.3)} />
        <FloatStat value={d.stat2Val || '-65%'} label={d.stat2Lbl || '挑战者次季掉量'} accent="red" appearSec={cueAt(scene, 1, 2.0)} />
      </div>
    </AbsoluteFill>
  );
};

// 05. milestone_stairs: Hero car + visual ascending breakthrough trajectory
export const MilestoneStairs = ({scene}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const d = scene.data || {};
  const steps = d.steps || [
    {time: '3 分钟', num: '20 万台', desc: '瞬间破圈引爆全网', accent: 'cyan'},
    {time: '1 小时', num: '28.9 万台', desc: '刷新行业大定纪录', accent: 'coral'},
    {time: '首季度', num: '稳居前列', desc: '产能爬坡持续领跑', accent: 'lime'},
  ];
  const carIn = useBeat(0.05, SPRING_SMOOTH);
  const curveP = interpolate(frame, [10, Math.round(fps * 3.8)], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const nodes = [
    {x: 170, y: 410},
    {x: 540, y: 270},
    {x: 890, y: 120},
  ];

  return (
    <AbsoluteFill>
      {d.heroImage ? (
        <div
          style={{
            position: 'absolute',
            top: 390,
            left: 56,
            right: 56,
            height: 520,
            borderRadius: 28,
            overflow: 'hidden',
            opacity: carIn.s,
            transform: `scale(${interpolate(carIn.s, [0, 1], [1.04, 1])})`,
            boxShadow: '0 24px 56px rgba(0,0,0,0.55)',
            border: '1px solid rgba(140,168,200,0.22)',
          }}
        >
          <SafeCarImg src={d.heroImage} style={{width: '100%', height: '100%', objectFit: 'cover'}} />
          <div style={{position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(7,14,26,0.08) 45%, rgba(7,14,26,0.88) 100%)'}} />
        </div>
      ) : null}

      {/* Visual Rising Trajectory Curve */}
      <svg width="1080" height="520" viewBox="0 0 1080 520" style={{position: 'absolute', top: d.heroImage ? 905 : 460, left: 0}}>
        {[120, 265, 410].map((y, i) => (
          <line key={i} x1="72" y1={y} x2="1008" y2={y} stroke="rgba(120,148,184,0.14)" strokeWidth="2" strokeDasharray="8 10" />
        ))}
        <path
          d="M 110 430 C 310 420, 420 310, 540 270 C 680 220, 770 140, 910 112"
          fill="none"
          stroke={THEME.lime}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray="1050"
          strokeDashoffset={1050 * (1 - curveP)}
        />
        {steps.slice(0, 3).map((st, i) => {
          const b = useBeat(cueAt(scene, i, 0.3 + i * 1.1), SPRING_SNAPPY);
          const col = resolveColor(st.accent);
          const pt = nodes[i];
          return (
            <g key={i} opacity={b.s}>
              <circle cx={pt.x} cy={pt.y} r="18" fill={THEME.ink} stroke={col} strokeWidth="5" />
              <circle cx={pt.x} cy={pt.y} r="7" fill={col} />
              <text x={pt.x} y={pt.y - 34} textAnchor="middle" fill={col} fontSize="34" fontWeight="900">{st.num}</text>
              <text x={pt.x} y={pt.y + 44} textAnchor="middle" fill={THEME.white} fontSize="24" fontWeight="800">{st.time}</text>
              <text x={pt.x} y={pt.y + 76} textAnchor="middle" fill={THEME.muted} fontSize="21" fontWeight="600">{st.desc}</text>
            </g>
          );
        })}
      </svg>
    </AbsoluteFill>
  );
};
