import React, { useState } from 'react';
import { Lock, Plus, Trash2 } from 'lucide-react';
import type { VaultEntry } from '../types/copilot';

interface VaultManagerProps {
  entries: VaultEntry[];
  onUpsert: (entry: VaultEntry) => void;
  onDelete: (key: string) => void;
}

export const VaultManager: React.FC<VaultManagerProps> = ({ entries, onUpsert, onDelete }) => {
  const [label, setLabel] = useState('');
  const [value, setValue] = useState('');
  const [category, setCategory] = useState<VaultEntry['category']>('custom');

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || !value.trim()) return;
    const key = label
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
    onUpsert({ key, label: label.trim(), category, value: value.trim() });
    setLabel('');
    setValue('');
  };

  return (
    <div className="panel-card">
      <div className="panel-header">
        <div className="panel-title-row">
          <Lock size={18} className="accent-icon" />
          <h2>Local Personal Vault</h2>
        </div>
        <p className="panel-subtitle">
          Stored strictly on-device. Only <code>{'{{TOKEN}}'}</code> keys are ever shared with Layer 2 AI.
        </p>
      </div>

      <form className="vault-add-form" onSubmit={handleAdd}>
        <input
          type="text"
          placeholder="Field Label (e.g. Student ID)"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <input
          type="text"
          placeholder="Value"
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as VaultEntry['category'])}
        >
          <option value="personal">Personal</option>
          <option value="academic">Academic</option>
          <option value="professional">Professional</option>
          <option value="custom">Custom</option>
        </select>
        <button type="submit" className="btn-primary">
          <Plus size={16} />
          <span>Add</span>
        </button>
      </form>

      <div className="vault-list">
        {entries.map((entry) => (
          <div key={entry.key} className="vault-row">
            <div className="vault-meta">
              <div className="vault-row-top">
                <strong>{entry.label}</strong>
                <code className="token-pill">{`{{${entry.key}}}`}</code>
                <span className={`cat-pill cat-${entry.category}`}>{entry.category}</span>
              </div>
              <input
                type="text"
                className="vault-inline-input"
                value={entry.value}
                onChange={(e) => onUpsert({ ...entry, value: e.target.value })}
              />
            </div>
            <button
              type="button"
              className="icon-btn danger"
              aria-label={`Delete ${entry.label}`}
              onClick={() => onDelete(entry.key)}
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
};
