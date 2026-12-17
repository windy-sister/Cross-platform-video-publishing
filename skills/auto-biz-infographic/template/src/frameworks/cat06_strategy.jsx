import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {SPRING_SMOOTH, SPRING_SNAPPY, THEME} from '../theme';
import {cueAt, resolveColor, useBeat} from './shared';

// 26. strategy_triangle: 3-vertex strategic triangle with animated energy links
export const StrategyTriangle = ({scene}) => {
  const frame = useCurrentFrame();
  const d = scene.data || {};
  const dash = (frame * 6) % 40;
  const nodes = d.nodes || [
    {x: 540, y: 500, num: '01', title: '精准错位定价', col: THEME.lime},
    {x: 250, y: 1080, num: '02', title: '短板做成标配', col: THEME.cyan},
    {x: 830, y: 1080, num: '03', title: '生态口碑闭环', col: THEME.coral},
  ];
  return (
    <AbsoluteFill>
      <svg width="1080" height="1920" style={{position: 'absolute', inset: 0, pointerEvents: 'none'}}>
        <polygon points="540,520 250,1060 830,1060" fill="rgba(79,209,197,0.08)" stroke={THEME.lime} strokeWidth="4" strokeDasharray="16 14" strokeDashoffset={-dash} />
      </svg>
      {nodes.map((n, i) => {
        const b = useBeat(cueAt(scene, i, 0.25 + i * 0.85), SPRING_SNAPPY);
        return (
          <div key={i} style={{position: 'absolute', left: n.x - 190, top: n.y - 65, width: 380, borderRadius: 22, backgroundColor: 'rgba(10,20,42,0.94)', border: `2.5px solid ${n.col}`, padding: '22px 24px', textAlign: 'center', opacity: b.s, transform: `scale(${interpolate(b.s, [0, 1], [0.8, 1])})`}}>
            <div style={{fontSize: 26, fontWeight: 900, color: n.col}}>STEP {n.num}</div>
            <div style={{fontSize: 34, fontWeight: 900, color: THEME.white, marginTop: 6}}>{n.title}</div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

// 27. quadrant_matrix: 2x2 Blue-Ocean commercial positioning quadrant
export const QuadrantMatrix = ({scene}) => {
  const d = scene.data || {};
  const b0 = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const bHero = useBeat(cueAt(scene, 1, 1.8), SPRING_SNAPPY);
  return (
    <AbsoluteFill>
      <svg width="960" height="900" viewBox="0 0 960 900" style={{position: 'absolute', top: 410, left: 60, opacity: b0.s}}>
        <rect x="480" y="60" width="420" height="380" rx="22" fill="rgba(217,255,77,0.12)" stroke={THEME.lime} strokeWidth="3" />
        <line x1="60" y1="450" x2="900" y2="450" stroke="rgba(147,197,253,0.45)" strokeWidth="3" />
        <line x1="480" y1="40" x2="480" y2="860" stroke="rgba(147,197,253,0.45)" strokeWidth="3" />
        <text x="480" y="28" textAnchor="middle" fill={THEME.lime} fontSize="28" fontWeight="900">{d.topAxis || '高配置 / 高体验 ▲'}</text>
        <text x="890" y="432" textAnchor="end" fill={THEME.cyan} fontSize="26" fontWeight="900">{d.rightAxis || '高性价比 ▶'}</text>
        <text x="70" y="432" textAnchor="start" fill={THEME.muted} fontSize="26" fontWeight="700">{d.leftAxis || '◀ 高溢价'}</text>
        <text x="690" y="120" textAnchor="middle" fill={THEME.lime} fontSize="30" fontWeight="900">蓝海爆款象限</text>
        <circle cx="290" cy="310" r="24" fill={THEME.coral} />
        <text x="290" y="366" textAnchor="middle" fill={THEME.coral} fontSize="26" fontWeight="800">{d.rivalLabel || '传统高价标杆'}</text>
        <circle cx="710" cy="240" r={34 * bHero.s} fill={THEME.lime} />
        <text x="710" y="308" textAnchor="middle" fill={THEME.white} fontSize="30" fontWeight="900" opacity={bHero.s}>{d.heroLabel || '破局爆款'}</text>
      </svg>
    </AbsoluteFill>
  );
};

// 28. funnel_conversion: Traffic-to-order conversion funnel
export const FunnelConversion = ({scene}) => {
  const d = scene.data || {};
  const layers = d.layers || [
    {label: '全网声量曝光', val: '10亿+ 级', w: 940, col: THEME.cyan},
    {label: '门店客流进店', val: '排队看车', w: 740, col: THEME.cyan},
    {label: '试驾口碑转化', val: '高留存率', w: 560, col: THEME.coral},
    {label: '大定锁单成交', val: '爆单破纪录', w: 420, col: THEME.lime},
  ];
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 430, left: 0, right: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 28}}>
        {layers.map((ly, i) => {
          const b = useBeat(cueAt(scene, i, 0.25 + i * 0.8), SPRING_SNAPPY);
          return (
            <div key={i} style={{width: ly.w, borderRadius: 22, backgroundColor: i === layers.length - 1 ? THEME.lime : 'rgba(14,28,56,0.92)', border: `2.5px solid ${ly.col}`, color: i === layers.length - 1 ? THEME.ink : THEME.white, padding: '28px 30px', textAlign: 'center', opacity: b.s, transform: `scale(${interpolate(b.s, [0, 1], [0.88, 1])})`}}>
              <div style={{fontSize: 32, fontWeight: 900}}>{ly.label}</div>
              <div style={{fontSize: 28, fontWeight: 800, color: i === layers.length - 1 ? THEME.ink : ly.col, marginTop: 6}}>{ly.val}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 29. flywheel_loop: Rotating 4-stage commercial growth flywheel
export const FlywheelLoop = ({scene}) => {
  const frame = useCurrentFrame();
  const d = scene.data || {};
  const rot = (frame * 0.7) % 360;
  const stages = d.stages || ['现象级爆款起量', '规模效应压低成本', '研发反哺体验升级', '口碑裂变再出爆款'];
  const coords = [
    {x: 540, y: 480},
    {x: 840, y: 840},
    {x: 540, y: 1200},
    {x: 240, y: 840},
  ];
  return (
    <AbsoluteFill>
      <svg width="1080" height="1920" style={{position: 'absolute', inset: 0, pointerEvents: 'none'}}>
        <g transform={`rotate(${rot} 540 840)`}>
          <circle cx="540" cy="840" r="290" fill="none" stroke={THEME.lime} strokeWidth="6" strokeDasharray="60 32" strokeOpacity="0.65" />
        </g>
      </svg>
      <div style={{position: 'absolute', left: 540 - 110, top: 840 - 45, width: 220, textAlign: 'center', fontSize: 36, fontWeight: 900, color: THEME.lime}}>增长飞轮</div>
      {coords.map((pt, i) => {
        const b = useBeat(cueAt(scene, i, 0.25 + i * 0.75), SPRING_SNAPPY);
        return (
          <div key={i} style={{position: 'absolute', left: pt.x - 165, top: pt.y - 54, width: 330, borderRadius: 20, backgroundColor: 'rgba(10,20,42,0.95)', border: `2px solid ${i % 2 === 0 ? THEME.lime : THEME.cyan}`, padding: '20px 18px', textAlign: 'center', fontSize: 28, fontWeight: 900, color: THEME.white, opacity: b.s}}>
            0{i + 1} · {stages[i]}
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

// 30. supply_chain_stack: Vertical integration / self-research cost stack
export const SupplyChainStack = ({scene}) => {
  const d = scene.data || {};
  const blocks = d.blocks || [
    {name: '三电自研（电池/电驱/电控）', pct: '降本 ~25%', col: THEME.lime},
    {name: '底盘平台模块化通用', pct: '研发摊薄', col: THEME.cyan},
    {name: '座舱与智驾软硬协同', pct: '体验溢价', col: THEME.coral},
    {name: '规模采购与渠道提效', pct: '直击价格底线', col: THEME.lime},
  ];
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 430, left: 64, right: 64, display: 'flex', flexDirection: 'column', gap: 26}}>
        {blocks.map((bl, i) => {
          const b = useBeat(cueAt(scene, i, 0.25 + i * 0.7), SPRING_SNAPPY);
          return (
            <div key={i} style={{borderRadius: 22, backgroundColor: 'rgba(12,24,48,0.92)', borderLeft: `12px solid ${bl.col}`, borderTop: '1px solid rgba(120,158,220,0.25)', borderRight: '1px solid rgba(120,158,220,0.25)', borderBottom: '1px solid rgba(120,158,220,0.25)', padding: '30px 34px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: b.s, transform: `translateY(${interpolate(b.s, [0, 1], [34, 0])}px)`}}>
              <span style={{fontSize: 32, fontWeight: 900, color: THEME.white}}>{bl.name}</span>
              <span style={{fontSize: 30, fontWeight: 900, color: bl.col}}>{bl.pct}</span>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
