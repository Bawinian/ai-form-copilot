import React, { useEffect, useRef, useState } from 'react';
import { Check, Lock, Maximize2, Minimize2, Send, Sparkles } from 'lucide-react';
import {
  applyHydratedMappings,
  injectInputValue,
  scrapeFormFields,
  scrollAndHighlightField,
} from '../engine/domBridge';
import { runLayer2CoPilot } from '../services/geminiCopilot';
import { runLayer1Matcher } from '../services/layer1Matcher';
import { hydrateFieldMappings, hydrateTokenString } from '../services/tokenizer';
import { getEffectiveApiKey } from '../services/vault';
import type {
  AppSettings,
  HydratedFieldMapping,
  ScrapedField,
  VaultEntry,
} from '../types/copilot';
import { DemoPortal } from './DemoPortal';

interface SubjectCardWorkspaceProps {
  threadId: string;
  domain: string;
  vault: VaultEntry[];
  settings: AppSettings;
  savedFormValues: Record<string, { value: string; isAi: boolean }>;
  onFormValuesChange: (values: Record<string, { value: string; isAi: boolean }>) => void;
  onSaveToMyInfo: (key: string, label: string, value: string) => void;
  onProgressChange: (filledCount: number, totalCount: number) => void;
  onBackToChatWithNote: (note: string) => void;
}

type DockMode = 'summary' | 'guided' | 'final_check';

