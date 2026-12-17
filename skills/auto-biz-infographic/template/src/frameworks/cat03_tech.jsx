import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {SPRING_SMOOTH, SPRING_SNAPPY, THEME} from '../theme';
import {cueAt, FloatStat, useBeat} from './shared';

// 11. chassis_xray: FWD+Torsion Beam vs RWD+Multi-Link Independent Chassis Topology
export const ChassisXray = ({scene}) => {
  const frame = useCurrentFrame();
  const d = scene.data || {};
  const bTop = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const bBot = useBeat(cueAt(scene, 1, 2.0), SPRING_SNAPPY);
  const bLinks = useBeat(cueAt(scene, 2, 3.2), SPRING_SNAPPY);
  const flow = (frame * 12) % 48;

  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 350, left: 52, right: 52, borderRadius: 26, backgroundColor: 'rgba(14,22,44,0.88)', border: `2px solid ${THEME.coral}`, padding: '26px 32px', opacity: bTop.s}}>
        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
          <div style={{fontSize: 34, fontWeight: 900, color: THEME.coral}}>{d.oldTitle || '传统架构 · 前驱 + 扭力梁板悬'}</div>
        </div>
        <svg width="912" height="220" viewBox="0 0 912 220" style={{marginTop: 12}}>
          <rect x="130" y="50" width="650" height="120" rx="22" fill="rgba(242,153,74,0.08)" stroke="rgba(242,153,74,0.4)" strokeWidth="3" />
          <rect x="180" y="16" width="90" height="30" rx="10" fill="#1E293B" stroke={THEME.coral} strokeWidth="3" />
          <rect x="180" y="174" width="90" height="30" rx="10" fill="#1E293B" stroke={THEME.coral} strokeWidth="3" />
          <rect x="640" y="16" width="90" height="30" rx="10" fill="#1E293B" stroke={THEME.muted} strokeWidth="3" />
          <rect x="640" y="174" width="90" height="30" rx="10" fill="#1E293B" stroke={THEME.muted} strokeWidth="3" />
          <rect x="195" y="72" width="60" height="76" rx="10" fill={THEME.coral} />
          <line x1="685" y1="46" x2="685" y2="174" stroke={THEME.red} strokeWidth="14" strokeLinecap="round" />
          <text x="530" y="118" textAnchor="middle" fill={THEME.white} fontSize="24" fontWeight="900">硬轴连死左右轮</text>
        </svg>
      </div>

      <div style={{position: 'absolute', top: 720, left: 52, right: 52, borderRadius: 28, background: 'linear-gradient(135deg, rgba(22,48,82,0.94), rgba(10,22,46,0.96))', border: `2.5px solid ${THEME.lime}`, padding: '28px 32px', opacity: bBot.s}}>
        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center'}}>
          <div style={{fontSize: 36, fontWeight: 900, color: THEME.lime}}>{d.newTitle || '降维架构 · 后驱 + 多连杆独悬'}</div>
        </div>
        <svg width="912" height="245" viewBox="0 0 912 245" style={{marginTop: 12}}>
          <rect x="130" y="55" width="650" height="135" rx="24" fill="rgba(217,255,77,0.07)" stroke={THEME.lime} strokeOpacity="0.5" strokeWidth="3" />
          <rect x="180" y="18" width="94" height="32" rx="10" fill="#1E293B" stroke={THEME.cyan} strokeWidth="3" />
          <rect x="180" y="195" width="94" height="32" rx="10" fill="#1E293B" stroke={THEME.cyan} strokeWidth="3" />
          <rect x="636" y="18" width="94" height="32" rx="10" fill="#1E293B" stroke={THEME.lime} strokeWidth="4" />
          <rect x="636" y="195" width="94" height="32" rx="10" fill="#1E293B" stroke={THEME.lime} strokeWidth="4" />
          <rect x="642" y="82" width="82" height="82" rx="14" fill={THEME.lime} />
          <text x="683" y="130" textAnchor="middle" fill={THEME.ink} fontSize="22" fontWeight="900">后驱</text>
          <g opacity={bLinks.s}>
            <line x1="660" y1="82" x2="650" y2="50" stroke={THEME.lime} strokeWidth="6" />
            <line x1="705" y1="82" x2="718" y2="50" stroke={THEME.cyan} strokeWidth="6" />
            <line x1="660" y1="164" x2="650" y2="195" stroke={THEME.lime} strokeWidth="6" />
            <line x1="705" y1="164" x2="718" y2="195" stroke={THEME.cyan} strokeWidth="6" />
            <line x1="620" y1="123" x2="420" y2="123" stroke={THEME.lime} strokeWidth="6" strokeDasharray="16 14" strokeDashoffset={flow} strokeLinecap="round" />
          </g>
        </svg>
      </div>

      <div style={{position: 'absolute', top: 1330, left: 48, right: 48, display: 'flex', gap: 20}}>
        <FloatStat value={d.s1 || '后置后驱'} label="全系标配" accent="lime" appearSec={cueAt(scene, 1, 2.0)} />
        <FloatStat value={d.s2 || '多连杆'} label="独立悬架" accent="cyan" appearSec={cueAt(scene, 2, 3.2)} />
      </div>
    </AbsoluteFill>
  );
};

