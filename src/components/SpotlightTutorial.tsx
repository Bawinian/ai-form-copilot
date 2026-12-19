import React, { useEffect, useState } from 'react';
import { FormFillaMascot } from './FormFillaMascot';

export interface SpotlightStep {
  id: string;
  targetSelector: string;
  title: string;
  body: string;
  ctaLabel?: string;
  shape?: 'pill' | 'rect';
  padding?: number;
  onCtaClick?: () => void;
}

interface SpotlightTutorialProps {
  steps: SpotlightStep[];
  stepIndex: number;
  onNext: () => void;
  onFinish: () => void;
}

interface ViewportRect {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export const SpotlightTutorial: React.FC<SpotlightTutorialProps> = ({
  steps,
  stepIndex,
  onNext,
  onFinish,
}) => {
  const step = steps[stepIndex];
  const [rect, setRect] = useState<ViewportRect | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 380,
    h: typeof window !== 'undefined' ? window.innerHeight : 760,
  }));
  const [showSkip, setShowSkip] = useState(false);

  // Reveal "Skip tutorial" only after 5 seconds
  useEffect(() => {
    const timer = window.setTimeout(() => setShowSkip(true), 5000);
    return () => window.clearTimeout(timer);
  }, []);

  // Measure target element continuously while active so dropdowns/layout shifts stay locked
  useEffect(() => {
    if (!step) return;

    const measure = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      const el = document.querySelector<HTMLElement>(step.targetSelector);
      if (!el) {
        setRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) {
        setRect(null);
        return;
      }
      setRect({
        top: r.top,
        left: r.left,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
      });
    };

    measure();
    const interval = window.setInterval(measure, 180);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [step]);

  if (!step) return null;

  const isLast = stepIndex >= steps.length - 1;
  const vw = viewport.w;
  const vh = viewport.h;
  const pad = step.padding ?? 8;

  const hole = rect
    ? {
        top: Math.max(0, rect.top - pad),
        left: Math.max(0, rect.left - pad),
        right: Math.min(vw, rect.right + pad),
        bottom: Math.min(vh, rect.bottom + pad),
      }
    : null;

  const tooltipWidth = Math.min(286, vw - 24);
  const placeAbove = hole ? hole.bottom + 195 > vh && hole.top > 185 : false;
  const targetCenterX = hole ? hole.left + (hole.right - hole.left) / 2 : vw / 2;

  const tooltipLeft = hole
    ? Math.max(12, Math.min(targetCenterX - tooltipWidth / 2, vw - tooltipWidth - 12))
    : Math.max(12, (vw - tooltipWidth) / 2);

  const tooltipTop = hole
    ? placeAbove
      ? Math.max(12, hole.top - 168)
      : Math.min(vh - 180, hole.bottom + 36)
    : Math.max(12, vh / 2 - 86);

  // Curved SVG arrow geometry connecting tooltip edge -> cutout ring edge
  let arrowPath = '';
  let arrowHead = '';
  if (hole) {
    const startX = Math.max(
      tooltipLeft + 24,
      Math.min(targetCenterX + (targetCenterX > vw / 2 ? -18 : 18), tooltipLeft + tooltipWidth - 24)
    );
    const startY = placeAbove ? tooltipTop + 132 : tooltipTop + 2;
    const endX = Math.max(hole.left + 8, Math.min(targetCenterX, hole.right - 8));
    const endY = placeAbove ? hole.top - 5 : hole.bottom + 5;
    const ctrlX = (startX + endX) / 2 + (startX >= endX ? 18 : -18);
    const ctrlY = (startY + endY) / 2;
    arrowPath = `M ${startX} ${startY} Q ${ctrlX} ${ctrlY} ${endX} ${endY}`;

    const headDir = placeAbove ? -1 : 1; // points down if above, up if below
    arrowHead = `M ${endX - 6} ${endY + headDir * 7} L ${endX} ${endY} L ${endX + 6} ${endY + headDir * 7}`;
  }

  const handleCta = () => {
    if (step.onCtaClick) {
      step.onCtaClick();
    } else if (isLast) {
      onFinish();
    } else {
      onNext();
    }
  };

  return (
    <div className="spotlight-root" role="dialog" aria-modal="false" aria-label={step.title}>
      {hole ? (
        <>
          {/* 4-panel cutout mask leaves the real spotlighted element 100% clickable */}
          <div
            className="spotlight-dim-panel"
            style={{ top: 0, left: 0, right: 0, height: hole.top }}
          />
          <div
            className="spotlight-dim-panel"
            style={{ top: hole.bottom, left: 0, right: 0, bottom: 0 }}
          />
          <div
            className="spotlight-dim-panel"
            style={{
              top: hole.top,
              left: 0,
              width: hole.left,
              height: Math.max(0, hole.bottom - hole.top),
            }}
          />
          <div
            className="spotlight-dim-panel"
            style={{
              top: hole.top,
              left: hole.right,
              right: 0,
              height: Math.max(0, hole.bottom - hole.top),
            }}
          />

          <div
            className="spotlight-ring"
            style={{
              top: hole.top,
              left: hole.left,
              width: Math.max(0, hole.right - hole.left),
              height: Math.max(0, hole.bottom - hole.top),
              borderRadius: step.shape === 'pill' ? 999 : 16,
            }}
          />

          <svg
            className="spotlight-arrow-svg"
            width={vw}
            height={vh}
            viewBox={`0 0 ${vw} ${vh}`}
            aria-hidden="true"
          >
            <path
              d={arrowPath}
              fill="none"
              stroke="#ffffff"
              strokeWidth="2.8"
              strokeLinecap="round"
            />
            <path
              d={arrowHead}
              fill="none"
              stroke="#ffffff"
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </>
      ) : (
        <div
          className="spotlight-dim-panel"
          style={{ top: 0, left: 0, right: 0, bottom: 0 }}
        />
      )}

      <div
        className="spotlight-tooltip"
        style={{
          top: tooltipTop,
          left: tooltipLeft,
          width: tooltipWidth,
        }}
      >
        <div className="spotlight-tooltip-head">
          <FormFillaMascot size={26} mood="excited" />
          <span className="spotlight-step-kicker">
            Step {stepIndex + 1} of {steps.length}
          </span>
        </div>
        <div className="spotlight-tooltip-title">{step.title}</div>
        <p className="spotlight-tooltip-body">{step.body}</p>
        <div className="spotlight-tooltip-foot">
          <button type="button" className="spotlight-cta-btn" onClick={handleCta}>
            {step.ctaLabel ?? (isLast ? 'Start filling →' : 'Got it →')}
          </button>
        </div>
      </div>

      {showSkip && (
        <button type="button" className="spotlight-skip-btn" onClick={onFinish}>
          Skip tutorial
        </button>
      )}
    </div>
  );
};
