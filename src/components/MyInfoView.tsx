import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  Copy,
  GraduationCap,
  Lock,
  MessageCirclePlus,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { hapticSnap, hapticSuccess, hapticWarning } from '../services/androidFeel';
import { extractProfileFromText, getVaultReadiness } from '../services/vault';
import type { VaultEntry } from '../types/copilot';

interface MyInfoViewProps {
  entries: VaultEntry[];
  onUpsert: (entry: VaultEntry) => void;
  onBulkUpsert: (entries: VaultEntry[]) => void;
  onDelete: (key: string) => void;
  onAddByChatting: () => void;
}

const SECTIONS: Array<{
  id: VaultEntry['category'];
  title: string;
  icon: 'personal' | 'academic' | 'professional' | 'custom';
}> = [
  { id: 'personal', title: 'About Me', icon: 'personal' },
  { id: 'academic', title: 'School & Academics', icon: 'academic' },
  { id: 'professional', title: 'My Story Bank & Links', icon: 'professional' },
  { id: 'custom', title: 'Saved Along the Way', icon: 'custom' },
];

const MULTILINE_KEYS = new Set([
  'ACADEMIC_BIO',
  'WORK_BIO',
  'LEADERSHIP_STORY',
  'CAREER_GOALS',
  'PERSONAL_STATEMENT',
]);

