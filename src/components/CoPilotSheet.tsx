import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Save,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { CoPilotActionResponse, HydratedFieldMapping } from '../types/copilot';

interface CoPilotSheetProps {
  isOpen: boolean;
  onToggle: () => void;
  isBusy: boolean;
  layer1LatencyMs: number | null;
  layer2LatencyMs: number | null;
  lastResponse: CoPilotActionResponse | null;
  appliedMappings: HydratedFieldMapping[];
  onRunAutoFill: (userHint?: string) => void;
  onHighlightField: (selector: string) => void;
  onSaveMissingField: (key: string, label: string, value: string, selector?: string) => void;
  onChipClick: (chip: string) => void;
}

export const CoPilotSheet: React.FC<CoPilotSheetProps> = ({
  isOpen,
  onToggle,
  isBusy,
  layer1LatencyMs,
  layer2LatencyMs,
  lastResponse,
  appliedMappings,
  onRunAutoFill,
  onHighlightField,
  onSaveMissingField,
  onChipClick,
}) => {
  const [missingValue, setMissingValue] = useState('');

  const vaultCount = appliedMappings.filter((m) => !m.is_ai_generated).length;
  const aiCount = appliedMappings.filter((m) => m.is_ai_generated).length;

  const handleSaveMissing = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lastResponse?.missing_field || !missingValue.trim()) return;
    const prettyLabel = lastResponse.missing_field
      .toLowerCase()
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
    onSaveMissingField(
      lastResponse.missing_field,
      prettyLabel,
      missingValue.trim(),
      lastResponse.target_field_id
    );
    setMissingValue('');
  };

  return (
    <>
      {!isOpen && (
        <button
          type="button"
          className="copilot-fab"
          onClick={() => {
            onToggle();
            if (appliedMappings.length === 0) onRunAutoFill();
          }}
        >
          <Sparkles size={20} />
          <span>Auto-Fill Co-Pilot</span>
        </button>
      )}

      {isOpen && (
        <aside className="copilot-sheet" aria-label="Form Co-Pilot">
          <div className="sheet-header" onClick={onToggle}>
            <div className="sheet-title">
              <Sparkles size={18} className="accent-icon" />
              <span>Stateless Co-Pilot</span>
              <span className="pill-privacy">
                <ShieldCheck size={12} /> Zero-PII
              </span>
            </div>
            <button type="button" className="icon-btn" aria-label="Collapse Co-Pilot">
              {isOpen ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
            </button>
          </div>

          <div className="sheet-body">
            <div className="sheet-actions-row">
              <button
                type="button"
                className="btn-autofill"
                disabled={isBusy}
                onClick={() => onRunAutoFill()}
              >
                <Zap size={16} />
                <span>{isBusy ? 'Scanning & Filling...' : 'Scan & Auto-Fill Form'}</span>
              </button>

              {appliedMappings.length > 0 && (
                <div className="safety-counters">
                  <span className="badge-green">{vaultCount} Vault</span>
                  <span className="badge-yellow">{aiCount} AI</span>
                </div>
              )}
            </div>

            {(layer1LatencyMs !== null || layer2LatencyMs !== null) && (
              <div className="telemetry-row">
                {layer1LatencyMs !== null && <span>Layer 1: {layer1LatencyMs}ms ($0)</span>}
                {layer2LatencyMs !== null && <span>Layer 2: {layer2LatencyMs}ms</span>}
              </div>
            )}

            {lastResponse && (
              <div className="copilot-prompt-box">
                <p>{lastResponse.short_prompt}</p>

                {lastResponse.suggested_chips && lastResponse.suggested_chips.length > 0 && (
                  <div className="chips-row">
                    {lastResponse.suggested_chips.map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        className="chip-btn"
                        onClick={() => onChipClick(chip)}
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                )}

                {lastResponse.action === 'ASK_USER' && lastResponse.missing_field && (
                  <form className="auto-learn-form" onSubmit={handleSaveMissing}>
                    <input
                      type="text"
                      value={missingValue}
                      onChange={(e) => setMissingValue(e.target.value)}
                      placeholder={`Enter ${lastResponse.missing_field.toLowerCase().replace(/_/g, ' ')}...`}
                    />
                    <button type="submit" className="btn-save-vault">
                      <Save size={14} />
                      <span>Save & Fill</span>
                    </button>
                  </form>
                )}
              </div>
            )}

            {appliedMappings.length > 0 && (
              <div className="filled-list">
                <div className="filled-list-title">Tap any field to scroll & highlight</div>
                <div className="filled-chips">
                  {appliedMappings.map((item) => (
                    <button
                      key={item.selector}
                      type="button"
                      className={`field-chip ${item.is_ai_generated ? 'is-ai' : 'is-vault'}`}
                      onClick={() => onHighlightField(item.selector)}
                    >
                      <Crosshair size={12} />
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>
      )}
    </>
  );
};