export const SubjectCardWorkspace: React.FC<SubjectCardWorkspaceProps> = ({
  threadId,
  domain,
  vault,
  settings,
  savedFormValues,
  onFormValuesChange,
  onSaveToMyInfo,
  onProgressChange,
  onBackToChatWithNote,
}) => {
  const formRef = useRef<HTMLFormElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [dockMode, setDockMode] = useState<DockMode>('summary');
  const [isDrafting, setIsDrafting] = useState(false);

  const [appliedMappings, setAppliedMappings] = useState<HydratedFieldMapping[]>([]);
  const [remainingFields, setRemainingFields] = useState<ScrapedField[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [totalFields, setTotalFields] = useState(11);

  const [typedAnswer, setTypedAnswer] = useState('');
  const [saveForNextTime, setSaveForNextTime] = useState(true);

  const persistSnapshotFromDom = (root: HTMLFormElement) => {
    const inputs = Array.from(
      root.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
        'input:not([type="hidden"]):not([type="submit"]):not([type="button"]), textarea, select'
      )
    );
    const snapshot: Record<string, { value: string; isAi: boolean }> = {};
    for (const el of inputs) {
      if (el.id && el.value.trim()) {
        snapshot[`#${CSS.escape(el.id)}`] = {
          value: el.value,
          isAi: el.dataset.copilotStatus === 'ai',
        };
      }
    }
    onFormValuesChange(snapshot);
  };

  // Initial fill when this thread's Subject Card mounts
  useEffect(() => {
    const root = formRef.current;
    if (!root) return;

    const scraped = scrapeFormFields(root);
    setTotalFields(scraped.length);

    // 1. Run Layer 1 ($0 local vault fill)
    const layer1 = runLayer1Matcher(scraped, vault);
    const hydrated = hydrateFieldMappings(layer1.matched, vault, scraped, 'layer1');
    applyHydratedMappings(root, hydrated);

    // 2. Restore any previously saved custom/AI values for this specific chat thread
    const restoredMappings: HydratedFieldMapping[] = [...hydrated];
    for (const [selector, entry] of Object.entries(savedFormValues)) {
      const alreadyFromVault = hydrated.some((m) => m.selector === selector);
      if (alreadyFromVault) continue; // Vault value stays authoritative for vault fields
      const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
        selector
      );
      if (el) {
        injectInputValue(el, entry.value, entry.isAi);
        const fieldMeta = scraped.find((f) => f.selector === selector);
        restoredMappings.push({
          selector,
          value: entry.value,
          tokenizedValue: entry.value,
          hydratedValue: entry.value,
          confidence: 1,
          is_ai_generated: entry.isAi,
          source: entry.isAi ? 'layer2_ai' : 'layer1_vault',
          label: fieldMeta?.label || selector,
        });
      }
    }

    const filledSelectors = new Set(restoredMappings.map((m) => m.selector));
    const stillUnmatched = scraped.filter((f) => !filledSelectors.has(f.selector));

    setAppliedMappings(restoredMappings);
    setRemainingFields(stillUnmatched);
    onProgressChange(restoredMappings.length, scraped.length);
  }, [threadId]);

  // LIVE VAULT SYNC: Whenever user updates My Info (via chat like "my gpa is 4.2" or My Info screen),
  // immediately push the updated vault values into the open form card!
  useEffect(() => {
    const root = formRef.current;
    if (!root) return;

    const scraped = scrapeFormFields(root);
    const layer1 = runLayer1Matcher(scraped, vault);
    const hydrated = hydrateFieldMappings(layer1.matched, vault, scraped, 'layer1');

    let changed = false;
    for (const item of hydrated) {
      const el = root.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
        item.selector
      );
      if (el && el.value !== item.hydratedValue) {
        injectInputValue(el, item.hydratedValue, false);
        changed = true;
      }
    }

    if (changed) {
      setAppliedMappings((prev) => {
        const bySelector = new Map(prev.map((m) => [m.selector, m]));
        for (const item of hydrated) {
          bySelector.set(item.selector, item);
        }
        const next = Array.from(bySelector.values());
        onProgressChange(next.length, scraped.length);
        return next;
      });
      persistSnapshotFromDom(root);
    }
  }, [vault]);

  const currentField = remainingFields[currentIdx];

  const focusField = (selector: string) => {
    if (!formRef.current) return;
    scrollAndHighlightField(formRef.current, selector);
  };

  const handleStartGuided = () => {
    if (remainingFields.length === 0) {
      setDockMode('final_check');
      return;
    }
    setCurrentIdx(0);
    setDockMode('guided');
    window.setTimeout(() => {
      if (remainingFields[0]) focusField(remainingFields[0].selector);
    }, 120);
  };

  const advanceToNextQuestion = (updatedMappings: HydratedFieldMapping[]) => {
    onProgressChange(updatedMappings.length, totalFields);
    if (currentIdx + 1 < remainingFields.length) {
      const nextIndex = currentIdx + 1;
      setCurrentIdx(nextIndex);
      setTypedAnswer('');
      window.setTimeout(() => {
        focusField(remainingFields[nextIndex].selector);
      }, 150);
    } else {
      setDockMode('final_check');
    }
  };

  const fillCurrentField = (value: string, isAiDraft: boolean) => {
    if (!currentField || !formRef.current) return;
    const el = formRef.current.querySelector<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >(currentField.selector);

    if (el) {
      injectInputValue(el, value, isAiDraft);
      focusField(currentField.selector);
      persistSnapshotFromDom(formRef.current);
    }

    if (saveForNextTime && !isAiDraft && currentField.tagName !== 'textarea') {
      const key = currentField.label
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
      onSaveToMyInfo(key, currentField.label, value);
    }

    const nextMapping: HydratedFieldMapping = {
      selector: currentField.selector,
      value,
      tokenizedValue: value,
      hydratedValue: value,
      confidence: 1,
      is_ai_generated: isAiDraft,
      source: isAiDraft ? 'layer2_ai' : 'layer1_vault',
      label: currentField.label,
    };

    const nextList = [
      ...appliedMappings.filter((m) => m.selector !== currentField.selector),
      nextMapping,
    ];
    setAppliedMappings(nextList);
    advanceToNextQuestion(nextList);
  };

  const handleQuickChip = async (chip: 'academic' | 'draft' | 'skip') => {
    if (!currentField) return;

    if (chip === 'skip') {
      advanceToNextQuestion(appliedMappings);
      return;
    }

    if (chip === 'academic') {
      const { value } = hydrateTokenString('{{ACADEMIC_BIO}}', vault);
      fillCurrentField(value, false);
      return;
    }

    setIsDrafting(true);
    try {
      if (getEffectiveApiKey(settings)) {
        const result = await runLayer2CoPilot(
          [currentField],
          vault,
          settings,
          'Draft a warm, concise 2-sentence answer.'
        );
        const rawDraft =
          result.response.field_mappings?.[0]?.value ||
          'I am passionate about building accessible, human-centered technology at {{UNIVERSITY}} while studying {{MAJOR}}.';
        const { value } = hydrateTokenString(rawDraft, vault);
        fillCurrentField(value, true);
      } else {
        const { value } = hydrateTokenString(
          'As a {{MAJOR}} student at {{UNIVERSITY}}, I am excited to apply for this fellowship to build calm, accessible tools that empower students to reach their full potential.',
          vault
        );
        fillCurrentField(value, true);
      }
    } catch {
      const { value } = hydrateTokenString(
        'As a {{MAJOR}} student at {{UNIVERSITY}}, I would love to bring my passion for accessible design and community impact to this fellowship.',
        vault
      );
      fillCurrentField(value, true);
    } finally {
      setIsDrafting(false);
    }
  };

  const handleTypedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!typedAnswer.trim()) return;
    fillCurrentField(typedAnswer.trim(), false);
  };

  const greenCount = appliedMappings.filter((m) => !m.is_ai_generated).length;
  const amberFields = appliedMappings.filter((m) => m.is_ai_generated);

  if (dockMode === 'final_check') {
    return (
      <div className="workspace-screen">
        <div className="final-check-card">
          <div className="final-check-icon">
            <Check size={28} strokeWidth={2.8} />
          </div>
          <h2>You&apos;re ready to submit!</h2>

          <div className="final-check-stats">
            <div className="stat-line">
              <span className="dot-green" />
              <span>
                <strong>{greenCount} green fields</strong> (from your saved info)
              </span>
            </div>
            <div className="stat-line">
              <span className="dot-amber" />
              <span>
                <strong>
                  {amberFields.length} yellow field{amberFields.length === 1 ? '' : 's'}
                </strong>{' '}
                (tap to double-check)
              </span>
            </div>
          </div>

          <span className="final-check-note">We never submit without you.</span>

          <div className="final-check-actions">
            {amberFields.length > 0 && (
              <button
                type="button"
                className="btn-amber-outline"
                onClick={() => {
                  setDockMode('summary');
                  window.setTimeout(() => focusField(amberFields[0].selector), 120);
                }}
              >
                Jump to yellow field
              </button>
            )}
            <button
              type="button"
              className="card-cta-btn"
              style={{ marginTop: 0 }}
              onClick={() => setDockMode('summary')}
            >
              Back to page to Submit
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="workspace-screen">
      <div className={`subject-card-frame ${expanded ? 'expanded' : ''}`}>
        <div className="subject-card-header">
          <div className="domain-pill">
            <Lock size={12} />
            <span>{domain}</span>
          </div>
          <div className="subject-card-actions">
            <button
              type="button"
              className="mini-icon-btn"
              aria-label={expanded ? 'Shrink card' : 'Expand card'}
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          </div>
        </div>

        <div
          className="subject-card-scroll"
          onInput={() => {
            if (formRef.current) persistSnapshotFromDom(formRef.current);
          }}
        >
          <DemoPortal
            formRef={formRef}
            onManualSubmitted={() =>
              onBackToChatWithNote('Woohoo! You submitted the Future Innovators Fellowship application.')
            }
          />
        </div>
      </div>

      <div className="buddy-dock">
        {dockMode === 'summary' && (
          <div className="buddy-summary-row">
            <div className="buddy-summary-text">
              <strong>
                {appliedMappings.length} of {totalFields} filled!
              </strong>
              <span>
                {remainingFields.length > 0
                  ? `Ready for the ${remainingFields.length} remaining question${remainingFields.length === 1 ? '' : 's'}?`
                  : 'All set! Review green & yellow boxes above.'}
              </span>
            </div>
            <button type="button" className="buddy-primary-pill" onClick={handleStartGuided}>
              {remainingFields.length > 0 ? "Let's do it" : 'Final Check'}
            </button>
          </div>
        )}

        {dockMode === 'guided' && currentField && (
          <>
            <div className="buddy-header-tag">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Sparkles size={13} /> FormBuddy • Question {currentIdx + 1} of {remainingFields.length}
              </span>
            </div>

            <p className="buddy-question">
              {currentField.tagName === 'textarea'
                ? `How should we answer "${currentField.label}"?`
                : `What should I put for "${currentField.label}"?`}
            </p>

            {currentField.tagName === 'textarea' ? (
              <div className="buddy-chips">
                <button
                  type="button"
                  className="buddy-chip primary"
                  disabled={isDrafting}
                  onClick={() => void handleQuickChip('academic')}
                >
                  Use my Academic Story
                </button>
                <button
                  type="button"
                  className="buddy-chip"
                  disabled={isDrafting}
                  onClick={() => void handleQuickChip('draft')}
                >
                  {isDrafting ? 'Drafting...' : 'Draft a short version'}
                </button>
                <button
                  type="button"
                  className="buddy-chip"
                  onClick={() => void handleQuickChip('skip')}
                >
                  Skip for now
                </button>
              </div>
            ) : (
              <div className="buddy-chips">
                <button
                  type="button"
                  className="buddy-chip"
                  onClick={() => fillCurrentField('Dr. Maya Lin', false)}
                >
                  Use &ldquo;Dr. Maya Lin&rdquo;
                </button>
                <button
                  type="button"
                  className="buddy-chip"
                  onClick={() => void handleQuickChip('skip')}
                >
                  Skip for now
                </button>
              </div>
            )}

            <form className="buddy-inline-form" onSubmit={handleTypedSubmit}>
              <input
                type="text"
                value={typedAnswer}
                onChange={(e) => setTypedAnswer(e.target.value)}
                placeholder="Or tell me in your own words..."
              />
              <button
                type="submit"
                className="composer-send-btn"
                disabled={!typedAnswer.trim()}
                aria-label="Fill answer"
              >
                <Send size={15} />
              </button>
            </form>

            {currentField.tagName !== 'textarea' && (
              <div
                className="save-toggle-row"
                role="switch"
                aria-checked={saveForNextTime}
                tabIndex={0}
                onClick={() => setSaveForNextTime((v) => !v)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') setSaveForNextTime((v) => !v);
                }}
              >
                <span>Save answer to My Info for next time</span>
                <div className={`toggle-switch ${saveForNextTime ? 'on' : ''}`}>
                  <div className="toggle-knob" />
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
