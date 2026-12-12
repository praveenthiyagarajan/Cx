export type VentureStageIndex = 1 | 2 | 3 | 4 | 5 | 6;

export type VentureStageName =
  | 'Idea & Discovery'
  | 'Seed Stage'
  | 'Series A / Early Growth'
  | 'Series B / Expansion'
  | 'Series C and Beyond'
  | 'IPO Readiness and Public Listing';

export type FounderQuestLevelIndex = 1 | 2 | 3 | 4 | 5;

export type FounderQuestLevelName =
  | 'Problem Explorer'
  | 'Validation Hunter'
  | 'Product Builder'
  | 'Market Challenger'
  | 'Launch Captain';

export type UserRole = 'founder' | 'mentor' | 'programme_admin';
export type ActiveWorkspaceRole =
  | 'founder'
  | 'facilitator'
  | 'mentor'
  | 'operations'
  | 'finance'
  | 'ceo'
  | 'admin';
export type AttachmentKind = 'image' | 'pdf' | 'spreadsheet' | 'video';
export type AppTab = 'home' | 'checkin' | 'league' | 'venture' | 'mentorship';
export type AuthMode = 'loading' | 'unauthenticated' | 'demo' | 'firebase';

export interface UserPublic {
  uid: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
  activeFounderId?: string;
  activeVentureId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserPrivate {
  uid: string;
  email: string;
  phone?: string;
  updatedAt: string;
}

export interface Organisation {
  id: string;
  name: string;
  isPublic: boolean;
}

export interface Programme {
  id: string;
  organisationId: string;
  name: string;
  isPublic: boolean;
}

export interface Cohort {
  id: string;
  programmeId: string;
  name: string;
  isPublic: boolean;
}

export interface Team {
  id: string;
  ventureId: string;
  name: string;
  totalXp: number;
  streakDays: number;
  stageName: VentureStageName;
  isPublic: boolean;
  isDemoData?: boolean;
}

export interface FounderSocials {
  linkedin?: string;
  instagram?: string;
}

export interface Founder {
  id: string;
  userId: string;
  name: string;
  headline?: string;
  questLevelIndex: FounderQuestLevelIndex;
  questLevelName: FounderQuestLevelName;
  questXp: number;
  streakDays: number;
  activeVentureId?: string;
  programmeId?: string;
  cohortId?: string;
  avatarUrl?: string;
  socials?: FounderSocials;
  createdAt: string;
  updatedAt: string;
}

export type ScopeType = 'venture' | 'programme' | 'portfolio';
export type SourceChannel =
  | 'founder_chat'
  | 'facilitator_chat'
  | 'coordinator_chat'
  | 'ceo_chat'
  | 'mentor_workspace'
  | 'venture_workspace';

export interface Venture {
  id: string;
  ownerId: string;
  name: string;
  tagline: string;
  industry: string;
  problemStatement?: string;
  solutionStatement?: string;
  stageIndex: VentureStageIndex;
  stageName: VentureStageName;
  stageGateStatus: 'active' | 'pending_review';
  customerDiscoveryCount: number;
  productProgressPct: number;
  businessSummary?: string;
  organisationId?: string;
  programmeId?: string;
  founderName?: string;
  logoUrl?: string;
  googleDriveLink?: string;
  pitchDeckLastUpdated?: string;
  memberUserIds?: string[];
  createdAt: string;
  updatedAt: string;
}

export interface VentureMembership {
  id: string;
  ventureId: string;
  ventureOwnerId?: string;
  userId: string;
  founderId: string;
  memberName?: string;
  memberEmail?: string;
  functionalRole?: string;
  role: 'lead_founder' | 'cofounder' | 'advisor';
  status: 'active' | 'revoked';
  createdAt: string;
}

export interface VentureStageConfig {
  id: string;
  index: VentureStageIndex;
  name: VentureStageName;
  summary: string;
  defaultMilestones: string[];
  defaultActivities: string[];
  evidenceRequirements: string[];
  reviewCriteria: string[];
  isPublic: boolean;
}

export interface Milestone {
  id: string;
  ventureId: string;
  userId: string;
  stageIndex: VentureStageIndex;
  title: string;
  category: 'customer_discovery' | 'product' | 'business';
  status: 'pending' | 'in_progress' | 'completed';
  evidenceRequired?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Mission {
  id: string;
  userId: string;
  founderId: string;
  ventureId: string;
  title: string;
  description?: string;
  xpReward: number;
  status: 'active' | 'completed';
  createdAt: string;
  updatedAt: string;
}

export interface Task {
  id: string;
  ventureId: string;
  ventureOwnerId?: string;
  userId: string;
  title: string;
  category: 'customer_discovery' | 'product' | 'business' | 'operations';
  status: 'todo' | 'in_progress' | 'done' | 'reverted';
  source: 'founder' | 'ai_companion' | 'mentor' | 'facilitator' | 'operations' | 'ceo';
  actorRole?: ActiveWorkspaceRole;
  actorName?: string;
  conversationId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Conversation {
  id: string;
  conversationId: string;
  ventureId: string;
  activeVentureId?: string | null;
  userId: string;
  role: ActiveWorkspaceRole;
  organisationId: string;
  programmeId: string;
  scopeType: ScopeType;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface AIStructuredRow {
  kind: 'activity' | 'purchase' | 'execution' | 'testing' | 'issue';
  label: string;
  detail: string;
}

export interface CheckIn {
  id: string;
  ventureId: string;
  founderId: string;
  userId: string;
  conversationId?: string;
  actorRole?: ActiveWorkspaceRole;
  actorName?: string;
  sourceChannel?: SourceChannel;
  scopeType?: ScopeType;
  targetVentureName?: string;
  rawInput: string;
  inputMode: 'text' | 'voice' | 'image' | 'multimodal';
  aiSummary: string;
  assistantReply?: string;
  structuredRows?: AIStructuredRow[];
  badgeLabel?: string;
  nextBestAction: string;
  blockers?: string[];
  clarificationPrompt?: string;
  xpAwarded: number;
  attachmentPreview?: string;
  attachmentName?: string;
  attachmentKind?: AttachmentKind;
  loggedAttendanceCount?: number;
  loggedAttendanceSummary?: Array<{
    ventureName: string;
    status: 'present' | 'absent' | 'excused';
  }>;
  extractedReceipt?: {
    vendor: string;
    amountInr: number;
    category: string;
    dateLabel?: string;
    expenseId?: string;
  };
  createdHandoff?: {
    id: string;
    targetRole: 'founder' | 'facilitator' | 'operations' | 'ceo';
    title: string;
    ventureName?: string;
  };
  createdAt: string;
}

export interface Activity {
  id: string;
  ventureId: string;
  userId: string;
  checkInId?: string;
  conversationId?: string;
  title: string;
  outcome?: string;
  category: 'customer_discovery' | 'product' | 'business' | 'mentorship';
  source: 'founder' | 'ai_companion' | 'facilitator' | 'mentor' | 'operations' | 'ceo';
  actorRole?: ActiveWorkspaceRole;
  actorName?: string;
  sourceChannel?: SourceChannel;
  status: 'recorded' | 'corrected' | 'reverted';
  createdAt: string;
  updatedAt: string;
}

export interface Evidence {
  id: string;
  ventureId: string;
  userId: string;
  activityId?: string;
  title: string;
  summary?: string;
  verificationStatus: 'pending_verification' | 'verified' | 'needs_revision';
  createdAt: string;
  updatedAt: string;
}

export interface Mentor {
  id: string;
  name: string;
  roleTitle: string;
  specialty: string;
  bio: string;
  photoUrl: string;
  availability: string;
  isPublic: boolean;
  isDemoData?: boolean;
}

export interface MentorAssignment {
  id: string;
  ventureId: string;
  userId: string;
  mentorId: string;
  status: 'active' | 'completed';
  createdAt: string;
}

export interface MentorshipSession {
  id: string;
  ventureId: string;
  userId: string;
  mentorId: string;
  topic: string;
  scheduledFor: string;
  status: 'scheduled' | 'completed' | 'cancelled';
  createdAt: string;
}

export interface Feedback {
  id: string;
  ventureId: string;
  userId: string;
  sessionId: string;
  mentorName: string;
  summary: string;
  followUpActions: string[];
  createdAt: string;
}

export interface Expense {
  id: string;
  ventureId: string;
  userId: string;
  title: string;
  amountCents: number;
  approvalStatus: 'pending_human_approval' | 'approved' | 'rejected';
  createdAt: string;
}

export interface Invoice {
  id: string;
  ventureId: string;
  userId: string;
  title: string;
  amountCents: number;
  approvalStatus: 'pending_human_approval' | 'approved' | 'rejected';
  createdAt: string;
}

export interface Report {
  id: string;
  ventureId: string;
  userId: string;
  title: string;
  summary?: string;
  highlights?: string[];
  missingGaps?: string[];
  recommendedNextSteps?: string[];
  approvalStatus: 'draft' | 'pending_human_approval' | 'published';
  createdAt: string;
}

export interface AIReportResponse {
  title: string;
  executiveSummary: string;
  highlights: string[];
  missingInformation: string[];
  recommendedNextSteps: string[];
}

export interface XPTransaction {
  id: string;
  founderId: string;
  userId: string;
  amount: number;
  reason: string;
  source: 'check_in' | 'mission' | 'achievement';
  createdAt: string;
}

export interface Achievement {
  id: string;
  founderId: string;
  userId: string;
  code: string;
  title: string;
  description: string;
  unlockedAt: string;
}

export interface Notification {
  id: string;
  userId: string;
  title: string;
  body?: string;
  read: boolean;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  ventureId: string;
  userId: string;
  source:
    | 'ai_companion'
    | 'founder'
    | 'human_reviewer'
    | 'system'
    | 'facilitator'
    | 'mentor'
    | 'operations'
    | 'ceo';
  actorRole?: ActiveWorkspaceRole;
  actorName?: string;
  sourceChannel?: SourceChannel;
  conversationId?: string;
  actionType: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  status: 'executed' | 'pending_human_approval' | 'approved' | 'rejected' | 'reverted' | 'corrected';
  reversible: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GeneratedAction {
  actionId: string;
  id: string;
  userId: string;
  conversationId: string;
  actorUserId: string;
  actorRole: ActiveWorkspaceRole;
  ventureId?: string | null;
  programmeId?: string | null;
  actionType: string;
  actionPayload: Record<string, unknown>;
  actionSummary: string;
  sourceMessageId: string;
  executionStatus:
    | 'executed'
    | 'pending_human_approval'
    | 'clarification_needed'
    | 'blocked'
    | 'rejected'
    | 'reverted';
  approvalStatus: 'not_required' | 'pending_human_approval' | 'approved' | 'rejected';
  createdAt: string;
  updatedAt: string;
}

export interface Reminder {
  id: string;
  ventureId: string;
  userId: string;
  conversationId?: string;
  actorRole?: ActiveWorkspaceRole;
  actorName?: string;
  title: string;
  dueLabel: string;
  status: 'scheduled' | 'needs_date_clarification' | 'completed' | 'cancelled';
  createdAt: string;
  updatedAt: string;
}

export interface Observation {
  id: string;
  ventureId: string;
  userId: string;
  conversationId?: string;
  actorRole: ActiveWorkspaceRole;
  actorName?: string;
  note: string;
  createdAt: string;
}

export interface ProgrammeAnnouncement {
  id: string;
  userId: string;
  programmeId: string;
  actorRole: 'facilitator' | 'operations' | 'ceo' | 'admin';
  actorName?: string;
  title: string;
  message: string;
  createdAt: string;
}

export interface LeagueParticipant {
  id: string;
  name: string;
  ventureName: string;
  questLevelName: FounderQuestLevelName;
  xp: number;
  streakDays: number;
  isCurrentUser?: boolean;
  isDemoData?: boolean;
}

export interface LeagueChallenge {
  id: string;
  title: string;
  description: string;
  xpReward: number;
  progressPct: number;
  endsIn: string;
  isDemoData?: boolean;
}

export interface AIExtractedActivity {
  title: string;
  outcome: string;
  category: 'customer_discovery' | 'product' | 'business' | 'mentorship';
}

export interface AIExtractedTask {
  title: string;
  category: 'customer_discovery' | 'product' | 'business' | 'operations';
}

export interface AIGatedRequest {
  actionType:
    | 'venture_stage_progression'
    | 'expense_approval'
    | 'payment_approval'
    | 'evidence_verification'
    | 'public_communication'
    | 'permission_change';
  title: string;
  reason: string;
  amountCents?: number;
}

export interface AIReminderDraft {
  title: string;
  dueLabel: string;
  needsDateClarification: boolean;
  clarificationQuestion?: string;
}

export interface AIAttendanceEntry {
  ventureName: string;
  ventureId?: string;
  status: 'present' | 'absent' | 'excused';
  sessionTitle: string;
  sessionDate?: string;
  note?: string;
}

export interface AIHandoffDraft {
  targetRole: 'founder' | 'facilitator' | 'operations';
  title: string;
  detail: string;
  ventureName?: string;
}

export interface AIReceiptExtraction {
  vendor: string;
  amountInr: number;
  category: string;
  dateLabel?: string;
}

export interface AttendanceRecord {
  id: string;
  programmeId: string;
  sessionTitle: string;
  sessionDate: string;
  ventureId: string;
  ventureName: string;
  ventureOwnerId?: string;
  status: 'present' | 'absent' | 'excused';
  recordedByUserId: string;
  recordedByRole: 'facilitator' | 'operations' | 'ceo' | 'admin';
  recordedByName?: string;
  note?: string;
  createdAt: string;
}

export interface HandoffDirective {
  id: string;
  programmeId: string;
  ventureId?: string;
  ventureName?: string;
  targetVentureOwnerId?: string;
  fromUserId: string;
  fromRole: 'facilitator' | 'operations' | 'ceo' | 'admin';
  fromName?: string;
  targetRole: 'founder' | 'facilitator' | 'operations' | 'ceo';
  title: string;
  detail: string;
  status: 'open' | 'acknowledged' | 'done';
  conversationId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProgrammeSettings {
  id: string;
  programmeId: string;
  ventureCentreName: string;
  cohortName: string;
  currencySymbol: '₹' | '$' | '€' | '£';
  isPublic: boolean;
  updatedBy?: string;
  updatedAt: string;
}

export interface AICheckInResponse {
  status?: 'executed' | 'clarification_needed' | 'blocked';
  scopeType?: ScopeType;
  resolvedVentureId?: string | null;
  resolvedVentureName?: string | null;
  resolutionSource?:
    | 'explicit_message'
    | 'workspace_selector'
    | 'conversation_context'
    | 'single_membership'
    | 'programme_scope'
    | 'portfolio_scope'
    | 'ambiguous'
    | 'unauthorized';
  clarificationQuestion?: string;
  detectedVentureName: string;
  assistantReply: string;
  activitySummary: string;
  structuredRows: AIStructuredRow[];
  badgeLabel: string;
  extractedActivities: AIExtractedActivity[];
  routineTasks: AIExtractedTask[];
  evidenceDraft?: {
    title: string;
    summary: string;
  };
  observationNote?: string;
  reminderDraft?: AIReminderDraft;
  programmeAnnouncementDraft?: {
    title: string;
    message: string;
  };
  attendanceEntries?: AIAttendanceEntry[];
  handoffDraft?: AIHandoffDraft;
  receiptExtraction?: AIReceiptExtraction;
  blockers: string[];
  nextBestAction: string;
  xpAwarded: number;
  customerDiscoveryIncrement: number;
  productProgressIncrement: number;
  gatedRequests: AIGatedRequest[];
}

export interface RoleAssignment {
  id: string;
  email: string;
  assignedName: string;
  role: Exclude<ActiveWorkspaceRole, 'founder'>;
  programmeId: string;
  status: 'active' | 'revoked';
  assignedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface Invitation {
  id: string;
  token: string;
  role: ActiveWorkspaceRole;
  ventureId?: string | null;
  ventureName?: string | null;
  targetEmail?: string | null;
  assignedName?: string;
  createdByUserId: string;
  createdByRole: ActiveWorkspaceRole;
  createdByName: string;
  status: 'pending' | 'claimed' | 'revoked';
  claimedByUserId?: string | null;
  claimedByEmail?: string | null;
  claimedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CohortSpreadsheetRow {
  startupName: string;
  stage: string;
  teamLead: string;
  teamMembers: Array<{ name: string; role: string }>;
  weeklyUpdates: Array<{ weekLabel: string; summary: string }>;
  googleDriveLink?: string;
}

export interface CohortImportResult {
  startupsImported: number;
  membershipsCreated: number;
  activitiesLogged: number;
  evidenceItemsCreated: number;
}

export type CompanyDocumentType =
  | 'incorporation'
  | 'ip_patent'
  | 'gst_msme'
  | 'founder_agreement'
  | 'pitch_deck'
  | 'other';

export interface CompanyDocument {
  id: string;
  ventureId: string;
  ventureName?: string;
  title: string;
  docType: CompanyDocumentType;
  fileUrl?: string;
  driveUrl?: string;
  defaultAccessEmail: string; // 'thiyagarajanpraveen@gmail.com'
  notes?: string;
  uploadedByUserId: string;
  uploadedByUserName: string;
  verified: boolean;
  createdAt: string;
  updatedAt: string;
}

export type PitchSlideCategory =
  | 'title'
  | 'problem'
  | 'solution'
  | 'market'
  | 'discovery'
  | 'product_progress'
  | 'traction'
  | 'team'
  | 'milestones_ask';

export interface PitchSlide {
  id: string;
  category: PitchSlideCategory;
  slideNumber: number;
  title: string;
  subtitle?: string;
  bulletPoints: string[];
  highlightMetrics?: Array<{ label: string; value: string; unit?: string }>;
  keyTakeaway?: string;
  lastUpdatedFromChat?: string;
}

export interface PitchDeck {
  id: string;
  ventureId: string;
  ventureName: string;
  tagline: string;
  currentStageIndex: VentureStageIndex;
  currentStageName: VentureStageName;
  slides: PitchSlide[];
  version: number;
  lastSyncedAt: string;
  createdAt: string;
  updatedAt: string;
}

export type UserSessionEventType =
  | 'login'
  | 'logout'
  | 'session_active'
  | 'chat_turn'
  | 'doc_upload'
  | 'deck_update';

export interface UserSessionLog {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  role: ActiveWorkspaceRole;
  ventureId?: string | null;
  ventureName?: string | null;
  eventType: UserSessionEventType;
  details: string;
  ipHint?: string;
  timestamp: string;
}

export interface WorkspaceState {
  founder: Founder | null;
  ventures: Venture[];
  portfolioVentures: Venture[];
  activeVenture: Venture | null;
  facilitatorActiveVentureId: string | null;
  organisationId: string;
  programmeId: string;
  conversations: Conversation[];
  milestones: Milestone[];
  missions: Mission[];
  tasks: Task[];
  checkIns: CheckIn[];
  activities: Activity[];
  evidence: Evidence[];
  xpTransactions: XPTransaction[];
  achievements: Achievement[];
  auditLogs: AuditLog[];
  generatedActions: GeneratedAction[];
  reminders: Reminder[];
  observations: Observation[];
  programmeAnnouncements: ProgrammeAnnouncement[];
  attendanceRecords: AttendanceRecord[];
  handoffDirectives: HandoffDirective[];
  programmeSettings: ProgrammeSettings;
  roleAssignments: RoleAssignment[];
  invitations: Invitation[];
  companyDocuments: CompanyDocument[];
  pitchDecks: PitchDeck[];
  sessionLogs: UserSessionLog[];
  expenses: Expense[];
  invoices: Invoice[];
  reports: Report[];
  memberships: VentureMembership[];
  mentorshipSessions: MentorshipSession[];
  feedbackList: Feedback[];
}

