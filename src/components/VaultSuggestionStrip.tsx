import React, { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, KeyRound, Trash2, X } from 'lucide-react';
import type { VaultEntry } from '../types/copilot';

interface VaultSuggestionStripProps {
  suggestions: VaultEntry[];
  onPickValue: (entry: VaultEntry) => void;
  onDeleteFromMemory?: (entry: VaultEntry) => void;
}

/**
 * Horizontally scrollable strip of 1-tap saved My Info key chips (supports mouse-wheel
 * horizontal scrolling + ‹/› micro-arrows) with inline 2-step "Forget from memory"
 * confirmation right on each chip. Shared across Extension & Web App.
 */
export const VaultSuggestionStrip: React.FC<VaultSuggestionStripProps> = ({
  suggestions,
  onPickValue,
  onDeleteFromMemory,
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollAffordances = () => {
    const el = scrollerRef.current;
    if (!el) return;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    setConfirmKey(null);
    const raf = window.requestAnimationFrame(updateScrollAffordances);
    return () => window.cancelAnimationFrame(raf);
  }, [suggestions]);

  useEffect(() => {
    window.addEventListener('resize', updateScrollAffordances);
    return () => window.removeEventListener('resize', updateScrollAffordances);
  }, []);

  if (suggestions.length === 0) return null;

  const scrollByDelta = (delta: number) => {
    scrollerRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  return (
    <div className="vault-strip-wrap">
      {canScrollLeft && (
        <button
          type="button"
          className="vault-strip-arrow left"
          aria-label="Scroll saved suggestions left"
          onClick={() => scrollByDelta(-150)}
        >
          <ChevronLeft size={13} />
        </button>
      )}

      <div
        ref={scrollerRef}
        className="compact-chip-row vault-key-chips"
        onScroll={updateScrollAffordances}
        onWheel={(e) => {
          // Convert vertical mouse wheel into effortless horizontal scroll on desktop/Windows
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && scrollerRef.current) {
            const el = scrollerRef.current;
            if (el.scrollWidth > el.clientWidth + 2) {
              el.scrollLeft += e.deltaY;
              updateScrollAffordances();
            }
          }
        }}
      >
        {suggestions.map((entry) => {
          const isConfirming = confirmKey === entry.key;
          const previewVal =
            entry.value.length > 18 ? `${entry.value.slice(0, 17)}…` : entry.value;

          if (isConfirming && onDeleteFromMemory) {
            return (
              <div key={entry.key} className="vault-chip-confirm" role="group">
                <span className="vcc-text">Forget &ldquo;{entry.label}&rdquo;?</span>
                <button
                  type="button"
                  className="vcc-btn danger"
                  onClick={() => {
                    setConfirmKey(null);
                    onDeleteFromMemory(entry);
                  }}
                >
                  <Trash2 size={10} />
                  <span>Delete</span>
                </button>
                <button
                  type="button"
                  className="vcc-btn cancel"
                  onClick={() => setConfirmKey(null)}
                >
                  Cancel
                </button>
              </div>
            );
          }

          return (
            <div key={entry.key} className="vault-suggestion-chip-shell">
              <button
                type="button"
                className="vault-suggestion-chip"
                title={`Tap to fill with ${entry.label}: ${entry.value}`}
                onClick={() => onPickValue(entry)}
              >
                <KeyRound size={10} />
                <span className="vsc-key">{entry.label}:</span>
                <span className="vsc-val">{previewVal}</span>
              </button>
              {onDeleteFromMemory && (
                <button
                  type="button"
                  className="vault-chip-del-x"
                  aria-label={`Delete ${entry.label} from saved history`}
                  title={`Forget "${entry.label}" from My Info`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmKey(entry.key);
                  }}
                >
                  <X size={10} />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {canScrollRight && (
        <button
          type="button"
          className="vault-strip-arrow right"
          aria-label="Scroll saved suggestions right"
          onClick={() => scrollByDelta(150)}
        >
          <ChevronRight size={13} />
        </button>
      )}
    </div>
  );
};
