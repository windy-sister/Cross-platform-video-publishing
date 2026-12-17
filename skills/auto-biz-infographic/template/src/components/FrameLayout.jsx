import React from 'react';
import {AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {SPRING_SNAPPY, THEME} from '../theme';

function calcTitleFontSize(text, baseSize, maxChars = 15) {
  if (!text) return baseSize;
  let units = 0;
  for (const ch of text) {
    units += /[\u4e00-\u9fff\uff00-\uffef]/.test(ch) ? 1.0 : 0.56;
  }
  if (units <= maxChars) return baseSize;
  return Math.max(36, Math.floor((baseSize * maxChars) / units));
}

export const FrameLayout = ({
  badge,
  title1,
  title2,
  subtitle,
  config,
  showAiOnThisScene = false,
  children,
  bottomSlot,
}) => {
  const frame = useCurrentFrame();
  const {fps} = useVideoConfig();

  const headProgress = spring({frame, fps, config: SPRING_SNAPPY});
  const titleY = interpolate(headProgress, [0, 1], [28, 0]);
  const titleOpacity = interpolate(frame, [0, 9], [0, 1], {extrapolateRight: 'clamp'});
  const stageScale = interpolate(
    spring({frame: Math.max(0, frame - 2), fps, config: {damping: 18, stiffness: 150, mass: 0.75}}),
    [0, 1],
    [0.955, 1]
  );

  // Subtle ambient spotlight drift for 60fps depth
  const glowX = 540 + Math.sin(frame * 0.025) * 140;
  const glowY = 660 + Math.cos(frame * 0.02) * 90;

  const f1 = calcTitleFontSize(title1, 58, 15.2);
  const f2 = calcTitleFontSize(title2, 60, 14.8);

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(circle at ${glowX}px ${glowY}px, rgba(46, 94, 168, 0.34) 0%, rgba(15, 28, 54, 0.96) 52%, #070E1F 100%)`,
        fontFamily: THEME.fontFamily,
        color: THEME.white,
        overflow: 'hidden',
      }}
    >
      {/* Fine tech blueprint grid + subtle vertical accent lines */}
      <svg width="1080" height="1920" style={{position: 'absolute', inset: 0, pointerEvents: 'none'}}>
        <defs>
          <pattern id="bizGridFine" width="48" height="48" patternUnits="userSpaceOnUse">
            <path d="M 48 0 L 0 0 0 48" fill="none" stroke="rgba(78, 122, 198, 0.13)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="1080" height="1920" fill="url(#bizGridFine)" />
        <line x1="52" y1="186" x2="1028" y2="186" stroke="rgba(217, 255, 77, 0.14)" strokeWidth="1.5" />
      </svg>

      {/* Top Bar (y=120..176, respects >=112px platform safe zone) */}
      <div
        style={{
          position: 'absolute',
          top: 120,
          left: 52,
          right: 52,
          height: 56,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div
          style={{
            backgroundColor: THEME.lime,
            color: THEME.ink,
            fontSize: 27,
            fontWeight: 900,
            padding: '8px 26px',
            borderRadius: 999,
            boxShadow: `0 8px 26px ${THEME.limeGlow}`,
            letterSpacing: 0.6,
          }}
        >
          {badge}
        </div>

        {config?.showBrand && config?.brandName ? (
          <div
            style={{
              backgroundColor: 'rgba(10, 20, 42, 0.85)',
              border: '1.5px solid rgba(112, 152, 224, 0.5)',
              color: THEME.white,
              fontSize: 25,
              fontWeight: 800,
              padding: '8px 26px',
              borderRadius: 999,
              boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.2)',
            }}
          >
            {config.brandName}
          </div>
        ) : null}
      </div>

      {/* Auto-fitting Dual-Line Impact Title */}
      <div
        style={{
          position: 'absolute',
          top: 202,
          left: 52,
          right: 52,
          transform: `translateY(${titleY}px)`,
          opacity: titleOpacity,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div
          style={{
            fontSize: f1,
            fontWeight: 900,
            color: THEME.white,
            lineHeight: 1.18,
            whiteSpace: 'nowrap',
            textShadow: '0 4px 18px rgba(0,0,0,0.45)',
          }}
        >
          {title1}
        </div>
        <div
          style={{
            fontSize: f2,
            fontWeight: 900,
            color: THEME.lime,
            lineHeight: 1.18,
            whiteSpace: 'nowrap',
            textShadow: '0 4px 24px rgba(217, 255, 77, 0.25)',
          }}
        >
          {title2}
        </div>
      </div>

      {/* Main High-Craft Glass Stage Container (y=386..1152) */}
      <div
        style={{
          position: 'absolute',
          top: 386,
          left: 52,
          width: 976,
          height: 766,
          borderRadius: 30,
          background: 'linear-gradient(180deg, rgba(20, 36, 70, 0.86) 0%, rgba(11, 20, 42, 0.92) 100%)',
          border: '2px solid rgba(92, 138, 218, 0.45)',
          boxShadow: '0 26px 64px rgba(0, 0, 0, 0.48), inset 0 1.5px 0 rgba(255, 255, 255, 0.22)',
          overflow: 'hidden',
          transform: `scale(${stageScale})`,
        }}
      >
        {children}
      </div>

      {/* Lower Conclusion Cards Area (y=1182..1505) */}
      <div
        style={{
          position: 'absolute',
          top: 1182,
          left: 52,
          width: 976,
          height: 320,
          display: 'flex',
          alignItems: 'center',
        }}
      >
        {bottomSlot}
      </div>

      {/* Single-Line Subtitle Pill */}
      {subtitle ? (
        <div
          style={{
            position: 'absolute',
            top: 1620,
            left: 52,
            right: 52,
            display: 'flex',
            justifyContent: 'center',
          }}
        >
          <div
            style={{
              backgroundColor: 'rgba(6, 12, 24, 0.92)',
              border: '1.5px solid rgba(217, 255, 77, 0.42)',
              borderRadius: 20,
              padding: '15px 34px',
              fontSize: 38,
              fontWeight: 800,
              color: THEME.white,
              maxWidth: 960,
              textAlign: 'center',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              boxShadow: '0 12px 32px rgba(0,0,0,0.52)',
            }}
          >
            {subtitle}
          </div>
        </div>
      ) : null}

      {/* Single AI Disclosure Tag (bottom-right, E2 compliant) */}
      {config?.showAiDisclosure && showAiOnThisScene ? (
        <div
          style={{
            position: 'absolute',
            right: 58,
            bottom: 72,
            fontSize: 21,
            fontWeight: 700,
            color: 'rgba(255, 255, 255, 0.52)',
          }}
        >
          {config.aiDisclosureText || '画面为AI示意'}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};
