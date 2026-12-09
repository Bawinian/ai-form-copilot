import React from 'react';

export type MascotMood = 'idle' | 'excited' | 'thinking' | 'celebrate' | 'reassure';

interface FormBuddyMascotProps {
  size?: number;
  mood?: MascotMood;
  className?: string;
}

/**
 * Playful, expressive inline SVG mascot ("FormBuddy") — zero external assets,
 * crisp at any size, pure GPU transform micro-expressions, works offline and in Android WebViews.
 */
export const FormBuddyMascot: React.FC<FormBuddyMascotProps> = ({
  size = 46,
  mood = 'idle',
  className,
}) => {
  const renderEyes = () => {
    if (mood === 'celebrate') {
      return (
        <>
          <path
            d="M15.5 24.5 Q19 20.5 22.5 24.5"
            stroke="#1E1B4B"
            strokeWidth="2.6"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M27.5 24.5 Q31 20.5 34.5 24.5"
            stroke="#1E1B4B"
            strokeWidth="2.6"
            strokeLinecap="round"
            fill="none"
          />
        </>
      );
    }

    if (mood === 'reassure') {
      return (
        <>
          <path
            d="M16 24.5 Q19 22 22 24.5"
            stroke="#1E1B4B"
            strokeWidth="2.4"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M28 24.5 Q31 22 34 24.5"
            stroke="#1E1B4B"
            strokeWidth="2.4"
            strokeLinecap="round"
            fill="none"
          />
        </>
      );
    }

    if (mood === 'thinking') {
      return (
        <>
          <circle cx="19" cy="23.5" r="3" fill="#1E1B4B" />
          <circle cx="31" cy="22.5" r="3" fill="#1E1B4B" />
          <circle cx="20.2" cy="22.2" r="1.1" fill="#FFFFFF" />
          <circle cx="32.2" cy="21.2" r="1.1" fill="#FFFFFF" />
        </>
      );
    }

    return (
      <g className="fb-mascot-eyes-blink">
        <circle cx="19" cy="24" r="3.2" fill="#1E1B4B" />
        <circle cx="31" cy="24" r="3.2" fill="#1E1B4B" />
        <circle cx="20.1" cy="22.8" r="1.15" fill="#FFFFFF" />
        <circle cx="32.1" cy="22.8" r="1.15" fill="#FFFFFF" />
      </g>
    );
  };

  const renderMouth = () => {
    if (mood === 'excited' || mood === 'celebrate') {
      return (
        <path
          d="M19 31.5 Q25 38 31 31.5"
          stroke="#1E1B4B"
          strokeWidth="2.6"
          strokeLinecap="round"
          fill="none"
        />
      );
    }
    if (mood === 'thinking') {
      return <circle cx="26.5" cy="33.5" r="2.1" fill="#1E1B4B" />;
    }
    if (mood === 'reassure') {
      return (
        <path
          d="M19.5 32.2 Q25 35.6 30.5 32.2"
          stroke="#065F46"
          strokeWidth="2.4"
          strokeLinecap="round"
          fill="none"
        />
      );
    }
    return (
      <path
        d="M20 32.5 Q25 36.2 30 32.5"
        stroke="#1E1B4B"
        strokeWidth="2.4"
        strokeLinecap="round"
        fill="none"
      />
    );
  };

  const shellColor = mood === 'reassure' ? '#10B981' : '#4F46E5';
  const faceBg = mood === 'reassure' ? '#ECFDF5' : '#EEF2FF';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 50 50"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`fb-mascot-svg mood-${mood} ${className || ''}`.trim()}
      aria-hidden="true"
    >
      {/* Spark antenna */}
      <path d="M25 2 L27.6 8.2 L22.4 8.2 Z" fill="#F59E0B" />
      {mood === 'celebrate' && (
        <g className="fb-mascot-sparkles">
          <circle cx="9" cy="8" r="2.2" fill="#10B981" />
          <circle cx="41" cy="8" r="2.2" fill="#F59E0B" />
          <circle cx="4" cy="18" r="1.5" fill="#6366F1" />
          <circle cx="46" cy="18" r="1.5" fill="#F472B6" />
        </g>
      )}
      {/* Outer shell */}
      <rect x="6" y="8" width="38" height="37" rx="16" fill={shellColor} />
      {/* Warm calm face screen */}
      <rect x="10.5" y="12.5" width="29" height="28" rx="11.5" fill={faceBg} />
      {/* Rosy cheeks */}
      <ellipse
        cx="14.5"
        cy="29"
        rx="2.6"
        ry="1.5"
        fill={mood === 'reassure' ? '#34D399' : '#F472B6'}
        opacity="0.55"
      />
      <ellipse
        cx="35.5"
        cy="29"
        rx="2.6"
        ry="1.5"
        fill={mood === 'reassure' ? '#34D399' : '#F472B6'}
        opacity="0.55"
      />
      {renderEyes()}
      {renderMouth()}
    </svg>
  );
};

// Backwards-compatible alias
export const FormFillaMascot = FormBuddyMascot;
