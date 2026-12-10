import React, { useEffect, useMemo, useRef, useState } from 'react';

interface MarkdownMessageProps {
  content: string;
  /** Pass a message ID to enable one-time ChatGPT-style visual word streaming for newly arrived replies */
  streamKey?: string;
  /** Optional callback fired periodically as streamed text grows (e.g. to keep chat scrolled down) */
  onStreamTick?: () => void;
  /** Fired once streaming finishes (or immediately if message does not need streaming) */
  onStreamComplete?: () => void;
}

const streamedIds = new Set<string>();

export function hasStreamedMessage(id?: string): boolean {
  return Boolean(id && streamedIds.has(id));
}

export function isFreshMessageId(id?: string): boolean {
  if (!id) return false;
  const match = id.match(/^(\d{13})/);
  if (!match) return false;
  const ts = Number(match[1]);
  return Number.isFinite(ts) && Math.abs(Date.now() - ts) < 4000;
}

const INLINE_TOKEN_RE =
  /(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*)/g;

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  INLINE_TOKEN_RE.lastIndex = 0;
  while ((match = INLINE_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    if (match[2] && match[3]) {
      // Safe [label](https://...) link
      nodes.push(
        <a
          key={`${keyPrefix}-a-${idx}`}
          href={match[3]}
          target="_blank"
          rel="noopener noreferrer"
          className="md-link"
        >
          {match[2]}
        </a>
      );
    } else if (match[4]) {
      // Inline `code`
      nodes.push(
        <code key={`${keyPrefix}-c-${idx}`} className="md-inline-code">
          {match[4]}
        </code>
      );
    } else if (match[5]) {
      // **bold**
      nodes.push(<strong key={`${keyPrefix}-b-${idx}`}>{match[5]}</strong>);
    } else if (match[6]) {
      // *italic*
      nodes.push(<em key={`${keyPrefix}-i-${idx}`}>{match[6]}</em>);
    }

    lastIndex = INLINE_TOKEN_RE.lastIndex;
    idx += 1;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes.length > 0 ? nodes : [text];
}

/**
 * Lightweight, zero-dependency, 100% XSS-safe Markdown renderer for FormBuddy chat bubbles.
 * Supports headings, paragraphs, bullet & numbered lists, blockquotes, fenced code blocks,
 * bold, italic, inline code, and safe http(s) links.
 */
export const MarkdownMessage: React.FC<MarkdownMessageProps> = ({
  content,
  streamKey,
  onStreamTick,
  onStreamComplete,
}) => {
  const tokens = useMemo(() => content.match(/\S+\s*/g) ?? [content], [content]);
  const onStreamTickRef = useRef(onStreamTick);
  onStreamTickRef.current = onStreamTick;
  const onStreamCompleteRef = useRef(onStreamComplete);
  onStreamCompleteRef.current = onStreamComplete;

  // Lock whether this specific mounted message should stream ONCE (never re-triggers on parent re-renders)
  const shouldStreamRef = useRef<boolean | null>(null);
  if (shouldStreamRef.current === null) {
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (
      !streamKey ||
      streamedIds.has(streamKey) ||
      !isFreshMessageId(streamKey) ||
      reducedMotion ||
      tokens.length <= 1
    ) {
      if (streamKey) streamedIds.add(streamKey);
      shouldStreamRef.current = false;
    } else {
      streamedIds.add(streamKey);
      shouldStreamRef.current = true;
    }
  }
  const shouldStream = shouldStreamRef.current;

  const [visibleCount, setVisibleCount] = useState<number>(() =>
    shouldStream ? 1 : tokens.length
  );

  useEffect(() => {
    if (!shouldStream) {
      setVisibleCount(tokens.length);
      onStreamCompleteRef.current?.();
      return;
    }

    // Adaptive step so short replies feel lively word-by-word and long CVs finish smoothly in ~1.5-2s
    const step = tokens.length > 120 ? 4 : tokens.length > 65 ? 2 : 1;
    const intervalMs = tokens.length > 65 ? 22 : 28;
    let current = 1;

    const timer = window.setInterval(() => {
      current = Math.min(tokens.length, current + step);
      setVisibleCount(current);
      onStreamTickRef.current?.();
      if (current >= tokens.length) {
        window.clearInterval(timer);
        onStreamCompleteRef.current?.();
      }
    }, intervalMs);

    return () => {
      window.clearInterval(timer);
    };
  }, [shouldStream, tokens.length]);

  const isStreamingNow = shouldStream && visibleCount < tokens.length;
  const displayedContent = isStreamingNow ? tokens.slice(0, visibleCount).join('') : content;

  const lines = displayedContent.replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];

  let i = 0;
  let blockIdx = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block ```
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push(
        <pre key={`b-${blockIdx++}`} className="md-code-block">
          <code>{codeLines.join('\n')}</code>
        </pre>
      );
      continue;
    }

    // Heading (#, ##, ###)
    const headingMatch = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <div key={`b-${blockIdx++}`} className="md-heading">
          {renderInline(headingMatch[2], `h-${blockIdx}`)}
        </div>
      );
      i += 1;
      continue;
    }

    // Blockquote (> ...)
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push(
        <blockquote key={`b-${blockIdx++}`} className="md-quote">
          {quoteLines.map((ql, qIdx) => (
            <div key={qIdx}>{renderInline(ql, `q-${blockIdx}-${qIdx}`)}</div>
          ))}
        </blockquote>
      );
      continue;
    }

    // Unordered list (- or *)
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`b-${blockIdx++}`} className="md-list">
          {items.map((item, liIdx) => (
            <li key={liIdx}>{renderInline(item, `ul-${blockIdx}-${liIdx}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list (1. ...)
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={`b-${blockIdx++}`} className="md-list md-olist">
          {items.map((item, liIdx) => (
            <li key={liIdx}>{renderInline(item, `ol-${blockIdx}-${liIdx}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    // Regular paragraph (group contiguous plain lines)
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('```') &&
      !lines[i].trim().startsWith('>') &&
      !/^#{1,3}\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim()) &&
      !/^\d+[.)]\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }

    blocks.push(
      <p key={`b-${blockIdx++}`} className="md-para">
        {paraLines.map((pl, pIdx) => (
          <React.Fragment key={pIdx}>
            {pIdx > 0 && <br />}
            {renderInline(pl, `p-${blockIdx}-${pIdx}`)}
          </React.Fragment>
        ))}
      </p>
    );
  }

  return (
    <div className={`md-msg ${isStreamingNow ? 'is-streaming' : ''}`}>
      {blocks}
      {isStreamingNow && <span className="md-stream-cursor" aria-hidden="true" />}
    </div>
  );
};
