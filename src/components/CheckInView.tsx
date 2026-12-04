import {
  AlertTriangle,
  BarChart3,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  FileSpreadsheet,
  FileText,
  Film,
  FlaskConical,
  Loader2,
  Pencil,
  RotateCcw,
  Settings,
  ShieldAlert,
  ShoppingCart,
  Star,
  Target,
  Trophy,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AIStructuredRow,
  Activity,
  AttachmentKind,
  AuditLog,
  AuthMode,
  CheckIn,
  WorkspaceState,
} from '../types/ventureos';
import { CampusXMark } from './CampusXLogo';
import { ChatComposer, type ComposerSubmitPayload } from './ChatComposer';

export interface PendingCheckInSubmission {
  rawInput: string;
  attachmentPreview?: string;
  attachmentName?: string;
  attachmentKind?: AttachmentKind;
  createdAt: string;
}

interface CheckInViewProps {
  workspace: WorkspaceState;
  mode: AuthMode;
  getIdToken: () => Promise<string | null>;
  pendingSubmission: PendingCheckInSubmission | null;
  isAnalyzing: boolean;
  analysisError: string | null;
  onSubmitUpdate: (payload: ComposerSubmitPayload) => Promise<void>;
  onCorrectActivity: (activityId: string, updates: { title: string; outcome: string }) => Promise<void>;
  onRevertAudit: (auditId: string) => Promise<void>;
  onOpenApprovals: () => void;
  onSelectVenture?: (ventureId: string) => Promise<void>;
}

function formatClockTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return 'Just now';
  }
}

function renderRowIcon(kind: AIStructuredRow['kind']) {
  switch (kind) {
    case 'activity':
      return <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />;
    case 'purchase':
      return <ShoppingCart className="h-4 w-4 text-zinc-700 shrink-0" />;
    case 'execution':
      return <Settings className="h-4 w-4 text-zinc-700 shrink-0" />;
    case 'testing':
      return <FlaskConical className="h-4 w-4 text-zinc-700 shrink-0" />;
    case 'issue':
      return <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />;
  }
}

function buildFallbackRows(ci: CheckIn, linkedActivities: Activity[]): AIStructuredRow[] {
  if (ci.structuredRows && ci.structuredRows.length > 0) {
    return ci.structuredRows;
  }
  const rows: AIStructuredRow[] = linkedActivities.map((act, idx) => ({
    kind: idx === 0 ? 'activity' : 'execution',
    label: idx === 0 ? 'Activity' : 'Execution',
    detail: act.outcome ? `${act.title} — ${act.outcome}` : act.title,
  }));
  if (rows.length === 0 && ci.aiSummary) {
    rows.push({
      kind: 'activity',
      label: 'Activity',
      detail: ci.aiSummary,
    });
  }
  if (ci.blockers && ci.blockers.length > 0) {
    for (const blocker of ci.blockers) {
      rows.push({ kind: 'issue', label: 'Issue', detail: blocker });
    }
  }
  return rows;
}

