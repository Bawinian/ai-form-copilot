import React, { useEffect } from 'react';
import { Check, Pencil, RotateCcw, Trash2, X } from 'lucide-react';
import type { VaultEntry } from '../types/copilot';

export interface MemoryToastData {
  id: number;
  kind: 'saved' | 'edited' | 'deleted';
  message: string;
  undoEntry?: VaultEntry;
}

interface MemoryToastProps {
  toast: MemoryToastData | null;
  onDismiss: () => void;
  onUndo?: (entry: VaultEntry) => void;
}

/**
 * Non-blocking floating toast notification for My Info memory saves, edits, and deletions.
 * Shared across BOTH the Chrome/Edge Side Panel extension and the normal Web App.
 */
export const MemoryToast: React.FC<MemoryToastProps> = ({ toast, onDismiss, onUndo }) => {
  useEffect(() => {
    if (!toast) return;
    const ms = toast.undoEntry ? 5500 : 3200;
    const timer = window.setTimeout(onDismiss, ms);
    return () => window.clearTimeout(timer);
  }, [toast, onDismiss]);

  if (!toast) return null;

  return (
    <div className={`memory-toast-pill kind-${toast.kind}`} role="status" aria-live="polite">
      <span className="memory-toast-icon">
        {toast.kind === 'saved' ? (
          <Check size={13} strokeWidth={2.8} />
        ) : toast.kind === 'edited' ? (
          <Pencil size={12} />
        ) : (
          <Trash2 size={12} />
        )}
      </span>
      <span className="memory-toast-msg">{toast.message}</span>
      {toast.undoEntry && onUndo && (
        <button
          type="button"
          className="memory-toast-undo"
          onClick={() => {
            onUndo(toast.undoEntry!);
            onDismiss();
          }}
        >
          <RotateCcw size={11} />
          <span>Undo</span>
        </button>
      )}
      <button
        type="button"
        className="memory-toast-close"
        aria-label="Dismiss notification"
        onClick={onDismiss}
      >
        <X size={12} />
      </button>
    </div>
  );
};
