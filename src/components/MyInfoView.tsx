import React from 'react';
import { Lock, MessageCirclePlus, Trash2 } from 'lucide-react';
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
  return (
    <div className="page-scroll">
      <h1 className="page-title">My Info</h1>

      <div className="privacy-banner">
        <Lock size={15} />
        <span>Stored only on your phone — never sent to AI</span>
      </div>

      {SECTIONS.map((section) => {
        const items = entries.filter((e) => e.category === section.id);
        if (items.length === 0) return null;

        return (
          <section key={section.id} className="info-section-card">
            <h3>{section.title}</h3>
            {items.map((entry) => (
              <div key={entry.key} className="info-row">
                <div className="info-row-head">
                  <span>{entry.label}</span>
                  <button
                    type="button"
                    className="mini-icon-btn"
                    aria-label={`Remove ${entry.label}`}
                    onClick={() => onDelete(entry.key)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <input
                  type="text"
                  className="info-inline-input"
                  value={entry.value}
                  onChange={(e) => onUpsert({ ...entry, value: e.target.value })}
                />
              </div>
            ))}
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