export const CheckInView: React.FC<CheckInViewProps> = ({
  workspace,
  mode,
  getIdToken,
  pendingSubmission,
  isAnalyzing,
  analysisError,
  onSubmitUpdate,
  onCorrectActivity,
  onRevertAudit,
  onOpenApprovals,
  onSelectVenture,
}) => {
  const [prefill, setPrefill] = useState('');
  const [editingActivityId, setEditingActivityId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editOutcome, setEditOutcome] = useState('');
  const [expandedEditForCheckIn, setExpandedEditForCheckIn] = useState<string | null>(null);

  const streamEndRef = useRef<HTMLDivElement | null>(null);

  const consumePrefill = useCallback(() => {
    setPrefill('');
  }, []);

  const activeVenture = workspace.activeVenture;
  const founder = workspace.founder;

  const ventureCheckIns = activeVenture
    ? [...workspace.checkIns]
        .filter((c) => c.ventureId === activeVenture.id)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    : [];

  useEffect(() => {
    streamEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [ventureCheckIns.length, pendingSubmission, isAnalyzing]);

  if (!activeVenture || !founder) return null;

  const firstName = founder.name.split(' ')[0] || 'Founder';

  const recentAuditByTarget = new Map<string, AuditLog>();
  for (const log of workspace.auditLogs) {
    if (!recentAuditByTarget.has(log.targetId)) {
      recentAuditByTarget.set(log.targetId, log);
    }
  }

  const pendingGatedCount = workspace.auditLogs.filter(
    (l) => l.ventureId === activeVenture.id && l.status === 'pending_human_approval'
  ).length;

  const startEditActivity = (act: Activity) => {
    setEditingActivityId(act.id);
    setEditTitle(act.title);
    setEditOutcome(act.outcome ?? '');
  };

  const saveEditActivity = async (activityId: string) => {
    await onCorrectActivity(activityId, { title: editTitle, outcome: editOutcome });
    setEditingActivityId(null);
  };

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4 pb-32 lg:pb-8">
      {/* Subtle Active Venture Chat Context Bar (never shows internal venture IDs) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#EAE4F7] bg-white px-4 py-2.5 shadow-[0_2px_12px_rgba(91,33,182,0.03)]">
        <div className="min-w-0">
          <p className="text-[11px] font-medium text-zinc-500">Active Venture Context</p>
          <p className="truncate text-sm font-bold text-[#16132B]">
            {activeVenture.name}{' '}
            <span className="font-medium text-[#6D28D9]">· {activeVenture.stageName}</span>
          </p>
        </div>

        {workspace.ventures.length > 1 && onSelectVenture && (
          <select
            aria-label="Switch active startup"
            value={activeVenture.id}
            onChange={(e) => void onSelectVenture(e.target.value)}
            className="min-h-[36px] rounded-xl border border-[#DDD6FE] bg-[#FAF8FF] px-3 py-1 text-xs font-semibold text-[#4C1D95]"
          >
            {workspace.ventures.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {pendingGatedCount > 0 && (
        <button
          type="button"
          onClick={onOpenApprovals}
          className="flex items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-2.5 text-left text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100/70"
        >
          <span className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
            <span>
              {pendingGatedCount} {pendingGatedCount === 1 ? 'action' : 'actions'} awaiting human
              approval in Venture
            </span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-amber-700" />
        </button>
      )}

      {analysisError && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
        >
          {analysisError}
        </div>
      )}

      {ventureCheckIns.length === 0 && !pendingSubmission && (
        <div className="rounded-[26px] border border-[#EAE4F7] bg-white px-6 py-10 text-center shadow-[0_4px_24px_rgba(91,33,182,0.04)]">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#F3EEFF]">
            <CampusXMark className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-lg font-bold text-[#16132B]">
            Your AI companion is ready
          </h1>
          <p className="mt-1.5 mx-auto max-w-sm text-sm leading-relaxed text-[#5D5975]">
            Share what you learned, built, tested, or purchased below to log structured venture
            progress and get your next best action.
          </p>
        </div>
      )}

      {/* Chronological Conversation Thread */}
      <div className="space-y-5">
        {ventureCheckIns.map((ci) => {
          const linkedActivities = workspace.activities.filter(
            (a) => a.checkInId === ci.id && a.status !== 'reverted'
          );
          const rows = buildFallbackRows(ci, linkedActivities);
          const isEditPanelOpen = expandedEditForCheckIn === ci.id;
          const checkInTimestamp = formatClockTime(ci.createdAt);

          return (
            <div key={ci.id} className="space-y-4">
              {/* Right-aligned Founder Bubble */}
              <div className="flex justify-end">
                <div className="max-w-[90%] sm:max-w-[82%] rounded-[22px] rounded-tr-md bg-[#EAE3FF] px-3.5 py-3 text-[#1B1635] shadow-[0_2px_10px_rgba(91,33,182,0.06)]">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
                    {ci.attachmentPreview ? (
                      <img
                        src={ci.attachmentPreview}
                        alt="Founder update attachment"
                        referrerPolicy="no-referrer"
                        className="h-20 w-24 shrink-0 rounded-xl object-cover border border-white/80"
                      />
                    ) : ci.attachmentName ? (
                      <div className="inline-flex items-center gap-2 rounded-xl border border-white/80 bg-white/80 px-2.5 py-1.5 text-xs font-medium text-[#4C1D95] shrink-0">
                        {ci.attachmentKind === 'pdf' ? (
                          <FileText className="h-4 w-4 shrink-0" />
                        ) : ci.attachmentKind === 'spreadsheet' ? (
                          <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-700" />
                        ) : (
                          <Film className="h-4 w-4 shrink-0" />
                        )}
                        <span className="truncate max-w-[150px]">{ci.attachmentName}</span>
                      </div>
                    ) : null}
                    <p className="text-[14.5px] leading-snug">{ci.rawInput}</p>
                  </div>
                  <div className="mt-1.5 flex items-center justify-end gap-1 text-[11px] text-[#6A5F94] font-mono tabular-nums">
                    <span>{checkInTimestamp}</span>
                    <CheckCheck className="h-3.5 w-3.5 text-[#6D28D9]" />
                  </div>
                </div>
              </div>

              {/* Left-aligned AI Companion Structured Response */}
              <div className="flex items-start gap-2.5">
                <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#7C3AED] to-[#5B21B6] text-white shadow-sm">
                  <span className="font-display text-sm font-extrabold">X</span>
                </div>

                <div className="min-w-0 flex-1 rounded-[24px] rounded-tl-md border border-[#EAE4F6] bg-[#F7F5FC] p-3.5 sm:p-4 space-y-3 shadow-[0_4px_20px_rgba(91,33,182,0.04)]">
                  <div>
                    {ci.actorRole && ci.actorRole !== 'founder' && (
                      <p className="mb-1 text-[11px] font-semibold text-[#6D28D9]">
                        Recorded by {ci.actorName || 'Chief Facilitator'} ·{' '}
                        {ci.targetVentureName || activeVenture.name}
                      </p>
                    )}
                    <p className="text-[15px] font-bold text-[#16132B]">
                      {ci.assistantReply || `Great progress, ${firstName}!`}
                    </p>
                    <p className="mt-0.5 text-[13px] text-[#5E5978]">
                      {ci.clarificationPrompt
                        ? 'Please reply below so I can record this accurately:'
                        : 'Here’s what I’ve understood and updated:'}
                    </p>
                  </div>

                  {/* Structured Extraction Card */}
                  <div className="rounded-2xl border border-[#ECE8F7] bg-white p-3.5 space-y-2.5">
                    {rows.map((row, idx) => (
                      <div key={idx} className="flex items-start gap-2.5 text-[13px] leading-snug">
                        <span className="mt-0.5">{renderRowIcon(row.kind)}</span>
                        <p className="text-[#231F3E]">
                          <span className="font-semibold">{row.label}:</span> {row.detail}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Startup Stage & Progress Card */}
                  <div className="rounded-2xl border border-[#ECE8F7] bg-white p-3.5">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F3EEFF] text-[#6D28D9]">
                          <BarChart3 className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-[11px] font-medium text-zinc-500">Startup Stage</p>
                          <p className="truncate text-sm font-bold text-[#16132B]">
                            {activeVenture.stageName}
                          </p>
                        </div>
                      </div>

                      <div className="rounded-xl bg-[#F3EEFF] px-3 py-1.5 text-center shrink-0">
                        <p className="text-[10px] font-medium text-[#6D28D9]">Progress</p>
                        <p className="font-mono text-sm font-bold tabular-nums text-[#4C1D95]">
                          {activeVenture.productProgressPct}%
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#EDE9FE]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#6D28D9] to-[#A855F7] transition-all duration-300"
                        style={{ width: `${activeVenture.productProgressPct}%` }}
                      />
                    </div>
                  </div>

                  {/* Clickable Next Best Action Card */}
                  <button
                    type="button"
                    onClick={() => setPrefill(`Following up on: ${ci.nextBestAction} — `)}
                    className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#ECE8F7] bg-white p-3.5 text-left transition-colors hover:border-[#C4B5FD]"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#F3EEFF] text-[#6D28D9]">
                        <Target className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-[#6D28D9]">Next Best Action</p>
                        <p className="mt-0.5 text-[13px] leading-snug text-[#1E1A36]">
                          {ci.nextBestAction}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-zinc-400" />
                  </button>

                  {/* Justified XP & Achievement Feedback Bar (only shown when earned) */}
                  {ci.xpAwarded > 0 && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#D4EED9] bg-[#EAF7EC] px-3.5 py-2.5">
                      <div className="flex items-center gap-2">
                        <Trophy className="h-4 w-4 text-emerald-700" />
                        <span className="font-mono text-sm font-bold tabular-nums text-[#14532D]">
                          +{ci.xpAwarded} XP
                        </span>
                      </div>
                      {ci.badgeLabel && (
                        <div className="inline-flex items-center gap-1.5 rounded-full border border-[#CDE9D3] bg-white/90 px-3 py-1 text-xs font-semibold text-[#166534]">
                          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
                          <span>{ci.badgeLabel}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Footer metadata & record correction controls */}
                  <div className="flex items-center justify-between pt-0.5 text-[11px] text-zinc-500">
                    <div>
                      {linkedActivities.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedEditForCheckIn(isEditPanelOpen ? null : ci.id)
                          }
                          className="inline-flex items-center gap-1 font-medium text-[#5B21B6] hover:underline"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>{isEditPanelOpen ? 'Hide record editor' : 'Edit or undo log'}</span>
                        </button>
                      )}
                    </div>
                    <span className="font-mono tabular-nums">{checkInTimestamp}</span>
                  </div>

                  {isEditPanelOpen && linkedActivities.length > 0 && (
                    <div className="space-y-2 rounded-2xl border border-[#E5DFF5] bg-white p-3">
                      {linkedActivities.map((act) => {
                        const audit = recentAuditByTarget.get(act.id);
                        const isEditing = editingActivityId === act.id;
                        return (
                          <div key={act.id} className="rounded-xl bg-[#FAF8FF] p-2.5">
                            {isEditing ? (
                              <div className="space-y-2">
                                <input
                                  type="text"
                                  value={editTitle}
                                  onChange={(e) => setEditTitle(e.target.value)}
                                  className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs"
                                />
                                <input
                                  type="text"
                                  value={editOutcome}
                                  onChange={(e) => setEditOutcome(e.target.value)}
                                  placeholder="Outcome"
                                  className="w-full rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs"
                                />
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => saveEditActivity(act.id)}
                                    className="rounded-lg bg-[#6D28D9] px-3 py-1 text-xs font-medium text-white"
                                  >
                                    Save
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setEditingActivityId(null)}
                                    className="text-xs text-zinc-500"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-start justify-between gap-2">
                                <div>
                                  <p className="text-xs font-semibold text-zinc-900">{act.title}</p>
                                  {act.outcome && (
                                    <p className="text-[11px] text-zinc-600">{act.outcome}</p>
                                  )}
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => startEditActivity(act)}
                                    aria-label="Edit activity"
                                    className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 hover:bg-white"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  {audit && audit.reversible && audit.status === 'executed' && (
                                    <button
                                      type="button"
                                      onClick={() => onRevertAudit(audit.id)}
                                      aria-label="Revert activity"
                                      className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 hover:bg-white hover:text-rose-700"
                                    >
                                      <RotateCcw className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {/* Optimistic Pending Submission Bubble + Analyzing State */}
        {pendingSubmission && (
          <div className="space-y-4">
            <div className="flex justify-end">
              <div className="max-w-[90%] sm:max-w-[82%] rounded-[22px] rounded-tr-md bg-[#EAE3FF] px-3.5 py-3 text-[#1B1635] shadow-[0_2px_10px_rgba(91,33,182,0.06)]">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
                  {pendingSubmission.attachmentPreview ? (
                    <img
                      src={pendingSubmission.attachmentPreview}
                      alt="Pending upload"
                      referrerPolicy="no-referrer"
                      className="h-20 w-24 shrink-0 rounded-xl object-cover border border-white/80"
                    />
                  ) : pendingSubmission.attachmentName ? (
                    <div className="inline-flex items-center gap-2 rounded-xl border border-white/80 bg-white/80 px-2.5 py-1.5 text-xs font-medium text-[#4C1D95] shrink-0">
                      <FileText className="h-4 w-4 shrink-0" />
                      <span className="truncate max-w-[150px]">
                        {pendingSubmission.attachmentName}
                      </span>
                    </div>
                  ) : null}
                  <p className="text-[14.5px] leading-snug">{pendingSubmission.rawInput}</p>
                </div>
                <div className="mt-1.5 flex items-center justify-end gap-1 text-[11px] text-[#6A5F94] font-mono tabular-nums">
                  <span>{formatClockTime(pendingSubmission.createdAt)}</span>
                  <CheckCheck className="h-3.5 w-3.5 text-[#6D28D9]" />
                </div>
              </div>
            </div>

            {isAnalyzing && (
              <div className="flex items-start gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#7C3AED] to-[#5B21B6] text-white shadow-sm">
                  <Loader2 className="h-4 w-4 animate-spin" />
                </div>
                <div className="rounded-[22px] rounded-tl-md border border-[#EAE4F6] bg-[#F7F5FC] px-4 py-3 text-xs font-medium text-[#4C1D95]">
                  Understanding your update and recording structured venture progress...
                </div>
              </div>
            )}
          </div>
        )}

        <div ref={streamEndRef} />
      </div>

      {/* Fixed Bottom Persistent Composer */}
      <ChatComposer
        placeholder="Tell me what you did next..."
        mode={mode}
        getIdToken={getIdToken}
        prefillText={prefill}
        onConsumePrefill={consumePrefill}
        isSubmitting={isAnalyzing}
        onSubmitMessage={onSubmitUpdate}
        fixedBottom
      />
    </div>
  );
};
