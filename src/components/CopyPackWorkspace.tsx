import React, { useState } from 'react';
import { Check, Copy, FileText, Sparkles, Wand2 } from 'lucide-react';
import { chatWithFormBuddyField } from '../services/aiCopilot';
import { hapticSnap, hapticSuccess } from '../services/androidFeel';
import { countWords, getFieldGuidance } from '../services/fieldHelpers';
import type { AppSettings, ScrapedField, VaultEntry } from '../types/copilot';
import { FormBuddyMascot } from './FormFillaMascot';

interface CopyPackWorkspaceProps {
  vault: VaultEntry[];
  settings: AppSettings;
}

interface ParsedPromptItem {
  id: string;
  question: string;
  answer: string;
  wordMax?: number;
  isBusy?: boolean;
  note?: string;
}

function parseQuestionsFromPaste(raw: string): ParsedPromptItem[] {
  const lines = raw
    .split(/\n+/)
    .map((l) => l.replace(/^\s*(?:Q?\d+[.):-]|[-*•])\s*/i, '').trim())
    .filter((l) => l.length >= 6);

  return lines.slice(0, 12).map((q, i) => {
    const maxMatch = q.match(/(\d{2,4})\s*words?/i);
    return {
      id: `q-${i}-${Date.now()}`,
      question: q,
      answer: '',
      wordMax: maxMatch ? Number(maxMatch[1]) : undefined,
    };
  });
}

const SAMPLE_QA_PACK = `1. Describe a challenge you overcame and what it taught you (150 words)
2. Why are you applying for this scholarship and how will it support your goals? (200 words)
3. Briefly describe an extracurricular project or leadership role you're proud of (100 words)`;

