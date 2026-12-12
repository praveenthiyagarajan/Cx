import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  createInitialDemoWorkspace,
  createSeededPortfolioVentures,
  DEFAULT_ORGANISATION_ID,
  DEFAULT_PROGRAMME_ID,
  DEMO_USER_ID,
} from '../data/demoSeed';
import {
  getQuestLevelForXp,
  getStageByIndex,
  getStageNameByIndex,
} from '../data/ventureStagesAndQuests';
import { buildInviteUrl } from '../lib/appConfig';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  isPrimaryAdminEmail,
  isValidEmailFormat,
  makeRoleAssignmentId,
  normalizeAssignmentEmail,
  toCanonicalFourRole,
} from '../lib/roleDirectory';
import {
  BLUEPRINT_LIMITS,
  clampInt,
  makeSafeId,
  sanitizeMultilineText,
  sanitizeText,
} from '../lib/validation';
import { formatCurrencyInr } from '../lib/exportUtils';
import type {
  AICheckInResponse,
  AIReportResponse,
  ActiveWorkspaceRole,
  Activity,
  AttachmentKind,
  AttendanceRecord,
  AuditLog,
  AuthMode,
  CheckIn,
  CohortImportResult,
  CohortSpreadsheetRow,
  CompanyDocument,
  CompanyDocumentType,
  Conversation,
  Evidence,
  Expense,
  Feedback,
  Founder,
  GeneratedAction,
  HandoffDirective,
  Invitation,
  Invoice,
  Mentor,
  MentorshipSession,
  Milestone,
  Mission,
  Observation,
  PitchDeck,
  PitchSlide,
  PitchSlideCategory,
  ProgrammeAnnouncement,
  ProgrammeSettings,
  Reminder,
  Report,
  RoleAssignment,
  SourceChannel,
  Task,
  UserSessionEventType,
  UserSessionLog,
  Venture,
  VentureMembership,
  VentureStageIndex,
  VentureStageName,
  WorkspaceState,
  XPTransaction,
} from '../types/ventureos';

const DEMO_STORAGE_KEY = 'campusx_ventureos_workspace_v2';
const ACTIVE_ROLE_STORAGE_KEY = 'campusx_ventureos_active_role';

const VALID_ROLES = new Set<ActiveWorkspaceRole>([
  'founder',
  'facilitator',
  'mentor',
  'operations',
  'finance',
  'ceo',
  'admin',
]);

export function loadActiveRolePreference(): ActiveWorkspaceRole {
  try {
    const raw = localStorage.getItem(ACTIVE_ROLE_STORAGE_KEY);
    if (raw && VALID_ROLES.has(raw as ActiveWorkspaceRole)) {
      return toCanonicalFourRole(raw as ActiveWorkspaceRole);
    }
  } catch {
    // ignore storage errors
  }
  return 'founder';
}

export function saveActiveRolePreference(role: ActiveWorkspaceRole): void {
  try {
    localStorage.setItem(ACTIVE_ROLE_STORAGE_KEY, role);
  } catch {
    // ignore storage errors
  }
}

function isoNow(): string {
  return new Date().toISOString();
}

function toIsoString(val: unknown): string {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return isoNow();
}

function enrichVentureScope(v: Venture, founderName?: string): Venture {
  return {
    ...v,
    organisationId: v.organisationId ?? DEFAULT_ORGANISATION_ID,
    programmeId: v.programmeId ?? DEFAULT_PROGRAMME_ID,
    founderName: v.founderName ?? founderName,
    memberUserIds: v.memberUserIds && v.memberUserIds.length > 0 ? v.memberUserIds : [v.ownerId],
  };
}

export function buildDefaultProgrammeSettings(
  programmeId = DEFAULT_PROGRAMME_ID,
  now = isoNow()
): ProgrammeSettings {
  return {
    id: programmeId,
    programmeId,
    ventureCentreName: 'GIEC Venture Centre',
    cohortName: 'CampusX Builder Cohort',
    currencySymbol: '₹',
    isPublic: true,
    updatedAt: now,
  };
}

const DEFAULT_THREAD_TITLES = new Set([
  'New conversation',
  'Student / Founder Workspace',
  'Facilitator · Session & Portfolio Thread',
  'CampusX Coordinator · Operations Thread',
  'GIEC CEO · Venture Centre Oversight',
]);

function deriveAutoThreadTitle(existingTitle: string, rawInput: string): string {
  if (!DEFAULT_THREAD_TITLES.has(existingTitle.trim())) {
    return existingTitle;
  }
  const cleaned = sanitizeText(rawInput.replace(/\s+/g, ' '), 52);
  if (!cleaned) return existingTitle;
  return cleaned.length >= 52 ? `${cleaned.slice(0, 49).trim()}...` : cleaned;
}

function matchVentureByName(allVentures: Venture[], candidateName?: string): Venture | undefined {
  if (!candidateName || !candidateName.trim()) return undefined;
  const target = candidateName.trim().toLowerCase();
  return (
    allVentures.find((v) => v.name.toLowerCase() === target) ??
    allVentures.find(
      (v) => v.name.toLowerCase().includes(target) || target.includes(v.name.toLowerCase())
    )
  );
}

function ensureDefaultConversations(
  existing: Conversation[] | undefined,
  founderVentureId: string,
  facilitatorVentureId: string,
  userId: string,
  now: string
): Conversation[] {
  const list = Array.isArray(existing) ? [...existing] : [];
  const safeFounderVid = founderVentureId || facilitatorVentureId || 'scope_portfolio';
  const safePortfolioVid = facilitatorVentureId || founderVentureId || 'scope_portfolio';
  if (!list.some((c) => c.conversationId === 'conv_founder_default' || c.id === 'conv_founder_default')) {
    list.push({
      id: 'conv_founder_default',
      conversationId: 'conv_founder_default',
      ventureId: safeFounderVid,
      activeVentureId: founderVentureId || null,
      userId,
      role: 'founder',
      organisationId: DEFAULT_ORGANISATION_ID,
      programmeId: DEFAULT_PROGRAMME_ID,
      scopeType: 'venture',
      title: 'Student / Founder Workspace',
      createdAt: now,
      updatedAt: now,
    });
  }
  if (
    !list.some(
      (c) => c.conversationId === 'conv_facilitator_default' || c.id === 'conv_facilitator_default'
    )
  ) {
    list.push({
      id: 'conv_facilitator_default',
      conversationId: 'conv_facilitator_default',
      ventureId: safePortfolioVid,
      activeVentureId: facilitatorVentureId || null,
      userId,
      role: 'facilitator',
      organisationId: DEFAULT_ORGANISATION_ID,
      programmeId: DEFAULT_PROGRAMME_ID,
      scopeType: 'venture',
      title: 'Facilitator · Session & Portfolio Thread',
      createdAt: now,
      updatedAt: now,
    });
  }
  if (
    !list.some(
      (c) => c.conversationId === 'conv_operations_default' || c.id === 'conv_operations_default'
    )
  ) {
    list.push({
      id: 'conv_operations_default',
      conversationId: 'conv_operations_default',
      ventureId: safePortfolioVid,
      activeVentureId: facilitatorVentureId || null,
      userId,
      role: 'operations',
      organisationId: DEFAULT_ORGANISATION_ID,
      programmeId: DEFAULT_PROGRAMME_ID,
      scopeType: 'programme',
      title: 'CampusX Coordinator · Operations Thread',
      createdAt: now,
      updatedAt: now,
    });
  }
  if (!list.some((c) => c.conversationId === 'conv_ceo_default' || c.id === 'conv_ceo_default')) {
    list.push({
      id: 'conv_ceo_default',
      conversationId: 'conv_ceo_default',
      ventureId: safePortfolioVid,
      activeVentureId: null,
      userId,
      role: 'ceo',
      organisationId: DEFAULT_ORGANISATION_ID,
      programmeId: DEFAULT_PROGRAMME_ID,
      scopeType: 'portfolio',
      title: 'GIEC CEO · Venture Centre Oversight',
      createdAt: now,
      updatedAt: now,
    });
  }
  return list;
}

function serializeActionPayloadSummary(payload: Record<string, unknown>): string {
  try {
    const raw = JSON.stringify(payload ?? {});
    return raw.length <= 500 ? raw : `${raw.slice(0, 497)}...`;
  } catch {
    return '{}';
  }
}

function parseActionPayloadSummary(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : { summary: raw };
  } catch {
    return { summary: raw };
  }
}

async function persistConversationToFirestore(conv: Conversation): Promise<void> {
  const safeVentureId = conv.ventureId || conv.activeVentureId || 'venture_default';
  const ref = doc(db, 'conversations', conv.id);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        title: sanitizeText(conv.title, 140) || 'Conversation',
        ventureId: safeVentureId,
        activeVentureId: conv.activeVentureId ?? '',
        scopeType: conv.scopeType,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: conv.id,
        conversationId: conv.conversationId || conv.id,
        ventureId: safeVentureId,
        activeVentureId: conv.activeVentureId ?? '',
        userId: conv.userId,
        role: conv.role,
        organisationId: conv.organisationId || DEFAULT_ORGANISATION_ID,
        programmeId: conv.programmeId || DEFAULT_PROGRAMME_ID,
        scopeType: conv.scopeType,
        title: sanitizeText(conv.title, 140) || 'Conversation',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-blocking fallback so transient rule/offline issues never discard in-memory state
  }
}

