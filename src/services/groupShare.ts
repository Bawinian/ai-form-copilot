export interface GroupShareInput {
  title: string;
  url: string;
  deadline?: string;
}

/**
 * Formats a clean, student-friendly scholarship card ready to paste
 * into WhatsApp, Telegram, Discord, or university study groups.
 */
export function buildScholarshipGroupShareText({ title, url, deadline }: GroupShareInput): string {
  const lines = [
    `🎓 ${title || 'Scholarship Application'}`,
    deadline ? `📅 Deadline: ${deadline}` : null,
    `🔗 Apply here: ${url}`,
    `🦉 Tip: Fill it in seconds with RapidFill (https://rapidfill.pages.dev) — free, private & zero auto-submit.`,
  ].filter(Boolean);

  return lines.join('\n');
}

export async function copyScholarshipGroupShare(input: GroupShareInput): Promise<boolean> {
  const text = buildScholarshipGroupShareText(input);
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