export const CopyPackWorkspace: React.FC<CopyPackWorkspaceProps> = ({ vault, settings }) => {
  const [rawPaste, setRawPaste] = useState('');
  const [items, setItems] = useState<ParsedPromptItem[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleBuildCards = (inputText = rawPaste) => {
    const parsed = parseQuestionsFromPaste(inputText);
    if (parsed.length === 0) return;
    hapticSnap();
    setItems(parsed);
  };

  const runPromptAction = async (id: string, instruction: string) => {
    const target = items.find((i) => i.id === id);
    if (!target || target.isBusy) return;

    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, isBusy: true, note: undefined } : it)));
    try {
      const fakeField: ScrapedField = {
        selector: `#${id}`,
        id,
        name: id,
        type: 'textarea',
        tagName: 'textarea',
        label: target.question,
        placeholder: '',
        wordLimit: target.wordMax ? { max: target.wordMax } : undefined,
        required: true,
        currentValue: target.answer,
      };
      const res = await chatWithFormBuddyField({
        field: fakeField,
        userMessage: instruction,
        fieldHistory: [],
        currentFieldStatus: target.answer.trim() ? 'filled' : 'empty',
        currentFieldValue: target.answer,
        vault,
        settings,
        shareStoryNotes: true,
      });

      setItems((prev) =>
        prev.map((it) =>
          it.id === id
            ? {
                ...it,
                isBusy: false,
                answer:
                  typeof res.fill_value === 'string' && res.fill_value.trim()
                    ? res.fill_value
                    : it.answer,
                note: res.reply,
              }
            : it
        )
      );
      hapticSuccess();
    } catch {
      setItems((prev) =>
        prev.map((it) =>
          it.id === id ? { ...it, isBusy: false, note: 'Could not draft right now — try again.' } : it
        )
      );
    }
  };

  const handleCopy = async (id: string, text: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    hapticSuccess();
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

  return (
    <div className="page-scroll screen-enter">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <FormBuddyMascot size={38} mood={items.length > 0 ? 'excited' : 'idle'} />
        <div>
          <h1 className="page-title" style={{ margin: 0, fontSize: '1.25rem' }}>
            Q&amp;A &amp; Essay Copy-Pack
          </h1>
          <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: 'var(--muted)' }}>
            Works with ANY locked university portal, PDF, or Google Doc — draft calmly, then 1-tap copy!
          </p>
        </div>
      </div>

      {items.length === 0 ? (
        <section className="info-section-card">
          <h3 style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <FileText size={15} color="#4f46e5" />
            <span>Paste your scholarship or job questions</span>
          </h3>
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--muted)', lineHeight: 1.45 }}>
            Put one question per line. FormBuddy turns them into calm, distraction-free cards with live word counts and bullet-to-draft help.
          </p>
          <textarea
            rows={5}
            className="mirrored-field-control"
            placeholder={'1. Describe a leadership challenge you overcame (200 words)\n2. Why are you interested in this role? (150 words)'}
            value={rawPaste}
            onChange={(e) => setRawPaste(e.target.value)}
          />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="buddy-primary-pill"
              disabled={!rawPaste.trim()}
              onClick={() => handleBuildCards()}
            >
              Build Q&amp;A Cards
            </button>
            <button
              type="button"
              className="tray-chip accent"
              onClick={() => {
                setRawPaste(SAMPLE_QA_PACK);
                handleBuildCards(SAMPLE_QA_PACK);
              }}
            >
              <Sparkles size={13} />
              <span>Try 3 Sample Scholarship Prompts</span>
            </button>
          </div>
        </section>
      ) : (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--muted)' }}>
              {items.length} question{items.length === 1 ? '' : 's'} ready
            </span>
            <button
              type="button"
              className="tray-chip"
              onClick={() => setItems([])}
            >
              Paste different questions
            </button>
          </div>

          {items.map((item, idx) => {
            const words = countWords(item.answer);
            const overLimit = Boolean(item.wordMax && words > item.wordMax);
            const guidance = getFieldGuidance({
              selector: item.id,
              id: item.id,
              name: item.id,
              type: 'textarea',
              tagName: 'textarea',
              label: item.question,
              placeholder: '',
              required: false,
              currentValue: item.answer,
            });
            return (
              <section key={item.id} className="info-section-card">
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                  <span className="q-num-circle">#{idx + 1}</span>
                  <strong style={{ fontSize: '0.9rem', lineHeight: 1.38, flex: 1 }}>
                    {item.question}
                  </strong>
                </div>

                {guidance.isJargon && (
                  <div className="eli5-inline-card">
                    <strong>Plain English:</strong> {guidance.explanation}
                  </div>
                )}

                <textarea
                  rows={4}
                  className="mirrored-field-control"
                  value={item.answer}
                  placeholder="Jot 2–3 messy bullet points here, or tap 'Draft with FormBuddy' below…"
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((it) => (it.id === item.id ? { ...it, answer: e.target.value } : it))
                    )
                  }
                />

                <div className="word-counter-row">
                  <span className={`word-count-pill ${overLimit ? 'over' : words > 0 ? 'ok' : ''}`}>
                    {words} word{words === 1 ? '' : 's'}
                    {item.wordMax ? ` / ${item.wordMax} max` : ''}
                  </span>
                  <button
                    type="button"
                    className={`info-copy-btn ${copiedId === item.id ? 'copied' : ''}`}
                    disabled={!item.answer.trim()}
                    onClick={() => void handleCopy(item.id, item.answer)}
                  >
                    {copiedId === item.id ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedId === item.id ? 'Copied!' : 'Copy Answer'}</span>
                  </button>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  <button
                    type="button"
                    className="field-suggest-pill"
                    disabled={item.isBusy}
                    onClick={() =>
                      void runPromptAction(
                        item.id,
                        item.answer.trim().length > 10
                          ? 'Polish my bullet points into a natural, heartfelt paragraph'
                          : 'Draft a warm, authentic answer using my background'
                      )
                    }
                  >
                    <Wand2 size={12} />
                    <span>
                      {item.isBusy
                        ? 'Writing…'
                        : item.answer.trim().length > 10
                          ? 'Polish my bullets'
                          : 'Draft with FormBuddy'}
                    </span>
                  </button>
                  {item.answer.trim().length > 30 && (
                    <>
                      <button
                        type="button"
                        className="field-suggest-pill muted"
                        disabled={item.isBusy}
                        onClick={() => void runPromptAction(item.id, 'Make it shorter and tighter')}
                      >
                        <span>✂️ Shorter</span>
                      </button>
                      <button
                        type="button"
                        className="field-suggest-pill muted"
                        disabled={item.isBusy}
                        onClick={() => void runPromptAction(item.id, 'Make it warmer and more personal')}
                      >
                        <span>💛 Warmer</span>
                      </button>
                    </>
                  )}
                </div>

                {item.note && (
                  <div style={{ fontSize: '0.78rem', color: '#475569', background: '#f8fafc', padding: '7px 10px', borderRadius: 10 }}>
                    {item.note}
                  </div>
                )}
              </section>
            );
          })}
        </>
      )}
    </div>
  );
};
