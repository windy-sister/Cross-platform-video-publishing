import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {SPRING_SMOOTH, SPRING_SNAPPY, THEME} from '../theme';
import {cueAt, resolveColor, useBeat} from './shared';

// 41. vertical_timeline: 4-stage vertical evolutionary timeline
export const VerticalTimeline = ({scene}) => {
  const d = scene.data || {};
  const events = d.events || [
    {year: '阶段 01', title: '外资先发霸榜', desc: '单品吃下核心市场红利'},
    {year: '阶段 02', title: '国产堆料围剿', desc: '配置拉满但声量难破圈'},
    {year: '阶段 03', title: '精准错位破局', desc: '同等声量 + 刀法直击软肋'},
    {year: '阶段 04', title: '全行业重写标准', desc: '老标杆被迫跟进全面升级'},
  ];
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 420, left: 100, width: 6, height: 960, background: `linear-gradient(180deg, ${THEME.cyan}, ${THEME.lime})`, borderRadius: 999}} />
      <div style={{position: 'absolute', top: 410, left: 146, right: 52, display: 'flex', flexDirection: 'column', gap: 38}}>
        {events.map((ev, i) => {
          const b = useBeat(cueAt(scene, i, 0.25 + i * 0.75), SPRING_SNAPPY);
          return (
            <div key={i} style={{position: 'relative', borderRadius: 22, backgroundColor: 'rgba(12,24,48,0.92)', border: `2px solid ${i === events.length - 1 ? THEME.lime : THEME.cyan}`, padding: '24px 30px', opacity: b.s, transform: `translateX(${interpolate(b.s, [0, 1], [60, 0])}px)`}}>
              <div style={{position: 'absolute', left: -60, top: 36, width: 26, height: 26, borderRadius: '50%', backgroundColor: i === events.length - 1 ? THEME.lime : THEME.cyan, border: '4px solid #060C1C'}} />
              <div style={{fontSize: 24, fontWeight: 900, color: i === events.length - 1 ? THEME.lime : THEME.cyan}}>{ev.year}</div>
              <div style={{fontSize: 34, fontWeight: 900, color: THEME.white, marginTop: 4}}>{ev.title}</div>
              <div style={{fontSize: 24, fontWeight: 700, color: THEME.muted, marginTop: 6}}>{ev.desc}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 42. penetration_wave: EV vs ICE market penetration crossing area wave
export const PenetrationWave = ({scene}) => {
  const d = scene.data || {};
  const b0 = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  return (
    <AbsoluteFill>
      <svg width="980" height="700" viewBox="0 0 980 700" style={{position: 'absolute', top: 420, left: 50}}>
        <path d="M 40 580 C 260 540, 480 340, 940 120" fill="none" stroke={THEME.lime} strokeWidth="10" strokeLinecap="round" strokeDasharray="1100" strokeDashoffset={1100 * (1 - b0.s)} />
        <path d="M 40 160 C 260 210, 480 410, 940 590" fill="none" stroke={THEME.coral} strokeWidth="8" strokeDasharray="1100" strokeDashoffset={1100 * (1 - b0.s)} />
        <text x="930" y="96" textAnchor="end" fill={THEME.lime} fontSize="34" fontWeight="900">{d.evLabel || '新能源渗透率 >65%'}</text>
        <text x="930" y="640" textAnchor="end" fill={THEME.coral} fontSize="30" fontWeight="800">{d.iceLabel || '传统燃油份额收缩'}</text>
      </svg>
      <div style={{position: 'absolute', top: 1220, left: 52, right: 52, borderRadius: 24, backgroundColor: 'rgba(12,24,48,0.92)', border: `2px solid ${THEME.lime}`, padding: '28px 34px', textAlign: 'center', fontSize: 36, fontWeight: 900, color: THEME.lime}}>
        {d.caption || '油电逆转已成定局，智能化与质价比决定生死'}
      </div>
    </AbsoluteFill>
  );
};

// 43. market_share_pie: Donut share chart with highlighted hero slice
export const MarketSharePie = ({scene}) => {
  const d = scene.data || {};
  const b0 = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const r = 240;
  const circ = 2 * Math.PI * r;
  const share = d.heroShare || 0.38;
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 430, left: 0, right: 0, display: 'flex', justifyContent: 'center', alignItems: 'center'}}>
        <svg width="620" height="620" viewBox="0 0 620 620" style={{transform: 'rotate(-90deg)'}}>
          <circle cx="310" cy="310" r={r} fill="none" stroke="#182C54" strokeWidth="64" />
          <circle cx="310" cy="310" r={r} fill="none" stroke={THEME.lime} strokeWidth="64" strokeDasharray={circ} strokeDashoffset={circ * (1 - share * b0.s)} strokeLinecap="round" />
        </svg>
        <div style={{position: 'absolute', textAlign: 'center'}}>
          <div style={{fontSize: 108, fontWeight: 900, color: THEME.lime}}>{Math.round(share * 100 * b0.s)}%</div>
          <div style={{fontSize: 30, fontWeight: 800, color: THEME.white}}>{d.heroName || '头部爆款市占率'}</div>
        </div>
      </div>
      <div style={{position: 'absolute', top: 1180, left: 52, right: 52, borderRadius: 24, backgroundColor: 'rgba(12,24,48,0.92)', border: `2px solid ${THEME.cyan}`, padding: '28px 34px', textAlign: 'center', fontSize: 34, fontWeight: 900, color: THEME.white}}>
        {d.summary || '细分市场马太效应加剧，前两名吃掉过半份额'}
      </div>
    </AbsoluteFill>
  );
};

// 44. price_band_map: Price-band battleground map (6w / 15w / 25w / 35w gatekeepers)
export const PriceBandMap = ({scene}) => {
  const d = scene.data || {};
  const zones = d.zones || [
    {band: '6–10 万', champ: '星愿 / 海鸥', note: '后驱独悬精装战', accent: 'lime'},
    {band: '10–20 万', champ: '比亚迪矩阵 / 零跑', note: '智驾平权与混动战', accent: 'cyan'},
    {band: '20–30 万', champ: 'Model Y / YU7 / i6', note: '生态与 800V 巅峰战', accent: 'coral'},
    {band: '35 万+', champ: '问界 M9 等旗舰', note: '高阶智驾与豪华战', accent: 'cyan'},
  ];
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 420, left: 52, right: 52, display: 'flex', flexDirection: 'column', gap: 28}}>
        {zones.map((z, i) => {
          const b = useBeat(cueAt(scene, i, 0.2 + i * 0.65), SPRING_SNAPPY);
          const col = resolveColor(z.accent);
          return (
            <div key={i} style={{borderRadius: 22, backgroundColor: 'rgba(12,24,48,0.92)', border: `2px solid ${col}`, padding: '26px 32px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: b.s}}>
              <div>
                <div style={{fontSize: 38, fontWeight: 900, color: col}}>{z.band}</div>
                <div style={{fontSize: 24, fontWeight: 700, color: THEME.muted, marginTop: 4}}>{z.note}</div>
              </div>
              <div style={{fontSize: 32, fontWeight: 900, color: THEME.white}}>{z.champ}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 45. global_export_arcs: Global expansion arc routes
export const GlobalExportArcs = ({scene}) => {
  const frame = useCurrentFrame();
  const d = scene.data || {};
  const b0 = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const dash = (frame * 10) % 44;
  return (
    <AbsoluteFill>
      <svg width="1000" height="680" viewBox="0 0 1000 680" style={{position: 'absolute', top: 410, left: 40, opacity: b0.s}}>
        <circle cx="500" cy="480" r="24" fill={THEME.lime} />
        <text x="500" y="540" textAnchor="middle" fill={THEME.lime} fontSize="30" fontWeight="900">中国制造核心基地</text>
        <path d="M 500 480 Q 260 220 140 240" fill="none" stroke={THEME.cyan} strokeWidth="6" strokeDasharray="16 12" strokeDashoffset={-dash} />
        <path d="M 500 480 Q 740 180 860 220" fill="none" stroke={THEME.lime} strokeWidth="6" strokeDasharray="16 12" strokeDashoffset={-dash} />
        <path d="M 500 480 Q 680 340 840 430" fill="none" stroke={THEME.coral} strokeWidth="6" strokeDasharray="16 12" strokeDashoffset={-dash} />
        <text x="140" y="210" textAnchor="middle" fill={THEME.white} fontSize="28" fontWeight="900">欧洲市场</text>
        <text x="860" y="190" textAnchor="middle" fill={THEME.white} fontSize="28" fontWeight="900">亚太 / 东盟</text>
        <text x="840" y="470" textAnchor="middle" fill={THEME.white} fontSize="28" fontWeight="900">拉美 / 中东</text>
      </svg>
      <div style={{position: 'absolute', top: 1180, left: 52, right: 52, borderRadius: 24, backgroundColor: 'rgba(12,24,48,0.92)', border: `2px solid ${THEME.lime}`, padding: '28px 34px', textAlign: 'center', fontSize: 34, fontWeight: 900, color: THEME.lime}}>
        {d.summary || '从国内卷出全球竞争力，中国新能源加速出海'}
      </div>
    </AbsoluteFill>
  );
};
