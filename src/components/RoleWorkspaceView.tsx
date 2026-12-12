import {
  AlertTriangle,
  ArrowLeft,
  BellRing,
  Building2,
  Check,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  DollarSign,
  FileCheck2,
  FileText,
  GraduationCap,
  Layers,
  Loader2,
  Megaphone,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  UserPlus,
  XCircle,
} from 'lucide-react';
import React, { useMemo, useState } from 'react';
import { SEEDED_LEAGUE_TEAMS, SEEDED_MENTORS } from '../data/demoSeed';
import { FOUNDER_QUEST_LEVELS, VENTURE_STAGES } from '../data/ventureStagesAndQuests';
import { buildApiUrl, parseApiJson } from '../lib/apiClient';
import { ASSIGNABLE_STAFF_ROLES, getRoleLabel } from '../lib/roleDirectory';
import type {
  AIReportResponse,
  ActiveWorkspaceRole,
  AuthMode,
  ScopeType,
  WorkspaceState,
} from '../types/ventureos';
import { ChatComposer, type ComposerSubmitPayload } from './ChatComposer';

interface RoleWorkspaceViewProps {
  role: Exclude<ActiveWorkspaceRole, 'founder'>;
  workspace: WorkspaceState;
  mode: AuthMode;
  firebaseEmail?: string | null;
  allowedRoles: ActiveWorkspaceRole[];
  getIdToken: () => Promise<string | null>;
  onExitRole: () => void;
  onSelectFacilitatorVenture?: (ventureId: string) => Promise<void>;
  onSubmitFacilitatorMessage?: (
    payload: ComposerSubmitPayload,
    preferredScopeMode: 'auto' | ScopeType
  ) => Promise<void>;
  facilitatorPendingInput?: string | null;
  isFacilitatorAnalyzing?: boolean;
  facilitatorAnalysisError?: string | null;
  onToggleTask?: (taskId: string) => Promise<void>;
  onToggleReminder?: (reminderId: string) => Promise<void>;
  onResolveReminderDate?: (reminderId: string, dueLabel: string) => Promise<void>;
  onReviewStageGate: (decision: 'approved' | 'rejected', ventureId?: string) => Promise<void>;
  onReviewEvidence: (evidenceId: string, status: 'verified' | 'needs_revision') => Promise<void>;
  onReviewFinancial: (
    kind: 'expense' | 'invoice',
    itemId: string,
    decision: 'approved' | 'rejected'
  ) => Promise<void>;
  onPublishReport: (reportId: string) => Promise<void>;
  onSubmitMentorFeedback: (input: {
    sessionId: string;
    mentorName: string;
    summary: string;
    followUpActions: string[];
    ventureId?: string;
  }) => Promise<void>;
  onSaveGeneratedReport: (report: AIReportResponse, ventureId?: string) => Promise<void>;
  onUpsertRoleAssignment?: (input: {
    email: string;
    assignedName: string;
    role: Exclude<ActiveWorkspaceRole, 'founder'>;
  }) => Promise<void>;
  onUpdateRoleAssignment?: (
    assignmentId: string,
    updates: {
      role?: Exclude<ActiveWorkspaceRole, 'founder'>;
      status?: 'active' | 'revoked';
    }
  ) => Promise<void>;
  isBusy: boolean;
}

const ROLE_META: Record<
  Exclude<ActiveWorkspaceRole, 'founder'>,
  { title: string; subtitle: string; icon: typeof ShieldCheck }
> = {
  facilitator: {
    title: 'Venture Builder & Chief Facilitator',
    subtitle: 'Oversee startup progression, stage-gate approvals, and evidence verification.',
    icon: Layers,
  },
  mentor: {
    title: 'Mentor Workspace',
    subtitle: 'Review scheduled founder sessions and log structured feedback with follow-up tasks.',
    icon: GraduationCap,
  },
  operations: {
    title: 'Operations Coordinator',
    subtitle: 'Track founder check-in cadence, documentation readiness, and institutional dossiers.',
    icon: ClipboardCheck,
  },
  finance: {
    title: 'Finance Office',
    subtitle: 'Audit venture expenses and invoices gated for human financial sign-off.',
    icon: DollarSign,
  },
  ceo: {
    title: 'Institutional Authority & CEO',
    subtitle: 'Portfolio-wide stage readiness, capital governance, and published venture dossiers.',
    icon: Building2,
  },
  admin: {
    title: 'System Administrator',
    subtitle: 'Inspect configurable startup lifecycle rules, Quest XP progression, and governance controls.',
    icon: ShieldCheck,
  },
};

