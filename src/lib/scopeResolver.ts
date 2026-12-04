import type { ActiveWorkspaceRole, ScopeType, Venture } from '../types/ventureos';

export interface ScopeVentureDescriptor {
  id: string;
  name: string;
  ownerId: string;
  founderName?: string;
  stageIndex: number;
  stageName: string;
  industry?: string;
  tagline?: string;
  programmeId?: string;
  organisationId?: string;
  memberUserIds?: string[];
  customerDiscoveryCount?: number;
  productProgressPct?: number;
  businessSummary?: string;
}

export interface ResolveScopeInput {
  message: string;
  actorUserId: string;
  actorRole: ActiveWorkspaceRole;
  organisationId: string;
  programmeId: string;
  selectedVentureId?: string | null;
  conversationActiveVentureId?: string | null;
  clientSuppliedVentureId?: string | null;
  preferredScopeMode?: 'auto' | ScopeType;
  allKnownVentures: ScopeVentureDescriptor[];
}

export type ScopeResolutionStatus = 'resolved' | 'clarification_needed' | 'blocked';

export interface ResolvedScopeResult {
  status: ScopeResolutionStatus;
  httpStatus: 200 | 403;
  scopeType: ScopeType;
  resolutionSource:
    | 'explicit_message'
    | 'workspace_selector'
    | 'conversation_context'
    | 'single_membership'
    | 'programme_scope'
    | 'portfolio_scope'
    | 'ambiguous'
    | 'unauthorized';
  targetVenture: ScopeVentureDescriptor | null;
  authorisedVentures: ScopeVentureDescriptor[];
  readOnlyVentures: ScopeVentureDescriptor[];
  allowVentureMutations: boolean;
  clarificationQuestion?: string;
  blockReason?: string;
}

export interface ReminderTimingAnalysis {
  hasReminderIntent: boolean;
  isTimingAmbiguous: boolean;
  dueLabel: string;
  clarificationQuestion?: string;
}

const PORTFOLIO_READ_ROLES = new Set<ActiveWorkspaceRole>([
  'facilitator',
  'operations',
  'ceo',
  'admin',
]);

const PORTFOLIO_SCOPED_WRITE_ROLES = new Set<ActiveWorkspaceRole>([
  'facilitator',
  'mentor',
  'operations',
  'ceo',
  'admin',
]);

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isNameMentionedInText(text: string, ventureName: string): boolean {
  const clean = ventureName.trim();
  if (clean.length < 3) return false;
  const escaped = escapeRegex(clean.toLowerCase());
  const re = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
  return re.test(text);
}

export function isUserAuthorisedForVenture(
  venture: ScopeVentureDescriptor,
  actorUserId: string,
  actorRole: ActiveWorkspaceRole,
  programmeId: string
): boolean {
  if (actorRole === 'founder') {
    if (venture.ownerId === actorUserId) return true;
    if (Array.isArray(venture.memberUserIds) && venture.memberUserIds.includes(actorUserId)) {
      return true;
    }
    return false;
  }

  if (PORTFOLIO_SCOPED_WRITE_ROLES.has(actorRole)) {
    if (!venture.programmeId) return true;
    return venture.programmeId === programmeId;
  }

  return venture.ownerId === actorUserId;
}

export function detectProgrammeScopeIntent(message: string): boolean {
  const lower = message.toLowerCase();
  const programmePatterns = [
    /\bprogramme[- ]wide\b/,
    /\bprogram[- ]wide\b/,
    /\bcohort[- ]wide\b/,
    /\bcohort announcement\b/,
    /\bannounce to (the )?(entire |whole )?(cohort|programme|program|founders|everyone|all teams)\b/,
    /\bbroadcast to (the )?(cohort|programme|program|founders)\b/,
    /\ball founders in the (cohort|programme|program)\b/,
  ];
  return programmePatterns.some((re) => re.test(lower));
}

export function detectAttendanceLogIntent(message: string): boolean {
  const lower = message.toLowerCase();
  const hasAttendanceWord = /\b(attendance|roll call|checked in|attended|present|absent|excused)\b/.test(
    lower
  );
  const hasSessionOrStatus =
    /\b(present|absent|excused|workshop|session|bootcamp|standup|check-in session|attendance)\b/.test(
      lower
    );
  const isQuestion = /^\s*(how is|what is|show|check|review|summary|summarize|report)\b/.test(lower);
  return hasAttendanceWord && hasSessionOrStatus && !isQuestion;
}