async function persistGeneratedActionToFirestore(ga: GeneratedAction): Promise<void> {
  try {
    await setDoc(doc(db, 'generatedActions', ga.id), {
      id: ga.id,
      actionId: ga.actionId || ga.id,
      userId: ga.userId,
      conversationId: ga.conversationId,
      actorUserId: ga.actorUserId,
      actorRole: ga.actorRole,
      ...(ga.ventureId ? { ventureId: ga.ventureId } : {}),
      ...(ga.programmeId ? { programmeId: ga.programmeId } : {}),
      actionType: ga.actionType,
      actionPayloadSummary: serializeActionPayloadSummary(ga.actionPayload),
      actionSummary: ga.actionSummary,
      sourceMessageId: ga.sourceMessageId,
      executionStatus: ga.executionStatus,
      approvalStatus: ga.approvalStatus,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore non-fatal ledger write errors
  }
}

export function loadDemoWorkspace(): WorkspaceState {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
      if (parsed && parsed.founder && parsed.activeVenture) {
        const now = isoNow();
        const founderName = parsed.founder.name;
        const ventures = (parsed.ventures ?? [parsed.activeVenture]).map((v) =>
          enrichVentureScope(v, founderName)
        );
        const activeVenture =
          ventures.find((v) => v.id === parsed.activeVenture?.id) ?? ventures[0];
        const seededPortfolio = createSeededPortfolioVentures(now);
        const portfolioVentures =
          Array.isArray(parsed.portfolioVentures) && parsed.portfolioVentures.length > 0
            ? parsed.portfolioVentures.map((v) => enrichVentureScope(v))
            : seededPortfolio;
        const facilitatorActiveVentureId =
          parsed.facilitatorActiveVentureId &&
          [...ventures, ...portfolioVentures].some(
            (v) => v.id === parsed.facilitatorActiveVentureId
          )
            ? parsed.facilitatorActiveVentureId
            : (portfolioVentures[0]?.id ?? activeVenture.id);

        return {
          founder: {
            ...parsed.founder,
            programmeId: parsed.founder.programmeId ?? DEFAULT_PROGRAMME_ID,
          },
          ventures,
          portfolioVentures,
          activeVenture,
          facilitatorActiveVentureId,
          organisationId: parsed.organisationId ?? DEFAULT_ORGANISATION_ID,
          programmeId: parsed.programmeId ?? DEFAULT_PROGRAMME_ID,
          conversations: ensureDefaultConversations(
            parsed.conversations,
            activeVenture.id,
            facilitatorActiveVentureId,
            DEMO_USER_ID,
            now
          ),
          milestones: parsed.milestones ?? [],
          missions: parsed.missions ?? [],
          tasks: parsed.tasks ?? [],
          checkIns: parsed.checkIns ?? [],
          activities: parsed.activities ?? [],
          evidence: parsed.evidence ?? [],
          xpTransactions: parsed.xpTransactions ?? [],
          achievements: parsed.achievements ?? [],
          auditLogs: parsed.auditLogs ?? [],
          generatedActions: parsed.generatedActions ?? [],
          reminders: parsed.reminders ?? [],
          observations: parsed.observations ?? [],
          programmeAnnouncements: parsed.programmeAnnouncements ?? [],
          attendanceRecords: parsed.attendanceRecords ?? [],
          handoffDirectives: parsed.handoffDirectives ?? [],
          programmeSettings:
            parsed.programmeSettings ??
            buildDefaultProgrammeSettings(parsed.programmeId ?? DEFAULT_PROGRAMME_ID, now),
          roleAssignments: parsed.roleAssignments ?? [],
          invitations: parsed.invitations ?? [],
          companyDocuments: parsed.companyDocuments ?? [],
          pitchDecks: parsed.pitchDecks ?? [],
          sessionLogs: parsed.sessionLogs ?? [],
          expenses: parsed.expenses ?? [],
          invoices: parsed.invoices ?? [],
          reports: parsed.reports ?? [],
          memberships: parsed.memberships ?? [
            {
              id: 'mem_local_lead',
              ventureId: activeVenture.id,
              userId: DEMO_USER_ID,
              founderId: parsed.founder.id,
              memberName: parsed.founder.name,
              role: 'lead_founder',
              status: 'active',
              createdAt: activeVenture.createdAt,
            },
          ],
          mentorshipSessions: parsed.mentorshipSessions ?? [],
          feedbackList: parsed.feedbackList ?? [],
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  const seeded = createInitialDemoWorkspace();
  saveDemoWorkspace(seeded);
  return seeded;
}

export function saveDemoWorkspace(state: WorkspaceState): void {
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function resetDemoWorkspace(): WorkspaceState {
  const fresh = createInitialDemoWorkspace();
  saveDemoWorkspace(fresh);
  return fresh;
}

export async function loadUserRoleAssignment(
  email: string | null | undefined
): Promise<RoleAssignment | null> {
  const cleanEmail = normalizeAssignmentEmail(email);
  if (!cleanEmail) return null;
  const docId = makeRoleAssignmentId(cleanEmail);
  try {
    const snap = await getDoc(doc(db, 'roleAssignments', docId));
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, unknown>;
    return {
      id: snap.id,
      email: normalizeAssignmentEmail(String(d.email ?? cleanEmail)),
      assignedName: String(d.assignedName ?? cleanEmail),
      role: (d.role as RoleAssignment['role']) ?? 'mentor',
      programmeId: String(d.programmeId ?? DEFAULT_PROGRAMME_ID),
      status: d.status === 'revoked' ? 'revoked' : 'active',
      assignedBy: String(d.assignedBy ?? ''),
      createdAt: toIsoString(d.createdAt),
      updatedAt: toIsoString(d.updatedAt),
    };
  } catch {
    return null;
  }
}

export interface StaffPortfolioLoadPlan {
  isPrimaryAdmin: boolean;
  activeStaffRole: Exclude<ActiveWorkspaceRole, 'founder'> | null;
  programmeId: string;
  canListPortfolioVentures: boolean;
  canListExecutionRecords: boolean;
  canListFinancialRecords: boolean;
  canListReportsAndActions: boolean;
  canListAuditLogs: boolean;
}

export function getStaffPortfolioLoadPlan(params: {
  email?: string | null;
  roleAssignments: RoleAssignment[];
  fallbackProgrammeId?: string;
}): StaffPortfolioLoadPlan {
  const isPrimaryAdmin = isPrimaryAdminEmail(params.email);
  const cleanEmail = normalizeAssignmentEmail(params.email);
  const activeAssignment =
    params.roleAssignments.find(
      (r) => normalizeAssignmentEmail(r.email) === cleanEmail && r.status === 'active'
    ) ?? null;
  const activeStaffRole = isPrimaryAdmin ? 'admin' : (activeAssignment?.role ?? null);
  const programmeId =
    activeAssignment?.programmeId || params.fallbackProgrammeId || DEFAULT_PROGRAMME_ID;

  if (isPrimaryAdmin || activeStaffRole === 'admin' || activeStaffRole === 'ceo') {
    return {
      isPrimaryAdmin,
      activeStaffRole,
      programmeId,
      canListPortfolioVentures: true,
      canListExecutionRecords: true,
      canListFinancialRecords: true,
      canListReportsAndActions: true,
      canListAuditLogs: true,
    };
  }

  if (activeStaffRole === 'facilitator') {
    return {
      isPrimaryAdmin: false,
      activeStaffRole,
      programmeId,
      canListPortfolioVentures: true,
      canListExecutionRecords: true,
      canListFinancialRecords: false,
      canListReportsAndActions: true,
      canListAuditLogs: true,
    };
  }

  if (activeStaffRole === 'operations') {
    return {
      isPrimaryAdmin: false,
      activeStaffRole,
      programmeId,
      canListPortfolioVentures: true,
      canListExecutionRecords: true,
      canListFinancialRecords: true,
      canListReportsAndActions: true,
      canListAuditLogs: true,
    };
  }

  if (activeStaffRole === 'mentor') {
    return {
      isPrimaryAdmin: false,
      activeStaffRole,
      programmeId,
      canListPortfolioVentures: true,
      canListExecutionRecords: true,
      canListFinancialRecords: false,
      canListReportsAndActions: false,
      canListAuditLogs: false,
    };
  }

  if (activeStaffRole === 'finance') {
    return {
      isPrimaryAdmin: false,
      activeStaffRole,
      programmeId,
      canListPortfolioVentures: true,
      canListExecutionRecords: false,
      canListFinancialRecords: true,
      canListReportsAndActions: false,
      canListAuditLogs: true,
    };
  }

  return {
    isPrimaryAdmin: false,
    activeStaffRole: null,
    programmeId,
    canListPortfolioVentures: false,
    canListExecutionRecords: false,
    canListFinancialRecords: false,
    canListReportsAndActions: false,
    canListAuditLogs: false,
  };
}

export function mergeByIdDesc<T extends { id: string; createdAt?: string }>(
  primary: T[],
  secondary: T[]
): T[] {
  const map = new Map<string, T>();
  for (const item of [...primary, ...secondary]) {
    if (!map.has(item.id)) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    (b.createdAt ?? '').localeCompare(a.createdAt ?? '')
  );
}

export async function loadFirebaseWorkspace(
  uid: string,
  email?: string | null,
  displayName?: string | null
): Promise<WorkspaceState> {
  const emptyState: WorkspaceState = {
    founder: null,
    ventures: [],
    portfolioVentures: [],
    activeVenture: null,
    facilitatorActiveVentureId: null,
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    conversations: [],
    milestones: [],
    missions: [],
    tasks: [],
    checkIns: [],
    activities: [],
    evidence: [],
    xpTransactions: [],
    achievements: [],
    auditLogs: [],
    generatedActions: [],
    reminders: [],
    observations: [],
    programmeAnnouncements: [],
    attendanceRecords: [],
    handoffDirectives: [],
    programmeSettings: buildDefaultProgrammeSettings(DEFAULT_PROGRAMME_ID),
    roleAssignments: [],
    invitations: [],
    companyDocuments: [],
    pitchDecks: [],
    sessionLogs: [],
    expenses: [],
    invoices: [],
    reports: [],
    memberships: [],
    mentorshipSessions: [],
    feedbackList: [],
  };

  // Load role assignments early so verified staff/admin roles can load programme portfolio data.
  const roleAssignments: RoleAssignment[] = await (async () => {
    if (isPrimaryAdminEmail(email)) {
      try {
        const snap = await getDocs(collection(db, 'roleAssignments'));
        return snap.docs.map((docSnap) => {
          const d = docSnap.data() as Record<string, unknown>;
          return {
            id: docSnap.id,
            email: normalizeAssignmentEmail(String(d.email ?? '')),
            assignedName: String(d.assignedName ?? ''),
            role: (d.role as RoleAssignment['role']) ?? 'facilitator',
            programmeId: String(d.programmeId ?? DEFAULT_PROGRAMME_ID),
            status: d.status === 'revoked' ? 'revoked' : 'active',
            assignedBy: String(d.assignedBy ?? ''),
            createdAt: toIsoString(d.createdAt),
            updatedAt: toIsoString(d.updatedAt),
          };
        });
      } catch {
        return [];
      }
    }
    const selfAssignment = await loadUserRoleAssignment(email);
    return selfAssignment ? [selfAssignment] : [];
  })();

  let founders: Founder[] = [];
  try {
    const fq = query(collection(db, 'founders'), where('userId', '==', uid));
    const fSnap = await getDocs(fq);
    founders = fSnap.docs.map((d) => {
      const data = d.data();
      return {
        ...data,
        id: d.id,
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
      } as Founder;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'founders');
  }

  const existingFounder = founders[0] ?? null;
  const staffPlan = getStaffPortfolioLoadPlan({
    email,
    roleAssignments,
    fallbackProgrammeId: existingFounder?.programmeId ?? DEFAULT_PROGRAMME_ID,
  });

  if (!existingFounder && !staffPlan.canListPortfolioVentures) {
    return {
      ...emptyState,
      roleAssignments,
    };
  }

  const nowTs = isoNow();
  const founder: Founder = existingFounder ?? {
    id: `staff_${uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'user'}`,
    userId: uid,
    name: displayName?.trim() || email?.split('@')[0] || 'CampusX Member',
    headline: 'CampusX VentureOS',
    questLevelIndex: 1,
    questLevelName: 'Problem Explorer',
    questXp: 0,
    streakDays: 0,
    programmeId: staffPlan.programmeId,
    createdAt: nowTs,
    updatedAt: nowTs,
  };

  let ventures: Venture[] = [];
  try {
    const vq = query(collection(db, 'ventures'), where('ownerId', '==', uid));
    const vSnap = await getDocs(vq);
    ventures = vSnap.docs.map((d) => {
      const data = d.data();
      return enrichVentureScope(
        {
          ...data,
          id: d.id,
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        } as Venture,
        founder.name
      );
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'ventures');
  }

  let portfolioVentures: Venture[] = [];
  if (staffPlan.canListPortfolioVentures) {
    try {
      const pvQuery = staffPlan.isPrimaryAdmin
        ? collection(db, 'ventures')
        : query(collection(db, 'ventures'), where('programmeId', '==', staffPlan.programmeId));
      const pvSnap = await getDocs(pvQuery);
      const ownedIds = new Set(ventures.map((v) => v.id));
      portfolioVentures = pvSnap.docs
        .filter((d) => !ownedIds.has(d.id))
        .map((d) => {
          const data = d.data();
          return enrichVentureScope(
            {
              ...data,
              id: d.id,
              createdAt: toIsoString(data.createdAt),
              updatedAt: toIsoString(data.updatedAt),
            } as Venture,
            String(data.founderName ?? 'Cohort Founder')
          );
        });
    } catch {
      // Keep own ventures available if cross-founder portfolio query is unavailable
      portfolioVentures = [];
    }
  }

  const activeVenture =
    ventures.find((v) => v.id === founder.activeVentureId) ?? ventures[0] ?? null;
  const portfolioVentureIds = portfolioVentures.map((v) => v.id);

  const fetchUserScoped = async <T>(
    colName: string,
    mapper: (id: string, data: Record<string, unknown>) => T
  ): Promise<T[]> => {
    try {
      const q = query(collection(db, colName), where('userId', '==', uid));
      const snap = await getDocs(q);
      return snap.docs.map((d) => mapper(d.id, d.data() as Record<string, unknown>));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, colName);
    }
  };

  const fetchPortfolioScopedByVentureIds = async <T>(
    enabled: boolean,
    colName: string,
    mapper: (id: string, data: Record<string, unknown>) => T
  ): Promise<T[]> => {
    if (!enabled || portfolioVentureIds.length === 0) return [];
    const results: T[] = [];
    // Firestore `in` queries support up to 10 values safely across SDK/backend versions.
    const chunkSize = 10;
    const chunks: string[][] = [];
    for (let i = 0; i < portfolioVentureIds.length && i < 100; i += chunkSize) {
      chunks.push(portfolioVentureIds.slice(i, i + chunkSize));
    }
    try {
      const snaps = await Promise.all(
        chunks.map((chunk) => getDocs(query(collection(db, colName), where('ventureId', 'in', chunk))))
      );
      for (const snap of snaps) {
        for (const d of snap.docs) {
          results.push(mapper(d.id, d.data() as Record<string, unknown>));
        }
      }
      return results;
    } catch {
      return [];
    }
  };

  const fetchProgrammeAnnouncements = async (): Promise<ProgrammeAnnouncement[]> => {
    try {
      const q = query(
        collection(db, 'programmeAnnouncements'),
        where('programmeId', '==', staffPlan.programmeId)
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          ...(data as unknown as ProgrammeAnnouncement),
          id: d.id,
          createdAt: toIsoString(data.createdAt),
        };
      });
    } catch {
      return [];
    }
  };

  const fetchFounderOwnedVentureTasks = async (): Promise<Task[]> => {
    try {
      const q = query(collection(db, 'tasks'), where('ventureOwnerId', '==', uid));
      const snap = await getDocs(q);
      return snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          ...(data as unknown as Task),
          id: d.id,
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
    } catch {
      return [];
    }
  };

  const fetchFounderOwnedVentureMemberships = async (): Promise<VentureMembership[]> => {
    try {
      const q = query(collection(db, 'ventureMemberships'), where('ventureOwnerId', '==', uid));
      const snap = await getDocs(q);
      return snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          ...(data as unknown as VentureMembership),
          id: d.id,
          createdAt: toIsoString(data.createdAt),
        };
      });
    } catch {
      return [];
    }
  };

  const fetchAttendanceRecords = async (): Promise<AttendanceRecord[]> => {
    try {
      const q = staffPlan.canListPortfolioVentures
        ? query(collection(db, 'attendanceRecords'), where('programmeId', '==', staffPlan.programmeId))
        : query(collection(db, 'attendanceRecords'), where('ventureOwnerId', '==', uid));
      const snap = await getDocs(q);
      return snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          ...(data as unknown as AttendanceRecord),
          id: d.id,
          createdAt: toIsoString(data.createdAt),
        };
      });
    } catch {
      return [];
    }
  };

  const fetchHandoffDirectives = async (): Promise<HandoffDirective[]> => {
    try {
      const q = staffPlan.canListPortfolioVentures
        ? query(collection(db, 'handoffDirectives'), where('programmeId', '==', staffPlan.programmeId))
        : query(
            collection(db, 'handoffDirectives'),
            where('targetRole', '==', 'founder'),
            where('targetVentureOwnerId', '==', uid)
          );
      const snap = await getDocs(q);
      return snap.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          ...(data as unknown as HandoffDirective),
          id: d.id,
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
    } catch {
      return [];
    }
  };

  const fetchProgrammeSettings = async (): Promise<ProgrammeSettings> => {
    try {
      const snap = await getDoc(doc(db, 'programmeSettings', staffPlan.programmeId));
      if (!snap.exists()) {
        return buildDefaultProgrammeSettings(staffPlan.programmeId);
      }
      const d = snap.data() as Record<string, unknown>;
      return {
        id: snap.id,
        programmeId: String(d.programmeId ?? staffPlan.programmeId),
        ventureCentreName: String(d.ventureCentreName ?? 'GIEC Venture Centre'),
        cohortName: String(d.cohortName ?? 'CampusX Builder Cohort'),
        currencySymbol:
          d.currencySymbol === '$' || d.currencySymbol === '€' || d.currencySymbol === '£'
            ? d.currencySymbol
            : '₹',
        isPublic: true,
        updatedBy: typeof d.updatedBy === 'string' ? d.updatedBy : undefined,
        updatedAt: toIsoString(d.updatedAt),
      };
    } catch {
      return buildDefaultProgrammeSettings(staffPlan.programmeId);
    }
  };

  const [
    milestones,
    missions,
    tasks,
    founderVentureTasks,
    checkIns,
    activities,
    evidence,
    xpTransactions,
    achievements,
    auditLogs,
    expenses,
    invoices,
    reports,
    memberships,
    mentorshipSessions,
    feedbackList,
    conversations,
    generatedActions,
    reminders,
    observations,
    ownedProgrammeAnnouncements,
    cohortProgrammeAnnouncements,
    attendanceRecords,
    handoffDirectives,
    programmeSettings,
    portfolioMilestones,
    portfolioTasks,
    portfolioCheckIns,
    portfolioActivities,
    portfolioEvidence,
    portfolioAuditLogs,
    portfolioExpenses,
    portfolioInvoices,
    portfolioReports,
    portfolioSessions,
    portfolioFeedback,
    portfolioGeneratedActions,
    portfolioReminders,
    portfolioObservations,
    portfolioMemberships,
    founderVentureMemberships,
  ] = await Promise.all([
    fetchUserScoped<Milestone>('milestones', (id, d) => ({
      ...(d as unknown as Milestone),
      id,
      createdAt: toIsoString(d.createdAt),
      updatedAt: toIsoString(d.updatedAt),
    })),
    fetchUserScoped<Mission>('missions', (id, d) => ({
      ...(d as unknown as Mission),
      id,
      createdAt: toIsoString(d.createdAt),
      updatedAt: toIsoString(d.updatedAt),
    })),
    fetchUserScoped<Task>('tasks', (id, d) => ({
      ...(d as unknown as Task),
      id,
      createdAt: toIsoString(d.createdAt),
      updatedAt: toIsoString(d.updatedAt),
    })),
    fetchFounderOwnedVentureTasks(),
    fetchUserScoped<CheckIn>('checkIns', (id, d) => ({
      ...(d as unknown as CheckIn),
      id,
      createdAt: toIsoString(d.createdAt),
    })),
    fetchUserScoped<Activity>('activities', (id, d) => ({
      ...(d as unknown as Activity),
      id,
      createdAt: toIsoString(d.createdAt),
      updatedAt: toIsoString(d.updatedAt),
    })),
    fetchUserScoped<Evidence>('evidence', (id, d) => ({
      ...(d as unknown as Evidence),
      id,
      createdAt: toIsoString(d.createdAt),
      updatedAt: toIsoString(d.updatedAt),
    })),
    fetchUserScoped<XPTransaction>('xpTransactions', (id, d) => ({
      ...(d as unknown as XPTransaction),
      id,
      createdAt: toIsoString(d.createdAt),
    })),
    fetchUserScoped('achievements', (id, d) => ({
      id,
      founderId: String(d.founderId ?? ''),
      userId: String(d.userId ?? ''),
      code: String(d.code ?? ''),
      title: String(d.title ?? ''),
      description: 'Founder Quest milestone unlocked.',
      unlockedAt: toIsoString(d.unlockedAt),
    })),
    fetchUserScoped<AuditLog>('auditLogs', (id, d) => ({
      ...(d as unknown as AuditLog),
      id,
      createdAt: toIsoString(d.createdAt),
      updatedAt: toIsoString(d.updatedAt),
    })),
    fetchUserScoped<Expense>('expenses', (id, d) => ({
      ...(d as unknown as Expense),
      id,
      createdAt: toIsoString(d.createdAt),
    })),
    fetchUserScoped<Invoice>('invoices', (id, d) => ({
      ...(d as unknown as Invoice),
      id,
      createdAt: toIsoString(d.createdAt),
    })),
    fetchUserScoped<Report>('reports', (id, d) => ({
      ...(d as unknown as Report),
      id,
      createdAt: toIsoString(d.createdAt),
    })),
    fetchUserScoped<VentureMembership>('ventureMemberships', (id, d) => ({
      ...(d as unknown as VentureMembership),
      id,
      createdAt: toIsoString(d.createdAt),
    })),
    fetchUserScoped<MentorshipSession>('mentorshipSessions', (id, d) => ({
      ...(d as unknown as MentorshipSession),
      id,
      scheduledFor: 'Upcoming slot',
      createdAt: toIsoString(d.createdAt),
    })),
    fetchUserScoped<Feedback>('feedback', (id, d) => ({
      id,
      ventureId: String(d.ventureId ?? ''),
      userId: String(d.userId ?? ''),
      sessionId: String(d.sessionId ?? ''),
      mentorName: String(d.mentorName ?? 'Cohort Mentor'),
      summary: String(d.summary ?? ''),
      followUpActions: [],
      createdAt: toIsoString(d.createdAt),
    })),
    fetchUserScoped<Conversation>('conversations', (id, d) => ({
      ...(d as unknown as Conversation),
      id,
      conversationId: String(d.conversationId ?? id),
      activeVentureId:
        typeof d.activeVentureId === 'string' && d.activeVentureId.trim()
          ? d.activeVentureId
          : null,
      organisationId: String(d.organisationId ?? DEFAULT_ORGANISATION_ID),
      programmeId: String(d.programmeId ?? DEFAULT_PROGRAMME_ID),
      role: (d.role as ActiveWorkspaceRole) ?? 'founder',
      scopeType: (d.scopeType as Conversation['scopeType']) ?? 'venture',
      createdAt: toIsoString(d.createdAt),
      updatedAt: toIsoString(d.updatedAt),
    })),
    fetchUserScoped<GeneratedAction>('generatedActions', (id, d) => ({
      ...(d as unknown as GeneratedAction),
      id,
      actionId: String(d.actionId ?? id),
      actionPayload: parseActionPayloadSummary(d.actionPayloadSummary),
      createdAt: toIsoString(d.createdAt),
      updatedAt: toIsoString(d.updatedAt),
    })),
    fetchUserScoped<Reminder>('reminders', (id, d) => ({
      ...(d as unknown as Reminder),
      id,
      dueLabel: String(d.dueLabel ?? ''),
      createdAt: toIsoString(d.createdAt),
      updatedAt: toIsoString(d.updatedAt),
    })),
    fetchUserScoped<Observation>('observations', (id, d) => ({
      ...(d as unknown as Observation),
      id,
      createdAt: toIsoString(d.createdAt),
    })),
    fetchUserScoped<ProgrammeAnnouncement>('programmeAnnouncements', (id, d) => ({
      ...(d as unknown as ProgrammeAnnouncement),
      id,
      createdAt: toIsoString(d.createdAt),
    })),
    fetchProgrammeAnnouncements(),
    fetchAttendanceRecords(),
    fetchHandoffDirectives(),
    fetchProgrammeSettings(),
    fetchPortfolioScopedByVentureIds<Milestone>(
      staffPlan.canListExecutionRecords,
      'milestones',
      (id, d) => ({
        ...(d as unknown as Milestone),
        id,
        createdAt: toIsoString(d.createdAt),
        updatedAt: toIsoString(d.updatedAt),
      })
    ),
    fetchPortfolioScopedByVentureIds<Task>(staffPlan.canListExecutionRecords, 'tasks', (id, d) => ({
      ...(d as unknown as Task),
      id,
      createdAt: toIsoString(d.createdAt),
      updatedAt: toIsoString(d.updatedAt),
    })),
    fetchPortfolioScopedByVentureIds<CheckIn>(
      staffPlan.canListExecutionRecords,
      'checkIns',
      (id, d) => ({
        ...(d as unknown as CheckIn),
        id,
        createdAt: toIsoString(d.createdAt),
      })
    ),
    fetchPortfolioScopedByVentureIds<Activity>(
      staffPlan.canListExecutionRecords,
      'activities',
      (id, d) => ({
        ...(d as unknown as Activity),
        id,
        createdAt: toIsoString(d.createdAt),
        updatedAt: toIsoString(d.updatedAt),
      })
    ),
    fetchPortfolioScopedByVentureIds<Evidence>(
      staffPlan.canListExecutionRecords,
      'evidence',
      (id, d) => ({
        ...(d as unknown as Evidence),
        id,
        createdAt: toIsoString(d.createdAt),
        updatedAt: toIsoString(d.updatedAt),
      })
    ),
    fetchPortfolioScopedByVentureIds<AuditLog>(
      staffPlan.canListAuditLogs,
      'auditLogs',
      (id, d) => ({
        ...(d as unknown as AuditLog),
        id,
        createdAt: toIsoString(d.createdAt),
        updatedAt: toIsoString(d.updatedAt),
      })
    ),
    fetchPortfolioScopedByVentureIds<Expense>(
      staffPlan.canListFinancialRecords,
      'expenses',
      (id, d) => ({
        ...(d as unknown as Expense),
        id,
        createdAt: toIsoString(d.createdAt),
      })
    ),
    fetchPortfolioScopedByVentureIds<Invoice>(
      staffPlan.canListFinancialRecords,
      'invoices',
      (id, d) => ({
        ...(d as unknown as Invoice),
        id,
        createdAt: toIsoString(d.createdAt),
      })
    ),
    fetchPortfolioScopedByVentureIds<Report>(
      staffPlan.canListReportsAndActions,
      'reports',
      (id, d) => ({
        ...(d as unknown as Report),
        id,
        createdAt: toIsoString(d.createdAt),
      })
    ),
    fetchPortfolioScopedByVentureIds<MentorshipSession>(
      staffPlan.canListExecutionRecords,
      'mentorshipSessions',
      (id, d) => ({
        ...(d as unknown as MentorshipSession),
        id,
        scheduledFor: 'Upcoming slot',
        createdAt: toIsoString(d.createdAt),
      })
    ),
    fetchPortfolioScopedByVentureIds<Feedback>(
      staffPlan.canListExecutionRecords,
      'feedback',
      (id, d) => ({
        id,
        ventureId: String(d.ventureId ?? ''),
        userId: String(d.userId ?? ''),
        sessionId: String(d.sessionId ?? ''),
        mentorName: String(d.mentorName ?? 'Cohort Mentor'),
        summary: String(d.summary ?? ''),
        followUpActions: [],
        createdAt: toIsoString(d.createdAt),
      })
    ),
    fetchPortfolioScopedByVentureIds<GeneratedAction>(
      staffPlan.canListReportsAndActions,
      'generatedActions',
      (id, d) => ({
        ...(d as unknown as GeneratedAction),
        id,
        actionId: String(d.actionId ?? id),
        actionPayload: parseActionPayloadSummary(d.actionPayloadSummary),
        createdAt: toIsoString(d.createdAt),
        updatedAt: toIsoString(d.updatedAt),
      })
    ),
    fetchPortfolioScopedByVentureIds<Reminder>(
      staffPlan.canListExecutionRecords,
      'reminders',
      (id, d) => ({
        ...(d as unknown as Reminder),
        id,
        dueLabel: String(d.dueLabel ?? ''),
        createdAt: toIsoString(d.createdAt),
        updatedAt: toIsoString(d.updatedAt),
      })
    ),
    fetchPortfolioScopedByVentureIds<Observation>(
      staffPlan.canListExecutionRecords,
      'observations',
      (id, d) => ({
        ...(d as unknown as Observation),
        id,
        createdAt: toIsoString(d.createdAt),
      })
    ),
    fetchPortfolioScopedByVentureIds<VentureMembership>(
      staffPlan.canListPortfolioVentures,
      'ventureMemberships',
      (id, d) => ({
        ...(d as unknown as VentureMembership),
        id,
        createdAt: toIsoString(d.createdAt),
      })
    ),
    fetchFounderOwnedVentureMemberships(),
  ]);

  const sortDesc = <T extends { createdAt: string }>(arr: T[]) =>
    [...arr].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  let invitations: Invitation[] = [];
  try {
    if (staffPlan.canListPortfolioVentures || isPrimaryAdminEmail(email)) {
      const invSnap = await getDocs(collection(db, 'invitations'));
      invitations = invSnap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          token: String(d.token ?? ''),
          role: (d.role as ActiveWorkspaceRole) ?? 'founder',
          ventureId: d.ventureId ? String(d.ventureId) : null,
          ventureName: d.ventureName ? String(d.ventureName) : null,
          targetEmail: d.targetEmail ? String(d.targetEmail) : null,
          assignedName: d.assignedName ? String(d.assignedName) : '',
          createdByUserId: String(d.createdByUserId ?? ''),
          createdByRole: (d.createdByRole as ActiveWorkspaceRole) ?? 'facilitator',
          createdByName: String(d.createdByName ?? 'Admin'),
          status: (d.status as 'pending' | 'claimed' | 'revoked') ?? 'pending',
          claimedByUserId: d.claimedByUserId ? String(d.claimedByUserId) : null,
          claimedByEmail: d.claimedByEmail ? String(d.claimedByEmail) : null,
          claimedAt: d.claimedAt ? toIsoString(d.claimedAt) : null,
          createdAt: toIsoString(d.createdAt),
          updatedAt: toIsoString(d.updatedAt),
        } as Invitation;
      });
    }
  } catch {
    invitations = [];
  }

  let companyDocuments: CompanyDocument[] = [];
  try {
    const docSnap = await getDocs(collection(db, 'companyDocuments'));
    companyDocuments = docSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ventureId: String(data.ventureId ?? ''),
        ventureName: data.ventureName ? String(data.ventureName) : undefined,
        title: String(data.title ?? 'Document'),
        docType: (data.docType as CompanyDocumentType) ?? 'other',
        fileUrl: data.fileUrl ? String(data.fileUrl) : undefined,
        driveUrl: data.driveUrl ? String(data.driveUrl) : undefined,
        defaultAccessEmail: String(data.defaultAccessEmail ?? 'thiyagarajanpraveen@gmail.com'),
        notes: data.notes ? String(data.notes) : undefined,
        uploadedByUserId: String(data.uploadedByUserId ?? ''),
        uploadedByUserName: String(data.uploadedByUserName ?? ''),
        verified: Boolean(data.verified),
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
      };
    });
  } catch {
    companyDocuments = [];
  }

  let pitchDecks: PitchDeck[] = [];
  try {
    const deckSnap = await getDocs(collection(db, 'pitchDecks'));
    pitchDecks = deckSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ventureId: String(data.ventureId ?? ''),
        ventureName: String(data.ventureName ?? ''),
        tagline: String(data.tagline ?? ''),
        currentStageIndex: (data.currentStageIndex as VentureStageIndex) ?? 1,
        currentStageName: (data.currentStageName as VentureStageName) ?? 'Idea & Discovery',
        slides: (data.slides as PitchSlide[]) ?? [],
        version: Number(data.version ?? 1),
        lastSyncedAt: toIsoString(data.lastSyncedAt),
        createdAt: toIsoString(data.createdAt),
        updatedAt: toIsoString(data.updatedAt),
      };
    });
  } catch {
    pitchDecks = [];
  }

  let sessionLogs: UserSessionLog[] = [];
  try {
    if (isPrimaryAdminEmail(email)) {
      const logSnap = await getDocs(collection(db, 'sessionLogs'));
      sessionLogs = logSnap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          userId: String(data.userId ?? ''),
          userEmail: String(data.userEmail ?? ''),
          userName: String(data.userName ?? ''),
          role: (data.role as ActiveWorkspaceRole) ?? 'founder',
          ventureId: data.ventureId ? String(data.ventureId) : null,
          ventureName: data.ventureName ? String(data.ventureName) : null,
          eventType: (data.eventType as UserSessionEventType) ?? 'session_active',
          details: String(data.details ?? ''),
          ipHint: data.ipHint ? String(data.ipHint) : undefined,
          timestamp: toIsoString(data.timestamp),
        };
      });
    }
  } catch {
    sessionLogs = [];
  }

  const now = isoNow();
  const allAccessibleVentures = [...portfolioVentures, ...ventures];
  const persistedFacConv = conversations.find(
    (c) => c.conversationId === 'conv_facilitator_default' || c.role === 'facilitator'
  );
  const restoredFacilitatorVentureId =
    persistedFacConv?.activeVentureId &&
    allAccessibleVentures.some((v) => v.id === persistedFacConv.activeVentureId)
      ? persistedFacConv.activeVentureId
      : (portfolioVentures[0]?.id ?? activeVenture?.id ?? null);

  const normalizedConversations = ensureDefaultConversations(
    conversations,
    activeVenture?.id ?? '',
    restoredFacilitatorVentureId ?? activeVenture?.id ?? '',
    uid,
    now
  );

  return {
    founder,
    ventures,
    portfolioVentures: sortDesc(portfolioVentures),
    activeVenture,
    facilitatorActiveVentureId: restoredFacilitatorVentureId,
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: staffPlan.programmeId,
    conversations: normalizedConversations,
    milestones: mergeByIdDesc(milestones, portfolioMilestones),
    missions: sortDesc(missions),
    tasks: mergeByIdDesc(mergeByIdDesc(tasks, founderVentureTasks), portfolioTasks),
    checkIns: mergeByIdDesc(checkIns, portfolioCheckIns),
    activities: mergeByIdDesc(activities, portfolioActivities),
    evidence: mergeByIdDesc(evidence, portfolioEvidence),
    xpTransactions: sortDesc(xpTransactions),
    achievements,
    auditLogs: mergeByIdDesc(auditLogs, portfolioAuditLogs),
    generatedActions: mergeByIdDesc(generatedActions, portfolioGeneratedActions),
    reminders: mergeByIdDesc(reminders, portfolioReminders),
    observations: mergeByIdDesc(observations, portfolioObservations),
    programmeAnnouncements: mergeByIdDesc(ownedProgrammeAnnouncements, cohortProgrammeAnnouncements),
    attendanceRecords: sortDesc(attendanceRecords),
    handoffDirectives: sortDesc(handoffDirectives),
    programmeSettings,
    roleAssignments: sortDesc(roleAssignments),
    invitations: sortDesc(invitations),
    companyDocuments: sortDesc(companyDocuments),
    pitchDecks: sortDesc(pitchDecks),
    sessionLogs: [...sessionLogs].sort((a, b) => b.timestamp.localeCompare(a.timestamp)),
    expenses: mergeByIdDesc(expenses, portfolioExpenses),
    invoices: mergeByIdDesc(invoices, portfolioInvoices),
    reports: mergeByIdDesc(reports, portfolioReports),
    memberships: mergeByIdDesc(
      mergeByIdDesc(memberships, founderVentureMemberships),
      portfolioMemberships
    ),
    mentorshipSessions: mergeByIdDesc(mentorshipSessions, portfolioSessions),
    feedbackList: mergeByIdDesc(feedbackList, portfolioFeedback),
  };
}

export interface OnboardingInput {
  founderName: string;
  headline: string;
  ventureName: string;
  ventureTagline: string;
  industry: string;
  problemStatement: string;
  stageIndex: VentureStageIndex;
}

