import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame} from 'remotion';
import {SPRING_SMOOTH, SPRING_SNAPPY, THEME} from '../theme';
import {cueAt, FloatStat, resolveColor, SafeCarImg, useBeat} from './shared';

// 06. dual_size_stack: Stacked dual-car real profiles + delta pills
export const DualSizeStack = ({scene}) => {
  const d = scene.data || {};
  const bTop = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const bBot = useBeat(cueAt(scene, 1, 2.0), SPRING_SMOOTH);
  const bP1 = useBeat(cueAt(scene, 2, 3.0), SPRING_SNAPPY);
  const bP2 = useBeat(cueAt(scene, 3, 4.0), SPRING_SNAPPY);
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 380, left: 52, right: 52, opacity: bTop.s, transform: `translateX(${interpolate(bTop.s, [0, 1], [-110, 0])}px)`}}>
        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline'}}>
          <span style={{fontSize: 38, fontWeight: 900, color: THEME.coral}}>{d.topName || '标杆对手'}</span>
          <span style={{fontSize: 30, fontWeight: 900, color: THEME.white}}>{d.topSpec || '轴距 2890mm · 26.35万起'}</span>
        </div>
        <div style={{display: 'flex', justifyContent: 'center', marginTop: 10}}>
          <SafeCarImg src={d.topImage} style={{width: 620, height: 'auto', filter: 'drop-shadow(0 18px 20px rgba(0,0,0,0.68))'}} />
        </div>
        <div style={{height: 4, width: '68%', margin: '0 auto', backgroundColor: THEME.coral, borderRadius: 999}} />
      </div>

      <div style={{position: 'absolute', top: 760, left: 52, right: 52, display: 'flex', justifyContent: 'center', gap: 26}}>
        <div style={{backgroundColor: THEME.lime, color: THEME.ink, fontSize: 30, fontWeight: 900, padding: '10px 30px', borderRadius: 999, opacity: bP1.s, transform: `scale(${interpolate(bP1.s, [0, 1], [0.7, 1])})`}}>
          {d.delta1 || '轴距越级 +110 mm'}
        </div>
        <div style={{backgroundColor: THEME.cyan, color: THEME.ink, fontSize: 30, fontWeight: 900, padding: '10px 30px', borderRadius: 999, opacity: bP2.s, transform: `scale(${interpolate(bP2.s, [0, 1], [0.7, 1])})`}}>
          {d.delta2 || '起售价更低 1 万元'}
        </div>
      </div>

      <div style={{position: 'absolute', top: 865, left: 52, right: 52, opacity: bBot.s, transform: `translateX(${interpolate(bBot.s, [0, 1], [110, 0])}px)`}}>
        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline'}}>
          <span style={{fontSize: 40, fontWeight: 900, color: THEME.lime}}>{d.botName || '破局主角'}</span>
          <span style={{fontSize: 32, fontWeight: 900, color: THEME.lime}}>{d.botSpec || '25.35万起'}</span>
        </div>
        <div style={{display: 'flex', justifyContent: 'center', marginTop: 8}}>
          <SafeCarImg src={d.botImage} style={{width: 760, height: 'auto', filter: 'drop-shadow(0 24px 26px rgba(0,0,0,0.75))'}} />
        </div>
        <div style={{height: 6, width: '82%', margin: '0 auto', background: `linear-gradient(90deg, ${THEME.cyan}, ${THEME.lime})`, borderRadius: 999}} />
      </div>

      <div style={{position: 'absolute', top: 1350, left: 48, right: 48, display: 'flex', gap: 20}}>
        {(d.stats || [
          {value: '3000mm', label: '越级大轴距', accent: 'cyan'},
          {value: '4999mm', label: '轿跑车长', accent: 'lime'},
          {value: '-1万元', label: '门槛更低', accent: 'coral'},
        ]).map((st, i) => (
          <FloatStat key={i} value={st.value} label={st.label} accent={st.accent} appearSec={cueAt(scene, i + 1, 1.5 + i * 1.1)} />
        ))}
      </div>
    </AbsoluteFill>
  );
};

