import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Camera,
  Check,
  Link2,
  Paperclip,
  Send,
  Sparkles,
  UserRound,
} from 'lucide-react';
import type { SavedInfoItem } from '../services/chatRouter';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  linkPreview?: {
    title: string;
    domain: string;
  };
  ctaLabel?: string;
  savedItems?: SavedInfoItem[];
  suggestedChips?: string[];
}

export interface ActiveSubjectCard {
  title: string;
  domain: string;
  filledCount: number;
  totalCount: number;
}

interface ChatHomeProps {
  messages: ChatMessage[];
  activeCard: ActiveSubjectCard | null;
  isThinking: boolean;
  onSendMessage: (text: string) => void;
  onOpenSubjectCard: () => void;
  onUploadScreenshot: (file: File) => void;
}

export const ChatHome: React.FC<ChatHomeProps> = ({
  messages,
  activeCard,
  isThinking,
  onSendMessage,
  onOpenSubjectCard,
  onUploadScreenshot,
}) => {
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isThinking]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || isThinking) return;
    onSendMessage(draft.trim());
    setDraft('');
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onUploadScreenshot(file);
      e.target.value = '';
    }
  };

  const handleQuickChip = (chip: string) => {
    if (/open|card|question/i.test(chip) && activeCard) {
      onOpenSubjectCard();
      return;
    }
    if (/paste a scholarship/i.test(chip)) {
      onSendMessage('https://innovators.org/fellowship — Can you help me apply to this?');
      return;
    }
    onSendMessage(chip);
  };

  return (
    <div className="chat-screen">
      {/* Living Object Mini-Card when a form is tucked back into chat */}
      {activeCard && (
        <div
          className="docked-mini-card"
          role="button"
          tabIndex={0}
          onClick={onOpenSubjectCard}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') onOpenSubjectCard();
          }}
        >
          <div className="mini-thumb" aria-hidden="true">
            <div className="mini-thumb-bar green" />
            <div className="mini-thumb-bar green" />
            <div className="mini-thumb-bar amber" />
          </div>
          <div className="docked-mini-info">
            <div className="docked-mini-title">{activeCard.title}</div>
            <div className="docked-mini-sub">
              {activeCard.filledCount}/{activeCard.totalCount} filled • Tap to open card
            </div>
          </div>
          <ArrowRight size={16} color="#4f46e5" />
        </div>
      )}

      <div className="chat-scroll">
        {messages.length === 0 ? (
          <div className="empty-hero">
            <div className="sparkle-orb">
              <Sparkles size={26} />
            </div>
            <h1>What are we applying for today?</h1>
            <p>
              Paste a link, drop a screenshot of a flyer, or tell me something new to remember about you.
            </p>

            <div className="starter-pills">
              <button
                type="button"
                className="starter-pill"
                onClick={() =>
                  onSendMessage('https://innovators.org/fellowship — Can you help me apply to this?')
                }
              >
                <Link2 size={16} color="#4f46e5" />
                <span>Paste a scholarship or job link</span>
              </button>

              <button
                type="button"
                className="starter-pill"
                onClick={() => fileInputRef.current?.click()}
              >
                <Camera size={16} color="#4f46e5" />
                <span>Scan a flyer or screenshot</span>
              </button>

              <button
                type="button"
                className="starter-pill"
                onClick={() => onSendMessage('My academic reference is Dr. Maya Lin')}
              >
                <UserRound size={16} color="#4f46e5" />
                <span>Tell me about yourself</span>
              </button>
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className={`msg-row ${msg.role}`}>
              <div className="msg-bubble">
                {msg.linkPreview && (
                  <div className="link-preview-chip">
                    <strong>{msg.linkPreview.title}</strong>
                    <span>{msg.linkPreview.domain}</span>
                  </div>
                )}

                <div>{msg.text}</div>

                {msg.savedItems && msg.savedItems.length > 0 && (
                  <div className="saved-pills-wrap">
                    {msg.savedItems.map((item) => (
                      <span key={item.key} className="saved-info-pill">
                        <Check size={12} /> Saved {item.label}: {item.value}
                      </span>
                    ))}
                  </div>
                )}

                {msg.ctaLabel && (
                  <button type="button" className="card-cta-btn" onClick={onOpenSubjectCard}>
                    <span>{msg.ctaLabel}</span>
                    <ArrowRight size={16} />
                  </button>
                )}
              </div>

              {msg.role === 'assistant' && msg.suggestedChips && msg.suggestedChips.length > 0 && (
                <div className="chat-chips-row">
                  {msg.suggestedChips.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      className="chat-chip-btn"
                      onClick={() => handleQuickChip(chip)}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))
        )}

        {isThinking && (
          <div className="msg-row assistant">
            <div className="msg-bubble thinking-bubble">FormBuddy is typing…</div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="composer-wrap">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          style={{ display: 'none' }}
          onChange={handleFileChange}
        />
        <form className="composer-bar" onSubmit={handleSubmit}>
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Paste link, photo, or type..."
          />
          <button
            type="button"
            className="composer-icon-btn"
            aria-label="Attach screenshot or photo"
            onClick={() => fileInputRef.current?.click()}
          >
            <Paperclip size={18} />
          </button>
          <button
            type="submit"
            className="composer-send-btn"
            disabled={!draft.trim() || isThinking}
            aria-label="Send message"
          >
            <Send size={16} />
          </button>
        </form>
      </div>
    </div>
  );
};
