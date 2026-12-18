import { useEffect, useState } from 'react';

export interface ProjectedProgressState {
  percent: number;
  stageText: string;
}

/**
 * Enlightened UX projected progress hook:
 * Pairs any async operation with a smooth calculated/projected percentage (8% -> 92% asymptotic curve)
 * and human-readable stage labels so users always know what is happening.
 */
export function useProjectedProgress(
  active: boolean,
  stages: string[],
  expectedMs = 2800
): ProjectedProgressState {
  const [percent, setPercent] = useState(0);

  useEffect(() => {
    if (!active) {
      setPercent(0);
      return;
    }

    const startedAt = performance.now();
    setPercent(9);

    const timer = window.setInterval(() => {
      const elapsed = performance.now() - startedAt;
      // Smooth asymptotic curve approaching 92% without ever freezing at a fake 99%
      const ratio = 1 - Math.exp((-2.3 * elapsed) / Math.max(800, expectedMs));
      const next = Math.min(92, Math.max(9, Math.round(9 + ratio * 83)));
      setPercent(next);
    }, 120);

    return () => window.clearInterval(timer);
  }, [active, expectedMs]);

  const safeStages = stages.length > 0 ? stages : ['Working…'];
  const stageIdx = Math.min(
    safeStages.length - 1,
    Math.floor((percent / 100) * safeStages.length)
  );

  return {
    percent,
    stageText: safeStages[stageIdx] ?? safeStages[0],
  };
}
