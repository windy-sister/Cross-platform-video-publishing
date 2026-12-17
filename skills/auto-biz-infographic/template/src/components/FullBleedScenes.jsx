import React from 'react';
import {AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {SPRING_SMOOTH, SPRING_SNAPPY, THEME} from '../theme';

// Cue-driven spring + brief highlight flash on spoken beat
function useBeat(sec, config = SPRING_SNAPPY) {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const startF = Math.max(0, Math.round((sec || 0) * fps));
  const local = frame - startF;
  if (local < 0) return {s: 0, flash: 0, local};
  const s = spring({frame: local, fps, config});
  const flash = interpolate(local, [0, 8, 32], [0, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return {s, flash, local};
}

// Background watermark intentionally omitted to keep tech-business gradient clean
const Watermark = () => null;

// Sleek floating glass stat pill (replaces chunky PPT bottom boxes)
const FloatStat = ({value, label, accent = 'lime', appearSec}) => {
  const {s, flash, local} = useBeat(appearSec, SPRING_SNAPPY);
  const col = accent === 'lime' ? THEME.lime : accent === 'coral' ? THEME.coral : THEME.cyan;
  const glow =
    accent === 'lime'
      ? 'rgba(217,255,77,0.45)'
      : accent === 'coral'
      ? 'rgba(242,153,74,0.42)'
      : 'rgba(79,209,197,0.42)';

  // Count-up numbers cleanly on spoken beat
  const {fps} = useVideoConfig();
  let shown = value;
  const m = String(value).match(/^([^\d.-]*)([\d.]+)(.*)$/);
  if (m && local >= 0) {
    const [, pre, numStr, suf] = m;
    const dec = numStr.includes('.') ? numStr.split('.')[1].length : 0;
    const cp = spring({frame: local, fps, config: {damping: 20, stiffness: 115, mass: 0.9}});
    const val = parseFloat(numStr) * cp;
    shown = `${pre}${dec > 0 ? val.toFixed(dec) : Math.round(val)}${suf}`;
  }

  return (
    <div
      style={{
        flex: 1,
        borderRadius: 20,
        background: 'linear-gradient(180deg, rgba(16, 30, 60, 0.86) 0%, rgba(8, 16, 36, 0.92) 100%)',
        border: `1.5px solid ${col}`,
        boxShadow: `0 12px 30px rgba(0,0,0,0.4), 0 0 ${Math.round(34 * flash)}px ${glow}`,
        padding: '20px 14px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 6,
        transform: `translateY(${interpolate(s, [0, 1], [38, 0])}px) scale(${interpolate(s, [0, 1], [0.88, 1])})`,
        opacity: s,
      }}
    >
      <div style={{fontSize: 44, fontWeight: 900, color: col, lineHeight: 1.05}}>{shown}</div>
      <div style={{fontSize: 22, fontWeight: 700, color: THEME.muted, textAlign: 'center'}}>{label}</div>
    </div>
  );
};

// ============================================================================
// SCENE 0: Full-Bleed Split Clash (Model Y Dominance vs Challengers Cliff Drop)
// ============================================================================
const Scene0MarketCliff = ({scene}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const c = scene.cuesSec || [0.18, 2.2, 4.45, 4.95];
  const topBeat = useBeat(c[0], SPRING_SMOOTH);
  const botBeat = useBeat(c[1], SPRING_SMOOTH);
  const b1 = useBeat(c[2], SPRING_SNAPPY);
  const b2 = useBeat(c[3], SPRING_SNAPPY);
  const dropStart = Math.round(c[1] * fps);
  const dropP = interpolate(frame, [dropStart + 4, dropStart + 64], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

  return (
    <AbsoluteFill>
      <Watermark text="TOP 1" top={430} size={250} />

      {/* Top Half: Full-width Model Y Dominance Showcase */}
      <div
        style={{
          position: 'absolute',
          top: 370,
          left: 52,
          right: 52,
          height: 455,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          opacity: topBeat.s,
          transform: `translateY(${interpolate(topBeat.s, [0, 1], [30, 0])}px)`,
        }}
      >
        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between'}}>
          <div>
            <div style={{fontSize: 26, fontWeight: 800, color: THEME.coral, letterSpacing: 1}}>GLOBAL EV BENCHMARK</div>
            <div style={{fontSize: 46, fontWeight: 900, color: THEME.white, marginTop: 4}}>特斯拉 Model Y · 多年霸榜</div>
          </div>
          <div style={{backgroundColor: 'rgba(242,153,74,0.16)', border: `1.5px solid ${THEME.coral}`, color: THEME.coral, fontSize: 26, fontWeight: 900, padding: '8px 22px', borderRadius: 999}}>
            纯电 SUV 销冠
          </div>
        </div>

        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative'}}>
          <Img
            src={staticFile('assets/modely_side.png')}
            style={{
              width: 680,
              height: 'auto',
              transform: `translateX(${interpolate(topBeat.s, [0, 1], [-120, 0])}px)`,
              filter: 'drop-shadow(0 24px 26px rgba(0,0,0,0.72))',
            }}
          />
        </div>

        <div style={{display: 'flex', alignItems: 'center', gap: 18}}>
          <span style={{fontSize: 24, fontWeight: 800, color: THEME.muted, whiteSpace: 'nowrap'}}>市场统治力</span>
          <div style={{flex: 1, height: 22, borderRadius: 999, backgroundColor: 'rgba(28,46,84,0.7)', overflow: 'hidden', padding: 3}}>
            <div style={{width: `${Math.round(94 * topBeat.s)}%`, height: '100%', borderRadius: 999, background: `linear-gradient(90deg, ${THEME.coral}, #FFD08A)`}} />
          </div>
          <span style={{fontSize: 28, fontWeight: 900, color: THEME.coral}}>TOP 1</span>
        </div>
      </div>

      {/* Glowing Divider Beam */}
      <div
        style={{
          position: 'absolute',
          top: 868,
          left: 52,
          right: 52,
          height: 2,
          background: `linear-gradient(90deg, transparent, ${THEME.coral}, ${THEME.red}, transparent)`,
          opacity: botBeat.s,
        }}
      />

      {/* Bottom Half: Full-Width Challengers Cliff-Drop Curve + Editorial Stamps */}
      <div
        style={{
          position: 'absolute',
          top: 900,
          left: 52,
          right: 52,
          height: 700,
          opacity: botBeat.s,
          transform: `translateY(${interpolate(botBeat.s, [0, 1], [34, 0])}px)`,
        }}
      >
        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between'}}>
          <div style={{fontSize: 38, fontWeight: 900, color: THEME.red}}>多数挑战者 · 上市 3 个月断崖回落</div>
          <div style={{fontSize: 24, fontWeight: 800, color: THEME.muted}}>销量走势示意</div>
        </div>

        <svg width="976" height="440" viewBox="0 0 976 440" style={{marginTop: 18}}>
          {[80, 180, 280, 380].map((y, i) => (
            <line key={i} x1="20" y1={y} x2="956" y2={y} stroke="rgba(120,158,220,0.14)" strokeWidth="2" />
          ))}
          <path
            d="M 45 130 C 165 55, 290 85, 430 220 C 570 350, 740 370, 930 390"
            fill="none"
            stroke="rgba(255,107,87,0.22)"
            strokeWidth="24"
            strokeLinecap="round"
            strokeDasharray="1080"
            strokeDashoffset={1080 * (1 - dropP)}
          />
          <path
            d="M 45 130 C 165 55, 290 85, 430 220 C 570 350, 740 370, 930 390"
            fill="none"
            stroke={THEME.red}
            strokeWidth="9"
            strokeLinecap="round"
            strokeDasharray="1080"
            strokeDashoffset={1080 * (1 - dropP)}
          />
          {dropP > 0.85 ? <circle cx="930" cy="390" r="13" fill={THEME.white} stroke={THEME.red} strokeWidth="6" /> : null}
          <text x="45" y="428" fill={THEME.muted} fontSize="24" fontWeight="700">首月冲高</text>
          <text x="455" y="428" fill={THEME.red} fontSize="26" fontWeight="900" textAnchor="middle">3 个月后断崖掉量</text>
          <text x="930" y="428" fill={THEME.muted} fontSize="24" fontWeight="700" textAnchor="end">半年后</text>
        </svg>

        {/* Kinetic Stamps landing on "谁打谁翻车" */}
        <div style={{position: 'absolute', right: 32, top: 108, backgroundColor: 'rgba(255, 76, 60, 0.22)', border: `2px solid ${THEME.red}`, color: THEME.white, fontSize: 32, fontWeight: 900, padding: '12px 28px', borderRadius: 16, transform: `rotate(-3deg) scale(${interpolate(b1.s, [0, 1], [1.4, 1])})`, opacity: b1.s, boxShadow: `0 0 ${Math.round(30 * b1.flash)}px rgba(255,107,87,0.6)`}}>
          “谁打谁翻车”
        </div>
        <div style={{position: 'absolute', left: 56, top: 345, backgroundColor: 'rgba(242, 153, 74, 0.18)', border: `2px solid ${THEME.coral}`, color: THEME.coral, fontSize: 28, fontWeight: 900, padding: '10px 24px', borderRadius: 16, transform: `rotate(2deg) scale(${interpolate(b2.s, [0, 1], [1.3, 1])})`, opacity: b2.s}}>
          “纯堆料也难撼动”
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ============================================================================
// SCENE 1: Full-Bleed Kinetic Slam (25.35万 -> 3分钟破20万 -> 1小时28.9万)
// ============================================================================
const Scene1TrendSlam = ({scene}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();
  const c = scene.cuesSec || [0.15, 3.0, 5.4];
  const f1 = Math.round(c[0] * fps);
  const f2 = Math.round(c[1] * fps);
  const f3 = Math.round(c[2] * fps);

  const p =
    frame < f2
      ? interpolate(frame, [f1, f1 + 36], [0, 0.22], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})
      : frame < f3
      ? interpolate(frame, [f2, f2 + 38], [0.22, 0.58], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})
      : interpolate(frame, [f3, f3 + 42], [0.58, 1.0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

  const n20 = useBeat(c[1] + 0.15, SPRING_SNAPPY);
  const n28 = useBeat(c[2] + 0.2, SPRING_SNAPPY);
  const pathLen = 1120;
  const dPath = 'M 40 1160 C 260 1130, 420 980, 560 790 C 710 590, 860 520, 1020 465';
  const carX = interpolate(p, [0, 0.55, 1], [100, 520, 855]);
  const carY = interpolate(p, [0, 0.55, 1], [1100, 770, 475]);
  const pulseR = 20 + (frame % 42) * 1.2;
  const pulseOp = Math.max(0, 1 - (frame % 42) / 42);

  const bigNum =
    p < 0.25
      ? `${(25.35 * (p / 0.22)).toFixed(2)}万`
      : p < 0.62
      ? `${(20.0 * ((p - 0.22) / 0.36)).toFixed(1)}万`
      : `${(20.0 + 8.9 * ((p - 0.58) / 0.42)).toFixed(1)}万`;
  const bigCap = p < 0.25 ? '首发标准版起售价' : p < 0.62 ? '上市 3 分钟大定突破' : '上市 1 小时大定冲顶';
  const slamScale = p < 0.25 ? 1 : p < 0.62 ? interpolate(n20.s, [0, 1], [1.28, 1]) : interpolate(n28.s, [0, 1], [1.32, 1]);

  return (
    <AbsoluteFill>
      <Watermark text="28.9W" top={520} size={230} />

      {/* Giant Kinetic Hero Counter */}
      <div style={{position: 'absolute', left: 56, top: 385, zIndex: 10}}>
        <div style={{fontSize: 30, fontWeight: 800, color: THEME.muted, letterSpacing: 1}}>{bigCap}</div>
        <div
          style={{
            fontSize: 148,
            fontWeight: 900,
            color: THEME.lime,
            lineHeight: 1.0,
            marginTop: 8,
            transformOrigin: 'left center',
            transform: `scale(${slamScale})`,
            textShadow: `0 0 48px ${THEME.limeGlow}`,
          }}
        >
          {bigNum}
        </div>
      </div>

      {/* Edge-to-Edge Full-Width Surge Curve */}
      <svg width="1080" height="1920" style={{position: 'absolute', inset: 0, pointerEvents: 'none'}}>
        {[580, 780, 980, 1180].map((y, i) => (
          <line key={i} x1="40" y1={y} x2="1040" y2={y} stroke="rgba(120,158,220,0.12)" strokeWidth="2" />
        ))}
        <path d={dPath} fill="none" stroke={THEME.lime} strokeOpacity="0.24" strokeWidth="32" strokeLinecap="round" strokeDasharray={pathLen} strokeDashoffset={pathLen * (1 - p)} />
        <path d={dPath} fill="none" stroke={THEME.lime} strokeWidth="11" strokeLinecap="round" strokeDasharray={pathLen} strokeDashoffset={pathLen * (1 - p)} />
        {n20.s > 0.02 ? (
          <g opacity={n20.s}>
            <circle cx="560" cy="790" r={pulseR} fill="none" stroke={THEME.coral} strokeOpacity={pulseOp * 0.75} strokeWidth="4" />
            <circle cx="560" cy="790" r="16" fill={THEME.coral} stroke={THEME.white} strokeWidth="4" />
            <text x="560" y="866" textAnchor="middle" fill={THEME.coral} fontSize="30" fontWeight="900">3分钟破20万</text>
          </g>
        ) : null}
        {n28.s > 0.02 ? <circle cx="1020" cy="465" r="18" fill={THEME.white} stroke={THEME.lime} strokeWidth="6" opacity={n28.s} /> : null}
      </svg>

      {/* YU7 Riding the Surge */}
      <div style={{position: 'absolute', left: carX - 165, top: carY - 76, transform: 'rotate(-20deg)'}}>
        <Img src={staticFile('assets/yu7_side.png')} style={{width: 340, height: 'auto', filter: 'drop-shadow(0 22px 24px rgba(0,0,0,0.72))'}} />
      </div>

      {/* Cue-Synced Floating Glass Stat Row (pop in 1 -> 2 -> 3 on exact spoken beat!) */}
      <div style={{position: 'absolute', top: 1320, left: 48, right: 48, display: 'flex', gap: 20}}>
        <FloatStat value="25.35万" label="首发标准版起售价" accent="cyan" appearSec={c[0]} />
        <FloatStat value="20万+" label="3分钟大定突破" accent="coral" appearSec={c[1]} />
        <FloatStat value="28.9万" label="1小时大定冲顶" accent="lime" appearSec={c[2]} />
      </div>
    </AbsoluteFill>
  );
};

// ============================================================================
// SCENE 2: Full-Bleed Orbital Strategy Blueprint (No Price War -> 3 Moves)
// ============================================================================
const Scene2StrategyOrbit = ({scene}) => {
  const frame = useCurrentFrame();
  const c = scene.cuesSec || [1.45, 2.1, 2.75];
  const rot = (frame * 0.55) % 360;
  const rot2 = (-frame * 0.35) % 360;
  const carIn = useBeat(0.05, SPRING_SMOOTH);
  const b1 = useBeat(c[0], SPRING_SNAPPY);
  const b2 = useBeat(c[1], SPRING_SNAPPY);
  const b3 = useBeat(c[2], SPRING_SNAPPY);
  const cards = [
    {num: '01', title: '越级体量打中型价', sub: '3米轴距 · 反便宜1万元', col: THEME.lime, beat: b1},
    {num: '02', title: '短板做成全系标配', sub: '800V 碳化硅 + 激光雷达', col: THEME.cyan, beat: b2},
    {num: '03', title: '专治毛坯极简痛点', sub: '1.1m 天际屏 + 澎湃OS', col: THEME.coral, beat: b3},
  ];

  return (
    <AbsoluteFill>
      <Watermark text="3 MOVES" top={440} size={200} />

      <svg width="1080" height="1920" style={{position: 'absolute', inset: 0, pointerEvents: 'none'}}>
        <g transform={`rotate(${rot} 540 730)`}>
          <circle cx="540" cy="730" r="320" fill="none" stroke="rgba(217,255,77,0.22)" strokeWidth="3" strokeDasharray="30 20" />
        </g>
        <g transform={`rotate(${rot2} 540 730)`}>
          <circle cx="540" cy="730" r="245" fill="none" stroke="rgba(79,209,197,0.22)" strokeWidth="2" strokeDasharray="14 14" />
        </g>
      </svg>

      {/* Oversized Hero YU7 Centerpiece */}
      <div
        style={{
          position: 'absolute',
          left: '50%',
          top: 730,
          transform: `translate(-50%, -50%) scale(${interpolate(carIn.s, [0, 1], [0.82, 1])})`,
          opacity: carIn.s,
        }}
      >
        <Img src={staticFile('assets/yu7_hero_3q.png')} style={{width: 720, height: 'auto', filter: 'drop-shadow(0 30px 34px rgba(0,0,0,0.78))'}} />
      </div>

      {/* 3 Sequential Sleek Strategy Strips */}
      <div style={{position: 'absolute', top: 1090, left: 52, right: 52, display: 'flex', flexDirection: 'column', gap: 22}}>
        {cards.map((nd, idx) => (
          <div
            key={idx}
            style={{
              borderRadius: 22,
              background: 'linear-gradient(90deg, rgba(16, 32, 64, 0.92) 0%, rgba(10, 19, 40, 0.88) 100%)',
              border: `2px solid ${nd.col}`,
              padding: '22px 28px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              transform: `translateX(${interpolate(nd.beat.s, [0, 1], [idx % 2 === 0 ? -90 : 90, 0])}px)`,
              opacity: nd.beat.s,
              boxShadow: `0 12px 30px rgba(0,0,0,0.45), 0 0 ${Math.round(30 * nd.beat.flash)}px rgba(217,255,77,0.35)`,
            }}
          >
            <div style={{display: 'flex', alignItems: 'center', gap: 22}}>
              <div style={{width: 66, height: 66, borderRadius: 16, backgroundColor: nd.col, color: THEME.ink, fontSize: 32, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
                {nd.num}
              </div>
              <div>
                <div style={{fontSize: 34, fontWeight: 900, color: THEME.white}}>{nd.title}</div>
                <div style={{fontSize: 24, fontWeight: 700, color: nd.col, marginTop: 4}}>{nd.sub}</div>
              </div>
            </div>
            <div style={{fontSize: 32, fontWeight: 900, color: nd.col, opacity: 0.7}}>→</div>
          </div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

// ============================================================================
// SCENE 3: Full-Width Architectural Size & Price Clash (Model Y vs YU7)
// ============================================================================
const Scene3DualSize = ({scene}) => {
  const c = scene.cuesSec || [0.25, 6.75, 9.25, 10.65];
  const sTop = useBeat(c[0], SPRING_SMOOTH);
  const sBot = useBeat(c[1], SPRING_SMOOTH);
  const p1 = useBeat(c[1] + 0.15, SPRING_SNAPPY);
  const p2 = useBeat(c[3], SPRING_SNAPPY);

  return (
    <AbsoluteFill>
      <Watermark text="3000mm" top={690} size={210} />

      {/* Top Car: Model Y */}
      <div style={{position: 'absolute', top: 380, left: 52, right: 52, opacity: sTop.s, transform: `translateX(${interpolate(sTop.s, [0, 1], [-120, 0])}px)`}}>
        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline'}}>
          <span style={{fontSize: 38, fontWeight: 900, color: THEME.coral}}>特斯拉 Model Y</span>
          <span style={{fontSize: 32, fontWeight: 900, color: THEME.white}}>轴距 2890 mm · 26.35万起</span>
        </div>
        <div style={{display: 'flex', justifyContent: 'center', marginTop: 8}}>
          <Img src={staticFile('assets/modely_side.png')} style={{width: 640, height: 'auto', filter: 'drop-shadow(0 18px 20px rgba(0,0,0,0.68))'}} />
        </div>
        <div style={{height: 4, width: '68%', margin: '0 auto', backgroundColor: THEME.coral, borderRadius: 999, opacity: 0.7}} />
      </div>

      {/* Center Delta Clash Badges */}
      <div style={{position: 'absolute', top: 760, left: 52, right: 52, display: 'flex', justifyContent: 'center', gap: 28}}>
        <div style={{backgroundColor: THEME.lime, color: THEME.ink, fontSize: 30, fontWeight: 900, padding: '10px 30px', borderRadius: 999, transform: `scale(${interpolate(p1.s, [0, 1], [0.7, 1])})`, opacity: p1.s, boxShadow: `0 0 28px ${THEME.limeGlow}`}}>
          轴距越级 +110 mm
        </div>
        <div style={{backgroundColor: THEME.cyan, color: THEME.ink, fontSize: 30, fontWeight: 900, padding: '10px 30px', borderRadius: 999, transform: `scale(${interpolate(p2.s, [0, 1], [0.7, 1])})`, opacity: p2.s}}>
          起售价反低 1 万元
        </div>
      </div>

      {/* Bottom Car: Larger Xiaomi YU7 */}
      <div style={{position: 'absolute', top: 865, left: 52, right: 52, opacity: sBot.s, transform: `translateX(${interpolate(sBot.s, [0, 1], [120, 0])}px)`}}>
        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline'}}>
          <span style={{fontSize: 42, fontWeight: 900, color: THEME.lime}}>小米 YU7（中大型轿跑 SUV）</span>
          <span style={{fontSize: 34, fontWeight: 900, color: THEME.lime}}>25.35万起</span>
        </div>
        <div style={{display: 'flex', justifyContent: 'center', marginTop: 6}}>
          <Img src={staticFile('assets/yu7_side.png')} style={{width: 790, height: 'auto', filter: 'drop-shadow(0 24px 26px rgba(0,0,0,0.75))'}} />
        </div>
        <div style={{height: 6, width: '82%', margin: '0 auto', background: `linear-gradient(90deg, ${THEME.cyan}, ${THEME.lime})`, borderRadius: 999, boxShadow: `0 0 22px ${THEME.limeGlow}`}} />
      </div>

      {/* Cue-Synced Stat Pills */}
      <div style={{position: 'absolute', top: 1350, left: 48, right: 48, display: 'flex', gap: 20}}>
        <FloatStat value="3000mm" label="越级大轴距" accent="cyan" appearSec={c[1]} />
        <FloatStat value="4999mm" label="近五米轿跑车长" accent="lime" appearSec={c[2]} />
        <FloatStat value="-1万元" label="起售价更低门槛" accent="coral" appearSec={c[3]} />
      </div>
    </AbsoluteFill>
  );
};

// ============================================================================
// SCENE 4: Edge-to-Edge Rolling Highway & Hero 3/4 HUD Cruise
// ============================================================================
const Scene4CarHud = ({scene}) => {
  const frame = useCurrentFrame();
  const c = scene.cuesSec || [0.7, 1.8, 3.1];
  const enter = useBeat(0, SPRING_SMOOTH);
  const h1 = useBeat(c[0], SPRING_SNAPPY);
  const h2 = useBeat(c[1], SPRING_SNAPPY);
  const h3 = useBeat(c[2], SPRING_SNAPPY);
  const dashOffset = (frame * 14) % 120;
  const floatY = Math.sin(frame * 0.08) * 6;

  return (
    <AbsoluteFill>
      <Watermark text="YU7" top={410} size={310} />

      <svg width="1080" height="1920" style={{position: 'absolute', inset: 0, pointerEvents: 'none'}}>
        {[0, 1, 2, 3, 4].map((k) => {
          const sx = 1120 - ((frame * (18 + k * 4) + k * 210) % 1360);
          return <line key={k} x1={sx} y1={480 + k * 95} x2={sx + 165} y2={480 + k * 95} stroke="rgba(217,255,77,0.24)" strokeWidth="3.5" strokeLinecap="round" />;
        })}
        {/* Full-bleed dark asphalt highway band */}
        <rect x="0" y="965" width="1080" height="270" fill="rgba(7, 14, 30, 0.9)" />
        <line x1="0" y1="965" x2="1080" y2="965" stroke="rgba(79,209,197,0.35)" strokeWidth="2" />
        <line x1={-dashOffset} y1="1100" x2={1220 - dashOffset} y2="1100" stroke={THEME.lime} strokeWidth="9" strokeDasharray="64 56" strokeLinecap="round" />

        {/* Telemetry HUD Leader Lines */}
        <g opacity={h3.s}>
          <polyline points="520,620 620,495 820,495" fill="none" stroke={THEME.lime} strokeWidth="3.5" />
          <circle cx="520" cy="620" r="8" fill={THEME.lime} />
        </g>
        <g opacity={h2.s}>
          <polyline points="355,830 245,945 95,945" fill="none" stroke={THEME.cyan} strokeWidth="3.5" />
          <circle cx="355" cy="830" r="8" fill={THEME.cyan} />
        </g>
        <g opacity={h1.s}>
          <polyline points="750,860 835,950 990,950" fill="none" stroke={THEME.coral} strokeWidth="3.5" />
          <circle cx="750" cy="860" r="8" fill={THEME.coral} />
        </g>
      </svg>

      {/* Oversized Hero YU7 3/4 */}
      <div style={{position: 'absolute', left: '50%', top: 530 + floatY, transform: `translateX(calc(-50% + ${interpolate(enter.s, [0, 1], [-260, 0])}px))`}}>
        <Img src={staticFile('assets/yu7_hero_3q.png')} style={{width: 860, height: 'auto', filter: 'drop-shadow(0 36px 32px rgba(0,0,0,0.78))'}} />
      </div>

      {/* 3 Sequential HUD Badges */}
      <div style={{position: 'absolute', right: 48, top: 446, backgroundColor: 'rgba(8,18,38,0.92)', border: `2px solid ${THEME.lime}`, color: THEME.lime, fontSize: 26, fontWeight: 900, padding: '10px 22px', borderRadius: 14, opacity: h3.s, transform: `scale(${interpolate(h3.s, [0, 1], [0.85, 1])})`}}>
        车顶激光雷达标配
      </div>
      <div style={{position: 'absolute', left: 48, top: 896, backgroundColor: 'rgba(8,18,38,0.92)', border: `2px solid ${THEME.cyan}`, color: THEME.cyan, fontSize: 26, fontWeight: 900, padding: '10px 22px', borderRadius: 14, opacity: h2.s, transform: `scale(${interpolate(h2.s, [0, 1], [0.85, 1])})`}}>
        水滴大灯 + 低趴宽体
      </div>
      <div style={{position: 'absolute', right: 48, top: 900, backgroundColor: 'rgba(8,18,38,0.92)', border: `2px solid ${THEME.coral}`, color: THEME.coral, fontSize: 26, fontWeight: 900, padding: '10px 22px', borderRadius: 14, opacity: h1.s, transform: `scale(${interpolate(h1.s, [0, 1], [0.85, 1])})`}}>
        4999mm 轿跑比例
      </div>

      {/* Punchline Ribbon landing on "第一眼气场就占了便宜" */}
      <div
        style={{
          position: 'absolute',
          top: 1320,
          left: 52,
          right: 52,
          borderRadius: 26,
          background: `linear-gradient(135deg, ${THEME.lime} 0%, #B4E828 100%)`,
          color: THEME.ink,
          padding: '32px 36px',
          textAlign: 'center',
          transform: `translateY(${interpolate(h3.s, [0, 1], [40, 0])}px) scale(${interpolate(h3.s, [0, 1], [0.92, 1])})`,
          opacity: h3.s,
          boxShadow: `0 18px 46px ${THEME.limeGlow}`,
        }}
      >
        <div style={{fontSize: 44, fontWeight: 900}}>花中型车的钱，开出中大型的气场</div>
        <div style={{fontSize: 26, fontWeight: 700, opacity: 0.85, marginTop: 10}}>空间更大 · 姿态更运动 · 第一眼形成降维反差</div>
      </div>
    </AbsoluteFill>
  );
};

// ============================================================================
// SCENE 5: Full-Width 400V vs 800V SiC High-Voltage Power Showdown
// ============================================================================
const Scene5Battery800v = ({scene}) => {
  const frame = useCurrentFrame();
  const c = scene.cuesSec || [0.3, 8.75, 11.55, 14.5];
  const s400 = useBeat(c[0], SPRING_SMOOTH);
  const s800 = useBeat(c[1], SPRING_SNAPPY);
  const s835 = useBeat(c[3], SPRING_SMOOTH);
  const dashFast = (frame * 16) % 64;
  const dashSlow = (frame * 4) % 64;

  return (
    <AbsoluteFill>
      <Watermark text="800V" top={500} size={270} />

      {/* Upper Asymmetric Showdown */}
      <div style={{position: 'absolute', top: 390, left: 52, right: 52, display: 'flex', flexDirection: 'column', gap: 28}}>
        {/* Rival 400V Compact Bar */}
        <div style={{borderRadius: 24, backgroundColor: 'rgba(14, 24, 48, 0.85)', border: `2px solid ${THEME.coral}`, padding: '28px 34px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', opacity: s400.s, transform: `translateX(${interpolate(s400.s, [0, 1], [-80, 0])}px)`}}>
          <div>
            <div style={{fontSize: 28, fontWeight: 800, color: THEME.coral}}>对手常规架构</div>
            <div style={{fontSize: 74, fontWeight: 900, color: THEME.white, lineHeight: 1.05}}>400V</div>
            <div style={{fontSize: 25, fontWeight: 700, color: THEME.muted, marginTop: 6}}>60–78 度小电池</div>
          </div>
          <svg width="420" height="60">
            <line x1="12" y1="30" x2="408" y2="30" stroke="rgba(242,153,74,0.22)" strokeWidth="18" strokeLinecap="round" />
            <line x1="12" y1="30" x2="408" y2="30" stroke={THEME.coral} strokeWidth="7" strokeDasharray="20 44" strokeDashoffset={-dashSlow} strokeLinecap="round" />
          </svg>
        </div>

        {/* YU7 800V SiC Hero Powerhouse */}
        <div style={{borderRadius: 28, background: 'linear-gradient(135deg, rgba(24, 54, 88, 0.94), rgba(10, 22, 46, 0.96))', border: `2.5px solid ${THEME.lime}`, padding: '32px 34px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', opacity: s800.s, transform: `scale(${interpolate(s800.s, [0, 1], [0.9, 1])})`, boxShadow: `0 0 ${Math.round(44 * (0.45 + s800.flash * 0.55))}px rgba(217,255,77,0.32)`}}>
          <div>
            <div style={{fontSize: 30, fontWeight: 900, color: THEME.lime}}>小米 YU7 全系标配</div>
            <div style={{fontSize: 88, fontWeight: 900, color: THEME.lime, lineHeight: 1.02}}>800V</div>
            <div style={{fontSize: 26, fontWeight: 800, color: THEME.white, marginTop: 8}}>碳化硅平台 · 激光雷达 · 近百度大电池</div>
          </div>
          <svg width="360" height="72">
            <line x1="12" y1="36" x2="348" y2="36" stroke="rgba(217,255,77,0.26)" strokeWidth="22" strokeLinecap="round" />
            <line x1="12" y1="36" x2="348" y2="36" stroke={THEME.lime} strokeWidth="10" strokeDasharray="32 32" strokeDashoffset={-dashFast} strokeLinecap="round" />
          </svg>
        </div>

        {/* Full-Width 835 km CLTC Surge Gauge */}
        <div style={{borderRadius: 24, backgroundColor: 'rgba(10, 20, 42, 0.88)', border: `1.5px solid ${THEME.cyan}`, padding: '26px 32px', display: 'flex', flexDirection: 'column', gap: 16, opacity: s835.s, transform: `translateY(${interpolate(s835.s, [0, 1], [30, 0])}px)`}}>
          <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'baseline'}}>
            <span style={{fontSize: 30, fontWeight: 800, color: THEME.white}}>CLTC 最高纯电续航</span>
            <span style={{fontSize: 64, fontWeight: 900, color: THEME.lime}}>{Math.round(835 * s835.s)} km</span>
          </div>
          <div style={{width: '100%', height: 38, borderRadius: 999, backgroundColor: '#16284C', overflow: 'hidden', padding: 5}}>
            <div style={{width: `${Math.max(8, Math.round(96 * s835.s))}%`, height: '100%', borderRadius: 999, background: `linear-gradient(90deg, ${THEME.cyan}, ${THEME.lime})`, boxShadow: `0 0 26px ${THEME.limeGlow}`}} />
          </div>
        </div>
      </div>

      {/* Cue-Synced Stat Pills */}
      <div style={{position: 'absolute', top: 1340, left: 48, right: 48, display: 'flex', gap: 20}}>
        <FloatStat value="800V" label="全系碳化硅平台" accent="lime" appearSec={c[1]} />
        <FloatStat value="101.7度" label="最大电池容量" accent="cyan" appearSec={c[2]} />
        <FloatStat value="835km" label="CLTC最高续航" accent="coral" appearSec={c[3]} />
      </div>
    </AbsoluteFill>
  );
};

// ============================================================================
// SCENE 6: Borderless Dual 5.2C Supercharging Gauges
// ============================================================================
const Scene6ChargeDials = ({scene}) => {
  const c = scene.cuesSec || [0.15, 1.35, 3.2];
  const d1 = useBeat(c[0], SPRING_SMOOTH);
  const d2 = useBeat(c[1], SPRING_SMOOTH);
  const bot = useBeat(c[2], SPRING_SNAPPY);
  const r = 165;
  const circ = 2 * Math.PI * r;
  const dials = [
    {title: '常规 400V 快充', val: '~28', unit: '分钟', frac: 0.42, col: THEME.coral, sub: '10% → 80% 补能', beat: d1},
    {title: 'YU7 5.2C 超充', val: '~12', unit: '分钟', frac: 0.90, col: THEME.lime, sub: '10% → 80% 最快', beat: d2},
  ];

  return (
    <AbsoluteFill>
      <Watermark text="5.2C" top={520} size={280} />

      <div style={{position: 'absolute', top: 470, left: 44, right: 44, display: 'flex', justifyContent: 'space-around', alignItems: 'center'}}>
        {dials.map((g, idx) => (
          <div key={idx} style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18, opacity: g.beat.s, transform: `scale(${interpolate(g.beat.s, [0, 1], [0.84, 1])})`}}>
            <div style={{fontSize: 32, fontWeight: 900, color: g.col}}>{g.title}</div>
            <div style={{position: 'relative', width: 380, height: 380, display: 'flex', alignItems: 'center', justifyContent: 'center'}}>
              <svg width="380" height="380" viewBox="0 0 380 380" style={{transform: 'rotate(-90deg)'}}>
                <circle cx="190" cy="190" r={r} fill="rgba(8,16,36,0.68)" stroke="#1C3158" strokeWidth="22" />
                <circle cx="190" cy="190" r={r} fill="none" stroke={g.col} strokeWidth="22" strokeLinecap="round" strokeDasharray={circ} strokeDashoffset={circ * (1 - g.frac * g.beat.s)} />
              </svg>
              <div style={{position: 'absolute', display: 'flex', flexDirection: 'column', alignItems: 'center'}}>
                <div style={{fontSize: 94, fontWeight: 900, color: g.col, lineHeight: 1}}>{g.val}</div>
                <div style={{fontSize: 30, fontWeight: 800, color: THEME.white, marginTop: 10}}>{g.unit}</div>
              </div>
            </div>
            <div style={{fontSize: 26, fontWeight: 700, color: THEME.muted}}>{g.sub}</div>
          </div>
        ))}
      </div>

      {/* Progressive Floating Conclusion Cards */}
      <div style={{position: 'absolute', top: 1120, left: 52, right: 52, display: 'flex', flexDirection: 'column', gap: 24}}>
        <div style={{borderRadius: 24, background: `linear-gradient(135deg, ${THEME.lime} 0%, #B4E828 100%)`, color: THEME.ink, padding: '28px 34px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: d2.s, transform: `translateY(${interpolate(d2.s, [0, 1], [36, 0])}px)`, boxShadow: `0 14px 36px ${THEME.limeGlow}`}}>
          <div style={{fontSize: 38, fontWeight: 900}}>5.2C 高压超充</div>
          <div style={{fontSize: 28, fontWeight: 800}}>喝杯咖啡的时间直接满血出发</div>
        </div>
        <div style={{borderRadius: 24, backgroundColor: 'rgba(12, 24, 48, 0.9)', border: `2px solid ${THEME.cyan}`, padding: '28px 34px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: bot.s, transform: `translateY(${interpolate(bot.s, [0, 1], [36, 0])}px)`}}>
          <div style={{fontSize: 36, fontWeight: 900, color: THEME.cyan}}>直接打消纯电家庭续航焦虑</div>
          <div style={{fontSize: 26, fontWeight: 700, color: THEME.muted}}>长途更省心</div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ============================================================================
// SCENE 7: True Edge-to-Edge Cinema Cockpit (NO Box, NO Vertical Cursor!)
// ============================================================================
const Scene7CinemaCockpit = ({scene}) => {
  const frame = useCurrentFrame();
  const c = scene.cuesSec || [3.6, 7.4, 10.3, 11.55];
  const zoom = 1.0 + 0.08 * interpolate(frame, [0, 520], [0, 1], {extrapolateRight: 'clamp'});
  const painBeat = useBeat(c[0], SPRING_SNAPPY);
  const hud1 = useBeat(c[1], SPRING_SNAPPY);
  const hud2 = useBeat(c[2], SPRING_SNAPPY);
  const hud3 = useBeat(c[3], SPRING_SNAPPY);
  const shimmerX = interpolate(frame % 180, [0, 140], [-240, 1100], {extrapolateRight: 'clamp'});

  return (
    <AbsoluteFill>
      {/* Edge-to-Edge Full-Width Cockpit Cinema Window (alpha-masked into tech-business gradient) */}
      <div
        style={{
          position: 'absolute',
          top: 320,
          left: 0,
          right: 0,
          height: 920,
          overflow: 'hidden',
          WebkitMaskImage: 'linear-gradient(180deg, transparent 0%, black 16%, black 80%, transparent 100%)',
          maskImage: 'linear-gradient(180deg, transparent 0%, black 16%, black 80%, transparent 100%)',
        }}
      >
        <Img src={staticFile('assets/yu7_cockpit.jpg')} style={{width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${zoom})`}} />

        {/* Subtle horizontal horizon glow strictly along the 1.1m windshield display (ZERO vertical bar!) */}
        {hud1.s > 0.1 ? (
          <div style={{position: 'absolute', left: 36, right: 36, top: 372, height: 6, borderRadius: 999, overflow: 'hidden', opacity: 0.72 * hud1.s}}>
            <div style={{position: 'absolute', left: shimmerX, top: 0, width: 260, height: 6, background: `linear-gradient(90deg, transparent, ${THEME.lime}, transparent)`}} />
          </div>
        ) : null}
      </div>

      {/* 3 Cue-Synced Floating HUD Pills (outside mask so 100% crisp & opaque!) */}
      <div style={{position: 'absolute', top: 1135, left: 48, right: 48, display: 'flex', gap: 18}}>
        {[
          {txt: '1.1m 小米天际屏', b: hud1, lime: true},
          {txt: '视线无需低头', b: hud2, lime: false},
          {txt: '澎湃OS 人车家生态', b: hud3, lime: false},
        ].map((it, idx) => (
          <div
            key={idx}
            style={{
              flex: 1,
              backgroundColor: it.lime ? THEME.lime : 'rgba(8, 18, 42, 0.92)',
              color: it.lime ? THEME.ink : THEME.white,
              border: `2px solid ${it.lime ? THEME.lime : THEME.cyan}`,
              borderRadius: 16,
              padding: '15px 12px',
              textAlign: 'center',
              fontSize: 25,
              fontWeight: 900,
              transform: `translateY(${interpolate(it.b.s, [0, 1], [34, 0])}px)`,
              opacity: it.b.s,
              boxShadow: it.lime ? `0 8px 24px ${THEME.limeGlow}` : '0 8px 22px rgba(0,0,0,0.45)',
            }}
          >
            {it.txt}
          </div>
        ))}
      </div>

      {/* Bottom Pain -> Solution Progressive Duel Cards */}
      <div style={{position: 'absolute', top: 1290, left: 48, right: 48, display: 'flex', gap: 22}}>
        <div style={{flex: 1, borderRadius: 24, backgroundColor: 'rgba(14, 24, 48, 0.92)', border: `2px solid ${THEME.coral}`, padding: '26px 24px', textAlign: 'center', opacity: painBeat.s, transform: `translateY(${interpolate(painBeat.s, [0, 1], [36, 0])}px)`}}>
          <div style={{fontSize: 34, fontWeight: 900, color: THEME.coral}}>直击毛坯极简痛点</div>
          <div style={{fontSize: 24, fontWeight: 700, color: THEME.muted, marginTop: 10}}>告别无仪表盘与内饰过素</div>
        </div>
        <div style={{flex: 1, borderRadius: 24, background: `linear-gradient(135deg, ${THEME.lime} 0%, #B4E828 100%)`, color: THEME.ink, padding: '26px 24px', textAlign: 'center', opacity: hud1.s, transform: `translateY(${interpolate(hud1.s, [0, 1], [36, 0])}px)`, boxShadow: `0 12px 34px ${THEME.limeGlow}`}}>
          <div style={{fontSize: 34, fontWeight: 900}}>天际屏 + 澎湃OS</div>
          <div style={{fontSize: 24, fontWeight: 700, opacity: 0.85, marginTop: 10}}>中国家庭顺手的智能终端</div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ============================================================================
// SCENE 8: Full-Width Holographic 6-Dimension Radar
// ============================================================================
const Scene8HexRadar = ({scene}) => {
  const frame = useCurrentFrame();
  const c = scene.cuesSec || [0.35, 4.4];
  const bMy = useBeat(c[0], SPRING_SMOOTH);
  const bYu = useBeat(c[1], SPRING_SMOOTH);
  const sweep = (frame * 2.0) % 360;
  const cx = 540;
  const cy = 795;
  const maxR = 295;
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
    <AbsoluteFill>
      <svg width="1080" height="1920" style={{position: 'absolute', inset: 0, pointerEvents: 'none'}}>
        {[0.33, 0.66, 1.0].map((f, idx) => {
          const pts = Array.from({length: 6})
            .map((_, i) => {
              const a = (Math.PI / 180) * (-90 + i * 60);
              return `${cx + maxR * f * Math.cos(a)},${cy + maxR * f * Math.sin(a)}`;
            })
            .join(' ');
          return <polygon key={idx} points={pts} fill="none" stroke="rgba(120,158,220,0.28)" strokeWidth="2.5" />;
        })}
        {dims.map((lbl, i) => {
          const a = (Math.PI / 180) * (-90 + i * 60);
          const x2 = cx + maxR * Math.cos(a);
          const y2 = cy + maxR * Math.sin(a);
          const lx = cx + (maxR + 72) * Math.cos(a);
          const ly = cy + (maxR + 50) * Math.sin(a) + 8;
          return (
            <g key={i}>
              <line x1={cx} y1={cy} x2={x2} y2={y2} stroke="rgba(120,158,220,0.22)" strokeWidth="2" />
              <text x={lx} y={ly} textAnchor="middle" fill={THEME.white} fontSize="28" fontWeight="900">{lbl}</text>
            </g>
          );
        })}
        <g transform={`rotate(${sweep} ${cx} ${cy})`}>
          <line x1={cx} y1={cy} x2={cx} y2={cy - maxR} stroke="rgba(79,209,197,0.45)" strokeWidth="4.5" />
        </g>
        {bMy.s > 0.02 ? <polygon points={polyPts(myVals, bMy.s)} fill="rgba(242,153,74,0.24)" stroke={THEME.coral} strokeWidth="6" /> : null}
        {bYu.s > 0.02 ? <polygon points={polyPts(yu7Vals, bYu.s)} fill="rgba(217,255,77,0.22)" stroke={THEME.lime} strokeWidth="6" /> : null}
      </svg>

      {/* Cue-Synced Side-by-Side Advantage Cards */}
      <div style={{position: 'absolute', top: 1265, left: 48, right: 48, display: 'flex', gap: 22}}>
        <div style={{flex: 1, borderRadius: 24, backgroundColor: 'rgba(14, 24, 48, 0.92)', border: `2px solid ${THEME.coral}`, padding: '26px 24px', textAlign: 'center', opacity: bMy.s, transform: `translateY(${interpolate(bMy.s, [0, 1], [36, 0])}px)`}}>
          <div style={{fontSize: 34, fontWeight: 900, color: THEME.coral}}>Model Y 硬核优势</div>
          <div style={{fontSize: 24, fontWeight: 700, color: THEME.muted, marginTop: 10}}>极低电耗 · 全球口碑 · 现车稳</div>
        </div>
        <div style={{flex: 1, borderRadius: 24, background: `linear-gradient(135deg, ${THEME.lime} 0%, #B4E828 100%)`, color: THEME.ink, padding: '26px 24px', textAlign: 'center', opacity: bYu.s, transform: `translateY(${interpolate(bYu.s, [0, 1], [36, 0])}px)`, boxShadow: `0 12px 34px ${THEME.limeGlow}`}}>
          <div style={{fontSize: 34, fontWeight: 900}}>小米 YU7 破局优势</div>
          <div style={{fontSize: 24, fontWeight: 700, opacity: 0.85, marginTop: 10}}>大空间 · 800V大电池 · 生态强</div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

// ============================================================================
// SCENE 9: Commercial-Pattern Finale (Plan A — Throne Clash + Discussion Hook)
// ============================================================================
const Scene9MarketShift = ({scene}) => {
  const frame = useCurrentFrame();
  const c = scene.cuesSec || [0.5, 3.5, 7.2, 9.0];
  const bTop = useBeat(c[0], SPRING_SNAPPY);
  const bMid = useBeat(c[1], SPRING_SNAPPY);
  const bClash = useBeat(c[2], SPRING_SMOOTH);
  const bHook = useBeat(c[3], SPRING_SNAPPY);
  const dash = (frame * 8) % 44;

  return (
    <AbsoluteFill>
      <Watermark text="NEW ERA" top={600} size={210} />

      <div style={{position: 'absolute', top: 390, left: 48, right: 48, display: 'flex', flexDirection: 'column', gap: 28, alignItems: 'center'}}>
        {/* Beat 1: Core Commercial Thesis */}
        <div style={{width: '100%', borderRadius: 22, backgroundColor: 'rgba(13, 25, 50, 0.92)', border: `2px solid ${THEME.coral}`, padding: '24px 28px', textAlign: 'center', fontSize: 34, fontWeight: 900, color: THEME.white, opacity: bTop.s, transform: `translateY(${interpolate(bTop.s, [0, 1], [28, 0])}px)`}}>
          Model Y 并非输给堆料 · 而是遭遇<span style={{color: THEME.lime}}>同等声量 + 精准刀法</span>
        </div>

        {/* Beat 2: Three Razor Blades */}
        <div style={{display: 'flex', gap: 20, width: '100%', opacity: bMid.s, transform: `scale(${interpolate(bMid.s, [0, 1], [0.9, 1])})`}}>
          {[
            {t: '错位定价', s: '中大型打中型价', col: THEME.lime},
            {t: '短板变标配', s: '800V + 激光雷达', col: THEME.cyan},
            {t: '本土生态', s: '天际屏 + 澎湃OS', col: THEME.coral},
          ].map((b, i) => (
            <div key={i} style={{flex: 1, borderRadius: 20, backgroundColor: 'rgba(10, 20, 42, 0.9)', border: `2px solid ${b.col}`, padding: '20px 14px', textAlign: 'center'}}>
              <div style={{fontSize: 30, fontWeight: 900, color: b.col}}>{b.t}</div>
              <div style={{fontSize: 22, fontWeight: 700, color: THEME.muted, marginTop: 8}}>{b.s}</div>
            </div>
          ))}
        </div>

        {/* Energy Convergence Lines */}
        <svg width="960" height="68" viewBox="0 0 960 68" style={{opacity: bClash.s}}>
          <line x1="160" y1="0" x2="480" y2="62" stroke={THEME.lime} strokeWidth="4.5" strokeDasharray="14 10" strokeDashoffset={-dash} />
          <line x1="480" y1="0" x2="480" y2="62" stroke={THEME.cyan} strokeWidth="4.5" strokeDasharray="14 10" strokeDashoffset={-dash} />
          <line x1="800" y1="0" x2="480" y2="62" stroke={THEME.coral} strokeWidth="4.5" strokeDasharray="14 10" strokeDashoffset={-dash} />
        </svg>

        {/* Beat 3: Full-Width Throne Clash */}
        <div style={{width: '100%', borderRadius: 28, background: 'linear-gradient(135deg, rgba(22, 46, 78, 0.92) 0%, rgba(10, 20, 42, 0.95) 100%)', border: `2.5px solid ${THEME.lime}`, padding: '26px 32px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', opacity: bClash.s, transform: `translateY(${interpolate(bClash.s, [0, 1], [36, 0])}px)`}}>
          <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', width: 320}}>
            <Img src={staticFile('assets/modely_side.png')} style={{width: 280, height: 'auto'}} />
            <div style={{fontSize: 25, fontWeight: 800, color: THEME.coral, marginTop: 8}}>昔日一家独大标杆</div>
          </div>
          <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12}}>
            <div style={{fontSize: 54, fontWeight: 900, color: THEME.lime}}>VS</div>
            <div style={{backgroundColor: 'rgba(217,255,77,0.16)', border: `1.5px solid ${THEME.lime}`, color: THEME.lime, fontSize: 24, fontWeight: 900, padding: '6px 20px', borderRadius: 999, opacity: bHook.s}}>
              下一位是谁？
            </div>
          </div>
          <div style={{display: 'flex', flexDirection: 'column', alignItems: 'center', width: 320}}>
            <Img src={staticFile('assets/yu7_hero_3q.png')} style={{width: 300, height: 'auto'}} />
            <div style={{fontSize: 25, fontWeight: 800, color: THEME.lime, marginTop: 8}}>中国品牌正面破局</div>
          </div>
        </div>

        {/* Beat 4: Interactive Discussion Hook */}
        <div style={{width: '100%', borderRadius: 26, background: `linear-gradient(135deg, ${THEME.lime} 0%, #B4E828 100%)`, color: THEME.ink, padding: '30px 36px', textAlign: 'center', opacity: bHook.s, transform: `scale(${interpolate(bHook.s, [0, 1], [0.9, 1])})`, boxShadow: `0 18px 46px ${THEME.limeGlow}`}}>
          <div style={{fontSize: 42, fontWeight: 900}}>下一位被撕开口子的行业标杆是谁？</div>
          <div style={{fontSize: 28, fontWeight: 800, opacity: 0.85, marginTop: 8}}>评论区聊聊你的看法 ↓</div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

export const FullBleedScene = ({scene}) => {
  switch (scene.stage?.type) {
    case 'market_cliff':
      return <Scene0MarketCliff scene={scene} />;
    case 'trend_curve':
      return <Scene1TrendSlam scene={scene} />;
    case 'strategy_tri':
      return <Scene2StrategyOrbit scene={scene} />;
    case 'dual_size':
      return <Scene3DualSize scene={scene} />;
    case 'car_hud':
      return <Scene4CarHud scene={scene} />;
    case 'battery_800v':
      return <Scene5Battery800v scene={scene} />;
    case 'charge_dials':
      return <Scene6ChargeDials scene={scene} />;
    case 'cockpit_showcase':
      return <Scene7CinemaCockpit scene={scene} />;
    case 'hex_radar':
      return <Scene8HexRadar scene={scene} />;
    case 'market_shift':
      return <Scene9MarketShift scene={scene} />;
    default:
      return <Scene4CarHud scene={scene} />;
  }
};
