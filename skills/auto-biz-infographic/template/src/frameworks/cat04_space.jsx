import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {SPRING_SMOOTH, SPRING_SNAPPY, THEME} from '../theme';
import {cueAt, FloatStat, resolveColor, SafeCarImg, useBeat} from './shared';

// 16. space_blueprint: Side profile + length/wheelbase rulers + frunk callout
export const SpaceBlueprint = ({scene}) => {
  const d = scene.data || {};
  const bCar = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const bLen = useBeat(cueAt(scene, 1, 1.4), SPRING_SNAPPY);
  const bWb = useBeat(cueAt(scene, 2, 2.8), SPRING_SNAPPY);
  const bBox = useBeat(cueAt(scene, 3, 4.0), SPRING_SNAPPY);

  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 385, left: 86, right: 86, opacity: bLen.s, display: 'flex', alignItems: 'center', gap: 14}}>
        <div style={{flex: 1, height: 3, backgroundColor: THEME.cyan}} />
        <div style={{backgroundColor: THEME.cyan, color: THEME.ink, fontSize: 28, fontWeight: 900, padding: '8px 26px', borderRadius: 999}}>{d.lenLabel || '车长 4135 mm'}</div>
        <div style={{flex: 1, height: 3, backgroundColor: THEME.cyan}} />
      </div>
      <div style={{position: 'absolute', top: 470, left: '50%', transform: `translateX(calc(-50% + ${interpolate(bCar.s, [0, 1], [-120, 0])}px))`, opacity: bCar.s}}>
        <SafeCarImg src={d.carImage} style={{width: 840, height: 'auto', filter: 'drop-shadow(0 26px 26px rgba(0,0,0,0.75))'}} />
        {bBox.s > 0.05 ? (
          <div style={{position: 'absolute', right: 24, top: 60, backgroundColor: 'rgba(10,22,46,0.94)', border: `2.5px solid ${THEME.lime}`, borderRadius: 18, padding: '12px 22px', opacity: bBox.s}}>
            <div style={{fontSize: 32, fontWeight: 900, color: THEME.lime}}>{d.spotTitle || '70L 前备厢'}</div>
            <div style={{fontSize: 20, fontWeight: 700, color: THEME.white}}>{d.spotSub || '实用空间跨级'}</div>
          </div>
        ) : null}
      </div>
      <div style={{position: 'absolute', top: 965, left: 190, right: 190, opacity: bWb.s, display: 'flex', alignItems: 'center', gap: 14}}>
        <div style={{flex: 1, height: 5, backgroundColor: THEME.lime}} />
        <div style={{backgroundColor: THEME.lime, color: THEME.ink, fontSize: 30, fontWeight: 900, padding: '10px 28px', borderRadius: 999}}>{d.wbLabel || '轴距 2650 mm'}</div>
        <div style={{flex: 1, height: 5, backgroundColor: THEME.lime}} />
      </div>
      <div style={{position: 'absolute', top: 1320, left: 48, right: 48, display: 'flex', gap: 20}}>
        <FloatStat value={d.s1 || '4135mm'} label={d.s1Label || '灵巧车长'} accent="cyan" appearSec={cueAt(scene, 1, 1.4)} />
        <FloatStat value={d.s2 || '2650mm'} label={d.s2Label || '越级轴距'} accent="lime" appearSec={cueAt(scene, 2, 2.8)} />
        <FloatStat value={d.s3 || '70L'} label={d.s3Label || '前备厢容积'} accent="coral" appearSec={cueAt(scene, 3, 4.0)} />
      </div>
    </AbsoluteFill>
  );
};