// 12. voltage_pipes: 400V vs 800V SiC flowing energy conduits
export const VoltagePipes = ({scene}) => {
  const frame = useCurrentFrame();
  const d = scene.data || {};
  const b400 = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const b800 = useBeat(cueAt(scene, 1, 2.0), SPRING_SNAPPY);
  const bBar = useBeat(cueAt(scene, 2, 3.5), SPRING_SMOOTH);
  const slow = (frame * 4) % 64;
  const fast = (frame * 16) % 64;

  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 400, left: 52, right: 52, display: 'flex', flexDirection: 'column', gap: 30}}>
        <div style={{borderRadius: 24, backgroundColor: 'rgba(14,24,48,0.86)', border: `2px solid ${THEME.coral}`, padding: '28px 34px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', opacity: b400.s}}>
          <div>
            <div style={{fontSize: 28, fontWeight: 800, color: THEME.coral}}>{d.oldLabel || '常规平台'}</div>
            <div style={{fontSize: 74, fontWeight: 900, color: THEME.white}}>{d.oldVolt || '400V'}</div>
          </div>
          <svg width="420" height="60">
            <line x1="12" y1="30" x2="408" y2="30" stroke="rgba(242,153,74,0.22)" strokeWidth="18" strokeLinecap="round" />
            <line x1="12" y1="30" x2="408" y2="30" stroke={THEME.coral} strokeWidth="7" strokeDasharray="20 44" strokeDashoffset={-slow} strokeLinecap="round" />
          </svg>
        </div>

        <div style={{borderRadius: 28, background: 'linear-gradient(135deg, rgba(24,54,88,0.94), rgba(10,22,46,0.96))', border: `2.5px solid ${THEME.lime}`, padding: '32px 34px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', opacity: b800.s}}>
          <div>
            <div style={{fontSize: 30, fontWeight: 900, color: THEME.lime}}>{d.newLabel || '高压碳化硅'}</div>
            <div style={{fontSize: 86, fontWeight: 900, color: THEME.lime}}>{d.newVolt || '800V'}</div>
          </div>
          <svg width="380" height="72">
            <line x1="12" y1="36" x2="368" y2="36" stroke="rgba(217,255,77,0.26)" strokeWidth="22" strokeLinecap="round" />
            <line x1="12" y1="36" x2="368" y2="36" stroke={THEME.lime} strokeWidth="10" strokeDasharray="32 32" strokeDashoffset={-fast} strokeLinecap="round" />
          </svg>
        </div>

        <div style={{borderRadius: 24, backgroundColor: 'rgba(10,20,42,0.88)', border: `1.5px solid ${THEME.cyan}`, padding: '26px 32px', opacity: bBar.s}}>
          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline'}}>
            <span style={{fontSize: 30, fontWeight: 800, color: THEME.white}}>{d.rangeLabel || 'CLTC 最高纯电续航'}</span>
            <span style={{fontSize: 60, fontWeight: 900, color: THEME.lime}}>{Math.round((d.rangeKm || 835) * bBar.s)} km</span>
          </div>
          <div style={{width: '100%', height: 36, borderRadius: 999, backgroundColor: '#16284C', overflow: 'hidden', padding: 5, marginTop: 14}}>
            <div style={{width: `${Math.max(8, Math.round(96 * bBar.s))}%`, height: '100%', borderRadius: 999, background: `linear-gradient(90deg, ${THEME.cyan}, ${THEME.lime})`}} />
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 13. charge_dials: Dual radial supercharging gauges
export const ChargeDials = ({scene}) => {
  const d = scene.data || {};
  const b1 = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const b2 = useBeat(cueAt(scene, 1, 1.5), SPRING_SMOOTH);
  const r = 160;
  const circ = 2 * Math.PI * r;
  const items = [
    {title: d.leftTitle || '常规快充', val: d.leftVal || '~28', unit: '分钟', frac: 0.42, col: THEME.coral, b: b1},
    {title: d.rightTitle || '5C 超充', val: d.rightVal || '~12', unit: '分钟', frac: 0.90, col: THEME.lime, b: b2},
  ];
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 470, left: 44, right: 44, display: 'flex', justifyContent: 'space-around'}}>
        {items.map((g, i) => (
          <div key={i} style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18, opacity: g.b.s}}>
            <div style={{fontSize: 32, fontWeight: 900, color: g.col}}>{g.title}</div>
            <div style={{position: 'relative', width: 370, height: 370, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
              <svg width="370" height="370" viewBox="0 0 370 370" style={{transform: 'rotate(-90deg)'}}>
                <circle cx="185" cy="185" r={r} fill="rgba(8,16,36,0.72)" stroke="#1C3158" strokeWidth="22" />
                <circle cx="185" cy="185" r={r} fill="none" stroke={g.col} strokeWidth="22" strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={circ * (1 - g.frac * g.b.s)} />
              </svg>
              <div style={{position: 'absolute', textAlign: 'center'}}>
                <div style={{fontSize: 90, fontWeight: 900, color: g.col, lineHeight: 1}}>{g.val}</div>
                <div style={{fontSize: 30, fontWeight: 800, color: THEME.white, marginTop: 8}}>{g.unit}</div>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div style={{position: 'absolute', top: 1180, left: 52, right: 52, borderRadius: 24, background: `linear-gradient(135deg, ${THEME.lime}, #B4E828)`, color: THEME.ink, padding: '28px 34px', textAlign: 'center', opacity: b2.s}}>
        <div style={{fontSize: 40, fontWeight: 900}}>{d.conclusion || '补能时间砍半，彻底告别长途续航焦虑'}</div>
      </div>
    </AbsoluteFill>
  );
};

// 14. battery_pack_cells: Battery pack cell grid + energy density surge
export const BatteryPackCells = ({scene}) => {
  const d = scene.data || {};
  const b0 = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const b1 = useBeat(cueAt(scene, 1, 1.8), SPRING_SNAPPY);
  const cells = Array.from({length: 24});
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 430, left: 64, right: 64, borderRadius: 30, backgroundColor: 'rgba(10,22,46,0.92)', border: `3px solid ${THEME.lime}`, padding: 34, opacity: b0.s}}>
        <div style={{display: 'flex', justifyContent: 'space-between', marginBottom: 24}}>
          <span style={{fontSize: 34, fontWeight: 900, color: THEME.white}}>{d.packName || '高密度刀片/大圆柱电池包'}</span>
          <span style={{fontSize: 40, fontWeight: 900, color: THEME.lime}}>{d.kwh || '101.7 kWh'}</span>
        </div>
        <div style={{display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 16}}>
          {cells.map((_, i) => {
            const active = b0.s * 24 > i;
            return (
              <div key={i} style={{height: 86, borderRadius: 12, background: active ? `linear-gradient(180deg, ${THEME.lime}, ${THEME.cyan})` : '#14264A', opacity: active ? 0.92 : 0.35}} />
            );
          })}
        </div>
      </div>
      <div style={{position: 'absolute', top: 1120, left: 52, right: 52, display: 'flex', gap: 22, opacity: b1.s}}>
        <FloatStat value={d.s1Val || '101.7度'} label={d.s1Lbl || '电池总容量'} accent="lime" appearSec={cueAt(scene, 1, 1.8)} />
        <FloatStat value={d.s2Val || '12.5kWh'} label={d.s2Lbl || '百公里电耗'} accent="cyan" appearSec={cueAt(scene, 2, 2.8)} />
      </div>
    </AbsoluteFill>
  );
};