export function detectPortfolioAnalysisIntent(message: string): boolean {
  const lower = message.toLowerCase();
  const analysisVerbs =
    /\b(compar[a-z]*|analy[a-z]*|overview|summary|summarize|which startups|which teams|inactive teams|across (the )?(portfolio|startups|ventures|cohort|venture centre|venture center)|venture centre|venture center|portfolio|all authorised startups|status of all|how are the startups|monthly.*progress|weekly.*progress|missing evidence|unreviewed expenses|expenditure.*outcomes|programme execution|program execution|high.*risk)\b/;
  return analysisVerbs.test(lower);
}

export function detectMutationIntent(message: string): boolean {
  const lower = message.toLowerCase();
  return /\b(create|add|schedule|update|record|log|assign|mark|approve|complete|set a reminder|set reminder|note|change|modify|move)\b/.test(
    lower
  );
}

export function detectAmbiguousStartupDescriptor(
  message: string,
  authorisedVentures: ScopeVentureDescriptor[]
): { isAmbiguous: boolean; candidateNames: string[] } {
  const lower = message.toLowerCase();
  const categoryDescriptor =
    /\b(the|that|this|one of the|a|another)\s+(health|healthtech|biotech|hardware|energy|climate|medical|fintech|ai|cleantech|software|deep\s*tech)\s+(startup|venture|team|company)\b/i;
  const vaguePronounWithoutSelection =
    /\b(the startup|that startup|the other startup|another startup|another venture|one of the startups|either startup|both startups|all startups|every startup|the second startup|the first startup|which startup)\b/i;

  const catMatch = lower.match(categoryDescriptor);
  if (catMatch) {
    const keyword = catMatch[2].toLowerCase().replace(/\s+/g, '');
    const matches = authorisedVentures.filter((v) => {
      const hay = `${v.name} ${v.industry ?? ''} ${v.tagline ?? ''}`.toLowerCase();
      return (
        hay.includes(keyword) ||
        (keyword === 'health' && (hay.includes('med') || hay.includes('vial') || hay.includes('health'))) ||
        (keyword === 'biotech' && (hay.includes('bio') || hay.includes('med') || hay.includes('vial'))) ||
        (keyword === 'hardware' && (hay.includes('sensor') || hay.includes('grid') || hay.includes('device') || hay.includes('vial')))
      );
    });
    const candidates = matches.length > 0 ? matches : authorisedVentures;
    if (candidates.length > 1 || matches.length === 0) {
      return {
        isAmbiguous: true,
        candidateNames: candidates.map((c) => c.name),
      };
    }
  }

  if (vaguePronounWithoutSelection.test(lower)) {
    return {
      isAmbiguous: true,
      candidateNames: authorisedVentures.map((v) => v.name),
    };
  }

  // Check if message references a shared partial word across multiple authorised ventures (e.g., "Labs" or "Health")
  if (authorisedVentures.length > 1) {
    const tokenCounts = new Map<string, ScopeVentureDescriptor[]>();
    const stopWords = new Set(['the', 'and', 'for', 'inc', 'llc', 'ltd', 'app', 'startup', 'venture', 'my']);
    for (const v of authorisedVentures) {
      const words = v.name
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4 && !stopWords.has(w));
      for (const word of new Set(words)) {
        const list = tokenCounts.get(word) ?? [];
        list.push(v);
        tokenCounts.set(word, list);
      }
    }
    for (const [sharedToken, matchedVentures] of tokenCounts.entries()) {
      if (matchedVentures.length > 1 && isNameMentionedInText(lower, sharedToken)) {
        return {
          isAmbiguous: true,
          candidateNames: matchedVentures.map((v) => v.name),
        };
      }
    }
  }

  return { isAmbiguous: false, candidateNames: [] };
}

