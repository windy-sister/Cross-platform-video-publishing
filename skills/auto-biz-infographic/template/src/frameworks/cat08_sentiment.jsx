import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {SPRING_SMOOTH, SPRING_SNAPPY, THEME} from '../theme';
import {cueAt, resolveColor, useBeat} from './shared';

const PainSvgIcon = ({kind, color}) => {
  if (kind === 'price') {
    return (
      <svg width="78" height="78" viewBox="0 0 80 80">
        <path d="M 12 56 A 30 30 0 0 1 68 56" fill="none" stroke="rgba(160,180,205,0.28)" strokeWidth="7" strokeLinecap="round" />
        <path d="M 46 27 A 30 30 0 0 1 68 56" fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" />
        <line x1="40" y1="56" x2="61" y2="34" stroke={color} strokeWidth="5" strokeLinecap="round" />
        <circle cx="40" cy="56" r="6" fill={color} />
        <text x="40" y="74" textAnchor="middle" fill={color} fontSize="16" fontWeight="900">¥ 30W+</text>
      </svg>
    );
  }
  if (kind === 'fuel') {
    return (
      <svg width="78" height="78" viewBox="0 0 80 80">
        <rect x="18" y="16" width="32" height="48" rx="6" fill="none" stroke={color} strokeWidth="4" />
        <rect x="24" y="24" width="20" height="14" rx="2" fill="rgba(201,106,91,0.28)" />
        <path d="M 50 28 L 58 28 L 58 54 C 58 59 64 59 64 54 L 64 36 L 59 29" fill="none" stroke={color} strokeWidth="4" strokeLinecap="round" />
        <path d="M 34 45 C 34 45 27 53 27 57 A 7 7 0 0 0 41 57 C 41 53 34 45 34 45 Z" fill={color} />
      </svg>
    );
  }
  if (kind === 'bump') {
    return (
      <svg width="78" height="78" viewBox="0 0 80 80">
        <path d="M 10 58 Q 22 44 34 58 T 58 58 T 72 52" fill="none" stroke="rgba(160,180,205,0.45)" strokeWidth="4" strokeLinecap="round" />
        <path d="M 28 18 L 52 24 L 28 32 L 52 38 L 34 46" fill="none" stroke={color} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
        <line x1="22" y1="14" x2="58" y2="14" stroke={color} strokeWidth="5" strokeLinecap="round" />
      </svg>
    );
  }
  return <span style={{fontSize: 28, fontWeight: 900, color}}>{kind}</span>;
};