// 17. car_hud_cruise: Full-bleed rolling neon highway + 3/4 car + 3 HUD leader callouts
export const CarHudCruise = ({scene}) => {
  const frame = useCurrentFrame();
  const d = scene.data || {};
  const enter = useBeat(0, SPRING_SMOOTH);
  const h1 = useBeat(cueAt(scene, 0, 0.7), SPRING_SNAPPY);
  const h2 = useBeat(cueAt(scene, 1, 1.8), SPRING_SNAPPY);
  const h3 = useBeat(cueAt(scene, 2, 3.0), SPRING_SNAPPY);
  const dashOffset = (frame * 14) % 120;
  return (
    <AbsoluteFill>
      <svg width="1080" height="1920" style={{position: 'absolute', inset: 0, pointerEvents: 'none'}}>
        <rect x="0" y="965" width="1080" height="270" fill="rgba(7,14,30,0.9)" />
        <line x1={-dashOffset} y1="1100" x2={1220 - dashOffset} y2="1100" stroke={THEME.lime} strokeWidth="9" strokeDasharray="64 56" strokeLinecap="round" />
      </svg>
      <div style={{position: 'absolute', left: '50%', top: 530, transform: `translateX(calc(-50% + ${interpolate(enter.s, [0, 1], [-220, 0])}px))`}}>
        <SafeCarImg src={d.carImage} style={{width: 820, height: 'auto', filter: 'drop-shadow(0 36px 32px rgba(0,0,0,0.78))'}} />
      </div>
      <div style={{position: 'absolute', right: 48, top: 446, backgroundColor: 'rgba(8,18,38,0.92)', border: `2px solid ${THEME.lime}`, color: THEME.lime, fontSize: 26, fontWeight: 900, padding: '10px 22px', borderRadius: 14, opacity: h3.s}}>{d.tag1 || '高阶智驾硬件'}</div>
      <div style={{position: 'absolute', left: 48, top: 896, backgroundColor: 'rgba(8,18,38,0.92)', border: `2px solid ${THEME.cyan}`, color: THEME.cyan, fontSize: 26, fontWeight: 900, padding: '10px 22px', borderRadius: 14, opacity: h2.s}}>{d.tag2 || '低趴宽体姿态'}</div>
      <div style={{position: 'absolute', right: 48, top: 900, backgroundColor: 'rgba(8,18,38,0.92)', border: `2px solid ${THEME.coral}`, color: THEME.coral, fontSize: 26, fontWeight: 900, padding: '10px 22px', borderRadius: 14, opacity: h1.s}}>{d.tag3 || '越级轿跑比例'}</div>
      <div style={{position: 'absolute', top: 1320, left: 52, right: 52, borderRadius: 26, background: `linear-gradient(135deg, ${THEME.lime}, #B4E828)`, color: THEME.ink, padding: '30px 36px', textAlign: 'center', opacity: h3.s}}>
        <div style={{fontSize: 42, fontWeight: 900}}>{d.punch || '第一眼气场直接形成降维反差'}</div>
      </div>
    </AbsoluteFill>
  );
};