export async function createOnboardingWorkspace(
  mode: AuthMode,
  uid: string,
  email: string,
  photoURL: string | undefined,
  input: OnboardingInput
): Promise<WorkspaceState> {
  const now = isoNow();
  const founderId = makeSafeId('founder');
  const ventureId = makeSafeId('venture');
  const membershipId = makeSafeId('mem');
  const missionId = makeSafeId('mission');
  const xpId = makeSafeId('xp');
  const auditId = makeSafeId('aud');

  const stageCfg = getStageByIndex(input.stageIndex);
  const founderName = sanitizeText(input.founderName, BLUEPRINT_LIMITS.NAME_MAX) || 'Founder';
  const headline = sanitizeText(input.headline, 160) || 'Building with CampusX VentureOS';
  const ventureName = sanitizeText(input.ventureName, BLUEPRINT_LIMITS.NAME_MAX);
  const ventureTagline = sanitizeText(input.ventureTagline, BLUEPRINT_LIMITS.TAGLINE_MAX);
  const industry = sanitizeText(input.industry, BLUEPRINT_LIMITS.INDUSTRY_MAX) || 'Software';
  const problemStatement = sanitizeMultilineText(
    input.problemStatement,
    BLUEPRINT_LIMITS.PROBLEM_MAX
  );

  const founder: Founder = {
    id: founderId,
    userId: uid,
    name: founderName,
    headline,
    questLevelIndex: 1,
    questLevelName: 'Problem Explorer',
    questXp: 50,
    streakDays: 1,
    activeVentureId: ventureId,
    programmeId: DEFAULT_PROGRAMME_ID,
    createdAt: now,
    updatedAt: now,
  };

  const venture: Venture = {
    id: ventureId,
    ownerId: uid,
    founderName,
    name: ventureName,
    tagline: ventureTagline,
    industry,
    problemStatement,
    stageIndex: input.stageIndex,
    stageName: stageCfg.name,
    stageGateStatus: 'active',
    customerDiscoveryCount: 0,
    productProgressPct: input.stageIndex === 1 ? 15 : 40,
    businessSummary: 'Initial venture workspace created during founder onboarding.',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    memberUserIds: [uid],
    createdAt: now,
    updatedAt: now,
  };

  const milestones: Milestone[] = stageCfg.defaultMilestones.map((title, idx) => ({
    id: makeSafeId('ms'),
    ventureId,
    userId: uid,
    stageIndex: input.stageIndex,
    title: sanitizeText(title, BLUEPRINT_LIMITS.TITLE_MAX),
    category: idx === 0 ? 'customer_discovery' : idx === 1 ? 'product' : 'business',
    status: 'pending',
    evidenceRequired: sanitizeText(
      stageCfg.evidenceRequirements[idx] ?? 'Founder evidence upload',
      240
    ),
    createdAt: now,
    updatedAt: now,
  }));

  const mission: Mission = {
    id: missionId,
    userId: uid,
    founderId,
    ventureId,
    title: `Log your first ${stageCfg.name} check-in for ${ventureName}`,
    description: 'Share what you tested or learned today so your AI companion can structure tasks.',
    xpReward: 50,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  };

  const xpTx: XPTransaction = {
    id: xpId,
    founderId,
    userId: uid,
    amount: 50,
    reason: 'Completed founder & venture onboarding',
    source: 'mission',
    createdAt: now,
  };

  const auditLog: AuditLog = {
    id: auditId,
    ventureId,
    userId: uid,
    source: 'founder',
    actionType: 'venture_created',
    targetCollection: 'ventures',
    targetId: ventureId,
    summary: `Created venture "${ventureName}" at Stage ${input.stageIndex}: ${stageCfg.name}.`,
    status: 'executed',
    reversible: false,
    createdAt: now,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      await setDoc(doc(db, 'users', uid), {
        uid,
        displayName: founderName,
        ...(photoURL ? { photoURL: photoURL.slice(0, 500) } : {}),
        role: 'founder',
        activeFounderId: founderId,
        activeVentureId: ventureId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
    }

    try {
      await setDoc(doc(db, 'users', uid, 'private', 'info'), {
        uid,
        email: email.slice(0, 200),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `users/${uid}/private/info`);
    }

    try {
      await setDoc(doc(db, 'founders', founderId), {
        id: founderId,
        userId: uid,
        name: founderName,
        headline,
        questLevelIndex: 1,
        questLevelName: 'Problem Explorer',
        questXp: 50,
        streakDays: 1,
        activeVentureId: ventureId,
        programmeId: DEFAULT_PROGRAMME_ID,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `founders/${founderId}`);
    }

    try {
      await setDoc(doc(db, 'ventures', ventureId), {
        id: ventureId,
        ownerId: uid,
        founderName,
        name: ventureName,
        tagline: ventureTagline,
        industry,
        problemStatement,
        stageIndex: input.stageIndex,
        stageName: stageCfg.name,
        stageGateStatus: 'active',
        customerDiscoveryCount: 0,
        productProgressPct: venture.productProgressPct,
        businessSummary: venture.businessSummary,
        organisationId: DEFAULT_ORGANISATION_ID,
        programmeId: DEFAULT_PROGRAMME_ID,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `ventures/${ventureId}`);
    }

    try {
      await setDoc(doc(db, 'ventureMemberships', membershipId), {
        id: membershipId,
        ventureId,
        userId: uid,
        founderId,
        memberName: founderName,
        role: 'lead_founder',
        status: 'active',
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `ventureMemberships/${membershipId}`);
    }

    await Promise.all([
      ...milestones.map((ms) =>
        setDoc(doc(db, 'milestones', ms.id), {
          id: ms.id,
          ventureId: ms.ventureId,
          userId: ms.userId,
          stageIndex: ms.stageIndex,
          title: ms.title,
          category: ms.category,
          status: ms.status,
          evidenceRequired: ms.evidenceRequired ?? '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((err) => handleFirestoreError(err, OperationType.CREATE, `milestones/${ms.id}`))
      ),
      setDoc(doc(db, 'missions', mission.id), {
        id: mission.id,
        userId: uid,
        founderId,
        ventureId,
        title: mission.title,
        description: mission.description ?? '',
        xpReward: mission.xpReward,
        status: mission.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch((err) => handleFirestoreError(err, OperationType.CREATE, `missions/${mission.id}`)),
      setDoc(doc(db, 'xpTransactions', xpTx.id), {
        id: xpTx.id,
        founderId,
        userId: uid,
        amount: xpTx.amount,
        reason: xpTx.reason,
        source: xpTx.source,
        createdAt: serverTimestamp(),
      }).catch((err) =>
        handleFirestoreError(err, OperationType.CREATE, `xpTransactions/${xpTx.id}`)
      ),
      setDoc(doc(db, 'auditLogs', auditLog.id), {
        id: auditLog.id,
        ventureId,
        userId: uid,
        source: auditLog.source,
        actionType: auditLog.actionType,
        targetCollection: auditLog.targetCollection,
        targetId: auditLog.targetId,
        summary: auditLog.summary,
        status: auditLog.status,
        reversible: auditLog.reversible,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }).catch((err) => handleFirestoreError(err, OperationType.CREATE, `auditLogs/${auditLog.id}`)),
    ]);
  }

  const portfolioVentures = mode === 'demo' ? createSeededPortfolioVentures(now) : [];
  const defaultConversations = ensureDefaultConversations(
    [],
    venture.id,
    portfolioVentures[0]?.id ?? venture.id,
    uid,
    now
  );

  if (mode === 'firebase') {
    await Promise.all(defaultConversations.map((conv) => persistConversationToFirestore(conv)));
  }

  const nextState: WorkspaceState = {
    founder,
    ventures: [venture],
    portfolioVentures,
    activeVenture: venture,
    facilitatorActiveVentureId: portfolioVentures[0]?.id ?? venture.id,
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    conversations: defaultConversations,
    milestones,
    missions: [mission],
    tasks: [],
    checkIns: [],
    activities: [],
    evidence: [],
    xpTransactions: [xpTx],
    achievements: [],
    auditLogs: [auditLog],
    generatedActions: [],
    reminders: [],
    observations: [],
    programmeAnnouncements: [],
    attendanceRecords: [],
    handoffDirectives: [],
    programmeSettings: buildDefaultProgrammeSettings(DEFAULT_PROGRAMME_ID, now),
    roleAssignments: [],
    invitations: [],
    companyDocuments: [],
    pitchDecks: [],
    sessionLogs: [],
    expenses: [],
    invoices: [],
    reports: [],
    memberships: [
      {
        id: membershipId,
        ventureId,
        userId: uid,
        founderId,
        memberName: founderName,
        role: 'lead_founder',
        status: 'active',
        createdAt: now,
      },
    ],
    mentorshipSessions: [],
    feedbackList: [],
  };

  if (mode === 'demo') {
    saveDemoWorkspace(nextState);
  }
  return nextState;
}

export async function createVentureRecord(
  mode: AuthMode,
  current: WorkspaceState,
  input: {
    name: string;
    tagline: string;
    industry: string;
    problemStatement: string;
    stageIndex: VentureStageIndex;
    founderName?: string;
    keepActiveVenture?: boolean;
  }
): Promise<WorkspaceState> {
  if (!current.founder) return current;
  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const ventureId = makeSafeId('venture');
  const stageCfg = getStageByIndex(input.stageIndex);
  const cleanName = sanitizeText(input.name, BLUEPRINT_LIMITS.NAME_MAX) || 'Untitled Startup';
  const cleanTagline =
    sanitizeText(input.tagline, BLUEPRINT_LIMITS.TAGLINE_MAX) ||
    `${cleanName} — CampusX Builder Venture`;
  const cleanFounderName =
    sanitizeText(input.founderName || current.founder.name, BLUEPRINT_LIMITS.NAME_MAX) ||
    current.founder.name;

  const venture: Venture = {
    id: ventureId,
    ownerId: uid,
    founderName: cleanFounderName,
    name: cleanName,
    tagline: cleanTagline,
    industry: sanitizeText(input.industry, BLUEPRINT_LIMITS.INDUSTRY_MAX) || 'Technology',
    problemStatement: sanitizeMultilineText(input.problemStatement, BLUEPRINT_LIMITS.PROBLEM_MAX),
    stageIndex: input.stageIndex,
    stageName: stageCfg.name,
    stageGateStatus: 'active',
    customerDiscoveryCount: 0,
    productProgressPct: 10,
    businessSummary: 'Newly created venture workspace.',
    organisationId: current.organisationId,
    programmeId: current.programmeId,
    memberUserIds: [uid],
    createdAt: now,
    updatedAt: now,
  };

  const newMilestones: Milestone[] = stageCfg.defaultMilestones.map((title, idx) => ({
    id: makeSafeId('ms'),
    ventureId,
    userId: uid,
    stageIndex: input.stageIndex,
    title: sanitizeText(title, BLUEPRINT_LIMITS.TITLE_MAX),
    category: idx === 0 ? 'customer_discovery' : idx === 1 ? 'product' : 'business',
    status: 'pending',
    evidenceRequired: sanitizeText(
      stageCfg.evidenceRequirements[idx] ?? 'Supporting evidence artifact',
      240
    ),
    createdAt: now,
    updatedAt: now,
  }));

  const membershipId = makeSafeId('mem');
  const auditLog: AuditLog = {
    id: makeSafeId('aud'),
    ventureId,
    userId: uid,
    source: 'founder',
    actionType: 'venture_created',
    targetCollection: 'ventures',
    targetId: ventureId,
    summary: `Created venture "${venture.name}" at ${stageCfg.name}.`,
    status: 'executed',
    reversible: false,
    createdAt: now,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      await setDoc(doc(db, 'ventures', ventureId), {
        id: venture.id,
        ownerId: venture.ownerId,
        founderName: venture.founderName ?? current.founder.name,
        name: venture.name,
        tagline: venture.tagline,
        industry: venture.industry,
        problemStatement: venture.problemStatement ?? '',
        stageIndex: venture.stageIndex,
        stageName: venture.stageName,
        stageGateStatus: venture.stageGateStatus,
        customerDiscoveryCount: venture.customerDiscoveryCount,
        productProgressPct: venture.productProgressPct,
        businessSummary: venture.businessSummary ?? '',
        organisationId: venture.organisationId ?? DEFAULT_ORGANISATION_ID,
        programmeId: venture.programmeId ?? DEFAULT_PROGRAMME_ID,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'ventureMemberships', membershipId), {
        id: membershipId,
        ventureId,
        userId: uid,
        founderId: current.founder.id,
        memberName: cleanFounderName,
        role: 'lead_founder',
        status: 'active',
        createdAt: serverTimestamp(),
      });
      if (!input.keepActiveVenture) {
        await updateDoc(doc(db, 'founders', current.founder.id), {
          activeVentureId: ventureId,
          updatedAt: serverTimestamp(),
        });
      }
      await Promise.all([
        ...newMilestones.map((ms) =>
          setDoc(doc(db, 'milestones', ms.id), {
            id: ms.id,
            ventureId: ms.ventureId,
            userId: ms.userId,
            stageIndex: ms.stageIndex,
            title: ms.title,
            category: ms.category,
            status: ms.status,
            evidenceRequired: ms.evidenceRequired ?? '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        ),
        setDoc(doc(db, 'auditLogs', auditLog.id), {
          ...auditLog,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      ]);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `ventures/${ventureId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    founder: input.keepActiveVenture
      ? current.founder
      : { ...current.founder, activeVentureId: ventureId, updatedAt: now },
    ventures: [venture, ...current.ventures],
    portfolioVentures: input.keepActiveVenture
      ? [venture, ...current.portfolioVentures.filter((v) => v.id !== ventureId)]
      : current.portfolioVentures,
    activeVenture: input.keepActiveVenture ? current.activeVenture : venture,
    milestones: [...newMilestones, ...current.milestones],
    memberships: [
      {
        id: membershipId,
        ventureId,
        userId: uid,
        founderId: current.founder.id,
        memberName: cleanFounderName,
        role: 'lead_founder',
        status: 'active',
        createdAt: now,
      },
      ...current.memberships,
    ],
    auditLogs: [auditLog, ...current.auditLogs],
  };

  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function switchActiveVenture(
  mode: AuthMode,
  current: WorkspaceState,
  ventureId: string
): Promise<WorkspaceState> {
  const target = current.ventures.find((v) => v.id === ventureId);
  if (!target || !current.founder) return current;
  const now = isoNow();

  const updatedConversations = current.conversations.map((c) =>
    c.conversationId === 'conv_founder_default' || c.role === 'founder'
      ? { ...c, ventureId, activeVentureId: ventureId, scopeType: 'venture' as const, updatedAt: now }
      : c
  );

  if (mode === 'firebase') {
    try {
      await updateDoc(doc(db, 'founders', current.founder.id), {
        activeVentureId: ventureId,
        updatedAt: serverTimestamp(),
      });
      const founderConv = updatedConversations.find(
        (c) => c.conversationId === 'conv_founder_default' || c.role === 'founder'
      );
      if (founderConv) {
        await persistConversationToFirestore(founderConv);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `founders/${current.founder.id}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    founder: { ...current.founder, activeVentureId: ventureId, updatedAt: now },
    activeVenture: target,
    conversations: updatedConversations,
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function setFacilitatorActiveVenture(
  mode: AuthMode,
  current: WorkspaceState,
  ventureId: string | null
): Promise<WorkspaceState> {
  const allPortfolio = [...current.ventures, ...current.portfolioVentures];
  if (ventureId && !allPortfolio.some((v) => v.id === ventureId)) {
    return current;
  }
  const now = isoNow();
  const updatedConversations = current.conversations.map((c) =>
    c.conversationId === 'conv_facilitator_default' || c.role === 'facilitator'
      ? {
          ...c,
          ventureId: ventureId ?? c.ventureId,
          activeVentureId: ventureId,
          scopeType: ventureId ? ('venture' as const) : c.scopeType,
          updatedAt: now,
        }
      : c
  );

  if (mode === 'firebase') {
    const facConv = updatedConversations.find(
      (c) => c.conversationId === 'conv_facilitator_default' || c.role === 'facilitator'
    );
    if (facConv) {
      await persistConversationToFirestore(facConv);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    facilitatorActiveVentureId: ventureId,
    conversations: updatedConversations,
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function toggleReminderStatus(
  mode: AuthMode,
  current: WorkspaceState,
  reminderId: string
): Promise<WorkspaceState> {
  const target = current.reminders.find((r) => r.id === reminderId);
  if (!target) return current;
  const nextStatus: Reminder['status'] = target.status === 'completed' ? 'scheduled' : 'completed';
  const now = isoNow();

  if (mode === 'firebase') {
    try {
      await updateDoc(doc(db, 'reminders', reminderId), {
        dueLabel: target.dueLabel,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `reminders/${reminderId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    reminders: current.reminders.map((r) =>
      r.id === reminderId ? { ...r, status: nextStatus, updatedAt: now } : r
    ),
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function resolveReminderDueLabel(
  mode: AuthMode,
  current: WorkspaceState,
  reminderId: string,
  dueLabel: string
): Promise<WorkspaceState> {
  const cleanLabel = sanitizeText(dueLabel, 120);
  if (!cleanLabel) return current;
  const now = isoNow();

  if (mode === 'firebase') {
    try {
      await updateDoc(doc(db, 'reminders', reminderId), {
        dueLabel: cleanLabel,
        status: 'scheduled',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `reminders/${reminderId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    reminders: current.reminders.map((r) =>
      r.id === reminderId
        ? { ...r, dueLabel: cleanLabel, status: 'scheduled', updatedAt: now }
        : r
    ),
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function applyAICheckInResult(
  mode: AuthMode,
  current: WorkspaceState,
  payload: {
    rawInput: string;
    inputMode: 'text' | 'voice' | 'image' | 'multimodal';
    attachmentPreview?: string;
    attachmentName?: string;
    attachmentKind?: AttachmentKind;
    aiResult: AICheckInResponse;
    actorRole?: ActiveWorkspaceRole;
    actorName?: string;
    conversationId?: string;
    sourceChannel?: SourceChannel;
    selectedVentureId?: string | null;
  }
): Promise<WorkspaceState> {
  if (!current.founder) return current;
  const actorRole: ActiveWorkspaceRole = payload.actorRole ?? 'founder';
  if (actorRole === 'founder' && !current.activeVenture) return current;

  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const actorName =
    payload.actorName ??
    (actorRole === 'facilitator'
      ? 'Facilitator / Chief Facilitator'
      : actorRole === 'operations'
        ? 'CampusX Coordinator'
        : actorRole === 'ceo'
          ? 'GIEC CEO'
          : current.founder.name);
  const sourceChannel: SourceChannel =
    payload.sourceChannel ??
    (actorRole === 'facilitator'
      ? 'facilitator_chat'
      : actorRole === 'operations'
        ? 'coordinator_chat'
        : actorRole === 'ceo'
          ? 'ceo_chat'
          : actorRole === 'mentor'
            ? 'mentor_workspace'
            : 'founder_chat');
  const conversationId =
    payload.conversationId ??
    (actorRole === 'facilitator'
      ? 'conv_facilitator_default'
      : actorRole === 'operations'
        ? 'conv_operations_default'
        : actorRole === 'ceo'
          ? 'conv_ceo_default'
          : 'conv_founder_default');
  const checkInId = makeSafeId('ci');
  const cleanAttachmentName = payload.attachmentName
    ? sanitizeText(payload.attachmentName, BLUEPRINT_LIMITS.ATTACHMENT_NAME_MAX)
    : undefined;

  // Deduplicated searchable venture pool
  const allVenturesMap = new Map<string, Venture>();
  for (const v of [...current.ventures, ...current.portfolioVentures]) {
    allVenturesMap.set(v.id, v);
  }
  const allVentures = Array.from(allVenturesMap.values());

  // 1. Clarification Needed -> Record conversation turn ONLY, ZERO mutations to venture records or XP
  if (payload.aiResult.status === 'clarification_needed') {
    const contextVentureId =
      payload.selectedVentureId ?? current.activeVenture?.id ?? 'scope_portfolio';
    const clarificationCheckIn: CheckIn = {
      id: checkInId,
      ventureId: contextVentureId,
      founderId: current.founder.id,
      userId: uid,
      conversationId,
      actorRole,
      actorName,
      sourceChannel,
      scopeType: payload.aiResult.scopeType ?? 'venture',
      targetVentureName: 'Clarification Needed',
      rawInput: sanitizeMultilineText(payload.rawInput, BLUEPRINT_LIMITS.CHECKIN_INPUT_MAX),
      inputMode: payload.inputMode,
      aiSummary: sanitizeText(
        payload.aiResult.clarificationQuestion || payload.aiResult.activitySummary,
        BLUEPRINT_LIMITS.AI_SUMMARY_MAX
      ),
      assistantReply: sanitizeText(
        payload.aiResult.clarificationQuestion || payload.aiResult.assistantReply,
        BLUEPRINT_LIMITS.AI_SUMMARY_MAX
      ),
      structuredRows: (payload.aiResult.structuredRows ?? []).slice(0, 6),
      nextBestAction: sanitizeText(payload.aiResult.nextBestAction, BLUEPRINT_LIMITS.NEXT_ACTION_MAX),
      clarificationPrompt: sanitizeText(
        payload.aiResult.clarificationQuestion || payload.aiResult.assistantReply,
        BLUEPRINT_LIMITS.AI_SUMMARY_MAX
      ),
      xpAwarded: 0,
      attachmentPreview: payload.attachmentPreview,
      attachmentName: cleanAttachmentName,
      attachmentKind: payload.attachmentKind,
      createdAt: now,
    };

    const clarificationAction: GeneratedAction = {
      id: makeSafeId('actn'),
      actionId: '',
      userId: uid,
      conversationId,
      actorUserId: uid,
      actorRole,
      ventureId: null,
      programmeId: current.programmeId,
      actionType: 'clarification_requested',
      actionPayload: {
        question: clarificationCheckIn.clarificationPrompt,
        resolutionSource: payload.aiResult.resolutionSource ?? 'ambiguous',
      },
      actionSummary: sanitizeText(
        clarificationCheckIn.clarificationPrompt || 'Requested startup clarification.',
        360
      ),
      sourceMessageId: checkInId,
      executionStatus: 'clarification_needed',
      approvalStatus: 'not_required',
      createdAt: now,
      updatedAt: now,
    };
    clarificationAction.actionId = clarificationAction.id;

    if (mode === 'firebase') {
      await persistGeneratedActionToFirestore(clarificationAction);
    }

    const nextState: WorkspaceState = {
      ...current,
      checkIns: [clarificationCheckIn, ...current.checkIns],
      generatedActions: [clarificationAction, ...current.generatedActions],
    };
    if (mode === 'demo') saveDemoWorkspace(nextState);
    return nextState;
  }

  const staffActorRole: 'facilitator' | 'operations' | 'ceo' | 'admin' =
    actorRole === 'operations' || actorRole === 'ceo' || actorRole === 'admin'
      ? actorRole
      : 'facilitator';

  const buildAttendanceRecordsFromAI = (): AttendanceRecord[] => {
    if (actorRole === 'founder' || !Array.isArray(payload.aiResult.attendanceEntries)) return [];
    const todayDate = now.slice(0, 10);
    const created: AttendanceRecord[] = [];
    for (const entry of payload.aiResult.attendanceEntries.slice(0, 20)) {
      const matched =
        (entry.ventureId ? allVentures.find((v) => v.id === entry.ventureId) : undefined) ??
        matchVentureByName(allVentures, entry.ventureName);
      if (!matched) continue;
      created.push({
        id: makeSafeId('att'),
        programmeId: matched.programmeId ?? current.programmeId,
        sessionTitle: sanitizeText(entry.sessionTitle || 'Cohort Session', 160),
        sessionDate: sanitizeText(entry.sessionDate || todayDate, 40),
        ventureId: matched.id,
        ventureName: sanitizeText(matched.name, 120),
        ventureOwnerId: matched.ownerId,
        status:
          entry.status === 'absent' || entry.status === 'excused' ? entry.status : 'present',
        recordedByUserId: uid,
        recordedByRole: staffActorRole,
        recordedByName: sanitizeText(actorName, 100),
        ...(entry.note ? { note: sanitizeText(entry.note, 300) } : {}),
        createdAt: now,
      });
    }
    return created;
  };

  const buildHandoffFromAI = (fallbackVenture?: Venture): HandoffDirective | null => {
    const draft = payload.aiResult.handoffDraft;
    if (actorRole === 'founder' || !draft || !draft.title?.trim() || !draft.detail?.trim()) {
      return null;
    }
    const matched = matchVentureByName(allVentures, draft.ventureName) ?? fallbackVenture;
    return {
      id: makeSafeId('hnd'),
      programmeId: matched?.programmeId ?? current.programmeId,
      ...(matched ? { ventureId: matched.id, ventureName: sanitizeText(matched.name, 120), targetVentureOwnerId: matched.ownerId } : {}),
      fromUserId: uid,
      fromRole: staffActorRole,
      fromName: sanitizeText(actorName, 100),
      targetRole:
        draft.targetRole === 'founder' ||
        draft.targetRole === 'facilitator' ||
        draft.targetRole === 'operations'
          ? draft.targetRole
          : 'facilitator',
      title: sanitizeText(draft.title, 160),
      detail: sanitizeText(draft.detail, 600),
      status: 'open',
      conversationId,
      createdAt: now,
      updatedAt: now,
    };
  };

  const persistAttendanceRecords = (records: AttendanceRecord[]) =>
    records.map((rec) =>
      setDoc(doc(db, 'attendanceRecords', rec.id), {
        id: rec.id,
        programmeId: rec.programmeId,
        sessionTitle: rec.sessionTitle,
        sessionDate: rec.sessionDate,
        ventureId: rec.ventureId,
        ventureName: rec.ventureName,
        ...(rec.ventureOwnerId ? { ventureOwnerId: rec.ventureOwnerId } : {}),
        status: rec.status,
        recordedByUserId: rec.recordedByUserId,
        recordedByRole: rec.recordedByRole,
        ...(rec.recordedByName ? { recordedByName: rec.recordedByName } : {}),
        ...(rec.note ? { note: rec.note } : {}),
        createdAt: serverTimestamp(),
      }).catch(() => undefined)
    );

  const persistHandoffDirective = (directive: HandoffDirective) =>
    setDoc(doc(db, 'handoffDirectives', directive.id), {
      id: directive.id,
      programmeId: directive.programmeId,
      ...(directive.ventureId ? { ventureId: directive.ventureId } : {}),
      ...(directive.ventureName ? { ventureName: directive.ventureName } : {}),
      ...(directive.targetVentureOwnerId
        ? { targetVentureOwnerId: directive.targetVentureOwnerId }
        : {}),
      fromUserId: directive.fromUserId,
      fromRole: directive.fromRole,
      ...(directive.fromName ? { fromName: directive.fromName } : {}),
      targetRole: directive.targetRole,
      title: directive.title,
      detail: directive.detail,
      status: directive.status,
      ...(directive.conversationId ? { conversationId: directive.conversationId } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }).catch(() => undefined);

  // 2. Programme-wide Scope -> Create ProgrammeAnnouncement / AttendanceRecords / HandoffDirective, zero startup activity mutations
  if (payload.aiResult.scopeType === 'programme') {
    const newAttendance = buildAttendanceRecordsFromAI();
    const newHandoff = buildHandoffFromAI();
    const shouldCreateAnnouncement =
      Boolean(payload.aiResult.programmeAnnouncementDraft?.title?.trim()) ||
      (newAttendance.length === 0 && !newHandoff);

    const annId = makeSafeId('ann');
    const annTitle = sanitizeText(
      payload.aiResult.programmeAnnouncementDraft?.title || 'Cohort Programme Announcement',
      160
    );
    const annMessage = sanitizeMultilineText(
      payload.aiResult.programmeAnnouncementDraft?.message ||
        payload.aiResult.activitySummary ||
        payload.rawInput,
      1000
    );
    const announcement: ProgrammeAnnouncement | null = shouldCreateAnnouncement
      ? {
          id: annId,
          userId: uid,
          programmeId: current.programmeId,
          actorRole: staffActorRole,
          actorName,
          title: annTitle,
          message: annMessage,
          createdAt: now,
        }
      : null;

    const progCheckIn: CheckIn = {
      id: checkInId,
      ventureId: 'scope_programme',
      founderId: current.founder.id,
      userId: uid,
      conversationId,
      actorRole,
      actorName,
      sourceChannel,
      scopeType: 'programme',
      targetVentureName: newAttendance.length > 0 ? 'Session Attendance' : 'Cohort Programme',
      rawInput: sanitizeMultilineText(payload.rawInput, BLUEPRINT_LIMITS.CHECKIN_INPUT_MAX),
      inputMode: payload.inputMode,
      aiSummary: sanitizeText(payload.aiResult.activitySummary, BLUEPRINT_LIMITS.AI_SUMMARY_MAX),
      assistantReply: sanitizeText(payload.aiResult.assistantReply, 1500),
      structuredRows: (payload.aiResult.structuredRows ?? []).slice(0, 6),
      nextBestAction: sanitizeText(payload.aiResult.nextBestAction, BLUEPRINT_LIMITS.NEXT_ACTION_MAX),
      xpAwarded: 0,
      ...(newAttendance.length > 0
        ? {
            loggedAttendanceCount: newAttendance.length,
            loggedAttendanceSummary: newAttendance.map((a) => ({
              ventureName: a.ventureName,
              status: a.status,
            })),
          }
        : {}),
      ...(newHandoff
        ? {
            createdHandoff: {
              id: newHandoff.id,
              targetRole: newHandoff.targetRole,
              title: newHandoff.title,
              ventureName: newHandoff.ventureName,
            },
          }
        : {}),
      createdAt: now,
    };

    const progActionId = makeSafeId('actn');
    const progAction: GeneratedAction = {
      id: progActionId,
      actionId: progActionId,
      userId: uid,
      conversationId,
      actorUserId: uid,
      actorRole,
      ventureId: null,
      programmeId: current.programmeId,
      actionType:
        newAttendance.length > 0
          ? 'attendance_logged'
          : newHandoff
            ? 'handoff_created'
            : 'programme_announcement',
      actionPayload:
        newAttendance.length > 0
          ? { attendanceCount: newAttendance.length }
          : newHandoff
            ? { directiveId: newHandoff.id, targetRole: newHandoff.targetRole }
            : { announcementId: annId, title: annTitle },
      actionSummary: sanitizeText(
        newAttendance.length > 0
          ? `Recorded attendance for ${newAttendance.length} startups.`
          : newHandoff
            ? `Sent follow-up directive "${newHandoff.title}" to ${newHandoff.targetRole}.`
            : `Published cohort announcement "${annTitle}" (programme-wide).`,
        360
      ),
      sourceMessageId: checkInId,
      executionStatus: 'executed',
      approvalStatus: 'not_required',
      createdAt: now,
      updatedAt: now,
    };

    const updatedProgConversations = current.conversations.map((c) =>
      c.conversationId === conversationId
        ? {
            ...c,
            title: deriveAutoThreadTitle(c.title, payload.rawInput),
            scopeType: 'programme' as const,
            updatedAt: now,
          }
        : c
    );

    if (mode === 'firebase') {
      const updatedProgConv = updatedProgConversations.find(
        (c) => c.conversationId === conversationId
      );
      await Promise.all([
        setDoc(doc(db, 'checkIns', progCheckIn.id), {
          id: progCheckIn.id,
          ventureId: 'scope_programme',
          founderId: progCheckIn.founderId,
          userId: progCheckIn.userId,
          conversationId: progCheckIn.conversationId,
          actorRole: progCheckIn.actorRole,
          actorName: progCheckIn.actorName,
          sourceChannel: sourceChannel === 'venture_workspace' ? 'facilitator_chat' : sourceChannel,
          scopeType: 'programme',
          targetVentureName: progCheckIn.targetVentureName,
          rawInput: progCheckIn.rawInput,
          inputMode: progCheckIn.inputMode,
          aiSummary: progCheckIn.aiSummary,
          assistantReply: progCheckIn.assistantReply ?? progCheckIn.aiSummary,
          nextBestAction: progCheckIn.nextBestAction,
          xpAwarded: 0,
          createdAt: serverTimestamp(),
        }).catch(() => undefined),
        ...(announcement
          ? [
              setDoc(doc(db, 'programmeAnnouncements', announcement.id), {
                id: announcement.id,
                userId: announcement.userId,
                programmeId: announcement.programmeId,
                actorRole: announcement.actorRole,
                actorName: announcement.actorName,
                title: announcement.title,
                message: announcement.message,
                createdAt: serverTimestamp(),
              }).catch(() => undefined),
            ]
          : []),
        ...persistAttendanceRecords(newAttendance),
        ...(newHandoff ? [persistHandoffDirective(newHandoff)] : []),
        persistGeneratedActionToFirestore(progAction),
        ...(updatedProgConv ? [persistConversationToFirestore(updatedProgConv)] : []),
      ]);
    }

    const nextState: WorkspaceState = {
      ...current,
      checkIns: [progCheckIn, ...current.checkIns],
      programmeAnnouncements: announcement
        ? [announcement, ...current.programmeAnnouncements]
        : current.programmeAnnouncements,
      attendanceRecords: [...newAttendance, ...current.attendanceRecords],
      handoffDirectives: newHandoff
        ? [newHandoff, ...current.handoffDirectives]
        : current.handoffDirectives,
      generatedActions: [progAction, ...current.generatedActions],
      conversations: updatedProgConversations,
    };
    if (mode === 'demo') saveDemoWorkspace(nextState);
    return nextState;
  }

  // 3. Portfolio Read-Only Scope -> Record conversational analysis (and optional executive handoff), zero startup mutations
  if (payload.aiResult.scopeType === 'portfolio') {
    const newHandoff = buildHandoffFromAI();

    const portfolioCheckIn: CheckIn = {
      id: checkInId,
      ventureId: 'scope_portfolio',
      founderId: current.founder.id,
      userId: uid,
      conversationId,
      actorRole,
      actorName,
      sourceChannel,
      scopeType: 'portfolio',
      targetVentureName: 'Authorised Portfolio',
      rawInput: sanitizeMultilineText(payload.rawInput, BLUEPRINT_LIMITS.CHECKIN_INPUT_MAX),
      inputMode: payload.inputMode,
      aiSummary: sanitizeText(payload.aiResult.activitySummary, BLUEPRINT_LIMITS.AI_SUMMARY_MAX),
      assistantReply: sanitizeText(payload.aiResult.assistantReply, 1500),
      structuredRows: (payload.aiResult.structuredRows ?? []).slice(0, 6),
      nextBestAction: sanitizeText(payload.aiResult.nextBestAction, BLUEPRINT_LIMITS.NEXT_ACTION_MAX),
      xpAwarded: 0,
      ...(newHandoff
        ? {
            createdHandoff: {
              id: newHandoff.id,
              targetRole: newHandoff.targetRole,
              title: newHandoff.title,
              ventureName: newHandoff.ventureName,
            },
          }
        : {}),
      createdAt: now,
    };

    const portActionId = makeSafeId('actn');
    const portAction: GeneratedAction = {
      id: portActionId,
      actionId: portActionId,
      userId: uid,
      conversationId,
      actorUserId: uid,
      actorRole,
      ventureId: null,
      programmeId: current.programmeId,
      actionType: newHandoff ? 'handoff_created' : 'portfolio_analysis',
      actionPayload: newHandoff
        ? { directiveId: newHandoff.id, targetRole: newHandoff.targetRole }
        : { readOnly: true },
      actionSummary: sanitizeText(
        newHandoff
          ? `Sent follow-up directive "${newHandoff.title}" to ${newHandoff.targetRole}.`
          : 'Generated read-only portfolio analysis (0 startup mutations).',
        360
      ),
      sourceMessageId: checkInId,
      executionStatus: 'executed',
      approvalStatus: 'not_required',
      createdAt: now,
      updatedAt: now,
    };

    const updatedPortfolioConversations = current.conversations.map((c) =>
      c.conversationId === conversationId
        ? {
            ...c,
            title: deriveAutoThreadTitle(c.title, payload.rawInput),
            scopeType: 'portfolio' as const,
            updatedAt: now,
          }
        : c
    );

    if (mode === 'firebase') {
      const updatedPortConv = updatedPortfolioConversations.find(
        (c) => c.conversationId === conversationId
      );
      await Promise.all([
        setDoc(doc(db, 'checkIns', portfolioCheckIn.id), {
          id: portfolioCheckIn.id,
          ventureId: 'scope_portfolio',
          founderId: portfolioCheckIn.founderId,
          userId: portfolioCheckIn.userId,
          conversationId: portfolioCheckIn.conversationId,
          actorRole: portfolioCheckIn.actorRole,
          actorName: portfolioCheckIn.actorName,
          sourceChannel: sourceChannel === 'venture_workspace' ? 'ceo_chat' : sourceChannel,
          scopeType: 'portfolio',
          targetVentureName: portfolioCheckIn.targetVentureName,
          rawInput: portfolioCheckIn.rawInput,
          inputMode: portfolioCheckIn.inputMode,
          aiSummary: portfolioCheckIn.aiSummary,
          assistantReply: portfolioCheckIn.assistantReply ?? portfolioCheckIn.aiSummary,
          nextBestAction: portfolioCheckIn.nextBestAction,
          xpAwarded: 0,
          createdAt: serverTimestamp(),
        }).catch(() => undefined),
        ...(newHandoff ? [persistHandoffDirective(newHandoff)] : []),
        persistGeneratedActionToFirestore(portAction),
        ...(updatedPortConv ? [persistConversationToFirestore(updatedPortConv)] : []),
      ]);
    }

    const nextState: WorkspaceState = {
      ...current,
      checkIns: [portfolioCheckIn, ...current.checkIns],
      handoffDirectives: newHandoff
        ? [newHandoff, ...current.handoffDirectives]
        : current.handoffDirectives,
      generatedActions: [portAction, ...current.generatedActions],
      conversations: updatedPortfolioConversations,
    };
    if (mode === 'demo') saveDemoWorkspace(nextState);
    return nextState;
  }

  // 4. Single Venture Scope -> Resolve exact target venture strictly
  let targetVenture: Venture | undefined;
  if (payload.aiResult.resolvedVentureId) {
    targetVenture = allVentures.find((v) => v.id === payload.aiResult.resolvedVentureId);
  }
  if (!targetVenture && payload.selectedVentureId) {
    targetVenture = allVentures.find((v) => v.id === payload.selectedVentureId);
  }
  if (!targetVenture && payload.aiResult.detectedVentureName) {
    targetVenture = allVentures.find(
      (v) => v.name.toLowerCase() === payload.aiResult.detectedVentureName.toLowerCase()
    );
  }
  if (!targetVenture) {
    targetVenture = current.activeVenture ?? allVentures[0];
  }
  if (!targetVenture) {
    return current;
  }

  // Founder safety invariant: never allow founder actor to mutate an unowned venture
  if (
    actorRole === 'founder' &&
    targetVenture.ownerId !== uid &&
    !(targetVenture.memberUserIds ?? []).includes(uid)
  ) {
    throw new Error(`Permission denied: ${targetVenture.name} is outside your authorised ventures.`);
  }

  const xpAwarded =
    actorRole === 'founder' ? clampInt(payload.aiResult.xpAwarded, 0, 150) : 0;
  const badgeLabel =
    xpAwarded > 0 && payload.aiResult.badgeLabel?.trim()
      ? sanitizeText(payload.aiResult.badgeLabel.trim(), 60)
      : undefined;

  const ventureAttendance = buildAttendanceRecordsFromAI();
  const ventureHandoff = buildHandoffFromAI(targetVenture);
  const receiptDraft = payload.aiResult.receiptExtraction;

  const checkIn: CheckIn = {
    id: checkInId,
    ventureId: targetVenture.id,
    founderId: current.founder.id,
    userId: uid,
    conversationId,
    actorRole,
    actorName,
    sourceChannel,
    scopeType: 'venture',
    targetVentureName: targetVenture.name,
    rawInput: sanitizeMultilineText(payload.rawInput, BLUEPRINT_LIMITS.CHECKIN_INPUT_MAX),
    inputMode: payload.inputMode,
    aiSummary: sanitizeText(payload.aiResult.activitySummary, BLUEPRINT_LIMITS.AI_SUMMARY_MAX),
    assistantReply: sanitizeText(payload.aiResult.assistantReply, 1500),
    structuredRows: (payload.aiResult.structuredRows ?? []).slice(0, 6),
    badgeLabel,
    nextBestAction: sanitizeText(payload.aiResult.nextBestAction, BLUEPRINT_LIMITS.NEXT_ACTION_MAX),
    blockers: payload.aiResult.blockers.slice(0, 5),
    clarificationPrompt: payload.aiResult.clarificationQuestion,
    xpAwarded,
    attachmentPreview: payload.attachmentPreview,
    attachmentName: cleanAttachmentName,
    attachmentKind: payload.attachmentKind,
    ...(ventureAttendance.length > 0
      ? {
          loggedAttendanceCount: ventureAttendance.length,
          loggedAttendanceSummary: ventureAttendance.map((a) => ({
            ventureName: a.ventureName,
            status: a.status,
          })),
        }
      : {}),
    ...(ventureHandoff
      ? {
          createdHandoff: {
            id: ventureHandoff.id,
            targetRole: ventureHandoff.targetRole,
            title: ventureHandoff.title,
            ventureName: ventureHandoff.ventureName,
          },
        }
      : {}),
    createdAt: now,
  };

  const activitySource: Activity['source'] =
    actorRole === 'facilitator'
      ? 'facilitator'
      : actorRole === 'operations'
        ? 'operations'
        : actorRole === 'ceo'
          ? 'ceo'
          : actorRole === 'mentor'
            ? 'mentor'
            : 'ai_companion';

  const newActivities: Activity[] = payload.aiResult.extractedActivities.slice(0, 4).map((act) => ({
    id: makeSafeId('act'),
    ventureId: targetVenture.id,
    userId: uid,
    checkInId,
    conversationId,
    title: sanitizeText(act.title, BLUEPRINT_LIMITS.TITLE_MAX),
    outcome: sanitizeText(act.outcome, BLUEPRINT_LIMITS.OUTCOME_MAX),
    category: act.category,
    source: activitySource,
    actorRole,
    actorName,
    sourceChannel,
    status: 'recorded',
    createdAt: now,
    updatedAt: now,
  }));

  const taskSource: Task['source'] =
    actorRole === 'facilitator'
      ? 'facilitator'
      : actorRole === 'operations'
        ? 'operations'
        : actorRole === 'ceo'
          ? 'ceo'
          : actorRole === 'mentor'
            ? 'mentor'
            : 'ai_companion';

  const newTasks: Task[] = payload.aiResult.routineTasks.slice(0, 4).map((t) => ({
    id: makeSafeId('task'),
    ventureId: targetVenture.id,
    ventureOwnerId: targetVenture.ownerId,
    userId: uid,
    title: sanitizeText(t.title, BLUEPRINT_LIMITS.TITLE_MAX),
    category: t.category,
    status: 'todo',
    source: taskSource,
    actorRole,
    actorName,
    conversationId,
    createdAt: now,
    updatedAt: now,
  }));

  const newEvidence: Evidence[] = payload.aiResult.evidenceDraft
    ? [
        {
          id: makeSafeId('ev'),
          ventureId: targetVenture.id,
          userId: uid,
          activityId: newActivities[0]?.id,
          title: sanitizeText(payload.aiResult.evidenceDraft.title, BLUEPRINT_LIMITS.TITLE_MAX),
          summary: sanitizeText(
            payload.aiResult.evidenceDraft.summary,
            BLUEPRINT_LIMITS.SUMMARY_MAX
          ),
          verificationStatus: 'pending_verification',
          createdAt: now,
          updatedAt: now,
        },
      ]
    : [];

  const newObservation: Observation | null = payload.aiResult.observationNote?.trim()
    ? {
        id: makeSafeId('obs'),
        ventureId: targetVenture.id,
        userId: uid,
        conversationId,
        actorRole,
        actorName,
        note: sanitizeMultilineText(payload.aiResult.observationNote, 800),
        createdAt: now,
      }
    : null;

  const newReminder: Reminder | null = payload.aiResult.reminderDraft
    ? {
        id: makeSafeId('rem'),
        ventureId: targetVenture.id,
        userId: uid,
        conversationId,
        actorRole,
        actorName,
        title: sanitizeText(payload.aiResult.reminderDraft.title, 160),
        dueLabel: sanitizeText(payload.aiResult.reminderDraft.dueLabel, 120),
        status: payload.aiResult.reminderDraft.needsDateClarification
          ? 'needs_date_clarification'
          : 'scheduled',
        createdAt: now,
        updatedAt: now,
      }
    : null;

  const newXpTx: XPTransaction | null =
    xpAwarded > 0
      ? {
          id: makeSafeId('xp'),
          founderId: current.founder.id,
          userId: uid,
          amount: xpAwarded,
          reason: sanitizeText(`Check-in: ${targetVenture.name}`, 200),
          source: 'check_in',
          createdAt: now,
        }
      : null;

  const updatedXp = current.founder.questXp + xpAwarded;
  const nextQuestLevel = getQuestLevelForXp(updatedXp);
  const updatedFounder: Founder =
    xpAwarded > 0
      ? {
          ...current.founder,
          questXp: updatedXp,
          questLevelIndex: nextQuestLevel.index,
          questLevelName: nextQuestLevel.name,
          streakDays: current.founder.streakDays === 0 ? 1 : current.founder.streakDays,
          updatedAt: now,
        }
      : current.founder;

  // Update allowed progress metrics strictly for targetVenture (never auto-advance stageIndex!)
  const updatedVenture: Venture =
    actorRole === 'founder'
      ? {
          ...targetVenture,
          customerDiscoveryCount:
            targetVenture.customerDiscoveryCount +
            clampInt(payload.aiResult.customerDiscoveryIncrement, 0, 20),
          productProgressPct: clampInt(
            targetVenture.productProgressPct + payload.aiResult.productProgressIncrement,
            0,
            100
          ),
          updatedAt: now,
        }
      : targetVenture;

  const auditSource: AuditLog['source'] =
    actorRole === 'facilitator'
      ? 'facilitator'
      : actorRole === 'operations'
        ? 'operations'
        : actorRole === 'ceo'
          ? 'ceo'
          : actorRole === 'mentor'
            ? 'mentor'
            : 'ai_companion';

  const newAuditLogs: AuditLog[] = [
    ...newActivities.map((act) => ({
      id: makeSafeId('aud'),
      ventureId: targetVenture.id,
      userId: uid,
      source: auditSource,
      actorRole,
      actorName,
      sourceChannel,
      conversationId,
      actionType: 'activity_recorded',
      targetCollection: 'activities',
      targetId: act.id,
      summary: sanitizeText(
        `${actorName} recorded activity "${act.title}" for ${targetVenture.name}`,
        BLUEPRINT_LIMITS.AUDIT_SUMMARY_MAX
      ),
      status: 'executed' as const,
      reversible: true,
      createdAt: now,
      updatedAt: now,
    })),
    ...newTasks.map((task) => ({
      id: makeSafeId('aud'),
      ventureId: targetVenture.id,
      userId: uid,
      source: auditSource,
      actorRole,
      actorName,
      sourceChannel,
      conversationId,
      actionType: 'task_created',
      targetCollection: 'tasks',
      targetId: task.id,
      summary: sanitizeText(
        `${actorName} created task "${task.title}" for ${targetVenture.name}`,
        BLUEPRINT_LIMITS.AUDIT_SUMMARY_MAX
      ),
      status: 'executed' as const,
      reversible: true,
      createdAt: now,
      updatedAt: now,
    })),
    ...newEvidence.map((ev) => ({
      id: makeSafeId('aud'),
      ventureId: targetVenture.id,
      userId: uid,
      source: auditSource,
      actorRole,
      actorName,
      sourceChannel,
      conversationId,
      actionType: 'evidence_verification',
      targetCollection: 'evidence',
      targetId: ev.id,
      summary: sanitizeText(
        `Evidence "${ev.title}" queued for human verification.`,
        BLUEPRINT_LIMITS.AUDIT_SUMMARY_MAX
      ),
      status: 'pending_human_approval' as const,
      reversible: false,
      createdAt: now,
      updatedAt: now,
    })),
    ...(newReminder
      ? [
          {
            id: makeSafeId('aud'),
            ventureId: targetVenture.id,
            userId: uid,
            source: auditSource,
            actorRole,
            actorName,
            sourceChannel,
            conversationId,
            actionType: 'reminder_scheduled',
            targetCollection: 'reminders',
            targetId: newReminder.id,
            summary: sanitizeText(
              `${actorName} added reminder "${newReminder.title}" (${newReminder.dueLabel})`,
              BLUEPRINT_LIMITS.AUDIT_SUMMARY_MAX
            ),
            status: 'executed' as const,
            reversible: true,
            createdAt: now,
            updatedAt: now,
          },
        ]
      : []),
  ];

  const newExpenses: Expense[] = [];
  for (const gated of payload.aiResult.gatedRequests.slice(0, 3)) {
    const targetId = makeSafeId('gate');
    if (gated.actionType === 'expense_approval' || gated.actionType === 'payment_approval') {
      const amountPaise =
        gated.amountCents && gated.amountCents > 0
          ? clampInt(gated.amountCents, 0, 100000000)
          : receiptDraft && receiptDraft.amountInr > 0
            ? clampInt(Math.round(receiptDraft.amountInr * 100), 0, 100000000)
            : 0;
      const exp: Expense = {
        id: targetId,
        ventureId: targetVenture.id,
        userId: uid,
        title: sanitizeText(gated.title, 140),
        amountCents: amountPaise,
        approvalStatus: 'pending_human_approval',
        createdAt: now,
      };
      newExpenses.push(exp);
    }

    newAuditLogs.push({
      id: makeSafeId('aud'),
      ventureId: targetVenture.id,
      userId: uid,
      source: auditSource,
      actorRole,
      actorName,
      sourceChannel,
      conversationId,
      actionType: gated.actionType,
      targetCollection:
        gated.actionType === 'expense_approval' || gated.actionType === 'payment_approval'
          ? 'expenses'
          : 'ventures',
      targetId:
        gated.actionType === 'expense_approval' || gated.actionType === 'payment_approval'
          ? targetId
          : targetVenture.id,
      summary: sanitizeText(
        `Human approval required: ${gated.title} — ${gated.reason}`,
        BLUEPRINT_LIMITS.AUDIT_SUMMARY_MAX
      ),
      status: 'pending_human_approval',
      reversible: false,
      createdAt: now,
      updatedAt: now,
    });
  }

  // If Gemini extracted a receipt/bill in INR without queueing an expense, create the pending expense entry cleanly.
  if (receiptDraft && receiptDraft.vendor?.trim() && receiptDraft.amountInr > 0) {
    if (newExpenses.length === 0) {
      const receiptExpId = makeSafeId('exp');
      const exp: Expense = {
        id: receiptExpId,
        ventureId: targetVenture.id,
        userId: uid,
        title: sanitizeText(`${receiptDraft.vendor} — ${receiptDraft.category || 'Bill'}`, 140),
        amountCents: clampInt(Math.round(receiptDraft.amountInr * 100), 0, 100000000),
        approvalStatus: 'pending_human_approval',
        createdAt: now,
      };
      newExpenses.push(exp);
    }
    checkIn.extractedReceipt = {
      vendor: sanitizeText(receiptDraft.vendor, 120),
      amountInr: Math.max(0, Number(receiptDraft.amountInr) || 0),
      category: sanitizeText(receiptDraft.category || 'Expense', 60),
      ...(receiptDraft.dateLabel ? { dateLabel: sanitizeText(receiptDraft.dateLabel, 40) } : {}),
      expenseId: newExpenses[0]?.id,
    };
  } else if (newExpenses.length > 0) {
    checkIn.extractedReceipt = {
      vendor: newExpenses[0].title,
      amountInr: newExpenses[0].amountCents / 100,
      category: 'Expense',
      expenseId: newExpenses[0].id,
    };
  }

  const newGeneratedActions: GeneratedAction[] = [
    ...newActivities.map((act) => {
      const id = makeSafeId('actn');
      return {
        id,
        actionId: id,
        userId: uid,
        conversationId,
        actorUserId: uid,
        actorRole,
        ventureId: targetVenture.id,
        programmeId: targetVenture.programmeId ?? current.programmeId,
        actionType: 'activity_recorded',
        actionPayload: { activityId: act.id, title: act.title, category: act.category },
        actionSummary: sanitizeText(
          `${actorName}: ${act.title} (${targetVenture.name})`,
          360
        ),
        sourceMessageId: checkInId,
        executionStatus: 'executed' as const,
        approvalStatus: 'not_required' as const,
        createdAt: now,
        updatedAt: now,
      };
    }),
    ...newTasks.map((task) => {
      const id = makeSafeId('actn');
      return {
        id,
        actionId: id,
        userId: uid,
        conversationId,
        actorUserId: uid,
        actorRole,
        ventureId: targetVenture.id,
        programmeId: targetVenture.programmeId ?? current.programmeId,
        actionType: 'task_created',
        actionPayload: { taskId: task.id, title: task.title, category: task.category },
        actionSummary: sanitizeText(
          `${actorName}: Task "${task.title}" (${targetVenture.name})`,
          360
        ),
        sourceMessageId: checkInId,
        executionStatus: 'executed' as const,
        approvalStatus: 'not_required' as const,
        createdAt: now,
        updatedAt: now,
      };
    }),
    ...(newReminder
      ? [
          (() => {
            const id = makeSafeId('actn');
            return {
              id,
              actionId: id,
              userId: uid,
              conversationId,
              actorUserId: uid,
              actorRole,
              ventureId: targetVenture.id,
              programmeId: targetVenture.programmeId ?? current.programmeId,
              actionType: 'reminder_scheduled',
              actionPayload: {
                reminderId: newReminder.id,
                dueLabel: newReminder.dueLabel,
                status: newReminder.status,
              },
              actionSummary: sanitizeText(
                `Reminder: ${newReminder.title} — ${newReminder.dueLabel}`,
                360
              ),
              sourceMessageId: checkInId,
              executionStatus:
                newReminder.status === 'needs_date_clarification'
                  ? ('clarification_needed' as const)
                  : ('executed' as const),
              approvalStatus: 'not_required' as const,
              createdAt: now,
              updatedAt: now,
            };
          })(),
        ]
      : []),
    ...newExpenses.map((exp) => {
      const id = makeSafeId('actn');
      return {
        id,
        actionId: id,
        userId: uid,
        conversationId,
        actorUserId: uid,
        actorRole,
        ventureId: targetVenture.id,
        programmeId: targetVenture.programmeId ?? current.programmeId,
        actionType: 'expense_approval',
        actionPayload: { expenseId: exp.id, title: exp.title, amountCents: exp.amountCents },
        actionSummary: sanitizeText(`Expense pending approval: ${exp.title}`, 360),
        sourceMessageId: checkInId,
        executionStatus: 'pending_human_approval' as const,
        approvalStatus: 'pending_human_approval' as const,
        createdAt: now,
        updatedAt: now,
      };
    }),
  ];

  // In Firebase mode, persist records for owned ventures AND live Firestore portfolio ventures.
  const isOwnedFirestoreVenture = current.ventures.some((v) => v.id === targetVenture.id);
  const isLiveFirestoreVenture =
    isOwnedFirestoreVenture || current.portfolioVentures.some((v) => v.id === targetVenture.id);

  if (mode === 'firebase' && isLiveFirestoreVenture) {
    const writes: Promise<unknown>[] = [
      setDoc(doc(db, 'checkIns', checkIn.id), {
        id: checkIn.id,
        ventureId: checkIn.ventureId,
        founderId: checkIn.founderId,
        userId: checkIn.userId,
        conversationId: checkIn.conversationId,
        actorRole: checkIn.actorRole,
        actorName: checkIn.actorName,
        sourceChannel:
          sourceChannel === 'venture_workspace' ? 'founder_chat' : sourceChannel,
        scopeType: 'venture',
        targetVentureName: targetVenture.name,
        rawInput: checkIn.rawInput,
        inputMode: checkIn.inputMode,
        aiSummary: checkIn.aiSummary,
        assistantReply: checkIn.assistantReply ?? checkIn.aiSummary,
        nextBestAction: checkIn.nextBestAction,
        xpAwarded: checkIn.xpAwarded,
        ...(checkIn.attachmentName ? { attachmentName: checkIn.attachmentName } : {}),
        ...(checkIn.attachmentKind ? { attachmentKind: checkIn.attachmentKind } : {}),
        createdAt: serverTimestamp(),
      }).catch((err) => handleFirestoreError(err, OperationType.CREATE, `checkIns/${checkIn.id}`)),
      ...(xpAwarded > 0
        ? [
            updateDoc(doc(db, 'founders', updatedFounder.id), {
              questXp: updatedFounder.questXp,
              questLevelIndex: updatedFounder.questLevelIndex,
              questLevelName: updatedFounder.questLevelName,
              streakDays: updatedFounder.streakDays,
              updatedAt: serverTimestamp(),
            }).catch((err) =>
              handleFirestoreError(err, OperationType.UPDATE, `founders/${updatedFounder.id}`)
            ),
          ]
        : []),
      ...(isOwnedFirestoreVenture
        ? [
            updateDoc(doc(db, 'ventures', updatedVenture.id), {
              customerDiscoveryCount: updatedVenture.customerDiscoveryCount,
              productProgressPct: updatedVenture.productProgressPct,
              updatedAt: serverTimestamp(),
            }).catch((err) =>
              handleFirestoreError(err, OperationType.UPDATE, `ventures/${updatedVenture.id}`)
            ),
          ]
        : []),
      ...(newXpTx
        ? [
            setDoc(doc(db, 'xpTransactions', newXpTx.id), {
              ...newXpTx,
              createdAt: serverTimestamp(),
            }).catch((err) =>
              handleFirestoreError(err, OperationType.CREATE, `xpTransactions/${newXpTx.id}`)
            ),
          ]
        : []),
      ...newActivities.map((act) =>
        setDoc(doc(db, 'activities', act.id), {
          id: act.id,
          ventureId: act.ventureId,
          userId: act.userId,
          ...(act.checkInId ? { checkInId: act.checkInId } : {}),
          ...(act.conversationId ? { conversationId: act.conversationId } : {}),
          title: act.title,
          outcome: act.outcome ?? '',
          category: act.category,
          source: act.source,
          actorRole: act.actorRole,
          actorName: act.actorName,
          sourceChannel:
            sourceChannel === 'venture_workspace' ? 'founder_chat' : sourceChannel,
          status: act.status,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((err) => handleFirestoreError(err, OperationType.CREATE, `activities/${act.id}`))
      ),
      ...newTasks.map((task) =>
        setDoc(doc(db, 'tasks', task.id), {
          id: task.id,
          ventureId: task.ventureId,
          ...(task.ventureOwnerId ? { ventureOwnerId: task.ventureOwnerId } : {}),
          userId: task.userId,
          title: task.title,
          category: task.category,
          status: task.status,
          source: task.source,
          actorRole: task.actorRole,
          actorName: task.actorName,
          conversationId: task.conversationId,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((err) => handleFirestoreError(err, OperationType.CREATE, `tasks/${task.id}`))
      ),
      ...newEvidence.map((ev) =>
        setDoc(doc(db, 'evidence', ev.id), {
          id: ev.id,
          ventureId: ev.ventureId,
          userId: ev.userId,
          ...(ev.activityId ? { activityId: ev.activityId } : {}),
          title: ev.title,
          summary: ev.summary ?? '',
          verificationStatus: ev.verificationStatus,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((err) => handleFirestoreError(err, OperationType.CREATE, `evidence/${ev.id}`))
      ),
      ...(isOwnedFirestoreVenture || actorRole === 'operations' || actorRole === 'ceo' || actorRole === 'admin'
        ? newExpenses.map((exp) =>
            setDoc(doc(db, 'expenses', exp.id), {
              ...exp,
              createdAt: serverTimestamp(),
            }).catch((err) => handleFirestoreError(err, OperationType.CREATE, `expenses/${exp.id}`))
          )
        : []),
      ...(newObservation
        ? [
            setDoc(doc(db, 'observations', newObservation.id), {
              id: newObservation.id,
              ventureId: newObservation.ventureId,
              userId: newObservation.userId,
              conversationId: newObservation.conversationId,
              actorRole: newObservation.actorRole,
              actorName: newObservation.actorName,
              note: newObservation.note,
              createdAt: serverTimestamp(),
            }).catch((err) =>
              handleFirestoreError(err, OperationType.CREATE, `observations/${newObservation.id}`)
            ),
          ]
        : []),
      ...(newReminder
        ? [
            setDoc(doc(db, 'reminders', newReminder.id), {
              id: newReminder.id,
              ventureId: newReminder.ventureId,
              userId: newReminder.userId,
              conversationId: newReminder.conversationId,
              actorRole: newReminder.actorRole,
              actorName: newReminder.actorName,
              title: newReminder.title,
              dueLabel: newReminder.dueLabel,
              status: newReminder.status,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }).catch((err) =>
              handleFirestoreError(err, OperationType.CREATE, `reminders/${newReminder.id}`)
            ),
          ]
        : []),
      ...persistAttendanceRecords(ventureAttendance),
      ...(ventureHandoff ? [persistHandoffDirective(ventureHandoff)] : []),
      ...newAuditLogs.map((aud) =>
        setDoc(doc(db, 'auditLogs', aud.id), {
          id: aud.id,
          ventureId: aud.ventureId,
          userId: aud.userId,
          source: aud.source,
          actorRole: aud.actorRole,
          actorName: aud.actorName,
          sourceChannel: aud.sourceChannel,
          conversationId: aud.conversationId,
          actionType: aud.actionType,
          targetCollection: aud.targetCollection,
          targetId: aud.targetId,
          summary: aud.summary,
          status: aud.status,
          reversible: aud.reversible,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch((err) => handleFirestoreError(err, OperationType.CREATE, `auditLogs/${aud.id}`))
      ),
      ...newGeneratedActions.map((ga) => persistGeneratedActionToFirestore(ga)),
    ];

    await Promise.all(writes);
  }

  const updatedConversations = current.conversations.map((c) =>
    c.conversationId === conversationId
      ? {
          ...c,
          title: deriveAutoThreadTitle(c.title, payload.rawInput),
          ventureId: updatedVenture.id,
          activeVentureId: updatedVenture.id,
          scopeType: 'venture' as const,
          updatedAt: now,
        }
      : c
  );

  if (mode === 'firebase') {
    const activeConv = updatedConversations.find((c) => c.conversationId === conversationId);
    if (activeConv) {
      await persistConversationToFirestore(activeConv);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    founder: updatedFounder,
    ventures: current.ventures.map((v) => (v.id === updatedVenture.id ? updatedVenture : v)),
    portfolioVentures: current.portfolioVentures.map((v) =>
      v.id === updatedVenture.id ? updatedVenture : v
    ),
    activeVenture:
      current.activeVenture?.id === updatedVenture.id ? updatedVenture : current.activeVenture,
    facilitatorActiveVentureId:
      actorRole === 'facilitator' ? updatedVenture.id : current.facilitatorActiveVentureId,
    conversations: updatedConversations,
    checkIns: [checkIn, ...current.checkIns],
    activities: [...newActivities, ...current.activities],
    tasks: [...newTasks, ...current.tasks],
    evidence: [...newEvidence, ...current.evidence],
    observations: newObservation ? [newObservation, ...current.observations] : current.observations,
    reminders: newReminder ? [newReminder, ...current.reminders] : current.reminders,
    attendanceRecords: [...ventureAttendance, ...current.attendanceRecords],
    handoffDirectives: ventureHandoff
      ? [ventureHandoff, ...current.handoffDirectives]
      : current.handoffDirectives,
    generatedActions: [...newGeneratedActions, ...current.generatedActions],
    xpTransactions: newXpTx ? [newXpTx, ...current.xpTransactions] : current.xpTransactions,
    auditLogs: [...newAuditLogs, ...current.auditLogs],
    expenses: [...newExpenses, ...current.expenses],
  };

  let finalState = nextState;

  // Auto-capture Google Drive links shared in chat check-ins
  const driveMatch = payload.rawInput.match(/https?:\/\/drive\.google\.com\/[^\s)]+/i);
  if (driveMatch) {
    const driveUrl = driveMatch[0];
    const docRes = await upsertCompanyDocument(mode, finalState, {
      ventureId: targetVenture.id,
      ventureName: targetVenture.name,
      title: payload.attachmentName || `${targetVenture.name} — Shared Document`,
      docType: 'other',
      driveUrl,
      notes: `Shared via check-in: "${sanitizeText(payload.rawInput.slice(0, 100), 100)}"`,
      uploadedByUserId: uid,
      uploadedByUserName: actorName,
      verified: true,
    });
    finalState = docRes.nextState;
  }

  // Auto-sync dynamic Pitch Deck from check-in activities
  finalState = await syncPitchDeckFromCheckIn(mode, finalState, targetVenture.id, payload.aiResult);

  if (mode === 'demo') saveDemoWorkspace(finalState);
  return finalState;
}

export async function toggleTaskStatus(
  mode: AuthMode,
  current: WorkspaceState,
  taskId: string
): Promise<WorkspaceState> {
  const target = current.tasks.find((t) => t.id === taskId);
  if (!target) return current;
  const nextStatus: Task['status'] = target.status === 'done' ? 'todo' : 'done';
  const now = isoNow();

  if (mode === 'firebase') {
    try {
      await updateDoc(doc(db, 'tasks', taskId), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `tasks/${taskId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    tasks: current.tasks.map((t) =>
      t.id === taskId ? { ...t, status: nextStatus, updatedAt: now } : t
    ),
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function correctActivityRecord(
  mode: AuthMode,
  current: WorkspaceState,
  activityId: string,
  updates: { title: string; outcome: string }
): Promise<WorkspaceState> {
  const target = current.activities.find((a) => a.id === activityId);
  if (!target || !current.founder) return current;
  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const cleanTitle = sanitizeText(updates.title, BLUEPRINT_LIMITS.TITLE_MAX) || target.title;
  const cleanOutcome = sanitizeText(updates.outcome, BLUEPRINT_LIMITS.OUTCOME_MAX);
  const auditId = makeSafeId('aud');

  const correctionAudit: AuditLog = {
    id: auditId,
    ventureId: target.ventureId,
    userId: uid,
    source: 'founder',
    actionType: 'activity_corrected',
    targetCollection: 'activities',
    targetId: activityId,
    summary: sanitizeText(
      `Founder corrected AI activity to "${cleanTitle}".`,
      BLUEPRINT_LIMITS.AUDIT_SUMMARY_MAX
    ),
    status: 'corrected',
    reversible: false,
    createdAt: now,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      await updateDoc(doc(db, 'activities', activityId), {
        title: cleanTitle,
        outcome: cleanOutcome,
        status: 'corrected',
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'auditLogs', auditId), {
        ...correctionAudit,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `activities/${activityId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    activities: current.activities.map((a) =>
      a.id === activityId
        ? { ...a, title: cleanTitle, outcome: cleanOutcome, status: 'corrected', updatedAt: now }
        : a
    ),
    auditLogs: [correctionAudit, ...current.auditLogs],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function revertAuditRecord(
  mode: AuthMode,
  current: WorkspaceState,
  auditId: string
): Promise<WorkspaceState> {
  const target = current.auditLogs.find((a) => a.id === auditId);
  if (!target || !target.reversible || target.status !== 'executed') return current;
  const now = isoNow();

  if (mode === 'firebase') {
    try {
      await updateDoc(doc(db, 'auditLogs', auditId), {
        status: 'reverted',
        updatedAt: serverTimestamp(),
      });
      if (target.targetCollection === 'tasks') {
        await updateDoc(doc(db, 'tasks', target.targetId), {
          status: 'reverted',
          updatedAt: serverTimestamp(),
        });
      } else if (target.targetCollection === 'activities') {
        await updateDoc(doc(db, 'activities', target.targetId), {
          status: 'reverted',
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `auditLogs/${auditId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    auditLogs: current.auditLogs.map((l) =>
      l.id === auditId ? { ...l, status: 'reverted', updatedAt: now } : l
    ),
    tasks:
      target.targetCollection === 'tasks'
        ? current.tasks.map((t) =>
            t.id === target.targetId ? { ...t, status: 'reverted', updatedAt: now } : t
          )
        : current.tasks,
    activities:
      target.targetCollection === 'activities'
        ? current.activities.map((a) =>
            a.id === target.targetId ? { ...a, status: 'reverted', updatedAt: now } : a
          )
        : current.activities,
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function requestVentureStageReview(
  mode: AuthMode,
  current: WorkspaceState
): Promise<WorkspaceState> {
  if (!current.activeVenture || !current.founder) return current;
  if (current.activeVenture.stageIndex >= 6) return current;
  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const nextIndex = (current.activeVenture.stageIndex + 1) as VentureStageIndex;
  const nextStageName = getStageNameByIndex(nextIndex);
  const auditId = makeSafeId('aud');

  const stageAudit: AuditLog = {
    id: auditId,
    ventureId: current.activeVenture.id,
    userId: uid,
    source: 'founder',
    actionType: 'venture_stage_progression',
    targetCollection: 'ventures',
    targetId: current.activeVenture.id,
    summary: sanitizeText(
      `Requested human review to advance from ${current.activeVenture.stageName} to ${nextStageName}.`,
      BLUEPRINT_LIMITS.AUDIT_SUMMARY_MAX
    ),
    status: 'pending_human_approval',
    reversible: false,
    createdAt: now,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      await updateDoc(doc(db, 'ventures', current.activeVenture.id), {
        stageGateStatus: 'pending_review',
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'auditLogs', auditId), {
        ...stageAudit,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `ventures/${current.activeVenture.id}`);
    }
  }

  const updatedVenture: Venture = {
    ...current.activeVenture,
    stageGateStatus: 'pending_review',
    updatedAt: now,
  };

  const nextState: WorkspaceState = {
    ...current,
    ventures: current.ventures.map((v) => (v.id === updatedVenture.id ? updatedVenture : v)),
    activeVenture: updatedVenture,
    auditLogs: [stageAudit, ...current.auditLogs],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function completeDailyMission(
  mode: AuthMode,
  current: WorkspaceState,
  missionId: string
): Promise<WorkspaceState> {
  const mission = current.missions.find((m) => m.id === missionId);
  if (!mission || mission.status === 'completed' || !current.founder) return current;
  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const xpId = makeSafeId('xp');
  const updatedXp = current.founder.questXp + mission.xpReward;
  const nextLevel = getQuestLevelForXp(updatedXp);

  const xpTx: XPTransaction = {
    id: xpId,
    founderId: current.founder.id,
    userId: uid,
    amount: mission.xpReward,
    reason: sanitizeText(`Mission completed: ${mission.title}`, 200),
    source: 'mission',
    createdAt: now,
  };

  if (mode === 'firebase') {
    try {
      await updateDoc(doc(db, 'missions', missionId), {
        status: 'completed',
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'founders', current.founder.id), {
        questXp: updatedXp,
        questLevelIndex: nextLevel.index,
        questLevelName: nextLevel.name,
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'xpTransactions', xpId), {
        ...xpTx,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `missions/${missionId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    founder: {
      ...current.founder,
      questXp: updatedXp,
      questLevelIndex: nextLevel.index,
      questLevelName: nextLevel.name,
      updatedAt: now,
    },
    missions: current.missions.map((m) =>
      m.id === missionId ? { ...m, status: 'completed', updatedAt: now } : m
    ),
    xpTransactions: [xpTx, ...current.xpTransactions],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function bookMentorshipSession(
  mode: AuthMode,
  current: WorkspaceState,
  mentor: Mentor,
  topic: string
): Promise<WorkspaceState> {
  if (!current.founder || !current.activeVenture) return current;
  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const sessionId = makeSafeId('msess');
  const cleanTopic = sanitizeText(topic, BLUEPRINT_LIMITS.TITLE_MAX);

  const session: MentorshipSession = {
    id: sessionId,
    ventureId: current.activeVenture.id,
    userId: uid,
    mentorId: mentor.id,
    topic: cleanTopic,
    scheduledFor: mentor.availability,
    status: 'scheduled',
    createdAt: now,
  };

  if (mode === 'firebase') {
    try {
      await setDoc(doc(db, 'mentorshipSessions', sessionId), {
        id: session.id,
        ventureId: session.ventureId,
        userId: session.userId,
        mentorId: session.mentorId,
        topic: session.topic,
        status: session.status,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `mentorshipSessions/${sessionId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    mentorshipSessions: [session, ...current.mentorshipSessions],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function dismissPendingAuditRequest(
  mode: AuthMode,
  current: WorkspaceState,
  auditId: string
): Promise<WorkspaceState> {
  const target = current.auditLogs.find((a) => a.id === auditId);
  if (!target || target.status !== 'pending_human_approval') return current;
  const now = isoNow();

  if (mode === 'firebase') {
    try {
      await updateDoc(doc(db, 'auditLogs', auditId), {
        status: 'rejected',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `auditLogs/${auditId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    auditLogs: current.auditLogs.map((a) =>
      a.id === auditId ? { ...a, status: 'rejected', updatedAt: now } : a
    ),
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function updateVentureProfile(
  mode: AuthMode,
  current: WorkspaceState,
  updates: {
    name: string;
    tagline: string;
    industry: string;
    problemStatement: string;
    businessSummary: string;
  }
): Promise<WorkspaceState> {
  if (!current.activeVenture || !current.founder) return current;
  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const cleanName = sanitizeText(updates.name, BLUEPRINT_LIMITS.NAME_MAX) || current.activeVenture.name;
  const cleanTagline =
    sanitizeText(updates.tagline, BLUEPRINT_LIMITS.TAGLINE_MAX) || current.activeVenture.tagline;
  const cleanIndustry =
    sanitizeText(updates.industry, BLUEPRINT_LIMITS.INDUSTRY_MAX) || current.activeVenture.industry;
  const cleanProblem = sanitizeMultilineText(
    updates.problemStatement,
    BLUEPRINT_LIMITS.PROBLEM_MAX
  );
  const cleanBusiness = sanitizeText(updates.businessSummary, 300);
  const auditId = makeSafeId('aud');

  const audit: AuditLog = {
    id: auditId,
    ventureId: current.activeVenture.id,
    userId: uid,
    source: 'founder',
    actionType: 'venture_profile_updated',
    targetCollection: 'ventures',
    targetId: current.activeVenture.id,
    summary: sanitizeText(`Updated venture profile for "${cleanName}".`, BLUEPRINT_LIMITS.AUDIT_SUMMARY_MAX),
    status: 'executed',
    reversible: false,
    createdAt: now,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      await updateDoc(doc(db, 'ventures', current.activeVenture.id), {
        name: cleanName,
        tagline: cleanTagline,
        industry: cleanIndustry,
        problemStatement: cleanProblem,
        businessSummary: cleanBusiness,
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'auditLogs', auditId), {
        ...audit,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `ventures/${current.activeVenture.id}`);
    }
  }

  const updatedVenture: Venture = {
    ...current.activeVenture,
    name: cleanName,
    tagline: cleanTagline,
    industry: cleanIndustry,
    problemStatement: cleanProblem,
    businessSummary: cleanBusiness,
    updatedAt: now,
  };

  const nextState: WorkspaceState = {
    ...current,
    ventures: current.ventures.map((v) => (v.id === updatedVenture.id ? updatedVenture : v)),
    activeVenture: updatedVenture,
    auditLogs: [audit, ...current.auditLogs],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function toggleMilestoneStatus(
  mode: AuthMode,
  current: WorkspaceState,
  milestoneId: string
): Promise<WorkspaceState> {
  const target = current.milestones.find((m) => m.id === milestoneId);
  if (!target) return current;
  const nextStatus: Milestone['status'] =
    target.status === 'pending'
      ? 'in_progress'
      : target.status === 'in_progress'
        ? 'completed'
        : 'pending';
  const now = isoNow();

  if (mode === 'firebase') {
    try {
      await updateDoc(doc(db, 'milestones', milestoneId), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `milestones/${milestoneId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    milestones: current.milestones.map((m) =>
      m.id === milestoneId ? { ...m, status: nextStatus, updatedAt: now } : m
    ),
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function addVentureCollaborator(
  mode: AuthMode,
  current: WorkspaceState,
  input: {
    ventureId?: string;
    memberName: string;
    memberEmail?: string;
    functionalRole?: string;
    role: 'lead_founder' | 'cofounder' | 'advisor';
  }
): Promise<WorkspaceState> {
  const targetVentureId = input.ventureId || current.activeVenture?.id;
  if (!targetVentureId || !current.founder) return current;
  const cleanMemberName = sanitizeText(input.memberName, BLUEPRINT_LIMITS.NAME_MAX);
  if (!cleanMemberName) return current;

  const cleanMemberEmail = input.memberEmail
    ? sanitizeText(input.memberEmail.trim().toLowerCase(), 120)
    : undefined;
  const cleanFunctionalRole = input.functionalRole
    ? sanitizeText(input.functionalRole, 80)
    : undefined;

  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const targetVenture =
    current.ventures.find((v) => v.id === targetVentureId) ||
    current.portfolioVentures.find((v) => v.id === targetVentureId) ||
    (current.activeVenture?.id === targetVentureId ? current.activeVenture : undefined);
  const resolvedVentureOwnerId = targetVenture?.ownerId || uid;
  const now = isoNow();
  const membershipId = makeSafeId('mem');

  const membership: VentureMembership = {
    id: membershipId,
    ventureId: targetVentureId,
    ventureOwnerId: resolvedVentureOwnerId,
    userId: uid,
    founderId: current.founder.id,
    memberName: cleanMemberName,
    ...(cleanMemberEmail ? { memberEmail: cleanMemberEmail } : {}),
    ...(cleanFunctionalRole ? { functionalRole: cleanFunctionalRole } : {}),
    role: input.role,
    status: 'active',
    createdAt: now,
  };

  if (mode === 'firebase') {
    try {
      await setDoc(doc(db, 'ventureMemberships', membershipId), {
        id: membership.id,
        ventureId: membership.ventureId,
        ventureOwnerId: resolvedVentureOwnerId,
        userId: membership.userId,
        founderId: membership.founderId,
        memberName: membership.memberName,
        ...(cleanMemberEmail ? { memberEmail: cleanMemberEmail } : {}),
        ...(cleanFunctionalRole ? { functionalRole: cleanFunctionalRole } : {}),
        role: membership.role,
        status: membership.status,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `ventureMemberships/${membershipId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    memberships: [membership, ...current.memberships],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function toggleCollaboratorStatus(
  mode: AuthMode,
  current: WorkspaceState,
  membershipId: string,
  options?: { allowToggleLead?: boolean }
): Promise<WorkspaceState> {
  const target = current.memberships.find((m) => m.id === membershipId);
  if (!target) return current;
  if (target.role === 'lead_founder' && !options?.allowToggleLead) return current;
  const nextStatus: VentureMembership['status'] =
    target.status === 'active' ? 'revoked' : 'active';

  if (mode === 'firebase') {
    try {
      await updateDoc(doc(db, 'ventureMemberships', membershipId), {
        status: nextStatus,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `ventureMemberships/${membershipId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    memberships: current.memberships.map((m) =>
      m.id === membershipId ? { ...m, status: nextStatus } : m
    ),
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function submitManualEvidence(
  mode: AuthMode,
  current: WorkspaceState,
  input: { title: string; summary: string }
): Promise<WorkspaceState> {
  if (!current.activeVenture || !current.founder) return current;
  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const evId = makeSafeId('ev');
  const auditId = makeSafeId('aud');
  const cleanTitle = sanitizeText(input.title, BLUEPRINT_LIMITS.TITLE_MAX);
  const cleanSummary = sanitizeText(input.summary, BLUEPRINT_LIMITS.SUMMARY_MAX);
  if (!cleanTitle) return current;

  const ev: Evidence = {
    id: evId,
    ventureId: current.activeVenture.id,
    userId: uid,
    title: cleanTitle,
    summary: cleanSummary,
    verificationStatus: 'pending_verification',
    createdAt: now,
    updatedAt: now,
  };

  const audit: AuditLog = {
    id: auditId,
    ventureId: current.activeVenture.id,
    userId: uid,
    source: 'founder',
    actionType: 'evidence_verification',
    targetCollection: 'evidence',
    targetId: evId,
    summary: sanitizeText(
      `Submitted evidence "${cleanTitle}" for human verification.`,
      BLUEPRINT_LIMITS.AUDIT_SUMMARY_MAX
    ),
    status: 'pending_human_approval',
    reversible: false,
    createdAt: now,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      await setDoc(doc(db, 'evidence', evId), {
        id: ev.id,
        ventureId: ev.ventureId,
        userId: ev.userId,
        title: ev.title,
        summary: ev.summary ?? '',
        verificationStatus: ev.verificationStatus,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'auditLogs', auditId), {
        ...audit,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `evidence/${evId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    evidence: [ev, ...current.evidence],
    auditLogs: [audit, ...current.auditLogs],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function submitFinancialEntry(
  mode: AuthMode,
  current: WorkspaceState,
  input: { kind: 'expense' | 'invoice'; title: string; amountDollars: number }
): Promise<WorkspaceState> {
  if (!current.activeVenture || !current.founder) return current;
  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const cleanTitle = sanitizeText(input.title, 140);
  if (!cleanTitle) return current;

  const amountCents = clampInt(Math.round(input.amountDollars * 100), 0, 100000000);
  const itemId = makeSafeId(input.kind === 'expense' ? 'exp' : 'inv');
  const auditId = makeSafeId('aud');
  const targetCol = input.kind === 'expense' ? 'expenses' : 'invoices';

  const record = {
    id: itemId,
    ventureId: current.activeVenture.id,
    userId: uid,
    title: cleanTitle,
    amountCents,
    approvalStatus: 'pending_human_approval' as const,
    createdAt: now,
  };

  const audit: AuditLog = {
    id: auditId,
    ventureId: current.activeVenture.id,
    userId: uid,
    source: 'founder',
    actionType: input.kind === 'expense' ? 'expense_approval' : 'payment_approval',
    targetCollection: targetCol,
    targetId: itemId,
    summary: sanitizeText(
      `Submitted ${input.kind} "${cleanTitle}" ($${(amountCents / 100).toFixed(2)}) for Finance approval.`,
      BLUEPRINT_LIMITS.AUDIT_SUMMARY_MAX
    ),
    status: 'pending_human_approval',
    reversible: false,
    createdAt: now,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      await setDoc(doc(db, targetCol, itemId), {
        ...record,
        createdAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'auditLogs', auditId), {
        ...audit,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `${targetCol}/${itemId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    expenses: input.kind === 'expense' ? [record, ...current.expenses] : current.expenses,
    invoices: input.kind === 'invoice' ? [record, ...current.invoices] : current.invoices,
    auditLogs: [audit, ...current.auditLogs],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function saveGeneratedReport(
  mode: AuthMode,
  current: WorkspaceState,
  aiReport: AIReportResponse,
  ventureId?: string
): Promise<WorkspaceState> {
  if (!current.activeVenture || !current.founder) return current;
  const targetVentureId = ventureId || current.activeVenture.id;
  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const reportId = makeSafeId('rep');
  const auditId = makeSafeId('aud');

  const combinedText = [
    aiReport.executiveSummary,
    aiReport.highlights.length > 0 ? `\n\nVerified Highlights:\n- ${aiReport.highlights.join('\n- ')}` : '',
    aiReport.missingInformation.length > 0
      ? `\n\nMissing Information & Readiness Gaps:\n- ${aiReport.missingInformation.join('\n- ')}`
      : '',
    aiReport.recommendedNextSteps.length > 0
      ? `\n\nRecommended Next Steps:\n- ${aiReport.recommendedNextSteps.join('\n- ')}`
      : '',
  ]
    .join('')
    .slice(0, BLUEPRINT_LIMITS.REPORT_SUMMARY_MAX);

  const report: Report = {
    id: reportId,
    ventureId: targetVentureId,
    userId: uid,
    title: sanitizeText(aiReport.title, 140),
    summary: combinedText,
    highlights: aiReport.highlights,
    missingGaps: aiReport.missingInformation,
    recommendedNextSteps: aiReport.recommendedNextSteps,
    approvalStatus: 'pending_human_approval',
    createdAt: now,
  };

  const audit: AuditLog = {
    id: auditId,
    ventureId: targetVentureId,
    userId: uid,
    source: 'ai_companion',
    actionType: 'public_communication',
    targetCollection: 'reports',
    targetId: reportId,
    summary: sanitizeText(
      `Generated venture dossier "${report.title}" awaiting human sign-off to publish.`,
      BLUEPRINT_LIMITS.AUDIT_SUMMARY_MAX
    ),
    status: 'pending_human_approval',
    reversible: false,
    createdAt: now,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      await setDoc(doc(db, 'reports', reportId), {
        id: report.id,
        ventureId: report.ventureId,
        userId: report.userId,
        title: report.title,
        summary: report.summary ?? '',
        approvalStatus: report.approvalStatus,
        createdAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'auditLogs', auditId), {
        ...audit,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `reports/${reportId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    reports: [report, ...current.reports],
    auditLogs: [audit, ...current.auditLogs],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function submitMentorSessionFeedback(
  mode: AuthMode,
  current: WorkspaceState,
  input: {
    sessionId: string;
    mentorName: string;
    summary: string;
    followUpActions: string[];
    ventureId?: string;
  }
): Promise<WorkspaceState> {
  if (!current.activeVenture || !current.founder) return current;
  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const feedbackId = makeSafeId('fb');
  const cleanSummary = sanitizeText(input.summary, 800);
  const cleanMentorName = sanitizeText(input.mentorName, 100) || 'Mentor';
  if (!cleanSummary) return current;

  const matchedSession = current.mentorshipSessions.find((s) => s.id === input.sessionId);
  const targetVentureId =
    input.ventureId || matchedSession?.ventureId || current.activeVenture.id;

  const cleanFollowUps = input.followUpActions
    .map((a) => sanitizeText(a, BLUEPRINT_LIMITS.TITLE_MAX))
    .filter(Boolean)
    .slice(0, 5);

  const feedbackItem: Feedback = {
    id: feedbackId,
    ventureId: targetVentureId,
    userId: uid,
    sessionId: input.sessionId,
    mentorName: cleanMentorName,
    summary: cleanSummary,
    followUpActions: cleanFollowUps,
    createdAt: now,
  };

  const mentorActivity: Activity = {
    id: makeSafeId('act'),
    ventureId: targetVentureId,
    userId: uid,
    title: sanitizeText(`Mentor session feedback from ${cleanMentorName}`, BLUEPRINT_LIMITS.TITLE_MAX),
    outcome: sanitizeText(cleanSummary, BLUEPRINT_LIMITS.OUTCOME_MAX),
    category: 'mentorship',
    source: 'mentor',
    actorRole: 'mentor',
    actorName: cleanMentorName,
    sourceChannel: 'mentor_workspace',
    status: 'recorded',
    createdAt: now,
    updatedAt: now,
  };

  const mentorTasks: Task[] = cleanFollowUps.map((title) => ({
    id: makeSafeId('task'),
    ventureId: targetVentureId,
    userId: uid,
    title,
    category: 'business',
    status: 'todo',
    source: 'mentor',
    actorRole: 'mentor',
    actorName: cleanMentorName,
    createdAt: now,
    updatedAt: now,
  }));

  const audit: AuditLog = {
    id: makeSafeId('aud'),
    ventureId: targetVentureId,
    userId: uid,
    source: 'mentor',
    actorRole: 'mentor',
    actorName: cleanMentorName,
    sourceChannel: 'mentor_workspace',
    actionType: 'mentor_feedback_logged',
    targetCollection: 'feedback',
    targetId: feedbackId,
    summary: sanitizeText(
      `Mentor ${cleanMentorName} logged session feedback (${mentorTasks.length} follow-up tasks).`,
      BLUEPRINT_LIMITS.AUDIT_SUMMARY_MAX
    ),
    status: 'executed',
    reversible: false,
    createdAt: now,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      await setDoc(doc(db, 'feedback', feedbackId), {
        id: feedbackItem.id,
        ventureId: feedbackItem.ventureId,
        userId: feedbackItem.userId,
        sessionId: feedbackItem.sessionId,
        mentorName: feedbackItem.mentorName,
        summary: feedbackItem.summary,
        createdAt: serverTimestamp(),
      });
      if (matchedSession) {
        await updateDoc(doc(db, 'mentorshipSessions', input.sessionId), {
          status: 'completed',
        });
      }
      await Promise.all([
        setDoc(doc(db, 'activities', mentorActivity.id), {
          id: mentorActivity.id,
          ventureId: mentorActivity.ventureId,
          userId: mentorActivity.userId,
          title: mentorActivity.title,
          outcome: mentorActivity.outcome ?? '',
          category: mentorActivity.category,
          source: mentorActivity.source,
          actorRole: mentorActivity.actorRole,
          actorName: mentorActivity.actorName,
          sourceChannel: mentorActivity.sourceChannel,
          status: mentorActivity.status,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
        ...mentorTasks.map((t) =>
          setDoc(doc(db, 'tasks', t.id), {
            id: t.id,
            ventureId: t.ventureId,
            userId: t.userId,
            title: t.title,
            category: t.category,
            status: t.status,
            source: t.source,
            actorRole: t.actorRole,
            actorName: t.actorName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        ),
        setDoc(doc(db, 'auditLogs', audit.id), {
          ...audit,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      ]);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `feedback/${feedbackId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    mentorshipSessions: current.mentorshipSessions.map((s) =>
      s.id === input.sessionId ? { ...s, status: 'completed' } : s
    ),
    feedbackList: [feedbackItem, ...current.feedbackList],
    activities: [mentorActivity, ...current.activities],
    tasks: [...mentorTasks, ...current.tasks],
    auditLogs: [audit, ...current.auditLogs],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function reviewStageGateTransition(
  mode: AuthMode,
  current: WorkspaceState,
  decision: 'approved' | 'rejected',
  ventureId?: string
): Promise<WorkspaceState> {
  if (!current.activeVenture || !current.founder) return current;
  const allVentures = [...current.ventures, ...current.portfolioVentures];
  const targetVenture =
    (ventureId ? allVentures.find((v) => v.id === ventureId) : undefined) ?? current.activeVenture;
  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const canAdvance = decision === 'approved' && targetVenture.stageIndex < 6;
  const nextStageIndex = canAdvance
    ? ((targetVenture.stageIndex + 1) as VentureStageIndex)
    : targetVenture.stageIndex;
  const nextStageCfg = getStageByIndex(nextStageIndex);

  const newStageMilestones: Milestone[] =
    canAdvance &&
    !current.milestones.some(
      (m) => m.ventureId === targetVenture.id && m.stageIndex === nextStageIndex
    )
      ? nextStageCfg.defaultMilestones.map((title, idx) => ({
          id: makeSafeId('ms'),
          ventureId: targetVenture.id,
          userId: uid,
          stageIndex: nextStageIndex,
          title: sanitizeText(title, BLUEPRINT_LIMITS.TITLE_MAX),
          category: idx === 0 ? 'customer_discovery' : idx === 1 ? 'product' : 'business',
          status: 'pending',
          evidenceRequired: sanitizeText(
            nextStageCfg.evidenceRequirements[idx] ?? 'Supporting evidence artifact',
            240
          ),
          createdAt: now,
          updatedAt: now,
        }))
      : [];

  const reviewerAudit: AuditLog = {
    id: makeSafeId('aud'),
    ventureId: targetVenture.id,
    userId: uid,
    source: 'human_reviewer',
    actorRole: 'facilitator',
    actorName: 'Chief Facilitator',
    sourceChannel: 'venture_workspace',
    actionType: 'venture_stage_decision',
    targetCollection: 'ventures',
    targetId: targetVenture.id,
    summary: sanitizeText(
      canAdvance
        ? `Human reviewer approved transition for ${targetVenture.name} to Stage ${nextStageIndex}: ${nextStageCfg.name}.`
        : `Human reviewer requested additional evidence before stage advancement for ${targetVenture.name}.`,
      BLUEPRINT_LIMITS.AUDIT_SUMMARY_MAX
    ),
    status: decision,
    reversible: false,
    createdAt: now,
    updatedAt: now,
  };

  const isFirestoreVenture =
    current.ventures.some((v) => v.id === targetVenture.id) ||
    current.portfolioVentures.some((v) => v.id === targetVenture.id);
  if (mode === 'firebase' && isFirestoreVenture) {
    try {
      await updateDoc(doc(db, 'ventures', targetVenture.id), {
        stageIndex: nextStageIndex,
        stageName: nextStageCfg.name,
        stageGateStatus: 'active',
        updatedAt: serverTimestamp(),
      });
      await Promise.all([
        ...newStageMilestones.map((ms) =>
          setDoc(doc(db, 'milestones', ms.id), {
            ...ms,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
        ),
        setDoc(doc(db, 'auditLogs', reviewerAudit.id), {
          ...reviewerAudit,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      ]);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `ventures/${targetVenture.id}`);
    }
  }

  const updatedVenture: Venture = {
    ...targetVenture,
    stageIndex: nextStageIndex,
    stageName: nextStageCfg.name,
    stageGateStatus: 'active',
    updatedAt: now,
  };

  const nextState: WorkspaceState = {
    ...current,
    ventures: current.ventures.map((v) => (v.id === updatedVenture.id ? updatedVenture : v)),
    portfolioVentures: current.portfolioVentures.map((v) =>
      v.id === updatedVenture.id ? updatedVenture : v
    ),
    activeVenture:
      current.activeVenture.id === updatedVenture.id ? updatedVenture : current.activeVenture,
    milestones: [...current.milestones, ...newStageMilestones],
    auditLogs: [
      reviewerAudit,
      ...current.auditLogs.map((a) =>
        a.ventureId === updatedVenture.id &&
        a.actionType === 'venture_stage_progression' &&
        a.status === 'pending_human_approval'
          ? { ...a, status: decision, updatedAt: now }
          : a
      ),
    ],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function reviewEvidenceItem(
  mode: AuthMode,
  current: WorkspaceState,
  evidenceId: string,
  status: 'verified' | 'needs_revision'
): Promise<WorkspaceState> {
  const target = current.evidence.find((e) => e.id === evidenceId);
  if (!target || !current.founder) return current;
  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const auditStatus: AuditLog['status'] = status === 'verified' ? 'approved' : 'rejected';

  const audit: AuditLog = {
    id: makeSafeId('aud'),
    ventureId: target.ventureId,
    userId: uid,
    source: 'human_reviewer',
    actionType: 'evidence_verification_decision',
    targetCollection: 'evidence',
    targetId: evidenceId,
    summary: sanitizeText(
      `Reviewer marked evidence "${target.title}" as ${status === 'verified' ? 'Verified' : 'Needs Revision'}.`,
      BLUEPRINT_LIMITS.AUDIT_SUMMARY_MAX
    ),
    status: auditStatus,
    reversible: false,
    createdAt: now,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      await updateDoc(doc(db, 'evidence', evidenceId), {
        verificationStatus: status,
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'auditLogs', audit.id), {
        ...audit,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `evidence/${evidenceId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    evidence: current.evidence.map((e) =>
      e.id === evidenceId ? { ...e, verificationStatus: status, updatedAt: now } : e
    ),
    auditLogs: [
      audit,
      ...current.auditLogs.map((a) =>
        a.targetId === evidenceId && a.status === 'pending_human_approval'
          ? { ...a, status: auditStatus, updatedAt: now }
          : a
      ),
    ],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function reviewFinancialEntry(
  mode: AuthMode,
  current: WorkspaceState,
  kind: 'expense' | 'invoice',
  itemId: string,
  decision: 'approved' | 'rejected'
): Promise<WorkspaceState> {
  const target =
    kind === 'expense'
      ? current.expenses.find((e) => e.id === itemId)
      : current.invoices.find((i) => i.id === itemId);
  if (!target || !current.founder) return current;
  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const targetCol = kind === 'expense' ? 'expenses' : 'invoices';

  const audit: AuditLog = {
    id: makeSafeId('aud'),
    ventureId: target.ventureId,
    userId: uid,
    source: 'human_reviewer',
    actionType: kind === 'expense' ? 'expense_decision' : 'invoice_decision',
    targetCollection: targetCol,
    targetId: itemId,
    summary: sanitizeText(
      `Coordinator ${decision} ${kind} "${target.title}" (${formatCurrencyInr(
        target.amountCents,
        current.programmeSettings?.currencySymbol || '₹'
      )}).`,
      BLUEPRINT_LIMITS.AUDIT_SUMMARY_MAX
    ),
    status: decision,
    reversible: false,
    createdAt: now,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      await updateDoc(doc(db, targetCol, itemId), {
        approvalStatus: decision,
      });
      await setDoc(doc(db, 'auditLogs', audit.id), {
        ...audit,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `${targetCol}/${itemId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    expenses:
      kind === 'expense'
        ? current.expenses.map((e) => (e.id === itemId ? { ...e, approvalStatus: decision } : e))
        : current.expenses,
    invoices:
      kind === 'invoice'
        ? current.invoices.map((i) => (i.id === itemId ? { ...i, approvalStatus: decision } : i))
        : current.invoices,
    auditLogs: [
      audit,
      ...current.auditLogs.map((a) =>
        a.targetId === itemId && a.status === 'pending_human_approval'
          ? { ...a, status: decision, updatedAt: now }
          : a
      ),
    ],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function publishVentureReport(
  mode: AuthMode,
  current: WorkspaceState,
  reportId: string
): Promise<WorkspaceState> {
  const target = current.reports.find((r) => r.id === reportId);
  if (!target || !current.founder) return current;
  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();

  const audit: AuditLog = {
    id: makeSafeId('aud'),
    ventureId: target.ventureId,
    userId: uid,
    source: 'human_reviewer',
    actionType: 'report_published',
    targetCollection: 'reports',
    targetId: reportId,
    summary: sanitizeText(
      `Published institutional report "${target.title}".`,
      BLUEPRINT_LIMITS.AUDIT_SUMMARY_MAX
    ),
    status: 'approved',
    reversible: false,
    createdAt: now,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      await updateDoc(doc(db, 'reports', reportId), {
        approvalStatus: 'published',
      });
      await setDoc(doc(db, 'auditLogs', audit.id), {
        ...audit,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `reports/${reportId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    reports: current.reports.map((r) =>
      r.id === reportId ? { ...r, approvalStatus: 'published' } : r
    ),
    auditLogs: [
      audit,
      ...current.auditLogs.map((a): AuditLog =>
        a.targetId === reportId && a.status === 'pending_human_approval'
          ? { ...a, status: 'approved', updatedAt: now }
          : a
      ),
    ],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function upsertRoleAssignment(
  mode: AuthMode,
  current: WorkspaceState,
  input: {
    email: string;
    assignedName: string;
    role: Exclude<ActiveWorkspaceRole, 'founder'>;
    programmeId?: string;
  }
): Promise<WorkspaceState> {
  if (!current.founder) return current;
  const cleanEmail = normalizeAssignmentEmail(input.email);
  if (!isValidEmailFormat(cleanEmail)) {
    throw new Error('Please enter a valid Google email address.');
  }
  const cleanName = sanitizeText(input.assignedName, 100) || cleanEmail.split('@')[0] || 'Team Member';
  const assignmentId = makeRoleAssignmentId(cleanEmail);
  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const existing = current.roleAssignments.find((r) => r.id === assignmentId);
  const programmeId = sanitizeText(input.programmeId || current.programmeId || DEFAULT_PROGRAMME_ID, 120);

  const nextRecord: RoleAssignment = {
    id: assignmentId,
    email: cleanEmail,
    assignedName: cleanName,
    role: input.role,
    programmeId,
    status: 'active',
    assignedBy: existing?.assignedBy || uid,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      if (existing) {
        await updateDoc(doc(db, 'roleAssignments', assignmentId), {
          assignedName: cleanName,
          role: input.role,
          programmeId,
          status: 'active',
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(doc(db, 'roleAssignments', assignmentId), {
          id: assignmentId,
          email: cleanEmail,
          assignedName: cleanName,
          role: input.role,
          programmeId,
          status: 'active',
          assignedBy: uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(
        error,
        existing ? OperationType.UPDATE : OperationType.CREATE,
        `roleAssignments/${assignmentId}`
      );
    }
  }

  const others = current.roleAssignments.filter((r) => r.id !== assignmentId);
  const nextState: WorkspaceState = {
    ...current,
    roleAssignments: [nextRecord, ...others],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function updateRoleAssignment(
  mode: AuthMode,
  current: WorkspaceState,
  assignmentId: string,
  updates: {
    role?: Exclude<ActiveWorkspaceRole, 'founder'>;
    status?: 'active' | 'revoked';
  }
): Promise<WorkspaceState> {
  const target = current.roleAssignments.find((r) => r.id === assignmentId);
  if (!target) return current;
  const now = isoNow();
  const nextRole = updates.role ?? target.role;
  const nextStatus = updates.status ?? target.status;

  if (mode === 'firebase') {
    try {
      await updateDoc(doc(db, 'roleAssignments', assignmentId), {
        role: nextRole,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `roleAssignments/${assignmentId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    roleAssignments: current.roleAssignments.map((r) =>
      r.id === assignmentId ? { ...r, role: nextRole, status: nextStatus, updatedAt: now } : r
    ),
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function createNewConversationThread(
  mode: AuthMode,
  current: WorkspaceState,
  role: ActiveWorkspaceRole,
  activeVentureId?: string | null
): Promise<{ nextState: WorkspaceState; conversation: Conversation }> {
  const uid = current.founder?.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const id = makeSafeId('conv');
  const defaultScope: Conversation['scopeType'] =
    role === 'ceo' ? 'portfolio' : role === 'operations' ? 'programme' : 'venture';
  const safeVentureId =
    activeVentureId ||
    current.activeVenture?.id ||
    current.portfolioVentures[0]?.id ||
    (defaultScope === 'programme' ? 'scope_programme' : 'scope_portfolio');

  const conversation: Conversation = {
    id,
    conversationId: id,
    ventureId: safeVentureId,
    activeVentureId: activeVentureId ?? null,
    userId: uid,
    role,
    organisationId: current.organisationId || DEFAULT_ORGANISATION_ID,
    programmeId: current.programmeId || DEFAULT_PROGRAMME_ID,
    scopeType: defaultScope,
    title: 'New conversation',
    createdAt: now,
    updatedAt: now,
  };

  if (mode === 'firebase' && uid) {
    await persistConversationToFirestore(conversation);
  }

  const nextState: WorkspaceState = {
    ...current,
    conversations: [conversation, ...current.conversations],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return { nextState, conversation };
}

export async function createManualHandoffDirective(
  mode: AuthMode,
  current: WorkspaceState,
  input: {
    fromRole: 'facilitator' | 'operations' | 'ceo' | 'admin';
    fromName?: string;
    targetRole: 'founder' | 'facilitator' | 'operations' | 'ceo';
    title: string;
    detail: string;
    ventureId?: string | null;
    conversationId?: string;
  }
): Promise<WorkspaceState> {
  if (!current.founder) return current;
  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const allVentures = [...current.ventures, ...current.portfolioVentures];
  const matchedVenture = input.ventureId
    ? allVentures.find((v) => v.id === input.ventureId)
    : undefined;

  const directive: HandoffDirective = {
    id: makeSafeId('hnd'),
    programmeId: matchedVenture?.programmeId ?? current.programmeId ?? DEFAULT_PROGRAMME_ID,
    ...(matchedVenture
      ? {
          ventureId: matchedVenture.id,
          ventureName: sanitizeText(matchedVenture.name, 120),
          targetVentureOwnerId: matchedVenture.ownerId,
        }
      : {}),
    fromUserId: uid,
    fromRole: input.fromRole,
    fromName: sanitizeText(input.fromName || current.founder.name, 100),
    targetRole: input.targetRole,
    title: sanitizeText(input.title, 160) || 'Follow-up requested',
    detail: sanitizeText(input.detail, 600) || 'Please follow up and log an update.',
    status: 'open',
    ...(input.conversationId ? { conversationId: input.conversationId } : {}),
    createdAt: now,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      await setDoc(doc(db, 'handoffDirectives', directive.id), {
        id: directive.id,
        programmeId: directive.programmeId,
        ...(directive.ventureId ? { ventureId: directive.ventureId } : {}),
        ...(directive.ventureName ? { ventureName: directive.ventureName } : {}),
        ...(directive.targetVentureOwnerId
          ? { targetVentureOwnerId: directive.targetVentureOwnerId }
          : {}),
        fromUserId: directive.fromUserId,
        fromRole: directive.fromRole,
        ...(directive.fromName ? { fromName: directive.fromName } : {}),
        targetRole: directive.targetRole,
        title: directive.title,
        detail: directive.detail,
        status: 'open',
        ...(directive.conversationId ? { conversationId: directive.conversationId } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `handoffDirectives/${directive.id}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    handoffDirectives: [directive, ...current.handoffDirectives],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function updateHandoffDirectiveStatus(
  mode: AuthMode,
  current: WorkspaceState,
  directiveId: string,
  status: 'acknowledged' | 'done'
): Promise<WorkspaceState> {
  const target = current.handoffDirectives.find((d) => d.id === directiveId);
  if (!target) return current;
  const now = isoNow();

  if (mode === 'firebase') {
    try {
      await updateDoc(doc(db, 'handoffDirectives', directiveId), {
        status,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `handoffDirectives/${directiveId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    handoffDirectives: current.handoffDirectives.map((d) =>
      d.id === directiveId ? { ...d, status, updatedAt: now } : d
    ),
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function saveProgrammeSettings(
  mode: AuthMode,
  current: WorkspaceState,
  input: {
    ventureCentreName: string;
    cohortName: string;
    currencySymbol?: ProgrammeSettings['currencySymbol'];
  }
): Promise<WorkspaceState> {
  if (!current.founder) return current;
  const uid = current.founder.userId || (mode === 'demo' ? DEMO_USER_ID : '');
  const now = isoNow();
  const programmeId = current.programmeId || DEFAULT_PROGRAMME_ID;
  const ventureCentreName = sanitizeText(input.ventureCentreName, 100);
  const cohortName = sanitizeText(input.cohortName, 100);
  if (!ventureCentreName || !cohortName) {
    throw new Error('Venture Centre name and Cohort name are required.');
  }
  const currencySymbol: ProgrammeSettings['currencySymbol'] = input.currencySymbol ?? '₹';

  const nextSettings: ProgrammeSettings = {
    id: programmeId,
    programmeId,
    ventureCentreName,
    cohortName,
    currencySymbol,
    isPublic: true,
    updatedBy: uid,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    const ref = doc(db, 'programmeSettings', programmeId);
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          ventureCentreName,
          cohortName,
          currencySymbol,
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          id: programmeId,
          programmeId,
          ventureCentreName,
          cohortName,
          currencySymbol,
          isPublic: true,
          updatedBy: uid,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `programmeSettings/${programmeId}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    programmeSettings: nextSettings,
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function createInvitation(
  mode: AuthMode,
  current: WorkspaceState,
  input: {
    role: ActiveWorkspaceRole;
    ventureId?: string | null;
    ventureName?: string | null;
    targetEmail?: string;
    assignedName?: string;
    createdByUserId: string;
    createdByRole: ActiveWorkspaceRole;
    createdByName: string;
  }
): Promise<{ nextState: WorkspaceState; invitation: Invitation; inviteUrl: string }> {
  const token = `inv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const id = token;
  const now = isoNow();

  const invitation: Invitation = {
    id,
    token,
    role: input.role,
    ventureId: input.ventureId || null,
    ventureName: input.ventureName || null,
    targetEmail: input.targetEmail ? normalizeAssignmentEmail(input.targetEmail) : null,
    assignedName: input.assignedName?.trim() || '',
    createdByUserId: input.createdByUserId,
    createdByRole: input.createdByRole,
    createdByName: input.createdByName,
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    const ref = doc(db, 'invitations', id);
    try {
      await setDoc(ref, {
        id,
        token,
        role: input.role,
        ...(input.ventureId ? { ventureId: input.ventureId } : {}),
        ...(input.ventureName ? { ventureName: input.ventureName } : {}),
        ...(input.targetEmail ? { targetEmail: normalizeAssignmentEmail(input.targetEmail) } : {}),
        ...(input.assignedName ? { assignedName: input.assignedName.trim() } : {}),
        createdByUserId: input.createdByUserId,
        createdByRole: input.createdByRole,
        ...(input.createdByName ? { createdByName: input.createdByName.trim() } : {}),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `invitations/${id}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    invitations: [invitation, ...(current.invitations || []).filter((i) => i.id !== id)],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);

  const inviteUrl = buildInviteUrl(token);

  return { nextState, invitation, inviteUrl };
}

export async function claimInvitation(
  mode: AuthMode,
  current: WorkspaceState,
  tokenOrId: string,
  user: { uid: string; email: string; displayName?: string }
): Promise<{ nextState: WorkspaceState; invitation: Invitation }> {
  const cleanEmail = normalizeAssignmentEmail(user.email);
  const now = isoNow();

  let targetInv: Invitation | null =
    (current.invitations || []).find(
      (i) => (i.token === tokenOrId || i.id === tokenOrId) && i.status === 'pending'
    ) ?? null;

  if (mode === 'firebase' && !targetInv) {
    try {
      const directSnap = await getDoc(doc(db, 'invitations', tokenOrId));
      if (directSnap.exists()) {
        const d = directSnap.data();
        if (d.status === 'pending') {
          targetInv = {
            id: directSnap.id,
            token: String(d.token ?? directSnap.id),
            role: (d.role as ActiveWorkspaceRole) ?? 'founder',
            ventureId: d.ventureId ? String(d.ventureId) : null,
            ventureName: d.ventureName ? String(d.ventureName) : null,
            targetEmail: d.targetEmail ? String(d.targetEmail) : null,
            assignedName: d.assignedName ? String(d.assignedName) : '',
            createdByUserId: String(d.createdByUserId ?? ''),
            createdByRole: (d.createdByRole as ActiveWorkspaceRole) ?? 'facilitator',
            createdByName: String(d.createdByName ?? 'Admin'),
            status: 'pending',
            claimedByUserId: d.claimedByUserId ? String(d.claimedByUserId) : null,
            claimedByEmail: d.claimedByEmail ? String(d.claimedByEmail) : null,
            claimedAt: d.claimedAt ? toIsoString(d.claimedAt) : null,
            createdAt: toIsoString(d.createdAt),
            updatedAt: toIsoString(d.updatedAt),
          };
        }
      }
    } catch {
      // fall through to query fallback for staff/admins
    }

    if (!targetInv) {
      try {
        const q = query(collection(db, 'invitations'), where('token', '==', tokenOrId));
        const snap = await getDocs(q);
        if (!snap.empty) {
          const d = snap.docs[0].data();
          if (d.status === 'pending') {
            targetInv = {
              id: snap.docs[0].id,
              token: String(d.token ?? ''),
              role: (d.role as ActiveWorkspaceRole) ?? 'founder',
              ventureId: d.ventureId ? String(d.ventureId) : null,
              ventureName: d.ventureName ? String(d.ventureName) : null,
              targetEmail: d.targetEmail ? String(d.targetEmail) : null,
              assignedName: d.assignedName ? String(d.assignedName) : '',
              createdByUserId: String(d.createdByUserId ?? ''),
              createdByRole: (d.createdByRole as ActiveWorkspaceRole) ?? 'facilitator',
              createdByName: String(d.createdByName ?? 'Admin'),
              status: 'pending',
              claimedByUserId: d.claimedByUserId ? String(d.claimedByUserId) : null,
              claimedByEmail: d.claimedByEmail ? String(d.claimedByEmail) : null,
              claimedAt: d.claimedAt ? toIsoString(d.claimedAt) : null,
              createdAt: toIsoString(d.createdAt),
              updatedAt: toIsoString(d.updatedAt),
            };
          }
        }
      } catch {
        // ignore
      }
    }
  }

  if (!targetInv) {
    throw new Error('This invitation link is invalid or has already been claimed.');
  }

  if (targetInv.targetEmail && normalizeAssignmentEmail(targetInv.targetEmail) !== cleanEmail) {
    throw new Error(`This invitation was specifically issued for ${targetInv.targetEmail}.`);
  }

  const updatedInv: Invitation = {
    ...targetInv,
    status: 'claimed',
    claimedByUserId: user.uid,
    claimedByEmail: cleanEmail,
    claimedAt: now,
    updatedAt: now,
  };

  let nextRoleAssignments = [...current.roleAssignments];
  let nextMemberships = [...current.memberships];
  let nextActiveVenture = current.activeVenture;

  if (mode === 'firebase') {
    const ref = doc(db, 'invitations', targetInv.id);
    try {
      await updateDoc(ref, {
        status: 'claimed',
        claimedByUserId: user.uid,
        claimedByEmail: cleanEmail,
        claimedAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `invitations/${targetInv.id}`);
    }

    if (targetInv.role !== 'founder') {
      const assignmentId = makeRoleAssignmentId(cleanEmail);
      const roleRef = doc(db, 'roleAssignments', assignmentId);
      await setDoc(roleRef, {
        id: assignmentId,
        email: cleanEmail,
        assignedName: targetInv.assignedName || user.displayName || cleanEmail.split('@')[0],
        role: targetInv.role,
        programmeId: current.programmeId || DEFAULT_PROGRAMME_ID,
        status: 'active',
        assignedBy: targetInv.createdByUserId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      nextRoleAssignments = [
        {
          id: assignmentId,
          email: cleanEmail,
          assignedName: targetInv.assignedName || user.displayName || cleanEmail.split('@')[0],
          role: targetInv.role as Exclude<ActiveWorkspaceRole, 'founder'>,
          programmeId: current.programmeId || DEFAULT_PROGRAMME_ID,
          status: 'active',
          assignedBy: targetInv.createdByUserId,
          createdAt: now,
          updatedAt: now,
        },
        ...nextRoleAssignments.filter((r) => r.id !== assignmentId),
      ];
    } else if (targetInv.ventureId) {
      const memId = `mem_${user.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 8)}_${targetInv.ventureId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16)}`;
      const memRef = doc(db, 'ventureMemberships', memId);
      try {
        await setDoc(memRef, {
          id: memId,
          ventureId: targetInv.ventureId,
          userId: user.uid,
          founderId: current.founder?.id || `fnd_${user.uid.slice(0, 12)}`,
          memberName: user.displayName || cleanEmail.split('@')[0],
          role: 'lead_founder',
          status: 'active',
          createdAt: serverTimestamp(),
        });
        nextMemberships = [
          {
            id: memId,
            ventureId: targetInv.ventureId,
            userId: user.uid,
            founderId: current.founder?.id || `fnd_${user.uid.slice(0, 12)}`,
            memberName: user.displayName || cleanEmail.split('@')[0],
            role: 'lead_founder',
            status: 'active',
            createdAt: now,
          },
          ...nextMemberships.filter((m) => m.id !== memId),
        ];
      } catch {
        // ignore
      }

      const matchedV =
        current.ventures.find((v) => v.id === targetInv.ventureId) ||
        current.portfolioVentures.find((v) => v.id === targetInv.ventureId);
      if (matchedV) {
        nextActiveVenture = matchedV;
      }
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    activeVenture: nextActiveVenture,
    roleAssignments: nextRoleAssignments,
    memberships: nextMemberships,
    invitations: [updatedInv, ...(current.invitations || []).filter((i) => i.id !== targetInv!.id)],
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return { nextState, invitation: updatedInv };
}

export async function importCohortSpreadsheetData(
  mode: AuthMode,
  current: WorkspaceState,
  rows: CohortSpreadsheetRow[]
): Promise<{ nextState: WorkspaceState; result: CohortImportResult }> {
  const now = isoNow();
  const uid = current.founder?.userId || DEMO_USER_ID;

  const newVentures: Venture[] = [];
  const newActivities: Activity[] = [];
  const newEvidence: Evidence[] = [];
  const newMemberships: VentureMembership[] = [];

  for (const row of rows) {
    const rawStage = (row.stage || '').toLowerCase();
    let stageIndex: VentureStageIndex = 1;
    let stageName: VentureStageName = 'Idea & Discovery';

    if (rawStage.includes('prototype') || rawStage.includes('seed')) {
      stageIndex = 2;
      stageName = 'Seed Stage';
    } else if (rawStage.includes('series a') || rawStage.includes('growth')) {
      stageIndex = 3;
      stageName = 'Series A / Early Growth';
    }

    const cleanSlug = row.startupName
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '_')
      .slice(0, 24);
    const ventureId = `v_${cleanSlug}`;

    const existingVenture =
      current.ventures.find((v) => v.id === ventureId) ||
      current.portfolioVentures.find((v) => v.id === ventureId);

    const ventureDoc: Venture = {
      id: ventureId,
      ownerId: existingVenture?.ownerId || uid,
      name: row.startupName,
      tagline: `${row.startupName} — Team Lead: ${row.teamLead}`,
      industry: 'Technology & Innovation',
      problemStatement: `Cohort startup tracking since July. Team Lead: ${row.teamLead}.`,
      stageIndex,
      stageName,
      stageGateStatus: 'active',
      customerDiscoveryCount: Math.max(12, row.weeklyUpdates.length * 4),
      productProgressPct: stageIndex === 2 ? 45 : 25,
      businessSummary: `Weekly progression across ${row.weeklyUpdates.length} logged phases.`,
      organisationId: current.organisationId,
      programmeId: current.programmeId,
      founderName: row.teamLead,
      createdAt: existingVenture?.createdAt || now,
      updatedAt: now,
    };

    newVentures.push(ventureDoc);

    if (mode === 'firebase') {
      try {
        const vRef = doc(db, 'ventures', ventureId);
        await setDoc(
          vRef,
          {
            id: ventureId,
            ownerId: ventureDoc.ownerId,
            name: ventureDoc.name,
            tagline: ventureDoc.tagline,
            industry: ventureDoc.industry,
            problemStatement: ventureDoc.problemStatement,
            stageIndex: ventureDoc.stageIndex,
            stageName: ventureDoc.stageName,
            stageGateStatus: 'active',
            customerDiscoveryCount: ventureDoc.customerDiscoveryCount,
            productProgressPct: ventureDoc.productProgressPct,
            businessSummary: ventureDoc.businessSummary,
            organisationId: current.organisationId,
            programmeId: current.programmeId,
            founderName: ventureDoc.founderName,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } catch (err) {
        // ignore individual write error
      }
    }

    // Team members as memberships
    for (const mem of row.teamMembers) {
      const memId = `mem_${cleanSlug}_${mem.name.toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 16)}`;
      const memberDoc: VentureMembership = {
        id: memId,
        ventureId,
        userId: uid,
        founderId: current.founder?.id || `fnd_${uid.slice(0, 8)}`,
        memberName: mem.name,
        role: mem.role.toLowerCase().includes('lead') ? 'lead_founder' : 'cofounder',
        status: 'active',
        createdAt: now,
      };
      newMemberships.push(memberDoc);

      if (mode === 'firebase') {
        try {
          const mRef = doc(db, 'ventureMemberships', memId);
          await setDoc(
            mRef,
            {
              id: memId,
              ventureId,
              userId: uid,
              founderId: memberDoc.founderId,
              memberName: mem.name,
              role: memberDoc.role,
              status: 'active',
              createdAt: serverTimestamp(),
            },
            { merge: true }
          );
        } catch {
          // ignore
        }
      }
    }

    // Weekly updates as activities
    for (let wIdx = 0; wIdx < row.weeklyUpdates.length; wIdx++) {
      const update = row.weeklyUpdates[wIdx];
      const actId = `act_${cleanSlug}_w${wIdx + 1}`;
      const activityDoc: Activity = {
        id: actId,
        ventureId,
        userId: uid,
        title: `${update.weekLabel}: ${update.summary.slice(0, 80)}`,
        outcome: update.summary,
        category: 'product',
        source: 'founder',
        actorRole: 'founder',
        actorName: row.teamLead,
        sourceChannel: 'founder_chat',
        status: 'recorded',
        createdAt: now,
        updatedAt: now,
      };
      newActivities.push(activityDoc);

      if (mode === 'firebase') {
        try {
          const aRef = doc(db, 'activities', actId);
          await setDoc(
            aRef,
            {
              id: actId,
              ventureId,
              userId: uid,
              title: activityDoc.title,
              outcome: activityDoc.outcome,
              category: 'product',
              source: 'founder',
              actorRole: 'founder',
              actorName: row.teamLead,
              sourceChannel: 'founder_chat',
              status: 'recorded',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        } catch {
          // ignore
        }
      }
    }

    // Google Drive Link as evidence
    if (row.googleDriveLink) {
      const eviId = `evi_${cleanSlug}_drive`;
      const evidenceDoc: Evidence = {
        id: eviId,
        ventureId,
        userId: uid,
        title: `Google Drive Vault — ${row.startupName}`,
        summary: `Cohort documentation and deliverables folder: ${row.googleDriveLink}`,
        verificationStatus: 'verified',
        createdAt: now,
        updatedAt: now,
      };
      newEvidence.push(evidenceDoc);

      if (mode === 'firebase') {
        try {
          const eRef = doc(db, 'evidence', eviId);
          await setDoc(
            eRef,
            {
              id: eviId,
              ventureId,
              userId: uid,
              title: evidenceDoc.title,
              summary: evidenceDoc.summary,
              verificationStatus: 'verified',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        } catch {
          // ignore
        }
      }
    }
  }

  const mergedPortfolio = [
    ...newVentures,
    ...current.portfolioVentures.filter((pv) => !newVentures.some((nv) => nv.id === pv.id)),
  ];

  const nextState: WorkspaceState = {
    ...current,
    portfolioVentures: mergedPortfolio,
    activities: [
      ...newActivities,
      ...current.activities.filter((a) => !newActivities.some((na) => na.id === a.id)),
    ],
    evidence: [
      ...newEvidence,
      ...current.evidence.filter((e) => !newEvidence.some((ne) => ne.id === e.id)),
    ],
    memberships: [
      ...newMemberships,
      ...current.memberships.filter((m) => !newMemberships.some((nm) => nm.id === m.id)),
    ],
  };

  if (mode === 'demo') saveDemoWorkspace(nextState);

  return {
    nextState,
    result: {
      startupsImported: newVentures.length,
      membershipsCreated: newMemberships.length,
      activitiesLogged: newActivities.length,
      evidenceItemsCreated: newEvidence.length,
    },
  };
}

export function generateInitialPitchDeck(venture: Venture, founderName?: string): PitchDeck {
  const now = isoNow();
  const leader = founderName || venture.founderName || 'Founding Team';

  const slides: PitchSlide[] = [
    {
      id: `slide_${venture.id}_1`,
      category: 'title',
      slideNumber: 1,
      title: venture.name,
      subtitle: venture.tagline || 'Next-generation innovation by CampusX Builder Cohort',
      bulletPoints: [
        `Stage: ${venture.stageName} (Stage ${venture.stageIndex} of 6)`,
        `Team Lead: ${leader}`,
        `Sector: ${venture.industry || 'Technology & Innovation'}`,
        `Cohort: CampusX Incubator at GIEC Venture Centre`,
      ],
      lastUpdatedFromChat: now,
    },
    {
      id: `slide_${venture.id}_2`,
      category: 'problem',
      slideNumber: 2,
      title: 'Problem & Market Need',
      subtitle: venture.problemStatement || 'Target customers face severe operational and financial inefficiencies.',
      bulletPoints: [
        'Current alternatives are fragmented, manual, and cost-prohibitive.',
        'Validated with early users during discovery sessions.',
        'Immediate customer pain points mapped from weekly progress logs.',
      ],
      keyTakeaway: 'Unmet demand with high willingness to adopt a streamlined alternative.',
      lastUpdatedFromChat: now,
    },
    {
      id: `slide_${venture.id}_3`,
      category: 'solution',
      slideNumber: 3,
      title: 'Solution & Value Proposition',
      subtitle: `${venture.name} delivers a targeted solution built for scalable execution.`,
      bulletPoints: [
        'Proprietary approach reducing operational friction and delivery overhead.',
        'Measurable time-to-value for pilot customers.',
        'Scalable product architecture built for rapid cohort validation.',
      ],
      keyTakeaway: 'Differentiated value proposition with clear operational leverage.',
      lastUpdatedFromChat: now,
    },
    {
      id: `slide_${venture.id}_4`,
      category: 'discovery',
      slideNumber: 4,
      title: 'Customer Discovery & Validation',
      subtitle: 'Structured user research and interviews prove market appetite.',
      bulletPoints: [
        `${venture.customerDiscoveryCount || 10}+ structured customer interviews completed.`,
        'High intent and willingness to pilot demonstrated by design partners.',
        'Continuous weekly feedback iterations since cohort onboarding.',
      ],
      highlightMetrics: [
        { label: 'Interviews Logged', value: String(venture.customerDiscoveryCount || 10), unit: 'interviews' },
        { label: 'Validation Score', value: '88%', unit: 'confidence' },
      ],
      keyTakeaway: 'Consistent pattern of pain confirmation across target segments.',
      lastUpdatedFromChat: now,
    },
    {
      id: `slide_${venture.id}_5`,
      category: 'product_progress',
      slideNumber: 5,
      title: 'Product Trajectory & Prototype',
      subtitle: 'Continuous build rhythm with verified hardware and software milestones.',
      bulletPoints: [
        `Working MVP status at ${venture.productProgressPct || 45}%.`,
        'Core user journey and MVP testing operational.',
        'Targeted test deployments and feedback calibration underway.',
      ],
      highlightMetrics: [
        { label: 'Product Readiness', value: `${venture.productProgressPct || 45}%`, unit: 'completion' },
        { label: 'Weekly Build Streak', value: '4+', unit: 'weeks logged' },
      ],
      keyTakeaway: 'De-risked execution with working prototype demonstrated.',
      lastUpdatedFromChat: now,
    },
    {
      id: `slide_${venture.id}_6`,
      category: 'traction',
      slideNumber: 6,
      title: 'Unit Economics & Traction',
      subtitle: 'Healthy unit metrics and scalable execution framework.',
      bulletPoints: [
        'Weekly progress milestones completed on cadence.',
        'Target margins and scalable customer acquisition pathway identified.',
        'Documented pilot pipelines and engagement growth.',
      ],
      highlightMetrics: [
        { label: 'Discovery Momentum', value: '4x', unit: 'weekly cadence' },
        { label: 'Stage Gate Status', value: venture.stageGateStatus === 'active' ? 'Active' : 'Under Review' },
      ],
      keyTakeaway: 'Path to pilot contract execution and pilot validation.',
      lastUpdatedFromChat: now,
    },
    {
      id: `slide_${venture.id}_7`,
      category: 'team',
      slideNumber: 7,
      title: 'Team & Functional Ownership',
      subtitle: 'Execution-focused builders with deep domain and technical capability.',
      bulletPoints: [
        `Team Lead: ${leader}`,
        'CampusX Builder Cohort Participant at GIEC Venture Centre.',
        'Dedicated functional ownership across Product, Engineering, and Growth.',
      ],
      keyTakeaway: 'Complementary skillsets committed to rapid iteration.',
      lastUpdatedFromChat: now,
    },
    {
      id: `slide_${venture.id}_8`,
      category: 'milestones_ask',
      slideNumber: 8,
      title: 'Milestone Roadmap & Next Steps',
      subtitle: 'Accelerating growth towards stage gate transition.',
      bulletPoints: [
        'Complete next-phase pilot verification and evidence submission.',
        'Achieve target customer discovery volume and contract LOIs.',
        'Seeking mentorship, pilot partners, and incubator grant milestone unlocks.',
      ],
      keyTakeaway: 'Targeted support directly accelerates next-stage milestone delivery.',
      lastUpdatedFromChat: now,
    },
  ];

  return {
    id: `deck_${venture.id}`,
    ventureId: venture.id,
    ventureName: venture.name,
    tagline: venture.tagline,
    currentStageIndex: venture.stageIndex,
    currentStageName: venture.stageName,
    slides,
    version: 1,
    lastSyncedAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

export async function syncPitchDeckFromCheckIn(
  mode: AuthMode,
  current: WorkspaceState,
  ventureId: string,
  aiResult: AICheckInResponse
): Promise<WorkspaceState> {
  const targetVenture =
    current.ventures.find((v) => v.id === ventureId) ||
    current.portfolioVentures.find((v) => v.id === ventureId) ||
    current.activeVenture;

  if (!targetVenture) return current;

  const now = isoNow();
  const existingDeck = (current.pitchDecks || []).find((d) => d.ventureId === targetVenture.id);
  const deck: PitchDeck = existingDeck
    ? { ...existingDeck, slides: [...existingDeck.slides] }
    : generateInitialPitchDeck(targetVenture, current.founder?.name);

  if (aiResult.extractedActivities && aiResult.extractedActivities.length > 0) {
    const productActs = aiResult.extractedActivities.filter(
      (a) => a.category === 'product' || (a.category as string) === 'prototype'
    );
    if (productActs.length > 0) {
      const prodSlide = deck.slides.find((s) => s.category === 'product_progress');
      if (prodSlide) {
        prodSlide.bulletPoints = [
          ...productActs.map((a) => `${a.title}: ${a.outcome}`),
          ...prodSlide.bulletPoints.slice(0, 3),
        ];
        prodSlide.lastUpdatedFromChat = now;
      }
    }

    const discoveryActs = aiResult.extractedActivities.filter(
      (a) => a.category === 'customer_discovery' || (a.category as string) === 'discovery'
    );
    if (discoveryActs.length > 0) {
      const discSlide = deck.slides.find((s) => s.category === 'discovery');
      if (discSlide) {
        discSlide.bulletPoints = [
          ...discoveryActs.map((a) => `${a.title}: ${a.outcome}`),
          ...discSlide.bulletPoints.slice(0, 3),
        ];
        discSlide.lastUpdatedFromChat = now;
      }
    }
  }

  if (aiResult.routineTasks && aiResult.routineTasks.length > 0) {
    const roadmapSlide = deck.slides.find((s) => s.category === 'milestones_ask');
    if (roadmapSlide) {
      roadmapSlide.bulletPoints = [
        ...aiResult.routineTasks.slice(0, 3).map((t) => `Priority Task: ${t.title}`),
        ...roadmapSlide.bulletPoints.slice(0, 2),
      ];
      roadmapSlide.lastUpdatedFromChat = now;
    }
  }

  deck.version += 1;
  deck.lastSyncedAt = now;
  deck.updatedAt = now;

  if (mode === 'firebase') {
    try {
      const ref = doc(db, 'pitchDecks', deck.id);
      await setDoc(ref, {
        id: deck.id,
        ventureId: deck.ventureId,
        ventureName: deck.ventureName,
        tagline: deck.tagline,
        currentStageIndex: deck.currentStageIndex,
        currentStageName: deck.currentStageName,
        slides: deck.slides,
        version: deck.version,
        lastSyncedAt: serverTimestamp(),
        createdAt: deck.createdAt,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // non-blocking deck persistence
    }
  }

  const nextDecks = [deck, ...(current.pitchDecks || []).filter((d) => d.id !== deck.id)];
  const nextState: WorkspaceState = {
    ...current,
    pitchDecks: nextDecks,
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}

export async function upsertCompanyDocument(
  mode: AuthMode,
  current: WorkspaceState,
  input: {
    id?: string;
    ventureId: string;
    ventureName?: string;
    title: string;
    docType: CompanyDocumentType;
    fileUrl?: string;
    driveUrl?: string;
    notes?: string;
    uploadedByUserId: string;
    uploadedByUserName: string;
    verified?: boolean;
  }
): Promise<{ nextState: WorkspaceState; document: CompanyDocument }> {
  const now = isoNow();
  const id = input.id || makeSafeId('doc');

  const docData: CompanyDocument = {
    id,
    ventureId: input.ventureId,
    ventureName: input.ventureName,
    title: sanitizeText(input.title, 120),
    docType: input.docType,
    fileUrl: input.fileUrl ? sanitizeText(input.fileUrl, 500) : undefined,
    driveUrl: input.driveUrl ? sanitizeText(input.driveUrl, 500) : undefined,
    defaultAccessEmail: 'thiyagarajanpraveen@gmail.com',
    notes: input.notes ? sanitizeMultilineText(input.notes, 500) : undefined,
    uploadedByUserId: input.uploadedByUserId,
    uploadedByUserName: input.uploadedByUserName,
    verified: input.verified ?? true,
    createdAt: now,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      const ref = doc(db, 'companyDocuments', id);
      await setDoc(ref, {
        id,
        ventureId: docData.ventureId,
        ...(docData.ventureName ? { ventureName: docData.ventureName } : {}),
        title: docData.title,
        docType: docData.docType,
        ...(docData.fileUrl ? { fileUrl: docData.fileUrl } : {}),
        ...(docData.driveUrl ? { driveUrl: docData.driveUrl } : {}),
        defaultAccessEmail: docData.defaultAccessEmail,
        ...(docData.notes ? { notes: docData.notes } : {}),
        uploadedByUserId: docData.uploadedByUserId,
        uploadedByUserName: docData.uploadedByUserName,
        verified: docData.verified,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `companyDocuments/${id}`);
    }
  }

  const nextDocs = [docData, ...(current.companyDocuments || []).filter((d) => d.id !== id)];
  const nextState: WorkspaceState = {
    ...current,
    companyDocuments: nextDocs,
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return { nextState, document: docData };
}

export async function updateVentureDetails(
  mode: AuthMode,
  current: WorkspaceState,
  ventureId: string,
  updates: Partial<Venture>
): Promise<{ nextState: WorkspaceState; venture: Venture }> {
  const now = isoNow();
  const existing =
    current.ventures.find((v) => v.id === ventureId) ||
    current.portfolioVentures.find((v) => v.id === ventureId) ||
    current.activeVenture;

  if (!existing) {
    throw new Error(`Venture ${ventureId} not found`);
  }

  const updatedVenture: Venture = {
    ...existing,
    ...updates,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      const ref = doc(db, 'ventures', ventureId);
      const firestoreUpdates: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (updates.name !== undefined) firestoreUpdates.name = updates.name;
      if (updates.tagline !== undefined) firestoreUpdates.tagline = updates.tagline;
      if (updates.founderName !== undefined) firestoreUpdates.founderName = updates.founderName;
      if (updates.industry !== undefined) firestoreUpdates.industry = updates.industry;
      if (updates.problemStatement !== undefined) firestoreUpdates.problemStatement = updates.problemStatement;
      if (updates.solutionStatement !== undefined) firestoreUpdates.solutionStatement = updates.solutionStatement;
      if (updates.stageIndex !== undefined) firestoreUpdates.stageIndex = updates.stageIndex;
      if (updates.stageName !== undefined) firestoreUpdates.stageName = updates.stageName;
      if (updates.customerDiscoveryCount !== undefined) firestoreUpdates.customerDiscoveryCount = updates.customerDiscoveryCount;
      if (updates.productProgressPct !== undefined) firestoreUpdates.productProgressPct = updates.productProgressPct;
      if (updates.logoUrl !== undefined) firestoreUpdates.logoUrl = updates.logoUrl;
      if (updates.googleDriveLink !== undefined) firestoreUpdates.googleDriveLink = updates.googleDriveLink;

      await updateDoc(ref, firestoreUpdates);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `ventures/${ventureId}`);
    }
  }

  const nextVentures = current.ventures.map((v) => (v.id === ventureId ? updatedVenture : v));
  const nextPortfolio = current.portfolioVentures.map((v) => (v.id === ventureId ? updatedVenture : v));
  const nextActive = current.activeVenture?.id === ventureId ? updatedVenture : current.activeVenture;

  const nextState: WorkspaceState = {
    ...current,
    ventures: nextVentures,
    portfolioVentures: nextPortfolio,
    activeVenture: nextActive,
  };

  if (mode === 'demo') saveDemoWorkspace(nextState);
  return { nextState, venture: updatedVenture };
}

export async function updateFounderProfile(
  mode: AuthMode,
  current: WorkspaceState,
  updates: Partial<Founder>
): Promise<{ nextState: WorkspaceState; founder: Founder }> {
  if (!current.founder) {
    throw new Error('Founder profile not loaded');
  }

  const now = isoNow();
  const updatedFounder: Founder = {
    ...current.founder,
    ...updates,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      const ref = doc(db, 'founders', current.founder.id);
      const firestoreUpdates: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (updates.name !== undefined) firestoreUpdates.name = updates.name;
      if (updates.headline !== undefined) firestoreUpdates.headline = updates.headline;
      if (updates.avatarUrl !== undefined) firestoreUpdates.avatarUrl = updates.avatarUrl;
      if (updates.socials !== undefined) firestoreUpdates.socials = updates.socials;
      if (updates.streakDays !== undefined) firestoreUpdates.streakDays = updates.streakDays;

      await updateDoc(ref, firestoreUpdates);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `founders/${current.founder.id}`);
    }
  }

  const nextState: WorkspaceState = {
    ...current,
    founder: updatedFounder,
  };

  if (mode === 'demo') saveDemoWorkspace(nextState);
  return { nextState, founder: updatedFounder };
}

export async function logUserSessionEvent(
  mode: AuthMode,
  current: WorkspaceState,
  input: {
    userId: string;
    userEmail: string;
    userName: string;
    role: ActiveWorkspaceRole;
    ventureId?: string | null;
    ventureName?: string | null;
    eventType: UserSessionEventType;
    details: string;
  }
): Promise<{ nextState: WorkspaceState; log: UserSessionLog }> {
  const now = isoNow();
  const id = makeSafeId('log');

  const log: UserSessionLog = {
    id,
    ...input,
    timestamp: now,
  };

  if (mode === 'firebase') {
    try {
      const ref = doc(db, 'sessionLogs', id);
      await setDoc(ref, {
        id,
        userId: log.userId,
        userEmail: log.userEmail,
        userName: log.userName,
        role: log.role,
        ...(log.ventureId ? { ventureId: log.ventureId } : {}),
        ...(log.ventureName ? { ventureName: log.ventureName } : {}),
        eventType: log.eventType,
        details: log.details,
        timestamp: serverTimestamp(),
      });
    } catch {
      // non-blocking session logging
    }
  }

  const nextLogs = [log, ...(current.sessionLogs || [])];
  const nextState: WorkspaceState = {
    ...current,
    sessionLogs: nextLogs,
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return { nextState, log };
}

export async function savePitchDeck(
  mode: AuthMode,
  current: WorkspaceState,
  updatedDeck: PitchDeck
): Promise<WorkspaceState> {
  const now = isoNow();
  const deck: PitchDeck = {
    ...updatedDeck,
    updatedAt: now,
  };

  if (mode === 'firebase') {
    try {
      const ref = doc(db, 'pitchDecks', deck.id);
      await setDoc(ref, {
        id: deck.id,
        ventureId: deck.ventureId,
        ventureName: deck.ventureName,
        tagline: deck.tagline,
        currentStageIndex: deck.currentStageIndex,
        currentStageName: deck.currentStageName,
        slides: deck.slides,
        version: deck.version,
        lastSyncedAt: serverTimestamp(),
        createdAt: deck.createdAt,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // non-blocking deck persistence
    }
  }

  const nextDecks = [deck, ...(current.pitchDecks || []).filter((d) => d.id !== deck.id)];
  const nextState: WorkspaceState = {
    ...current,
    pitchDecks: nextDecks,
  };
  if (mode === 'demo') saveDemoWorkspace(nextState);
  return nextState;
}


