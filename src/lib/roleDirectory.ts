import type { ActiveWorkspaceRole, RoleAssignment } from '../types/ventureos';

export const PRIMARY_ADMIN_EMAIL = 'thiyagarajanpraveen@gmail.com';

export type CanonicalFourRole = 'founder' | 'facilitator' | 'operations' | 'ceo';

export interface RoleDefinition {
  id: CanonicalFourRole;
  title: string;
  shortTitle: string;
  actionVerb: string;
  promptQuestion: string;
  composerPlaceholder: string;
  capabilities: string[];
  dataScope: string;
  starterPrompts: string[];
}

export const FOUR_AI_ROLES: RoleDefinition[] = [
  {
    id: 'founder',
    title: 'Student / Founder',
    shortTitle: 'Founder',
    actionVerb: 'Contribute',
    promptQuestion: 'What have you done for your mission today?',
    composerPlaceholder: 'Message VentureOS or attach work...',
    capabilities: [
      'Submit work, voice notes, photos and bills.',
      'Understand personal startup progress.',
      'Ask what to work on next.',
    ],
    dataScope: 'Own startup(s) and authorised team records.',
    starterPrompts: [
      'Log today’s customer discovery work and next tasks',
      'What should I work on next for my current stage?',
      'Summarize my startup progress and open blockers',
    ],
  },
  {
    id: 'facilitator',
    title: 'Facilitator / Chief Facilitator',
    shortTitle: 'Facilitator',
    actionVerb: 'Execute & Review',
    promptQuestion: "What happened in today's session?",
    composerPlaceholder: 'Record a session or ask about blockers...',
    capabilities: [
      'Record sessions, mentoring and interventions.',
      'Ask about startup progress and blockers.',
      'Verify evidence and review reports.',
    ],
    dataScope: 'Authorised startup portfolio and programme records.',
    starterPrompts: [
      'The mentor reviewed their prototype. Schedule a follow-up for next week.',
      'Summarize progress and active blockers across the portfolio',
      'Which startups have pending evidence or stage-gate reviews?',
    ],
  },
  {
    id: 'operations',
    title: 'CampusX Coordinator',
    shortTitle: 'Coordinator',
    actionVerb: 'Operate',
    promptQuestion: 'What operational updates do we have today?',
    composerPlaceholder: 'Record attendance, bills, or operations...',
    capabilities: [
      'Record attendance and operational activities.',
      'Update expenditure and documentation.',
      'Follow up on missing information.',
      'Prepare reporting data.',
    ],
    dataScope: 'Assigned programme operations, records and supporting documents.',
    starterPrompts: [
      'Which startups have missing evidence or unreviewed expenses?',
      'Prepare a programme operations and documentation summary',
      'Programme-wide announcement: Please submit weekly attendance and bills by Friday.',
    ],
  },
  {
    id: 'ceo',
    title: 'GIEC CEO',
    shortTitle: 'GIEC CEO',
    actionVerb: 'Oversee',
    promptQuestion: 'What is happening across the Venture Centre?',
    composerPlaceholder: 'Ask about weekly progress, risks, or spend...',
    capabilities: [
      'Ask for monthly and weekly progress.',
      'Check individual startup status.',
      'Review attendance and programme execution.',
      'Identify inactive teams and risks.',
      'Ask about expenditure and outcomes.',
      'Request reports and explanations.',
      'Give directions or request follow-ups.',
    ],
    dataScope: 'Venture Centre-wide visibility and authorised oversight actions.',
    starterPrompts: [
      'Give me a Venture Centre progress and execution overview',
      'Which teams are inactive or carrying high execution risk?',
      'Summarize expenditure, pending approvals, and startup outcomes',
    ],
  },
];

export const ALL_WORKSPACE_ROLES: CanonicalFourRole[] = [
  'founder',
  'facilitator',
  'operations',
  'ceo',
];

