import {
  AlertTriangle,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock,
  Copy,
  DollarSign,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Filter,
  FolderLock,
  Layers,
  Link2,
  MessageSquare,
  Plus,
  Presentation,
  Save,
  Search,
  Shield,
  Sparkles,
  TrendingUp,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  BASELINE_COHORT_STARTUPS,
  RAW_COHORT_CSV,
  parseCohortSpreadsheetCsv,
} from '../lib/cohortBaselineData';
import {
  computeAttendanceStats,
  computeInactiveVentures,
  downloadExecutiveBriefMarkdown,
  downloadOperationsCsv,
  formatCurrencyInr,
  getAllPortfolioVentures,
} from '../lib/exportUtils';
import { buildInviteUrl } from '../lib/appConfig';
import { ASSIGNABLE_STAFF_ROLES, type CanonicalFourRole } from '../lib/roleDirectory';
import type {
  ActiveWorkspaceRole,
  AuditLog,
  CohortImportResult,
  CohortSpreadsheetRow,
  CompanyDocument,
  Evidence,
  Expense,
  Invitation,
  Invoice,
  Milestone,
  RoleAssignment,
  Task,
  UserSessionEventType,
  UserSessionLog,
  Venture,
  VentureMembership,
  VentureStageIndex,
  WorkspaceState,
} from '../types/ventureos';

interface SuperAdminConsoleProps {
  open: boolean;
  onClose: () => void;
  workspace: WorkspaceState;
  userEmail: string | null;
  onReviewStageGate: (decision: 'approved' | 'rejected', ventureId?: string) => Promise<void>;
  onReviewEvidence: (evidenceId: string, status: 'verified' | 'needs_revision') => Promise<void>;
  onReviewFinancial: (
    kind: 'expense' | 'invoice',
    itemId: string,
    decision: 'approved' | 'rejected'
  ) => Promise<void>;
  onToggleTask: (taskId: string) => Promise<void>;
  onToggleMilestone: (milestoneId: string) => Promise<void>;
  onUpsertRoleAssignment: (input: {
    email: string;
    assignedName: string;
    role: Exclude<CanonicalFourRole, 'founder'>;
  }) => Promise<void>;
  onUpdateRoleAssignment: (
    assignmentId: string,
    updates: { role?: Exclude<CanonicalFourRole, 'founder'>; status?: 'active' | 'revoked' }
  ) => Promise<void>;
  onCreateInvitation: (input: {
    role: ActiveWorkspaceRole;
    ventureId?: string | null;
    ventureName?: string | null;
    targetEmail?: string;
    assignedName?: string;
    newStartup?: {
      name: string;
      tagline: string;
      industry: string;
      problemStatement: string;
      stageIndex: VentureStageIndex;
      founderName?: string;
    };
  }) => Promise<string>;
  onImportCohortSpreadsheet: (rows: CohortSpreadsheetRow[]) => Promise<CohortImportResult>;
  onSaveProgrammeSettings: (input: {
    ventureCentreName: string;
    cohortName: string;
  }) => Promise<void>;
  onUpdateVentureDetails?: (ventureId: string, updates: Partial<Venture>) => Promise<void>;
  onCreateStartup?: (input: {
    name: string;
    tagline: string;
    industry: string;
    problemStatement: string;
    stageIndex: VentureStageIndex;
    founderName?: string;
  }) => Promise<Venture | null>;
  onAddTeamMember?: (input: {
    ventureId: string;
    memberName: string;
    memberEmail?: string;
    functionalRole?: string;
    role: 'lead_founder' | 'cofounder' | 'advisor';
  }) => Promise<void>;
  onToggleTeamMemberStatus?: (membershipId: string) => Promise<void>;
  onOpenVenturePitchDeck?: (ventureId: string) => void;
  onOpenVentureVault?: (ventureId: string) => void;
  onExportCsv: () => void;
  onExportExecutiveBrief: () => void;
  activeRole?: CanonicalFourRole;
  onChangeRole?: (role: CanonicalFourRole) => void;
  isBusy: boolean;
}

type SuperAdminTab =
  | 'pulse'
  | 'sessions'
  | 'ventures'
  | 'invites'
  | 'cohort_import'
  | 'conversations'
  | 'team'
  | 'attendance'
  | 'financials'
  | 'settings';