// 36. stereotype_stamps: 3 visual pain icons + understated stamp
export const StereotypeStamps = ({scene}) => {
  const d = scene.data || {};
  const list = d.items || [
    {icon: 'price', title: '价格高企', desc: '门槛奔着三四十万'},
    {icon: 'fuel', title: '油耗偏高', desc: '城市通勤成本肉疼'},
    {icon: 'bump', title: '底盘颠簸', desc: '家人长途一坐劝退'},
  ];
  const bStamp = useBeat(cueAt(scene, 3, 3.2), SPRING_SNAPPY);
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 440, left: 56, right: 56, display: 'flex', flexDirection: 'column', gap: 30}}>
        {list.map((it, i) => {
          const b = useBeat(cueAt(scene, i, 0.25 + i * 0.8), SPRING_SNAPPY);
          return (
            <div key={i} style={{borderRadius: 24, backgroundColor: 'rgba(18,28,46,0.9)', border: `1.5px solid rgba(199,138,91,0.5)`, padding: '24px 30px', display: 'flex', alignItems: 'center', gap: 28, opacity: b.s, transform: `translateY(${interpolate(b.s, [0, 1], [28, 0])}px)`}}>
              <div style={{width: 112, height: 96, borderRadius: 18, backgroundColor: 'rgba(201,106,91,0.12)', border: `1.5px solid rgba(201,106,91,0.45)`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0}}>
                <PainSvgIcon kind={it.icon} color={THEME.red} />
              </div>
              <div>
                <div style={{fontSize: 36, fontWeight: 900, color: THEME.white}}>{it.title}</div>
                <div style={{fontSize: 25, fontWeight: 700, color: THEME.muted, marginTop: 6}}>{it.desc}</div>
              </div>
            </div>
          );
        })}
      </div>
      <div style={{position: 'absolute', top: 1190, left: 56, right: 56, display: 'flex', justifyContent: 'center'}}>
        <div style={{borderRadius: 20, backgroundColor: 'rgba(201,106,91,0.16)', border: `2px solid ${THEME.red}`, padding: '20px 42px', fontSize: 38, fontWeight: 900, color: THEME.white, transform: `rotate(-1.5deg) scale(${interpolate(bStamp.s, [0, 1], [1.2, 1])})`, opacity: bStamp.s}}>
          {d.stamp || '三道劝退门槛'}
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 37. bubble_cloud: Floating real owner comment / sentiment bubbles with live buoyancy & heart likes
export const BubbleCloud = ({scene}) => {
  const frame = useCurrentFrame();
  const d = scene.data || {};
  const bubbles = d.bubbles || [
    {txt: '“没仪表盘真的不习惯”', likes: '1.6w', top: 430, left: 60, accent: 'coral'},
    {txt: '“天际屏不用低头太香了”', likes: '2.9w', top: 610, left: 260, accent: 'lime'},
    {txt: '“同价位给到后驱独悬太卷”', likes: '2.1w', top: 820, left: 72, accent: 'cyan'},
    {txt: '“排队等车确实有点久”', likes: '1.3w', top: 1030, left: 300, accent: 'coral'},
    {txt: '“买菜车第一次不想将就”', likes: '3.4w', top: 1230, left: 95, accent: 'lime'},
  ];
  return (
    <AbsoluteFill>
      {bubbles.map((bu, i) => {
        const b = useBeat(cueAt(scene, i, 0.2 + i * 0.65), SPRING_SNAPPY);
        const col = resolveColor(bu.accent);
        const bob = Math.sin(frame * 0.06 + i * 1.4) * 7;
        return (
          <div key={i} style={{position: 'absolute', top: bu.top + bob, left: bu.left, borderRadius: 999, backgroundColor: 'rgba(12,24,48,0.94)', border: `2.5px solid ${col}`, padding: '20px 32px', display: 'flex', alignItems: 'center', gap: 16, opacity: b.s, transform: `scale(${interpolate(b.s, [0, 1], [0.72, 1])})`, boxShadow: '0 14px 32px rgba(0,0,0,0.45)'}}>
            <span style={{fontSize: 31, fontWeight: 900, color: THEME.white}}>{bu.txt}</span>
            {bu.likes ? <span style={{backgroundColor: col, color: THEME.ink, fontSize: 22, fontWeight: 900, padding: '5px 14px', borderRadius: 999}}>♥ {bu.likes}</span> : null}
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

// 38. pain_to_cure: Left broken pain -> arrow -> right glowing solution
export const PainToCure = ({scene}) => {
  const d = scene.data || {};
  const pairs = d.pairs || [
    {pain: '无仪表盘焦虑', cure: '1.1m 超宽天际屏'},
    {pain: '400V 慢充等待', cure: '800V 5.2C 超充'},
    {pain: '低价车机卡顿', cure: '旗舰 OS 丝滑流转'},
  ];
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 430, left: 48, right: 48, display: 'flex', flexDirection: 'column', gap: 36}}>
        {pairs.map((p, i) => {
          const b = useBeat(cueAt(scene, i, 0.25 + i * 0.9), SPRING_SNAPPY);
          return (
            <div key={i} style={{display: 'flex', alignItems: 'center', gap: 18, opacity: b.s}}>
              <div style={{flex: 1, borderRadius: 22, backgroundColor: 'rgba(255,107,87,0.14)', border: `2px solid ${THEME.red}`, padding: '32px 20px', textAlign: 'center', fontSize: 30, fontWeight: 900, color: THEME.coral}}>{p.pain}</div>
              <div style={{fontSize: 40, fontWeight: 900, color: THEME.lime}}>➔</div>
              <div style={{flex: 1.15, borderRadius: 22, background: `linear-gradient(135deg, ${THEME.lime}, #B4E828)`, color: THEME.ink, padding: '32px 20px', textAlign: 'center', fontSize: 32, fontWeight: 900}}>{p.cure}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 39. myth_vs_fact: Intuition myth vs verified data truth
export const MythVsFact = ({scene}) => {
  const d = scene.data || {};
  const b1 = useBeat(cueAt(scene, 0, 0.2), SPRING_SNAPPY);
  const b2 = useBeat(cueAt(scene, 1, 2.0), SPRING_SNAPPY);
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 430, left: 52, right: 52, display: 'flex', flexDirection: 'column', gap: 40}}>
        <div style={{borderRadius: 28, backgroundColor: 'rgba(30,18,32,0.92)', border: `2.5px solid ${THEME.red}`, padding: '42px 36px', opacity: b1.s}}>
          <div style={{fontSize: 30, fontWeight: 900, color: THEME.red}}>✕ 常见直觉误区</div>
          <div style={{fontSize: 42, fontWeight: 900, color: THEME.white, marginTop: 14, lineHeight: 1.3}}>{d.myth || '便宜爆款都是靠减配偷工减料拼出来的'}</div>
        </div>
        <div style={{borderRadius: 28, background: 'linear-gradient(135deg, rgba(22,52,86,0.95), rgba(10,22,46,0.96))', border: `2.5px solid ${THEME.lime}`, padding: '42px 36px', opacity: b2.s, boxShadow: `0 0 38px rgba(217,255,77,0.22)`}}>
          <div style={{fontSize: 30, fontWeight: 900, color: THEME.lime}}>✓ 真实商业真相</div>
          <div style={{fontSize: 42, fontWeight: 900, color: THEME.lime, marginTop: 14, lineHeight: 1.3}}>{d.fact || '靠规模化与架构自研，把高端体验先打进主流价位'}</div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 40. user_persona_cards: 3 buyer persona cards
export const UserPersonaCards = ({scene}) => {
  const d = scene.data || {};
  const personas = d.personas || [
    {role: '都市通勤青年', need: '颜值高 · 车机顺手 · 街边好停', accent: 'cyan'},
    {role: '多口增购家庭', need: '大轴距 · 独悬不颠 · 能装婴儿车', accent: 'lime'},
    {role: '务实性价比派', need: '入门满配 · 后期维保省心', accent: 'coral'},
  ];
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 430, left: 52, right: 52, display: 'flex', flexDirection: 'column', gap: 32}}>
        {personas.map((p, i) => {
          const b = useBeat(cueAt(scene, i, 0.25 + i * 0.85), SPRING_SMOOTH);
          const col = resolveColor(p.accent);
          return (
            <div key={i} style={{borderRadius: 26, backgroundColor: 'rgba(12,24,48,0.92)', border: `2px solid ${col}`, padding: '32px 34px', opacity: b.s, transform: `translateY(${interpolate(b.s, [0, 1], [34, 0])}px)`}}>
              <div style={{fontSize: 36, fontWeight: 900, color: col}}>{p.role}</div>
              <div style={{fontSize: 28, fontWeight: 700, color: THEME.white, marginTop: 12}}>{p.need}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
