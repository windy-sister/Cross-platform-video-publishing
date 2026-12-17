import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {SPRING_SMOOTH, SPRING_SNAPPY, THEME} from '../theme';
import {cueAt, resolveColor, useBeat} from './shared';

// 31. hex_radar: 6-dimension holographic dual-car radar
export const HexRadar = ({scene}) => {
  const frame = useCurrentFrame();
  const d = scene.data || {};
  const b1 = useBeat(cueAt(scene, 0, 0.3), SPRING_SMOOTH);
  const b2 = useBeat(cueAt(scene, 1, 2.2), SPRING_SMOOTH);
  const sweep = (frame * 2.0) % 360;
  const cx = 540;
  const cy = 795;
  const maxR = 290;
  const dims = d.dims || ['空间气场', '补能效率', '智能生态', '能耗控制', '品牌口碑', '交付稳定'];
  const v1 = d.vals1 || [0.95, 0.94, 0.95, 0.78, 0.75, 0.65];
  const v2 = d.vals2 || [0.72, 0.65, 0.68, 0.95, 0.96, 0.92];
  const poly = (vals, p) =>
    vals.map((v, i) => {
      const a = (Math.PI / 180) * (-90 + i * 60);
      const r = maxR * v * p;
      return `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;
    }).join(' ');

  return (
    <AbsoluteFill>
      <svg width="1080" height="1920" style={{position: 'absolute', inset: 0, pointerEvents: 'none'}}>
        {[0.33, 0.66, 1.0].map((f, idx) => (
          <polygon key={idx} points={Array.from({length: 6}).map((_, i) => { const a = (Math.PI / 180) * (-90 + i * 60); return `${cx + maxR * f * Math.cos(a)},${cy + maxR * f * Math.sin(a)}`; }).join(' ')} fill="none" stroke="rgba(120,158,220,0.28)" strokeWidth="2.5" />
        ))}
        {dims.map((lbl, i) => {
          const a = (Math.PI / 180) * (-90 + i * 60);
          return (
            <g key={i}>
              <line x1={cx} y1={cy} x2={cx + maxR * Math.cos(a)} y2={cy + maxR * Math.sin(a)} stroke="rgba(120,158,220,0.22)" strokeWidth="2" />
              <text x={cx + (maxR + 72) * Math.cos(a)} y={cy + (maxR + 50) * Math.sin(a) + 8} textAnchor="middle" fill={THEME.white} fontSize="28" fontWeight="900">{lbl}</text>
            </g>
          );
        })}
        <g transform={`rotate(${sweep} ${cx} ${cy})`}>
          <line x1={cx} y1={cy} x2={cx} y2={cy - maxR} stroke="rgba(79,209,197,0.45)" strokeWidth="4.5" />
        </g>
        {b1.s > 0.02 ? <polygon points={poly(v1, b1.s)} fill="rgba(217,255,77,0.22)" stroke={THEME.lime} strokeWidth="6" /> : null}
        {b2.s > 0.02 ? <polygon points={poly(v2, b2.s)} fill="rgba(242,153,74,0.24)" stroke={THEME.coral} strokeWidth="6" /> : null}
      </svg>
      <div style={{position: 'absolute', top: 1265, left: 48, right: 48, display: 'flex', gap: 22}}>
        <div style={{flex: 1, borderRadius: 24, background: `linear-gradient(135deg, ${THEME.lime}, #B4E828)`, color: THEME.ink, padding: '26px 24px', textAlign: 'center', opacity: b1.s}}>
          <div style={{fontSize: 34, fontWeight: 900}}>{d.name1 || '主角核心优势'}</div>
          <div style={{fontSize: 24, fontWeight: 700, opacity: 0.85, marginTop: 8}}>{d.desc1 || '空间 · 补能 · 生态全面领先'}</div>
        </div>
        <div style={{flex: 1, borderRadius: 24, backgroundColor: 'rgba(14,24,48,0.92)', border: `2px solid ${THEME.coral}`, padding: '26px 24px', textAlign: 'center', opacity: b2.s}}>
          <div style={{fontSize: 34, fontWeight: 900, color: THEME.coral}}>{d.name2 || '标杆核心优势'}</div>
          <div style={{fontSize: 24, fontWeight: 700, color: THEME.muted, marginTop: 8}}>{d.desc2 || '电耗 · 口碑 · 交付成熟'}</div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 32. dual_rings_kpi: Dual audience / metric circular rings + lime banner
export const DualRingsKpi = ({scene}) => {
  const d = scene.data || {};
  const b1 = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const b2 = useBeat(cueAt(scene, 1, 1.5), SPRING_SMOOTH);
  const b3 = useBeat(cueAt(scene, 2, 2.8), SPRING_SNAPPY);
  const r = 158;
  const circ = 2 * Math.PI * r;
  const rings = [
    {title: d.t1 || '年轻首购群体', big: d.v1 || '颜值 + 生态', sub: d.s1 || '拒绝将就感', frac: 0.86, col: THEME.cyan, b: b1},
    {title: d.t2 || '家庭增购群体', big: d.v2 || '空间 + 底盘', sub: d.s2 || '全能代步主力', frac: 0.92, col: THEME.lime, b: b2},
  ];
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 470, left: 44, right: 44, display: 'flex', justifyContent: 'space-around'}}>
        {rings.map((g, i) => (
          <div key={i} style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18, opacity: g.b.s}}>
            <div style={{fontSize: 34, fontWeight: 900, color: g.col}}>{g.title}</div>
            <div style={{position: 'relative', width: 370, height: 370, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
              <svg width="370" height="370" viewBox="0 0 370 370" style={{transform: 'rotate(-90deg)'}}>
                <circle cx="185" cy="185" r={r} fill="rgba(8,16,36,0.72)" stroke="#1C3158" strokeWidth="22" />
                <circle cx="185" cy="185" r={r} fill="none" stroke={g.col} strokeWidth="22" strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={circ * (1 - g.frac * g.b.s)} />
              </svg>
              <div style={{position: 'absolute', fontSize: 42, fontWeight: 900, color: THEME.white}}>{g.big}</div>
            </div>
            <div style={{fontSize: 25, fontWeight: 700, color: THEME.muted}}>{g.sub}</div>
          </div>
        ))}
      </div>
      <div style={{position: 'absolute', top: 1180, left: 52, right: 52, borderRadius: 28, background: `linear-gradient(135deg, ${THEME.lime}, #B4E828)`, color: THEME.ink, padding: '32px 36px', textAlign: 'center', opacity: b3.s}}>
        <div style={{fontSize: 42, fontWeight: 900}}>{d.banner || '产品力补齐短板，用户自然用脚投票'}</div>
      </div>
    </AbsoluteFill>
  );
};

// 33. waterfall_cost: Step-by-step cost / value breakdown waterfall
export const WaterfallCost = ({scene}) => {
  const d = scene.data || {};
  const steps = d.steps || [
    {label: '基准指导价', val: '26.35万', h: 360, y: 240, col: THEME.coral},
    {label: '门槛直降', val: '-1.0万', h: 90, y: 240, col: THEME.cyan},
    {label: '配置越级价值', val: '+3.5万', h: 170, y: 150, col: THEME.lime},
    {label: '综合价值感', val: '29.8万级', h: 460, y: 140, col: THEME.lime},
  ];
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 430, left: 52, right: 52, height: 740, display: 'flex', justifyContent: 'space-around', alignItems: 'flex-end', borderBottom: '3px solid rgba(120,158,220,0.3)'}}>
        {steps.map((st, i) => {
          const b = useBeat(cueAt(scene, i, 0.25 + i * 0.75), SPRING_SMOOTH);
          return (
            <div key={i} style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12, width: 195, opacity: b.s}}>
              <div style={{fontSize: 32, fontWeight: 900, color: st.col}}>{st.val}</div>
              <div style={{width: 124, height: Math.round(st.h * b.s), borderRadius: 16, backgroundColor: st.col, opacity: 0.9}} />
              <div style={{fontSize: 24, fontWeight: 800, color: THEME.muted, paddingBottom: 14, textAlign: 'center'}}>{st.label}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 34. heatmap_grid: Competitive advantage matrix heatmap
export const HeatmapGrid = ({scene}) => {
  const d = scene.data || {};
  const rows = d.rows || [
    {dim: '价格门槛', a: '优', b: '良', win: 'a'},
    {dim: '底盘机械', a: '优', b: '中', win: 'a'},
    {dim: '智能座舱', a: '优', b: '良', win: 'a'},
    {dim: '三电能耗', a: '良', b: '优', win: 'b'},
    {dim: '交付周期', a: '中', b: '优', win: 'b'},
  ];
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 410, left: 52, right: 52, display: 'flex', flexDirection: 'column', gap: 20}}>
        <div style={{display: 'flex', fontSize: 30, fontWeight: 900, color: THEME.muted, padding: '0 24px'}}>
          <div style={{flex: 1.4}}>评测维度</div>
          <div style={{flex: 1, textAlign: 'center', color: THEME.lime}}>{d.colA || '主角车型'}</div>
          <div style={{flex: 1, textAlign: 'center', color: THEME.coral}}>{d.colB || '竞品标杆'}</div>
        </div>
        {rows.map((r, i) => {
          const b = useBeat(cueAt(scene, i, 0.2 + i * 0.55), SPRING_SNAPPY);
          return (
            <div key={i} style={{display: 'flex', alignItems: 'center', borderRadius: 20, backgroundColor: 'rgba(12,24,48,0.9)', padding: '22px 24px', gap: 18, opacity: b.s}}>
              <div style={{flex: 1.4, fontSize: 30, fontWeight: 900, color: THEME.white}}>{r.dim}</div>
              <div style={{flex: 1, borderRadius: 14, padding: '14px 0', textAlign: 'center', fontSize: 30, fontWeight: 900, backgroundColor: r.win === 'a' ? THEME.lime : 'rgba(255,255,255,0.08)', color: r.win === 'a' ? THEME.ink : THEME.muted}}>{r.a}</div>
              <div style={{flex: 1, borderRadius: 14, padding: '14px 0', textAlign: 'center', fontSize: 30, fontWeight: 900, backgroundColor: r.win === 'b' ? THEME.coral : 'rgba(255,255,255,0.08)', color: r.win === 'b' ? THEME.ink : THEME.muted}}>{r.b}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 35. scorecard_rank: Executive multi-scorecard breakdown
export const ScorecardRank = ({scene}) => {
  const d = scene.data || {};
  const cards = d.cards || [
    {title: '商业错位度', score: '9.5', desc: '精准切中对手软肋', accent: 'lime'},
    {title: '配置诚意度', score: '9.3', desc: '入门即高配不玩套路', accent: 'cyan'},
    {title: '生态粘性', score: '9.4', desc: '手车互联留存极高', accent: 'coral'},
  ];
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 430, left: 52, right: 52, display: 'flex', flexDirection: 'column', gap: 30}}>
        {cards.map((c, i) => {
          const b = useBeat(cueAt(scene, i, 0.25 + i * 0.8), SPRING_SNAPPY);
          const col = resolveColor(c.accent);
          return (
            <div key={i} style={{borderRadius: 26, backgroundColor: 'rgba(12,24,48,0.92)', border: `2px solid ${col}`, padding: '32px 36px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: b.s}}>
              <div>
                <div style={{fontSize: 36, fontWeight: 900, color: THEME.white}}>{c.title}</div>
                <div style={{fontSize: 25, fontWeight: 700, color: THEME.muted, marginTop: 8}}>{c.desc}</div>
              </div>
              <div style={{fontSize: 72, fontWeight: 900, color: col}}>{c.score}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
