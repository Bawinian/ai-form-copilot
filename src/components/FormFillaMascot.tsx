import React from 'react';

export type MascotMood = 'idle' | 'excited' | 'thinking' | 'reassuring' | 'celebrate';
export type MascotVariant = 'full' | 'peep';

interface FormFillaMascotProps {
  size?: number;
  mood?: MascotMood;
  variant?: MascotVariant;
  animate?: boolean;
  className?: string;
}

const MOOD_ANIM_CLASS: Record<MascotMood, string> = {
  idle: 'mascot-anim-idle',
  excited: 'mascot-anim-idle',
  thinking: 'mascot-anim-thinking',
  reassuring: 'mascot-anim-reassuring',
  celebrate: 'mascot-anim-celebrate',
};

/**
 * Pip the FormBuddy Owl — frameless, transparent layered SVG mascot
 * with 60fps GPU-only blinking & moving eyes and true edge-peeping posture.
 */
export const FormFillaMascot: React.FC<FormFillaMascotProps> = ({
  size = 56,
  mood = 'idle',
  variant = 'full',
  animate = true,
  className,
}) => {
  const animClass = animate
    ? variant === 'peep'
      ? mood === 'celebrate'
        ? 'mascot-anim-celebrate'
        : 'mascot-anim-peep'
      : MOOD_ANIM_CLASS[mood]
    : '';

  const pupilAnimClass =
    !animate || mood === 'celebrate'
      ? ''
      : mood === 'thinking'
        ? 'owl-pupils-think'
        : variant === 'peep'
          ? 'owl-pupils-peep'
          : 'owl-pupils-look';

  const classes = ['duo-owl-svg', animClass, className].filter(Boolean).join(' ');

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={classes}
      aria-hidden="true"
    >
      {/* Celebratory / Excited Sparkles */}
      {(mood === 'celebrate' || mood === 'excited' || mood === 'idle') && (
        <g className={animate ? 'owl-sparkles' : undefined}>
          <path
            d="M17 28 L19.2 33.5 L24.5 35.5 L19.2 37.5 L17 43 L14.8 37.5 L9.5 35.5 L14.8 33.5 Z"
            fill="#F59E0B"
          />
          <circle cx="24" cy="21" r="2.6" fill="#FBBF24" />
          {mood === 'celebrate' && (
            <>
              <path
                d="M102 18 L104 23 L109 25 L104 27 L102 32 L100 27 L95 25 L100 23 Z"
                fill="#10B981"
              />
              <circle cx="94" cy="14" r="2.5" fill="#F59E0B" />
              <circle cx="14" cy="52" r="2.2" fill="#34D399" />
            </>
          )}
        </g>
      )}

      {/* Thinking floating dots */}
      {mood === 'thinking' && (
        <g className={animate ? 'owl-sparkles' : undefined}>
          <circle cx="20" cy="25" r="3" fill="#F59E0B" />
          <circle cx="13" cy="36" r="2" fill="#FBBF24" />
        </g>
      )}

      {/* Cute golden feet (shown in full variant) */}
      {variant === 'full' && (
        <g>
          <path
            d="M42 104 C38 109, 41 114, 46 112 C48 114, 53 113, 53 108 L52 102 Z"
            fill="#F59E0B"
            stroke="#B45309"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M78 104 C82 109, 79 114, 74 112 C72 114, 67 113, 67 108 L68 102 Z"
            fill="#F59E0B"
            stroke="#B45309"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
        </g>
      )}

      {/* Left Wing (waving / peeking / raised when celebrating) */}
      {mood === 'celebrate' ? (
        <path
          d="M32 62 C16 54, 10 38, 17 31 C24 25, 34 38, 37 50 Z"
          fill="#4F46E5"
          stroke="#312E81"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
      ) : (
        <path
          d="M32 62 C18 58, 14 48, 20 43 C26 39, 34 48, 36 56 Z"
          fill="#4F46E5"
          stroke="#312E81"
          strokeWidth="2.6"
          strokeLinejoin="round"
          className={animate ? 'owl-wing-wave' : undefined}
        />
      )}

      {/* Right Wing */}
      {mood === 'celebrate' ? (
        <path
          d="M88 62 C104 54, 110 38, 103 31 C96 25, 86 38, 83 50 Z"
          fill="#4F46E5"
          stroke="#312E81"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
      ) : (
        <path
          d="M89 64 C99 68, 103 82, 96 89 C91 93, 84 85, 85 74 Z"
          fill="#4F46E5"
          stroke="#312E81"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
      )}

      {/* Main Chubby Owl Body + Ear Tufts */}
      <path
        d="M36 27 C34 17, 42 18, 49 25 C55 22, 65 22, 71 25 C78 18, 86 17, 84 27 C93 36, 97 53, 95 72 C93 93, 79 106, 60 106 C41 106, 27 93, 25 72 C23 53, 27 36, 36 27 Z"
        fill="#544CEB"
        stroke="#312E81"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />

      {/* Soft top head sheen */}
      <ellipse cx="60" cy="30" rx="14" ry="4" fill="#818CF8" opacity="0.45" />

      {/* Warm Cream Belly */}
      <ellipse cx="60" cy="84" rx="22" ry="19" fill="#FAF9F6" />
      {/* Subtle belly feather tufts */}
      <path
        d="M50 78 Q53 81 56 78 M64 78 Q67 81 70 78 M57 86 Q60 89 63 86"
        stroke="#E2DDD3"
        strokeWidth="2.2"
        strokeLinecap="round"
        fill="none"
      />

      {/* Lavender Facial Disc */}
      <path
        d="M33 50 C33 36, 46 32, 60 41 C74 32, 87 36, 87 50 C87 63, 76 70, 60 68 C44 70, 33 63, 33 50 Z"
        fill="#C7D2FE"
      />

      {/* Rosy Cheeks */}
      <ellipse cx="38.5" cy="59.5" rx="4.5" ry="2.6" fill="#F472B6" opacity="0.6" />
      <ellipse cx="81.5" cy="59.5" rx="4.5" ry="2.6" fill="#F472B6" opacity="0.6" />

      {/* EXPRESSIVE CALM EYES WITH SOFT BLINK & GENTLE HORIZONTAL GAZE */}
      {mood === 'celebrate' ? (
        <g stroke="#1E1B4B" strokeWidth="3.4" strokeLinecap="round" fill="none">
          <path d="M40 52 Q47 43 54 52" />
          <path d="M66 52 Q73 43 80 52" />
        </g>
      ) : (
        <g className={animate ? 'owl-blink' : undefined}>
          {/* Left Sclera */}
          <circle cx="47" cy="50" r="9.6" fill="#FFFFFF" stroke="#312E81" strokeWidth="2.2" />
          {/* Right Sclera */}
          <circle cx="73" cy="50" r="9.6" fill="#FFFFFF" stroke="#312E81" strokeWidth="2.2" />

          {/* Big Warm Cute Pupils + Soft Catchlights */}
          <g className={pupilAnimClass}>
            <circle cx="47" cy="50.6" r="6.8" fill="#1E1B4B" />
            <circle cx="73" cy="50.6" r="6.8" fill="#1E1B4B" />
            <circle cx="49.2" cy="48.2" r="2.4" fill="#FFFFFF" />
            <circle cx="75.2" cy="48.2" r="2.4" fill="#FFFFFF" />
            <circle cx="44.8" cy="53" r="1.15" fill="#FFFFFF" opacity="0.8" />
            <circle cx="70.8" cy="53" r="1.15" fill="#FFFFFF" opacity="0.8" />
          </g>

          {/* Subtle relaxed upper eyelids so she looks warm & friendly, never wide-eyed */}
          <path
            d="M37.6 46.5 Q47 42.5 56.4 46.5"
            stroke="#312E81"
            strokeWidth="2.2"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d="M63.6 46.5 Q73 42.5 82.4 46.5"
            stroke="#312E81"
            strokeWidth="2.2"
            strokeLinecap="round"
            fill="none"
          />
        </g>
      )}

      {/* Golden-Amber Beak */}
      <path
        d="M55 57.5 Q60 54.5 65 57.5 Q64 65 60 66.5 Q56 65 55 57.5 Z"
        fill="#F59E0B"
        stroke="#B45309"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M56.5 59.5 Q60 62 63.5 59.5" stroke="#B45309" strokeWidth="1.5" strokeLinecap="round" fill="none" />

      {/* Tiny Emerald Heart Badge in Reassuring Mood */}
      {mood === 'reassuring' && (
        <path
          d="M60 95 C60 95 51 89.5 51 84.5 C51 81.8 53.2 80 55.5 80 C57.4 80 59 81.1 60 82.6 C61 81.1 62.6 80 64.5 80 C66.8 80 69 81.8 69 84.5 C69 89.5 60 95 60 95 Z"
          fill="#10B981"
          stroke="#047857"
          strokeWidth="1.6"
        />
      )}
    </svg>
  );
};

/**
 * Crisp friendly Owl glyph for the purple Owl AI Send button & top View Slider.
 */
export const OwlIcon: React.FC<{ size?: number; color?: string; eyeColor?: string }> = ({
  size = 18,
  color = 'currentColor',
  eyeColor = '#6D28D9',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path
      d="M4.8 5.8L7.9 8.5C9.1 7.9 10.5 7.5 12 7.5C13.5 7.5 14.9 7.9 16.1 8.5L19.2 5.8L18.5 10.9C19.6 12.1 20.2 13.7 20.2 15.5C20.2 19.4 16.7 22 12 22C7.3 22 3.8 19.4 3.8 15.5C3.8 13.7 4.4 12.1 5.5 10.9L4.8 5.8Z"
      fill={color}
    />
    <circle cx="9.1" cy="13.8" r="2.25" fill={eyeColor} />
    <circle cx="14.9" cy="13.8" r="2.25" fill={eyeColor} />
    <circle cx="9.6" cy="13.2" r="0.75" fill={color} />
    <circle cx="15.4" cy="13.2" r="0.75" fill={color} />
    <path d="M12 15.8L10.6 17.7H13.4L12 15.8Z" fill="#F59E0B" />
  </svg>
);
