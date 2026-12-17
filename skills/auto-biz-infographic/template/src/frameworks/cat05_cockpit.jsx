import React from 'react';
import {AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame} from 'remotion';
import {SPRING_SMOOTH, SPRING_SNAPPY, THEME} from '../theme';
import {cueAt, useBeat} from './shared';

// 21. cinema_cockpit: Edge-to-edge alpha-masked cockpit + 3 opaque HUD pills + duel cards
export const CinemaCockpit = ({scene}) => {
  const frame = useCurrentFrame();
  const d = scene.data || {};
  const zoom = 1.0 + 0.07 * interpolate(frame, [0, 480], [0, 1], {extrapolateRight: 'clamp'});
  const bPain = useBeat(cueAt(scene, 0, 1.0), SPRING_SNAPPY);
  const b1 = useBeat(cueAt(scene, 1, 2.2), SPRING_SNAPPY);
  const b2 = useBeat(cueAt(scene, 2, 3.2), SPRING_SNAPPY);
  const b3 = useBeat(cueAt(scene, 3, 4.2), SPRING_SNAPPY);
  const pills = d.pills || ['旗舰智能座舱', '大屏高清流畅', '手车无缝互联'];

  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 315, left: 0, right: 0, height: 870, overflow: 'hidden', WebkitMaskImage: 'linear-gradient(180deg, transparent 0%, black 15%, black 82%, transparent 100%)', maskImage: 'linear-gradient(180deg, transparent 0%, black 15%, black 82%, transparent 100%)'}}>
        {d.cockpitImage ? (
          <Img src={staticFile(d.cockpitImage)} style={{width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${zoom})`}} />
        ) : (
          <div style={{width: '100%', height: '100%', backgroundColor: '#102040'}} />
        )}
      </div>
      <div style={{position: 'absolute', top: 1125, left: 48, right: 48, display: 'flex', gap: 18}}>
        {[b1, b2, b3].map((b, i) => (
          <div key={i} style={{flex: 1, backgroundColor: i === 0 ? THEME.lime : 'rgba(8,18,42,0.94)', color: i === 0 ? THEME.ink : THEME.white, border: `2px solid ${i === 0 ? THEME.lime : THEME.cyan}`, borderRadius: 16, padding: '15px 12px', textAlign: 'center', fontSize: 25, fontWeight: 900, opacity: b.s, transform: `translateY(${interpolate(b.s, [0, 1], [32, 0])}px)`}}>
            {pills[i]}
          </div>
        ))}
      </div>
      <div style={{position: 'absolute', top: 1280, left: 48, right: 48, display: 'flex', gap: 22}}>
        <div style={{flex: 1, borderRadius: 24, backgroundColor: 'rgba(14,24,48,0.92)', border: `2px solid ${THEME.coral}`, padding: '26px 24px', textAlign: 'center', opacity: bPain.s}}>
          <div style={{fontSize: 34, fontWeight: 900, color: THEME.coral}}>{d.painTitle || '直击旧座舱痛点'}</div>
          <div style={{fontSize: 24, fontWeight: 700, color: THEME.muted, marginTop: 10}}>{d.painDesc || '告别卡顿与毛坯极简'}</div>
        </div>
        <div style={{flex: 1, borderRadius: 24, background: `linear-gradient(135deg, ${THEME.lime}, #B4E828)`, color: THEME.ink, padding: '26px 24px', textAlign: 'center', opacity: b1.s}}>
          <div style={{fontSize: 34, fontWeight: 900}}>{d.cureTitle || '旗舰智能终端'}</div>
          <div style={{fontSize: 24, fontWeight: 700, opacity: 0.85, marginTop: 10}}>{d.cureDesc || '流畅交互与全生态联动'}</div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// 22. ecosystem_hub: Car-centric radial smart ecosystem hub
export const EcosystemHub = ({scene}) => {
  const frame = useCurrentFrame();
  const d = scene.data || {};
  const bCenter = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const nodes = d.nodes || ['智能手机无缝流转', '全屋智能家居联动', '穿戴设备无感解锁', '高算力车载生态'];
  const dash = (frame * 8) % 40;
  const pos = [
    {x: 240, y: 540},
    {x: 840, y: 540},
    {x: 240, y: 1200},
    {x: 840, y: 1200},
  ];
  return (
    <AbsoluteFill>
      <svg width="1080" height="1920" style={{position: 'absolute', inset: 0, pointerEvents: 'none'}}>
        {pos.map((pt, i) => (
          <line key={i} x1="540" y1="870" x2={pt.x} y2={pt.y} stroke={THEME.cyan} strokeWidth="4" strokeDasharray="14 10" strokeDashoffset={-dash} opacity={bCenter.s} />
        ))}
      </svg>
      <div style={{position: 'absolute', left: 540 - 150, top: 870 - 150, width: 300, height: 300, borderRadius: '50%', background: `linear-gradient(135deg, ${THEME.lime}, ${THEME.cyan})`, color: THEME.ink, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', fontSize: 42, fontWeight: 900, opacity: bCenter.s, boxShadow: `0 0 50px ${THEME.limeGlow}`}}>
        {d.hubTitle || '人车家生态'}
      </div>
      {pos.map((pt, i) => {
        const b = useBeat(cueAt(scene, i + 1, 0.7 + i * 0.6), SPRING_SNAPPY);
        return (
          <div key={i} style={{position: 'absolute', left: pt.x - 180, top: pt.y - 60, width: 360, borderRadius: 22, backgroundColor: 'rgba(12,24,48,0.94)', border: `2px solid ${THEME.cyan}`, padding: '24px 20px', textAlign: 'center', fontSize: 28, fontWeight: 900, color: THEME.white, opacity: b.s}}>
            {nodes[i]}
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

// 23. adas_sensor_cone: LiDAR & vision perception sweep cone
export const AdasSensorCone = ({scene}) => {
  const frame = useCurrentFrame();
  const d = scene.data || {};
  const b0 = useBeat(cueAt(scene, 0, 0.2), SPRING_SMOOTH);
  const pulse = 180 + (frame % 60) * 6;
  const op = Math.max(0, 1 - (frame % 60) / 60);
  return (
    <AbsoluteFill>
      <svg width="1080" height="900" viewBox="0 0 1080 900" style={{position: 'absolute', top: 380, opacity: b0.s}}>
        <path d="M 540 760 L 140 160 A 560 560 0 0 1 940 160 Z" fill="rgba(79,209,197,0.14)" stroke={THEME.cyan} strokeWidth="3" />
        <circle cx="540" cy="760" r={pulse} fill="none" stroke={THEME.lime} strokeWidth="4" strokeOpacity={op} />
        <rect x="465" y="700" width="150" height="170" rx="34" fill={THEME.lime} />
        <text x="540" y="795" textAnchor="middle" fill={THEME.ink} fontSize="28" fontWeight="900">智驾感知</text>
      </svg>
      <div style={{position: 'absolute', top: 1320, left: 52, right: 52, borderRadius: 24, backgroundColor: 'rgba(12,24,48,0.92)', border: `2px solid ${THEME.lime}`, padding: '26px 32px', textAlign: 'center', fontSize: 34, fontWeight: 900, color: THEME.lime}}>
        {d.caption || '全系激光雷达 + 城市 NOA · 智驾平权全面落地'}
      </div>
    </AbsoluteFill>
  );
};

// 24. chip_tops_bars: Computing power TOPS vertical comparison
export const ChipTopsBars = ({scene}) => {
  const d = scene.data || {};
  const chips = d.chips || [
    {name: '传统入门芯片', tops: '84 TOPS', pct: 0.25, col: THEME.coral},
    {name: '主流单颗方案', tops: '254 TOPS', pct: 0.56, col: THEME.cyan},
    {name: '旗舰高算力平台', tops: '700 TOPS', pct: 0.96, col: THEME.lime},
  ];
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 430, left: 64, right: 64, display: 'flex', flexDirection: 'column', gap: 46}}>
        {chips.map((ch, i) => {
          const b = useBeat(cueAt(scene, i, 0.2 + i * 0.9), SPRING_SMOOTH);
          return (
            <div key={i} style={{opacity: b.s}}>
              <div style={{display: 'flex', justifyContent: 'space-between', fontSize: 34, fontWeight: 900, marginBottom: 14}}>
                <span style={{color: THEME.white}}>{ch.name}</span>
                <span style={{color: ch.col}}>{ch.tops}</span>
              </div>
              <div style={{height: 46, borderRadius: 999, backgroundColor: '#14264A', overflow: 'hidden', padding: 6}}>
                <div style={{width: `${Math.round(ch.pct * 100 * b.s)}%`, height: '100%', borderRadius: 999, backgroundColor: ch.col}} />
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

// 25. ui_fluency_split: Laggy old infotainment vs 60fps flagship OS
export const UiFluencySplit = ({scene}) => {
  const d = scene.data || {};
  const bL = useBeat(cueAt(scene, 0, 0.2), SPRING_SNAPPY);
  const bR = useBeat(cueAt(scene, 1, 1.8), SPRING_SNAPPY);
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', top: 430, left: 52, right: 52, display: 'flex', gap: 28, height: 860}}>
        <div style={{flex: 1, borderRadius: 28, backgroundColor: 'rgba(20,22,42,0.92)', border: `2px solid ${THEME.red}`, padding: 32, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'center', opacity: bL.s}}>
          <div style={{fontSize: 34, fontWeight: 900, color: THEME.red}}>{d.oldName || '廉价老旧车机'}</div>
          <div style={{fontSize: 96, fontWeight: 900, color: THEME.muted}}>15 fps</div>
          <div style={{fontSize: 28, fontWeight: 700, color: THEME.muted, textAlign: 'center'}}>点开地图转圈 3 秒 · 语音听不懂人话</div>
        </div>
        <div style={{flex: 1, borderRadius: 28, background: 'linear-gradient(180deg, rgba(22,52,88,0.95), rgba(10,22,46,0.96))', border: `2.5px solid ${THEME.lime}`, padding: 32, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'center', opacity: bR.s}}>
          <div style={{fontSize: 34, fontWeight: 900, color: THEME.lime}}>{d.newName || '旗舰流畅座舱'}</div>
          <div style={{fontSize: 96, fontWeight: 900, color: THEME.lime}}>60 fps</div>
          <div style={{fontSize: 28, fontWeight: 800, color: THEME.white, textAlign: 'center'}}>毫秒级跟手响应 · 手机应用无缝流转</div>
        </div>
      </div>
    </AbsoluteFill>
  );
};
