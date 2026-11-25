import React, { useState } from 'react';
import { Check, Copy, Lock, MessageCirclePlus, Plus, Trash2, X } from 'lucide-react';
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
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1500);
    }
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
    <div className="page-scroll">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <h1 className="page-title" style={{ margin: 0 }}>My Info</h1>
        <button
          type="button"
          className="buddy-primary-pill"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '8px 12px', fontSize: '0.82rem' }}
          aria-label="Add new saved info"
          onClick={() => setShowAddForm((v) => !v)}
        >
          {showAddForm ? <X size={15} /> : <Plus size={15} />}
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
              return (
                <div key={entry.key} className="info-row">
                  <div className="info-row-head">
                    <span>{entry.label}</span>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <button
                        type="button"
                        className={`info-copy-btn ${isCopied ? 'copied' : ''}`}
                        aria-label={`Copy ${entry.label}`}
                        onClick={() => void handleCopyValue(entry.key, entry.value)}
                      >
                        {isCopied ? <Check size={12} /> : <Copy size={12} />}
                        <span>{isCopied ? 'Copied' : 'Copy'}</span>
                      </button>
                      <button
                        type="button"
                        className="mini-icon-btn"
                        aria-label={`Remove ${entry.label}`}
                        onClick={() => onDelete(entry.key)}
                      >
                        <Trash2 size={14} />
                      </button>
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
    </div>
  );
};