export const MyInfoView: React.FC<MyInfoViewProps> = ({
  entries,
  onUpsert,
  onBulkUpsert,
  onDelete,
  onAddByChatting,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [showPasteBio, setShowPasteBio] = useState(false);
  const [pasteBioText, setPasteBioText] = useState('');
  const [pasteResultNote, setPasteResultNote] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [newLabel, setNewLabel] = useState('');
  const [newValue, setNewValue] = useState('');
  const [newCategory, setNewCategory] = useState<VaultEntry['category']>('personal');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [undoEntry, setUndoEntry] = useState<VaultEntry | null>(null);

  const confirmTimerRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current) window.clearTimeout(confirmTimerRef.current);
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  const readiness = getVaultReadiness(entries);

  const handleCopyValue = async (key: string, value: string) => {
    let copied = false;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(value);
        copied = true;
      } catch {
        // fall through
      }
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        copied = document.execCommand('copy');
        ta.remove();
      } catch {
        // ignore
      }
    }
    if (copied) {
      hapticSuccess();
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1500);
    }
  };

  const handleRequestDelete = (key: string) => {
    hapticWarning();
    setConfirmDeleteKey(key);
    if (confirmTimerRef.current) window.clearTimeout(confirmTimerRef.current);
    confirmTimerRef.current = window.setTimeout(() => {
      setConfirmDeleteKey((prev) => (prev === key ? null : prev));
    }, 4500);
  };

  const handleCancelDelete = () => {
    if (confirmTimerRef.current) window.clearTimeout(confirmTimerRef.current);
    setConfirmDeleteKey(null);
  };

  const handleConfirmDelete = (entry: VaultEntry) => {
    if (confirmTimerRef.current) window.clearTimeout(confirmTimerRef.current);
    setConfirmDeleteKey(null);
    hapticWarning();
    onDelete(entry.key);
    setUndoEntry(entry);
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    undoTimerRef.current = window.setTimeout(() => {
      setUndoEntry((prev) => (prev?.key === entry.key ? null : prev));
    }, 5500);
  };

  const handleUndoDelete = () => {
    if (!undoEntry) return;
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    hapticSuccess();
    onUpsert(undoEntry);
    setUndoEntry(null);
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const label = newLabel.trim();
    const value = newValue.trim();
    if (!label || !value) return;

    const key = label
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_|_$/g, '');

    hapticSuccess();
    onUpsert({
      key: key || `CUSTOM_${Date.now()}`,
      label,
      value,
      category: newCategory,
    });
    setNewLabel('');
    setNewValue('');
    setShowAddForm(false);
  };

  const handleQuickExtractBio = (e: React.FormEvent) => {
    e.preventDefault();
    const extracted = extractProfileFromText(pasteBioText);
    if (extracted.length === 0) {
      setPasteResultNote('Couldn\'t spot standard details yet — try including your email, school, GPA, or LinkedIn link.');
      return;
    }
    hapticSuccess();
    onBulkUpsert(extracted);
    setPasteBioText('');
    setShowPasteBio(false);
    setPasteResultNote(`Saved ${extracted.length} details locally (${extracted.map((x) => x.label).join(', ')})!`);
    window.setTimeout(() => setPasteResultNote(null), 4000);
  };

  const openQuickAdd = (item: { label: string; category: VaultEntry['category'] }) => {
    hapticSnap();
    setNewLabel(item.label);
    setNewValue('');
    setNewCategory(item.category);
    setShowAddForm(true);
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredEntries = normalizedQuery
    ? entries.filter(
        (e) =>
          e.label.toLowerCase().includes(normalizedQuery) ||
          e.value.toLowerCase().includes(normalizedQuery)
      )
    : entries;

  const renderSectionIcon = (icon: 'personal' | 'academic' | 'professional' | 'custom') => {
    if (icon === 'personal') return <UserRound size={15} color="#4f46e5" />;
    if (icon === 'academic') return <GraduationCap size={15} color="#059669" />;
    if (icon === 'professional') return <BookOpen size={15} color="#d97706" />;
    return <Sparkles size={15} color="#64748b" />;
  };

  return (
    <div className="page-scroll screen-enter">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <h1 className="page-title" style={{ margin: 0 }}>My Info</h1>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className="tray-chip accent"
            onClick={() => {
              hapticSnap();
              setShowPasteBio((v) => !v);
            }}
          >
            <Sparkles size={13} />
            <span>Paste Resume</span>
          </button>
          <button
            type="button"
            className="buddy-primary-pill"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '9px 14px', fontSize: '0.82rem' }}
            aria-label="Add new saved info"
            onClick={() => {
              hapticSnap();
              setShowAddForm((v) => !v);
            }}
          >
            {showAddForm ? <X size={15} /> : <Plus size={15} />}
            <span>{showAddForm ? 'Cancel' : 'Add'}</span>
          </button>
        </div>
      </div>

      <div className="privacy-banner">
        <Lock size={15} style={{ flexShrink: 0 }} />
        <span>Stored strictly on your device — never sent to AI without your say-so.</span>
      </div>

      {/* Scholarship Readiness Meter */}
      <section className="info-section-card readiness-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <strong>
            {readiness.completed === readiness.total
              ? '🎉 Scholarship Profile 100% Ready!'
              : `Scholarship Profile: ${readiness.completed}/${readiness.total} basics ready`}
          </strong>
          <span className="readiness-pct">{readiness.percent}%</span>
        </div>
        <div className="readiness-track" aria-hidden="true">
          <div className="readiness-fill" style={{ width: `${readiness.percent}%` }} />
        </div>
        {readiness.missingBasics.length > 0 && (
          <div className="readiness-missing-wrap">
            {readiness.missingBasics.slice(0, 5).map((item) => (
              <button
                key={item.key}
                type="button"
                className="tray-chip"
                onClick={() => openQuickAdd({ label: item.label, category: item.category })}
              >
                <Plus size={12} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        )}
      </section>

      {pasteResultNote && (
        <div className="submit-banner" style={{ marginBottom: 0 }}>
          <Check size={16} />
          <span>{pasteResultNote}</span>
        </div>
      )}

      {showPasteBio && (
        <form className="info-section-card" onSubmit={handleQuickExtractBio}>
          <h3>Quick Import from Resume or Bio (100% Local)</h3>
          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--muted)' }}>
            Paste the top of your resume or a short paragraph — FormBuddy pulls out your name, email, school, GPA, and links right on your device.
          </p>
          <textarea
            rows={4}
            className="mirrored-field-control"
            placeholder={'Maya Chen\nmaya.chen@university.edu | (512) 555-0194\nUniversity of Texas at Austin — B.S. Computer Science, GPA: 3.87, Class of 2027'}
            value={pasteBioText}
            onChange={(e) => setPasteBioText(e.target.value)}
            autoFocus
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="submit"
              className="buddy-primary-pill"
              disabled={!pasteBioText.trim()}
            >
              Extract &amp; Save Locally
            </button>
            <button
              type="button"
              className="tray-chip"
              onClick={() => setShowPasteBio(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {showAddForm && (
        <form className="info-section-card" onSubmit={handleAddSubmit}>
          <h3>Add New Info</h3>
          <div className="field-group">
            <label htmlFor="new-info-label">Label</label>
            <input
              id="new-info-label"
              type="text"
              placeholder="e.g. University, GPA, Leadership Story"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              autoFocus
            />
          </div>
          <div className="field-group">
            <label htmlFor="new-info-value">Your Answer</label>
            {newLabel.toLowerCase().includes('story') ||
            newLabel.toLowerCase().includes('bio') ||
            newLabel.toLowerCase().includes('goal') ? (
              <textarea
                id="new-info-value"
                rows={3}
                placeholder="Write a few bullet points or sentences you reuse across essays..."
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
              />
            ) : (
              <input
                id="new-info-value"
                type="text"
                placeholder="e.g. University of Texas at Austin"
                value={newValue}
                onChange={(e) => setNewValue(e.target.value)}
              />
            )}
          </div>
          <div className="field-group">
            <label htmlFor="new-info-category">Section</label>
            <select
              id="new-info-category"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value as VaultEntry['category'])}
            >
              {SECTIONS.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            className="card-cta-btn"
            style={{ marginTop: 4 }}
            disabled={!newLabel.trim() || !newValue.trim()}
          >
            <Plus size={16} />
            <span>Save to My Info</span>
          </button>
        </form>
      )}

      {entries.length > 5 && (
        <div className="info-search-bar">
          <Search size={15} color="#64748b" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search your saved info…"
          />
          {searchQuery && (
            <button
              type="button"
              className="mini-icon-btn"
              aria-label="Clear search"
              onClick={() => setSearchQuery('')}
            >
              <X size={14} />
            </button>
          )}
        </div>
      )}

      {entries.length === 0 ? (
        <div className="info-section-card" style={{ textAlign: 'center', padding: '24px 16px' }}>
          <strong style={{ fontSize: '0.96rem' }}>Your My Info is fresh and empty</strong>
          <p style={{ margin: '4px 0 8px', fontSize: '0.84rem', color: 'var(--muted)', lineHeight: 1.45 }}>
            Add your basics above, paste the top of your resume, or just chat naturally (like &ldquo;My school is UCLA and my GPA is 3.9&rdquo;).
          </p>
        </div>
      ) : (
        SECTIONS.map((section) => {
          const items = filteredEntries.filter((e) => e.category === section.id);
          if (items.length === 0) return null;

          return (
            <section key={section.id} className="info-section-card">
              <h3 style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                {renderSectionIcon(section.icon)}
                <span>{section.title}</span>
              </h3>
              {items.map((entry) => {
                const isCopied = copiedKey === entry.key;
                const isConfirming = confirmDeleteKey === entry.key;
                const isMultiline =
                  MULTILINE_KEYS.has(entry.key) || entry.value.length > 68 || entry.value.includes('\n');
                return (
                  <div key={entry.key} className="info-row">
                    <div className="info-row-head">
                      <span className="info-row-label">{entry.label}</span>
                      <div className="info-row-actions">
                        {isConfirming ? (
                          <>
                            <button
                              type="button"
                              className="info-confirm-cancel-btn"
                              aria-label={`Cancel deleting ${entry.label}`}
                              onClick={handleCancelDelete}
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              className="info-confirm-delete-btn"
                              data-haptic="custom"
                              aria-label={`Confirm delete ${entry.label}`}
                              onClick={() => handleConfirmDelete(entry)}
                            >
                              <Trash2 size={13} />
                              <span>Delete?</span>
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              className={`info-copy-btn ${isCopied ? 'copied' : ''}`}
                              data-haptic="custom"
                              aria-label={`Copy ${entry.label}`}
                              onClick={() => void handleCopyValue(entry.key, entry.value)}
                            >
                              {isCopied ? <Check size={14} /> : <Copy size={14} />}
                              <span>{isCopied ? 'Copied' : 'Copy'}</span>
                            </button>
                            <button
                              type="button"
                              className="mini-icon-btn info-delete-trigger"
                              data-haptic="custom"
                              aria-label={`Remove ${entry.label}`}
                              title={`Remove ${entry.label}`}
                              onClick={() => handleRequestDelete(entry.key)}
                            >
                              <Trash2 size={16} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    {isMultiline ? (
                      <textarea
                        rows={3}
                        className="info-inline-input info-inline-textarea"
                        value={entry.value}
                        onChange={(e) => onUpsert({ ...entry, value: e.target.value })}
                      />
                    ) : (
                      <input
                        type="text"
                        className="info-inline-input"
                        value={entry.value}
                        onChange={(e) => onUpsert({ ...entry, value: e.target.value })}
                      />
                    )}
                  </div>
                );
              })}
            </section>
          );
        })
      )}

      <button type="button" className="card-cta-btn" onClick={onAddByChatting}>
        <MessageCirclePlus size={18} />
        <span>Add info by chatting</span>
      </button>

      {undoEntry && (
        <div className="m3-snackbar" role="status" aria-live="polite">
          <span className="m3-snackbar-text">
            Removed <strong>{undoEntry.label}</strong>
          </span>
          <button
            type="button"
            className="snackbar-undo-btn"
            data-haptic="custom"
            onClick={handleUndoDelete}
          >
            <RotateCcw size={14} />
            <span>Undo</span>
          </button>
        </div>
      )}
    </div>
  );
};