// 07. split_vs_clash: Dramatic left-vs-right faceoff with glowing energy divider
export const SplitVsClash = ({scene}) => {
  const d = scene.data || {};
  const bL = useBeat(cueAt(scene, 0, 0.2), SPRING_SNAPPY);
  const bR = useBeat(cueAt(scene, 1, 1.8), SPRING_SNAPPY);
  const leftItems = d.leftItems || ['极简内饰无仪表', '400V 常规架构', '全球品牌与电耗口碑'];
  const rightItems = d.rightItems || ['旗舰座舱大屏生态', '800V 满配补能', '越级空间与高颜值'];

  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 410, left: 44, right: 44, height: 1050, display: 'flex', gap: 26, alignItems: 'stretch'}}>
        <div style={{flex: 1, borderRadius: 28, backgroundColor: 'rgba(18,24,46,0.9)', border: `2px solid ${THEME.coral}`, padding: '32px 24px', display: 'flex', flexDirection: 'column', gap: 26, opacity: bL.s, transform: `translateX(${interpolate(bL.s, [0, 1], [-80, 0])}px)`}}>
          <div style={{fontSize: 38, fontWeight: 900, color: THEME.coral, textAlign: 'center'}}>{d.leftTitle || '传统标杆阵营'}</div>
          {leftItems.map((it, i) => (
            <div key={i} style={{borderRadius: 18, backgroundColor: 'rgba(242,153,74,0.12)', padding: '22px 18px', fontSize: 28, fontWeight: 800, color: THEME.white, textAlign: 'center'}}>
              {it}
            </div>
          ))}
        </div>

        <div style={{flex: 1, borderRadius: 28, background: 'linear-gradient(180deg, rgba(22,50,86,0.94), rgba(10,22,46,0.96))', border: `2.5px solid ${THEME.lime}`, padding: '32px 24px', display: 'flex', flexDirection: 'column', gap: 26, opacity: bR.s, transform: `translateX(${interpolate(bR.s, [0, 1], [80, 0])}px)`, boxShadow: `0 0 36px rgba(217,255,77,0.2)`}}>
          <div style={{fontSize: 38, fontWeight: 900, color: THEME.lime, textAlign: 'center'}}>{d.rightTitle || '破局新秀阵营'}</div>
          {rightItems.map((it, i) => (
            <div key={i} style={{borderRadius: 18, backgroundColor: 'rgba(217,255,77,0.14)', padding: '22px 18px', fontSize: 28, fontWeight: 900, color: THEME.lime, textAlign: 'center'}}>
              {it}
            </div>
          ))}
        </div>
      </div>

      {/* Center VS Emblem */}
      <div style={{position: 'absolute', left: '50%', top: 890, transform: 'translate(-50%, -50%)', width: 112, height: 112, borderRadius: '50%', backgroundColor: THEME.lime, color: THEME.ink, fontSize: 44, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: `0 0 40px ${THEME.limeGlow}`, opacity: bR.s}}>
        VS
      </div>
    </AbsoluteFill>
  );
};

