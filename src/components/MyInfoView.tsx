import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  MessageCirclePlus,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { hapticSnap, hapticSuccess, hapticWarning } from '../services/androidFeel';
import {
  deleteEncryptedCloudSync,
  generateSyncCode,
  loadSavedSyncCode,
  pullEncryptedCloudSync,
  pushEncryptedCloudSync,
} from '../services/cloudSync';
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
  onSyncImported?: () => void;
  onNotifyMemory?: (
    kind: 'saved' | 'edited' | 'deleted',
    message: string,
    undoEntry?: VaultEntry
  ) => void;
}

const SECTIONS: Array<{ id: VaultEntry['category']; title: string }> = [
  { id: 'personal', title: 'About Me' },
  { id: 'academic', title: 'School' },
  { id: 'professional', title: 'My Stories & Links' },
  { id: 'custom', title: 'Saved Along the Way' },
  { id: 'secure', title: '🔒 Ultra-Secure Inputs (Masked & On-Device)' },
];

export const MyInfoView: React.FC<MyInfoViewProps> = ({
  entries,
  onUpsert,
  onDelete,
  onAddByChatting,
  onSyncImported,
  onNotifyMemory,
}) => {
  const [showAddForm, setShowAddForm] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newValue, setNewValue] = useState('');
  const [newCategory, setNewCategory] = useState<VaultEntry['category']>('personal');
  const [quickAddSection, setQuickAddSection] = useState<VaultEntry['category'] | null>(null);
  const [quickLabel, setQuickLabel] = useState('');
  const [quickValue, setQuickValue] = useState('');
  const [justAddedKey, setJustAddedKey] = useState<string | null>(null);
  const editedBeforeFocusRef = useRef<Record<string, string>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [revealedKeys, setRevealedKeys] = useState<Record<string, boolean>>({});
  const [undoEntry, setUndoEntry] = useState<VaultEntry | null>(null);
  const [showSync, setShowSync] = useState(false);
  const [syncCode, setSyncCode] = useState(() => loadSavedSyncCode());
  const [syncPin, setSyncPin] = useState('');
  const [isSyncBusy, setIsSyncBusy] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [showFileTransfer, setShowFileTransfer] = useState(false);

  const confirmTimerRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const importFileRef = useRef<HTMLInputElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const handleCloudPush = async () => {
    setIsSyncBusy(true);
    setSyncStatus(null);
    try {
      const activeCode = syncCode.trim() || generateSyncCode();
      if (!syncCode.trim()) setSyncCode(activeCode);
      const res = await pushEncryptedCloudSync(activeCode, syncPin);
      hapticSuccess();
      setSyncStatus(
        `☁️ Encrypted & saved ${res.profileCount} profile${res.profileCount === 1 ? '' : 's'}! Enter code ${activeCode} + your PIN on any other PC, phone, or Extension.`
      );
      onNotifyMemory?.('saved', 'Encrypted cloud backup saved');
    } catch (err) {
      setSyncStatus(err instanceof Error ? err.message : 'Cloud backup failed.');
    } finally {
      setIsSyncBusy(false);
    }
  };

  const handleCloudPull = async () => {
    setIsSyncBusy(true);
    setSyncStatus(null);
    try {
      const res = await pullEncryptedCloudSync(syncCode, syncPin);
      hapticSuccess();
      onSyncImported?.();
      setSyncStatus(
        `✅ Unlocked & synced ${res.importedEntriesCount} saved items across ${res.profileCount} profile${res.profileCount === 1 ? '' : 's'}!`
      );
      onNotifyMemory?.('saved', `Synced ${res.importedEntriesCount} items from cloud`);
    } catch (err) {
      setSyncStatus(err instanceof Error ? err.message : 'Could not unlock cloud backup.');
    } finally {
      setIsSyncBusy(false);
    }
  };

  const handleCloudDelete = async () => {
    setIsSyncBusy(true);
    setSyncStatus(null);
    try {
      await deleteEncryptedCloudSync(syncCode);
      hapticWarning();
      setSyncStatus('🗑️ Permanently deleted your encrypted cloud backup.');
      onNotifyMemory?.('deleted', 'Cloud backup deleted');
    } catch (err) {
      setSyncStatus(err instanceof Error ? err.message : 'Could not delete cloud backup.');
    } finally {
      setIsSyncBusy(false);
    }
  };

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
    if (onNotifyMemory) {
      onNotifyMemory('deleted', `Removed "${entry.label}" from My Info`, entry);
    } else {
      setUndoEntry(entry);
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = window.setTimeout(() => {
        setUndoEntry((prev) => (prev?.key === entry.key ? null : prev));
      }, 5500);
    }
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

    const finalKey = key || `CUSTOM_${Date.now()}`;
    hapticSuccess();
    onUpsert({
      key: finalKey,
      label,
      value,
      category: newCategory,
    });
    setJustAddedKey(finalKey);
    window.setTimeout(() => setJustAddedKey((k) => (k === finalKey ? null : k)), 1500);
    onNotifyMemory?.('saved', `Saved "${label}" to My Info`);
    setNewLabel('');
    setNewValue('');
    setShowAddForm(false);
  };

  const handleSectionQuickAdd = (category: VaultEntry['category'], e: React.FormEvent) => {
    e.preventDefault();
    const label = quickLabel.trim();
    const value = quickValue.trim();
    if (!label || !value) return;

    const key = label
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_|_$/g, '');

    const finalKey = key || `CUSTOM_${Date.now()}`;
    hapticSuccess();
    onUpsert({
      key: finalKey,
      label,
      value,
      category,
    });
    setJustAddedKey(finalKey);
    window.setTimeout(() => setJustAddedKey((k) => (k === finalKey ? null : k)), 1500);
    onNotifyMemory?.('saved', `Saved "${label}" to My Info`);
    setQuickLabel('');
    setQuickValue('');
  };

  const handleOpenFabAdd = () => {
    hapticSnap();
    setShowAddForm(true);
    scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div ref={scrollContainerRef} className="page-scroll screen-enter my-info-page">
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
        const isQuickAddingHere = quickAddSection === section.id;

        return (
          <section
            key={section.id}
            className={`info-section-card ${isSecureSection ? 'is-secure-section' : ''}`}
          >
            <div className="info-section-head">
              <h3>
                {section.title}
                {items.length > 0 && <span className="info-section-count">{items.length}</span>}
              </h3>
              <button
                type="button"
                className={`section-quick-add-btn ${isQuickAddingHere ? 'active' : ''}`}
                aria-label={`Quick add to ${section.title}`}
                title={`Quick add key-value to ${section.title}`}
                onClick={() => {
                  hapticSnap();
                  setQuickAddSection((cur) => (cur === section.id ? null : section.id));
                  setQuickLabel('');
                  setQuickValue('');
                }}
              >
                {isQuickAddingHere ? <X size={14} /> : <Plus size={14} />}
              </button>
            </div>

            {isQuickAddingHere && (
              <form
                className="section-inline-add-form"
                onSubmit={(e) => handleSectionQuickAdd(section.id, e)}
              >
                <input
                  type="text"
                  className="section-inline-input key"
                  placeholder={isSecureSection ? 'e.g. Passport No' : 'Key (e.g. City)'}
                  value={quickLabel}
                  onChange={(e) => setQuickLabel(e.target.value)}
                  autoFocus
                />
                <input
                  type={isSecureSection ? 'password' : 'text'}
                  className="section-inline-input val"
                  placeholder={isSecureSection ? 'Private value…' : 'Value…'}
                  value={quickValue}
                  onChange={(e) => setQuickValue(e.target.value)}
                />
                <button
                  type="submit"
                  className="mirrored-confirm-btn"
                  style={{ width: 34, height: 34, borderRadius: 10 }}
                  disabled={!quickLabel.trim() || !quickValue.trim()}
                  aria-label="Save pair"
                  title="Save key-value pair"
                >
                  <Check size={16} strokeWidth={2.8} />
                </button>
              </form>
            )}

            {items.length === 0 && !isQuickAddingHere && (
              <p style={{ margin: 0, fontSize: '0.78rem', color: '#94a3b8', lineHeight: 1.4 }}>
                {isSecureSection
                  ? 'No ultra-secure items yet — tap + above to mask extra-sensitive details on-device.'
                  : 'Empty — tap + above to quickly add a key-value pair.'}
              </p>
            )}
            {items.map((entry) => {
              const isCopied = copiedKey === entry.key;
              const isConfirming = confirmDeleteKey === entry.key;
              const isMasked = isSecureSection && !revealedKeys[entry.key];
              return (
                <div
                  key={entry.key}
                  className={`info-row ${justAddedKey === entry.key ? 'just-added' : ''}`}
                >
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
                    onFocus={() => {
                      editedBeforeFocusRef.current[entry.key] = entry.value;
                    }}
                    onChange={(e) => onUpsert({ ...entry, value: e.target.value })}
                    onBlur={(e) => {
                      const prevVal = editedBeforeFocusRef.current[entry.key];
                      if (prevVal !== undefined && prevVal.trim() !== e.target.value.trim()) {
                        onNotifyMemory?.('edited', `Updated "${entry.label}" in My Info`);
                      }
                    }}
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

      {/* Zero-Knowledge Encrypted Cloud Sync (Sync Code + Master PIN) */}
      <button
        type="button"
        className="duo-disclosure-btn"
        onClick={() => setShowSync((v) => !v)}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
          <Cloud size={15} color="#4f46e5" />
          <span>Sync Across Devices (Encrypted Cloud)</span>
        </span>
        {showSync ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>

      {showSync && (
        <section className="info-section-card sync-cloud-card">
          <h3>🔒 Zero-Knowledge Cloud Sync</h3>
          <p style={{ margin: 0, fontSize: '0.79rem', color: 'var(--muted)', lineHeight: 1.45 }}>
            Your browser encrypts ALL profiles with <strong>AES-256-GCM</strong> using your Master
            PIN <em>before</em> uploading. Nobody — not even RapidFill — can read your data without
            your PIN.
          </p>

          <div className="field-group">
            <label htmlFor="cloud-sync-code">Private Sync Code</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                id="cloud-sync-code"
                type="text"
                placeholder="RF-XXXX-XXXX-XXXX"
                value={syncCode}
                onChange={(e) => setSyncCode(e.target.value.toUpperCase())}
                style={{ flex: 1, fontFamily: 'monospace', fontWeight: 700, letterSpacing: '0.03em' }}
              />
              <button
                type="button"
                className="ic-secondary-btn"
                style={{ padding: '6px 9px', fontSize: '0.73rem' }}
                title="Generate new private Sync Code"
                onClick={() => {
                  hapticSnap();
                  setSyncCode(generateSyncCode());
                }}
              >
                <RefreshCw size={12} />
                <span>New</span>
              </button>
              {syncCode.trim() && (
                <button
                  type="button"
                  className="ic-secondary-btn"
                  style={{ padding: '6px 9px', fontSize: '0.73rem' }}
                  title="Copy Sync Code"
                  onClick={() => void handleCopyValue('__SYNC_CODE__', syncCode.trim())}
                >
                  {copiedKey === '__SYNC_CODE__' ? <Check size={12} color="#059669" /> : <Copy size={12} />}
                </button>
              )}
            </div>
          </div>

          <div className="field-group">
            <label htmlFor="sync-pin">Master PIN / Passphrase (4+ chars — never leaves device)</label>
            <input
              id="sync-pin"
              type="password"
              placeholder="Choose or enter your secret PIN…"
              value={syncPin}
              onChange={(e) => setSyncPin(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="duo-primary-btn"
              style={{ flex: 1, padding: '10px 12px', fontSize: '0.8rem' }}
              disabled={isSyncBusy || syncPin.trim().length < 4}
              onClick={() => void handleCloudPush()}
            >
              <Upload size={14} />
              <span>{isSyncBusy ? 'Encrypting…' : 'Save to Cloud'}</span>
            </button>
            <button
              type="button"
              className="duo-disclosure-btn"
              style={{ flex: 1, justifyContent: 'center', gap: 6, padding: '10px 12px', fontSize: '0.8rem' }}
              disabled={isSyncBusy || !syncCode.trim() || syncPin.trim().length < 4}
              onClick={() => void handleCloudPull()}
            >
              <Download size={14} />
              <span>Pull &amp; Unlock</span>
            </button>
          </div>

          {syncCode.trim() && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                className="ic-skip-btn"
                style={{ fontSize: '0.72rem' }}
                onClick={() => setShowFileTransfer((v) => !v)}
              >
                <KeyRound size={11} style={{ marginRight: 4, verticalAlign: '-1px' }} />
                {showFileTransfer ? 'Hide offline file export' : 'Offline .rapidfill file export'}
              </button>
              <button
                type="button"
                className="ic-skip-btn"
                style={{ fontSize: '0.72rem', color: '#dc2626' }}
                disabled={isSyncBusy}
                onClick={() => void handleCloudDelete()}
              >
                Delete Cloud Backup
              </button>
            </div>
          )}

          {showFileTransfer && (
            <div style={{ display: 'flex', gap: 8, paddingTop: 6, borderTop: '1px dashed #e2e8f0' }}>
              <input
                ref={importFileRef}
                type="file"
                accept=".rapidfill,.formbuddy,.json"
                style={{ display: 'none' }}
                onChange={(e) => void handleImportSyncFile(e)}
              />
              <button
                type="button"
                className="ic-secondary-btn"
                style={{ flex: 1, justifyContent: 'center', fontSize: '0.75rem' }}
                disabled={syncPin.trim().length < 4}
                onClick={() => void handleExportSync()}
              >
                <Download size={13} />
                <span>Export File</span>
              </button>
              <button
                type="button"
                className="ic-secondary-btn"
                style={{ flex: 1, justifyContent: 'center', fontSize: '0.75rem' }}
                disabled={syncPin.trim().length < 4}
                onClick={() => importFileRef.current?.click()}
              >
                <Upload size={13} />
                <span>Import File</span>
              </button>
            </div>
          )}

          {syncStatus && (
            <p style={{ margin: 0, fontSize: '0.76rem', fontWeight: 700, color: '#4338ca', lineHeight: 1.4 }}>
              {syncStatus}
            </p>
          )}
        </section>
      )}

      {/* Floating Quick-Add + FAB */}
      <button
        type="button"
        className="my-info-fab"
        aria-label="Add new detail"
        title="Add new key-value detail"
        onClick={handleOpenFabAdd}
      >
        <Plus size={22} strokeWidth={2.6} />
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
