import {
  BellRing,
  Building2,
  Check,
  CheckCircle2,
  Circle,
  Download,
  FileText,
  Flame,
  FolderLock,
  LogOut,
  MessageSquare,
  Plus,
  Presentation,
  Shield,
  SquarePen,
  UserCircle2,
  Users,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { buildApiUrl, parseApiJson } from '../lib/apiClient';
import {
  computeAttendanceStats,
  computeInactiveVentures,
  formatCurrencyInr,
  getAllPortfolioVentures,
} from '../lib/exportUtils';
import {
  ASSIGNABLE_STAFF_ROLES,
  getRoleDefinition,
  isPrimaryAdminEmail,
  type CanonicalFourRole,
} from '../lib/roleDirectory';
import type {
  AIReportResponse,
  Conversation,
  HandoffDirective,
  RoleAssignment,
  Venture,
  VentureStageIndex,
  WorkspaceState,
} from '../types/ventureos';
import { CampusXLogo } from './CampusXLogo';
import { PWAInstallButton } from './PWAControls';

interface WorkspaceDrawerProps {
  open: boolean;
  onClose: () => void;
  role: CanonicalFourRole;
  activeConversationId: string;
  workspace: WorkspaceState;
  userEmail: string | null;
  userDisplayName: string;
  selectedVentureId: string | null;
  onSelectVenture: (ventureId: string | null) => void;
  onSelectConversation: (conversationId: string) => void;
  onNewChat: () => Promise<void>;
  onCreateVenture: (input: {
    name: string;
    tagline: string;
    industry: string;
    problemStatement: string;
    stageIndex: VentureStageIndex;
  }) => Promise<void>;
  onToggleMilestone: (milestoneId: string) => Promise<void>;
  onToggleTask: (taskId: string) => Promise<void>;
  onRequestStageReview: () => Promise<void>;
  onReviewStageGate: (decision: 'approved' | 'rejected', ventureId?: string) => Promise<void>;
  onReviewEvidence: (evidenceId: string, status: 'verified' | 'needs_revision') => Promise<void>;
  onReviewFinancial: (
    kind: 'expense' | 'invoice',
    itemId: string,
    decision: 'approved' | 'rejected'
  ) => Promise<void>;
  onPublishReport: (reportId: string) => Promise<void>;
  onSaveGeneratedReport: (rep: AIReportResponse, ventureId?: string) => Promise<void>;
  onUpsertRoleAssignment: (input: {
    email: string;
    assignedName: string;
    role: Exclude<CanonicalFourRole, 'founder'>;
  }) => Promise<void>;
  onUpdateRoleAssignment: (
    assignmentId: string,
    updates: { role?: Exclude<CanonicalFourRole, 'founder'>; status?: 'active' | 'revoked' }
  ) => Promise<void>;
  onUpdateHandoffStatus: (directiveId: string, status: 'acknowledged' | 'done') => Promise<void>;
  onSaveProgrammeSettings: (input: {
    ventureCentreName: string;
    cohortName: string;
  }) => Promise<void>;
  onExportCsv: () => void;
  onExportExecutiveBrief: () => void;
  getIdToken: () => Promise<string | null>;
  onSignOut: () => Promise<void>;
  isBusy: boolean;
  isSuperAdmin?: boolean;
  onOpenSuperAdminConsole?: () => void;
  onOpenPitchDeck?: () => void;
  onOpenCompanyVault?: (initialTab?: 'documents' | 'identity' | 'team') => void;
  onOpenStreakModal?: () => void;
}

function isSameCalendarDay(iso: string): boolean {
  const date = new Date(iso);
  const now = new Date();
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

export const WorkspaceDrawer: React.FC<WorkspaceDrawerProps> = ({
  open,
  onClose,
  role,
  activeConversationId,
  workspace,
  userEmail,
  userDisplayName,
  selectedVentureId,
  onSelectVenture,
  onSelectConversation,
  onNewChat,
  onCreateVenture,
  onToggleMilestone,
  onToggleTask,
  onRequestStageReview,
  onReviewStageGate,
  onReviewEvidence,
  onReviewFinancial,
  onPublishReport,
  onSaveGeneratedReport,
  onUpsertRoleAssignment,
  onUpdateRoleAssignment,
  onUpdateHandoffStatus,
  onSaveProgrammeSettings,
  onExportCsv,
  onExportExecutiveBrief,
  getIdToken,
  onSignOut,
  isBusy,
  isSuperAdmin,
  onOpenSuperAdminConsole,
  onOpenPitchDeck,
  onOpenCompanyVault,
  onOpenStreakModal,
}) => {
  const roleDef = getRoleDefinition(role);
  const canManageTeam = Boolean(isSuperAdmin || isPrimaryAdminEmail(userEmail));
  const currencySymbol = workspace.programmeSettings?.currencySymbol || '₹';

  const [showTeamSection, setShowTeamSection] = useState(false);
  const [assignEmail, setAssignEmail] = useState('');
  const [assignName, setAssignName] = useState('');
  const [assignRole, setAssignRole] = useState<Exclude<CanonicalFourRole, 'founder'>>('facilitator');
  const [assignFeedback, setAssignFeedback] = useState<string | null>(null);

  const [centreNameInput, setCentreNameInput] = useState(
    workspace.programmeSettings?.ventureCentreName || 'GIEC Venture Centre'
  );
  const [cohortNameInput, setCohortNameInput] = useState(
    workspace.programmeSettings?.cohortName || 'CampusX Builder Cohort'
  );
  const [settingsFeedback, setSettingsFeedback] = useState<string | null>(null);

  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [reportFeedback, setReportFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (workspace.programmeSettings) {
      setCentreNameInput(workspace.programmeSettings.ventureCentreName);
      setCohortNameInput(workspace.programmeSettings.cohortName);
    }
  }, [workspace.programmeSettings]);

  const portfolioVentures = useMemo(() => getAllPortfolioVentures(workspace), [workspace]);

  const activeFounderVenture =
    workspace.ventures.find((v) => v.id === selectedVentureId) ?? workspace.activeVenture;

  const focusedPortfolioVenture =
    portfolioVentures.find((v) => v.id === selectedVentureId) ?? portfolioVentures[0] ?? null;

  const roleConversations = useMemo(() => {
    return workspace.conversations
      .filter((c: Conversation) => {
        if (role === 'founder') return c.role === 'founder';
        if (role === 'facilitator') return c.role === 'facilitator' || c.role === 'mentor';
        if (role === 'operations') return c.role === 'operations' || c.role === 'finance';
        return c.role === 'ceo' || c.role === 'admin';
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [workspace.conversations, role]);

  const todayConversations = useMemo(
    () => roleConversations.filter((c) => isSameCalendarDay(c.updatedAt)),
    [roleConversations]
  );
  const earlierConversations = useMemo(
    () => roleConversations.filter((c) => !isSameCalendarDay(c.updatedAt)),
    [roleConversations]
  );

  const incomingDirectives = useMemo(() => {
    return workspace.handoffDirectives.filter((d: HandoffDirective) => {
      if (d.status === 'done') return false;
      if (d.targetRole !== role) return false;
      if (
        role === 'founder' &&
        d.ventureId &&
        activeFounderVenture &&
        d.ventureId !== activeFounderVenture.id
      ) {
        return false;
      }
      return true;
    });
  }, [workspace.handoffDirectives, role, activeFounderVenture]);

  const pendingStageGates = useMemo(
    () => portfolioVentures.filter((v) => v.stageGateStatus === 'pending_review'),
    [portfolioVentures]
  );

  const pendingEvidence = useMemo(
    () => workspace.evidence.filter((e) => e.verificationStatus === 'pending_verification'),
    [workspace.evidence]
  );

  const pendingFinancials = useMemo(
    () => [
      ...workspace.expenses
        .filter((e) => e.approvalStatus === 'pending_human_approval')
        .map((e) => ({ ...e, kind: 'expense' as const })),
      ...workspace.invoices
        .filter((i) => i.approvalStatus === 'pending_human_approval')
        .map((i) => ({ ...i, kind: 'invoice' as const })),
    ],
    [workspace.expenses, workspace.invoices]
  );

  const inactiveVenturesCount = useMemo(
    () => computeInactiveVentures(workspace, 7).length,
    [workspace]
  );

  const attendanceStats = useMemo(
    () => computeAttendanceStats(workspace.attendanceRecords),
    [workspace.attendanceRecords]
  );

  const totalSpendCents = useMemo(
    () =>
      [...workspace.expenses, ...workspace.invoices]
        .filter((item) => item.approvalStatus !== 'rejected')
        .reduce((sum, item) => sum + (item.amountCents || 0), 0),
    [workspace.expenses, workspace.invoices]
  );



  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAssignFeedback(null);
    if (!assignEmail.trim() || !assignName.trim()) {
      setAssignFeedback('Enter both name and Google email.');
      return;
    }
    try {
      await onUpsertRoleAssignment({
        email: assignEmail.trim(),
        assignedName: assignName.trim(),
        role: assignRole,
      });
      setAssignEmail('');
      setAssignName('');
      setAssignFeedback('Role saved.');
    } catch (err) {
      setAssignFeedback(err instanceof Error ? err.message : 'Unable to save assignment.');
    }
  };

  const handleSettingsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsFeedback(null);
    if (!centreNameInput.trim() || !cohortNameInput.trim()) {
      setSettingsFeedback('Enter both Centre name and Cohort name.');
      return;
    }
    try {
      await onSaveProgrammeSettings({
        ventureCentreName: centreNameInput.trim(),
        cohortName: cohortNameInput.trim(),
      });
      setSettingsFeedback('Settings updated.');
    } catch (err) {
      setSettingsFeedback(err instanceof Error ? err.message : 'Could not update settings.');
    }
  };

  const handleGenerateReport = async (venture: Venture) => {
    setIsGeneratingReport(true);
    setReportFeedback(null);
    try {
      const token = await getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const resp = await fetch(buildApiUrl('/api/ai/report'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          venture,
          milestones: workspace.milestones.filter((m) => m.ventureId === venture.id),
          activities: workspace.activities.filter((a) => a.ventureId === venture.id).slice(0, 12),
          evidence: workspace.evidence.filter((e) => e.ventureId === venture.id),
          expenses: workspace.expenses.filter((e) => e.ventureId === venture.id),
          invoices: workspace.invoices.filter((i) => i.ventureId === venture.id),
          tasks: workspace.tasks.filter((t) => t.ventureId === venture.id),
          checkInsCount: workspace.checkIns.filter((c) => c.ventureId === venture.id).length,
        }),
      });
      const data = await parseApiJson<AIReportResponse & { error?: string }>(
        resp,
        'Could not compile report.'
      );
      if (!resp.ok || !data.title) {
        throw new Error(data.error || 'Could not compile report.');
      }
      await onSaveGeneratedReport(data, venture.id);
      setReportFeedback(`Report compiled for ${venture.name}.`);
    } catch (err) {
      setReportFeedback(err instanceof Error ? err.message : 'Report generation failed.');
    } finally {
      setIsGeneratingReport(false);
    }
  };

  const renderThreadButton = (conv: Conversation) => {
    const active = conv.conversationId === activeConversationId;
    return (
      <button
        key={conv.conversationId}
        type="button"
        onClick={() => {
          onSelectConversation(conv.conversationId);
          onClose();
        }}
        className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
          active
            ? 'bg-[#EDE9FE] font-semibold text-[#4C1D95]'
            : 'text-[#2D2847] hover:bg-[#FAF8FF]'
        }`}
      >
        <MessageSquare className="h-3.5 w-3.5 shrink-0 opacity-70" />
        <span className="truncate">{conv.title || 'New conversation'}</span>
      </button>
    );
  };

  if (!open) return null;

  const centreName = workspace.programmeSettings?.ventureCentreName || 'GIEC Venture Centre';

  return (
    <div className="fixed inset-0 z-50 flex">
      <div
        className="fixed inset-0 bg-[#16132B]/30 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside className="relative z-10 flex h-full w-[316px] max-w-[88vw] flex-col border-r border-[#EAE4F7] bg-white">
        {/* Drawer Header */}
        <div className="flex h-14 items-center justify-between border-b border-[#F1ECFA] px-4">
          <CampusXLogo compact />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sidebar"
            className="flex h-9 w-9 items-center justify-center rounded-xl text-[#6B6687] hover:bg-[#F5F2FF] hover:text-[#16132B]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
          {/* New Chat Trigger */}
          <button
            type="button"
            disabled={isBusy}
            onClick={async () => {
              await onNewChat();
              onClose();
            }}
            className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-[#6D28D9] px-3.5 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#5B21B6] disabled:opacity-60"
          >
            <SquarePen className="h-4 w-4" />
            <span>New Chat</span>
          </button>

          {isSuperAdmin && onOpenSuperAdminConsole && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSuperAdminConsole();
              }}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-[#DDD6FE] bg-[#F5F2FF] px-3.5 py-2.5 text-xs font-bold text-[#5B21B6] transition-colors hover:bg-[#EDE9FE]"
            >
              <Shield className="h-4 w-4 text-[#6D28D9]" />
              <span>Super Admin Console</span>
            </button>
          )}

          {/* Startup Profile, Vault, Pitch Deck & Streak Quick Access */}
          {(onOpenCompanyVault || onOpenPitchDeck || onOpenStreakModal) && (
            <section className="space-y-1.5 border-t border-[#F1ECFA] pt-4">
              <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[#8B84A8]">
                Startup Workspace
              </p>
              {onOpenCompanyVault && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCompanyVault('identity');
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-[#16132B] hover:bg-[#FAF8FF] transition-colors"
                >
                  <UserCircle2 className="h-4 w-4 shrink-0 text-[#6D28D9]" />
                  <span className="truncate">Startup Profile &amp; Socials</span>
                </button>
              )}
              {onOpenCompanyVault && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCompanyVault('team');
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-[#16132B] hover:bg-[#FAF8FF] transition-colors"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Users className="h-4 w-4 shrink-0 text-[#6D28D9]" />
                    <span className="truncate">Startup Team Members</span>
                  </span>
                  <span className="rounded bg-[#EDE9FE] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#5B21B6]">
                    {
                      workspace.memberships.filter(
                        (m) => m.ventureId === (selectedVentureId ?? workspace.activeVenture?.id)
                      ).length
                    }
                  </span>
                </button>
              )}
              {onOpenCompanyVault && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenCompanyVault('documents');
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-[#16132B] hover:bg-[#FAF8FF] transition-colors"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <FolderLock className="h-4 w-4 shrink-0 text-[#6D28D9]" />
                    <span className="truncate">Company Document Vault</span>
                  </span>
                  <span className="rounded bg-[#EDE9FE] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#5B21B6]">
                    {workspace.companyDocuments.length}
                  </span>
                </button>
              )}
              {onOpenPitchDeck && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPitchDeck();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-[#16132B] hover:bg-[#FAF8FF] transition-colors"
                >
                  <Presentation className="h-4 w-4 shrink-0 text-[#6D28D9]" />
                  <span className="truncate">Pitch Deck Maker</span>
                </button>
              )}
              {onOpenStreakModal && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenStreakModal();
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs font-medium text-[#16132B] hover:bg-[#FAF8FF] transition-colors"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Flame className="h-4 w-4 shrink-0 text-amber-500" />
                    <span className="truncate">Builder Streak &amp; Share</span>
                  </span>
                  <span className="rounded bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-800">
                    {workspace.founder?.streakDays ?? 0}d
                  </span>
                </button>
              )}
            </section>
          )}

          {/* Recent Chats History (ChatGPT Style) */}
          {roleConversations.length > 0 && (
            <section className="space-y-2">
              {todayConversations.length > 0 && (
                <div className="space-y-1">
                  <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[#8B84A8]">
                    Today
                  </p>
                  {todayConversations.slice(0, 8).map(renderThreadButton)}
                </div>
              )}
              {earlierConversations.length > 0 && (
                <div className="space-y-1 pt-1">
                  <p className="px-1 text-[10px] font-semibold uppercase tracking-wider text-[#8B84A8]">
                    Earlier
                  </p>
                  {earlierConversations.slice(0, 8).map(renderThreadButton)}
                </div>
              )}
            </section>
          )}

          {/* Active Role Summary */}
          <div className="rounded-2xl border border-[#EFEAFF] bg-[#FAF8FF] p-3.5">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#6D28D9]">
              {roleDef.actionVerb}
            </p>
            <p className="mt-0.5 text-sm font-bold text-[#16132B]">{roleDef.title}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-[#6B6687]">{roleDef.dataScope}</p>
          </div>

          {/* Incoming Directives Queue */}
          {incomingDirectives.length > 0 && (
            <section className="space-y-2 border-t border-[#F1ECFA] pt-4">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#5B21B6]">
                <BellRing className="h-3.5 w-3.5" />
                <span>Follow-ups ({incomingDirectives.length})</span>
              </div>
              <div className="space-y-2">
                {incomingDirectives.slice(0, 3).map((dir) => (
                  <div
                    key={dir.id}
                    className="rounded-xl border border-[#EAE4F7] bg-[#FAF8FF] p-2.5 space-y-2"
                  >
                    <p className="text-xs font-semibold text-[#16132B]">{dir.title}</p>
                    <p className="text-[11px] text-[#6B6687] line-clamp-2">{dir.detail}</p>
                    <div className="flex gap-1.5">
                      {dir.status === 'open' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onUpdateHandoffStatus(dir.id, 'acknowledged')}
                          className="flex-1 rounded-lg border border-[#DDD6FE] bg-white py-1 text-[11px] font-semibold text-[#5B21B6]"
                        >
                          Acknowledge
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onUpdateHandoffStatus(dir.id, 'done')}
                        className="flex-1 rounded-lg bg-[#6D28D9] py-1 text-[11px] font-semibold text-white"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Startup / Scope Selector */}
          <section className="space-y-2 border-t border-[#F1ECFA] pt-4">
            <div className="flex items-center justify-between">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6687]">
                {role === 'founder' ? 'Assigned Cohort Startup' : 'Venture Scope'}
              </h2>
            </div>

            {role === 'founder' ? (
              <div className="space-y-1">
                {workspace.ventures.map((v) => {
                  const selected = activeFounderVenture?.id === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        onSelectVenture(v.id);
                        onClose();
                      }}
                      className={`w-full rounded-xl px-3 py-2 text-left transition-colors ${
                        selected
                          ? 'bg-[#EDE9FE] text-[#4C1D95]'
                          : 'text-[#16132B] hover:bg-[#FAF8FF]'
                      }`}
                    >
                      <p className="truncate text-xs font-semibold">{v.name}</p>
                      <p className="truncate text-[11px] text-[#6B6687]">{v.stageName}</p>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    onSelectVenture(null);
                    onClose();
                  }}
                  className={`w-full rounded-xl px-3 py-2 text-left transition-colors ${
                    selectedVentureId === null
                      ? 'bg-[#EDE9FE] text-[#4C1D95]'
                      : 'text-[#16132B] hover:bg-[#FAF8FF]'
                  }`}
                >
                  <p className="truncate text-xs font-semibold">All Ventures · {centreName}</p>
                  <p className="font-mono text-[11px] text-[#6B6687]">
                    {portfolioVentures.length} authorised startup
                    {portfolioVentures.length === 1 ? '' : 's'}
                  </p>
                </button>
                {portfolioVentures.map((v) => {
                  const selected = selectedVentureId === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => {
                        onSelectVenture(v.id);
                        onClose();
                      }}
                      className={`w-full rounded-xl px-3 py-2 text-left transition-colors ${
                        selected
                          ? 'bg-[#EDE9FE] text-[#4C1D95]'
                          : 'text-[#16132B] hover:bg-[#FAF8FF]'
                      }`}
                    >
                      <p className="truncate text-xs font-semibold">{v.name}</p>
                      <p className="truncate text-[11px] text-[#6B6687]">
                        {v.founderName || 'Founder'} · {v.stageName}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Role-Specific Compact Queue */}
          {role === 'founder' && activeFounderVenture && (
            <section className="space-y-3 border-t border-[#F1ECFA] pt-4">
              <div className="flex items-center justify-between">
                <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6687]">
                  Stage & Tasks
                </h2>
                <span className="font-mono text-[11px] text-[#6D28D9]">
                  Stage {activeFounderVenture.stageIndex}/6
                </span>
              </div>

              <div className="space-y-1.5">
                {workspace.milestones
                  .filter(
                    (m) =>
                      m.ventureId === activeFounderVenture.id &&
                      m.stageIndex === activeFounderVenture.stageIndex
                  )
                  .slice(0, 4)
                  .map((ms) => (
                    <button
                      key={ms.id}
                      type="button"
                      disabled={isBusy}
                      onClick={() => onToggleMilestone(ms.id)}
                      className="flex w-full items-start gap-2 rounded-xl px-2 py-1.5 text-left text-xs hover:bg-[#FAF8FF]"
                    >
                      {ms.status === 'completed' ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      ) : (
                        <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8B84A8]" />
                      )}
                      <span
                        className={
                          ms.status === 'completed'
                            ? 'line-through text-[#8B84A8]'
                            : 'text-[#16132B]'
                        }
                      >
                        {ms.title}
                      </span>
                    </button>
                  ))}
              </div>

              {workspace.tasks.filter(
                (t) => t.ventureId === activeFounderVenture.id && t.status !== 'reverted'
              ).length > 0 && (
                <div className="space-y-1 pt-1">
                  <p className="text-[11px] font-medium text-[#6B6687]">Open Tasks</p>
                  {workspace.tasks
                    .filter(
                      (t) => t.ventureId === activeFounderVenture.id && t.status !== 'reverted'
                    )
                    .slice(0, 5)
                    .map((task) => (
                      <button
                        key={task.id}
                        type="button"
                        disabled={isBusy}
                        onClick={() => onToggleTask(task.id)}
                        className="flex w-full items-start gap-2 rounded-xl px-2 py-1.5 text-left text-xs hover:bg-[#FAF8FF]"
                      >
                        {task.status === 'done' ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6D28D9]" />
                        ) : (
                          <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8B84A8]" />
                        )}
                        <span
                          className={
                            task.status === 'done'
                              ? 'line-through text-[#8B84A8]'
                              : 'text-[#16132B]'
                          }
                        >
                          {task.title}
                        </span>
                      </button>
                    ))}
                </div>
              )}

              {activeFounderVenture.stageGateStatus === 'active' &&
                activeFounderVenture.stageIndex < 6 && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={onRequestStageReview}
                    className="w-full rounded-xl border border-[#DDD6FE] bg-[#FAF8FF] px-3 py-2 text-xs font-semibold text-[#5B21B6] hover:bg-[#EDE9FE] disabled:opacity-60"
                  >
                    Request stage review
                  </button>
                )}
              {activeFounderVenture.stageGateStatus === 'pending_review' && (
                <p className="text-[11px] font-medium text-amber-700">
                  Stage transition pending Facilitator / GIEC CEO review.
                </p>
              )}
            </section>
          )}

          {role === 'facilitator' && (
            <section className="space-y-3 border-t border-[#F1ECFA] pt-4">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6687]">
                Review Queue
              </h2>

              {pendingStageGates.length === 0 && pendingEvidence.length === 0 ? (
                <p className="text-xs text-[#6B6687]">No pending stage gates or evidence items.</p>
              ) : (
                <div className="space-y-2.5">
                  {pendingStageGates.map((v) => (
                    <div
                      key={v.id}
                      className="rounded-xl border border-[#EAE4F7] bg-[#FAF8FF] p-3 space-y-2"
                    >
                      <p className="text-xs font-semibold text-[#16132B]">
                        Stage gate · {v.name}
                      </p>
                      <p className="text-[11px] text-[#6B6687]">Currently {v.stageName}</p>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onReviewStageGate('approved', v.id)}
                          className="flex-1 rounded-lg bg-[#6D28D9] py-1.5 text-[11px] font-semibold text-white hover:bg-[#5B21B6]"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onReviewStageGate('rejected', v.id)}
                          className="flex-1 rounded-lg border border-[#EAE4F7] bg-white py-1.5 text-[11px] font-medium text-[#524C6B]"
                        >
                          Return
                        </button>
                      </div>
                    </div>
                  ))}

                  {pendingEvidence.slice(0, 4).map((ev) => (
                    <div
                      key={ev.id}
                      className="rounded-xl border border-[#EAE4F7] bg-white p-3 space-y-2"
                    >
                      <p className="text-xs font-semibold text-[#16132B]">{ev.title}</p>
                      {ev.summary && (
                        <p className="text-[11px] text-[#6B6687] line-clamp-2">{ev.summary}</p>
                      )}
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onReviewEvidence(ev.id, 'verified')}
                          className="flex-1 rounded-lg bg-emerald-600 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          Verify
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onReviewEvidence(ev.id, 'needs_revision')}
                          className="flex-1 rounded-lg border border-[#EAE4F7] bg-white py-1.5 text-[11px] font-medium text-[#524C6B]"
                        >
                          Revise
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {role === 'operations' && (
            <section className="space-y-3 border-t border-[#F1ECFA] pt-4">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6687]">
                Operations & Expenditure
              </h2>

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-[#EAE4F7] bg-[#FAF8FF] p-2.5">
                  <p className="text-[10px] text-[#6B6687]">Attendance</p>
                  <p className="font-mono text-sm font-bold text-[#16132B]">
                    {attendanceStats.ratePct === null ? '—' : `${attendanceStats.ratePct}%`}
                  </p>
                </div>
                <div className="rounded-xl border border-[#EAE4F7] bg-[#FAF8FF] p-2.5">
                  <p className="text-[10px] text-[#6B6687]">Total Spend</p>
                  <p className="font-mono text-sm font-bold text-[#16132B]">
                    {formatCurrencyInr(totalSpendCents, currencySymbol)}
                  </p>
                </div>
              </div>

              {pendingFinancials.length === 0 ? (
                <p className="text-xs text-[#6B6687]">No unreviewed bills or expenses.</p>
              ) : (
                <div className="space-y-2">
                  {pendingFinancials.slice(0, 4).map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-[#EAE4F7] bg-white p-3 space-y-2"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="truncate text-xs font-semibold text-[#16132B]">
                          {item.title}
                        </p>
                        <span className="font-mono text-xs font-semibold text-[#5B21B6] shrink-0">
                          {formatCurrencyInr(item.amountCents, currencySymbol)}
                        </span>
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onReviewFinancial(item.kind, item.id, 'approved')}
                          className="flex-1 rounded-lg bg-[#6D28D9] py-1.5 text-[11px] font-semibold text-white hover:bg-[#5B21B6]"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onReviewFinancial(item.kind, item.id, 'rejected')}
                          className="flex-1 rounded-lg border border-[#EAE4F7] bg-white py-1.5 text-[11px] font-medium text-[#524C6B]"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={onExportCsv}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#DDD6FE] bg-white px-3 py-2 text-xs font-semibold text-[#5B21B6] hover:bg-[#FAF8FF]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Export Operations CSV</span>
                </button>

                {focusedPortfolioVenture && (
                  <button
                    type="button"
                    disabled={isGeneratingReport || isBusy}
                    onClick={() => handleGenerateReport(focusedPortfolioVenture)}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#DDD6FE] bg-[#FAF8FF] px-3 py-2 text-xs font-semibold text-[#5B21B6] hover:bg-[#EDE9FE] disabled:opacity-60"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    <span>
                      {isGeneratingReport
                        ? 'Compiling report...'
                        : `Prepare report · ${focusedPortfolioVenture.name}`}
                    </span>
                  </button>
                )}
              </div>
              {reportFeedback && <p className="text-[11px] text-[#5B21B6]">{reportFeedback}</p>}
            </section>
          )}

          {role === 'ceo' && (
            <section className="space-y-3 border-t border-[#F1ECFA] pt-4">
              <h2 className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6687]">
                {centreName} Snapshot
              </h2>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl border border-[#EAE4F7] bg-[#FAF8FF] p-2.5">
                  <p className="text-[10px] text-[#6B6687]">Startups</p>
                  <p className="font-mono text-base font-bold text-[#16132B]">
                    {portfolioVentures.length}
                  </p>
                </div>
                <div className="rounded-xl border border-[#EAE4F7] bg-[#FAF8FF] p-2.5">
                  <p className="text-[10px] text-[#6B6687]">Inactive &gt;7d</p>
                  <p className="font-mono text-base font-bold text-amber-700">
                    {inactiveVenturesCount}
                  </p>
                </div>
                <div className="rounded-xl border border-[#EAE4F7] bg-[#FAF8FF] p-2.5">
                  <p className="text-[10px] text-[#6B6687]">Attendance</p>
                  <p className="font-mono text-base font-bold text-[#16132B]">
                    {attendanceStats.ratePct === null ? '—' : `${attendanceStats.ratePct}%`}
                  </p>
                </div>
                <div className="rounded-xl border border-[#EAE4F7] bg-[#FAF8FF] p-2.5">
                  <p className="text-[10px] text-[#6B6687]">Expenditure</p>
                  <p className="font-mono text-sm font-bold text-[#16132B]">
                    {formatCurrencyInr(totalSpendCents, currencySymbol)}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onExportExecutiveBrief}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#DDD6FE] bg-[#FAF8FF] px-3 py-2 text-xs font-semibold text-[#5B21B6] hover:bg-[#EDE9FE]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export Executive Brief</span>
              </button>

              {pendingStageGates.map((v) => (
                <div
                  key={v.id}
                  className="rounded-xl border border-[#EAE4F7] bg-white p-3 space-y-2"
                >
                  <p className="text-xs font-semibold text-[#16132B]">
                    Stage sign-off · {v.name}
                  </p>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onReviewStageGate('approved', v.id)}
                      className="flex-1 rounded-lg bg-[#6D28D9] py-1.5 text-[11px] font-semibold text-white"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onReviewStageGate('rejected', v.id)}
                      className="flex-1 rounded-lg border border-[#EAE4F7] bg-white py-1.5 text-[11px] font-medium text-[#524C6B]"
                    >
                      Return
                    </button>
                  </div>
                </div>
              ))}

              {workspace.reports.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[11px] font-medium text-[#6B6687]">Reports</p>
                  {workspace.reports.slice(0, 3).map((rep) => (
                    <div
                      key={rep.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#EAE4F7] bg-white px-3 py-2"
                    >
                      <span className="truncate text-xs font-medium text-[#16132B]">
                        {rep.title}
                      </span>
                      {rep.approvalStatus !== 'published' ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onPublishReport(rep.id)}
                          className="shrink-0 text-[11px] font-semibold text-[#6D28D9]"
                        >
                          Publish
                        </button>
                      ) : (
                        <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Primary Admin Centre Settings & Team Access Directory */}
          {canManageTeam && (
            <section className="border-t border-[#F1ECFA] pt-4 space-y-2.5">
              <button
                type="button"
                onClick={() => setShowTeamSection((s) => !s)}
                className="flex w-full items-center justify-between text-left"
              >
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#6D28D9]">
                  <Shield className="h-3.5 w-3.5" />
                  <span>Centre & Team Access</span>
                </span>
                <span className="font-mono text-[11px] text-[#6B6687]">
                  {workspace.roleAssignments.filter((r) => r.status === 'active').length}
                </span>
              </button>

              {showTeamSection && (
                <div className="space-y-3">
                  {/* Venture Centre & Cohort Settings */}
                  <form
                    onSubmit={handleSettingsSubmit}
                    className="space-y-2 rounded-2xl border border-[#EAE4F7] bg-[#FAF8FF] p-3"
                  >
                    <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#4C1D95]">
                      <Building2 className="h-3.5 w-3.5" />
                      <span>Venture Centre Settings</span>
                    </p>
                    <input
                      type="text"
                      value={centreNameInput}
                      onChange={(e) => setCentreNameInput(e.target.value)}
                      placeholder="Venture Centre name"
                      className="w-full rounded-lg border border-[#EAE4F7] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#6D28D9]"
                    />
                    <input
                      type="text"
                      value={cohortNameInput}
                      onChange={(e) => setCohortNameInput(e.target.value)}
                      placeholder="Active cohort name"
                      className="w-full rounded-lg border border-[#EAE4F7] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#6D28D9]"
                    />
                    <button
                      type="submit"
                      disabled={isBusy}
                      className="w-full rounded-lg border border-[#DDD6FE] bg-white py-1.5 text-xs font-semibold text-[#5B21B6] hover:bg-[#EDE9FE] disabled:opacity-60"
                    >
                      Save Centre settings
                    </button>
                    {settingsFeedback && (
                      <p className="text-[11px] text-[#5B21B6]">{settingsFeedback}</p>
                    )}
                  </form>

                  {/* Staff Role Assignment */}
                  <form
                    onSubmit={handleAssignSubmit}
                    className="space-y-2 rounded-2xl border border-[#EAE4F7] bg-[#FAF8FF] p-3"
                  >
                    <p className="text-[11px] font-semibold text-[#4C1D95]">Assign Staff Role</p>
                    <input
                      type="text"
                      value={assignName}
                      onChange={(e) => setAssignName(e.target.value)}
                      placeholder="Full name"
                      className="w-full rounded-lg border border-[#EAE4F7] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#6D28D9]"
                    />
                    <input
                      type="email"
                      value={assignEmail}
                      onChange={(e) => setAssignEmail(e.target.value)}
                      placeholder="Google email"
                      className="w-full rounded-lg border border-[#EAE4F7] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#6D28D9]"
                    />
                    <select
                      value={assignRole}
                      onChange={(e) =>
                        setAssignRole(e.target.value as Exclude<CanonicalFourRole, 'founder'>)
                      }
                      className="w-full rounded-lg border border-[#EAE4F7] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#6D28D9]"
                    >
                      {ASSIGNABLE_STAFF_ROLES.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      disabled={isBusy}
                      className="w-full rounded-lg bg-[#6D28D9] py-1.5 text-xs font-semibold text-white hover:bg-[#5B21B6] disabled:opacity-60"
                    >
                      Assign role
                    </button>
                    {assignFeedback && (
                      <p className="text-[11px] text-[#5B21B6]">{assignFeedback}</p>
                    )}
                  </form>

                  <div className="space-y-1.5">
                    {workspace.roleAssignments.map((item: RoleAssignment) => (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[#EAE4F7] bg-white px-2.5 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[#16132B]">
                            {item.assignedName}
                          </p>
                          <p className="truncate text-[10px] text-[#6B6687]">
                            {item.email} · {getRoleDefinition(item.role).title}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            onUpdateRoleAssignment(item.id, {
                              status: item.status === 'active' ? 'revoked' : 'active',
                            })
                          }
                          className="shrink-0 text-[11px] font-semibold text-[#6D28D9] hover:text-[#4C1D95]"
                        >
                          {item.status === 'active' ? 'Revoke' : 'Restore'}
                        </button>
                      </div>
                    ))}
                    {workspace.roleAssignments.length === 0 && (
                      <p className="inline-flex items-center gap-1.5 text-[11px] text-[#6B6687]">
                        <Users className="h-3.5 w-3.5" />
                        <span>No staff roles assigned yet.</span>
                      </p>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}
        </div>

        {/* Account Footer */}
        <div className="border-t border-[#F1ECFA] p-4 space-y-2.5">
          <PWAInstallButton />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[#16132B]">{userDisplayName}</p>
              <p className="truncate text-[11px] text-[#6B6687]">{userEmail}</p>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Sign out"
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-[#EAE4F7] px-2.5 text-xs font-medium text-[#524C6B] hover:bg-[#FAF8FF]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
};
