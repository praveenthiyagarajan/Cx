import {
  AlertTriangle,
  Check,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import React, { useState } from 'react';
import { getStageByIndex, VENTURE_STAGES } from '../data/ventureStagesAndQuests';
import { buildApiUrl, parseApiJson } from '../lib/apiClient';
import { BLUEPRINT_LIMITS } from '../lib/validation';
import type {
  AIReportResponse,
  Activity,
  AuthMode,
  Report,
  VentureStageIndex,
  WorkspaceState,
} from '../types/ventureos';

interface VentureViewProps {
  workspace: WorkspaceState;
  mode: AuthMode;
  getIdToken: () => Promise<string | null>;
  onSelectVenture: (ventureId: string) => Promise<void>;
  onCreateVenture: (input: {
    name: string;
    tagline: string;
    industry: string;
    problemStatement: string;
    stageIndex: VentureStageIndex;
  }) => Promise<void>;
  onUpdateVentureProfile: (updates: {
    name: string;
    tagline: string;
    industry: string;
    problemStatement: string;
    businessSummary: string;
  }) => Promise<void>;
  onToggleMilestone: (milestoneId: string) => Promise<void>;
  onRequestStageReview: () => Promise<void>;
  onToggleTask: (taskId: string) => Promise<void>;
  onCorrectActivity: (activityId: string, updates: { title: string; outcome: string }) => Promise<void>;
  onSubmitEvidence: (input: { title: string; summary: string }) => Promise<void>;
  onSubmitFinancialEntry: (input: {
    kind: 'expense' | 'invoice';
    title: string;
    amountDollars: number;
  }) => Promise<void>;
  onSaveGeneratedReport: (report: AIReportResponse) => Promise<void>;
  onAddCollaborator: (input: { memberName: string; role: 'cofounder' | 'advisor' }) => Promise<void>;
  onToggleCollaborator: (membershipId: string) => Promise<void>;
  onRevertAudit: (auditId: string) => Promise<void>;
  onDismissAudit: (auditId: string) => Promise<void>;
  onToggleReminder?: (reminderId: string) => Promise<void>;
  onResolveReminderDate?: (reminderId: string, dueLabel: string) => Promise<void>;
  isBusy: boolean;
}

type VentureSubTab =
  | 'overview'
  | 'discovery'
  | 'product'
  | 'business'
  | 'evidence_reports'
  | 'team_approvals';

function formatHumanLabel(value: string): string {
  const map: Record<string, string> = {
    pending: 'Pending',
    in_progress: 'In Progress',
    completed: 'Completed',
    todo: 'To Do',
    done: 'Done',
    reverted: 'Reverted',
    customer_discovery: 'Customer Discovery',
    product: 'Product',
    business: 'Business',
    operations: 'Operations',
    mentorship: 'Mentorship',
    founder: 'Founder',
    ai_companion: 'AI Companion',
    human_reviewer: 'Programme Reviewer',
    facilitator: 'Chief Facilitator',
    system: 'System',
    mentor: 'Mentor',
    executed: 'Recorded',
    pending_human_approval: 'Awaiting Approval',
    approved: 'Approved',
    rejected: 'Declined',
    corrected: 'Corrected',
    pending_verification: 'Awaiting Verification',
    verified: 'Verified',
    needs_revision: 'Needs Revision',
    scheduled: 'Scheduled',
    needs_date_clarification: 'Needs Date Clarification',
    cancelled: 'Cancelled',
    lead_founder: 'Lead Founder',
    cofounder: 'Co-founder',
    advisor: 'Advisor',
    active: 'Active',
    revoked: 'Revoked',
    draft: 'Draft',
    published: 'Published',
  };
  return (
    map[value] ??
    value
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase())
  );
}

