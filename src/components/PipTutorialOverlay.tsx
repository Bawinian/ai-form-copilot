import React, { useState } from 'react';
import { ArrowLeft, ArrowRight, Lock, Sparkles, X, Zap } from 'lucide-react';
import { hapticSnap, hapticSuccess } from '../services/androidFeel';
import { FormFillaMascot, type MascotMood } from './FormFillaMascot';

interface PipTutorialOverlayProps {
  onClose: () => void;
  onStartSetup: () => void;
  onTryDemo: () => void;
}

interface TourStep {
  badge: string;
  title: string;
  body: string;
  tip: string;
  mood: MascotMood;
}

const TOUR_STEPS: TourStep[] = [
  {
    badge: 'Step 1 of 3 • Save Once',
    title: 'Tell Pip about yourself naturally',
    body: 'Type one quick message with your name, school, GPA, or paste your CV/bio. Pip extracts every detail into an editable card before saving.',
    tip: 'Private details like cards or passport numbers? Tap 🔒 so they stay 100% on-device and never touch AI.',
    mood: 'idle',
  },
  {
    badge: 'Step 2 of 3 • Paste Any Link',
    title: 'Choose Laser Fill or Fill in Chat',
    body: 'Paste any scholarship, job, or registration link. Tap Laser Fill to watch the purple laser fill boxes live on the page — or tap Fill in Chat for a calm checklist.',
    tip: 'Use the top-bar Profile switcher (Default ▾) to keep separate details for Work, Grad School, or Family.',
    mood: 'excited',
  },
  {
    badge: 'Step 3 of 3 • Stay in Control',
    title: 'Color-coded review, manual Submit',
    body: 'Green = your saved info. Amber = AI draft to double-check. Red vibrating = still needs your input. Pip glides you to the final Submit button, and you tap it yourself.',
    tip: 'You can replay this Quick Tour anytime from the sidebar menu.',
    mood: 'celebrate',
  },
];

export const PipTutorialOverlay: React.FC<PipTutorialOverlayProps> = ({
  onClose,
  onStartSetup,
  onTryDemo,
}) => {
  const [stepIdx, setStepIdx] = useState(0);
  const step = TOUR_STEPS[stepIdx];
  const isFirst = stepIdx === 0;
  const isLast = stepIdx === TOUR_STEPS.length - 1;

  return (
    <div className="tutorial-backdrop" role="dialog" aria-modal="true" aria-label="RapidFill Quick Tour">
      <div className="tutorial-card">
        <div className="tutorial-top-row">
          <span className="tutorial-step-badge">{step.badge}</span>
          <button
            type="button"
            className="mini-icon-btn"
            aria-label="Close tutorial"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <div className="tutorial-mascot-stage">
          <FormFillaMascot size={92} mood={step.mood} />
        </div>

        <h2 className="tutorial-title">{step.title}</h2>
        <p className="tutorial-body">{step.body}</p>

        <div className="tutorial-tip-box">
          {stepIdx === 0 ? (
            <Lock size={14} style={{ flexShrink: 0, marginTop: 2, color: '#059669' }} />
          ) : stepIdx === 1 ? (
            <Zap size={14} style={{ flexShrink: 0, marginTop: 2, color: '#1d4ed8' }} />
          ) : (
            <Sparkles size={14} style={{ flexShrink: 0, marginTop: 2, color: '#4f46e5' }} />
          )}
          <span>{step.tip}</span>
        </div>

        <div className="tutorial-dots" aria-hidden="true">
          {TOUR_STEPS.map((_, idx) => (
            <span
              key={idx}
              className={`tutorial-dot ${idx === stepIdx ? 'active' : ''}`}
              onClick={() => setStepIdx(idx)}
            />
          ))}
        </div>

        <div className="tutorial-actions">
          {!isFirst ? (
            <button
              type="button"
              className="fill-in-chat-secondary-btn"
              onClick={() => {
                hapticSnap();
                setStepIdx((i) => Math.max(0, i - 1));
              }}
            >
              <ArrowLeft size={14} />
              <span>Back</span>
            </button>
          ) : (
            <button
              type="button"
              className="ic-skip-btn"
              onClick={onTryDemo}
            >
              Try Demo instead
            </button>
          )}

          {!isLast ? (
            <button
              type="button"
              className="laser-fill-primary-btn"
              onClick={() => {
                hapticSnap();
                setStepIdx((i) => Math.min(TOUR_STEPS.length - 1, i + 1));
              }}
            >
              <span>Next</span>
              <ArrowRight size={15} />
            </button>
          ) : (
            <button
              type="button"
              className="laser-fill-primary-btn"
              onClick={() => {
                hapticSuccess();
                onStartSetup();
              }}
            >
              <Sparkles size={15} />
              <span>Set up my details</span>
              <ArrowRight size={15} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