// 18. orbital_halo: Dual rotating tech orbital rings + center hero + 3 strategy strips
export const OrbitalHalo = ({scene}) => {
  const frame = useCurrentFrame();
  const d = scene.data || {};
  const rot = (frame * 0.55) % 360;
  const carIn = useBeat(0.05, SPRING_SMOOTH);
  const items = d.items || [
    {num: '01', title: '第一步核心打法', sub: '精准错位切入', accent: 'lime'},
    {num: '02', title: '第二步核心打法', sub: '短板做成标配', accent: 'cyan'},
    {num: '03', title: '第三步核心打法', sub: '生态体验闭环', accent: 'coral'},
  ];
  return (
    <AbsoluteFill>
      <svg width="1080" height="1920" style={{position: 'absolute', inset: 0, pointerEvents: 'none'}}>
        <g transform={`rotate(${rot} 540 725)`}>
          <circle cx="540" cy="725" r="310" fill="none" stroke="rgba(217,255,77,0.22)" strokeWidth="3" strokeDasharray="30 20" />
        </g>
      </svg>
      <div style={{position: 'absolute', left: '50%', top: 725, transform: 'translate(-50%, -50%)', opacity: carIn.s}}>
        <SafeCarImg src={d.carImage} style={{width: 680, height: 'auto', filter: 'drop-shadow(0 30px 34px rgba(0,0,0,0.78))'}} />
      </div>
      <div style={{position: 'absolute', top: 1090, left: 52, right: 52, display: 'flex', flexDirection: 'column', gap: 22}}>
        {items.map((it, idx) => {
          const b = useBeat(cueAt(scene, idx, 0.8 + idx * 0.8), SPRING_SNAPPY);
          const col = resolveColor(it.accent);
          return (
            <div key={idx} style={{borderRadius: 22, backgroundColor: 'rgba(14,26,52,0.92)', border: `2px solid ${col}`, padding: '22px 28px', display: 'flex', alignItems: 'center', gap: 22, opacity: b.s}}>
              <div style={{width: 62, height: 62, borderRadius: 16, backgroundColor: col, color: THEME.ink, fontSize: 30, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>{it.num}</div>
              <div>
                <div style={{fontSize: 34, fontWeight: 900, color: THEME.white}}>{it.title}</div>
                <div style={{fontSize: 24, fontWeight: 700, color: col, marginTop: 4}}>{it.sub}</div>
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

const CargoSvgIcon = ({kind, color}) => {
  if (kind === 'trunk') {
    return (
      <svg width="110" height="84" viewBox="0 0 110 84">
        <path d="M 14 68 L 14 26 L 44 14 L 96 14 L 96 68 Z" fill="rgba(184,201,117,0.08)" stroke={color} strokeWidth="3.5" strokeLinejoin="round" />
        <rect x="26" y="34" width="28" height="30" rx="5" fill="rgba(184,201,117,0.22)" stroke={color} strokeWidth="3" />
        <rect x="58" y="40" width="26" height="24" rx="5" fill="rgba(184,201,117,0.14)" stroke={color} strokeWidth="3" />
        <line x1="36" y1="34" x2="36" y2="28" stroke={color} strokeWidth="3" />
        <line x1="44" y1="34" x2="44" y2="28" stroke={color} strokeWidth="3" />
      </svg>
    );
  }
  if (kind === 'storage') {
    return (
      <svg width="110" height="84" viewBox="0 0 110 84">
        {[0, 1, 2].map((c) =>
          [0, 1].map((r) => (
            <rect key={`${c}-${r}`} x={14 + c * 29} y={14 + r * 30} width="23" height="24" rx="6" fill="rgba(111,163,176,0.16)" stroke={color} strokeWidth="3" />
          ))
        )}
      </svg>
    );
  }
  if (kind === 'fridge') {
    return (
      <svg width="110" height="84" viewBox="0 0 110 84">
        <rect x="24" y="10" width="62" height="64" rx="10" fill="rgba(199,138,91,0.12)" stroke={color} strokeWidth="3.5" />
        <line x1="24" y1="42" x2="86" y2="42" stroke={color} strokeWidth="2.5" />
        <text x="55" y="33" textAnchor="middle" fill={THEME.cyan} fontSize="20" fontWeight="900">❄ -6°C</text>
        <text x="55" y="64" textAnchor="middle" fill={color} fontSize="19" fontWeight="900">♨ 50°C</text>
      </svg>
    );
  }
  if (kind === 'airbag') {
    return (
      <svg width="110" height="84" viewBox="0 0 110 84">
        <rect x="22" y="14" width="66" height="56" rx="18" fill="none" stroke="rgba(160,180,205,0.4)" strokeWidth="3" />
        {[
          [32, 24], [55, 22], [78, 24],
          [26, 42], [55, 42], [84, 42],
          [32, 60], [55, 62], [78, 60],
        ].map(([cx, cy], idx) => (
          <circle key={idx} cx={cx} cy={cy} r="6.5" fill={color} opacity="0.88" />
        ))}
      </svg>
    );
  }
  return null;
};

// 19. trunk_luggage_grid: Visual cargo capacity grid with custom SVG object icons
export const TrunkLuggageGrid = ({scene}) => {
  const d = scene.data || {};
  const zones = d.zones || [
    {icon: 'trunk', name: '独立前备厢', cap: '70 L', desc: '可放 20 寸登机箱', accent: 'lime'},
    {icon: 'storage', name: '常规后备厢', cap: '375 L', desc: '婴儿车 + 日常采买', accent: 'cyan'},
    {icon: 'fridge', name: '放倒扩展容积', cap: '1320 L', desc: '周末露营装备全装下', accent: 'coral'},
    {icon: 'airbag', name: '车内储物格', cap: '36 处', desc: '手机/水杯随手归位', accent: 'lime'},
  ];
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 420, left: 52, right: 52, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 26}}>
        {zones.map((z, i) => {
          const b = useBeat(cueAt(scene, i, 0.25 + i * 0.7), SPRING_SNAPPY);
          const col = resolveColor(z.accent);
          return (
            <div key={i} style={{borderRadius: 26, backgroundColor: 'rgba(15,25,44,0.9)', border: `1.5px solid ${col}`, padding: '28px 22px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10, opacity: b.s, transform: `scale(${interpolate(b.s, [0, 1], [0.9, 1])})`}}>
              {z.icon ? <CargoSvgIcon kind={z.icon} color={col} /> : null}
              <div style={{fontSize: 48, fontWeight: 900, color: col, lineHeight: 1.05}}>{z.cap}</div>
              <div style={{fontSize: 26, fontWeight: 800, color: THEME.white}}>{z.name}</div>
              <div style={{fontSize: 21, fontWeight: 600, color: THEME.muted, textAlign: 'center'}}>{z.desc}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 20. seat_cabin_layout: Top-down 5-seat / 6-seat cabin legroom blueprint
export const SeatCabinLayout = ({scene}) => {
  const d = scene.data || {};
  const b0 = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const b1 = useBeat(cueAt(scene, 1, 1.8), SPRING_SNAPPY);
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 420, left: 160, right: 160, height: 760, borderRadius: 90, backgroundColor: 'rgba(14,28,56,0.85)', border: `3px solid ${THEME.cyan}`, padding: 48, display: 'flex', flexDirection: 'column', justifyContent: 'space-around', opacity: b0.s}}>
        <div style={{display: 'flex', justifyContent: 'space-around'}}>
          <div style={{width: 210, height: 220, borderRadius: 28, backgroundColor: 'rgba(79,209,197,0.2)', border: `2px solid ${THEME.cyan}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 30, fontWeight: 900}}>主驾</div>
          <div style={{width: 210, height: 220, borderRadius: 28, backgroundColor: 'rgba(79,209,197,0.2)', border: `2px solid ${THEME.cyan}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 30, fontWeight: 900}}>副驾</div>
        </div>
        <div style={{textAlign: 'center', fontSize: 34, fontWeight: 900, color: THEME.lime, opacity: b1.s}}>
          ↕ {d.legroom || '后排腿部余量 890 mm · 纯平地板'}
        </div>
        <div style={{height: 220, borderRadius: 28, backgroundColor: 'rgba(217,255,77,0.16)', border: `2.5px solid ${THEME.lime}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 34, fontWeight: 900, color: THEME.lime}}>
          {d.rearLabel || '全尺寸舒适三座后排'}
        </div>
      </div>
    </AbsoluteFill>
  );
};