// 08. tug_of_war: Multi-metric horizontal tug-of-war balance bars
export const TugOfWar = ({scene}) => {
  const d = scene.data || {};
  const rows = d.rows || [
    {metric: '空间与实用性', leftPct: 35, rightPct: 65},
    {metric: '底盘机械规格', leftPct: 30, rightPct: 70},
    {metric: '车机智能生态', leftPct: 38, rightPct: 62},
    {metric: '三电能耗口碑', leftPct: 64, rightPct: 36},
  ];
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 400, left: 52, right: 52, display: 'flex', justifyContent: 'space-between', fontSize: 34, fontWeight: 900}}>
        <span style={{color: THEME.coral}}>◀ {d.leftName || '老牌标杆'}</span>
        <span style={{color: THEME.lime}}>{d.rightName || '破局新车'} ▶</span>
      </div>
      <div style={{position: 'absolute', top: 490, left: 52, right: 52, display: 'flex', flexDirection: 'column', gap: 46}}>
        {rows.map((r, i) => {
          const b = useBeat(cueAt(scene, i, 0.25 + i * 0.8), SPRING_SMOOTH);
          return (
            <div key={i} style={{display: 'flex', flexDirection: 'column', gap: 14, opacity: b.s}}>
              <div style={{textAlign: 'center', fontSize: 32, fontWeight: 900, color: THEME.white}}>{r.metric}</div>
              <div style={{display: 'flex', height: 48, borderRadius: 999, overflow: 'hidden', backgroundColor: '#132448'}}>
                <div style={{width: `${Math.round(r.leftPct * b.s)}%`, backgroundColor: THEME.coral, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 26, fontWeight: 900, color: THEME.ink}}>
                  {r.leftPct}%
                </div>
                <div style={{flex: 1, backgroundColor: THEME.lime, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 26, fontWeight: 900, color: THEME.ink}}>
                  {r.rightPct}%
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 09. price_tier_ladder: Visual car silhouette size-over-price disruption
export const PriceTierLadder = ({scene}) => {
  const d = scene.data || {};
  const tiers = d.tiers || [
    {band: '30 万+ 高端带', tag: '传统豪华/高阶智驾', active: false},
    {band: '20–30 万主战带', tag: '中大型体量向下挤压', active: true},
    {band: '10–20 万走量带', tag: '混动与紧凑纯电混战', active: false},
    {band: '6–10 万入门带', tag: '后驱独悬精装化重构', active: false},
  ];
  const carIn = useBeat(0.15, SPRING_SMOOTH);
  return (
    <AbsoluteFill>
      {d.carImage ? (
        <div style={{position: 'absolute', top: 390, left: 56, right: 56, height: 310, borderRadius: 24, backgroundColor: 'rgba(14,23,38,0.82)', border: '1px solid rgba(130,158,195,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', opacity: carIn.s}}>
          {/* Dashed outline of typical compact SUV for instant visual scale */}
          <div style={{position: 'absolute', width: 520, height: 175, border: '2px dashed rgba(141,160,184,0.4)', borderRadius: 22, top: 68, left: 165}} />
          <div style={{position: 'absolute', top: 26, left: 32, fontSize: 22, fontWeight: 700, color: THEME.muted}}>虚线框：同价位紧凑级 SUV</div>
          <SafeCarImg src={d.carImage} style={{width: 680, height: 'auto', position: 'relative', zIndex: 2, filter: 'drop-shadow(0 18px 20px rgba(0,0,0,0.65))'}} />
        </div>
      ) : null}
      <div style={{position: 'absolute', top: d.carImage ? 735 : 420, left: 56, right: 56, display: 'flex', flexDirection: 'column', gap: 22}}>
        {tiers.map((t, i) => {
          const b = useBeat(cueAt(scene, i, 0.2 + i * 0.7), SPRING_SNAPPY);
          return (
            <div
              key={i}
              style={{
                borderRadius: 20,
                background: t.active ? `linear-gradient(135deg, ${THEME.lime}, #9EB25D)` : 'rgba(16,26,44,0.86)',
                border: `1.5px solid ${t.active ? THEME.lime : 'rgba(120,148,184,0.26)'}`,
                color: t.active ? THEME.ink : THEME.white,
                padding: d.carImage ? '24px 30px' : '30px 34px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                opacity: b.s,
                transform: `scale(${t.active ? interpolate(b.s, [0, 1], [0.93, 1.01]) : 1})`,
                boxShadow: t.active ? `0 12px 30px ${THEME.limeGlow}` : 'none',
              }}
            >
              <div style={{fontSize: 34, fontWeight: 900}}>{t.band}</div>
              <div style={{fontSize: 24, fontWeight: 800, opacity: t.active ? 0.9 : 0.72}}>{t.tag}</div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 10. domino_chain: Industry domino pressure diagram
export const DominoChain = ({scene}) => {
  const frame = useCurrentFrame();
  const d = scene.data || {};
  const b1 = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const b2 = useBeat(cueAt(scene, 1, 1.8), SPRING_SNAPPY);
  const b3 = useBeat(cueAt(scene, 2, 3.4), SPRING_SNAPPY);
  const dash = (frame * 10) % 48;

  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 400, left: 52, right: 52, borderRadius: 26, backgroundColor: 'rgba(16,32,64,0.92)', border: `2px solid ${THEME.lime}`, padding: '28px 34px', opacity: b1.s}}>
        <div style={{fontSize: 26, fontWeight: 800, color: THEME.lime}}>01 · 破局者率先掀桌</div>
        <div style={{fontSize: 40, fontWeight: 900, color: THEME.white, marginTop: 8}}>{d.step1 || '把高阶配置做成入门全系标配'}</div>
      </div>

      <svg width="1080" height="110" viewBox="0 0 1080 110" style={{position: 'absolute', top: 615, opacity: b2.s}}>
        <line x1="540" y1="8" x2="540" y2="96" stroke={THEME.lime} strokeWidth="6" strokeDasharray="16 12" strokeDashoffset={-dash} />
        <polygon points="524,84 556,84 540,106" fill={THEME.lime} />
      </svg>

      <div style={{position: 'absolute', top: 735, left: 52, right: 52, borderRadius: 26, backgroundColor: 'rgba(20,28,54,0.92)', border: `2px solid ${THEME.coral}`, padding: '28px 34px', opacity: b2.s}}>
        <div style={{fontSize: 26, fontWeight: 800, color: THEME.coral}}>02 · 老对手被迫跟进改款</div>
        <div style={{fontSize: 40, fontWeight: 900, color: THEME.white, marginTop: 8}}>{d.step2 || '拉长轴距、补齐底盘与补能短板'}</div>
      </div>

      <svg width="1080" height="110" viewBox="0 0 1080 110" style={{position: 'absolute', top: 950, opacity: b3.s}}>
        <line x1="540" y1="8" x2="540" y2="96" stroke={THEME.cyan} strokeWidth="6" strokeDasharray="16 12" strokeDashoffset={-dash} />
        <polygon points="524,84 556,84 540,106" fill={THEME.cyan} />
      </svg>

      <div style={{position: 'absolute', top: 1070, left: 52, right: 52, borderRadius: 28, background: `linear-gradient(135deg, ${THEME.lime}, #B4E828)`, color: THEME.ink, padding: '32px 36px', textAlign: 'center', opacity: b3.s}}>
        <div style={{fontSize: 26, fontWeight: 800, opacity: 0.8}}>03 · 最终结果</div>
        <div style={{fontSize: 42, fontWeight: 900, marginTop: 8}}>{d.step3 || '整个细分品类的体验下限被永久抬高'}</div>
      </div>
    </AbsoluteFill>
  );
};
