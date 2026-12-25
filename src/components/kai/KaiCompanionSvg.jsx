import React, { useId } from 'react';
import './kaiAnimations.css';
import { DEFAULT_KAI_PREFERENCES, deriveKaiSvgPalette } from '../../utils/kaiPreferences';

/**
 * Approved KAI-01 visual SVG faithful to docs/hackathon/references/kai-01-reference.png:
 * metallic chassis, curved CRT display with scanlines & glass sheen,
 * glowing eyes, orange bezel rivets, KAI nameplate, antenna & side fins,
 * tapered hover thruster, and ground hover shadow ring.
 * Supports non-destructive color presets, independent color overrides, glow/shadow/blink toggles.
 * Pure local rendering — zero external API calls.
 */
export default function KaiCompanionSvg({
  expression = 'idle',
  eyeOffset = { x: 0, y: 0 },
  size = 76,
  reducedMotion = false,
  preferences = DEFAULT_KAI_PREFERENCES,
  dragTiltDeg = 0,
  isSettling = false,
  finPulse = false,
  majorMilestone = false,
  className = '',
}) {
  const uid = useId().replace(/:/g, '');
  const exp = String(expression || 'idle').toLowerCase();
  const prefs = preferences || DEFAULT_KAI_PREFERENCES;
  const pal = deriveKaiSvgPalette(prefs);

  const floatingEnabled = prefs.floatingAnimationEnabled !== false;
  const blinkingEnabled = prefs.blinkingEnabled !== false;
  const hoverShadowEnabled = prefs.hoverShadowEnabled !== false;
  const glowPct = Math.max(20, Math.min(100, Number(prefs.ledGlowIntensity) || 80));
  const glowDeviation = Number(((glowPct / 100) * 3.1).toFixed(2));
  const glowOpacity = Number((0.3 + (glowPct / 100) * 0.65).toFixed(2));

  const isListening = exp === 'recording' || exp === 'listening';
  const isThinking = exp === 'thinking' || exp === 'transcribing';
  const isSpeaking = exp === 'responding' || exp === 'speaking';
  const isCelebrate = exp === 'celebrate' || exp === 'celebrating' || exp === 'success';
  const isHappy = exp === 'happy';
  const isPlayful = exp === 'playful';
  const isRelaxed = exp === 'relaxed';
  const isEncouraging = exp === 'encouraging';
  const isFocus = exp === 'focus' || exp === 'focused';
  const isSleeping = exp === 'sleeping' || exp === 'sleepy' || exp === 'resting';
  const isError = exp === 'error';
  const isCurious = exp === 'curious';

  const clampedX = Math.max(-4, Math.min(4, Number(eyeOffset?.x) || 0));
  const clampedY = Math.max(-3, Math.min(3, Number(eyeOffset?.y) || 0));

  const bodyAnimClass =
    reducedMotion || !floatingEnabled
      ? ''
      : isSettling
        ? 'kai-body-settle'
        : isCelebrate
          ? 'kai-body-celebrate'
          : isPlayful
            ? 'kai-body-playful'
            : isError
              ? 'kai-body-error'
              : isSleeping
                ? 'kai-body-sleepy'
                : isFocus || isRelaxed
                  ? 'kai-body-focus'
                  : 'kai-body-idle';

  const finAnimLeft =
    reducedMotion || !floatingEnabled || isFocus || isSleeping
      ? ''
      : finPulse || isCelebrate || isPlayful
        ? 'kai-fin-left'
        : '';
  const finAnimRight =
    reducedMotion || !floatingEnabled || isFocus || isSleeping
      ? ''
      : finPulse || isCelebrate || isPlayful
        ? 'kai-fin-right'
        : '';
  const antennaPulseActive = !reducedMotion && (finPulse || isCelebrate || isListening);

  const baseHeadTilt = isCurious
    ? -3.5
    : isPlayful
      ? 4.2
      : isThinking
        ? 2.5
        : isListening
          ? -2
          : isEncouraging
            ? -2.5
            : isRelaxed
              ? 1.2
              : 0;
  const headTiltDeg = Math.max(-11, Math.min(11, baseHeadTilt + (Number(dragTiltDeg) || 0)));

  // Preserve soft coral warning tint on error; encouraging keeps soft warm green/amber
  const crtColor = isError ? '#FF9A7A' : pal.eyeBaseColor;
  const glowColor = isError ? '#F3701E' : pal.ledGlowColor;
  const antennaColor = isError
    ? '#FF8B66'
    : isListening || isCelebrate
      ? '#F3701E'
      : pal.antennaHalo;

  const shellGradId = `kaiShell_${uid}`;
  const lowerGradId = `kaiLower_${uid}`;
  const crtGradId = `kaiCrt_${uid}`;
  const scanGradId = `kaiScan_${uid}`;
  const glowFilterId = `kaiGlow_${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 160 156"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`select-none ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={shellGradId} x1="80" y1="24" x2="80" y2="108" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={pal.shellStops[0]} />
          <stop offset="48%" stopColor={pal.shellStops[1]} />
          <stop offset="100%" stopColor={pal.shellStops[2]} />
        </linearGradient>

        <linearGradient id={lowerGradId} x1="80" y1="100" x2="80" y2="132" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={pal.lowerStops[0]} />
          <stop offset="100%" stopColor={pal.lowerStops[1]} />
        </linearGradient>

        <linearGradient id={crtGradId} x1="80" y1="36" x2="80" y2="92" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0E1713" />
          <stop offset="100%" stopColor="#1B2621" />
        </linearGradient>

        <pattern id={scanGradId} width="4" height="4" patternUnits="userSpaceOnUse">
          <line x1="0" y1="1" x2="4" y2="1" stroke="#2D4237" strokeWidth="0.6" strokeOpacity="0.35" />
        </pattern>

        <filter id={glowFilterId} x="-40%" y="-40%" width="180%" height="180%">
          <feDropShadow dx="0" dy="0" stdDeviation={glowDeviation} floodColor={glowColor} floodOpacity={glowOpacity} />
        </filter>
      </defs>

      {/* Soft ground hover shadow ring (configurable in KAI Studio) */}
      {hoverShadowEnabled && (
        <g className={reducedMotion || !floatingEnabled ? '' : 'kai-shadow-pulse'}>
          <ellipse cx="80" cy="144" rx="28" ry="6.2" fill={pal.shadowRing} fillOpacity="0.72" />
          <ellipse
            cx="80"
            cy="144"
            rx="41"
            ry="8.5"
            stroke={pal.shadowStroke}
            strokeWidth="1.4"
            strokeDasharray="6 5"
            strokeOpacity="0.65"
          />
        </g>
      )}

      {/* Hovering body group */}
      <g
        className={bodyAnimClass}
        transform={`rotate(${headTiltDeg} 80 76)`}
        style={{ transition: reducedMotion ? 'none' : 'transform 220ms ease' }}
      >
        {/* Lower-body-matched side fins with gentle motion */}
        <path
          d="M25 68 C17 70, 15 84, 24 91 C29 94, 34 90, 35 84 Z"
          fill={pal.finFill}
          stroke={pal.finRim}
          strokeWidth="1.2"
          strokeOpacity="0.65"
          className={finAnimLeft}
        />
        <path
          d="M135 68 C143 70, 145 84, 136 91 C131 94, 126 90, 125 84 Z"
          fill={pal.finFill}
          stroke={pal.finRim}
          strokeWidth="1.2"
          strokeOpacity="0.65"
          className={finAnimRight}
        />

        {/* Lightweight local achievement sparkles (Celebrate only, hidden in reduced-motion) */}
        {isCelebrate && !reducedMotion && (
          <g>
            <circle cx="22" cy="34" r="2.4" fill="#F3701E" className="kai-spark" />
            <circle cx="138" cy="34" r="2.4" fill={pal.ledGlowColor} className="kai-spark" />
            <rect x="78" y="2" width="4" height="4" rx="1" fill="#F3701E" className="kai-spark" />
            {majorMilestone && (
              <>
                <circle cx="14" cy="54" r="2" fill={pal.eyeBaseColor} className="kai-spark" />
                <circle cx="146" cy="54" r="2" fill="#F3701E" className="kai-spark" />
                <circle cx="96" cy="8" r="2.2" fill={pal.ledGlowColor} className="kai-spark" />
              </>
            )}
          </g>
        )}

        {/* Lower chassis & thruster */}
        <path
          d="M46 101 L114 101 L107 119 C104 126, 94 129, 80 129 C66 129, 56 126, 53 119 Z"
          fill={`url(#${lowerGradId})`}
          stroke="#181A1D"
          strokeWidth="1.5"
        />
        {/* Curved seam line across lower chassis */}
        <path
          d="M57 118 Q80 125 103 118"
          stroke="#181A1D"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        {/* Thruster foot & LED emitter bar */}
        <ellipse cx="80" cy="129.5" rx="14" ry="2.2" fill="#C9BFA9" fillOpacity="0.7" />
        <rect x="70" y="133" width="20" height="2" rx="1" fill={pal.thrusterBar} fillOpacity="0.82" />

        {/* Top-left L-antenna & sensor beacon */}
        <g>
          <path d="M62 28 L62 17 C62 14.5, 63.5 13, 66 13 L77 13" stroke={pal.antennaBar} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
          <polygon points="64.5,24 72,24 64.5,16" fill="#181A1D" />
          <g className={antennaPulseActive ? 'kai-antenna-orb' : ''}>
            <circle cx="80" cy="13" r="6" fill="#181A1D" />
            <circle cx="80" cy="13" r="4.8" fill={pal.ledGlowColor} fillOpacity="0.85" />
            <circle cx="80" cy="13" r="2.7" fill={antennaColor} filter={`url(#${glowFilterId})`} />
          </g>
        </g>

        {/* Outer dark shell bezel */}
        <rect x="26" y="23" width="108" height="82" rx="28" fill="#181A1D" />

        {/* Main rounded metallic cream shell */}
        <rect x="29" y="26" width="102" height="76" rx="25" fill={`url(#${shellGradId})`} />

        {/* Top-left specular highlight arc on cream shell */}
        <path
          d="M36 48 C36 35, 44 29, 58 29 L86 29"
          stroke="#FFFFFF"
          strokeWidth="1.6"
          strokeOpacity="0.7"
          strokeLinecap="round"
        />

        {/* CRT grey outer frame & dark curved display */}
        <rect x="38" y="34" width="84" height="54" rx="18" fill="#3B4043" stroke="#181A1D" strokeWidth="1.2" />
        <rect x="40.5" y="36.5" width="79" height="49" rx="16" fill={`url(#${crtGradId})`} />
        <rect x="40.5" y="36.5" width="79" height="49" rx="16" fill={`url(#${scanGradId})`} />

        {/* Glass reflection highlight inside top of CRT */}
        <path
          d="M47 46 C49 40, 56 38.5, 76 38.5 C95 38.5, 108 39.5, 112 45"
          stroke="#FFFFFF"
          strokeWidth="1.1"
          strokeOpacity="0.18"
          strokeLinecap="round"
        />

        {/* Eyes + Mouth expression layer (responds to local kaiState & eyeOffset) */}
        <g
          transform={`translate(${isSleeping ? 0 : clampedX}, ${isSleeping ? 1 : clampedY})`}
          style={{ transition: reducedMotion ? 'none' : 'transform 140ms ease-out' }}
          filter={`url(#${glowFilterId})`}
        >
          {isSleeping ? (
            <>
              <path d="M56 58 Q63 62 70 58" stroke={crtColor} strokeWidth="3.2" strokeLinecap="round" />
              <path d="M90 58 Q97 62 104 58" stroke={crtColor} strokeWidth="3.2" strokeLinecap="round" />
              <circle cx="80" cy="69" r="2" fill={crtColor} fillOpacity="0.8" />
            </>
          ) : isCelebrate || isHappy ? (
            <>
              <path d="M55 60 Q63 50 71 60" stroke={crtColor} strokeWidth="3.6" strokeLinecap="round" />
              <path d="M89 60 Q97 50 105 60" stroke={crtColor} strokeWidth="3.6" strokeLinecap="round" />
              <path d="M74 68 Q80 73 86 68" stroke={crtColor} strokeWidth="2.8" strokeLinecap="round" />
            </>
          ) : isPlayful ? (
            <>
              <rect x="55.5" y="49" width="14" height="18" rx="5.5" fill={crtColor} />
              <path d="M90 59 Q97 52 104 59" stroke={crtColor} strokeWidth="3.4" strokeLinecap="round" />
              <path d="M74 68 Q80 72 86 68" stroke={crtColor} strokeWidth="2.6" strokeLinecap="round" />
            </>
          ) : isEncouraging ? (
            <>
              <path d="M55 59 Q63 54 70 59" stroke={crtColor} strokeWidth="3.2" strokeLinecap="round" />
              <path d="M90 59 Q97 54 105 59" stroke={crtColor} strokeWidth="3.2" strokeLinecap="round" />
              <path d="M75 69 Q80 72 85 69" stroke={crtColor} strokeWidth="2.4" strokeLinecap="round" />
            </>
          ) : isRelaxed ? (
            <>
              <rect x="56" y="53" width="13.5" height="12.5" rx="5" fill={crtColor} />
              <rect x="90.5" y="53" width="13.5" height="12.5" rx="5" fill={crtColor} />
              <path d="M76 70 Q80 72 84 70" stroke={crtColor} strokeWidth="2.4" strokeLinecap="round" />
            </>
          ) : isError ? (
            <>
              <rect x="55" y="51" width="14" height="14" rx="4" transform="rotate(-12 62 58)" fill={crtColor} />
              <rect x="91" y="51" width="14" height="14" rx="4" transform="rotate(12 98 58)" fill={crtColor} />
              <path d="M74 71 Q80 67 86 71" stroke={crtColor} strokeWidth="2.6" strokeLinecap="round" />
            </>
          ) : (
            <g className={reducedMotion || !blinkingEnabled || isFocus ? '' : 'kai-eyes-blink'}>
              <rect
                x={isThinking ? 57 : 55.5}
                y={isFocus ? 53 : 49}
                width={isListening || isCurious ? 15 : 14}
                height={isFocus ? 10 : isListening || isCurious ? 19 : 17.5}
                rx="5.5"
                fill={crtColor}
              />
              <rect
                x={isThinking ? 92 : 90.5}
                y={isFocus ? 53 : 49}
                width={isListening || isCurious ? 15 : 14}
                height={isFocus ? 10 : isListening || isCurious ? 19 : 17.5}
                rx="5.5"
                fill={crtColor}
              />
            </g>
          )}

          {/* Expressive pill mouth (standard moods) */}
          {!isSleeping &&
            !isCelebrate &&
            !isHappy &&
            !isPlayful &&
            !isEncouraging &&
            !isRelaxed &&
            !isError && (
              <rect
                x="76"
                y="69"
                width="8"
                height="3.2"
                rx="1.6"
                fill={crtColor}
                className={!reducedMotion && (isSpeaking || isListening) ? 'kai-mouth-talk' : ''}
              />
            )}
        </g>

        {/* Bottom bezel rivets & KAI vent wordmark */}
        <circle cx="43.5" cy="91.5" r="2.1" fill="#F3701E" />
        <circle cx="116.5" cy="91.5" r="2.1" fill="#F3701E" />
        <line x1="70" y1="90.5" x2="90" y2="90.5" stroke="#574E47" strokeWidth="1" strokeLinecap="round" />
        <text
          x="80"
          y="96.5"
          textAnchor="middle"
          fontSize="5.5"
          fontFamily="monospace"
          fontWeight="700"
          letterSpacing="3"
          fill={pal.ventInk}
        >
          KAI
        </text>
      </g>
    </svg>
  );
}