export const ASSIGNABLE_STAFF_ROLES: Array<{
  id: Exclude<CanonicalFourRole, 'founder'>;
  label: string;
  actionVerb: string;
  description: string;
}> = [
  {
    id: 'facilitator',
    label: 'Facilitator / Chief Facilitator',
    actionVerb: 'Execute & Review',
    description: 'Record sessions, mentoring & interventions, verify evidence, and review reports.',
  },
  {
    id: 'operations',
    label: 'CampusX Coordinator',
    actionVerb: 'Operate',
    description: 'Record attendance & operations, update expenditure & docs, and prepare reporting data.',
  },
  {
    id: 'ceo',
    label: 'GIEC CEO',
    actionVerb: 'Oversee',
    description: 'Venture Centre-wide visibility, risk review, expenditure oversight, and follow-up directions.',
  },
];

export function toCanonicalFourRole(role: ActiveWorkspaceRole | string | null | undefined): CanonicalFourRole {
  switch (role) {
    case 'facilitator':
    case 'mentor':
      return 'facilitator';
    case 'operations':
    case 'finance':
      return 'operations';
    case 'ceo':
    case 'admin':
      return 'ceo';
    default:
      return 'founder';
  }
}

export function getRoleDefinition(role: ActiveWorkspaceRole | string | null | undefined): RoleDefinition {
  const canonical = toCanonicalFourRole(role);
  return FOUR_AI_ROLES.find((r) => r.id === canonical) ?? FOUR_AI_ROLES[0];
}

export function normalizeAssignmentEmail(email: string | null | undefined): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

export function isValidEmailFormat(email: string): boolean {
  const clean = normalizeAssignmentEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) && clean.length <= 120;
}

export function makeRoleAssignmentId(email: string): string {
  const slug = normalizeAssignmentEmail(email).replace(/[^a-z0-9]/g, '_');
  return `ra_${slug}`.slice(0, 125);
}

export const SUPER_ADMIN_EMAILS = [
  'thiyagarajanpraveen@gmail.com',
];

export function isPrimaryAdminEmail(email: string | null | undefined): boolean {
  const norm = normalizeAssignmentEmail(email);
  return SUPER_ADMIN_EMAILS.includes(norm);
}

const DESIGNATED_CONSOLE_STAFF_ROLES: ReadonlySet<string> = new Set([
  'admin',
  'ceo',
  'facilitator',
  'operations',
]);

export function canAccessSuperAdminConsole(options: {
  email?: string | null;
  emailVerified?: boolean;
  assignment?: RoleAssignment | null;
}): boolean {
  const normalized = normalizeAssignmentEmail(options.email);
  if (!normalized || options.emailVerified === false) {
    return false;
  }
  if (isPrimaryAdminEmail(normalized)) {
    return true;
  }
  if (
    options.assignment &&
    options.assignment.status === 'active' &&
    normalizeAssignmentEmail(options.assignment.email) === normalized &&
    DESIGNATED_CONSOLE_STAFF_ROLES.has(options.assignment.role)
  ) {
    return true;
  }
  return false;
}

export function getRoleLabel(role: ActiveWorkspaceRole): string {
  return getRoleDefinition(role).title;
}

export function getAllowedRolesForCaller(options: {
  isDemo: boolean;
  email?: string | null;
  emailVerified?: boolean;
  assignment?: RoleAssignment | null;
}): CanonicalFourRole[] {
  if (options.isDemo) {
    return ALL_WORKSPACE_ROLES;
  }

  const normalized = normalizeAssignmentEmail(options.email);
  if (options.emailVerified !== false && isPrimaryAdminEmail(normalized)) {
    return ALL_WORKSPACE_ROLES;
  }

  if (
    options.assignment &&
    options.assignment.status === 'active' &&
    normalizeAssignmentEmail(options.assignment.email) === normalized
  ) {
    if (options.assignment.role === 'admin') {
      return ALL_WORKSPACE_ROLES;
    }
    const mapped = toCanonicalFourRole(options.assignment.role);
    if (mapped === 'founder') return ['founder'];
    return ['founder', mapped];
  }

  return ['founder'];
}
