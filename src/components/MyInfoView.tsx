import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Eye,
  EyeOff,
  Lock,
  MessageCirclePlus,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { hapticSnap, hapticSuccess, hapticWarning } from '../services/androidFeel';
import {
  decryptVaultFromPayload,
  downloadEncryptedVaultFile,
  encryptVaultToPayload,
} from '../services/vaultTransfer';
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
  { id: 'secure', title: '🔒 Secured Inputs (On-Device Only)' },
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
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [undoEntry, setUndoEntry] = useState<VaultEntry | null>(null);
  const [showSync, setShowSync] = useState(false);
  const [syncPin, setSyncPin] = useState('');
  const [syncStatus, setSyncStatus] = useState<string | null>(null);

  const confirmTimerRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);

  const handleExportSync = async () => {
    try {
      const payload = await encryptVaultToPayload(entries, syncPin);
      downloadEncryptedVaultFile(payload);
      hapticSuccess();
      setSyncStatus('Encrypted .formbuddy file downloaded! Import it in your Chrome extension with the same PIN.');
    } catch (err) {
      setSyncStatus(err instanceof Error ? err.message : 'Could not export sync file.');
    }
  };

  const handleImportSyncFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      const imported = await decryptVaultFromPayload(raw, syncPin);
      for (const item of imported) {
        onUpsert(item);
      }
      hapticSuccess();
      setSyncStatus(`Imported ${imported.length} saved items cleanly!`);
    } catch (err) {
      setSyncStatus(err instanceof Error ? err.message : 'Import failed.');
    }
  };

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

      {entries.length === 0 && (
        <section className="info-section-card" style={{ textAlign: 'center', padding: '22px 16px' }}>
          <p style={{ margin: 0, fontWeight: 700, color: '#0f172a', fontSize: '0.92rem' }}>
            No details saved in this profile yet
          </p>
          <p style={{ margin: '6px 0 0', fontSize: '0.82rem', color: 'var(--muted)' }}>
            Tell FormBuddy about you in chat or tap <strong>+ Add</strong> above to start saving.
          </p>
        </section>
      )}

      {SECTIONS.map((section) => {
        const items = entries.filter((e) => e.category === section.id);
        const isSecureSection = section.id === 'secure';
        if (items.length === 0 && !isSecureSection) return null;

        return (
          <section
            key={section.id}
            className={`info-section-card ${isSecureSection ? 'is-secure-section' : ''}`}
          >
            <h3>{section.title}</h3>
            {items.length === 0 && isSecureSection && (
              <p style={{ margin: 0, fontSize: '0.8rem', color: '#64748b', lineHeight: 1.45 }}>
                No secured items yet — use <strong>🔒</strong> in chat or <strong>+ Add</strong>{' '}
                above to keep sensitive details masked on-device.
              </p>
            )}
            {items.map((entry) => {
              const isCopied = copiedKey === entry.key;
              const isConfirming = confirmDeleteKey === entry.key;
              const isMasked = isSecureSection && !revealedKeys[entry.key];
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
                          {isSecureSection && (
                            <button
                              type="button"
                              className="mini-icon-btn"
                              aria-label={isMasked ? `Show ${entry.label}` : `Hide ${entry.label}`}
                              title={isMasked ? 'Show value' : 'Hide value'}
                              onClick={() =>
                                setRevealedKeys((prev) => ({
                                  ...prev,
                                  [entry.key]: !prev[entry.key],
                                }))
                              }
                            >
                              {isMasked ? <Eye size={15} /> : <EyeOff size={15} />}
                            </button>
                          )}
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
                    type={isMasked ? 'password' : 'text'}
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

      {/* Progressive Disclosure: Zero-Cloud Encrypted Sync with Chrome Extension / Phone */}
      <button
        type="button"
        className="duo-disclosure-btn"
        onClick={() => setShowSync((v) => !v)}
      >
        <span>Sync with Chrome Extension / Phone</span>
        {showSync ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>

      {showSync && (
        <section className="info-section-card">
          <h3>Encrypted Transfer (.formbuddy)</h3>
          <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--muted)', lineHeight: 1.45 }}>
            Move your saved info between your phone and browser extension with zero cloud accounts.
          </p>
          <div className="field-group">
            <label htmlFor="sync-pin">4+ digit PIN (used to lock/unlock file)</label>
            <input
              id="sync-pin"
              type="password"
              placeholder="e.g. 2468"
              value={syncPin}
              onChange={(e) => setSyncPin(e.target.value)}
            />
          </div>
          <input
            ref={importFileRef}
            type="file"
            accept=".formbuddy,.json"
            style={{ display: 'none' }}
            onChange={(e) => void handleImportSyncFile(e)}
          />
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="duo-primary-btn"
              style={{ flex: 1, padding: '10px 12px', fontSize: '0.84rem' }}
              disabled={syncPin.trim().length < 4}
              onClick={() => void handleExportSync()}
            >
              <Download size={15} />
              <span>Export File</span>
            </button>
            <button
              type="button"
              className="duo-disclosure-btn"
              style={{ flex: 1, justifyContent: 'center', gap: 6, padding: '10px 12px' }}
              disabled={syncPin.trim().length < 4}
              onClick={() => importFileRef.current?.click()}
            >
              <Upload size={15} />
              <span>Import File</span>
            </button>
          </div>
          {syncStatus && (
            <p style={{ margin: 0, fontSize: '0.78rem', fontWeight: 600, color: '#4f46e5' }}>
              {syncStatus}
            </p>
          )}
        </section>
      )}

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