function downloadReportMarkdown(report: Report, ventureName: string) {
  const content = `# ${report.title}\nVenture: ${ventureName}\nStatus: ${formatHumanLabel(report.approvalStatus)}\nGenerated: ${new Date(report.createdAt).toLocaleString()}\n\n${report.summary ?? ''}\n`;
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${ventureName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-dossier.md`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const VentureView: React.FC<VentureViewProps> = ({
  workspace,
  mode,
  getIdToken,
  onSelectVenture,
  onCreateVenture,
  onUpdateVentureProfile,
  onToggleMilestone,
  onRequestStageReview,
  onToggleTask,
  onCorrectActivity,
  onSubmitEvidence,
  onSubmitFinancialEntry,
  onSaveGeneratedReport,
  onAddCollaborator,
  onToggleCollaborator,
  onRevertAudit,
  onDismissAudit,
  onToggleReminder,
  onResolveReminderDate,
  isBusy,
}) => {
  const [subTab, setSubTab] = useState<VentureSubTab>('overview');
  const [selectedStageView, setSelectedStageView] = useState<VentureStageIndex>(
    workspace.activeVenture?.stageIndex ?? 1
  );

  // New Venture modal
  const [showNewVentureModal, setShowNewVentureModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTagline, setNewTagline] = useState('');
  const [newIndustry, setNewIndustry] = useState('Software');
  const [newProblem, setNewProblem] = useState('');
  const [newStage, setNewStage] = useState<VentureStageIndex>(1);

  // Edit Venture Profile modal
  const [showEditVentureModal, setShowEditVentureModal] = useState(false);
  const [editVName, setEditVName] = useState('');
  const [editVTagline, setEditVTagline] = useState('');
  const [editVIndustry, setEditVIndustry] = useState('');
  const [editVProblem, setEditVProblem] = useState('');
  const [editVBusiness, setEditVBusiness] = useState('');

  // Activity edit
  const [editingActId, setEditingActId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editOutcome, setEditOutcome] = useState('');

  // Evidence form
  const [evTitle, setEvTitle] = useState('');
  const [evSummary, setEvSummary] = useState('');

  // Financial entry form
  const [finKind, setFinKind] = useState<'expense' | 'invoice'>('expense');
  const [finTitle, setFinTitle] = useState('');
  const [finAmount, setFinAmount] = useState('');

  // Collaborator form
  const [collabName, setCollabName] = useState('');
  const [collabRole, setCollabRole] = useState<'cofounder' | 'advisor'>('cofounder');

  // AI Report state
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  const activeVenture = workspace.activeVenture;
  if (!activeVenture) return null;

  const currentStageConfig = getStageByIndex(selectedStageView);
  const ventureMilestones = workspace.milestones.filter((m) => m.ventureId === activeVenture.id);
  const ventureTasks = workspace.tasks.filter(
    (t) => t.ventureId === activeVenture.id && t.status !== 'reverted'
  );
  const ventureActivities = workspace.activities.filter(
    (a) => a.ventureId === activeVenture.id && a.status !== 'reverted'
  );
  const ventureEvidence = workspace.evidence.filter((e) => e.ventureId === activeVenture.id);
  const ventureExpenses = workspace.expenses.filter((e) => e.ventureId === activeVenture.id);
  const ventureInvoices = workspace.invoices.filter((i) => i.ventureId === activeVenture.id);
  const ventureReports = workspace.reports.filter((r) => r.ventureId === activeVenture.id);
  const ventureMembers = workspace.memberships.filter((m) => m.ventureId === activeVenture.id);
  const ventureAudit = workspace.auditLogs.filter((l) => l.ventureId === activeVenture.id);
  const ventureObservations = workspace.observations.filter(
    (o) => o.ventureId === activeVenture.id
  );
  const ventureReminders = workspace.reminders.filter((r) => r.ventureId === activeVenture.id);
  const ventureCheckInsCount = workspace.checkIns.filter((c) => c.ventureId === activeVenture.id).length;
  const ventureSessions = workspace.mentorshipSessions.filter(
    (s) => s.ventureId === activeVenture.id
  );
  const ventureFeedback = workspace.feedbackList.filter((f) => f.ventureId === activeVenture.id);

  const openEditProfile = () => {
    setEditVName(activeVenture.name);
    setEditVTagline(activeVenture.tagline);
    setEditVIndustry(activeVenture.industry);
    setEditVProblem(activeVenture.problemStatement ?? '');
    setEditVBusiness(activeVenture.businessSummary ?? '');
    setShowEditVentureModal(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdateVentureProfile({
      name: editVName,
      tagline: editVTagline,
      industry: editVIndustry,
      problemStatement: editVProblem,
      businessSummary: editVBusiness,
    });
    setShowEditVentureModal(false);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newTagline.trim()) return;
    await onCreateVenture({
      name: newName.trim(),
      tagline: newTagline.trim(),
      industry: newIndustry.trim() || 'Technology',
      problemStatement: newProblem.trim(),
      stageIndex: newStage,
    });
    setNewName('');
    setNewTagline('');
    setNewProblem('');
    setShowNewVentureModal(false);
  };

  const handleGenerateDossier = async () => {
    setReportError(null);
    setIsGeneratingReport(true);
    try {
      const token = await getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      else if (mode === 'demo') headers['x-campusx-mode'] = 'demo';

      const resp = await fetch(buildApiUrl('/api/ai/report'), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          venture: activeVenture,
          stageRequirements: getStageByIndex(activeVenture.stageIndex),
          milestones: ventureMilestones,
          activities: ventureActivities.slice(0, 15),
          evidence: ventureEvidence,
          expenses: ventureExpenses,
          invoices: ventureInvoices,
          tasks: ventureTasks.slice(0, 15),
          checkInsCount: ventureCheckInsCount,
          mentorshipSessions: ventureSessions,
          feedbackList: ventureFeedback,
        }),
      });
      const data = await parseApiJson<AIReportResponse & { error?: string }>(
        resp,
        'Could not generate venture dossier.'
      );
      if (!resp.ok || !data.executiveSummary) {
        throw new Error(data.error || 'Could not generate venture dossier.');
      }
      await onSaveGeneratedReport(data);
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Unable to generate report.');
    } finally {
      setIsGeneratingReport(false);
    }
  };

  const startEdit = (act: Activity) => {
    setEditingActId(act.id);
    setEditTitle(act.title);
    setEditOutcome(act.outcome ?? '');
  };

  return (
    <div className="space-y-6">
      {/* Venture Header & Switcher */}
      <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <p className="text-xs font-medium text-zinc-500">
              {activeVenture.industry} · Stage {activeVenture.stageIndex} of 6
            </p>
            <h1 className="text-2xl font-bold text-zinc-900">{activeVenture.name}</h1>
            <p className="text-sm text-zinc-600">{activeVenture.tagline}</p>
            {activeVenture.problemStatement && (
              <p className="pt-1 text-xs leading-relaxed text-zinc-500 max-w-2xl">
                {activeVenture.problemStatement}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {workspace.ventures.length > 1 && (
              <select
                aria-label="Switch active venture"
                value={activeVenture.id}
                onChange={(e) => onSelectVenture(e.target.value)}
                className="min-h-[42px] rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3 py-2 text-xs font-medium text-zinc-800"
              >
                {workspace.ventures.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={openEditProfile}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3.5 py-2 text-xs font-semibold text-zinc-700 hover:bg-[#FAF8FF]"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>Edit Venture</span>
            </button>

            <button
              type="button"
              onClick={() => setShowNewVentureModal(true)}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#EDE9FE] px-3.5 py-2 text-xs font-semibold text-[#4C1D95] hover:bg-[#DDD6FE]"
            >
              <Plus className="h-4 w-4" />
              <span>New Venture</span>
            </button>
          </div>
        </div>

        {/* 6 Venture Workspace Sub-Tabs */}
        <div className="mt-5 flex gap-1 overflow-x-auto rounded-2xl bg-[#F2ECFF] p-1">
          {(
            [
              { id: 'overview', label: 'Overview' },
              { id: 'discovery', label: 'Discovery' },
              { id: 'product', label: 'Product' },
              { id: 'business', label: 'Business' },
              { id: 'evidence_reports', label: 'Evidence & Reports' },
              { id: 'team_approvals', label: 'Team & Approvals' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`min-h-[40px] flex-1 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                subTab === tab.id
                  ? 'bg-white text-[#4C1D95] shadow-sm'
                  : 'text-zinc-600 hover:text-zinc-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      {/* 1. Overview & 6-Stage Lifecycle */}
      {subTab === 'overview' && (
        <div className="space-y-6">
          <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-zinc-900">
                  6-Stage Venture Lifecycle
                </h2>
                <p className="text-xs text-zinc-500">
                  Stage progression always requires human review and verified evidence.
                </p>
              </div>
              {activeVenture.stageIndex < 6 && (
                <button
                  type="button"
                  disabled={isBusy || activeVenture.stageGateStatus === 'pending_review'}
                  onClick={onRequestStageReview}
                  className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#6D28D9] px-4 py-2 text-xs font-semibold text-white hover:bg-[#4C1D95] disabled:opacity-60 whitespace-nowrap"
                >
                  <ShieldCheck className="h-4 w-4" />
                  <span>
                    {activeVenture.stageGateStatus === 'pending_review'
                      ? 'Stage review requested'
                      : 'Request Stage Review'}
                  </span>
                </button>
              )}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {VENTURE_STAGES.map((stage) => {
                const isCurrent = stage.index === activeVenture.stageIndex;
                const isSelected = stage.index === selectedStageView;
                const isLockedFuture = stage.index > activeVenture.stageIndex;
                return (
                  <button
                    key={stage.id}
                    type="button"
                    onClick={() => setSelectedStageView(stage.index)}
                    className={`rounded-2xl border p-3 text-left transition-colors min-h-[76px] flex flex-col justify-between ${
                      isSelected
                        ? 'border-[#5B21B6] bg-[#EDE9FE]/55'
                        : 'border-[#EAE4F7] bg-[#FAF8FF] hover:bg-[#F2ECFF]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-[11px] font-mono text-zinc-500">
                      <span>0{stage.index}</span>
                      {isLockedFuture ? (
                        <Lock className="h-3 w-3 text-zinc-400" />
                      ) : isCurrent ? (
                        <span className="text-[#5B21B6] font-sans font-semibold">Current</span>
                      ) : (
                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                      )}
                    </div>
                    <p className="mt-1.5 text-xs font-semibold leading-snug text-zinc-900">
                      {stage.name}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Selected Stage Configurable Criteria */}
            <div className="mt-5 rounded-2xl bg-[#FAF8FF] p-4 sm:p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">
                  Stage {currentStageConfig.index}: {currentStageConfig.name}
                </h3>
                <p className="mt-1 text-xs leading-relaxed text-zinc-600">
                  {currentStageConfig.summary}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <p className="text-xs font-semibold text-zinc-700">Evidence Requirements</p>
                  <ul className="mt-1.5 space-y-1 text-xs text-zinc-600">
                    {currentStageConfig.evidenceRequirements.map((req, idx) => (
                      <li key={idx}>• {req}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <p className="text-xs font-semibold text-zinc-700">Human Review Criteria</p>
                  <ul className="mt-1.5 space-y-1 text-xs text-zinc-600">
                    {currentStageConfig.reviewCriteria.map((crit, idx) => (
                      <li key={idx}>• {crit}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-zinc-900">Stage Milestones</h2>
                <p className="text-xs text-zinc-500">Tap a milestone to update its completion state.</p>
              </div>
              <span className="font-mono text-xs text-zinc-500">
                {ventureMilestones.filter((m) => m.status === 'completed').length}/
                {ventureMilestones.length} done
              </span>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-2.5 md:grid-cols-2">
              {ventureMilestones.map((ms) => (
                <button
                  key={ms.id}
                  type="button"
                  disabled={isBusy}
                  onClick={() => onToggleMilestone(ms.id)}
                  className="rounded-2xl bg-[#FAF8FF] p-3.5 text-left transition-colors hover:bg-[#F2ECFF]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2.5">
                      <span
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                          ms.status === 'completed'
                            ? 'border-[#5B21B6] bg-[#6D28D9] text-white'
                            : ms.status === 'in_progress'
                              ? 'border-[#6D28D9] bg-[#EDE9FE] text-[#4C1D95]'
                              : 'border-zinc-300 bg-white'
                        }`}
                      >
                        {ms.status === 'completed' && <Check className="h-3.5 w-3.5" />}
                      </span>
                      <p className="text-sm font-medium text-zinc-900">{ms.title}</p>
                    </div>
                    <span className="text-xs font-medium text-[#5B21B6] shrink-0">
                      {formatHumanLabel(ms.status)}
                    </span>
                  </div>
                  {ms.evidenceRequired && (
                    <p className="mt-1.5 pl-7 text-xs text-zinc-500">
                      Evidence: {ms.evidenceRequired}
                    </p>
                  )}
                </button>
              ))}
            </div>
          </section>

          {(ventureObservations.length > 0 || ventureReminders.length > 0) && (
            <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-zinc-900">
                  Mentor & Facilitator Observations & Reminders
                </h2>
                <p className="text-xs text-zinc-500">
                  Role-attributed notes and follow-ups preserved alongside your founder log.
                </p>
              </div>
              {ventureObservations.length > 0 && (
                <div className="space-y-2">
                  {ventureObservations.map((obs) => (
                    <div key={obs.id} className="rounded-2xl bg-[#FAF8FF] p-3.5">
                      <p className="text-[11px] font-semibold text-[#6D28D9]">
                        {obs.actorName || formatHumanLabel(obs.actorRole)} ·{' '}
                        {new Date(obs.createdAt).toLocaleDateString()}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-zinc-800">{obs.note}</p>
                    </div>
                  ))}
                </div>
              )}
              {ventureReminders.length > 0 && (
                <div className="space-y-2">
                  {ventureReminders.map((rem) => (
                    <div
                      key={rem.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#FAF8FF] p-3.5"
                    >
                      <div>
                        <p
                          className={`text-sm font-medium ${
                            rem.status === 'completed'
                              ? 'line-through text-zinc-400'
                              : 'text-zinc-900'
                          }`}
                        >
                          {rem.title}
                        </p>
                        <p className="text-[11px] text-zinc-500">
                          {rem.dueLabel} · {formatHumanLabel(rem.status)} ·{' '}
                          {rem.actorName || formatHumanLabel(rem.actorRole ?? 'founder')}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {rem.status === 'needs_date_clarification' && onResolveReminderDate && (
                          <button
                            type="button"
                            onClick={() => void onResolveReminderDate(rem.id, 'Next Tuesday 10:00 AM')}
                            className="rounded-xl border border-[#DDD6FE] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#5B21B6]"
                          >
                            Set Date
                          </button>
                        )}
                        {onToggleReminder && (
                          <button
                            type="button"
                            onClick={() => void onToggleReminder(rem.id)}
                            className="rounded-xl bg-[#EDE9FE] px-2.5 py-1 text-[11px] font-semibold text-[#4C1D95]"
                          >
                            {rem.status === 'completed' ? 'Reopen' : 'Done'}
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* 2 & 3. Category Views: Discovery / Product */}
      {(subTab === 'discovery' || subTab === 'product') && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6">
            <h2 className="text-base font-semibold text-zinc-900">
              {subTab === 'discovery'
                ? 'Customer Discovery Activities'
                : 'Product Development Activities'}
            </h2>

            <div className="mt-4 space-y-3">
              {ventureActivities
                .filter((a) =>
                  subTab === 'discovery'
                    ? a.category === 'customer_discovery'
                    : a.category === 'product'
                )
                .map((act) => (
                  <div key={act.id} className="rounded-2xl bg-[#FAF8FF] p-3.5">
                    {editingActId === act.id ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-sm"
                        />
                        <input
                          type="text"
                          value={editOutcome}
                          onChange={(e) => setEditOutcome(e.target.value)}
                          className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-1.5 text-xs"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await onCorrectActivity(act.id, {
                                title: editTitle,
                                outcome: editOutcome,
                              });
                              setEditingActId(null);
                            }}
                            className="rounded-xl bg-[#6D28D9] px-3 py-1.5 text-xs font-medium text-white"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingActId(null)}
                            className="px-2 text-xs text-zinc-600"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-medium text-zinc-900">{act.title}</p>
                          {act.outcome && (
                            <p className="mt-0.5 text-xs text-zinc-600">{act.outcome}</p>
                          )}
                          <p className="mt-1 text-[11px] text-zinc-500">
                            By {act.actorName || formatHumanLabel(act.source)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => startEdit(act)}
                          aria-label="Edit activity"
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-white"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))}

              {ventureActivities.filter((a) =>
                subTab === 'discovery'
                  ? a.category === 'customer_discovery'
                  : a.category === 'product'
              ).length === 0 && (
                <p className="text-sm text-zinc-500">
                  No entries in this category yet. Log an update in Check-in to record progress.
                </p>
              )}
            </div>
          </section>

          <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6">
            <h2 className="text-base font-semibold text-zinc-900">Tasks</h2>
            <div className="mt-4 space-y-2.5">
              {ventureTasks.length === 0 ? (
                <p className="text-sm text-zinc-500">No tasks recorded yet.</p>
              ) : (
                ventureTasks.map((task) => (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => onToggleTask(task.id)}
                    className="flex w-full min-h-[44px] items-start gap-3 rounded-2xl bg-[#FAF8FF] p-3 text-left"
                  >
                    <span
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                        task.status === 'done'
                          ? 'border-[#5B21B6] bg-[#6D28D9] text-white'
                          : 'border-zinc-300 bg-white'
                      }`}
                    >
                      {task.status === 'done' && <Check className="h-3.5 w-3.5" />}
                    </span>
                    <div>
                      <p
                        className={`text-sm ${
                          task.status === 'done' ? 'line-through text-zinc-400' : 'text-zinc-900'
                        }`}
                      >
                        {task.title}
                      </p>
                      <p className="text-[11px] text-zinc-500">
                        {formatHumanLabel(task.category)} · {task.actorName || formatHumanLabel(task.source)}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* 4. Business, Expenses & Invoices */}
      {subTab === 'business' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="text-base font-semibold text-zinc-900">Business & Commercial Progress</h2>
              {activeVenture.businessSummary && (
                <p className="mt-1.5 text-sm text-zinc-600">{activeVenture.businessSummary}</p>
              )}
            </div>

            <div className="space-y-2.5">
              {ventureActivities
                .filter((a) => a.category === 'business')
                .map((act) => (
                  <div key={act.id} className="rounded-2xl bg-[#FAF8FF] p-3.5">
                    <p className="text-sm font-medium text-zinc-900">{act.title}</p>
                    {act.outcome && <p className="mt-0.5 text-xs text-zinc-600">{act.outcome}</p>}
                  </div>
                ))}
              {ventureActivities.filter((a) => a.category === 'business').length === 0 && (
                <p className="text-sm text-zinc-500">
                  No commercial milestones logged yet. Mention pilot contracts, pricing, or sales in
                  Check-in.
                </p>
              )}
            </div>
          </section>

          <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <FileSpreadsheet className="h-4 w-4 text-[#5B21B6]" />
              <h2 className="text-base font-semibold text-zinc-900">Expenses & Invoices</h2>
            </div>
            <p className="text-xs text-zinc-500">
              All financial items enter human review with the Finance Office before approval.
            </p>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const parsed = Number.parseFloat(finAmount);
                if (!finTitle.trim() || !Number.isFinite(parsed) || parsed < 0) return;
                await onSubmitFinancialEntry({
                  kind: finKind,
                  title: finTitle.trim(),
                  amountDollars: parsed,
                });
                setFinTitle('');
                setFinAmount('');
              }}
              className="grid grid-cols-1 gap-2 sm:grid-cols-12"
            >
              <select
                aria-label="Entry type"
                value={finKind}
                onChange={(e) => setFinKind(e.target.value as 'expense' | 'invoice')}
                className="sm:col-span-3 min-h-[40px] rounded-xl border border-zinc-200 bg-[#FAF8FF] px-2.5 text-xs font-medium"
              >
                <option value="expense">Expense</option>
                <option value="invoice">Invoice</option>
              </select>
              <input
                type="text"
                required
                maxLength={140}
                value={finTitle}
                onChange={(e) => setFinTitle(e.target.value)}
                placeholder="Item or vendor"
                className="sm:col-span-5 min-h-[40px] rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3 text-xs"
              />
              <input
                type="number"
                required
                min="0"
                step="0.01"
                value={finAmount}
                onChange={(e) => setFinAmount(e.target.value)}
                placeholder="Amount"
                className="sm:col-span-2 min-h-[40px] rounded-xl border border-zinc-200 bg-[#FAF8FF] px-2.5 text-xs"
              />
              <button
                type="submit"
                disabled={isBusy}
                className="sm:col-span-2 min-h-[40px] rounded-xl bg-[#6D28D9] px-3 text-xs font-semibold text-white hover:bg-[#4C1D95] disabled:opacity-60"
              >
                Submit
              </button>
            </form>

            <div className="space-y-2">
              {ventureExpenses.map((exp) => (
                <div
                  key={exp.id}
                  className="flex items-center justify-between gap-2 rounded-2xl bg-[#FAF8FF] p-3"
                >
                  <div>
                    <p className="text-sm font-medium text-zinc-900">Expense: {exp.title}</p>
                    <p className="text-[11px] text-zinc-500">
                      {formatHumanLabel(exp.approvalStatus)}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-zinc-800">
                    ${(exp.amountCents / 100).toFixed(2)}
                  </span>
                </div>
              ))}
              {ventureInvoices.map((inv) => (
                <div
                  key={inv.id}
                  className="flex items-center justify-between gap-2 rounded-2xl bg-[#FAF8FF] p-3"
                >
                  <div>
                    <p className="text-sm font-medium text-zinc-900">Invoice: {inv.title}</p>
                    <p className="text-[11px] text-zinc-500">
                      {formatHumanLabel(inv.approvalStatus)}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-zinc-800">
                    ${(inv.amountCents / 100).toFixed(2)}
                  </span>
                </div>
              ))}
              {ventureExpenses.length === 0 && ventureInvoices.length === 0 && (
                <p className="text-xs text-zinc-500">No expenses or invoices submitted yet.</p>
              )}
            </div>
          </section>
        </div>
      )}

      {/* 5. Evidence Locker & Automated Reports / Gap Analysis */}
      {subTab === 'evidence_reports' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
            <div className="flex items-center gap-2">
              <FileCheck2 className="h-4 w-4 text-[#5B21B6]" />
              <h2 className="text-base font-semibold text-zinc-900">Evidence Locker</h2>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!evTitle.trim()) return;
                await onSubmitEvidence({ title: evTitle.trim(), summary: evSummary.trim() });
                setEvTitle('');
                setEvSummary('');
              }}
              className="space-y-2 rounded-2xl bg-[#FAF8FF] p-3.5"
            >
              <input
                type="text"
                required
                maxLength={BLUEPRINT_LIMITS.TITLE_MAX}
                value={evTitle}
                onChange={(e) => setEvTitle(e.target.value)}
                placeholder="Evidence title (e.g. Customer interview log #1)"
                className="w-full min-h-[40px] rounded-xl border border-zinc-200 bg-white px-3 text-xs"
              />
              <input
                type="text"
                maxLength={BLUEPRINT_LIMITS.SUMMARY_MAX}
                value={evSummary}
                onChange={(e) => setEvSummary(e.target.value)}
                placeholder="Brief note on what this proves..."
                className="w-full min-h-[40px] rounded-xl border border-zinc-200 bg-white px-3 text-xs"
              />
              <button
                type="submit"
                disabled={isBusy}
                className="min-h-[38px] rounded-xl bg-[#EDE9FE] px-3.5 py-1.5 text-xs font-semibold text-[#4C1D95] hover:bg-[#DDD6FE]"
              >
                Submit for Verification
              </button>
            </form>

            {ventureEvidence.length === 0 ? (
              <p className="text-sm text-zinc-500">
                Attach receipts, prototypes, PDFs, or CSV logs in Check-in or add evidence above.
              </p>
            ) : (
              <div className="space-y-2.5">
                {ventureEvidence.map((ev) => (
                  <div key={ev.id} className="rounded-2xl bg-[#FAF8FF] p-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-medium text-zinc-900">{ev.title}</p>
                      <span
                        className={`text-[11px] font-semibold shrink-0 ${
                          ev.verificationStatus === 'verified'
                            ? 'text-emerald-700'
                            : ev.verificationStatus === 'needs_revision'
                              ? 'text-rose-700'
                              : 'text-amber-800'
                        }`}
                      >
                        {formatHumanLabel(ev.verificationStatus)}
                      </span>
                    </div>
                    {ev.summary && <p className="mt-1 text-xs text-zinc-600">{ev.summary}</p>}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-[#5B21B6]" />
                <h2 className="text-base font-semibold text-zinc-900">
                  Venture Dossier & Gap Analysis
                </h2>
              </div>
              <button
                type="button"
                disabled={isGeneratingReport || isBusy}
                onClick={handleGenerateDossier}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#6D28D9] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#4C1D95] disabled:opacity-60"
              >
                {isGeneratingReport ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>{isGeneratingReport ? 'Analyzing...' : 'Generate Report'}</span>
              </button>
            </div>

            <p className="text-xs text-zinc-500">
              AI builds dossiers strictly from recorded data and flags missing stage readiness items
              without inventing metrics.
            </p>

            {reportError && (
              <div className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                {reportError}
              </div>
            )}

            {ventureReports.length === 0 ? (
              <p className="text-sm text-zinc-500">
                No dossiers generated yet. Click Generate Report to compile an executive summary and
                missing-information audit.
              </p>
            ) : (
              <div className="space-y-3">
                {ventureReports.map((rep) => (
                  <article key={rep.id} className="rounded-2xl bg-[#FAF8FF] p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-zinc-900">{rep.title}</p>
                        <p className="text-[11px] text-[#5B21B6] font-medium">
                          {formatHumanLabel(rep.approvalStatus)} ·{' '}
                          {new Date(rep.createdAt).toLocaleDateString()}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => downloadReportMarkdown(rep, activeVenture.name)}
                        aria-label="Download report"
                        className="inline-flex items-center gap-1 rounded-xl border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-[#EDE9FE]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>Export</span>
                      </button>
                    </div>

                    {rep.missingGaps && rep.missingGaps.length > 0 && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-2.5 space-y-1">
                        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-900">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>Missing Information & Stage Gaps</span>
                        </p>
                        <ul className="space-y-0.5 text-xs text-amber-900">
                          {rep.missingGaps.map((g, idx) => (
                            <li key={idx}>• {g}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {rep.summary && (
                      <p className="whitespace-pre-line text-xs leading-relaxed text-zinc-700">
                        {rep.summary}
                      </p>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* 6. Team Collaborators & Governance Audit Trail */}
      {subTab === 'team_approvals' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 lg:col-span-5 space-y-4">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#5B21B6]" />
              <h2 className="text-base font-semibold text-zinc-900">Founding Team & Advisors</h2>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!collabName.trim()) return;
                await onAddCollaborator({ memberName: collabName.trim(), role: collabRole });
                setCollabName('');
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                type="text"
                required
                maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                value={collabName}
                onChange={(e) => setCollabName(e.target.value)}
                placeholder="Co-founder or advisor name"
                className="flex-1 min-w-[140px] min-h-[40px] rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3 text-xs"
              />
              <select
                aria-label="Collaborator role"
                value={collabRole}
                onChange={(e) => setCollabRole(e.target.value as 'cofounder' | 'advisor')}
                className="min-h-[40px] rounded-xl border border-zinc-200 bg-[#FAF8FF] px-2.5 text-xs font-medium"
              >
                <option value="cofounder">Co-founder</option>
                <option value="advisor">Advisor</option>
              </select>
              <button
                type="submit"
                disabled={isBusy}
                className="min-h-[40px] rounded-xl bg-[#EDE9FE] px-3.5 text-xs font-semibold text-[#4C1D95] hover:bg-[#DDD6FE]"
              >
                Add
              </button>
            </form>

            <div className="space-y-2.5">
              {ventureMembers.map((mem) => (
                <div
                  key={mem.id}
                  className="flex items-center justify-between gap-2 rounded-2xl bg-[#FAF8FF] p-3"
                >
                  <div>
                    <p className="text-sm font-medium text-zinc-900">
                      {mem.memberName || workspace.founder?.name || 'Team Member'}
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      {formatHumanLabel(mem.role)} · {formatHumanLabel(mem.status)}
                    </p>
                  </div>
                  {mem.role !== 'lead_founder' && (
                    <button
                      type="button"
                      onClick={() => onToggleCollaborator(mem.id)}
                      className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100"
                    >
                      {mem.status === 'active' ? 'Revoke' : 'Restore'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-3xl border border-[#EAE4F7] bg-white p-5 sm:p-6 lg:col-span-7">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-700" />
              <h2 className="text-base font-semibold text-zinc-900">AI Autonomy & Audit Trail</h2>
            </div>
            <p className="mt-1 text-xs text-zinc-600">
              Every AI-created action is timestamped and reversible. High-stakes actions stay locked
              until approved by a human reviewer.
            </p>

            <div className="mt-4 divide-y divide-zinc-100">
              {ventureAudit.length === 0 ? (
                <p className="py-4 text-sm text-zinc-500">No audit entries recorded yet.</p>
              ) : (
                ventureAudit.map((log) => (
                  <div key={log.id} className="py-3.5 flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-zinc-900">{log.summary}</p>
                      <p className="text-xs text-zinc-500 tabular-nums">
                        {log.actorName || formatHumanLabel(log.source)} ·{' '}
                        {formatHumanLabel(log.status)} ·{' '}
                        {new Date(log.createdAt).toLocaleString()}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {log.reversible && log.status === 'executed' && (
                        <button
                          type="button"
                          onClick={() => onRevertAudit(log.id)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-rose-50 hover:text-rose-700"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Revert</span>
                        </button>
                      )}
                      {log.status === 'pending_human_approval' && (
                        <button
                          type="button"
                          onClick={() => onDismissAudit(log.id)}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-100"
                        >
                          <span>Withdraw</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}

      {/* Edit Venture Profile Modal */}
      {showEditVentureModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-zinc-950/40 backdrop-blur-sm sm:items-center sm:p-4">
          <form
            onSubmit={handleSaveProfile}
            className="w-full max-w-lg rounded-t-3xl bg-white p-6 shadow-xl sm:rounded-3xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-zinc-900">Edit Venture Profile</h2>
              <button
                type="button"
                onClick={() => setShowEditVentureModal(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100"
                aria-label="Close edit modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                required
                maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                value={editVName}
                onChange={(e) => setEditVName(e.target.value)}
                placeholder="Venture name"
                className="min-h-[44px] rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3.5 py-2 text-sm"
              />
              <input
                type="text"
                required
                maxLength={BLUEPRINT_LIMITS.INDUSTRY_MAX}
                value={editVIndustry}
                onChange={(e) => setEditVIndustry(e.target.value)}
                placeholder="Sector"
                className="min-h-[44px] rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3.5 py-2 text-sm"
              />
            </div>

            <input
              type="text"
              required
              maxLength={BLUEPRINT_LIMITS.TAGLINE_MAX}
              value={editVTagline}
              onChange={(e) => setEditVTagline(e.target.value)}
              placeholder="One-line tagline"
              className="w-full min-h-[44px] rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3.5 py-2 text-sm"
            />

            <textarea
              rows={2}
              maxLength={BLUEPRINT_LIMITS.PROBLEM_MAX}
              value={editVProblem}
              onChange={(e) => setEditVProblem(e.target.value)}
              placeholder="Core problem statement"
              className="w-full rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3.5 py-2 text-sm"
            />

            <textarea
              rows={2}
              maxLength={300}
              value={editVBusiness}
              onChange={(e) => setEditVBusiness(e.target.value)}
              placeholder="Business & GTM summary"
              className="w-full rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3.5 py-2 text-sm"
            />

            <button
              type="submit"
              disabled={isBusy}
              className="w-full min-h-[46px] rounded-2xl bg-[#6D28D9] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#4C1D95] disabled:opacity-60"
            >
              {isBusy ? 'Saving...' : 'Save Venture Record'}
            </button>
          </form>
        </div>
      )}

      {/* New Venture Modal */}
      {showNewVentureModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-zinc-950/40 backdrop-blur-sm sm:items-center sm:p-4">
          <form
            onSubmit={handleCreateSubmit}
            className="w-full max-w-lg rounded-t-3xl bg-white p-6 shadow-xl sm:rounded-3xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-zinc-900">Create New Venture</h2>
              <button
                type="button"
                onClick={() => setShowNewVentureModal(false)}
                className="flex h-10 w-10 items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                required
                maxLength={BLUEPRINT_LIMITS.NAME_MAX}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Venture name"
                className="min-h-[44px] rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3.5 py-2 text-sm"
              />
              <input
                type="text"
                maxLength={BLUEPRINT_LIMITS.INDUSTRY_MAX}
                value={newIndustry}
                onChange={(e) => setNewIndustry(e.target.value)}
                placeholder="Sector"
                className="min-h-[44px] rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3.5 py-2 text-sm"
              />
            </div>

            <input
              type="text"
              required
              maxLength={BLUEPRINT_LIMITS.TAGLINE_MAX}
              value={newTagline}
              onChange={(e) => setNewTagline(e.target.value)}
              placeholder="One-line description"
              className="w-full min-h-[44px] rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3.5 py-2 text-sm"
            />

            <textarea
              rows={2}
              maxLength={BLUEPRINT_LIMITS.PROBLEM_MAX}
              value={newProblem}
              onChange={(e) => setNewProblem(e.target.value)}
              placeholder="Core customer problem (optional)"
              className="w-full rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3.5 py-2 text-sm"
            />

            <select
              value={newStage}
              onChange={(e) => setNewStage(Number(e.target.value) as VentureStageIndex)}
              className="w-full min-h-[44px] rounded-xl border border-zinc-200 bg-[#FAF8FF] px-3.5 py-2 text-sm"
            >
              {VENTURE_STAGES.map((s) => (
                <option key={s.id} value={s.index}>
                  Stage {s.index}: {s.name}
                </option>
              ))}
            </select>

            <button
              type="submit"
              disabled={isBusy}
              className="w-full min-h-[46px] rounded-2xl bg-[#6D28D9] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#4C1D95] disabled:opacity-60"
            >
              {isBusy ? 'Creating...' : 'Create Venture'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