export const RoleWorkspaceView: React.FC<RoleWorkspaceViewProps> = ({
  role,
  workspace,
  mode,
  firebaseEmail,
  allowedRoles,
  getIdToken,
  onExitRole,
  onSelectFacilitatorVenture,
  onSubmitFacilitatorMessage,
  facilitatorPendingInput,
  isFacilitatorAnalyzing = false,
  facilitatorAnalysisError,
  onToggleTask,
  onToggleReminder,
  onResolveReminderDate,
  onReviewStageGate,
  onReviewEvidence,
  onReviewFinancial,
  onPublishReport,
  onSubmitMentorFeedback,
  onSaveGeneratedReport,
  onUpsertRoleAssignment,
  onUpdateRoleAssignment,
  isBusy,
}) => {
  const meta = ROLE_META[role];
  const Icon = meta.icon;
  const activeVenture = workspace.activeVenture;
  const founder = workspace.founder;

  // Chief Facilitator portfolio & scope state
  const [preferredScopeMode, setPreferredScopeMode] = useState<'auto' | ScopeType>('auto');
  const [clarifyingReminderId, setClarifyingReminderId] = useState<string | null>(null);
  const [clarifyDateDraft, setClarifyDateDraft] = useState('');

  // Mentor form state
  const [selectedSessionId, setSelectedSessionId] = useState<string>('');
  const [mentorSummary, setMentorSummary] = useState('');
  const [mentorFollowUps, setMentorFollowUps] = useState('');

  // Ops report state
  const [isGenerating, setIsGenerating] = useState(false);
  const [opsError, setOpsError] = useState<string | null>(null);

  // Admin Team & Role Directory form state
  const [assignEmail, setAssignEmail] = useState('');
  const [assignName, setAssignName] = useState('');
  const [assignRole, setAssignRole] = useState<Exclude<ActiveWorkspaceRole, 'founder'>>('facilitator');
  const [assignError, setAssignError] = useState<string | null>(null);
  const [assignSuccess, setAssignSuccess] = useState<string | null>(null);

  const portfolioList = useMemo(() => {
    const map = new Map<string, (typeof workspace.ventures)[number]>();
    for (const v of [...workspace.portfolioVentures, ...workspace.ventures]) {
      map.set(v.id, v);
    }
    return Array.from(map.values());
  }, [workspace.portfolioVentures, workspace.ventures]);

  const facilitatorVenture =
    portfolioList.find((v) => v.id === workspace.facilitatorActiveVentureId) ??
    portfolioList[0] ??
    activeVenture;

  const selectedStaffVenture = facilitatorVenture ?? activeVenture;
  const ventureNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const v of portfolioList) map.set(v.id, v.name);
    if (activeVenture && !map.has(activeVenture.id)) map.set(activeVenture.id, activeVenture.name);
    return map;
  }, [portfolioList, activeVenture]);

  if (!activeVenture || !founder || !selectedStaffVenture) return null;

  const isRoleUnauthorised = mode === 'firebase' && !allowedRoles.includes(role);

  const portfolioVentureIdSet = new Set(portfolioList.map((v) => v.id));
  const staffVentureEvidence = workspace.evidence.filter(
    (e) => e.ventureId === selectedStaffVenture.id
  );
  const staffVentureExpenses = workspace.expenses.filter(
    (e) => e.ventureId === selectedStaffVenture.id
  );
  const staffVentureInvoices = workspace.invoices.filter(
    (i) => i.ventureId === selectedStaffVenture.id
  );
  const staffVentureReports = workspace.reports.filter(
    (r) => r.ventureId === selectedStaffVenture.id
  );
  const staffVentureSessions = workspace.mentorshipSessions.filter(
    (s) => s.ventureId === selectedStaffVenture.id
  );
  const staffVentureCheckIns = workspace.checkIns.filter(
    (c) => c.ventureId === selectedStaffVenture.id
  );

  const portfolioExpenses = workspace.expenses.filter((e) => portfolioVentureIdSet.has(e.ventureId));
  const portfolioInvoices = workspace.invoices.filter((i) => portfolioVentureIdSet.has(i.ventureId));
  const portfolioReports = workspace.reports.filter((r) => portfolioVentureIdSet.has(r.ventureId));

  const facilitatorPendingEvidence = workspace.evidence.filter(
    (e) =>
      e.ventureId === selectedStaffVenture.id &&
      e.verificationStatus === 'pending_verification'
  );
  const pendingExpenses = staffVentureExpenses.filter(
    (e) => e.approvalStatus === 'pending_human_approval'
  );
  const pendingInvoices = staffVentureInvoices.filter(
    (i) => i.approvalStatus === 'pending_human_approval'
  );
  const pendingReports = staffVentureReports.filter((r) => r.approvalStatus !== 'published');

  const handleOpsGenerateReport = async () => {
    setOpsError(null);
    setIsGenerating(true);
    try {
      const token = await getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      else if (mode === 'demo') headers['x-campusx-mode'] = 'demo';

      const resp = await fetch(buildApiUrl('/api/ai/report'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          venture: selectedStaffVenture,
          stageRequirements: VENTURE_STAGES.find((s) => s.index === selectedStaffVenture.stageIndex),
          milestones: workspace.milestones.filter((m) => m.ventureId === selectedStaffVenture.id),
          activities: workspace.activities.filter((a) => a.ventureId === selectedStaffVenture.id),
          evidence: staffVentureEvidence,
          expenses: staffVentureExpenses,
          invoices: staffVentureInvoices,
          tasks: workspace.tasks.filter((t) => t.ventureId === selectedStaffVenture.id),
          checkInsCount: staffVentureCheckIns.length,
          mentorshipSessions: staffVentureSessions,
          feedbackList: workspace.feedbackList.filter(
            (f) => f.ventureId === selectedStaffVenture.id
          ),
        }),
      });
      const data = await parseApiJson<AIReportResponse & { error?: string }>(
        resp,
        'Could not generate report.'
      );
      if (!resp.ok || !data.executiveSummary) {
        throw new Error(data.error || 'Could not generate report.');
      }
      await onSaveGeneratedReport(data, selectedStaffVenture.id);
    } catch (err) {
      setOpsError(err instanceof Error ? err.message : 'Unable to generate dossier.');
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#EDE9FE] text-[#5B21B6]">
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-medium text-[#6D28D9]">Role Workspace</p>
              <h1 className="text-xl font-bold text-zinc-900">{meta.title}</h1>
              <p className="mt-0.5 text-xs text-zinc-600">{meta.subtitle}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onExitRole}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#DDD6FE] bg-[#FAF8FF] px-4 py-2 text-xs font-semibold text-[#4C1D95] hover:bg-[#EDE9FE] shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
            <span>Back to Founder View</span>
          </button>
        </div>

        {isRoleUnauthorised && (
          <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-2.5 text-xs text-amber-900">
            Signed in as {firebaseEmail}. Cloud access for <strong>{meta.title}</strong> requires an
            active role assignment from the Programme Admin (thiyagarajanpraveen@gmail.com).
          </div>
        )}
      </section>

      {/* FACILITATOR */}
      {role === 'facilitator' && facilitatorVenture && (
        <div className="space-y-6">
          {/* Persistent Portfolio Startup Selector + Scope Context */}
          <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-semibold text-[#6D28D9]">
                  Persistent Startup Selector · {workspace.programmeId}
                </p>
                <h2 className="text-base font-bold text-[#16132B]">
                  Select Authorised Startup Context
                </h2>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'auto', label: 'Startup Context' },
                    { id: 'portfolio', label: 'Portfolio Analysis' },
                    { id: 'programme', label: 'Programme Broadcast' },
                  ] as const
                ).map((modeOpt) => (
                  <button
                    key={modeOpt.id}
                    type="button"
                    onClick={() => setPreferredScopeMode(modeOpt.id)}
                    className={`min-h-[34px] rounded-xl px-3 py-1 text-xs font-semibold transition-colors ${
                      preferredScopeMode === modeOpt.id
                        ? 'bg-[#6D28D9] text-white'
                        : 'border border-[#E6E0F5] bg-[#FAF8FF] text-[#4C1D95] hover:bg-[#EDE9FE]'
                    }`}
                  >
                    {modeOpt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {portfolioList.map((v) => {
                const isSelected = v.id === facilitatorVenture.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      setPreferredScopeMode('auto');
                      void onSelectFacilitatorVenture?.(v.id);
                    }}
                    className={`rounded-2xl border p-3.5 text-left transition-all ${
                      isSelected
                        ? 'border-[#6D28D9] bg-[#F3EEFF] shadow-[0_2px_12px_rgba(109,40,217,0.08)]'
                        : 'border-[#EAE4F7] bg-[#FAF8FF] hover:border-[#C4B5FD]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-bold text-[#16132B]">{v.name}</p>
                      <span className="rounded-lg bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-[#5B21B6] border border-[#E6E0F5]">
                        {v.id}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-zinc-600">
                      Founder: <span className="font-medium text-zinc-900">{v.founderName || founder.name}</span>
                    </p>
                    <p className="mt-0.5 text-[11px] font-semibold text-[#6D28D9]">
                      Stage {v.stageIndex}: {v.stageName}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Active Scope Context Indicator */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#DDD6FE] bg-[#FAF8FF] px-4 py-2.5 text-xs">
              {preferredScopeMode === 'programme' ? (
                <span className="font-semibold text-[#4C1D95]">
                  Active Scope: Programme-Wide Announcement ({workspace.programmeId}) · Startup records will NOT be modified
                </span>
              ) : preferredScopeMode === 'portfolio' ? (
                <span className="font-semibold text-[#4C1D95]">
                  Active Scope: Read-Only Portfolio Analysis across {portfolioList.length} startups · Zero startup mutations
                </span>
              ) : (
                <span className="font-semibold text-[#4C1D95]">
                  Target Startup: {facilitatorVenture.name} · Founder:{' '}
                  {facilitatorVenture.founderName || founder.name} · Stage{' '}
                  {facilitatorVenture.stageIndex} ({facilitatorVenture.stageName}) · ID:{' '}
                  <span className="font-mono">{facilitatorVenture.id}</span>
                </span>
              )}
            </div>
          </section>

          {/* Chief Facilitator Startup-Scoped Conversational Workspace */}
          <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-[#6D28D9]" />
                <h2 className="text-base font-bold text-[#16132B]">
                  Facilitator AI Workspace
                </h2>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-xl border border-[#DDD6FE] bg-[#FAF8FF] px-2.5 py-1 font-semibold text-[#4C1D95]">
                  {preferredScopeMode === 'programme'
                    ? `Programme: ${workspace.programmeId}`
                    : preferredScopeMode === 'portfolio'
                      ? `Portfolio Read-Only (${portfolioList.length})`
                      : `${facilitatorVenture.name} · Stage ${facilitatorVenture.stageIndex} · ${facilitatorVenture.id}`}
                </span>
                <span className="font-medium text-zinc-500">Actor: Chief Facilitator</span>
              </div>
            </div>

            {facilitatorAnalysisError && (
              <div
                role="alert"
                className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
              >
                {facilitatorAnalysisError}
              </div>
            )}

            {/* Facilitator Conversation Thread */}
            <div className="max-h-[420px] space-y-4 overflow-y-auto pr-1">
              {workspace.checkIns
                .filter(
                  (c) =>
                    c.actorRole === 'facilitator' ||
                    c.conversationId === 'conv_facilitator_default'
                )
                .slice()
                .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
                .map((ci) => (
                  <div key={ci.id} className="space-y-2.5">
                    <div className="flex justify-end">
                      <div className="max-w-[85%] rounded-[20px] rounded-tr-md bg-[#EAE3FF] px-3.5 py-2.5 text-sm text-[#1B1635]">
                        <p>{ci.rawInput}</p>
                        <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-[#6A5F94] font-mono">
                          <span>
                            {ci.targetVentureName || facilitatorVenture.name}
                          </span>
                          <CheckCheck className="h-3 w-3 text-[#6D28D9]" />
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-2.5">
                      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#6D28D9] text-xs font-bold text-white">
                        X
                      </div>
                      <div className="min-w-0 flex-1 rounded-[20px] rounded-tl-md border border-[#EAE4F6] bg-[#F7F5FC] p-3.5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#6D28D9]">
                          <span>
                            {ci.scopeType === 'programme'
                              ? 'Programme Scope'
                              : ci.scopeType === 'portfolio'
                                ? 'Portfolio Read-Only Analysis'
                                : `Updated: ${ci.targetVentureName || facilitatorVenture.name}`}
                          </span>
                          {ci.clarificationPrompt && (
                            <span className="inline-flex items-center gap-1 text-amber-700">
                              <AlertTriangle className="h-3 w-3" />
                              Clarification Needed
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-[#16132B]">
                          {ci.assistantReply || ci.aiSummary}
                        </p>
                        {ci.structuredRows && ci.structuredRows.length > 0 && (
                          <div className="space-y-1 rounded-xl border border-[#ECE8F7] bg-white p-2.5 text-xs text-zinc-700">
                            {ci.structuredRows.map((row, idx) => (
                              <p key={idx}>
                                <span className="font-semibold">{row.label}:</span> {row.detail}
                              </p>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                ))}

              {workspace.checkIns.filter(
                (c) =>
                  c.actorRole === 'facilitator' ||
                  c.conversationId === 'conv_facilitator_default'
              ).length === 0 &&
                !facilitatorPendingInput && (
                  <p className="rounded-2xl bg-[#FAF8FF] p-4 text-xs leading-relaxed text-zinc-600">
                    Try: &ldquo;The mentor reviewed their prototype. Schedule a follow-up for next
                    week.&rdquo; or &ldquo;Compare VialFlow and GridPulse Energy&rdquo; or
                    &ldquo;Programme-wide announcement: Demo Day is Friday.&rdquo;
                  </p>
                )}

              {facilitatorPendingInput && (
                <div className="space-y-2">
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-[20px] rounded-tr-md bg-[#EAE3FF] px-3.5 py-2.5 text-sm text-[#1B1635]">
                      {facilitatorPendingInput}
                    </div>
                  </div>
                  {isFacilitatorAnalyzing && (
                    <div className="flex items-center gap-2 text-xs text-[#5B21B6]">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Resolving scope and processing update...</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {onSubmitFacilitatorMessage && (
              <ChatComposer
                placeholder={
                  preferredScopeMode === 'programme'
                    ? 'Write programme-wide announcement...'
                    : preferredScopeMode === 'portfolio'
                      ? 'Ask a read-only portfolio question...'
                      : `Log observation, mentor follow-up, or task for ${facilitatorVenture.name}...`
                }
                mode={mode}
                getIdToken={getIdToken}
                isSubmitting={isFacilitatorAnalyzing}
                onSubmitMessage={(payload) =>
                  onSubmitFacilitatorMessage(payload, preferredScopeMode)
                }
                fixedBottom={false}
              />
            )}
          </section>

          {/* Selected Startup Multi-Role Records & Reminders */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-zinc-900">
                  {facilitatorVenture.name} · Tasks & Activities
                </h2>
                <span className="font-mono text-[11px] text-zinc-500">
                  {facilitatorVenture.id}
                </span>
              </div>

              <div className="space-y-2.5">
                {workspace.tasks
                  .filter((t) => t.ventureId === facilitatorVenture.id && t.status !== 'reverted')
                  .map((task) => (
                    <button
                      key={task.id}
                      type="button"
                      onClick={() => void onToggleTask?.(task.id)}
                      className="flex w-full items-start gap-2.5 rounded-2xl bg-[#FAF8FF] p-3 text-left"
                    >
                      <span
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                          task.status === 'done'
                            ? 'border-[#5B21B6] bg-[#6D28D9] text-white'
                            : 'border-zinc-300 bg-white'
                        }`}
                      >
                        {task.status === 'done' && <Check className="h-3 w-3" />}
                      </span>
                      <div className="min-w-0">
                        <p
                          className={`text-xs font-medium ${
                            task.status === 'done' ? 'line-through text-zinc-400' : 'text-zinc-900'
                          }`}
                        >
                          {task.title}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          Actor: {task.actorName || task.source}
                          {task.actorRole ? ` (${task.actorRole})` : ''} · {task.category}
                        </p>
                      </div>
                    </button>
                  ))}

                {workspace.activities
                  .filter((a) => a.ventureId === facilitatorVenture.id && a.status !== 'reverted')
                  .map((act) => (
                    <div key={act.id} className="rounded-2xl border border-[#ECE8F7] p-3">
                      <p className="text-xs font-semibold text-zinc-900">{act.title}</p>
                      {act.outcome && <p className="mt-0.5 text-[11px] text-zinc-600">{act.outcome}</p>}
                      <p className="mt-1 text-[10px] font-medium text-[#6D28D9]">
                        Recorded by {act.actorName || act.source}
                        {act.actorRole ? ` (${act.actorRole})` : ''}
                        {act.sourceChannel ? ` · ${act.sourceChannel.replace('_', ' ')}` : ''} ·{' '}
                        {act.category}
                      </p>
                    </div>
                  ))}

                {workspace.tasks.filter((t) => t.ventureId === facilitatorVenture.id).length === 0 &&
                  workspace.activities.filter((a) => a.ventureId === facilitatorVenture.id)
                    .length === 0 && (
                    <p className="text-xs text-zinc-500">
                      No tasks or activities recorded yet for {facilitatorVenture.name}.
                    </p>
                  )}
              </div>
            </section>

            <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2">
                <BellRing className="h-4 w-4 text-[#6D28D9]" />
                <h2 className="text-base font-semibold text-zinc-900">
                  Observations, Reminders & Announcements
                </h2>
              </div>

              {/* Reminders for selected startup */}
              <div className="space-y-2">
                {workspace.reminders
                  .filter((r) => r.ventureId === facilitatorVenture.id)
                  .map((rem) => (
                    <div key={rem.id} className="rounded-2xl bg-[#FAF8FF] p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-zinc-900">{rem.title}</p>
                          <p className="text-[11px] text-zinc-600">
                            {rem.dueLabel} ·{' '}
                            <span
                              className={
                                rem.status === 'needs_date_clarification'
                                  ? 'font-semibold text-amber-700'
                                  : 'text-emerald-700'
                              }
                            >
                              {rem.status === 'needs_date_clarification'
                                ? 'Needs exact date/time'
                                : rem.status}
                            </span>
                          </p>
                        </div>
                        {onToggleReminder && (
                          <button
                            type="button"
                            onClick={() => void onToggleReminder(rem.id)}
                            className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-[#5B21B6] border border-[#DDD6FE]"
                          >
                            {rem.status === 'completed' ? 'Reopen' : 'Done'}
                          </button>
                        )}
                      </div>

                      {rem.status === 'needs_date_clarification' && onResolveReminderDate && (
                        <div>
                          {clarifyingReminderId === rem.id ? (
                            <form
                              onSubmit={async (e) => {
                                e.preventDefault();
                                if (!clarifyDateDraft.trim()) return;
                                await onResolveReminderDate(rem.id, clarifyDateDraft.trim());
                                setClarifyingReminderId(null);
                                setClarifyDateDraft('');
                              }}
                              className="flex gap-2"
                            >
                              <input
                                type="text"
                                value={clarifyDateDraft}
                                onChange={(e) => setClarifyDateDraft(e.target.value)}
                                placeholder="e.g. Wednesday 2:00 PM"
                                className="flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs"
                              />
                              <button
                                type="submit"
                                className="rounded-lg bg-[#6D28D9] px-2.5 py-1 text-xs font-semibold text-white"
                              >
                                Confirm
                              </button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setClarifyingReminderId(rem.id);
                                setClarifyDateDraft('');
                              }}
                              className="text-[11px] font-semibold text-[#6D28D9] hover:underline"
                            >
                              Specify exact date & time →
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}

                {workspace.observations
                  .filter((o) => o.ventureId === facilitatorVenture.id)
                  .map((obs) => (
                    <div key={obs.id} className="rounded-2xl border border-[#ECE8F7] p-3">
                      <p className="text-[11px] font-semibold text-[#6D28D9]">
                        Observation ({obs.actorName || obs.actorRole})
                      </p>
                      <p className="mt-0.5 text-xs text-zinc-700">{obs.note}</p>
                    </div>
                  ))}
              </div>

              {workspace.programmeAnnouncements.length > 0 && (
                <div className="space-y-2 border-t border-zinc-100 pt-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-zinc-700">
                    <Megaphone className="h-3.5 w-3.5 text-[#6D28D9]" />
                    <span>Programme-Wide Announcements (Not Venture-Scoped)</span>
                  </p>
                  {workspace.programmeAnnouncements.map((ann) => (
                    <div key={ann.id} className="rounded-2xl bg-[#F3EEFF]/70 p-3">
                      <p className="text-xs font-bold text-[#16132B]">{ann.title}</p>
                      <p className="mt-0.5 text-xs text-zinc-700">{ann.message}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
              <h2 className="text-base font-semibold text-zinc-900">Stage-Gate Approval Queue</h2>
              {facilitatorVenture.stageGateStatus === 'pending_review' ? (
                <div className="rounded-2xl bg-[#FAF8FF] p-4 space-y-3">
                  <div>
                    <p className="text-sm font-semibold text-zinc-900">{facilitatorVenture.name}</p>
                    <p className="text-xs text-zinc-600">
                      Current: Stage {facilitatorVenture.stageIndex} ({facilitatorVenture.stageName}) ·
                      Awaiting human sign-off to advance.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onReviewStageGate('approved', facilitatorVenture.id)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Approve Stage Advance</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onReviewStageGate('rejected', facilitatorVenture.id)}
                      className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-rose-50 hover:text-rose-700"
                    >
                      <XCircle className="h-4 w-4" />
                      <span>Request More Evidence</span>
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-zinc-500">
                  No active stage-gate requests pending for {facilitatorVenture.name}.
                </p>
              )}
            </section>

            <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
              <h2 className="text-base font-semibold text-zinc-900">Evidence Verification Queue</h2>
              {facilitatorPendingEvidence.length === 0 ? (
                <p className="text-sm text-zinc-500">
                  All submitted evidence for {facilitatorVenture.name} has been reviewed.
                </p>
              ) : (
                <div className="space-y-3">
                  {facilitatorPendingEvidence.map((ev) => (
                    <div key={ev.id} className="rounded-2xl bg-[#FAF8FF] p-3.5 space-y-2.5">
                      <div>
                        <p className="text-sm font-medium text-zinc-900">{ev.title}</p>
                        {ev.summary && <p className="mt-0.5 text-xs text-zinc-600">{ev.summary}</p>}
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onReviewEvidence(ev.id, 'verified')}
                          className="rounded-xl bg-[#6D28D9] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#4C1D95]"
                        >
                          Verify
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onReviewEvidence(ev.id, 'needs_revision')}
                          className="rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700"
                        >
                          Needs Revision
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* MENTOR */}
      {role === 'mentor' && (
        <div className="space-y-4">
          {portfolioList.length > 1 && onSelectFacilitatorVenture && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#EAE4F7] bg-white px-4 py-3">
              <div className="text-xs text-zinc-600">
                Mentoring Startup:{' '}
                <span className="font-semibold text-zinc-900">{selectedStaffVenture.name}</span> ·{' '}
                Founder: {selectedStaffVenture.founderName ?? founder.name}
              </div>
              <select
                aria-label="Select startup to mentor"
                value={selectedStaffVenture.id}
                onChange={(e) => onSelectFacilitatorVenture(e.target.value)}
                className="rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3 py-1.5 text-xs font-medium text-zinc-800"
              >
                {portfolioList.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} — {v.founderName ?? 'Founder'} ({v.stageName})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
              <h2 className="text-base font-semibold text-zinc-900">
                Assigned Venture: {selectedStaffVenture.name}
              </h2>
              <p className="text-xs text-zinc-600">
                Founder: {selectedStaffVenture.founderName ?? founder.name} · Stage:{' '}
                {selectedStaffVenture.stageName} · Discovery:{' '}
                {selectedStaffVenture.customerDiscoveryCount} interviews
              </p>
              <div className="space-y-2.5">
                {staffVentureSessions.length === 0 ? (
                  <p className="text-sm text-zinc-500">
                    No booked sessions yet for {selectedStaffVenture.name}. Founders can book slots
                    from Mentorship.
                  </p>
                ) : (
                  staffVentureSessions.map((sess) => {
                    const m = SEEDED_MENTORS.find((item) => item.id === sess.mentorId);
                    return (
                      <button
                        key={sess.id}
                        type="button"
                        onClick={() => setSelectedSessionId(sess.id)}
                        className={`w-full rounded-2xl border p-3.5 text-left transition-colors ${
                          selectedSessionId === sess.id
                            ? 'border-[#5B21B6] bg-[#EDE9FE]/50'
                            : 'border-transparent bg-[#FAF8FF]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-medium text-zinc-900">{sess.topic}</p>
                          <span className="text-xs font-medium capitalize text-[#5B21B6]">
                            {sess.status}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-zinc-500">
                          {m?.name ?? 'Cohort Mentor'} · {sess.scheduledFor}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
              <h2 className="text-base font-semibold text-zinc-900">
                Submit Session Feedback & Follow-ups
              </h2>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const targetSessId =
                    selectedSessionId || staffVentureSessions[0]?.id || 'adhoc_session';
                  const sess = staffVentureSessions.find((s) => s.id === targetSessId);
                  const m = SEEDED_MENTORS.find((item) => item.id === sess?.mentorId);
                  if (!mentorSummary.trim()) return;
                  await onSubmitMentorFeedback({
                    sessionId: targetSessId,
                    mentorName: m?.name ?? 'Cohort Mentor',
                    summary: mentorSummary.trim(),
                    followUpActions: mentorFollowUps
                      .split('\n')
                      .map((x) => x.trim())
                      .filter(Boolean),
                    ventureId: selectedStaffVenture.id,
                  });
                  setMentorSummary('');
                  setMentorFollowUps('');
                }}
                className="space-y-3"
              >
                <textarea
                  rows={3}
                  required
                  maxLength={800}
                  value={mentorSummary}
                  onChange={(e) => setMentorSummary(e.target.value)}
                  placeholder={`Write mentor feedback & strategic guidance for ${selectedStaffVenture.name}...`}
                  className="w-full rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3.5 py-2.5 text-sm"
                />
                <textarea
                  rows={3}
                  value={mentorFollowUps}
                  onChange={(e) => setMentorFollowUps(e.target.value)}
                  placeholder={'Follow-up tasks (one per line, synced to Venture Tasks)'}
                  className="w-full rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3.5 py-2.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={isBusy}
                  className="w-full min-h-[44px] rounded-2xl bg-[#6D28D9] px-4 py-2 text-sm font-semibold text-white hover:bg-[#4C1D95] disabled:opacity-60"
                >
                  {isBusy ? 'Saving...' : 'Submit Feedback & Create Tasks'}
                </button>
              </form>
            </section>
          </div>
        </div>
      )}

      {/* OPERATIONS COORDINATOR */}
      {role === 'operations' && (
        <div className="space-y-4">
          {portfolioList.length > 1 && onSelectFacilitatorVenture && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#EAE4F7] bg-white px-4 py-3">
              <div className="text-xs text-zinc-600">
                Reviewing Startup:{' '}
                <span className="font-semibold text-zinc-900">{selectedStaffVenture.name}</span> ·{' '}
                Founder: {selectedStaffVenture.founderName ?? founder.name}
              </div>
              <select
                aria-label="Select startup for operations review"
                value={selectedStaffVenture.id}
                onChange={(e) => onSelectFacilitatorVenture(e.target.value)}
                className="rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3 py-1.5 text-xs font-medium text-zinc-800"
              >
                {portfolioList.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} — {v.founderName ?? 'Founder'} ({v.stageName})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
              <h2 className="text-base font-semibold text-zinc-900">
                Cadence & Documentation Readiness · {selectedStaffVenture.name}
              </h2>
              <div className="space-y-2.5 text-sm">
                <div className="flex justify-between rounded-2xl bg-[#FAF8FF] p-3.5">
                  <span className="text-zinc-600">Check-ins Recorded</span>
                  <span className="font-mono font-semibold text-zinc-900">
                    {staffVentureCheckIns.length}
                  </span>
                </div>
                <div className="flex justify-between rounded-2xl bg-[#FAF8FF] p-3.5">
                  <span className="text-zinc-600">Authorised Portfolio Ventures</span>
                  <span className="font-mono font-semibold text-zinc-900">
                    {portfolioList.length}
                  </span>
                </div>
                <div className="flex justify-between rounded-2xl bg-[#FAF8FF] p-3.5">
                  <span className="text-zinc-600">Verified Evidence Artifacts</span>
                  <span className="font-mono font-semibold text-zinc-900">
                    {staffVentureEvidence.filter((e) => e.verificationStatus === 'verified').length}{' '}
                    / {staffVentureEvidence.length}
                  </span>
                </div>
                <div className="flex justify-between rounded-2xl bg-[#FAF8FF] p-3.5">
                  <span className="text-zinc-600">Pending Financial Approvals</span>
                  <span className="font-mono font-semibold text-zinc-900">
                    {pendingExpenses.length + pendingInvoices.length}
                  </span>
                </div>
              </div>
            </section>

            <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-zinc-900">Programme Dossiers</h2>
                <button
                  type="button"
                  disabled={isGenerating || isBusy}
                  onClick={handleOpsGenerateReport}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#6D28D9] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  {isGenerating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>Compile Dossier</span>
                </button>
              </div>
              {opsError && <p className="text-xs text-rose-700">{opsError}</p>}
              {pendingReports.length === 0 ? (
                <p className="text-sm text-zinc-500">
                  No unpublished reports awaiting review for {selectedStaffVenture.name}.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {pendingReports.map((rep) => (
                    <div key={rep.id} className="rounded-2xl bg-[#FAF8FF] p-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-semibold text-zinc-900">{rep.title}</p>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onPublishReport(rep.id)}
                          className="rounded-xl bg-[#EDE9FE] px-3 py-1 text-xs font-semibold text-[#4C1D95] hover:bg-[#DDD6FE]"
                        >
                          Publish
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* FINANCE OFFICE */}
      {role === 'finance' && (
        <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-zinc-900">
              Portfolio Expenses & Invoices Approval Queue
            </h2>
            <span className="text-xs text-zinc-500">
              {portfolioList.length} authorised startup{portfolioList.length === 1 ? '' : 's'}
            </span>
          </div>
          {portfolioExpenses.length === 0 && portfolioInvoices.length === 0 ? (
            <p className="text-sm text-zinc-500">
              No venture expenses or invoices logged yet across the authorised portfolio. Purchases
              logged in Check-in or Venture Business appear here for Finance review.
            </p>
          ) : (
            <div className="space-y-3">
              {[
                ...portfolioExpenses.map((e) => ({ ...e, kind: 'expense' as const })),
                ...portfolioInvoices.map((i) => ({ ...i, kind: 'invoice' as const })),
              ].map((item) => (
                <div
                  key={item.id}
                  className="flex flex-col gap-3 rounded-2xl bg-[#FAF8FF] p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="text-xs font-semibold text-[#5B21B6]">
                      {ventureNameById.get(item.ventureId) ?? 'Portfolio Startup'}
                    </p>
                    <p className="text-sm font-semibold text-zinc-900">
                      {item.kind === 'expense' ? 'Expense' : 'Invoice'}: {item.title}
                    </p>
                    <p className="mt-0.5 font-mono text-xs text-zinc-600">
                      ${(item.amountCents / 100).toFixed(2)} · Status:{' '}
                      {item.approvalStatus.replace(/_/g, ' ')}
                    </p>
                  </div>

                  {item.approvalStatus === 'pending_human_approval' && (
                    <div className="flex gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onReviewFinancial(item.kind, item.id, 'approved')}
                        className="rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onReviewFinancial(item.kind, item.id, 'rejected')}
                        className="rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-rose-50 hover:text-rose-700"
                      >
                        Decline
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* CEO / INSTITUTIONAL AUTHORITY */}
      {role === 'ceo' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-3">
            <h2 className="text-base font-semibold text-zinc-900">Institutional Rollup</h2>
            <div className="space-y-2.5 text-sm">
              <div className="flex justify-between rounded-2xl bg-[#FAF8FF] p-3.5">
                <span className="text-zinc-600">Authorised Portfolio Ventures</span>
                <span className="font-mono font-semibold text-zinc-900">
                  {portfolioList.length} live venture{portfolioList.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="flex justify-between rounded-2xl bg-[#FAF8FF] p-3.5">
                <span className="text-zinc-600">Pending Stage-Gate Reviews</span>
                <span className="font-mono font-semibold text-zinc-900">
                  {portfolioList.filter((v) => v.stageGateStatus === 'pending_review').length}
                </span>
              </div>
              <div className="flex justify-between rounded-2xl bg-[#FAF8FF] p-3.5">
                <span className="text-zinc-600">Approved Portfolio Capital Spend</span>
                <span className="font-mono font-semibold text-zinc-900">
                  $
                  {(
                    [...portfolioExpenses, ...portfolioInvoices]
                      .filter((x) => x.approvalStatus === 'approved')
                      .reduce((sum, x) => sum + x.amountCents, 0) / 100
                  ).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between rounded-2xl bg-[#FAF8FF] p-3.5">
                <span className="text-zinc-600">Cohort Benchmark Teams</span>
                <span className="font-mono font-semibold text-zinc-900">
                  {SEEDED_LEAGUE_TEAMS.length} benchmark teams
                </span>
              </div>
            </div>
          </section>

          <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-3">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-[#5B21B6]" />
              <h2 className="text-base font-semibold text-zinc-900">Published Venture Dossiers</h2>
            </div>
            {portfolioReports.filter((r) => r.approvalStatus === 'published').length === 0 ? (
              <p className="text-sm text-zinc-500">
                No published dossiers yet across the portfolio. Generate and publish reports from
                Venture or Operations.
              </p>
            ) : (
              portfolioReports
                .filter((r) => r.approvalStatus === 'published')
                .map((rep) => (
                  <div key={rep.id} className="rounded-2xl bg-[#FAF8FF] p-4 space-y-1.5">
                    <p className="text-xs font-semibold text-[#5B21B6]">
                      {ventureNameById.get(rep.ventureId) ?? 'Portfolio Startup'}
                    </p>
                    <p className="text-sm font-semibold text-zinc-900">{rep.title}</p>
                    <p className="whitespace-pre-line text-xs text-zinc-600">{rep.summary}</p>
                  </div>
                ))
            )}
          </section>
        </div>
      )}

      {/* SYSTEM ADMIN */}
      {role === 'admin' && (
        <div className="space-y-6">
          {/* Team & Role Directory */}
          <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <UserPlus className="h-4 w-4 text-[#5B21B6]" />
                  <h2 className="text-base font-bold text-[#16132B]">
                    Team & Role Directory (Google Sign-In Access)
                  </h2>
                </div>
                <p className="mt-1 text-xs text-zinc-600">
                  Assign team members by Google email. Once added, they click{' '}
                  <strong>Sign in with Google</strong> and their assigned workspace unlocks
                  automatically.
                </p>
              </div>
              <span className="inline-flex items-center rounded-xl bg-[#F5F2FF] px-3 py-1.5 text-[11px] font-semibold text-[#5B21B6]">
                {workspace.roleAssignments.filter((r) => r.status === 'active').length} Active
                Members
              </span>
            </div>

            {onUpsertRoleAssignment && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setAssignError(null);
                  setAssignSuccess(null);
                  try {
                    await onUpsertRoleAssignment({
                      email: assignEmail,
                      assignedName: assignName,
                      role: assignRole,
                    });
                    setAssignSuccess(
                      `Assigned ${getRoleLabel(assignRole)} access to ${assignEmail.trim().toLowerCase()}.`
                    );
                    setAssignEmail('');
                    setAssignName('');
                  } catch (err) {
                    setAssignError(
                      err instanceof Error ? err.message : 'Unable to save role assignment.'
                    );
                  }
                }}
                className="grid grid-cols-1 gap-3 rounded-2xl border border-[#EAE4F7] bg-[#FAF8FF] p-4 sm:grid-cols-4"
              >
                <div className="sm:col-span-2">
                  <label
                    htmlFor="admin-role-email"
                    className="block text-[11px] font-semibold text-zinc-700"
                  >
                    Google Account Email
                  </label>
                  <input
                    id="admin-role-email"
                    type="email"
                    required
                    value={assignEmail}
                    onChange={(e) => setAssignEmail(e.target.value)}
                    placeholder="facilitator@company.com"
                    className="mt-1 w-full min-h-[42px] rounded-xl border border-[#DDD6FE] bg-white px-3 text-xs text-zinc-900 placeholder:text-zinc-400"
                  />
                </div>
                <div>
                  <label
                    htmlFor="admin-role-name"
                    className="block text-[11px] font-semibold text-zinc-700"
                  >
                    Display Name
                  </label>
                  <input
                    id="admin-role-name"
                    type="text"
                    required
                    value={assignName}
                    onChange={(e) => setAssignName(e.target.value)}
                    placeholder="Dr. Meera Iyer"
                    className="mt-1 w-full min-h-[42px] rounded-xl border border-[#DDD6FE] bg-white px-3 text-xs text-zinc-900 placeholder:text-zinc-400"
                  />
                </div>
                <div>
                  <label
                    htmlFor="admin-role-select"
                    className="block text-[11px] font-semibold text-zinc-700"
                  >
                    Assigned Role
                  </label>
                  <select
                    id="admin-role-select"
                    value={assignRole}
                    onChange={(e) =>
                      setAssignRole(e.target.value as Exclude<ActiveWorkspaceRole, 'founder'>)
                    }
                    className="mt-1 w-full min-h-[42px] rounded-xl border border-[#DDD6FE] bg-white px-3 text-xs font-medium text-[#16132B]"
                  >
                    {ASSIGNABLE_STAFF_ROLES.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-4">
                  <p className="text-[11px] text-zinc-500">
                    {ASSIGNABLE_STAFF_ROLES.find((r) => r.id === assignRole)?.description}
                  </p>
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#6D28D9] px-4 py-2 text-xs font-semibold text-white hover:bg-[#5B21B6] disabled:opacity-60"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>Assign Role</span>
                  </button>
                </div>
              </form>
            )}

            {assignError && (
              <div
                role="alert"
                className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
              >
                {assignError}
              </div>
            )}
            {assignSuccess && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
                {assignSuccess}
              </div>
            )}

            <div className="space-y-2.5">
              <div className="flex flex-col gap-2 rounded-2xl border border-[#EDE9FE] bg-[#FAF8FF] p-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-[#16132B]">Programme Root Admin</p>
                  <p className="text-xs text-zinc-600">thiyagarajanpraveen@gmail.com</p>
                </div>
                <span className="inline-flex items-center rounded-lg bg-[#EDE9FE] px-2.5 py-1 text-[11px] font-semibold text-[#5B21B6]">
                  Permanent System Admin · All Roles
                </span>
              </div>

              {workspace.roleAssignments.length === 0 ? (
                <p className="rounded-2xl bg-[#FAF8FF] px-4 py-3 text-xs text-zinc-500">
                  No additional staff emails assigned yet. Add a Chief Facilitator, Mentor,
                  Operations, Finance, or CEO email above.
                </p>
              ) : (
                workspace.roleAssignments.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex flex-col gap-3 rounded-2xl border border-[#F1ECFA] bg-[#FAF8FF] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-[#16132B]">{entry.assignedName}</p>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                            entry.status === 'active'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-zinc-200 text-zinc-600'
                          }`}
                        >
                          {entry.status === 'active' ? 'Active' : 'Revoked'}
                        </span>
                      </div>
                      <p className="truncate text-xs text-zinc-600">{entry.email}</p>
                    </div>

                    {onUpdateRoleAssignment && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <select
                          aria-label={`Role for ${entry.email}`}
                          value={entry.role}
                          disabled={isBusy}
                          onChange={(e) =>
                            onUpdateRoleAssignment(entry.id, {
                              role: e.target.value as Exclude<ActiveWorkspaceRole, 'founder'>,
                            })
                          }
                          className="min-h-[36px] rounded-xl border border-[#DDD6FE] bg-white px-2.5 text-xs font-medium text-[#16132B]"
                        >
                          {ASSIGNABLE_STAFF_ROLES.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            onUpdateRoleAssignment(entry.id, {
                              status: entry.status === 'active' ? 'revoked' : 'active',
                            })
                          }
                          className={`min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-semibold ${
                            entry.status === 'active'
                              ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                              : 'border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          }`}
                        >
                          {entry.status === 'active' ? 'Revoke' : 'Reactivate'}
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-3">
              <div className="flex items-center gap-2">
                <FileCheck2 className="h-4 w-4 text-[#5B21B6]" />
                <h2 className="text-base font-semibold text-zinc-900">
                  Configured 6-Stage Venture Rules
                </h2>
              </div>
              <div className="space-y-2.5">
                {VENTURE_STAGES.map((st) => (
                  <div key={st.id} className="rounded-2xl bg-[#FAF8FF] p-3.5">
                    <p className="text-sm font-semibold text-zinc-900">
                      Stage {st.index}: {st.name}
                    </p>
                    <p className="mt-0.5 text-xs text-zinc-600">{st.summary}</p>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-3">
              <h2 className="text-base font-semibold text-zinc-900">Founder Quest XP Ladder</h2>
              <div className="space-y-2.5">
                {FOUNDER_QUEST_LEVELS.map((lvl) => (
                  <div key={lvl.index} className="rounded-2xl bg-[#FAF8FF] p-3.5">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold text-zinc-900">
                        Level {lvl.index}: {lvl.name}
                      </p>
                      <span className="font-mono text-xs text-[#5B21B6]">{lvl.minXp}+ XP</span>
                    </div>
                    <p className="mt-0.5 text-xs text-zinc-600">{lvl.focus}</p>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