export function detectReminderTimingAmbiguity(message: string): ReminderTimingAnalysis {
  const lower = message.toLowerCase();
  const hasReminderIntent =
    /\b(schedule (a )?follow[- ]?up|follow[- ]?up reminder|set (a )?reminder|remind me|reminder for|book (a )?follow[- ]?up)\b/i.test(
      lower
    );
  if (!hasReminderIntent) {
    return {
      hasReminderIntent: false,
      isTimingAmbiguous: false,
      dueLabel: '',
    };
  }

  const specificDayOrDate =
    /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|fri|sat|sun|tomorrow|today|tonight|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}|in\s+\d+\s+(?:day|days|hour|hours))\b/i;
  const specificClockTime = /\b\d{1,2}(:\d{2})?\s*(?:am|pm)\b/i;

  const dayMatch = lower.match(specificDayOrDate);
  const timeMatch = lower.match(specificClockTime);

  if (dayMatch || timeMatch) {
    const parts = [dayMatch?.[0], timeMatch?.[0]].filter(Boolean);
    return {
      hasReminderIntent: true,
      isTimingAmbiguous: false,
      dueLabel: parts.join(' '),
    };
  }

  const vagueMatch = lower.match(
    /\b(next week|this week|next month|later|soon|sometime|in a bit|upcoming)\b/i
  );

  return {
    hasReminderIntent: true,
    isTimingAmbiguous: true,
    dueLabel: vagueMatch ? `${vagueMatch[0]} (date/time needed)` : 'Date & time clarification needed',
    clarificationQuestion:
      'Which exact day and time would you like me to set for this follow-up reminder?',
  };
}

export function toVentureDescriptor(v: Venture): ScopeVentureDescriptor {
  return {
    id: v.id,
    name: v.name,
    ownerId: v.ownerId,
    founderName: v.founderName,
    stageIndex: v.stageIndex,
    stageName: v.stageName,
    industry: v.industry,
    tagline: v.tagline,
    programmeId: v.programmeId,
    organisationId: v.organisationId,
    memberUserIds: v.memberUserIds,
    customerDiscoveryCount: v.customerDiscoveryCount,
    productProgressPct: v.productProgressPct,
    businessSummary: v.businessSummary,
  };
}

