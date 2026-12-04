export const BLUEPRINT_LIMITS = {
  NAME_MAX: 100,
  TAGLINE_MAX: 200,
  INDUSTRY_MAX: 80,
  PROBLEM_MAX: 600,
  TITLE_MAX: 160,
  SHORT_TITLE_MAX: 140,
  SUMMARY_MAX: 500,
  CHECKIN_INPUT_MAX: 2000,
  AI_SUMMARY_MAX: 1000,
  NEXT_ACTION_MAX: 300,
  OUTCOME_MAX: 400,
  AUDIT_SUMMARY_MAX: 320,
  REPORT_SUMMARY_MAX: 4000,
  ATTACHMENT_NAME_MAX: 140,
} as const;

export function sanitizeText(value: string, maxLength: number): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLength);
}

export function sanitizeMultilineText(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

export function makeSafeId(prefix: string): string {
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${randomPart}`.replace(/[^a-zA-Z0-9_-]/g, '');
}