// 15. aero_wind_tunnel: Low-drag aerodynamic streamline visualization
export const AeroWindTunnel = ({scene}) => {
  const frame = useCurrentFrame();
  const d = scene.data || {};
  const b0 = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const b1 = useBeat(cueAt(scene, 1, 1.8), SPRING_SNAPPY);
  const shift = (frame * 14) % 90;
  return (
    <AbsoluteFill>
      <svg width="1080" height="720" viewBox="0 0 1080 720" style={{position: 'absolute', top: 400, opacity: b0.s}}>
        {[0, 1, 2, 3, 4].map((k) => (
          <path
            key={k}
            d={`M 0 ${140 + k * 90} C 280 ${140 + k * 90}, 420 ${60 + k * 70}, 620 ${90 + k * 75} C 820 ${120 + k * 80}, 940 ${160 + k * 85}, 1080 ${150 + k * 85}`}
            fill="none"
            stroke={k % 2 === 0 ? THEME.cyan : THEME.lime}
            strokeWidth={k === 1 ? '6' : '3.5'}
            strokeDasharray="48 42"
            strokeDashoffset={-shift}
            strokeOpacity="0.82"
          />
        ))}
      </svg>
      <div style={{position: 'absolute', top: 1080, left: 52, right: 52, display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderRadius: 26, backgroundColor: 'rgba(12,24,48,0.92)', border: `2px solid ${THEME.cyan}`, padding: '30px 38px', opacity: b1.s}}>
        <div>
          <div style={{fontSize: 28, fontWeight: 800, color: THEME.cyan}}>超低风阻系数</div>
          <div style={{fontSize: 82, fontWeight: 900, color: THEME.lime}}>{d.cd || '0.21 Cd'}</div>
        </div>
        <div style={{fontSize: 30, fontWeight: 800, color: THEME.white, maxWidth: 480, textAlign: 'right'}}>{d.desc || '风阻每降低 0.01，高速真实续航多跑约 8–10 公里'}</div>
      </div>
    </AbsoluteFill>
  );
};