export const SuperAdminConsole: React.FC<SuperAdminConsoleProps> = ({
  open,
  onClose,
  workspace,
  userEmail,
  onReviewStageGate,
  onReviewEvidence,
  onReviewFinancial,
  onToggleTask,
  onToggleMilestone,
  onUpsertRoleAssignment,
  onUpdateRoleAssignment,
  onCreateInvitation,
  onImportCohortSpreadsheet,
  onSaveProgrammeSettings,
  onUpdateVentureDetails,
  onCreateStartup,
  onAddTeamMember,
  onToggleTeamMemberStatus,
  onOpenVenturePitchDeck,
  onOpenVentureVault,
  onExportCsv,
  onExportExecutiveBrief,
  activeRole,
  onChangeRole,
  isBusy,
}) => {
  const [activeTab, setActiveTab] = useState<SuperAdminTab>('pulse');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStageFilter, setSelectedStageFilter] = useState<number | 'all'>('all');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<'all' | 'pending_review' | 'inactive'>('all');
  const [inspectingVentureId, setInspectingVentureId] = useState<string | null>(null);

  // In-place Startup Editing State
  const [editingVentureId, setEditingVentureId] = useState<string | null>(null);
  const [editFormData, setEditFormData] = useState<Partial<Venture>>({});
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [editSuccessMsg, setEditSuccessMsg] = useState<string | null>(null);
  const [editErrorMsg, setEditErrorMsg] = useState<string | null>(null);

  // Quick Create New Startup (All Startups tab)
  const [showNewStartupForm, setShowNewStartupForm] = useState(false);
  const [newStartupName, setNewStartupName] = useState('');
  const [newStartupTagline, setNewStartupTagline] = useState('');
  const [newStartupIndustry, setNewStartupIndustry] = useState('Technology');
  const [newStartupFounderName, setNewStartupFounderName] = useState('');
  const [newStartupStage, setNewStartupStage] = useState<VentureStageIndex>(1);
  const [newStartupError, setNewStartupError] = useState<string | null>(null);
  const [isCreatingStartup, setIsCreatingStartup] = useState(false);

  // Dossier Inline Team Member State
  const [dossierMemberName, setDossierMemberName] = useState('');
  const [dossierMemberEmail, setDossierMemberEmail] = useState('');
  const [dossierMemberFunctionalRole, setDossierMemberFunctionalRole] = useState('');
  const [dossierMemberRole, setDossierMemberRole] = useState<'lead_founder' | 'cofounder' | 'advisor'>('cofounder');
  const [dossierTeamFeedback, setDossierTeamFeedback] = useState<string | null>(null);
  const [dossierTeamError, setDossierTeamError] = useState<string | null>(null);

  // User Sessions Filter State
  const [sessionEventTypeFilter, setSessionEventTypeFilter] = useState<'all' | UserSessionEventType>('all');
  const [sessionSearch, setSessionSearch] = useState('');

  // Magic Invite Generator State
  const [inviteRole, setInviteRole] = useState<ActiveWorkspaceRole>('founder');
  const [inviteVentureId, setInviteVentureId] = useState<string>('__founder_creates__');
  const [inviteNewStartupName, setInviteNewStartupName] = useState('');
  const [inviteNewStartupIndustry, setInviteNewStartupIndustry] = useState('Technology');
  const [inviteNewStartupStage, setInviteNewStartupStage] = useState<VentureStageIndex>(1);
  const [inviteTargetEmail, setInviteTargetEmail] = useState('');
  const [inviteAssignedName, setInviteAssignedName] = useState('');
  const [generatedInviteUrl, setGeneratedInviteUrl] = useState<string | null>(null);
  const [generatedInviteContext, setGeneratedInviteContext] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Cohort Importer State
  const [csvRawInput, setCsvRawInput] = useState(RAW_COHORT_CSV);
  const [showCsvEditor, setShowCsvEditor] = useState(false);
  const [importResult, setImportResult] = useState<CohortImportResult | null>(null);
  const [importErrorMsg, setImportErrorMsg] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  // New staff form state
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<Exclude<CanonicalFourRole, 'founder'>>('facilitator');
  const [staffFeedback, setStaffFeedback] = useState<string | null>(null);

  // Centre settings state
  const [centreName, setCentreName] = useState(
    workspace.programmeSettings?.ventureCentreName || 'GIEC Venture Centre'
  );
  const [cohortName, setCohortName] = useState(
    workspace.programmeSettings?.cohortName || 'CampusX Builder Cohort'
  );
  const [settingsFeedback, setSettingsFeedback] = useState<string | null>(null);

  const portfolioVentures = useMemo(() => getAllPortfolioVentures(workspace), [workspace]);
  const invitations = useMemo(() => workspace.invitations || [], [workspace.invitations]);
  const sessionLogs = useMemo(() => workspace.sessionLogs || [], [workspace.sessionLogs]);
  const currencySymbol = workspace.programmeSettings?.currencySymbol || '₹';

  useEffect(() => {
    if (
      inviteVentureId === '__create_now__' ||
      inviteVentureId === '__founder_creates__'
    ) {
      return;
    }
    const exists = portfolioVentures.some((v) => v.id === inviteVentureId);
    if (!exists) {
      setInviteVentureId(portfolioVentures[0]?.id ?? '__founder_creates__');
    }
  }, [portfolioVentures, inviteVentureId]);

  // Metrics
  const inactiveVentures = useMemo(() => computeInactiveVentures(workspace, 7), [workspace]);
  const attendanceStats = useMemo(
    () => computeAttendanceStats(workspace.attendanceRecords),
    [workspace.attendanceRecords]
  );

  const totalSpendPaise = useMemo(
    () =>
      [...workspace.expenses, ...workspace.invoices]
        .filter((item) => item.approvalStatus !== 'rejected')
        .reduce((sum, item) => sum + (item.amountCents || 0), 0),
    [workspace.expenses, workspace.invoices]
  );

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

  // Filtered Ventures
  const inactiveVentureIds = useMemo(() => new Set(inactiveVentures.map((v) => v.id)), [inactiveVentures]);
  const pendingEvidenceVentureIds = useMemo(
    () => new Set(pendingEvidence.map((e) => e.ventureId)),
    [pendingEvidence]
  );

  const filteredVentures = useMemo(() => {
    return portfolioVentures.filter((v) => {
      if (selectedStageFilter !== 'all' && v.stageIndex !== selectedStageFilter) {
        return false;
      }
      if (selectedStatusFilter === 'pending_review') {
        const hasPendingGate = v.stageGateStatus === 'pending_review';
        const hasPendingEv = pendingEvidenceVentureIds.has(v.id);
        if (!hasPendingGate && !hasPendingEv) return false;
      }
      if (selectedStatusFilter === 'inactive' && !inactiveVentureIds.has(v.id)) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = v.name.toLowerCase().includes(q);
        const matchesFounder = (v.founderName || '').toLowerCase().includes(q);
        const matchesIndustry = v.industry.toLowerCase().includes(q);
        if (!matchesName && !matchesFounder && !matchesIndustry) return false;
      }
      return true;
    });
  }, [
    portfolioVentures,
    selectedStageFilter,
    selectedStatusFilter,
    searchQuery,
    inactiveVentureIds,
    pendingEvidenceVentureIds,
  ]);

  // Inspecting Venture Detail
  const inspectedVenture: Venture | null = useMemo(() => {
    if (!inspectingVentureId) return null;
    return portfolioVentures.find((v) => v.id === inspectingVentureId) ?? null;
  }, [inspectingVentureId, portfolioVentures]);

  const inspectedTasks: Task[] = useMemo(() => {
    if (!inspectingVentureId) return [];
    return workspace.tasks
      .filter((t) => t.ventureId === inspectingVentureId)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [inspectingVentureId, workspace.tasks]);

  const inspectedMilestones: Milestone[] = useMemo(() => {
    if (!inspectingVentureId) return [];
    return workspace.milestones
      .filter((m) => m.ventureId === inspectingVentureId)
      .sort((a, b) => a.stageIndex - b.stageIndex);
  }, [inspectingVentureId, workspace.milestones]);

  const inspectedEvidence: Evidence[] = useMemo(() => {
    if (!inspectingVentureId) return [];
    return workspace.evidence.filter((e) => e.ventureId === inspectingVentureId);
  }, [inspectingVentureId, workspace.evidence]);

  const inspectedCompanyDocs: CompanyDocument[] = useMemo(() => {
    if (!inspectingVentureId) return [];
    return (workspace.companyDocuments || []).filter((d) => d.ventureId === inspectingVentureId);
  }, [inspectingVentureId, workspace.companyDocuments]);

  const inspectedExpenses: Expense[] = useMemo(() => {
    if (!inspectingVentureId) return [];
    return workspace.expenses.filter((e) => e.ventureId === inspectingVentureId);
  }, [inspectingVentureId, workspace.expenses]);

  const inspectedMembers: VentureMembership[] = useMemo(() => {
    if (!inspectingVentureId) return [];
    return (workspace.memberships || []).filter((m) => m.ventureId === inspectingVentureId);
  }, [inspectingVentureId, workspace.memberships]);

  const handleDossierAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspectingVentureId || !onAddTeamMember || !dossierMemberName.trim()) return;
    setDossierTeamFeedback(null);
    setDossierTeamError(null);
    try {
      await onAddTeamMember({
        ventureId: inspectingVentureId,
        memberName: dossierMemberName.trim(),
        memberEmail: dossierMemberEmail.trim() || undefined,
        functionalRole: dossierMemberFunctionalRole.trim() || undefined,
        role: dossierMemberRole,
      });
      setDossierMemberName('');
      setDossierMemberEmail('');
      setDossierMemberFunctionalRole('');
      setDossierMemberRole('cofounder');
      setDossierTeamFeedback('Team member added.');
      setTimeout(() => setDossierTeamFeedback(null), 2500);
    } catch (err) {
      setDossierTeamError(err instanceof Error ? err.message : 'Could not add team member.');
    }
  };

  const filteredSessions = useMemo(() => {
    return sessionLogs.filter((log) => {
      if (sessionEventTypeFilter !== 'all' && log.eventType !== sessionEventTypeFilter) {
        return false;
      }
      if (sessionSearch.trim()) {
        const q = sessionSearch.toLowerCase();
        const matchesUser = (log.userName || '').toLowerCase().includes(q);
        const matchesEmail = (log.userEmail || '').toLowerCase().includes(q);
        const matchesDetails = (log.details || '').toLowerCase().includes(q);
        const matchesVenture = (log.ventureName || '').toLowerCase().includes(q);
        if (!matchesUser && !matchesEmail && !matchesDetails && !matchesVenture) return false;
      }
      return true;
    });
  }, [sessionLogs, sessionEventTypeFilter, sessionSearch]);

  const handleStartEdit = (venture: Venture) => {
    setEditingVentureId(venture.id);
    setEditSuccessMsg(null);
    setEditFormData({
      name: venture.name,
      tagline: venture.tagline,
      founderName: venture.founderName,
      stageIndex: venture.stageIndex,
      stageName: venture.stageName,
      customerDiscoveryCount: venture.customerDiscoveryCount,
      productProgressPct: venture.productProgressPct,
      googleDriveLink: venture.googleDriveLink || '',
      industry: venture.industry,
      problemStatement: venture.problemStatement,
      solutionStatement: venture.solutionStatement,
    });
  };

  const handleSaveVentureEdits = async () => {
    if (!editingVentureId || !onUpdateVentureDetails) return;
    setIsSavingEdit(true);
    setEditSuccessMsg(null);
    setEditErrorMsg(null);
    try {
      await onUpdateVentureDetails(editingVentureId, editFormData);
      setEditSuccessMsg('Venture updated live across workspace and database.');
      setTimeout(() => {
        setEditSuccessMsg(null);
        setEditingVentureId(null);
      }, 1200);
    } catch (err) {
      setEditErrorMsg(err instanceof Error ? err.message : 'Could not save venture edits.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleCreateStartupFromAdmin = async (
    e: React.FormEvent,
    jumpToInvite = false
  ) => {
    e.preventDefault();
    if (!onCreateStartup) return;
    if (!newStartupName.trim()) {
      setNewStartupError('Please enter a startup name.');
      return;
    }
    setIsCreatingStartup(true);
    setNewStartupError(null);
    try {
      const created = await onCreateStartup({
        name: newStartupName.trim(),
        tagline:
          newStartupTagline.trim() || `${newStartupName.trim()} — CampusX Builder Venture`,
        industry: newStartupIndustry.trim() || 'Technology',
        problemStatement: '',
        stageIndex: newStartupStage,
        founderName: newStartupFounderName.trim() || undefined,
      });
      setNewStartupName('');
      setNewStartupTagline('');
      setNewStartupIndustry('Technology');
      setNewStartupFounderName('');
      setNewStartupStage(1);
      setShowNewStartupForm(false);
      if (jumpToInvite && created) {
        setInviteRole('founder');
        setInviteVentureId(created.id);
        if (created.founderName) setInviteAssignedName(created.founderName);
        setGeneratedInviteUrl(null);
        setActiveTab('invites');
      }
    } catch (err) {
      setNewStartupError(err instanceof Error ? err.message : 'Could not create startup.');
    } finally {
      setIsCreatingStartup(false);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviteError(null);
    setGeneratedInviteUrl(null);
    setGeneratedInviteContext(null);
    setCopiedLink(false);

    try {
      let resolvedVentureId: string | null = null;
      let resolvedVentureName: string | null = null;
      let newStartupPayload:
        | {
            name: string;
            tagline: string;
            industry: string;
            problemStatement: string;
            stageIndex: VentureStageIndex;
            founderName?: string;
          }
        | undefined;

      if (inviteRole === 'founder') {
        if (inviteVentureId === '__create_now__') {
          if (!inviteNewStartupName.trim()) {
            setInviteError('Please enter the new startup name before generating the invite link.');
            return;
          }
          newStartupPayload = {
            name: inviteNewStartupName.trim(),
            tagline: `${inviteNewStartupName.trim()} — CampusX Builder Venture`,
            industry: inviteNewStartupIndustry.trim() || 'Technology',
            problemStatement: '',
            stageIndex: inviteNewStartupStage,
            founderName: inviteAssignedName.trim() || undefined,
          };
          resolvedVentureName = inviteNewStartupName.trim();
        } else if (inviteVentureId === '__founder_creates__') {
          resolvedVentureId = null;
          resolvedVentureName = 'New Startup (Founder creates on sign-in)';
        } else {
          const selectedV = portfolioVentures.find((v) => v.id === inviteVentureId);
          resolvedVentureId = selectedV?.id ?? null;
          resolvedVentureName = selectedV?.name ?? 'Assigned Venture';
        }
      }

      const url = await onCreateInvitation({
        role: inviteRole,
        ventureId: resolvedVentureId,
        ventureName: resolvedVentureName,
        targetEmail: inviteTargetEmail.trim() || undefined,
        assignedName: inviteAssignedName.trim() || undefined,
        newStartup: newStartupPayload,
      });
      if (newStartupPayload) {
        setInviteNewStartupName('');
      }
      setGeneratedInviteUrl(url);
      setGeneratedInviteContext(
        inviteRole === 'founder'
          ? resolvedVentureName || 'Student / Founder'
          : `${inviteRole.toUpperCase()} — Cohort Scope`
      );
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Could not generate invitation link.');
    }
  };

  const handleCopyLink = async () => {
    if (!generatedInviteUrl) return;
    try {
      await navigator.clipboard.writeText(generatedInviteUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // ignore
    }
  };

  const handleRunCohortImport = async () => {
    setIsImporting(true);
    setImportErrorMsg(null);
    try {
      const rows = parseCohortSpreadsheetCsv(csvRawInput);
      const res = await onImportCohortSpreadsheet(rows);
      setImportResult(res);
    } catch (err) {
      setImportErrorMsg(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setIsImporting(false);
    }
  };

  const handleGrantStaffRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStaffEmail.trim() || !newStaffName.trim()) return;
    setStaffFeedback(null);
    try {
      await onUpsertRoleAssignment({
        email: newStaffEmail.trim(),
        assignedName: newStaffName.trim(),
        role: newStaffRole,
      });
      setStaffFeedback(`Granted ${newStaffRole} role to ${newStaffEmail.trim()}`);
      setNewStaffEmail('');
      setNewStaffName('');
    } catch (err) {
      setStaffFeedback(err instanceof Error ? err.message : 'Could not assign staff role.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsFeedback(null);
    try {
      await onSaveProgrammeSettings({
        ventureCentreName: centreName.trim() || 'GIEC Venture Centre',
        cohortName: cohortName.trim() || 'CampusX Builder Cohort',
      });
      setSettingsFeedback('Venture Centre settings updated.');
    } catch (err) {
      setSettingsFeedback(err instanceof Error ? err.message : 'Could not save settings.');
    }
  };

  const handleExportFullJson = () => {
    const payload = {
      exportTimestamp: new Date().toISOString(),
      centreName: workspace.programmeSettings?.ventureCentreName,
      cohortName: workspace.programmeSettings?.cohortName,
      totalVentures: portfolioVentures.length,
      ventures: portfolioVentures,
      roleAssignments: workspace.roleAssignments,
      invitations: invitations,
      attendanceRecords: workspace.attendanceRecords,
      expenses: workspace.expenses,
      invoices: workspace.invoices,
      tasks: workspace.tasks,
      evidence: workspace.evidence,
      activities: workspace.activities,
      checkIns: workspace.checkIns,
      auditLogs: workspace.auditLogs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `VentureOS_Full_Ledger_${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="superadmin-title"
      className="fixed inset-0 z-50 flex flex-col bg-[#FAF8FF] text-[#16132B] animate-in fade-in duration-200"
    >
      {/* Top Super Admin Navigation Header */}
      <header className="sticky top-0 z-40 flex h-14 shrink-0 items-center justify-between border-b border-[#EAE4F7] bg-white px-4 sm:px-6 shadow-xs">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8.5 w-8.5 items-center justify-center rounded-xl bg-[#5B21B6] text-white shadow-xs">
            <Shield className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 id="superadmin-title" className="text-sm font-bold text-[#16132B] truncate">
                Super Admin Console
              </h1>
              <span className="hidden rounded-full bg-[#EDE9FE] px-2 py-0.5 text-[10.5px] font-semibold text-[#5B21B6] sm:inline">
                {centreName}
              </span>
            </div>
            <p className="text-[11px] text-[#6B6687] truncate">
              Signed in as <span className="font-semibold text-[#16132B]">{userEmail}</span> (Executive Master View)
              {activeRole && onChangeRole && (
                <span className="ml-2 inline-flex items-center gap-1">
                  · Chat Perspective:
                  <select
                    value={activeRole}
                    onChange={(e) => onChangeRole(e.target.value as CanonicalFourRole)}
                    aria-label="Active chat perspective"
                    className="rounded border border-[#DDD6FE] bg-white px-1.5 py-0.5 text-[10.5px] font-semibold text-[#4C1D95] outline-none"
                  >
                    <option value="founder">Founder</option>
                    <option value="facilitator">Facilitator</option>
                    <option value="operations">Coordinator</option>
                    <option value="ceo">GIEC CEO</option>
                  </select>
                </span>
              )}
            </p>
          </div>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onExportCsv}
            title="Download CSV of operations & metrics"
            className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-[#DDD6FE] bg-[#FAF8FF] px-2.5 py-1.5 text-xs font-semibold text-[#5B21B6] hover:bg-[#EDE9FE] transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            <span>CSV</span>
          </button>
          <button
            type="button"
            onClick={onExportExecutiveBrief}
            title="Download Markdown Executive Brief"
            className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-[#DDD6FE] bg-[#FAF8FF] px-2.5 py-1.5 text-xs font-semibold text-[#5B21B6] hover:bg-[#EDE9FE] transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Brief</span>
          </button>
          <button
            type="button"
            onClick={handleExportFullJson}
            title="Export full JSON database snapshot"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#5B21B6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#4C1D95] transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Full Snapshot</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Super Admin Console"
            className="flex h-8.5 w-8.5 items-center justify-center rounded-lg text-[#6B6687] hover:bg-[#F5F2FF] hover:text-[#16132B] transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </header>

      {/* Primary Navigation Tabs */}
      <nav
        aria-label="Super Admin Tabs"
        className="flex shrink-0 items-center gap-1 border-b border-[#EAE4F7] bg-white px-4 sm:px-6 overflow-x-auto no-scrollbar"
      >
        <button
          type="button"
          onClick={() => setActiveTab('pulse')}
          className={`flex items-center gap-1.5 py-3 px-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'pulse'
              ? 'border-[#6D28D9] text-[#6D28D9]'
              : 'border-transparent text-[#6B6687] hover:text-[#16132B]'
          }`}
        >
          <TrendingUp className="h-3.5 w-3.5" />
          <span>Venture Centre Pulse</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('sessions')}
          className={`flex items-center gap-1.5 py-3 px-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'sessions'
              ? 'border-[#6D28D9] text-[#6D28D9]'
              : 'border-transparent text-[#6B6687] hover:text-[#16132B]'
          }`}
        >
          <Clock className="h-3.5 w-3.5 text-blue-600" />
          <span>User Sessions & Logins ({sessionLogs.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('invites')}
          className={`flex items-center gap-1.5 py-3 px-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'invites'
              ? 'border-[#6D28D9] text-[#6D28D9]'
              : 'border-transparent text-[#6B6687] hover:text-[#16132B]'
          }`}
        >
          <Link2 className="h-3.5 w-3.5 text-[#6D28D9]" />
          <span>Magic Invite Links ({invitations.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('cohort_import')}
          className={`flex items-center gap-1.5 py-3 px-3 text-xs font-bold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'cohort_import'
              ? 'border-[#6D28D9] text-[#6D28D9]'
              : 'border-transparent text-[#6B6687] hover:text-[#16132B]'
          }`}
        >
          <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
          <span>Cohort Tracking Sheet (8 Startups)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('ventures')}
          className={`flex items-center gap-1.5 py-3 px-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'ventures'
              ? 'border-[#6D28D9] text-[#6D28D9]'
              : 'border-transparent text-[#6B6687] hover:text-[#16132B]'
          }`}
        >
          <Building2 className="h-3.5 w-3.5" />
          <span>All Startups ({portfolioVentures.length})</span>
          {pendingStageGates.length > 0 && (
            <span className="rounded-full bg-amber-100 px-1.5 py-0.2 text-[10px] text-amber-800 font-bold">
              {pendingStageGates.length}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('conversations')}
          className={`flex items-center gap-1.5 py-3 px-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'conversations'
              ? 'border-[#6D28D9] text-[#6D28D9]'
              : 'border-transparent text-[#6B6687] hover:text-[#16132B]'
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5" />
          <span>Conversations & Audits ({workspace.checkIns.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('team')}
          className={`flex items-center gap-1.5 py-3 px-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'team'
              ? 'border-[#6D28D9] text-[#6D28D9]'
              : 'border-transparent text-[#6B6687] hover:text-[#16132B]'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          <span>Staff Directory ({workspace.roleAssignments.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('attendance')}
          className={`flex items-center gap-1.5 py-3 px-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'attendance'
              ? 'border-[#6D28D9] text-[#6D28D9]'
              : 'border-transparent text-[#6B6687] hover:text-[#16132B]'
          }`}
        >
          <Calendar className="h-3.5 w-3.5" />
          <span>Attendance ({attendanceStats.ratePct}%)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('financials')}
          className={`flex items-center gap-1.5 py-3 px-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'financials'
              ? 'border-[#6D28D9] text-[#6D28D9]'
              : 'border-transparent text-[#6B6687] hover:text-[#16132B]'
          }`}
        >
          <DollarSign className="h-3.5 w-3.5" />
          <span>Financials ({formatCurrencyInr(totalSpendPaise, currencySymbol)})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('settings')}
          className={`flex items-center gap-1.5 py-3 px-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'settings'
              ? 'border-[#6D28D9] text-[#6D28D9]'
              : 'border-transparent text-[#6B6687] hover:text-[#16132B]'
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          <span>Centre Settings</span>
        </button>
      </nav>

      {/* Main Content Body */}
      <main className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-8">
        <div className="mx-auto max-w-7xl space-y-6">
          {/* TAB: USER SESSIONS & LOGINS AUDIT */}
          {activeTab === 'sessions' && (
            <div className="space-y-6">
              {/* Session Overview Stats */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-[#EAE4F7] bg-white p-3.5 shadow-2xs">
                  <p className="text-[11px] font-medium text-[#6B6687]">Total Session Logs</p>
                  <p className="mt-1 text-2xl font-bold text-[#16132B]">{sessionLogs.length}</p>
                  <p className="mt-0.5 text-[10px] text-purple-700">All captured actions</p>
                </div>
                <div className="rounded-xl border border-[#EAE4F7] bg-white p-3.5 shadow-2xs">
                  <p className="text-[11px] font-medium text-[#6B6687]">Login Events</p>
                  <p className="mt-1 text-2xl font-bold text-emerald-700">
                    {sessionLogs.filter((s) => s.eventType === 'login').length}
                  </p>
                  <p className="mt-0.5 text-[10px] text-[#6B6687]">Successful sign-ins</p>
                </div>
                <div className="rounded-xl border border-[#EAE4F7] bg-white p-3.5 shadow-2xs">
                  <p className="text-[11px] font-medium text-[#6B6687]">Chat Check-Ins</p>
                  <p className="mt-1 text-2xl font-bold text-[#6D28D9]">
                    {sessionLogs.filter((s) => s.eventType === 'chat_turn').length}
                  </p>
                  <p className="mt-0.5 text-[10px] text-[#6B6687]">Conversational turns</p>
                </div>
                <div className="rounded-xl border border-[#EAE4F7] bg-white p-3.5 shadow-2xs">
                  <p className="text-[11px] font-medium text-[#6B6687]">Doc & Deck Events</p>
                  <p className="mt-1 text-2xl font-bold text-blue-700">
                    {sessionLogs.filter((s) => s.eventType === 'doc_upload' || s.eventType === 'deck_update').length}
                  </p>
                  <p className="mt-0.5 text-[10px] text-[#6B6687]">Vault & pitch syncs</p>
                </div>
              </div>

              {/* Filter and Search Bar */}
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-[#EAE4F7] bg-white p-3.5 shadow-2xs">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#6B6687]" />
                  <input
                    type="text"
                    value={sessionSearch}
                    onChange={(e) => setSessionSearch(e.target.value)}
                    placeholder="Search by user email, founder name, startup, or activity details..."
                    className="w-full rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] pl-9 pr-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <Filter className="h-4 w-4 text-[#6B6687]" />
                  <select
                    value={sessionEventTypeFilter}
                    onChange={(e) => setSessionEventTypeFilter(e.target.value as 'all' | UserSessionEventType)}
                    className="rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-2.5 py-1.5 text-xs font-semibold text-[#16132B] outline-none focus:border-[#6D28D9]"
                  >
                    <option value="all">All Events ({sessionLogs.length})</option>
                    <option value="login">Logins (Sign-ins)</option>
                    <option value="logout">Logouts</option>
                    <option value="chat_turn">Chat Check-Ins</option>
                    <option value="doc_upload">Document Uploads</option>
                    <option value="deck_update">Pitch Deck Updates</option>
                    <option value="session_active">Active Sessions</option>
                  </select>
                </div>
              </div>

              {/* Sessions Table / List */}
              <div className="rounded-2xl border border-[#EAE4F7] bg-white p-5 shadow-2xs">
                <div className="flex items-center justify-between border-b border-[#F0EBF9] pb-3">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#16132B]">
                      Live User Session & Access Audit Ledger ({filteredSessions.length})
                    </h3>
                    <p className="text-[11px] text-[#6B6687] mt-0.5">
                      Full transparency: track every user's activity from login to logout across the cohort.
                    </p>
                  </div>
                  <span className="rounded-full bg-[#EDE9FE] px-2.5 py-0.5 text-xs font-semibold text-[#5B21B6]">
                    Super Admin Exclusive
                  </span>
                </div>

                {filteredSessions.length === 0 ? (
                  <div className="py-12 text-center">
                    <Clock className="mx-auto h-8 w-8 text-[#DDD6FE]" />
                    <p className="mt-2 text-xs font-medium text-[#6B6687]">
                      No session logs found matching your filter criteria.
                    </p>
                  </div>
                ) : (
                  <div className="mt-4 divide-y divide-[#F5F2FF]">
                    {filteredSessions.map((log) => {
                      const isLogin = log.eventType === 'login';
                      const isLogout = log.eventType === 'logout';
                      const isChat = log.eventType === 'chat_turn';
                      const isDoc = log.eventType === 'doc_upload';
                      const isDeck = log.eventType === 'deck_update';

                      return (
                        <div
                          key={log.id}
                          className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between text-xs hover:bg-[#FAF8FF] px-2 rounded-lg transition-colors"
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-[#16132B]">{log.userName || 'User'}</span>
                              <span className="text-[11px] text-[#6B6687] font-mono">({log.userEmail})</span>
                              <span className="rounded bg-[#EDE9FE] px-1.5 py-0.2 text-[10px] font-semibold text-[#5B21B6]">
                                {log.role}
                              </span>
                              {log.ventureName && (
                                <span className="font-semibold text-[#6D28D9]">
                                  · {log.ventureName}
                                </span>
                              )}
                            </div>
                            <p className="text-[#524C6B]">{log.details}</p>
                          </div>

                          <div className="flex items-center gap-2 sm:shrink-0">
                            <span
                              className={`rounded-md px-2 py-0.5 text-[10.5px] font-bold ${
                                isLogin
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : isLogout
                                    ? 'bg-rose-100 text-rose-800'
                                    : isChat
                                      ? 'bg-purple-100 text-purple-800'
                                      : isDoc
                                        ? 'bg-blue-100 text-blue-800'
                                        : isDeck
                                          ? 'bg-amber-100 text-amber-800'
                                          : 'bg-zinc-100 text-zinc-800'
                              }`}
                            >
                              {log.eventType.toUpperCase()}
                            </span>
                            <span className="text-[11px] text-[#6B6687] whitespace-nowrap">
                              {new Date(log.timestamp).toLocaleString()}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB: MAGIC INVITE LINKS */}
          {activeTab === 'invites' && (
            <div className="space-y-6">
              {/* Generator Card */}
              <div className="rounded-2xl border border-[#EAE4F7] bg-white p-5 shadow-2xs">
                <div className="flex items-center gap-2">
                  <Link2 className="h-4.5 w-4.5 text-[#6D28D9]" />
                  <div>
                    <h3 className="text-sm font-bold text-[#16132B]">
                      Create Magic Role Invitation Link
                    </h3>
                    <p className="text-xs text-[#6B6687]">
                      Users cannot choose roles on their own. Generate a verified join link that locks the user to their designated role and assigned startup upon Google sign-in.
                    </p>
                  </div>
                </div>

                <form onSubmit={handleCreateInvite} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#6B6687] mb-1">
                      Assigned Role
                    </label>
                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as ActiveWorkspaceRole)}
                      className="w-full rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs font-semibold text-[#16132B] outline-none focus:border-[#6D28D9]"
                    >
                      <option value="founder">Student / Founder</option>
                      <option value="facilitator">Facilitator / Chief Facilitator</option>
                      <option value="operations">CampusX Coordinator</option>
                      <option value="ceo">GIEC CEO</option>
                    </select>
                  </div>

                  {inviteRole === 'founder' ? (
                    <div>
                      <label className="block text-[11px] font-semibold text-[#6B6687] mb-1">
                        Startup Assignment
                      </label>
                      <select
                        value={inviteVentureId}
                        onChange={(e) => setInviteVentureId(e.target.value)}
                        className="w-full rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs font-semibold text-[#16132B] outline-none focus:border-[#6D28D9]"
                      >
                        <optgroup label="Yet to be created">
                          {onCreateStartup && (
                            <option value="__create_now__">
                              + Create new startup now &amp; link invite
                            </option>
                          )}
                          <option value="__founder_creates__">
                            + New startup — founder creates on sign-in
                          </option>
                        </optgroup>
                        {portfolioVentures.length > 0 && (
                          <optgroup label={`Existing startups (${portfolioVentures.length})`}>
                            {portfolioVentures.map((v) => (
                              <option key={v.id} value={v.id}>
                                {v.name} ({v.founderName || 'Founder'})
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[11px] font-semibold text-[#6B6687] mb-1">
                        Scope
                      </label>
                      <input
                        type="text"
                        disabled
                        value="Cohort / Venture Centre Scope"
                        className="w-full rounded-lg border border-[#EAE4F7] bg-[#F3EEFF] px-3 py-1.5 text-xs font-semibold text-[#6D28D9]"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-[11px] font-semibold text-[#6B6687] mb-1">
                      Recipient Name (Optional)
                    </label>
                    <input
                      type="text"
                      value={inviteAssignedName}
                      onChange={(e) => setInviteAssignedName(e.target.value)}
                      placeholder="e.g. Pinjari Mubeen"
                      className="w-full rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#6B6687] mb-1">
                      Target Google Email (Optional)
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="email"
                        value={inviteTargetEmail}
                        onChange={(e) => setInviteTargetEmail(e.target.value)}
                        placeholder="Leave blank for any email"
                        className="flex-1 rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                      />
                      <button
                        type="submit"
                        disabled={isBusy}
                        className="rounded-lg bg-[#6D28D9] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#5B21B6] transition-colors shrink-0"
                      >
                        {inviteRole === 'founder' && inviteVentureId === '__create_now__'
                          ? 'Create & Generate'
                          : 'Generate Link'}
                      </button>
                    </div>
                  </div>

                  {/* Inline New Startup fields when creating a startup right inside the invite flow */}
                  {inviteRole === 'founder' && inviteVentureId === '__create_now__' && (
                    <div className="sm:col-span-4 grid grid-cols-1 gap-3 sm:grid-cols-3 rounded-xl border border-[#DDD6FE] bg-[#FAF8FF] p-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#5B21B6] mb-1">
                          New Startup Name *
                        </label>
                        <input
                          type="text"
                          required
                          value={inviteNewStartupName}
                          onChange={(e) => setInviteNewStartupName(e.target.value)}
                          placeholder="e.g. SolarMesh Labs"
                          className="w-full rounded-lg border border-[#DDD6FE] bg-white px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#5B21B6] mb-1">
                          Industry
                        </label>
                        <input
                          type="text"
                          value={inviteNewStartupIndustry}
                          onChange={(e) => setInviteNewStartupIndustry(e.target.value)}
                          placeholder="e.g. ClimateTech, EdTech, SaaS"
                          className="w-full rounded-lg border border-[#DDD6FE] bg-white px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#5B21B6] mb-1">
                          Starting Stage
                        </label>
                        <select
                          value={inviteNewStartupStage}
                          onChange={(e) =>
                            setInviteNewStartupStage(Number(e.target.value) as VentureStageIndex)
                          }
                          className="w-full rounded-lg border border-[#DDD6FE] bg-white px-3 py-1.5 text-xs font-semibold text-[#16132B] outline-none focus:border-[#6D28D9]"
                        >
                          <option value={1}>Stage 1: Idea &amp; Discovery</option>
                          <option value={2}>Stage 2: Seed Stage</option>
                          <option value={3}>Stage 3: Series A / Early Growth</option>
                        </select>
                      </div>
                    </div>
                  )}
                </form>

                {/* Generated Link Display */}
                {generatedInviteUrl && (
                  <div className="mt-4 rounded-xl border border-purple-200 bg-purple-50/70 p-3.5 space-y-2">
                    <p className="text-xs font-bold text-[#5B21B6]">
                      Magic Join Link Ready to Send{generatedInviteContext ? ` — ${generatedInviteContext}` : ''}:
                    </p>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        readOnly
                        value={generatedInviteUrl}
                        className="flex-1 rounded-lg border border-purple-200 bg-white px-3 py-1.5 text-xs font-mono text-[#16132B] select-all"
                      />
                      <button
                        type="button"
                        onClick={handleCopyLink}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#5B21B6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#4C1D95]"
                      >
                        {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        <span>{copiedLink ? 'Copied!' : 'Copy Link'}</span>
                      </button>
                    </div>
                    <p className="text-[11px] text-[#6B6687]">
                      Send this link to the team member or founder via email or chat. Opening it will bind their Google login directly to this role and startup.
                    </p>
                  </div>
                )}

                {inviteError && (
                  <p className="mt-2 text-xs font-medium text-rose-700">{inviteError}</p>
                )}
              </div>

              {/* Table of Issued Invitations */}
              <div className="rounded-2xl border border-[#EAE4F7] bg-white p-5 shadow-2xs">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                  Issued Magic Join Links ({invitations.length})
                </h4>

                {invitations.length === 0 ? (
                  <p className="text-xs text-[#6B6687] mt-3">No invitations issued yet.</p>
                ) : (
                  <div className="mt-3 divide-y divide-[#F5F2FF]">
                    {invitations.map((inv: Invitation) => {
                      const shareUrl = buildInviteUrl(inv.token);
                      return (
                        <div
                          key={inv.id}
                          className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between text-xs"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-[#16132B]">
                                {inv.assignedName || inv.targetEmail || 'Open Recipient'}
                              </span>
                              <span className="rounded bg-[#EDE9FE] px-2 py-0.5 text-[10.5px] font-semibold text-[#5B21B6]">
                                {inv.role}
                              </span>
                              {inv.ventureName && (
                                <span className="font-medium text-[#16132B]">
                                  for {inv.ventureName}
                                </span>
                              )}
                              <span
                                className={`rounded px-1.5 py-0.2 text-[10px] font-bold ${
                                  inv.status === 'claimed'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {inv.status.toUpperCase()}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#6B6687] mt-0.5 font-mono">
                              Token: {inv.token} · Created by {inv.createdByName} on {new Date(inv.createdAt).toLocaleDateString()}
                              {inv.claimedByEmail && ` · Claimed by ${inv.claimedByEmail}`}
                            </p>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(shareUrl);
                                  setCopiedInviteId(inv.id);
                                  setTimeout(() => setCopiedInviteId(null), 2000);
                                } catch {
                                  // ignore clipboard failure
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#DDD6FE] bg-[#FAF8FF] px-2.5 py-1 text-xs font-semibold text-[#5B21B6] hover:bg-[#EDE9FE]"
                            >
                              {copiedInviteId === inv.id ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                              <span>{copiedInviteId === inv.id ? 'Copied!' : 'Copy Link'}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB: COHORT TRACKING SHEET IMPORTER */}
          {activeTab === 'cohort_import' && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 shadow-2xs">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-emerald-950 flex items-center gap-2">
                      <FileSpreadsheet className="h-4.5 w-4.5 text-emerald-700" />
                      <span>Cohort Tracking Sheet Baseline (July – Present)</span>
                    </h3>
                    <p className="text-xs text-emerald-800 mt-0.5">
                      8 startups with team leads, functional roles, weekly check-in logs (Weeks 1 to 4+), and Google Drive documentation vaults.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isImporting}
                      onClick={handleRunCohortImport}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-emerald-800 transition-colors disabled:opacity-60"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{isImporting ? 'Ingesting Data...' : 'Import & Sync 8 Startups'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowCsvEditor((s) => !s)}
                      className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-50"
                    >
                      {showCsvEditor ? 'Hide CSV' : 'Edit CSV'}
                    </button>
                  </div>
                </div>

                {importErrorMsg && (
                  <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">
                    {importErrorMsg}
                  </div>
                )}

                {importResult && (
                  <div className="mt-4 rounded-xl border border-emerald-300 bg-white p-3 text-xs text-emerald-900 space-y-1">
                    <p className="font-bold">✓ Cohort Baseline Imported Successfully:</p>
                    <p>
                      • {importResult.startupsImported} startups created / updated
                      <br />• {importResult.membershipsCreated} team memberships linked with functional roles
                      <br />• {importResult.activitiesLogged} weekly progression activities logged (Weeks 1-4+)
                      <br />• {importResult.evidenceItemsCreated} Google Drive evidence vaults connected
                    </p>
                  </div>
                )}

                {showCsvEditor && (
                  <div className="mt-4 space-y-2">
                    <textarea
                      rows={8}
                      value={csvRawInput}
                      onChange={(e) => setCsvRawInput(e.target.value)}
                      className="w-full rounded-xl border border-emerald-300 bg-white p-3 font-mono text-xs text-[#16132B] outline-none"
                    />
                  </div>
                )}
              </div>

              {/* Startup Cohort Cards Preview */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {BASELINE_COHORT_STARTUPS.map((c) => (
                  <div
                    key={c.startupName}
                    className="rounded-2xl border border-[#EAE4F7] bg-white p-4.5 shadow-2xs space-y-3"
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <h4 className="text-sm font-bold text-[#16132B]">{c.startupName}</h4>
                        <p className="text-xs text-[#6B6687]">Team Lead: <span className="font-semibold text-[#16132B]">{c.teamLead}</span></p>
                      </div>
                      <span className="rounded-full bg-[#EDE9FE] px-2.5 py-0.5 text-xs font-semibold text-[#5B21B6]">
                        {c.stage}
                      </span>
                    </div>

                    {/* Team Members & Roles */}
                    <div className="rounded-xl bg-[#FAF8FF] p-3 text-xs space-y-1">
                      <p className="font-semibold text-[#5B21B6]">Team Members & Roles:</p>
                      {c.teamMembers.map((m, idx) => (
                        <p key={idx} className="text-[#524C6B]">
                          • <span className="font-medium text-[#16132B]">{m.name}</span> — {m.role}
                        </p>
                      ))}
                    </div>

                    {/* Weekly Progression */}
                    <div className="space-y-1.5 text-xs">
                      <p className="font-semibold text-[#16132B]">Weekly Updates Logged:</p>
                      {c.weeklyUpdates.map((w, idx) => (
                        <div key={idx} className="rounded-lg border border-[#F3EEFC] bg-[#FAF8FF] p-2 text-[11.5px] leading-relaxed">
                          <span className="font-bold text-[#6D28D9]">{w.weekLabel}:</span> {w.summary}
                        </div>
                      ))}
                    </div>

                    {/* Google Drive Link */}
                    {c.googleDriveLink && (
                      <div className="flex items-center gap-1.5 rounded-lg border border-purple-100 bg-purple-50/50 px-2.5 py-1.5 text-xs text-[#5B21B6]">
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span className="font-semibold">Google Drive Folder:</span>
                        <span>{c.googleDriveLink}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 1: PULSE OVERVIEW */}
          {activeTab === 'pulse' && (
            <div className="space-y-6">
              {/* Executive Stat Cards (Deep-Linked) */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStageFilter('all');
                    setSelectedStatusFilter('all');
                    setSearchQuery('');
                    setActiveTab('ventures');
                  }}
                  className="group rounded-xl border border-[#EAE4F7] bg-white p-3.5 text-left shadow-2xs transition-all hover:border-[#6D28D9] hover:bg-[#FAF8FF] cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-medium text-[#6B6687]">Total Startups</p>
                    <ChevronRight className="h-3.5 w-3.5 text-[#8B84A8] group-hover:translate-x-0.5 group-hover:text-[#6D28D9] transition-transform" />
                  </div>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#16132B]">{portfolioVentures.length}</p>
                  <p className="mt-0.5 text-[10px] text-purple-700">View &amp; edit all startups</p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('conversations')}
                  className="group rounded-xl border border-[#EAE4F7] bg-white p-3.5 text-left shadow-2xs transition-all hover:border-[#6D28D9] hover:bg-[#FAF8FF] cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-medium text-[#6B6687]">Check-ins Logged</p>
                    <ChevronRight className="h-3.5 w-3.5 text-[#8B84A8] group-hover:translate-x-0.5 group-hover:text-[#6D28D9] transition-transform" />
                  </div>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#6D28D9]">{workspace.checkIns.length}</p>
                  <p className="mt-0.5 text-[10px] text-[#6B6687]">Open conversation ledger</p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('financials')}
                  className="group rounded-xl border border-[#EAE4F7] bg-white p-3.5 text-left shadow-2xs transition-all hover:border-emerald-600 hover:bg-emerald-50/40 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-medium text-[#6B6687]">Total Spend</p>
                    <ChevronRight className="h-3.5 w-3.5 text-[#8B84A8] group-hover:translate-x-0.5 group-hover:text-emerald-700 transition-transform" />
                  </div>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-700">
                    {formatCurrencyInr(totalSpendPaise, currencySymbol)}
                  </p>
                  <p className="mt-0.5 text-[10px] text-[#6B6687]">{workspace.expenses.length} expenses · Review bills</p>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('attendance')}
                  className="group rounded-xl border border-[#EAE4F7] bg-white p-3.5 text-left shadow-2xs transition-all hover:border-[#6D28D9] hover:bg-[#FAF8FF] cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-medium text-[#6B6687]">Attendance Rate</p>
                    <ChevronRight className="h-3.5 w-3.5 text-[#8B84A8] group-hover:translate-x-0.5 group-hover:text-[#6D28D9] transition-transform" />
                  </div>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#16132B]">{attendanceStats.ratePct}%</p>
                  <p className="mt-0.5 text-[10px] text-[#6B6687]">{attendanceStats.total} sessions · View logs</p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (pendingStageGates.length + pendingEvidence.length > 0) {
                      setSelectedStageFilter('all');
                      setSelectedStatusFilter('pending_review');
                      setSearchQuery('');
                      setActiveTab('ventures');
                    } else if (pendingFinancials.length > 0) {
                      setActiveTab('financials');
                    } else {
                      setSelectedStageFilter('all');
                      setSelectedStatusFilter('all');
                      setActiveTab('ventures');
                    }
                  }}
                  className="group rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 text-left shadow-2xs transition-all hover:border-amber-500 hover:bg-amber-50 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-medium text-amber-900">Pending Reviews</p>
                    <ChevronRight className="h-3.5 w-3.5 text-amber-700 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-900">
                    {pendingStageGates.length + pendingEvidence.length + pendingFinancials.length}
                  </p>
                  <p className="mt-0.5 text-[10px] text-amber-800">Gates, evidence &amp; spend</p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectedStageFilter('all');
                    setSelectedStatusFilter('inactive');
                    setSearchQuery('');
                    setActiveTab('ventures');
                  }}
                  className="group rounded-xl border border-rose-200 bg-rose-50/60 p-3.5 text-left shadow-2xs transition-all hover:border-rose-500 hover:bg-rose-50 cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-[11px] font-medium text-rose-900">Inactive &gt; 7 Days</p>
                    <ChevronRight className="h-3.5 w-3.5 text-rose-700 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-rose-900">{inactiveVentures.length}</p>
                  <p className="mt-0.5 text-[10px] text-rose-800">Filter inactive startups</p>
                </button>
              </div>

              {/* Inactive Startups Alert (if any) */}
              {inactiveVentures.length > 0 && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50/80 p-4">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-rose-700" />
                    <h3 className="text-xs font-bold text-rose-900">
                      Inactive Startups Requiring Facilitator Interventions ({inactiveVentures.length})
                    </h3>
                  </div>
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-3">
                    {inactiveVentures.map((v) => (
                      <div
                        key={v.id}
                        className="flex items-center justify-between rounded-lg bg-white p-2.5 border border-rose-200/80 text-xs shadow-2xs"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="font-semibold text-[#16132B] truncate">{v.name}</p>
                          <p className="text-[11px] text-[#6B6687] truncate">
                            {v.founderName || 'Founder'} · {v.stageName}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {onUpdateVentureDetails && (
                            <button
                              type="button"
                              onClick={() => {
                                setActiveTab('ventures');
                                handleStartEdit(v);
                              }}
                              className="rounded-md border border-[#DDD6FE] bg-[#FAF8FF] px-2 py-1 text-[11px] font-semibold text-[#5B21B6] hover:bg-[#EDE9FE]"
                            >
                              Edit
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setInspectingVentureId(v.id);
                              setActiveTab('ventures');
                            }}
                            className="rounded-md bg-rose-100 px-2 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-200"
                          >
                            Inspect
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Stage Distribution & Recent Activity Ledger */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {/* Stage Distribution (Clickable stage filters) */}
                <div className="rounded-2xl border border-[#EAE4F7] bg-white p-5 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                      Startup Lifecycle Distribution
                    </h3>
                    <span className="text-[10.5px] text-[#8B84A8]">Click any stage to filter</span>
                  </div>
                  <div className="mt-4 space-y-2">
                    {[
                      { index: 1, name: 'Idea & Discovery' },
                      { index: 2, name: 'Seed Stage' },
                      { index: 3, name: 'Series A / Early Growth' },
                      { index: 4, name: 'Series B / Expansion' },
                      { index: 5, name: 'Series C and Beyond' },
                      { index: 6, name: 'IPO Readiness' },
                    ].map((st) => {
                      const count = portfolioVentures.filter((v) => v.stageIndex === st.index).length;
                      const pct = portfolioVentures.length ? Math.round((count / portfolioVentures.length) * 100) : 0;
                      return (
                        <button
                          key={st.index}
                          type="button"
                          onClick={() => {
                            setSelectedStageFilter(st.index);
                            setSelectedStatusFilter('all');
                            setSearchQuery('');
                            setActiveTab('ventures');
                          }}
                          className="w-full rounded-lg p-1.5 -mx-1.5 space-y-1 text-left transition-colors hover:bg-[#FAF8FF] cursor-pointer"
                        >
                          <div className="flex justify-between text-xs">
                            <span className="font-medium text-[#16132B]">
                              Stage {st.index}: {st.name}
                            </span>
                            <span className="font-mono tabular-nums text-[#6B6687]">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 w-full rounded-full bg-[#F5F2FF] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#6D28D9] transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Live Activity & Audit Stream (Clickable rows) */}
                <div className="rounded-2xl border border-[#EAE4F7] bg-white p-5 shadow-2xs">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                      Live Audit Stream (Latest 8 Actions)
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('conversations')}
                      className="text-xs font-semibold text-[#6D28D9] hover:underline"
                    >
                      View All
                    </button>
                  </div>
                  <div className="mt-4 space-y-2.5">
                    {workspace.auditLogs.length === 0 ? (
                      <p className="text-xs text-[#6B6687]">No audit actions recorded yet.</p>
                    ) : (
                      workspace.auditLogs.slice(0, 8).map((aud: AuditLog) => {
                        const matchedVenture = portfolioVentures.find((v) => v.id === aud.ventureId);
                        const vName = matchedVenture?.name || 'Venture';
                        return (
                          <button
                            key={aud.id}
                            type="button"
                            onClick={() => {
                              if (matchedVenture) {
                                setInspectingVentureId(matchedVenture.id);
                                setActiveTab('ventures');
                              } else {
                                setActiveTab('conversations');
                              }
                            }}
                            className="w-full flex items-start justify-between rounded-lg border border-[#F3EEFC] bg-[#FAF8FF] p-2.5 text-left text-xs transition-colors hover:border-[#C4B5FD] hover:bg-[#F5F2FF] cursor-pointer"
                          >
                            <div className="min-w-0 pr-2">
                              <p className="font-semibold text-[#16132B] truncate">{aud.summary}</p>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-[#6B6687]">
                                <span className="font-medium text-[#5B21B6]">{aud.actorRole || 'system'}</span>
                                <span>·</span>
                                <span className="font-medium text-[#16132B]">{vName}</span>
                                <span>·</span>
                                <span className="font-mono tabular-nums">
                                  {new Date(aud.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                </span>
                              </div>
                            </div>
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold shrink-0 ${
                                aud.status === 'executed'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : aud.status === 'reverted'
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {aud.status}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: ALL STARTUPS & VENTURES */}
          {activeTab === 'ventures' && (
            <div className="space-y-4">
              {/* Filter & Search Bar */}
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between rounded-2xl border border-[#EAE4F7] bg-white p-3 shadow-2xs">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-[#6B6687]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by startup name, founder, or industry..."
                    className="w-full rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] pl-9 pr-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Filter className="h-4 w-4 text-[#6B6687]" />
                  <select
                    value={selectedStatusFilter}
                    onChange={(e) =>
                      setSelectedStatusFilter(e.target.value as 'all' | 'pending_review' | 'inactive')
                    }
                    className="rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-2.5 py-1.5 text-xs font-semibold text-[#16132B] outline-none focus:border-[#6D28D9]"
                  >
                    <option value="all">All Statuses</option>
                    <option value="pending_review">Pending Reviews</option>
                    <option value="inactive">Inactive &gt; 7 Days ({inactiveVentures.length})</option>
                  </select>
                  <select
                    value={selectedStageFilter}
                    onChange={(e) =>
                      setSelectedStageFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
                    }
                    className="rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-2.5 py-1.5 text-xs font-semibold text-[#16132B] outline-none focus:border-[#6D28D9]"
                  >
                    <option value="all">All Stages ({portfolioVentures.length})</option>
                    <option value={1}>Stage 1: Idea &amp; Discovery</option>
                    <option value={2}>Stage 2: Seed Stage</option>
                    <option value={3}>Stage 3: Series A</option>
                    <option value={4}>Stage 4: Series B</option>
                    <option value={5}>Stage 5: Series C</option>
                    <option value={6}>Stage 6: IPO Readiness</option>
                  </select>
                  {(selectedStageFilter !== 'all' || selectedStatusFilter !== 'all' || searchQuery.trim()) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStageFilter('all');
                        setSelectedStatusFilter('all');
                        setSearchQuery('');
                      }}
                      className="rounded-lg border border-[#DDD6FE] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#5B21B6] hover:bg-[#FAF8FF]"
                    >
                      Reset
                    </button>
                  )}
                  {onCreateStartup && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowNewStartupForm((prev) => !prev);
                        setNewStartupError(null);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#5B21B6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#4C1D95] transition-colors"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>New Startup</span>
                    </button>
                  )}
                </div>
              </div>

              {showNewStartupForm && onCreateStartup && (
                <form
                  onSubmit={(e) => void handleCreateStartupFromAdmin(e, false)}
                  className="rounded-2xl border border-[#DDD6FE] bg-white p-4 shadow-2xs space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-[#16132B]">
                      Register a New Startup in Cohort
                    </h4>
                    <button
                      type="button"
                      onClick={() => setShowNewStartupForm(false)}
                      className="text-xs font-semibold text-[#6B6687] hover:text-[#16132B]"
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <input
                      type="text"
                      required
                      value={newStartupName}
                      onChange={(e) => setNewStartupName(e.target.value)}
                      placeholder="Startup Name *"
                      className="rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                    />
                    <input
                      type="text"
                      value={newStartupFounderName}
                      onChange={(e) => setNewStartupFounderName(e.target.value)}
                      placeholder="Lead Founder Name"
                      className="rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                    />
                    <input
                      type="text"
                      value={newStartupIndustry}
                      onChange={(e) => setNewStartupIndustry(e.target.value)}
                      placeholder="Industry (e.g. AgriTech)"
                      className="rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                    />
                    <select
                      value={newStartupStage}
                      onChange={(e) =>
                        setNewStartupStage(Number(e.target.value) as VentureStageIndex)
                      }
                      className="rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs font-semibold text-[#16132B] outline-none focus:border-[#6D28D9]"
                    >
                      <option value={1}>Stage 1: Idea &amp; Discovery</option>
                      <option value={2}>Stage 2: Seed Stage</option>
                      <option value={3}>Stage 3: Series A / Early Growth</option>
                    </select>
                    <input
                      type="text"
                      value={newStartupTagline}
                      onChange={(e) => setNewStartupTagline(e.target.value)}
                      placeholder="Short one-line pitch"
                      className="rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                    />
                  </div>
                  {newStartupError && (
                    <p className="text-xs font-medium text-rose-700">{newStartupError}</p>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      disabled={isCreatingStartup || isBusy}
                      className="rounded-lg bg-[#5B21B6] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#4C1D95] disabled:opacity-60"
                    >
                      {isCreatingStartup ? 'Creating...' : 'Create Startup'}
                    </button>
                    <button
                      type="button"
                      disabled={isCreatingStartup || isBusy}
                      onClick={(e) => void handleCreateStartupFromAdmin(e, true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD6FE] bg-[#FAF8FF] px-3.5 py-1.5 text-xs font-semibold text-[#5B21B6] hover:bg-[#EDE9FE] disabled:opacity-60"
                    >
                      <Link2 className="h-3.5 w-3.5" />
                      <span>Create &amp; Generate Invite Link</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Startup Cards / Grid */}
              <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
                {filteredVentures.map((v) => {
                  const vTasks = workspace.tasks.filter((t) => t.ventureId === v.id && t.status !== 'reverted');
                  const vCheckIns = workspace.checkIns.filter((c) => c.ventureId === v.id);
                  const vEvidence = workspace.evidence.filter((e) => e.ventureId === v.id);
                  const vMembers = (workspace.memberships || []).filter(
                    (m) => m.ventureId === v.id && m.status === 'active'
                  );
                  const isPendingGate = v.stageGateStatus === 'pending_review';

                  return (
                    <div
                      key={v.id}
                      className="flex flex-col justify-between rounded-2xl border border-[#EAE4F7] bg-white p-4 shadow-2xs hover:border-[#C4B5FD] transition-colors"
                    >
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() => setInspectingVentureId(v.id)}
                          className="w-full text-left group cursor-pointer"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h4 className="text-sm font-bold text-[#16132B] group-hover:text-[#5B21B6] transition-colors truncate">
                                {v.name}
                              </h4>
                              <p className="text-[11px] text-[#6B6687] line-clamp-2">{v.tagline}</p>
                            </div>
                            <span className="rounded-md bg-[#EDE9FE] px-2 py-0.5 text-[10.5px] font-semibold text-[#5B21B6] shrink-0">
                              Stage {v.stageIndex}
                            </span>
                          </div>
                        </button>

                        <div className="rounded-lg bg-[#FAF8FF] p-2.5 text-xs space-y-1">
                          <p className="text-[#524C6B]">
                            <span className="font-semibold text-[#16132B]">Founder:</span> {v.founderName || 'Founder'}
                          </p>
                          <p className="text-[#524C6B] truncate">
                            <span className="font-semibold text-[#16132B]">Team ({vMembers.length}):</span>{' '}
                            {vMembers.length === 0
                              ? 'No members added yet'
                              : `${vMembers
                                  .slice(0, 3)
                                  .map((m) => m.memberName || 'Member')
                                  .join(', ')}${vMembers.length > 3 ? ` +${vMembers.length - 3}` : ''}`}
                          </p>
                          <p className="text-[#524C6B]">
                            <span className="font-semibold text-[#16132B]">Industry:</span> {v.industry}
                          </p>
                          <p className="text-[#524C6B]">
                            <span className="font-semibold text-[#16132B]">Discovery Interviews:</span> {v.customerDiscoveryCount}
                          </p>
                        </div>

                        {/* Stage Progress Bar */}
                        <div className="space-y-1">
                          <div className="flex justify-between text-[11px] text-[#6B6687]">
                            <span>Product Progress</span>
                            <span>{v.productProgressPct}%</span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-[#F5F2FF]">
                            <div
                              className="h-full rounded-full bg-[#6D28D9]"
                              style={{ width: `${v.productProgressPct}%` }}
                            />
                          </div>
                        </div>

                        {/* Stage Gate Decision Button if Pending */}
                        {isPendingGate && (
                          <div className="rounded-xl border border-amber-200 bg-amber-50 p-2 text-xs">
                            <p className="font-semibold text-amber-900">Stage Gate Review Requested</p>
                            <p className="text-[11px] text-amber-800">Ready to advance to Stage {v.stageIndex + 1}</p>
                            <div className="mt-2 flex gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => onReviewStageGate('approved', v.id)}
                                className="flex-1 rounded-md bg-emerald-600 px-2 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                              >
                                Approve Gate
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => onReviewStageGate('rejected', v.id)}
                                className="flex-1 rounded-md border border-rose-300 bg-white px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                              >
                                Reject
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Card Footer: Counts & Action Buttons */}
                      <div className="mt-4 flex items-center justify-between border-t border-[#F5F2FF] pt-3 text-xs">
                        <span className="text-[11px] text-[#6B6687]">
                          {vTasks.length} tasks · {vCheckIns.length} check-ins
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setInviteRole('founder');
                              setInviteVentureId(v.id);
                              setInviteAssignedName(v.founderName || '');
                              setGeneratedInviteUrl(null);
                              setActiveTab('invites');
                            }}
                            title="Generate Magic Join Link for this startup"
                            className="inline-flex items-center gap-1 rounded-lg bg-[#FAF8FF] border border-[#DDD6FE] px-2 py-1 text-xs font-semibold text-[#5B21B6] hover:bg-[#EDE9FE] transition-colors"
                          >
                            <Link2 className="h-3 w-3" />
                            <span>Invite</span>
                          </button>
                          {onUpdateVentureDetails && (
                            <button
                              type="button"
                              onClick={() => handleStartEdit(v)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#FAF8FF] border border-[#DDD6FE] px-2 py-1 text-xs font-semibold text-[#6D28D9] hover:bg-[#EDE9FE] transition-colors"
                            >
                              <Edit3 className="h-3 w-3" />
                              <span>Edit</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setInspectingVentureId(v.id)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#5B21B6] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#4C1D95] transition-colors"
                          >
                            <span>Dossier</span>
                            <ChevronRight className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* In-Place Live Startup Editor Modal */}
              {editingVentureId && (
                <div
                  role="dialog"
                  aria-modal="true"
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
                >
                  <div className="relative flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-2xl overflow-hidden border border-[#DDD6FE]">
                    <div className="flex items-center justify-between border-b border-[#EAE4F7] px-6 py-4 bg-[#FAF8FF]">
                      <div className="flex items-center gap-2">
                        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#5B21B6] text-white">
                          <Edit3 className="h-4 w-4" />
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-[#16132B]">
                            Live Edit Startup: {editFormData.name}
                          </h3>
                          <p className="text-[11px] text-[#6B6687]">
                            Super Admin in-place modification. Updates reflect immediately across all tabs and data stores.
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditingVentureId(null)}
                        className="rounded-lg p-1 text-[#6B6687] hover:bg-[#F5F2FF]"
                      >
                        <X className="h-5 w-5" />
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
                      {editSuccessMsg && (
                        <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-emerald-900 font-semibold flex items-center gap-2">
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                          <span>{editSuccessMsg}</span>
                        </div>
                      )}
                      {editErrorMsg && (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-800 font-semibold">
                          {editErrorMsg}
                        </div>
                      )}

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#6B6687] mb-1">Startup Name</label>
                          <input
                            type="text"
                            value={editFormData.name || ''}
                            onChange={(e) => setEditFormData((prev) => ({ ...prev, name: e.target.value }))}
                            className="w-full rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs text-[#16132B] font-semibold outline-none focus:border-[#6D28D9]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#6B6687] mb-1">Founder / Team Lead</label>
                          <input
                            type="text"
                            value={editFormData.founderName || ''}
                            onChange={(e) => setEditFormData((prev) => ({ ...prev, founderName: e.target.value }))}
                            className="w-full rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#6B6687] mb-1">Tagline / Mission</label>
                        <input
                          type="text"
                          value={editFormData.tagline || ''}
                          onChange={(e) => setEditFormData((prev) => ({ ...prev, tagline: e.target.value }))}
                          className="w-full rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-[11px] font-semibold text-[#6B6687] mb-1">Lifecycle Stage</label>
                          <select
                            value={editFormData.stageIndex || 1}
                            onChange={(e) => {
                              const idx = Number(e.target.value) as 1 | 2 | 3 | 4 | 5 | 6;
                              const names = {
                                1: 'Idea & Discovery',
                                2: 'Seed Stage',
                                3: 'Series A / Early Growth',
                                4: 'Series B / Expansion',
                                5: 'Series C and Beyond',
                                6: 'IPO Readiness and Public Listing',
                              } as const;
                              setEditFormData((prev) => ({
                                ...prev,
                                stageIndex: idx,
                                stageName: names[idx],
                              }));
                            }}
                            className="w-full rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs font-semibold text-[#16132B] outline-none focus:border-[#6D28D9]"
                          >
                            <option value={1}>Stage 1: Idea & Discovery</option>
                            <option value={2}>Stage 2: Seed Stage</option>
                            <option value={3}>Stage 3: Series A</option>
                            <option value={4}>Stage 4: Series B</option>
                            <option value={5}>Stage 5: Series C</option>
                            <option value={6}>Stage 6: IPO Readiness</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#6B6687] mb-1">Discovery Interviews</label>
                          <input
                            type="number"
                            min={0}
                            value={editFormData.customerDiscoveryCount ?? 0}
                            onChange={(e) => setEditFormData((prev) => ({ ...prev, customerDiscoveryCount: Number(e.target.value) }))}
                            className="w-full rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-[#6B6687] mb-1">Product Progress (%)</label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={editFormData.productProgressPct ?? 0}
                            onChange={(e) => setEditFormData((prev) => ({ ...prev, productProgressPct: Number(e.target.value) }))}
                            className="w-full rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#6B6687] mb-1">
                          Google Drive Folder Link (Default access: thiyagarajanpraveen@gmail.com)
                        </label>
                        <input
                          type="url"
                          value={editFormData.googleDriveLink || ''}
                          onChange={(e) => setEditFormData((prev) => ({ ...prev, googleDriveLink: e.target.value }))}
                          placeholder="https://drive.google.com/drive/folders/..."
                          className="w-full rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs text-[#16132B] font-mono outline-none focus:border-[#6D28D9]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#6B6687] mb-1">Problem Statement</label>
                        <textarea
                          rows={2}
                          value={editFormData.problemStatement || ''}
                          onChange={(e) => setEditFormData((prev) => ({ ...prev, problemStatement: e.target.value }))}
                          className="w-full rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] p-2.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-semibold text-[#6B6687] mb-1">Solution & Product Vision</label>
                        <textarea
                          rows={2}
                          value={editFormData.solutionStatement || ''}
                          onChange={(e) => setEditFormData((prev) => ({ ...prev, solutionStatement: e.target.value }))}
                          className="w-full rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] p-2.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 border-t border-[#EAE4F7] bg-[#FAF8FF] px-6 py-3">
                      <button
                        type="button"
                        onClick={() => setEditingVentureId(null)}
                        className="rounded-lg border border-[#DDD6FE] bg-white px-3 py-1.5 text-xs font-semibold text-[#6B6687] hover:bg-[#F5F2FF]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={isSavingEdit}
                        onClick={handleSaveVentureEdits}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#5B21B6] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#4C1D95] shadow-xs disabled:opacity-60"
                      >
                        <Save className="h-3.5 w-3.5" />
                        <span>{isSavingEdit ? 'Saving Live...' : 'Save Changes In-Place'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Startup Dossier Modal / Full Inspection & In-Place Editing */}
              {inspectedVenture && (
                <div
                  role="dialog"
                  aria-modal="true"
                  className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs"
                >
                  <div className="relative flex max-h-[90vh] w-full max-w-4xl flex-col rounded-2xl bg-white shadow-2xl">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EAE4F7] px-6 py-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-[#16132B]">{inspectedVenture.name}</h3>
                          <span className="rounded-md bg-[#EDE9FE] px-2 py-0.5 text-xs font-semibold text-[#5B21B6]">
                            Stage {inspectedVenture.stageIndex} · {inspectedVenture.stageName}
                          </span>
                        </div>
                        <p className="text-xs text-[#6B6687] mt-0.5">{inspectedVenture.tagline}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        {onOpenVenturePitchDeck && (
                          <button
                            type="button"
                            onClick={() => onOpenVenturePitchDeck(inspectedVenture.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD6FE] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#5B21B6] hover:bg-[#F5F2FF] transition-colors"
                          >
                            <Presentation className="h-3.5 w-3.5" />
                            <span>Pitch Deck</span>
                          </button>
                        )}
                        {onOpenVentureVault && (
                          <button
                            type="button"
                            onClick={() => onOpenVentureVault(inspectedVenture.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD6FE] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#5B21B6] hover:bg-[#F5F2FF] transition-colors"
                          >
                            <FolderLock className="h-3.5 w-3.5" />
                            <span>Profile &amp; Vault</span>
                          </button>
                        )}
                        {onUpdateVentureDetails && (
                          <button
                            type="button"
                            onClick={() => handleStartEdit(inspectedVenture)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD6FE] bg-purple-50 px-3 py-1.5 text-xs font-semibold text-[#6D28D9] hover:bg-purple-100 transition-colors"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            <span>Edit In-Place</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setInspectingVentureId(null)}
                          className="rounded-lg p-1 text-[#6B6687] hover:bg-[#F5F2FF]"
                        >
                          <X className="h-5 w-5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex-1 overflow-y-auto p-6 space-y-6">
                      {/* Summary Grid */}
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 rounded-xl bg-[#FAF8FF] p-3.5 border border-[#EAE4F7] text-xs">
                        <div>
                          <p className="text-[11px] text-[#6B6687]">Founder / Lead</p>
                          <p className="font-semibold text-[#16132B]">{inspectedVenture.founderName || 'Founder'}</p>
                        </div>
                        <div>
                          <p className="text-[11px] text-[#6B6687]">Industry</p>
                          <p className="font-semibold text-[#16132B]">{inspectedVenture.industry}</p>
                        </div>
                        <div>
                          <p className="text-[11px] text-[#6B6687]">Discovery Interviews</p>
                          <p className="font-mono font-semibold tabular-nums text-[#16132B]">
                            {inspectedVenture.customerDiscoveryCount}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] text-[#6B6687]">Product Progress</p>
                          <p className="font-mono font-semibold tabular-nums text-[#16132B]">
                            {inspectedVenture.productProgressPct}%
                          </p>
                        </div>
                      </div>

                      {/* Problem, Solution & Drive Folder */}
                      {(inspectedVenture.problemStatement ||
                        inspectedVenture.solutionStatement ||
                        inspectedVenture.googleDriveLink) && (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
                          {inspectedVenture.problemStatement && (
                            <div className="rounded-xl border border-[#EAE4F7] bg-white p-3">
                              <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#6B6687]">
                                Problem Statement
                              </p>
                              <p className="mt-1 text-[#16132B] leading-relaxed">
                                {inspectedVenture.problemStatement}
                              </p>
                            </div>
                          )}
                          {inspectedVenture.solutionStatement && (
                            <div className="rounded-xl border border-[#EAE4F7] bg-white p-3">
                              <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#6B6687]">
                                Solution &amp; Vision
                              </p>
                              <p className="mt-1 text-[#16132B] leading-relaxed">
                                {inspectedVenture.solutionStatement}
                              </p>
                            </div>
                          )}
                          {inspectedVenture.googleDriveLink && (
                            <div className="sm:col-span-2 flex items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/50 px-3.5 py-2.5">
                              <div className="min-w-0">
                                <p className="text-[10.5px] font-bold uppercase tracking-wider text-indigo-900">
                                  Google Drive Folder (Default Access: thiyagarajanpraveen@gmail.com)
                                </p>
                                <p className="truncate font-mono text-[11px] text-indigo-700 mt-0.5">
                                  {inspectedVenture.googleDriveLink}
                                </p>
                              </div>
                              <a
                                href={inspectedVenture.googleDriveLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
                              >
                                <span>Open Drive</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Stage Gate Review Action Banner (if pending) */}
                      {inspectedVenture.stageGateStatus === 'pending_review' && (
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs">
                          <div>
                            <p className="font-bold text-amber-950">Stage Gate Advancement Requested</p>
                            <p className="text-[11px] text-amber-800">
                              Approve to advance {inspectedVenture.name} to Stage {inspectedVenture.stageIndex + 1}.
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onReviewStageGate('approved', inspectedVenture.id)}
                              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                            >
                              Approve Gate
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => onReviewStageGate('rejected', inspectedVenture.id)}
                              className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                            >
                              Return
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Startup Team Members Section */}
                      <div>
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                            Startup Team Members ({inspectedMembers.length})
                          </h4>
                          <span className="text-[10.5px] text-[#8B84A8]">
                            Add co-founders, builders, or advisors
                          </span>
                        </div>

                        {onAddTeamMember && (
                          <form
                            onSubmit={(e) => void handleDossierAddMember(e)}
                            className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-5 rounded-xl border border-[#EAE4F7] bg-[#FAF8FF] p-2.5"
                          >
                            <input
                              type="text"
                              required
                              value={dossierMemberName}
                              onChange={(e) => setDossierMemberName(e.target.value)}
                              placeholder="Member Name *"
                              className="rounded-lg border border-[#EAE4F7] bg-white px-2.5 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                            />
                            <input
                              type="email"
                              value={dossierMemberEmail}
                              onChange={(e) => setDossierMemberEmail(e.target.value)}
                              placeholder="Email (optional)"
                              className="rounded-lg border border-[#EAE4F7] bg-white px-2.5 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                            />
                            <input
                              type="text"
                              value={dossierMemberFunctionalRole}
                              onChange={(e) => setDossierMemberFunctionalRole(e.target.value)}
                              placeholder="Title (CTO, Design...)"
                              className="rounded-lg border border-[#EAE4F7] bg-white px-2.5 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                            />
                            <select
                              value={dossierMemberRole}
                              onChange={(e) =>
                                setDossierMemberRole(
                                  e.target.value as 'lead_founder' | 'cofounder' | 'advisor'
                                )
                              }
                              className="rounded-lg border border-[#EAE4F7] bg-white px-2 py-1.5 text-xs font-semibold text-[#16132B] outline-none focus:border-[#6D28D9]"
                            >
                              <option value="cofounder">Co-Founder</option>
                              <option value="advisor">Advisor</option>
                              <option value="lead_founder">Lead Founder</option>
                            </select>
                            <button
                              type="submit"
                              disabled={isBusy || !dossierMemberName.trim()}
                              className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#5B21B6] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#4C1D95] disabled:opacity-60"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>Add</span>
                            </button>
                          </form>
                        )}

                        {dossierTeamFeedback && (
                          <p className="mt-1.5 text-[11px] font-semibold text-emerald-700">
                            {dossierTeamFeedback}
                          </p>
                        )}
                        {dossierTeamError && (
                          <p className="mt-1.5 text-[11px] font-semibold text-rose-700">
                            {dossierTeamError}
                          </p>
                        )}

                        <div className="mt-2 space-y-1.5 max-h-44 overflow-y-auto">
                          {inspectedMembers.length === 0 ? (
                            <p className="text-xs text-[#6B6687]">
                              No team members linked to this startup yet.
                            </p>
                          ) : (
                            inspectedMembers.map((member) => (
                              <div
                                key={member.id}
                                className="flex items-center justify-between gap-2 rounded-lg border border-[#F3EEFC] bg-[#FAF8FF] p-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-semibold text-[#16132B]">
                                      {member.memberName || 'Team Member'}
                                    </span>
                                    <span className="rounded bg-[#EDE9FE] px-1.5 py-0.5 text-[10px] font-semibold text-[#5B21B6]">
                                      {member.role === 'lead_founder'
                                        ? 'Lead Founder'
                                        : member.role === 'cofounder'
                                          ? 'Co-Founder'
                                          : 'Advisor'}
                                    </span>
                                    {member.functionalRole && (
                                      <span className="rounded bg-white border border-[#EAE4F7] px-1.5 py-0.5 text-[10px] text-[#524C6B]">
                                        {member.functionalRole}
                                      </span>
                                    )}
                                  </div>
                                  {member.memberEmail && (
                                    <p className="text-[10.5px] text-[#6B6687] truncate">
                                      {member.memberEmail}
                                    </p>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setInviteRole('founder');
                                      setInviteVentureId(inspectedVenture.id);
                                      setInviteAssignedName(member.memberName || '');
                                      setInviteTargetEmail(member.memberEmail || '');
                                      setGeneratedInviteUrl(null);
                                      setInspectingVentureId(null);
                                      setActiveTab('invites');
                                    }}
                                    className="inline-flex items-center gap-1 rounded border border-[#DDD6FE] bg-white px-2 py-0.5 text-[10.5px] font-semibold text-[#5B21B6] hover:bg-[#EDE9FE]"
                                  >
                                    <Link2 className="h-3 w-3" />
                                    <span>Invite Link</span>
                                  </button>
                                  {onToggleTeamMemberStatus && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => void onToggleTeamMemberStatus(member.id)}
                                      className={`rounded px-2 py-0.5 text-[10.5px] font-semibold disabled:opacity-60 ${
                                        member.status === 'active'
                                          ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                          : 'bg-zinc-200 text-zinc-700 hover:bg-zinc-300'
                                      }`}
                                    >
                                      {member.status === 'active' ? 'Active' : 'Revoked'}
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      </div>

                      {/* Milestones Section (Interactive Toggle) */}
                      <div>
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                            Milestones ({inspectedMilestones.filter((m) => m.status === 'completed').length}/
                            {inspectedMilestones.length})
                          </h4>
                          <span className="text-[10.5px] text-[#8B84A8]">Click to toggle completion</span>
                        </div>
                        <div className="mt-2 space-y-1.5 max-h-48 overflow-y-auto">
                          {inspectedMilestones.length === 0 ? (
                            <p className="text-xs text-[#6B6687]">No milestones configured yet.</p>
                          ) : (
                            inspectedMilestones.map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                disabled={isBusy}
                                onClick={() => onToggleMilestone(m.id)}
                                className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#F3EEFC] bg-[#FAF8FF] p-2 text-left text-xs hover:border-[#C4B5FD] hover:bg-[#F5F2FF] transition-colors disabled:opacity-60"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {m.status === 'completed' ? (
                                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                                  ) : (
                                    <Circle className="h-4 w-4 shrink-0 text-[#8B84A8]" />
                                  )}
                                  <span
                                    className={`truncate ${
                                      m.status === 'completed'
                                        ? 'line-through text-[#6B6687]'
                                        : 'font-medium text-[#16132B]'
                                    }`}
                                  >
                                    {m.title}
                                  </span>
                                </div>
                                <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#5B21B6] border border-[#EAE4F7] shrink-0">
                                  Stage {m.stageIndex} · {m.status}
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      </div>

                      {/* Tasks Section (Interactive Toggle) */}
                      <div>
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                            Tasks ({inspectedTasks.length})
                          </h4>
                          <span className="text-[10.5px] text-[#8B84A8]">Click to toggle status</span>
                        </div>
                        <div className="mt-2 space-y-1.5 max-h-48 overflow-y-auto">
                          {inspectedTasks.length === 0 ? (
                            <p className="text-xs text-[#6B6687]">No tasks recorded yet.</p>
                          ) : (
                            inspectedTasks.map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                disabled={isBusy}
                                onClick={() => onToggleTask(t.id)}
                                className="flex w-full items-center justify-between gap-2 rounded-lg border border-[#F3EEFC] bg-[#FAF8FF] p-2 text-left text-xs hover:border-[#C4B5FD] hover:bg-[#F5F2FF] transition-colors disabled:opacity-60"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  {t.status === 'done' ? (
                                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#6D28D9]" />
                                  ) : (
                                    <Circle className="h-4 w-4 shrink-0 text-[#8B84A8]" />
                                  )}
                                  <span
                                    className={`truncate ${
                                      t.status === 'done' ? 'line-through text-[#6B6687]' : 'text-[#16132B]'
                                    }`}
                                  >
                                    {t.title}
                                  </span>
                                </div>
                                <span className="rounded bg-white px-1.5 py-0.5 text-[10px] text-[#6B6687] border border-[#EAE4F7] shrink-0">
                                  {t.status}
                                </span>
                              </button>
                            ))
                          )}
                        </div>
                      </div>

                      {/* Company Vault Documents Section */}
                      <div>
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                            Company Vault Documents ({inspectedCompanyDocs.length})
                          </h4>
                          {onOpenVentureVault && (
                            <button
                              type="button"
                              onClick={() => onOpenVentureVault(inspectedVenture.id)}
                              className="text-[11px] font-semibold text-[#6D28D9] hover:underline"
                            >
                              + Add / Manage Vault
                            </button>
                          )}
                        </div>
                        <div className="mt-2 space-y-1.5 max-h-44 overflow-y-auto">
                          {inspectedCompanyDocs.length === 0 ? (
                            <p className="text-xs text-[#6B6687]">
                              No incorporation, IP, or company vault documents uploaded yet.
                            </p>
                          ) : (
                            inspectedCompanyDocs.map((doc) => (
                              <div
                                key={doc.id}
                                className="flex items-center justify-between gap-2 rounded-lg border border-[#F3EEFC] bg-[#FAF8FF] p-2.5 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <p className="font-semibold text-[#16132B] truncate">{doc.title}</p>
                                    <span className="rounded bg-[#EDE9FE] px-1.5 py-0.5 text-[10px] font-semibold text-[#5B21B6]">
                                      {doc.docType}
                                    </span>
                                  </div>
                                  <p className="text-[10.5px] text-[#6B6687] truncate">
                                    Access: {doc.defaultAccessEmail}
                                    {doc.notes ? ` · ${doc.notes}` : ''}
                                  </p>
                                </div>
                                {doc.driveUrl && (
                                  <a
                                    href={doc.driveUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#DDD6FE] bg-white px-2 py-1 text-[11px] font-semibold text-[#5B21B6] hover:bg-[#EDE9FE]"
                                  >
                                    <span>Drive</span>
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                              </div>
                            ))
                          )}
                        </div>
                      </div>

                      {/* Evidence Submissions Section */}
                      <div>
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                          Evidence &amp; Proof ({inspectedEvidence.length})
                        </h4>
                        <div className="mt-2 space-y-2 max-h-48 overflow-y-auto">
                          {inspectedEvidence.length === 0 ? (
                            <p className="text-xs text-[#6B6687]">No evidence items submitted.</p>
                          ) : (
                            inspectedEvidence.map((ev) => (
                              <div
                                key={ev.id}
                                className="flex items-center justify-between gap-2 rounded-lg border border-[#F3EEFC] bg-[#FAF8FF] p-2.5 text-xs"
                              >
                                <div className="min-w-0">
                                  <p className="font-semibold text-[#16132B] truncate">{ev.title}</p>
                                  <p className="text-[11px] text-[#6B6687]">{ev.summary}</p>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <span className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#5B21B6] border border-[#EAE4F7]">
                                    {ev.verificationStatus}
                                  </span>
                                  {ev.verificationStatus !== 'verified' && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => onReviewEvidence(ev.id, 'verified')}
                                      className="rounded bg-emerald-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                                    >
                                      Verify
                                    </button>
                                  )}
                                  {ev.verificationStatus === 'pending_verification' && (
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => onReviewEvidence(ev.id, 'needs_revision')}
                                      className="rounded border border-rose-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                                    >
                                      Revise
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      </div>

                      {/* Expenses Section */}
                      <div>
                        <h4 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                          Recorded Expenses ({inspectedExpenses.length})
                        </h4>
                        <div className="mt-2 space-y-1.5 max-h-48 overflow-y-auto">
                          {inspectedExpenses.length === 0 ? (
                            <p className="text-xs text-[#6B6687]">No expenses recorded.</p>
                          ) : (
                            inspectedExpenses.map((exp) => (
                              <div
                                key={exp.id}
                                className="flex items-center justify-between gap-2 rounded-lg border border-[#F3EEFC] bg-[#FAF8FF] p-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <p className="font-medium text-[#16132B] truncate">{exp.title}</p>
                                  <p className="text-[10px] text-[#6B6687]">
                                    {new Date(exp.createdAt).toLocaleDateString()}
                                  </p>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="font-mono font-bold tabular-nums text-[#16132B]">
                                    {formatCurrencyInr(exp.amountCents, currencySymbol)}
                                  </span>
                                  {exp.approvalStatus === 'pending_human_approval' ? (
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => onReviewFinancial('expense', exp.id, 'approved')}
                                        className="rounded bg-emerald-600 px-2 py-0.5 text-[10.5px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                                      >
                                        Approve
                                      </button>
                                      <button
                                        type="button"
                                        disabled={isBusy}
                                        onClick={() => onReviewFinancial('expense', exp.id, 'rejected')}
                                        className="rounded border border-rose-200 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                                      >
                                        Reject
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="rounded bg-white px-1.5 py-0.5 text-[10px] text-[#6B6687] border border-[#EAE4F7]">
                                      {exp.approvalStatus}
                                    </span>
                                  )}
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="border-t border-[#EAE4F7] px-6 py-3 flex justify-end">
                      <button
                        type="button"
                        onClick={() => setInspectingVentureId(null)}
                        className="rounded-lg bg-[#5B21B6] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#4C1D95]"
                      >
                        Done
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: CONVERSATIONS & AUDITS */}
          {activeTab === 'conversations' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#EAE4F7] bg-white p-4 shadow-2xs">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                  All Conversational Check-Ins & Assistant Replies ({workspace.checkIns.length})
                </h3>
                <p className="text-xs text-[#6B6687] mt-0.5">
                  Complete ledger of every user check-in, prompt, assistant response, and generated action across the Venture Centre.
                </p>

                <div className="mt-4 space-y-3">
                  {workspace.checkIns.map((ci) => {
                    const vName = portfolioVentures.find((v) => v.id === ci.ventureId)?.name || 'Venture';
                    return (
                      <div
                        key={ci.id}
                        className="rounded-xl border border-[#EAE4F7] bg-[#FAF8FF] p-4 text-xs space-y-2 shadow-2xs"
                      >
                        <div className="flex items-center justify-between border-b border-[#F0EBF9] pb-2">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-[#16132B]">{ci.actorName || 'User'}</span>
                            <span className="rounded bg-[#EDE9FE] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#5B21B6]">
                              {ci.actorRole || 'founder'}
                            </span>
                            <span className="text-[#6B6687]">on</span>
                            <span className="font-semibold text-[#16132B]">{vName}</span>
                          </div>
                          <span className="text-[11px] text-[#6B6687]">
                            {new Date(ci.createdAt).toLocaleString()}
                          </span>
                        </div>

                        {/* Raw Message */}
                        <div>
                          <p className="text-[11px] font-semibold text-[#6B6687]">User Input:</p>
                          <p className="rounded-lg bg-white p-2.5 border border-[#EAE4F7] text-[#16132B] font-mono text-[11.5px]">
                            {ci.rawInput}
                          </p>
                        </div>

                        {/* AI Summary / Reply */}
                        <div>
                          <p className="text-[11px] font-semibold text-[#6B6687]">AI Analysis & Actions:</p>
                          <div className="rounded-lg bg-white p-2.5 border border-[#EAE4F7] text-[#524C6B] space-y-1">
                            <p>{ci.assistantReply || ci.aiSummary}</p>
                            {ci.nextBestAction && (
                              <p className="font-medium text-[#6D28D9]">
                                Next Best Action: {ci.nextBestAction}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: TEAM & ROLE ACCESS */}
          {activeTab === 'team' && (
            <div className="space-y-6">
              {/* Grant Staff Role Form */}
              <div className="rounded-2xl border border-[#EAE4F7] bg-white p-5 shadow-2xs">
                <div className="flex items-center gap-2">
                  <UserCheck className="h-4 w-4 text-[#6D28D9]" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                    Assign Staff Role (Facilitator, Coordinator, GIEC CEO, Admin)
                  </h3>
                </div>
                <form onSubmit={handleGrantStaffRole} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <input
                    type="email"
                    required
                    value={newStaffEmail}
                    onChange={(e) => setNewStaffEmail(e.target.value)}
                    placeholder="Staff Google email (e.g. mentor@cx.educationally.in)"
                    className="rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                  />
                  <input
                    type="text"
                    required
                    value={newStaffName}
                    onChange={(e) => setNewStaffName(e.target.value)}
                    placeholder="Staff Full Name"
                    className="rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                  />
                  <select
                    value={newStaffRole}
                    onChange={(e) =>
                      setNewStaffRole(e.target.value as Exclude<CanonicalFourRole, 'founder'>)
                    }
                    className="rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs font-semibold text-[#16132B] outline-none focus:border-[#6D28D9]"
                  >
                    {ASSIGNABLE_STAFF_ROLES.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                    <option value="admin">Super Admin</option>
                  </select>
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="rounded-lg bg-[#6D28D9] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#5B21B6] transition-colors"
                  >
                    Grant Role
                  </button>
                </form>
                {staffFeedback && (
                  <p className="mt-2 text-xs font-medium text-emerald-700">{staffFeedback}</p>
                )}
              </div>

              {/* Current Role Assignments Table */}
              <div className="rounded-2xl border border-[#EAE4F7] bg-white p-5 shadow-2xs">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                  Active Staff Directory & Role Assignments ({workspace.roleAssignments.length})
                </h3>
                <div className="mt-4 divide-y divide-[#F5F2FF]">
                  {workspace.roleAssignments.map((ra: RoleAssignment) => (
                    <div
                      key={ra.id}
                      className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="text-xs font-bold text-[#16132B]">{ra.assignedName}</p>
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10.5px] font-semibold ${
                              ra.status === 'active'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {ra.status}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#6B6687]">{ra.email}</p>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="rounded-lg bg-[#FAF8FF] border border-[#DDD6FE] px-2.5 py-1 text-xs font-semibold text-[#5B21B6]">
                          {ra.role}
                        </span>
                        {ra.status === 'active' ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onUpdateRoleAssignment(ra.id, { status: 'revoked' })}
                            className="rounded-lg border border-rose-200 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                          >
                            Revoke
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onUpdateRoleAssignment(ra.id, { status: 'active' })}
                            className="rounded-lg border border-emerald-200 px-2.5 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                          >
                            Reactivate
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: ATTENDANCE & OPERATIONS */}
          {activeTab === 'attendance' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#EAE4F7] bg-white p-5 shadow-2xs">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                    Cohort Session Attendance Records ({workspace.attendanceRecords.length})
                  </h3>
                  <span className="text-xs font-semibold text-[#6D28D9]">
                    Rate: {attendanceStats.ratePct}% ({attendanceStats.present} present, {attendanceStats.absent} absent)
                  </span>
                </div>

                <div className="mt-4 divide-y divide-[#F5F2FF]">
                  {workspace.attendanceRecords.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between py-2.5 text-xs"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[#16132B]">{att.sessionTitle}</span>
                          <span className="text-[11px] text-[#6B6687]">({att.sessionDate})</span>
                        </div>
                        <p className="text-[11px] text-[#524C6B]">
                          Startup: <span className="font-medium text-[#16132B]">{att.ventureName}</span> · Recorded by {att.recordedByName || att.recordedByRole}
                        </p>
                      </div>
                      <span
                        className={`rounded px-2 py-0.5 text-[10.5px] font-semibold ${
                          att.status === 'present'
                            ? 'bg-emerald-100 text-emerald-800'
                            : att.status === 'excused'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {att.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 6: FINANCIALS & EXPENDITURE */}
          {activeTab === 'financials' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#EAE4F7] bg-white p-5 shadow-2xs">
                <div className="flex items-center justify-between border-b border-[#F5F2FF] pb-3">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                      Venture Centre Financial Expenditure
                    </h3>
                    <p className="text-xs text-[#6B6687]">
                      All documented bills, invoices, and expense claims across startups.
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-emerald-700">
                      Total: {formatCurrencyInr(totalSpendPaise, currencySymbol)}
                    </p>
                    <p className="text-[10px] text-[#6B6687]">{pendingFinancials.length} pending human approval</p>
                  </div>
                </div>

                <div className="mt-4 divide-y divide-[#F5F2FF]">
                  {[...workspace.expenses.map((e) => ({ ...e, kind: 'expense' as const })), ...workspace.invoices.map((i) => ({ ...i, kind: 'invoice' as const }))].map((item) => {
                    const vName = portfolioVentures.find((v) => v.id === item.ventureId)?.name || 'Venture';
                    const isPending = item.approvalStatus === 'pending_human_approval';

                    return (
                      <div
                        key={item.id}
                        className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-[#16132B]">{item.title}</p>
                            <span className="rounded bg-[#FAF8FF] border border-[#DDD6FE] px-1.5 py-0.2 text-[10px] text-[#5B21B6] uppercase">
                              {item.kind}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#6B6687]">
                            Startup: <span className="font-medium text-[#16132B]">{vName}</span> · {new Date(item.createdAt).toLocaleDateString()}
                          </p>
                        </div>

                        <div className="flex items-center gap-3">
                          <span className="font-bold text-[#16132B]">
                            {formatCurrencyInr(item.amountCents, currencySymbol)}
                          </span>

                          {isPending ? (
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => onReviewFinancial(item.kind, item.id, 'approved')}
                                className="rounded bg-emerald-600 px-2 py-0.5 text-xs font-semibold text-white hover:bg-emerald-700"
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => onReviewFinancial(item.kind, item.id, 'rejected')}
                                className="rounded border border-rose-300 px-2 py-0.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                              >
                                Reject
                              </button>
                            </div>
                          ) : (
                            <span
                              className={`rounded px-2 py-0.5 text-[10.5px] font-semibold ${
                                item.approvalStatus === 'approved'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {item.approvalStatus}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 7: CENTRE CONFIGURATION */}
          {activeTab === 'settings' && (
            <div className="max-w-2xl rounded-2xl border border-[#EAE4F7] bg-white p-5 shadow-2xs space-y-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B6687]">
                Venture Centre & Cohort Settings
              </h3>
              <form onSubmit={handleSaveSettings} className="space-y-3 text-xs">
                <div>
                  <label className="block font-semibold text-[#16132B] mb-1">Venture Centre Name</label>
                  <input
                    type="text"
                    required
                    value={centreName}
                    onChange={(e) => setCentreName(e.target.value)}
                    className="w-full rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#16132B] mb-1">Active Cohort Name</label>
                  <input
                    type="text"
                    required
                    value={cohortName}
                    onChange={(e) => setCohortName(e.target.value)}
                    className="w-full rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-3 py-1.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={isBusy}
                  className="rounded-lg bg-[#6D28D9] px-4 py-1.5 font-semibold text-white hover:bg-[#5B21B6]"
                >
                  Save Centre Settings
                </button>
              </form>
              {settingsFeedback && (
                <p className="text-xs font-medium text-emerald-700">{settingsFeedback}</p>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
