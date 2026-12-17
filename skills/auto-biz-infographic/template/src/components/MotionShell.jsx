import React from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {THEME} from '../theme';

function calcSize(text, base, maxUnits = 15.0) {
  if (!text) return base;
  let u = 0;
  for (const ch of text) {
    u += /[\u4e00-\u9fff\uff00-\uffef]/.test(ch) ? 1.0 : 0.56;
  }
  if (u <= maxUnits) return base;
  return Math.max(36, Math.floor((base * maxUnits) / u));
}

export const MotionShell = ({
  scene,
  subtitle,
  config,
  durationInFrames,
  children,
}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();

  // Smooth spring camera entrance (different per scene so cuts feel kinetic, never repetitive)
  const enter = spring({
    frame,
    fps,
    config: {damping: 18, stiffness: 145, mass: 0.8},
  });
  const exitFrames = 10;
  const exitP =
    durationInFrames > 24
      ? interpolate(frame, [durationInFrames - exitFrames, durationInFrames], [1, 0], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        })
      : 1;

  const tr = scene.transition || 'direct';
  let camTransform = 'none';
  if (tr === 'whip_left') {
    const tx = interpolate(enter, [0, 1], [120, 0]);
    camTransform = `translateX(${tx}px)`;
  } else if (tr === 'whip_right') {
    const tx = interpolate(enter, [0, 1], [-120, 0]);
    camTransform = `translateX(${tx}px)`;
  } else if (tr === 'slide_up') {
    const ty = interpolate(enter, [0, 1], [85, 0]);
    camTransform = `translateY(${ty}px)`;
  } else if (tr === 'zoom_in') {
    const sc = interpolate(enter, [0, 1], [1.05, 1]);
    camTransform = `scale(${sc})`;
  }
  const shellOpacity = tr === 'direct' ? 1 : Math.min(1, enter * 1.4) * exitP;

  const headP = spring({frame: Math.max(0, frame - 2), fps, config: {damping: 17, stiffness: 165, mass: 0.7}});
  const titleMode = scene.titleMode || 'editorial';
  const f1 = calcSize(scene.title1, titleMode === 'compact' ? 50 : 58, 15.5);
  const f2 = calcSize(scene.title2, 60, 15.0);

  return (
    <AbsoluteFill
      style={{
        fontFamily: THEME.fontFamily,
        color: THEME.white,
        opacity: shellOpacity,
      }}
    >
      {/* Full-Bleed Camera Layer (NO PPT BOX!) */}
      <AbsoluteFill style={{transform: camTransform}}>
        {children}
      </AbsoluteFill>

      {/* Sleek Safe-Zone Top Bar (y=118..168, clears 112px platform overlay) */}
      <div
        style={{
          position: 'absolute',
          top: 118,
          left: 52,
          right: 52,
          height: 50,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          zIndex: 30,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            backgroundColor: 'rgba(8, 16, 36, 0.72)',
            border: `1.5px solid rgba(217, 255, 77, 0.55)`,
            borderRadius: 999,
            padding: '7px 22px 7px 14px',
            backdropFilter: 'blur(8px)',
          }}
        >
          <span
            style={{
              width: 12,
              height: 12,
              borderRadius: '50%',
              backgroundColor: THEME.lime,
              boxShadow: `0 0 12px ${THEME.lime}`,
            }}
          />
          <span style={{fontSize: 25, fontWeight: 800, color: THEME.lime, letterSpacing: 0.6}}>
            {scene.badge}
          </span>
        </div>

        {config?.showBrand && config?.brandName ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              backgroundColor: 'rgba(8, 16, 36, 0.72)',
              border: '1.5px solid rgba(130, 170, 235, 0.42)',
              color: THEME.white,
              fontSize: 24,
              fontWeight: 800,
              padding: '7px 22px',
              borderRadius: 999,
              letterSpacing: 0.8,
            }}
          >
            {config.brandName}
          </div>
        ) : null}
      </div>

      {/* Adaptive Kinetic Chapter Header */}
      {titleMode !== 'none' ? (
        <div
          style={{
            position: 'absolute',
            top: 190,
            left: 52,
            right: 52,
            zIndex: 28,
            transform: `translateY(${interpolate(headP, [0, 1], [24, 0])}px)`,
            opacity: headP,
          }}
        >
          <div style={{display: 'flex', alignItems: 'stretch', gap: 18}}>
            <div
              style={{
                width: 7,
                borderRadius: 999,
                background: `linear-gradient(180deg, ${THEME.lime} 0%, ${THEME.cyan} 100%)`,
                boxShadow: `0 0 16px ${THEME.limeGlow}`,
                flexShrink: 0,
              }}
            />
            <div style={{display: 'flex', flexDirection: 'column', gap: 6}}>
              <div
                style={{
                  fontSize: f1,
                  fontWeight: 900,
                  lineHeight: 1.15,
                  color: THEME.white,
                  textShadow: '0 4px 20px rgba(0,0,0,0.75)',
                }}
              >
                {scene.title1}
              </div>
              {scene.title2 && titleMode !== 'compact' ? (
                <div
                  style={{
                    fontSize: f2,
                    fontWeight: 900,
                    lineHeight: 1.16,
                    color: THEME.lime,
                    textShadow: '0 4px 22px rgba(0,0,0,0.8)',
                  }}
                >
                  {scene.title2}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* Floating Single-Line Cinema Caption */}
      {subtitle ? (
        <div
          style={{
            position: 'absolute',
            top: 1682,
            left: 44,
            right: 44,
            display: 'flex',
            justifyContent: 'center',
            zIndex: 35,
          }}
        >
          <div
            style={{
              backgroundColor: 'rgba(5, 10, 24, 0.82)',
              border: '1px solid rgba(155, 192, 245, 0.24)',
              borderRadius: 16,
              padding: '13px 32px',
              fontSize: 38,
              fontWeight: 800,
              color: '#F8FAFC',
              letterSpacing: 0.6,
              textAlign: 'center',
              whiteSpace: 'nowrap',
              boxShadow: '0 10px 28px rgba(0,0,0,0.55)',
            }}
          >
            {subtitle}
          </div>
        </div>
      ) : null}

      {/* Single AI Notice on First AI Scene (bottom-right, clean & compliant) */}
      {scene.showAi ? (
        <div
          style={{
            position: 'absolute',
            right: 64,
            bottom: 92,
            fontSize: 21,
            fontWeight: 600,
            color: 'rgba(255, 255, 255, 0.52)',
            zIndex: 35,
          }}
        >
          画面为AI示意
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
