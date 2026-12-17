import React from 'react';
import {Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {SPRING_SMOOTH, SPRING_SNAPPY, THEME} from '../theme';

// Cue-driven spring helper: element stays hidden until `sec` seconds into the scene, then snaps in cleanly
function useCueSpring(sec, config = SPRING_SNAPPY) {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const startF = Math.max(0, Math.round((sec || 0) * fps));
  if (frame < startF) return 0;
  return spring({frame: frame - startF, fps, config});
}

const StagePill = ({text, color = THEME.lime, top = 24}) =>
  text ? (
    <div
      style={{
        position: 'absolute',
        top,
        left: '50%',
        transform: 'translateX(-50%)',
        backgroundColor: color,
        color: THEME.ink,
        fontSize: 26,
        fontWeight: 900,
        padding: '8px 28px',
        borderRadius: 999,
        zIndex: 14,
        whiteSpace: 'nowrap',
        boxShadow: '0 8px 26px rgba(0,0,0,0.45)',
      }}
    >
      {text}
    </div>
  ) : null;

// 1. market_cliff (Scene 0): Model Y dominance first, then challengers' cliff-drop & doubt bubbles when spoken
const MarketCliffStage = ({stage}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const c = stage.cuesSec || [0.15, 2.2, 4.4, 4.8];
  const barP = useCueSpring(c[0], SPRING_SMOOTH);
  const rightEnter = useCueSpring(c[1], SPRING_SMOOTH);
  const dropStart = Math.round(c[1] * fps);
  const dropP = interpolate(frame, [dropStart + 6, dropStart + 65], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const bub1 = useCueSpring(c[2], SPRING_SNAPPY);
  const bub2 = useCueSpring(c[3], SPRING_SNAPPY);

  return (
    <div style={{position: 'relative', width: '100%', height: '100%', padding: '92px 44px 36px', display: 'flex', gap: 28}}>
      <StagePill text={stage.pill} color={THEME.coral} />
      {/* Left: Model Y Dominance Tower + Car */}
      <div
        style={{
          flex: 0.95,
          borderRadius: 22,
          backgroundColor: 'rgba(12, 22, 44, 0.8)',
          border: `1.5px solid rgba(242, 153, 74, 0.5)`,
          padding: 24,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'space-between',
          opacity: barP,
          transform: `translateY(${interpolate(barP, [0, 1], [24, 0])}px)`,
        }}
      >
        <div style={{fontSize: 26, fontWeight: 900, color: THEME.coral}}>Model Y · 销冠基本盘</div>
        <Img src={staticFile('assets/modely_side.png')} style={{width: 340, height: 'auto', filter: 'drop-shadow(0 12px 14px rgba(0,0,0,0.6))'}} />
        <div style={{width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10}}>
          <div style={{fontSize: 30, fontWeight: 900, color: THEME.white}}>多年稳居纯电 SUV TOP 1</div>
          <div style={{width: '100%', height: 34, borderRadius: 12, backgroundColor: '#1B2D52', overflow: 'hidden', padding: 4}}>
            <div style={{width: `${Math.round(94 * barP)}%`, height: '100%', borderRadius: 8, background: `linear-gradient(90deg, ${THEME.coral}, #FFCA7A)`}} />
          </div>
        </div>
      </div>

      {/* Right: Challengers' 3-month cliff drop chart + floating doubt bubbles */}
      <div
        style={{
          flex: 1.05,
          borderRadius: 22,
          backgroundColor: 'rgba(12, 22, 44, 0.8)',
          border: `1.5px solid rgba(255, 107, 87, 0.45)`,
          padding: 24,
          position: 'relative',
          overflow: 'hidden',
          opacity: rightEnter,
          transform: `translateY(${interpolate(rightEnter, [0, 1], [26, 0])}px)`,
        }}
      >
        <div style={{fontSize: 26, fontWeight: 900, color: THEME.red, textAlign: 'center'}}>多数挑战者 · 上市即巅峰</div>
        <svg width="420" height="440" viewBox="0 0 420 440" style={{marginTop: 12}}>
          {[90, 190, 290, 390].map((y, i) => (
            <line key={i} x1="20" y1={y} x2="400" y2={y} stroke="rgba(120,150,200,0.16)" strokeWidth="2" />
          ))}
          <path
            d="M 35 120 C 95 75, 145 100, 195 210 C 250 325, 315 365, 390 385"
            fill="none"
            stroke={THEME.red}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray="540"
            strokeDashoffset={540 * (1 - dropP)}
          />
          {dropP > 0.85 ? <circle cx="390" cy="385" r="10" fill={THEME.white} stroke={THEME.red} strokeWidth="5" /> : null}
          <text x="35" y="425" fill={THEME.muted} fontSize="22" fontWeight="700">首月</text>
          <text x="200" y="425" fill={THEME.red} fontSize="22" fontWeight="800" textAnchor="middle">3个月后断崖</text>
          <text x="390" y="425" fill={THEME.muted} fontSize="22" fontWeight="700" textAnchor="end">半年</text>
        </svg>
        <div
          style={{
            position: 'absolute',
            right: 26,
            top: 96,
            backgroundColor: 'rgba(255, 107, 87, 0.2)',
            border: `1.5px solid ${THEME.red}`,
            color: THEME.white,
            fontSize: 22,
            fontWeight: 800,
            padding: '8px 18px',
            borderRadius: 14,
            transform: `scale(${bub1})`,
            opacity: bub1,
          }}
        >
          “谁打谁翻车”
        </div>
        <div
          style={{
            position: 'absolute',
            left: 28,
            bottom: 145,
            backgroundColor: 'rgba(242, 153, 74, 0.18)',
            border: `1.5px solid ${THEME.coral}`,
            color: THEME.coral,
            fontSize: 22,
            fontWeight: 800,
            padding: '8px 18px',
            borderRadius: 14,
            transform: `scale(${bub2})`,
            opacity: bub2,
          }}
        >
          “堆料也难撼动”
        </div>
      </div>
    </div>
  );
};

// 2. trend_curve (Scene 1): Curve climbs in 3 spoken beats (launch -> 3min 20w -> 1hr 28.9w)
const TrendCurveStage = ({stage}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const c = stage.cuesSec || [0.15, 2.95, 5.35];
  const f1 = Math.round(c[0] * fps);
  const f2 = Math.round(c[1] * fps);
  const f3 = Math.round(c[2] * fps);

  // Piece-wise progress synced to voiceover beats
  const p =
    frame < f2
      ? interpolate(frame, [f1, f1 + 36], [0, 0.22], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})
      : frame < f3
      ? interpolate(frame, [f2, f2 + 38], [0.22, 0.58], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})
      : interpolate(frame, [f3, f3 + 42], [0.58, 1.0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

  const node20 = useCueSpring(c[1] + 0.25, SPRING_SNAPPY);
  const nodePeak = useCueSpring(c[2] + 0.35, SPRING_SNAPPY);
  const pathLen = 840;
  const dPath = 'M 90 590 C 240 570, 390 470, 520 330 C 650 190, 770 155, 880 130';
  const carX = interpolate(p, [0, 0.55, 1], [110, 500, 780]);
  const carY = interpolate(p, [0, 0.55, 1], [540, 310, 140]);
  const pulseR = 18 + (frame % 45) * 0.9;
  const pulseOp = Math.max(0, 1 - (frame % 45) / 45);
  const displayVal = p < 0.25 ? (25.35 * (p / 0.22)).toFixed(2) : p < 0.62 ? (20.0 * ((p - 0.22) / 0.36)).toFixed(1) : (20.0 + 8.9 * ((p - 0.58) / 0.42)).toFixed(1);
  const counterLabel = p < 0.25 ? '首发标准版起售价' : p < 0.62 ? '上市 3 分钟大定突破' : '上市 1 小时大定突破';
  const counterText = p < 0.25 ? `${displayVal}万` : `${displayVal}万`;

  return (
    <div style={{position: 'relative', width: '100%', height: '100%', overflow: 'hidden'}}>
      <StagePill text={stage.pill} color={THEME.lime} />
      <svg width="976" height="766">
        {[170, 310, 450, 590].map((y, i) => (
          <line key={i} x1="72" y1={y} x2="904" y2={y} stroke="rgba(120,158,220,0.16)" strokeWidth="2" />
        ))}
        <path d={dPath} fill="none" stroke={THEME.lime} strokeOpacity="0.28" strokeWidth="24" strokeLinecap="round" strokeDasharray={pathLen} strokeDashoffset={pathLen * (1 - p)} />
        <path d={dPath} fill="none" stroke={THEME.lime} strokeWidth="10" strokeLinecap="round" strokeDasharray={pathLen} strokeDashoffset={pathLen * (1 - p)} />
        {node20 > 0.02 ? (
          <g opacity={node20}>
            <circle cx="515" cy="335" r={pulseR} fill="none" stroke={THEME.coral} strokeOpacity={pulseOp * 0.7} strokeWidth="3" />
            <circle cx="515" cy="335" r="14" fill={THEME.coral} stroke={THEME.white} strokeWidth="4" />
            <text x="515" y="408" textAnchor="middle" fill={THEME.coral} fontSize="26" fontWeight="900">3分钟破20万</text>
          </g>
        ) : null}
        {nodePeak > 0.02 ? <circle cx="880" cy="130" r="16" fill={THEME.white} stroke={THEME.lime} strokeWidth="6" opacity={nodePeak} /> : null}
      </svg>

      <div style={{position: 'absolute', left: 88, top: 120, display: 'flex', flexDirection: 'column', gap: 6}}>
        <div style={{fontSize: 26, fontWeight: 800, color: THEME.muted}}>{counterLabel}</div>
        <div style={{fontSize: 96, fontWeight: 900, color: THEME.lime, lineHeight: 1, textShadow: `0 0 36px ${THEME.limeGlow}`}}>
          {counterText}
        </div>
      </div>

      <div style={{position: 'absolute', left: carX - 135, top: carY - 58, transform: 'rotate(-16deg)'}}>
        <Img src={staticFile('assets/yu7_side.png')} style={{width: 280, height: 'auto', filter: 'drop-shadow(0 16px 18px rgba(0,0,0,0.65))'}} />
      </div>

      <div style={{position: 'absolute', left: 92, bottom: 44, right: 92, display: 'flex', justifyContent: 'space-between', fontSize: 26, fontWeight: 800, color: THEME.muted}}>
        <span>上市发布</span>
        <span style={{color: THEME.lime, opacity: node20}}>{stage.highlightLabel || '3分钟20万 → 1小时28.9万'}</span>
        <span style={{opacity: nodePeak}}>1 小时</span>
      </div>
    </div>
  );
};

// 3. strategy_tri (Scene 2): Center YU7 first, then 3 strategic nodes pop in sequentially on "三步硬棋"
const StrategyTriStage = ({stage}) => {
  const frame = useCurrentFrame();
  const c = stage.cuesSec || [1.4, 2.0, 2.6];
  const rot = (frame * 0.6) % 360;
  const dash = (frame * 6) % 48;
  const nodes = [
    {x: 488, y: 185, num: '01', title: '越级体量打中型价', sub: '3米轴距 · 低1万元', col: THEME.lime, sec: c[0]},
    {x: 235, y: 590, num: '02', title: '短板做成全系标配', sub: '800V + 激光雷达', col: THEME.cyan, sec: c[1]},
    {x: 741, y: 590, num: '03', title: '专治毛坯极简痛点', sub: '1.1m天际屏 + 生态', col: THEME.coral, sec: c[2]},
  ];
  const linkOp = useCueSpring(c[0], SPRING_SMOOTH);

  return (
    <div style={{position: 'relative', width: '100%', height: '100%', overflow: 'hidden'}}>
      <StagePill text={stage.pill} color={THEME.lime} />
      <svg width="976" height="766" style={{position: 'absolute', inset: 0}}>
        <g transform={`rotate(${rot} 488 415)`}>
          <circle cx="488" cy="415" r="195" fill="none" stroke="rgba(217,255,77,0.22)" strokeWidth="3" strokeDasharray="24 18" />
        </g>
        <polygon points="488,215 235,550 741,550" fill="rgba(79,209,197,0.06)" stroke={THEME.cyan} strokeWidth="3" strokeDasharray="16 14" strokeDashoffset={-dash} opacity={linkOp} />
      </svg>

      <div style={{position: 'absolute', left: '50%', top: 410, transform: 'translate(-50%, -50%)'}}>
        <Img src={staticFile('assets/yu7_hero_3q.png')} style={{width: 390, height: 'auto', filter: 'drop-shadow(0 18px 24px rgba(0,0,0,0.7))'}} />
      </div>

      {nodes.map((nd, idx) => (
        <TriNode key={idx} nd={nd} />
      ))}
    </div>
  );
};

const TriNode = ({nd}) => {
  const s = useCueSpring(nd.sec, SPRING_SNAPPY);
  return (
    <div
      style={{
        position: 'absolute',
        left: nd.x - 195,
        top: nd.y - 54,
        width: 390,
        borderRadius: 20,
        backgroundColor: 'rgba(11, 22, 44, 0.94)',
        border: `2px solid ${nd.col}`,
        padding: '14px 20px',
        display: 'flex',
        alignItems: 'center',
        gap: 16,
        transform: `scale(${interpolate(s, [0, 1], [0.75, 1])})`,
        opacity: s,
        boxShadow: '0 10px 26px rgba(0,0,0,0.45)',
      }}
    >
      <div style={{width: 54, height: 54, borderRadius: 14, backgroundColor: nd.col, color: THEME.ink, fontSize: 28, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0}}>
        {nd.num}
      </div>
      <div>
        <div style={{fontSize: 26, fontWeight: 900, color: THEME.white}}>{nd.title}</div>
        <div style={{fontSize: 20, fontWeight: 700, color: nd.col, marginTop: 4}}>{nd.sub}</div>
      </div>
    </div>
  );
};

// 4. dual_size (Scene 3): Model Y row first, then YU7 row on "YU7拉到3000毫米", then delta pills on spoken cues
const DualSizeStage = ({stage}) => {
  const c = stage.cuesSec || [0.25, 6.75, 7.1, 10.4];
  const sTop = useCueSpring(c[0], SPRING_SMOOTH);
  const sBot = useCueSpring(c[1], SPRING_SMOOTH);
  const pill1 = useCueSpring(c[2], SPRING_SNAPPY);
  const pill2 = useCueSpring(c[3], SPRING_SNAPPY);

  return (
    <div style={{position: 'relative', width: '100%', height: '100%', padding: '92px 44px 36px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between'}}>
      <StagePill text={stage.pill} color={THEME.lime} />
      <div style={{height: 270, borderRadius: 22, backgroundColor: 'rgba(12, 22, 44, 0.72)', border: '1.5px solid rgba(242, 153, 74, 0.45)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 36px', transform: `translateX(${interpolate(sTop, [0, 1], [-120, 0])}px)`, opacity: sTop}}>
        <div>
          <div style={{fontSize: 32, fontWeight: 900, color: THEME.coral}}>特斯拉 Model Y</div>
          <div style={{fontSize: 24, fontWeight: 700, color: THEME.muted, marginTop: 6}}>中型 SUV · 轴距 2890 mm</div>
          <div style={{fontSize: 30, fontWeight: 900, color: THEME.white, marginTop: 10}}>26.35 万起</div>
        </div>
        <Img src={staticFile('assets/modely_side.png')} style={{width: 470, height: 'auto', filter: 'drop-shadow(0 16px 16px rgba(0,0,0,0.55))'}} />
      </div>

      <div style={{display: 'flex', justifyContent: 'center', gap: 24}}>
        <div style={{backgroundColor: THEME.lime, color: THEME.ink, fontSize: 28, fontWeight: 900, padding: '8px 26px', borderRadius: 999, transform: `scale(${interpolate(pill1, [0, 1], [0.7, 1])})`, opacity: pill1}}>
          轴距多 +110 mm
        </div>
        <div style={{backgroundColor: THEME.cyan, color: THEME.ink, fontSize: 28, fontWeight: 900, padding: '8px 26px', borderRadius: 999, transform: `scale(${interpolate(pill2, [0, 1], [0.7, 1])})`, opacity: pill2}}>
          起售价低 1 万元
        </div>
      </div>

      <div style={{height: 285, borderRadius: 22, background: 'linear-gradient(135deg, rgba(22, 46, 76, 0.9) 0%, rgba(12, 24, 46, 0.92) 100%)', border: `2.5px solid ${THEME.lime}`, boxShadow: '0 0 36px rgba(217, 255, 77, 0.18)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 32px', transform: `translateX(${interpolate(sBot, [0, 1], [120, 0])}px)`, opacity: sBot}}>
        <div>
          <div style={{fontSize: 34, fontWeight: 900, color: THEME.lime}}>小米 YU7</div>
          <div style={{fontSize: 24, fontWeight: 700, color: THEME.white, marginTop: 6}}>中大型 · 轴距 3000 mm</div>
          <div style={{fontSize: 32, fontWeight: 900, color: THEME.lime, marginTop: 10}}>25.35 万起</div>
        </div>
        <Img src={staticFile('assets/yu7_side.png')} style={{width: 530, height: 'auto', filter: 'drop-shadow(0 18px 20px rgba(0,0,0,0.65))'}} />
      </div>
    </div>
  );
};

// 5. car_hud (Scene 4): Hero YU7 3/4 drives in, HUD labels pop sequentially along speech
const CarHudStage = ({stage}) => {
  const frame = useCurrentFrame();
  const c = stage.cuesSec || [0.9, 2.0, 3.2];
  const enter = useCueSpring(0, SPRING_SMOOTH);
  const h1 = useCueSpring(c[0], SPRING_SNAPPY);
  const h2 = useCueSpring(c[1], SPRING_SNAPPY);
  const h3 = useCueSpring(c[2], SPRING_SNAPPY);
  const dashOffset = (frame * 11) % 104;

  return (
    <div style={{position: 'relative', width: '100%', height: '100%', overflow: 'hidden'}}>
      <StagePill text={stage.pill} color={THEME.lime} />
      <svg width="976" height="766" style={{position: 'absolute', inset: 0}}>
        {[0, 1, 2, 3].map((k) => {
          const sx = 980 - ((frame * (16 + k * 4) + k * 230) % 1240);
          return <line key={k} x1={sx} y1={170 + k * 75} x2={sx + 130} y2={170 + k * 75} stroke="rgba(217,255,77,0.28)" strokeWidth="3" strokeLinecap="round" />;
        })}
        <rect x="0" y="545" width="976" height="221" fill="rgba(10, 18, 38, 0.92)" />
        <line x1={-dashOffset} y1="655" x2={1120 - dashOffset} y2="655" stroke={THEME.lime} strokeWidth="8" strokeDasharray="56 48" strokeLinecap="round" />
        <g opacity={h3}>
          <polyline points="480,275 565,165 760,165" fill="none" stroke={THEME.lime} strokeWidth="3" />
          <circle cx="480" cy="275" r="7" fill={THEME.lime} />
        </g>
        <g opacity={h2}>
          <polyline points="355,445 265,525 110,525" fill="none" stroke={THEME.cyan} strokeWidth="3" />
          <circle cx="355" cy="445" r="7" fill={THEME.cyan} />
        </g>
        <g opacity={h1}>
          <polyline points="695,465 775,530 910,530" fill="none" stroke={THEME.coral} strokeWidth="3" />
          <circle cx="695" cy="465" r="7" fill={THEME.coral} />
        </g>
      </svg>

      <div style={{position: 'absolute', left: '50%', top: 215, transform: `translateX(calc(-50% + ${interpolate(enter, [0, 1], [-220, 0])}px))`}}>
        <Img src={staticFile('assets/yu7_hero_3q.png')} style={{width: 720, height: 'auto', filter: 'drop-shadow(0 28px 26px rgba(0,0,0,0.68))'}} />
      </div>

      <div style={{position: 'absolute', right: 42, top: 126, backgroundColor: 'rgba(10,20,42,0.9)', border: `2px solid ${THEME.lime}`, color: THEME.lime, fontSize: 23, fontWeight: 900, padding: '8px 18px', borderRadius: 12, opacity: h3, transform: `scale(${interpolate(h3, [0, 1], [0.85, 1])})`}}>
        车顶激光雷达标配
      </div>
      <div style={{position: 'absolute', left: 32, top: 486, backgroundColor: 'rgba(10,20,42,0.9)', border: `2px solid ${THEME.cyan}`, color: THEME.cyan, fontSize: 23, fontWeight: 900, padding: '8px 18px', borderRadius: 12, opacity: h2, transform: `scale(${interpolate(h2, [0, 1], [0.85, 1])})`}}>
        水滴大灯 + 低趴宽体
      </div>
      <div style={{position: 'absolute', right: 32, top: 492, backgroundColor: 'rgba(10,20,42,0.9)', border: `2px solid ${THEME.coral}`, color: THEME.coral, fontSize: 23, fontWeight: 900, padding: '8px 18px', borderRadius: 12, opacity: h1, transform: `scale(${interpolate(h1, [0, 1], [0.85, 1])})`}}>
        4999mm 轿跑比例
      </div>
    </div>
  );
};

// 6. battery_800v (Scene 5): 400V panel first, 800V panel pops when spoken, 835km bar surges when spoken
const Battery800vStage = ({stage}) => {
  const frame = useCurrentFrame();
  const c = stage.cuesSec || [0.35, 8.75, 14.4];
  const s400 = useCueSpring(c[0], SPRING_SMOOTH);
  const s800 = useCueSpring(c[1], SPRING_SNAPPY);
  const grow = useCueSpring(c[2], SPRING_SMOOTH);
  const dashFast = (frame * 14) % 60;
  const dashSlow = (frame * 4) % 60;

  return (
    <div style={{position: 'relative', width: '100%', height: '100%', padding: '102px 48px 40px', display: 'flex', flexDirection: 'column', gap: 32}}>
      <StagePill text={stage.pill} color={THEME.lime} />
      <div style={{display: 'flex', gap: 28, height: 340}}>
        <div style={{flex: 1, borderRadius: 24, backgroundColor: 'rgba(14, 24, 46, 0.85)', border: `2px solid ${THEME.coral}`, padding: 28, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', opacity: s400, transform: `translateY(${interpolate(s400, [0, 1], [28, 0])}px)`}}>
          <div style={{fontSize: 30, fontWeight: 800, color: THEME.coral}}>对手 400V 平台</div>
          <div style={{fontSize: 64, fontWeight: 900, color: THEME.white}}>400V</div>
          <svg width="320" height="44">
            <line x1="10" y1="22" x2="310" y2="22" stroke="rgba(242,153,74,0.25)" strokeWidth="14" strokeLinecap="round" />
            <line x1="10" y1="22" x2="310" y2="22" stroke={THEME.coral} strokeWidth="6" strokeDasharray="18 42" strokeDashoffset={-dashSlow} strokeLinecap="round" />
          </svg>
          <div style={{fontSize: 25, fontWeight: 700, color: THEME.muted}}>60–78 度小电池</div>
        </div>
        <div style={{flex: 1, borderRadius: 24, background: 'linear-gradient(180deg, rgba(26, 52, 82, 0.92), rgba(12, 26, 48, 0.96))', border: `2.5px solid ${THEME.lime}`, boxShadow: '0 0 36px rgba(217,255,77,0.22)', padding: 28, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', opacity: s800, transform: `scale(${interpolate(s800, [0, 1], [0.88, 1])})`}}>
          <div style={{fontSize: 30, fontWeight: 900, color: THEME.lime}}>YU7 全系 800V 碳化硅</div>
          <div style={{fontSize: 68, fontWeight: 900, color: THEME.lime}}>800V</div>
          <svg width="320" height="44">
            <line x1="10" y1="22" x2="310" y2="22" stroke="rgba(217,255,77,0.28)" strokeWidth="16" strokeLinecap="round" />
            <line x1="10" y1="22" x2="310" y2="22" stroke={THEME.lime} strokeWidth="8" strokeDasharray="28 32" strokeDashoffset={-dashFast} strokeLinecap="round" />
          </svg>
          <div style={{fontSize: 26, fontWeight: 800, color: THEME.white}}>96.3 / 101.7 度大电池</div>
        </div>
      </div>

      <div style={{borderRadius: 24, backgroundColor: 'rgba(12, 22, 44, 0.85)', border: `1.5px solid ${THEME.panelBorder}`, padding: '24px 32px', display: 'flex', flexDirection: 'column', gap: 16, opacity: grow, transform: `translateY(${interpolate(grow, [0, 1], [24, 0])}px)`}}>
        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline'}}>
          <span style={{fontSize: 30, fontWeight: 800, color: THEME.white}}>CLTC 最高续航 + 激光雷达标配</span>
          <span style={{fontSize: 48, fontWeight: 900, color: THEME.lime}}>{Math.round(835 * grow)} km</span>
        </div>
        <div style={{width: '100%', height: 42, borderRadius: 999, backgroundColor: '#1A2D54', overflow: 'hidden', padding: 5}}>
          <div style={{width: `${Math.max(8, Math.round(96 * grow))}%`, height: '100%', borderRadius: 999, background: `linear-gradient(90deg, ${THEME.cyan}, ${THEME.lime})`, boxShadow: `0 0 24px ${THEME.limeGlow}`}} />
        </div>
      </div>
    </div>
  );
};

// 7. charge_dials (Scene 6): Dual charging dials appear sequentially + bottom cyan strip on spoken cue
const ChargeDialsStage = ({stage}) => {
  const c = stage.cuesSec || [0.15, 1.3, 3.2];
  const p1 = useCueSpring(c[0], SPRING_SMOOTH);
  const p2 = useCueSpring(c[1], SPRING_SMOOTH);
  const pBar = useCueSpring(c[2], SPRING_SNAPPY);
  const r = 138;
  const circ = 2 * Math.PI * r;
  const dials = [
    {title: '常规 400V 快充', val: '~28', unit: '分钟', frac: 0.42, col: THEME.coral, sub: '10% → 80% 补能', p: p1},
    {title: 'YU7 5.2C 超充', val: '~12', unit: '分钟', frac: 0.88, col: THEME.lime, sub: '10% → 80% 最快', p: p2},
  ];

  return (
    <div style={{position: 'relative', width: '100%', height: '100%', padding: '100px 44px 40px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between'}}>
      <StagePill text={stage.pill} color={THEME.lime} />
      <div style={{display: 'flex', justifyContent: 'space-around', alignItems: 'center'}}>
        {dials.map((g, idx) => (
          <div key={idx} style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, opacity: g.p, transform: `scale(${interpolate(g.p, [0, 1], [0.88, 1])})`}}>
            <div style={{fontSize: 28, fontWeight: 900, color: g.col}}>{g.title}</div>
            <div style={{position: 'relative', width: 320, height: 320, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
              <svg width="320" height="320" viewBox="0 0 320 320" style={{transform: 'rotate(-90deg)'}}>
                <circle cx="160" cy="160" r={r} fill="rgba(10,20,42,0.75)" stroke="#1E335C" strokeWidth="18" />
                <circle cx="160" cy="160" r={r} fill="none" stroke={g.col} strokeWidth="18" strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={circ * (1 - g.frac * g.p)} />
              </svg>
              <div style={{position: 'absolute', display: 'flex', flexDirection: 'column', alignItems: 'center'}}>
                <div style={{fontSize: 78, fontWeight: 900, color: g.col, lineHeight: 1}}>{g.val}</div>
                <div style={{fontSize: 28, fontWeight: 800, color: THEME.white, marginTop: 8}}>{g.unit}</div>
              </div>
            </div>
            <div style={{fontSize: 24, fontWeight: 700, color: THEME.muted}}>{g.sub}</div>
          </div>
        ))}
      </div>
      <div style={{borderRadius: 18, backgroundColor: 'rgba(10, 20, 42, 0.88)', border: `1.5px solid ${THEME.cyan}`, padding: '16px 28px', textAlign: 'center', fontSize: 28, fontWeight: 800, color: THEME.cyan, opacity: pBar, transform: `translateY(${interpolate(pBar, [0, 1], [22, 0])}px)`}}>
        全系标配激光雷达 + 高算力智驾芯片 · 长途更省心
      </div>
    </div>
  );
};

// 8. cockpit_showcase (Scene 7): Real Xiaomi 1.1m HyperVision cockpit — NO vertical cursor bar!
// Subtle horizontal horizon highlight strictly along the 1.1m windshield display + cue-synced HUD pills
const CockpitShowcaseStage = ({stage}) => {
  const frame = useCurrentFrame();
  const c = stage.cuesSec || [7.45, 10.35, 11.6];
  const zoom = 1.0 + 0.07 * interpolate(frame, [0, 450], [0, 1], {extrapolateRight: 'clamp'});
  const p1 = useCueSpring(c[0], SPRING_SNAPPY);
  const p2 = useCueSpring(c[1], SPRING_SNAPPY);
  const p3 = useCueSpring(c[2], SPRING_SNAPPY);
  const shimmerX = interpolate(frame % 180, [0, 140], [-220, 1050], {extrapolateRight: 'clamp'});
  const hudItems = [
    {txt: '1.1m 小米天际屏', p: p1, accent: true},
    {txt: '视线无需低头', p: p2, accent: false},
    {txt: '澎湃OS 人车家生态', p: p3, accent: false},
  ];

  return (
    <div style={{position: 'relative', width: '100%', height: '100%', overflow: 'hidden'}}>
      <StagePill text={stage.pill} color={THEME.lime} />
      <Img src={staticFile('assets/yu7_cockpit.jpg')} style={{width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${zoom})`}} />
      <div style={{position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(8,14,30,0.62) 0%, rgba(8,14,30,0.04) 35%, rgba(8,14,30,0.12) 68%, rgba(8,14,30,0.88) 100%)'}} />
      {/* Subtle horizontal glow along the 1.1m windshield strip only after HyperVision is mentioned */}
      {p1 > 0.1 ? (
        <div
          style={{
            position: 'absolute',
            left: 48,
            right: 48,
            top: 300,
            height: 6,
            borderRadius: 999,
            overflow: 'hidden',
            opacity: 0.72 * p1,
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: shimmerX,
              top: 0,
              width: 240,
              height: 6,
              background: `linear-gradient(90deg, transparent, ${THEME.lime}, transparent)`,
            }}
          />
        </div>
      ) : null}
      <div style={{position: 'absolute', bottom: 34, left: 36, right: 36, display: 'flex', gap: 18}}>
        {hudItems.map((it, idx) => (
          <div
            key={idx}
            style={{
              flex: 1,
              backgroundColor: it.accent ? THEME.lime : 'rgba(10, 20, 42, 0.9)',
              color: it.accent ? THEME.ink : THEME.white,
              border: `2px solid ${it.accent ? THEME.lime : THEME.cyan}`,
              borderRadius: 16,
              padding: '14px 12px',
              textAlign: 'center',
              fontSize: 25,
              fontWeight: 900,
              transform: `translateY(${interpolate(it.p, [0, 1], [34, 0])}px) scale(${interpolate(it.p, [0, 1], [0.88, 1])})`,
              opacity: it.p,
            }}
          >
            {it.txt}
          </div>
        ))}
      </div>
    </div>
  );
};

// 9. hex_radar (Scene 8): Model Y polygon expands first when spoken, then YU7 polygon expands when spoken
const HexRadarStage = ({stage}) => {
  const frame = useCurrentFrame();
  const c = stage.cuesSec || [0.35, 4.4];
  const pMy = useCueSpring(c[0], SPRING_SMOOTH);
  const pYu = useCueSpring(c[1], SPRING_SMOOTH);
  const sweep = (frame * 2.2) % 360;
  const cx = 488;
  const cy = 415;
  const maxR = 230;
  const dims = ['大空间气场', '800V 快充', '智能生态', '极低电耗', '全球口碑', '提车周期'];
  const yu7Vals = [0.95, 0.96, 0.94, 0.78, 0.72, 0.58];
  const myVals = [0.70, 0.62, 0.65, 0.96, 0.98, 0.92];

  const polyPts = (vals, prog) =>
    vals
      .map((v, i) => {
        const a = (Math.PI / 180) * (-90 + i * 60);
        const rr = maxR * v * prog;
        return `${cx + rr * Math.cos(a)},${cy + rr * Math.sin(a)}`;
      })
      .join(' ');

  return (
    <div style={{position: 'relative', width: '100%', height: '100%'}}>
      <StagePill text={stage.pill} color={THEME.cyan} />
      <svg width="976" height="766">
        {[0.33, 0.66, 1.0].map((f, idx) => {
          const pts = Array.from({length: 6})
            .map((_, i) => {
              const a = (Math.PI / 180) * (-90 + i * 60);
              return `${cx + maxR * f * Math.cos(a)},${cy + maxR * f * Math.sin(a)}`;
            })
            .join(' ');
          return <polygon key={idx} points={pts} fill="none" stroke="rgba(120,158,220,0.28)" strokeWidth="2" />;
        })}
        {dims.map((lbl, i) => {
          const a = (Math.PI / 180) * (-90 + i * 60);
          const x2 = cx + maxR * Math.cos(a);
          const y2 = cy + maxR * Math.sin(a);
          const lx = cx + (maxR + 58) * Math.cos(a);
          const ly = cy + (maxR + 42) * Math.sin(a) + 8;
          return (
            <g key={i}>
              <line x1={cx} y1={cy} x2={x2} y2={y2} stroke="rgba(120,158,220,0.25)" strokeWidth="2" />
              <text x={lx} y={ly} textAnchor="middle" fill={THEME.white} fontSize="25" fontWeight="800">{lbl}</text>
            </g>
          );
        })}
        <g transform={`rotate(${sweep} ${cx} ${cy})`}>
          <line x1={cx} y1={cy} x2={cx} y2={cy - maxR} stroke="rgba(79,209,197,0.45)" strokeWidth="4" />
        </g>
        {pMy > 0.02 ? <polygon points={polyPts(myVals, pMy)} fill="rgba(242,153,74,0.24)" stroke={THEME.coral} strokeWidth="5" /> : null}
        {pYu > 0.02 ? <polygon points={polyPts(yu7Vals, pYu)} fill="rgba(217,255,77,0.22)" stroke={THEME.lime} strokeWidth="5" /> : null}
      </svg>

      <div style={{position: 'absolute', bottom: 26, width: '100%', display: 'flex', justifyContent: 'center', gap: 48, fontSize: 26, fontWeight: 900}}>
        <span style={{color: THEME.coral, opacity: pMy}}>● Model Y（电耗 · 口碑 · 提车稳）</span>
        <span style={{color: THEME.lime, opacity: pYu}}>● 小米 YU7（空间 · 800V · 座舱）</span>
      </div>
    </div>
  );
};

// 10. market_shift (Scene 9): Commercial-review pattern-break insight stage (replaces car-buying test-drive tree!)
const MarketShiftStage = ({stage}) => {
  const frame = useCurrentFrame();
  const c = stage.cuesSec || [0.55, 3.55, 7.25, 9.1];
  const sTop = useCueSpring(c[0], SPRING_SNAPPY);
  const sMid = useCueSpring(c[1], SPRING_SNAPPY);
  const sClash = useCueSpring(c[2], SPRING_SMOOTH);
  const sNext = useCueSpring(c[3], SPRING_SNAPPY);
  const dash = (frame * 7) % 44;

  return (
    <div style={{position: 'relative', width: '100%', height: '100%', padding: '90px 42px 34px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', alignItems: 'center'}}>
      <StagePill text={stage.pill} color={THEME.lime} />

      {/* Beat 1: Core commercial thesis */}
      <div style={{width: '92%', borderRadius: 20, backgroundColor: 'rgba(13, 25, 50, 0.94)', border: `2px solid ${THEME.coral}`, padding: '18px 26px', textAlign: 'center', fontSize: 29, fontWeight: 900, color: THEME.white, opacity: sTop, transform: `translateY(${interpolate(sTop, [0, 1], [24, 0])}px)`}}>
        Model Y 并非输给堆料 · 而是遭遇<span style={{color: THEME.lime}}>同等声量 + 精准刀法</span>
      </div>

      {/* Beat 2: Three razor blades converging */}
      <div style={{display: 'flex', gap: 18, width: '96%', opacity: sMid, transform: `scale(${interpolate(sMid, [0, 1], [0.9, 1])})`}}>
        {[
          {t: '错位定价', s: '中大型打中型价', col: THEME.lime},
          {t: '短板变标配', s: '800V + 激光雷达', col: THEME.cyan},
          {t: '本土生态', s: '天际屏 + 澎湃OS', col: THEME.coral},
        ].map((b, i) => (
          <div key={i} style={{flex: 1, borderRadius: 18, backgroundColor: 'rgba(12, 24, 48, 0.9)', border: `2px solid ${b.col}`, padding: '14px 12px', textAlign: 'center'}}>
            <div style={{fontSize: 26, fontWeight: 900, color: b.col}}>{b.t}</div>
            <div style={{fontSize: 20, fontWeight: 700, color: THEME.muted, marginTop: 6}}>{b.s}</div>
          </div>
        ))}
      </div>

      {/* Animated convergence flow line */}
      <svg width="860" height="54" viewBox="0 0 860 54" style={{opacity: sClash}}>
        <line x1="150" y1="0" x2="430" y2="48" stroke={THEME.lime} strokeWidth="4" strokeDasharray="12 10" strokeDashoffset={-dash} />
        <line x1="430" y1="0" x2="430" y2="48" stroke={THEME.cyan} strokeWidth="4" strokeDasharray="12 10" strokeDashoffset={-dash} />
        <line x1="710" y1="0" x2="430" y2="48" stroke={THEME.coral} strokeWidth="4" strokeDasharray="12 10" strokeDashoffset={-dash} />
      </svg>

      {/* Beat 3 & 4: Throne clash + Next target question */}
      <div style={{width: '96%', borderRadius: 24, background: 'linear-gradient(135deg, rgba(22, 46, 78, 0.94) 0%, rgba(12, 22, 46, 0.96) 100%)', border: `2.5px solid ${THEME.lime}`, padding: '20px 28px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', opacity: sClash, transform: `translateY(${interpolate(sClash, [0, 1], [30, 0])}px)`}}>
        <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', width: 280}}>
          <Img src={staticFile('assets/modely_side.png')} style={{width: 240, height: 'auto'}} />
          <div style={{fontSize: 23, fontWeight: 800, color: THEME.coral, marginTop: 6}}>昔日一家独大标杆</div>
        </div>
        <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10}}>
          <div style={{fontSize: 42, fontWeight: 900, color: THEME.lime}}>VS</div>
          <div style={{backgroundColor: 'rgba(217,255,77,0.16)', border: `1.5px solid ${THEME.lime}`, color: THEME.lime, fontSize: 22, fontWeight: 900, padding: '6px 18px', borderRadius: 999, opacity: sNext}}>
            下一位是谁？
          </div>
        </div>
        <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', width: 280}}>
          <Img src={staticFile('assets/yu7_hero_3q.png')} style={{width: 260, height: 'auto'}} />
          <div style={{fontSize: 23, fontWeight: 800, color: THEME.lime, marginTop: 6}}>中国品牌正面破局</div>
        </div>
      </div>
    </div>
  );
};

export const StageWidget = ({stage}) => {
  if (!stage) return null;
  switch (stage.type) {
    case 'market_cliff':
      return <MarketCliffStage stage={stage} />;
    case 'trend_curve':
      return <TrendCurveStage stage={stage} />;
    case 'strategy_tri':
      return <StrategyTriStage stage={stage} />;
    case 'dual_size':
      return <DualSizeStage stage={stage} />;
    case 'car_hud':
      return <CarHudStage stage={stage} />;
    case 'battery_800v':
      return <Battery800vStage stage={stage} />;
    case 'charge_dials':
      return <ChargeDialsStage stage={stage} />;
    case 'cockpit_showcase':
      return <CockpitShowcaseStage stage={stage} />;
    case 'hex_radar':
      return <HexRadarStage stage={stage} />;
    case 'market_shift':
      return <MarketShiftStage stage={stage} />;
    default:
      return <CarHudStage stage={stage} />;
  }
};