export function resolveConversationContext(input: ResolveScopeInput): ResolvedScopeResult {
  const authorisedVentures = input.allKnownVentures.filter((v) =>
    isUserAuthorisedForVenture(v, input.actorUserId, input.actorRole, input.programmeId)
  );

  // Guard 1A: Verify explicit clientSuppliedVentureId is authorised (never trust client blindly!)
  if (input.clientSuppliedVentureId) {
    const isClientIdAuthorised = authorisedVentures.some(
      (v) => v.id === input.clientSuppliedVentureId
    );
    if (!isClientIdAuthorised) {
      return {
        status: 'blocked',
        httpStatus: 403,
        scopeType: 'venture',
        resolutionSource: 'unauthorized',
        targetVenture: null,
        authorisedVentures,
        readOnlyVentures: [],
        allowVentureMutations: false,
        blockReason:
          'You do not have permission to access or modify that startup record.',
      };
    }
  }

  // Guard 1B: Verify explicit selectedVentureId is authorised whenever provided
  if (input.selectedVentureId) {
    const isSelectedAuthorised = authorisedVentures.some(
      (v) => v.id === input.selectedVentureId
    );
    if (!isSelectedAuthorised) {
      const existsInKnownUnauthorised = input.allKnownVentures.some(
        (v) => v.id === input.selectedVentureId
      );
      if (input.actorRole === 'founder' || existsInKnownUnauthorised) {
        return {
          status: 'blocked',
          httpStatus: 403,
          scopeType: 'venture',
          resolutionSource: 'unauthorized',
          targetVenture: null,
          authorisedVentures,
          readOnlyVentures: [],
          allowVentureMutations: false,
          blockReason:
            'Permission denied: the selected startup is outside your authorised venture access.',
        };
      }
    }
  }

  const message = input.message.trim();
  const isPortfolioRole = PORTFOLIO_READ_ROLES.has(input.actorRole);

  // Explicit venture name mentions across ALL known ventures
  const explicitlyNamedAll = input.allKnownVentures.filter((v) =>
    isNameMentionedInText(message, v.name)
  );
  const explicitlyNamedUnauthorised = explicitlyNamedAll.filter(
    (v) => !authorisedVentures.some((av) => av.id === v.id)
  );
  const explicitlyNamedAuthorised = explicitlyNamedAll.filter((v) =>
    authorisedVentures.some((av) => av.id === v.id)
  );

  // Guard 2: Any attempt by an actor to name & act on an unauthorised startup MUST be blocked
  if (explicitlyNamedUnauthorised.length > 0) {
    const blockedNames = explicitlyNamedUnauthorised.map((v) => v.name).join(', ');
    return {
      status: 'blocked',
      httpStatus: 403,
      scopeType: 'venture',
      resolutionSource: 'unauthorized',
      targetVenture: null,
      authorisedVentures,
      readOnlyVentures: [],
      allowVentureMutations: false,
      blockReason: `Permission denied: ${blockedNames} is outside your authorised venture memberships.`,
    };
  }

  // Scope B: Programme-wide scope (announcements/cohort updates & multi-team attendance logs)
  const isStaffAttendanceLog =
    input.actorRole !== 'founder' &&
    detectAttendanceLogIntent(message) &&
    (explicitlyNamedAuthorised.length >= 2 || /\b(attendance|roll call)\b/i.test(message));

  if (
    input.preferredScopeMode === 'programme' ||
    detectProgrammeScopeIntent(message) ||
    isStaffAttendanceLog
  ) {
    if (input.actorRole === 'founder') {
      return {
        status: 'blocked',
        httpStatus: 403,
        scopeType: 'programme',
        resolutionSource: 'unauthorized',
        targetVenture: null,
        authorisedVentures,
        readOnlyVentures: [],
        allowVentureMutations: false,
        blockReason:
          'Founders can only post updates within their own authorised startups, not programme-wide announcements.',
      };
    }

    return {
      status: 'resolved',
      httpStatus: 200,
      scopeType: 'programme',
      resolutionSource: 'programme_scope',
      targetVenture: null,
      authorisedVentures,
      readOnlyVentures: [],
      allowVentureMutations: false,
    };
  }

  // Scope C: Portfolio-wide analysis vs multi-startup mutation guard
  const wantsPortfolioAnalysis =
    input.preferredScopeMode === 'portfolio' || detectPortfolioAnalysisIntent(message);
  const hasWriteIntent = detectMutationIntent(message);

  if (explicitlyNamedAuthorised.length > 1) {
    if (wantsPortfolioAnalysis && !hasWriteIntent && isPortfolioRole) {
      return {
        status: 'resolved',
        httpStatus: 200,
        scopeType: 'portfolio',
        resolutionSource: 'portfolio_scope',
        targetVenture: null,
        authorisedVentures,
        readOnlyVentures: explicitlyNamedAuthorised,
        allowVentureMutations: false,
      };
    }
    return {
      status: 'clarification_needed',
      httpStatus: 200,
      scopeType: 'portfolio',
      resolutionSource: 'ambiguous',
      targetVenture: null,
      authorisedVentures,
      readOnlyVentures: explicitlyNamedAuthorised,
      allowVentureMutations: false,
      clarificationQuestion: `You mentioned multiple startups (${explicitlyNamedAuthorised
        .map((v) => v.name)
        .join(', ')}). Which specific startup should receive this update?`,
    };
  }

  const hasBulkTargetPhrase =
    /\b(all startups|all ventures|every startup|all cohort startups|both startups)\b/i.test(
      message
    );

  if (hasBulkTargetPhrase && explicitlyNamedAuthorised.length === 0) {
    if (hasWriteIntent) {
      return {
        status: 'clarification_needed',
        httpStatus: 200,
        scopeType: 'portfolio',
        resolutionSource: 'ambiguous',
        targetVenture: null,
        authorisedVentures,
        readOnlyVentures: authorisedVentures,
        allowVentureMutations: false,
        clarificationQuestion:
          'Portfolio-wide updates require selecting a specific startup or specifying each target startup explicitly. Which startup would you like to update?',
      };
    }
  }

  if (wantsPortfolioAnalysis && explicitlyNamedAuthorised.length === 0) {
    if (hasWriteIntent && /\b(portfolio)\b/i.test(message)) {
      return {
        status: 'clarification_needed',
        httpStatus: 200,
        scopeType: 'portfolio',
        resolutionSource: 'ambiguous',
        targetVenture: null,
        authorisedVentures,
        readOnlyVentures: authorisedVentures,
        allowVentureMutations: false,
        clarificationQuestion:
          'Portfolio-wide modifications require selecting a specific startup or naming each target startup explicitly. Which startup would you like to update?',
      };
    }
    if (isPortfolioRole) {
      return {
        status: 'resolved',
        httpStatus: 200,
        scopeType: 'portfolio',
        resolutionSource: 'portfolio_scope',
        targetVenture: null,
        authorisedVentures,
        readOnlyVentures: authorisedVentures,
        allowVentureMutations: false,
      };
    }
  }

  // Priority 1: Explicit startup reference in the current message
  if (explicitlyNamedAuthorised.length === 1) {
    return {
      status: 'resolved',
      httpStatus: 200,
      scopeType: 'venture',
      resolutionSource: 'explicit_message',
      targetVenture: explicitlyNamedAuthorised[0],
      authorisedVentures,
      readOnlyVentures: [],
      allowVentureMutations: true,
    };
  }

  // Ambiguous descriptor guard (e.g. "update the health startup" / "that startup")
  const descriptorAmbiguity = detectAmbiguousStartupDescriptor(message, authorisedVentures);
  if (descriptorAmbiguity.isAmbiguous && authorisedVentures.length > 1) {
    return {
      status: 'clarification_needed',
      httpStatus: 200,
      scopeType: 'venture',
      resolutionSource: 'ambiguous',
      targetVenture: null,
      authorisedVentures,
      readOnlyVentures: [],
      allowVentureMutations: false,
      clarificationQuestion: `Could you clarify which startup you mean? Authorised startups: ${descriptorAmbiguity.candidateNames.join(', ')}.`,
    };
  }

  // Priority 2: Explicitly selected startup in the workspace
  if (input.selectedVentureId) {
    const selected = authorisedVentures.find((v) => v.id === input.selectedVentureId);
    if (selected) {
      return {
        status: 'resolved',
        httpStatus: 200,
        scopeType: 'venture',
        resolutionSource: 'workspace_selector',
        targetVenture: selected,
        authorisedVentures,
        readOnlyVentures: [],
        allowVentureMutations: true,
      };
    }
  }

  // Priority 3: Existing conversation context
  if (input.conversationActiveVentureId) {
    const convVenture = authorisedVentures.find(
      (v) => v.id === input.conversationActiveVentureId
    );
    if (convVenture) {
      return {
        status: 'resolved',
        httpStatus: 200,
        scopeType: 'venture',
        resolutionSource: 'conversation_context',
        targetVenture: convVenture,
        authorisedVentures,
        readOnlyVentures: [],
        allowVentureMutations: true,
      };
    }
  }

  // Priority 4: Authenticated user's authorised venture membership (auto-select only if 1)
  if (authorisedVentures.length === 1) {
    return {
      status: 'resolved',
      httpStatus: 200,
      scopeType: 'venture',
      resolutionSource: 'single_membership',
      targetVenture: authorisedVentures[0],
      authorisedVentures,
      readOnlyVentures: [],
      allowVentureMutations: true,
    };
  }

  if (authorisedVentures.length === 0) {
    if (isPortfolioRole && !hasWriteIntent) {
      return {
        status: 'resolved',
        httpStatus: 200,
        scopeType: 'portfolio',
        resolutionSource: 'portfolio_scope',
        targetVenture: null,
        authorisedVentures: [],
        readOnlyVentures: [],
        allowVentureMutations: false,
      };
    }
    return {
      status: 'blocked',
      httpStatus: 403,
      scopeType: 'venture',
      resolutionSource: 'unauthorized',
      targetVenture: null,
      authorisedVentures: [],
      readOnlyVentures: [],
      allowVentureMutations: false,
      blockReason: 'No authorised venture found for this user.',
    };
  }

  return {
    status: 'clarification_needed',
    httpStatus: 200,
    scopeType: 'venture',
    resolutionSource: 'ambiguous',
    targetVenture: null,
    authorisedVentures,
    readOnlyVentures: [],
    allowVentureMutations: false,
    clarificationQuestion: `You have access to multiple startups (${authorisedVentures
      .map((v) => v.name)
      .join(', ')}). Please select or name which startup to update.`,
  };
}
