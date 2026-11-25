import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Lock, MessageCirclePlus, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { hapticSnap, hapticSuccess, hapticWarning } from '../services/androidFeel';
import type { VaultEntry } from '../types/copilot';

interface MyInfoViewProps {
  entries: VaultEntry[];
  onUpsert: (entry: VaultEntry) => void;
  onDelete: (key: string) => void;
  onAddByChatting: () => void;
}

const SECTIONS: Array<{ id: VaultEntry['category']; title: string }> = [
  { id: 'personal', title: 'About Me' },
  { id: 'academic', title: 'School' },
  { id: 'professional', title: 'My Stories & Links' },
  { id: 'custom', title: 'Saved Along the Way' },
];

export const MyInfoView: React.FC<MyInfoViewProps> = ({
  entries,
  onUpsert,
  onDelete,
  onAddByChatting,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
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

  const handleCopyValue = async (key: string, value: string) => {
    let copied = false;
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(value);
        copied = true;
      } catch {
        // Fall through to execCommand fallback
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
        // Ignore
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

  return (
    <div className="page-scroll screen-enter">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <h1 className="page-title" style={{ margin: 0 }}>My Info</h1>
        <button
          type="button"
          className="buddy-primary-pill"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '10px 16px', fontSize: '0.84rem' }}
          aria-label="Add new saved info"
          onClick={() => {
            hapticSnap();
            setShowAddForm((v) => !v);
          }}
        >
          {showAddForm ? <X size={16} /> : <Plus size={16} />}
          <span>{showAddForm ? 'Cancel' : 'Add'}</span>
        </button>
      </div>

      <div className="privacy-banner">
        <Lock size={15} />
        <span>Stored only on your phone — never sent to AI</span>
      </div>

      {showAddForm && (
        <form className="info-section-card" onSubmit={handleAddSubmit}>
          <h3>Add New Info</h3>
          <div className="field-group">
            <label htmlFor="new-info-label">Field Name</label>
            <input
              id="new-info-label"
              type="text"
              placeholder="e.g., Country, Street Address, Postal Code"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              autoFocus
            />
          </div>
          <div className="field-group">
            <label htmlFor="new-info-value">Your Answer</label>
            <input
              id="new-info-value"
              type="text"
              placeholder="e.g., United States"
              value={newValue}
              onChange={(e) => setNewValue(e.target.value)}
            />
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

      {SECTIONS.map((section) => {
        const items = entries.filter((e) => e.category === section.id);
        if (items.length === 0) return null;

        return (
          <section key={section.id} className="info-section-card">
            <h3>{section.title}</h3>
            {items.map((entry) => {
              const isCopied = copiedKey === entry.key;
              const isConfirming = confirmDeleteKey === entry.key;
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
                  <input
                    type="text"
                    className="info-inline-input"
                    value={entry.value}
                    onChange={(e) => onUpsert({ ...entry, value: e.target.value })}
                  />
                </div>
              );
            })}
          </section>
        );
      })}

      <button type="button" className="card-cta-btn" onClick={onAddByChatting}>
        <MessageCirclePlus size={18} />
        <span>Add info by chatting</span>
      </button>

      {/* Material 3 Undo Snackbar */}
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
