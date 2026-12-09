import {
  AlertCircle,
  ArrowUpRight,
  BellRing,
  CalendarClock,
  Check,
  Download,
  FileSpreadsheet,
  FileText,
  Film,
  Image as ImageIcon,
  ReceiptIndianRupee,
  RotateCcw,
  Send,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  computeAttendanceStats,
  computeInactiveVentures,
  formatCurrencyInr,
  formatRupeesWhole,
  getAllPortfolioVentures,
} from '../lib/exportUtils';
import { getRoleDefinition, type CanonicalFourRole } from '../lib/roleDirectory';
import type {
  AttachmentKind,
  AuditLog,
  CheckIn,
  HandoffDirective,
  Reminder,
  Venture,
  WorkspaceState,
} from '../types/ventureos';
import { ChatComposer, type ComposerSubmitPayload } from './ChatComposer';
import { KuruviMascot, type KuruviState } from './KuruviMascot';
import { KuruviMilestoneCelebration } from './KuruviMilestoneCelebration';

export interface PendingChatTurn {
  rawInput: string;
  attachmentPreview?: string;
  attachmentName?: string;
  attachmentKind?: AttachmentKind;
  createdAt: string;
}

interface WorkspaceChatViewProps {
  role: CanonicalFourRole;
  activeConversationId: string;
  workspace: WorkspaceState;
  selectedVenture: Venture | null;
  getIdToken: () => Promise<string | null>;
  pendingTurn: PendingChatTurn | null;
  isSubmitting: boolean;
  isBusy: boolean;
  errorMessage: string | null;
  onSubmitMessage: (payload: ComposerSubmitPayload) => Promise<void>;
  onRevertAudit: (auditId: string) => Promise<void>;
  onResolveReminderDate: (reminderId: string, dueLabel: string) => Promise<void>;
  onReviewEvidence: (evidenceId: string, status: 'verified' | 'needs_revision') => Promise<void>;
  onReviewStageGate: (decision: 'approved' | 'rejected', ventureId?: string) => Promise<void>;
  onReviewFinancial: (
    kind: 'expense' | 'invoice',
    itemId: string,
    decision: 'approved' | 'rejected'
  ) => Promise<void>;
  onCreateHandoff: (input: {
    targetRole: 'founder' | 'facilitator' | 'operations';
    title: string;
    detail: string;
    ventureId?: string | null;
  }) => Promise<void>;
  onUpdateHandoffStatus: (directiveId: string, status: 'acknowledged' | 'done') => Promise<void>;
  onExportCsv: () => void;
  onExportExecutiveBrief: () => void;
}

function getDefaultConvIdForRole(role: CanonicalFourRole): string {
  if (role === 'facilitator') return 'conv_facilitator_default';
  if (role === 'operations') return 'conv_operations_default';
  if (role === 'ceo') return 'conv_ceo_default';
  return 'conv_founder_default';
}

function formatTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function roleShortLabel(role: string): string {
  if (role === 'facilitator') return 'Facilitator';
  if (role === 'operations') return 'CampusX Coordinator';
  if (role === 'ceo' || role === 'admin') return 'GIEC CEO';
  return 'Student / Founder';
}

function getKuruviStateForCheckIn(ci: CheckIn): KuruviState {
  const reply = (ci.assistantReply || ci.aiSummary || '').toLowerCase();
  const input = ci.rawInput.toLowerCase();

  // Meaningful progress verified / Milestone completed
  if (
    ci.xpAwarded >= 30 ||
    /\b(congrat|unlocked|milestone completed|stage gate approved|verified evidence|outstanding|great progress|mission accomplished)\b/i.test(reply)
  ) {
    return 'celebrating';
  }

  // Founder suggests or shares an idea / eureka
  if (/\b(idea|what if|eureka|concept|hypothesis|innovation|new approach)\b/i.test(input)) {
    return 'idea';
  }

  // Founder shares prototyping / building MVP
  if (
    /\b(prototype|build|coding|hardware|circuit|device|cad|mvp|3d print|assembly|soldering|developed)\b/i.test(input) ||
    /\b(prototype|building|developed|tested your prototype)\b/i.test(reply)
  ) {
    return 'building';
  }

  // Founder discusses an experiment / customer interviews / planning
  if (
    /\b(experiment|interview|customer discovery|survey|testing|validation|assumptions|blueprint|plan)\b/i.test(input) ||
    /\b(discovery|interviews|experiment|plan)\b/i.test(reply)
  ) {
    return 'planning';
  }

  // Founder encounters difficulty / blocker / asks for help
  if (
    /\b(stuck|blocker|problem|difficulty|struggling|delay|confused|help|challenge|obstacle)\b/i.test(input) ||
    (ci.blockers && ci.blockers.length > 0)
  ) {
    return 'encouraging';
  }

  // AI suggests next steps / guidance
  if (ci.nextBestAction || /\b(next step|guide|suggest|action item|recommend|next move)\b/i.test(reply)) {
    return 'guiding';
  }

  // Pitching / traction
  if (/\b(pitch|investor|deck|presentation|revenue|pricing|unit economics)\b/i.test(input)) {
    return 'pitching';
  }

  return 'idle';
}

function getKuruviStateForPending(input: string): KuruviState {
  const lower = input.toLowerCase();
  if (/\b(build|prototype|code|mvp|circuit|assembly|cad|hardware)\b/i.test(lower)) {
    return 'typing';
  }
  if (/\b(idea|what if|eureka|concept)\b/i.test(lower)) {
    return 'curious';
  }
  if (/\b(plan|experiment|interview|survey|discovery)\b/i.test(lower)) {
    return 'planning';
  }
  return 'thinking';
}

export const WorkspaceChatView: React.FC<WorkspaceChatViewProps> = ({
  role,
  activeConversationId,
  workspace,
  selectedVenture,
  getIdToken,
  pendingTurn,
  isSubmitting,
  isBusy,
  errorMessage,
  onSubmitMessage,
  onRevertAudit,
  onResolveReminderDate,
  onReviewEvidence,
  onReviewStageGate,
  onReviewFinancial,
  onCreateHandoff,
  onUpdateHandoffStatus,
  onExportCsv,
  onExportExecutiveBrief,
}) => {
  const roleDef = getRoleDefinition(role);
  const currencySymbol = workspace.programmeSettings?.currencySymbol || '₹';
  const [prefillText, setPrefillText] = useState<string | undefined>(undefined);
  const [reminderDateInputs, setReminderDateInputs] = useState<Record<string, string>>({});
  const [showFollowUpForm, setShowFollowUpForm] = useState(false);
  const [followUpTargetRole, setFollowUpTargetRole] = useState<'facilitator' | 'operations'>(
    'facilitator'
  );
  const [followUpVentureId, setFollowUpVentureId] = useState<string>('');
  const [followUpNote, setFollowUpNote] = useState('');
  const [followUpSentNotice, setFollowUpSentNotice] = useState<string | null>(null);
  const [celebrationModal, setCelebrationModal] = useState<{
    open: boolean;
    title: string;
    xpAwarded: number;
    stageName?: string;
  } | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const defaultRoleConvId = getDefaultConvIdForRole(role);

  const threadCheckIns = useMemo(() => {
    const filtered = workspace.checkIns.filter((ci) => {
      if (ci.conversationId) {
        if (ci.conversationId !== activeConversationId) return false;
        if (role === 'founder' && activeConversationId === defaultRoleConvId && selectedVenture) {
          return ci.ventureId === selectedVenture.id;
        }
        return true;
      }

      // Legacy check-ins without conversationId only appear in the role's default thread
      if (activeConversationId !== defaultRoleConvId) return false;
      const ciRole = ci.actorRole ?? 'founder';
      if (role === 'founder') {
        if (ciRole !== 'founder') return false;
        if (selectedVenture && ci.ventureId !== selectedVenture.id) return false;
        return true;
      }
      if (role === 'facilitator') {
        return ciRole === 'facilitator' || ciRole === 'mentor';
      }
      if (role === 'operations') {
        return ciRole === 'operations' || ciRole === 'finance';
      }
      return ciRole === 'ceo' || ciRole === 'admin';
    });
    return [...filtered].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }, [workspace.checkIns, activeConversationId, defaultRoleConvId, role, selectedVenture]);

  const auditsByCheckIn = useMemo(() => {
    const map = new Map<string, AuditLog[]>();
    for (const log of workspace.auditLogs) {
      if (!log.reversible || log.status !== 'executed') continue;
      const matchingCheckIn = threadCheckIns.find(
        (ci) =>
          ci.ventureId === log.ventureId &&
          Math.abs(new Date(ci.createdAt).getTime() - new Date(log.createdAt).getTime()) <= 5000
      );
      if (matchingCheckIn) {
        const list = map.get(matchingCheckIn.id) ?? [];
        list.push(log);
        map.set(matchingCheckIn.id, list);
      }
    }
    return map;
  }, [workspace.auditLogs, threadCheckIns]);

  // Watch for milestone completion / major XP awards in founder thread
  const prevCheckInsCount = useRef(threadCheckIns.length);
  useEffect(() => {
    if (threadCheckIns.length > prevCheckInsCount.current) {
      const latest = threadCheckIns[threadCheckIns.length - 1];
      if (
        role === 'founder' &&
        latest &&
        (latest.xpAwarded >= 35 ||
          /\b(milestone unlocked|milestone completed|stage gate approved|first customer|prototype completed)\b/i.test(
            latest.assistantReply || latest.aiSummary || ''
          ))
      ) {
        setCelebrationModal({
          open: true,
          title: latest.structuredRows?.find((r) => r.kind === 'activity')?.label || 'Key Founder Milestone Completed!',
          xpAwarded: latest.xpAwarded || 50,
          stageName: selectedVenture?.stageName,
        });
      }
    }
    prevCheckInsCount.current = threadCheckIns.length;
  }, [threadCheckIns, role, selectedVenture]);

  const pendingReminders = useMemo(
    () =>
      workspace.reminders.filter(
        (r) =>
          r.status === 'needs_date_clarification' &&
          (!selectedVenture || role !== 'founder' || r.ventureId === selectedVenture.id)
      ),
    [workspace.reminders, selectedVenture, role]
  );

  const incomingDirectives = useMemo(() => {
    return workspace.handoffDirectives.filter((d: HandoffDirective) => {
      if (d.status === 'done') return false;
      if (d.targetRole !== role) return false;
      if (role === 'founder' && d.ventureId && selectedVenture && d.ventureId !== selectedVenture.id) {
        return false;
      }
      return true;
    });
  }, [workspace.handoffDirectives, role, selectedVenture]);

  const portfolioVentures = useMemo(() => getAllPortfolioVentures(workspace), [workspace]);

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

  const executiveBriefMetrics = useMemo(() => {
    const inactive = computeInactiveVentures(workspace, 7);
    const att = computeAttendanceStats(workspace.attendanceRecords);
    const totalSpendPaise = [...workspace.expenses, ...workspace.invoices]
      .filter((item) => item.approvalStatus !== 'rejected')
      .reduce((sum, item) => sum + (item.amountCents || 0), 0);
    return {
      activeStartups: portfolioVentures.length,
      inactiveCount: inactive.length,
      attendanceLabel: att.ratePct === null ? '—' : `${att.ratePct}%`,
      totalSpendFormatted: formatCurrencyInr(totalSpendPaise, currencySymbol),
      pendingGatesCount: pendingStageGates.length,
    };
  }, [workspace, portfolioVentures.length, pendingStageGates.length, currencySymbol]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [threadCheckIns.length, pendingTurn?.createdAt, isSubmitting]);

  const handleConfirmReminder = async (rem: Reminder) => {
    const val = (reminderDateInputs[rem.id] ?? '').trim();
    if (!val) return;
    await onResolveReminderDate(rem.id, val);
    setReminderDateInputs((prev) => {
      const next = { ...prev };
      delete next[rem.id];
      return next;
    });
  };

  const handleSendManualFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    const note = followUpNote.trim();
    if (!note) return;
    const ventureId = followUpVentureId || selectedVenture?.id || null;
    await onCreateHandoff({
      targetRole: followUpTargetRole,
      title: note.length > 64 ? `${note.slice(0, 61)}...` : note,
      detail: note,
      ventureId,
    });
    setFollowUpNote('');
    setShowFollowUpForm(false);
    setFollowUpSentNotice(`Follow-up sent to ${roleShortLabel(followUpTargetRole)}.`);
  };

  const renderAttachmentChip = (name?: string, kind?: AttachmentKind, preview?: string) => {
    if (!name && !preview) return null;
    if (preview) {
      return (
        <img
          src={preview}
          alt={name || 'Uploaded attachment'}
          referrerPolicy="no-referrer"
          className="mt-2 max-h-44 rounded-xl border border-[#EAE4F7] object-cover"
        />
      );
    }
    const Icon =
      kind === 'pdf'
        ? FileText
        : kind === 'spreadsheet'
          ? FileSpreadsheet
          : kind === 'video'
            ? Film
            : ImageIcon;
    return (
      <div className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-[#E5DFF5] bg-white px-2.5 py-1 text-xs text-[#4C1D95]">
        <Icon className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate max-w-[220px]">{name}</span>
      </div>
    );
  };

  const isEmpty = threadCheckIns.length === 0 && !pendingTurn;
  const centreName = workspace.programmeSettings?.ventureCentreName || 'GIEC Venture Centre';
  const scopeSubtitle =
    role === 'founder'
      ? selectedVenture
        ? `${selectedVenture.name} · ${selectedVenture.stageName}`
        : roleDef.dataScope
      : selectedVenture
        ? `Focused on ${selectedVenture.name} (${selectedVenture.stageName}) · ${centreName}`
        : `${centreName} · ${roleDef.dataScope}`;

  return (
    <div className="flex flex-1 flex-col min-h-0">
      <div className="flex-1 overflow-y-auto px-3 sm:px-6">
        <div
          className={`mx-auto w-full max-w-2xl ${
            isEmpty ? 'flex min-h-[calc(100dvh-150px)] flex-col justify-center py-6 sm:py-8' : 'py-3.5 sm:py-5 space-y-3.5 sm:space-y-4'
          }`}
        >
          {/* Compact Incoming Cross-Role Follow-up Banner */}
          {incomingDirectives.length > 0 && (
            <div className="mb-3 rounded-xl border border-[#DDD6FE] bg-white p-3 space-y-2">
              <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#5B21B6]">
                <BellRing className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Incoming Follow-up{incomingDirectives.length > 1 ? `s (${incomingDirectives.length})` : ''}
                </span>
              </div>
              <div className="space-y-1.5">
                {incomingDirectives.slice(0, 2).map((dir) => (
                  <div
                    key={dir.id}
                    className="flex flex-col gap-1.5 rounded-lg border border-[#F1ECFA] bg-[#FAF8FF] p-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-semibold text-[#16132B]">
                        {dir.title}
                        {dir.ventureName ? (
                          <span className="font-normal text-[#5B21B6]"> · {dir.ventureName}</span>
                        ) : null}
                      </p>
                      <p className="text-[11px] leading-relaxed text-[#524C6B]">{dir.detail}</p>
                      <p className="text-[10px] text-[#776F96]">
                        From {dir.fromName || roleShortLabel(dir.fromRole)}
                        {dir.status === 'acknowledged' ? ' · Acknowledged' : ''}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {dir.status === 'open' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onUpdateHandoffStatus(dir.id, 'acknowledged')}
                          className="rounded-md border border-[#DDD6FE] bg-white px-2 py-1 text-[10.5px] font-semibold text-[#5B21B6] hover:bg-[#F5F2FF] disabled:opacity-60"
                        >
                          Acknowledge
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onUpdateHandoffStatus(dir.id, 'done')}
                        className="rounded-md bg-[#6D28D9] px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-[#5B21B6] disabled:opacity-60"
                      >
                        Mark done
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {isEmpty ? (
            <div className="space-y-6 sm:space-y-8 text-center">
              {role === 'founder' && (
                <div className="flex flex-col items-center justify-center pt-1 pb-1">
                  <KuruviMascot
                    state="greeting"
                    size="lg"
                    showSpeechBubble
                    speechText={
                      threadCheckIns.length === 0 && (!selectedVenture || selectedVenture.customerDiscoveryCount === 0)
                        ? "Every big venture starts somewhere. What's your first move?"
                        : "Hey! What have you done for your mission today?"
                    }
                    interactive
                  />
                </div>
              )}

              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#6D28D9]">
                  {roleDef.title} · {roleDef.actionVerb}
                </p>
                <h1 className="text-xl font-bold tracking-tight text-[#16132B] sm:text-3xl leading-[1.2]">
                  {roleDef.promptQuestion}
                </h1>
                <p className="mx-auto max-w-lg text-xs leading-relaxed text-[#6B6687] sm:text-sm">
                  {scopeSubtitle}
                </p>
              </div>

              <div className="mx-auto grid max-w-xl grid-cols-1 gap-2 sm:grid-cols-3 text-left">
                {roleDef.starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => setPrefillText(prompt)}
                    className="group flex flex-col justify-between rounded-xl border border-[#EAE4F7] bg-white p-3 text-left transition-colors hover:border-[#C4B5FD] hover:bg-[#FCF9FF]"
                  >
                    <span className="text-xs font-medium leading-relaxed text-[#2D2847] group-hover:text-[#16132B]">
                      {prompt}
                    </span>
                    <ArrowUpRight className="mt-2 h-3.5 w-3.5 text-[#8B84A8] group-hover:text-[#6D28D9]" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {threadCheckIns.map((ci: CheckIn, idx: number) => {
                const reversibleAudits = auditsByCheckIn.get(ci.id) ?? [];
                const isLatest = idx === threadCheckIns.length - 1;
                const lowerPrompt = ci.rawInput.toLowerCase();

                const matchedReceiptExpense = ci.extractedReceipt?.expenseId
                  ? workspace.expenses.find((e) => e.id === ci.extractedReceipt?.expenseId)
                  : undefined;

                const showFacilitatorReviewCard =
                  isLatest &&
                  role === 'facilitator' &&
                  (pendingEvidence.length > 0 || pendingStageGates.length > 0) &&
                  /\b(review|evidence|verify|stage|gate|pending|blocker|progress|queue|status)\b/i.test(
                    lowerPrompt
                  );

                const showCoordinatorBillsCard =
                  isLatest &&
                  role === 'operations' &&
                  pendingFinancials.length > 0 &&
                  /\b(bill|bills|expense|expenses|receipt|invoice|payment|pending|approve|spend|expenditure)\b/i.test(
                    lowerPrompt
                  );

                const showCoordinatorExportAction =
                  isLatest &&
                  role === 'operations' &&
                  /\b(report|export|csv|summary|attendance|expenditure|sheet|data|overview)\b/i.test(
                    lowerPrompt
                  );

                const showCeoExecutiveBriefCard =
                  isLatest &&
                  role === 'ceo' &&
                  (ci.scopeType === 'portfolio' ||
                    /\b(overview|centre|center|progress|attendance|inactive|risk|expenditure|spend|report|brief|weekly|monthly|status|happening)\b/i.test(
                      lowerPrompt
                    ));

                return (
                  <div key={ci.id} className="space-y-3">
                    {/* User message */}
                    <div className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[#EFEAFF] px-3.5 py-2.5 text-[13.5px] sm:text-sm leading-relaxed text-[#16132B] sm:max-w-[72%]">
                        <p className="whitespace-pre-wrap">{ci.rawInput}</p>
                        {renderAttachmentChip(ci.attachmentName, ci.attachmentKind, ci.attachmentPreview)}
                        <p className="mt-1 text-right font-mono text-[10px] text-[#776F96]/80">
                          {formatTime(ci.createdAt)}
                        </p>
                      </div>
                    </div>

                    {/* Assistant response */}
                    <div className="flex items-start gap-2.5 sm:gap-3">
                      {role === 'founder' ? (
                        <div className="mt-0.5 shrink-0">
                          <KuruviMascot
                            state={isLatest ? getKuruviStateForCheckIn(ci) : 'idle'}
                            size="xs"
                            autoReturnToIdle={true}
                          />
                        </div>
                      ) : (
                        <div className="mt-0.5 flex h-6 w-6 sm:h-6.5 sm:w-6.5 shrink-0 items-center justify-center rounded-full bg-[#6D28D9] text-white">
                          <Sparkles className="h-3 w-3" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-2.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#6B6687]">
                          <span className="font-semibold text-[#16132B]">
                            {role === 'founder' ? 'Kuruvi · CampusX VentureOS' : 'CampusX VentureOS'}
                          </span>
                          {ci.targetVentureName && (
                            <>
                              <span>·</span>
                              <span className="font-medium text-[#5B21B6]">{ci.targetVentureName}</span>
                            </>
                          )}
                          {ci.xpAwarded > 0 && (
                            <>
                              <span>·</span>
                              <span className="font-mono font-semibold text-[#5B21B6]">
                                +{ci.xpAwarded} XP
                              </span>
                            </>
                          )}
                        </div>

                        <p className="text-[13.5px] sm:text-[14px] leading-relaxed text-[#16132B] whitespace-pre-wrap">
                          {ci.assistantReply || ci.aiSummary}
                        </p>

                        {ci.structuredRows && ci.structuredRows.length > 0 && (
                          <div className="rounded-xl border border-[#EAE4F7] bg-white divide-y divide-[#F3EEFF]">
                            {ci.structuredRows.map((row, rowIdx) => (
                              <div
                                key={`${ci.id}_row_${rowIdx}`}
                                className="flex flex-col gap-0.5 px-3 py-2 sm:flex-row sm:items-baseline sm:gap-3"
                              >
                                <span className="text-[11px] font-semibold text-[#4C1D95] shrink-0 sm:w-28">
                                  {row.label}
                                </span>
                                <span className="text-xs leading-relaxed text-[#3B3554]">
                                  {row.detail}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Inline Card 1: Extracted INR Receipt / Bill Card */}
                        {ci.extractedReceipt && (
                          <div className="rounded-xl border border-[#EAE4F7] bg-white p-3 space-y-2">
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="flex items-center gap-2 min-w-0">
                                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#F5F2FF] text-[#5B21B6]">
                                  <ReceiptIndianRupee className="h-3.5 w-3.5" />
                                </div>
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-semibold text-[#16132B]">
                                    {ci.extractedReceipt.vendor}
                                  </p>
                                  <p className="text-[10.5px] text-[#6B6687]">
                                    {ci.extractedReceipt.category}
                                    {ci.extractedReceipt.dateLabel
                                      ? ` · ${ci.extractedReceipt.dateLabel}`
                                      : ''}
                                  </p>
                                </div>
                              </div>
                              <div className="text-right shrink-0">
                                <p className="font-mono text-xs font-bold text-[#16132B]">
                                  {formatRupeesWhole(ci.extractedReceipt.amountInr, currencySymbol)}
                                </p>
                                <p className="text-[9.5px] font-medium text-[#6B6687]">
                                  {matchedReceiptExpense?.approvalStatus === 'approved'
                                    ? 'Approved'
                                    : matchedReceiptExpense?.approvalStatus === 'rejected'
                                      ? 'Rejected'
                                      : 'Pending approval'}
                                </p>
                              </div>
                            </div>
                            {(role === 'operations' || role === 'ceo') &&
                              matchedReceiptExpense &&
                              matchedReceiptExpense.approvalStatus === 'pending_human_approval' && (
                                <div className="flex gap-1.5 pt-0.5">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      onReviewFinancial('expense', matchedReceiptExpense.id, 'approved')
                                    }
                                    className="rounded-md bg-[#6D28D9] px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-[#5B21B6] disabled:opacity-60"
                                  >
                                    Approve bill
                                  </button>
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() =>
                                      onReviewFinancial('expense', matchedReceiptExpense.id, 'rejected')
                                    }
                                    className="rounded-md border border-[#EAE4F7] bg-white px-2.5 py-1 text-[10.5px] font-medium text-[#524C6B] hover:bg-[#FAF8FF] disabled:opacity-60"
                                  >
                                    Reject
                                  </button>
                                </div>
                              )}
                          </div>
                        )}

                        {/* Inline Card 2: Attendance Logged Badges */}
                        {ci.loggedAttendanceSummary && ci.loggedAttendanceSummary.length > 0 && (
                          <div className="rounded-xl border border-[#EAE4F7] bg-white p-2.5 sm:p-3 space-y-1.5">
                            <div className="flex items-center gap-1.5 text-[10.5px] font-semibold text-[#4C1D95]">
                              <UserCheck className="h-3.5 w-3.5" />
                              <span>
                                Attendance recorded ({ci.loggedAttendanceSummary.length} team
                                {ci.loggedAttendanceSummary.length === 1 ? '' : 's'})
                              </span>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {ci.loggedAttendanceSummary.map((entry, entryIdx) => (
                                <span
                                  key={`${ci.id}_att_${entryIdx}`}
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-medium ${
                                    entry.status === 'present'
                                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                                      : entry.status === 'absent'
                                        ? 'border-rose-200 bg-rose-50 text-rose-800'
                                        : 'border-amber-200 bg-amber-50 text-amber-800'
                                  }`}
                                >
                                  <span>{entry.ventureName}</span>
                                  <span className="opacity-75">· {entry.status}</span>
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Inline Card 3: Cross-Role Handoff Confirmation */}
                        {ci.createdHandoff && (
                          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#DDD6FE] bg-[#FAF8FF] px-3 py-2">
                            <div className="min-w-0">
                              <p className="text-[10.5px] font-semibold text-[#5B21B6]">
                                Sent to {roleShortLabel(ci.createdHandoff.targetRole)}
                                {ci.createdHandoff.ventureName
                                  ? ` · ${ci.createdHandoff.ventureName}`
                                  : ''}
                              </p>
                              <p className="truncate text-xs text-[#16132B]">
                                {ci.createdHandoff.title}
                              </p>
                            </div>
                            <Send className="h-3.5 w-3.5 shrink-0 text-[#6D28D9]" />
                          </div>
                        )}

                        {/* Inline Card 4: Facilitator One-Tap Evidence & Stage Gate Review */}
                        {showFacilitatorReviewCard && (
                          <div className="rounded-xl border border-[#EAE4F7] bg-white p-3 space-y-2">
                            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[#6B6687]">
                              Pending Review Actions
                            </p>
                            <div className="space-y-1.5">
                              {pendingStageGates.slice(0, 2).map((v) => (
                                <div
                                  key={v.id}
                                  className="flex flex-col gap-1.5 rounded-lg border border-[#F1ECFA] bg-[#FAF8FF] p-2 sm:flex-row sm:items-center sm:justify-between"
                                >
                                  <div className="min-w-0">
                                    <p className="text-xs font-semibold text-[#16132B]">
                                      Stage Gate · {v.name}
                                    </p>
                                    <p className="text-[10.5px] text-[#6B6687]">
                                      Stage {v.stageIndex}: {v.stageName}
                                    </p>
                                  </div>
                                  <div className="flex shrink-0 gap-1.5">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => onReviewStageGate('approved', v.id)}
                                      className="rounded-md bg-[#6D28D9] px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-[#5B21B6] disabled:opacity-60"
                                    >
                                      Approve
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => onReviewStageGate('rejected', v.id)}
                                      className="rounded-md border border-[#EAE4F7] bg-white px-2 py-1 text-[10.5px] font-medium text-[#524C6B]"
                                    >
                                      Return
                                    </button>
                                  </div>
                                </div>
                              ))}

                              {pendingEvidence.slice(0, 2).map((ev) => (
                                <div
                                  key={ev.id}
                                  className="flex flex-col gap-1.5 rounded-lg border border-[#F1ECFA] bg-[#FAF8FF] p-2 sm:flex-row sm:items-center sm:justify-between"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-semibold text-[#16132B]">
                                      {ev.title}
                                    </p>
                                    {ev.summary && (
                                      <p className="truncate text-[10.5px] text-[#6B6687]">
                                        {ev.summary}
                                      </p>
                                    )}
                                  </div>
                                  <div className="flex shrink-0 gap-1.5">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => onReviewEvidence(ev.id, 'verified')}
                                      className="rounded-md bg-emerald-600 px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                                    >
                                      Verify
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => onReviewEvidence(ev.id, 'needs_revision')}
                                      className="rounded-md border border-[#EAE4F7] bg-white px-2 py-1 text-[10.5px] font-medium text-[#524C6B]"
                                    >
                                      Revise
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Inline Card 5: Coordinator Pending Bills Approval & CSV Export */}
                        {showCoordinatorBillsCard && (
                          <div className="rounded-xl border border-[#EAE4F7] bg-white p-3 space-y-2">
                            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[#6B6687]">
                              Pending Bills & Expenditure
                            </p>
                            <div className="space-y-1.5">
                              {pendingFinancials.slice(0, 3).map((item) => (
                                <div
                                  key={item.id}
                                  className="flex flex-col gap-1.5 rounded-lg border border-[#F1ECFA] bg-[#FAF8FF] p-2 sm:flex-row sm:items-center sm:justify-between"
                                >
                                  <div className="min-w-0">
                                    <p className="truncate text-xs font-semibold text-[#16132B]">
                                      {item.title}
                                    </p>
                                    <p className="font-mono text-[11px] font-semibold text-[#5B21B6]">
                                      {formatCurrencyInr(item.amountCents, currencySymbol)}
                                    </p>
                                  </div>
                                  <div className="flex shrink-0 gap-1.5">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => onReviewFinancial(item.kind, item.id, 'approved')}
                                      className="rounded-md bg-[#6D28D9] px-2.5 py-1 text-[10.5px] font-semibold text-white hover:bg-[#5B21B6] disabled:opacity-60"
                                    >
                                      Approve
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => onReviewFinancial(item.kind, item.id, 'rejected')}
                                      className="rounded-md border border-[#EAE4F7] bg-white px-2 py-1 text-[10.5px] font-medium text-[#524C6B]"
                                    >
                                      Reject
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {showCoordinatorExportAction && (
                          <div>
                            <button
                              type="button"
                              onClick={onExportCsv}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD6FE] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#5B21B6] hover:bg-[#F5F2FF]"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>Export Operations CSV</span>
                            </button>
                          </div>
                        )}

                        {/* Inline Card 6: GIEC CEO Compact Executive Brief + Assign Follow-up */}
                        {showCeoExecutiveBriefCard && (
                          <div className="rounded-xl border border-[#EAE4F7] bg-white p-3 space-y-2.5">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[#5B21B6]">
                                {centreName} · Executive Brief
                              </p>
                              <span className="font-mono text-[9.5px] text-[#6B6687] truncate">
                                {workspace.programmeSettings?.cohortName || 'CampusX Builder Cohort'}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                              <div className="rounded-lg bg-[#FAF8FF] p-2">
                                <p className="text-[9.5px] text-[#6B6687]">Startups</p>
                                <p className="font-mono text-xs font-bold text-[#16132B]">
                                  {executiveBriefMetrics.activeStartups}
                                </p>
                              </div>
                              <div className="rounded-lg bg-[#FAF8FF] p-2">
                                <p className="text-[9.5px] text-[#6B6687]">Inactive &gt;7d</p>
                                <p className="font-mono text-xs font-bold text-amber-700">
                                  {executiveBriefMetrics.inactiveCount}
                                </p>
                              </div>
                              <div className="rounded-lg bg-[#FAF8FF] p-2">
                                <p className="text-[9.5px] text-[#6B6687]">Attendance</p>
                                <p className="font-mono text-xs font-bold text-[#16132B]">
                                  {executiveBriefMetrics.attendanceLabel}
                                </p>
                              </div>
                              <div className="rounded-lg bg-[#FAF8FF] p-2">
                                <p className="text-[9.5px] text-[#6B6687]">Spend</p>
                                <p className="font-mono text-xs font-bold text-[#16132B]">
                                  {executiveBriefMetrics.totalSpendFormatted}
                                </p>
                              </div>
                              <div className="rounded-lg bg-[#FAF8FF] p-2 col-span-2 sm:col-span-1">
                                <p className="text-[9.5px] text-[#6B6687]">Pending Gates</p>
                                <p className="font-mono text-xs font-bold text-[#5B21B6]">
                                  {executiveBriefMetrics.pendingGatesCount}
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setShowFollowUpForm((s) => !s);
                                  setFollowUpSentNotice(null);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-[#6D28D9] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#5B21B6]"
                              >
                                <Send className="h-3 w-3" />
                                <span>Assign Follow-up</span>
                              </button>
                              <button
                                type="button"
                                onClick={onExportExecutiveBrief}
                                className="inline-flex items-center gap-1 rounded-lg border border-[#DDD6FE] bg-[#FAF8FF] px-2.5 py-1 text-xs font-semibold text-[#5B21B6] hover:bg-[#EDE9FE]"
                              >
                                <Download className="h-3 w-3" />
                                <span>Export Brief</span>
                              </button>
                              {followUpSentNotice && (
                                <span className="text-[10.5px] font-medium text-emerald-700">
                                  {followUpSentNotice}
                                </span>
                              )}
                            </div>

                            {showFollowUpForm && (
                              <form
                                onSubmit={handleSendManualFollowUp}
                                className="space-y-1.5 rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] p-2.5"
                              >
                                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                  <select
                                    value={followUpTargetRole}
                                    onChange={(e) =>
                                      setFollowUpTargetRole(
                                        e.target.value as 'facilitator' | 'operations'
                                      )
                                    }
                                    aria-label="Target role"
                                    className="rounded-md border border-[#EAE4F7] bg-white px-2 py-1 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                                  >
                                    <option value="facilitator">Facilitator / Chief Facilitator</option>
                                    <option value="operations">CampusX Coordinator</option>
                                  </select>
                                  <select
                                    value={followUpVentureId}
                                    onChange={(e) => setFollowUpVentureId(e.target.value)}
                                    aria-label="Startup optional"
                                    className="rounded-md border border-[#EAE4F7] bg-white px-2 py-1 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                                  >
                                    <option value="">All / Venture Centre-wide</option>
                                    {portfolioVentures.map((v) => (
                                      <option key={v.id} value={v.id}>
                                        {v.name}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div className="flex gap-1.5">
                                  <input
                                    type="text"
                                    required
                                    value={followUpNote}
                                    onChange={(e) => setFollowUpNote(e.target.value)}
                                    placeholder="e.g. Check in with inactive teams before Friday review"
                                    className="flex-1 rounded-md border border-[#EAE4F7] bg-white px-2 py-1 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                                  />
                                  <button
                                    type="submit"
                                    disabled={isBusy}
                                    className="rounded-md bg-[#6D28D9] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[#5B21B6] disabled:opacity-60"
                                  >
                                    Send
                                  </button>
                                </div>
                              </form>
                            )}
                          </div>
                        )}

                        {ci.nextBestAction && (
                          <p className="text-xs leading-relaxed text-[#524C6B]">
                            <span className="font-semibold text-[#16132B]">Next step:</span>{' '}
                            {ci.nextBestAction}
                          </p>
                        )}

                        {reversibleAudits.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {Array.from(
                              reversibleAudits.reduce((acc, aud) => {
                                const list = acc.get(aud.actionType) ?? [];
                                list.push(aud);
                                acc.set(aud.actionType, list);
                                return acc;
                              }, new Map<string, typeof reversibleAudits>()).entries()
                            ).map(([type, list]) => {
                              const label =
                                list.length > 1
                                  ? `Undo ${list.length} ${type === 'task_created' ? 'tasks' : type === 'activity_recorded' ? 'activities' : `${type.replace(/_/g, ' ')}s`}`
                                  : `Undo: ${type.replace(/_/g, ' ')}`;
                              return (
                                <button
                                  key={`${ci.id}_${type}`}
                                  type="button"
                                  onClick={async () => {
                                    for (const aud of list) {
                                      await onRevertAudit(aud.id);
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 rounded-md border border-[#E8E2F5] bg-white px-2 py-0.5 text-[10.5px] font-medium text-[#6B6687] hover:border-[#C4B5FD] hover:text-[#5B21B6] transition-colors"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  <span>{label}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Pending reminders needing exact date confirmation */}
              {pendingReminders.length > 0 && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-900">
                    <CalendarClock className="h-4 w-4 shrink-0" />
                    <span>Confirm follow-up reminder timing</span>
                  </div>
                  {pendingReminders.slice(0, 2).map((rem) => (
                    <div
                      key={rem.id}
                      className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#16132B]">{rem.title}</p>
                        <p className="text-[11px] text-amber-800">{rem.dueLabel}</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={reminderDateInputs[rem.id] ?? ''}
                          onChange={(e) =>
                            setReminderDateInputs((prev) => ({ ...prev, [rem.id]: e.target.value }))
                          }
                          placeholder="e.g. Wed 3:00 PM"
                          className="min-h-[34px] w-40 rounded-lg border border-amber-300 bg-white px-2.5 text-xs text-[#16132B] outline-none focus:border-[#6D28D9]"
                        />
                        <button
                          type="button"
                          onClick={() => handleConfirmReminder(rem)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#6D28D9] px-3 text-xs font-semibold text-white hover:bg-[#5B21B6]"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Set</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Pending outgoing turn */}
              {pendingTurn && (
                <div className="space-y-4">
                  <div className="flex justify-end">
                    <div className="max-w-[85%] rounded-3xl rounded-br-lg bg-[#EFEAFF] px-4 py-3 text-sm leading-relaxed text-[#16132B] sm:max-w-[75%]">
                      <p className="whitespace-pre-wrap">{pendingTurn.rawInput}</p>
                      {renderAttachmentChip(
                        pendingTurn.attachmentName,
                        pendingTurn.attachmentKind,
                        pendingTurn.attachmentPreview
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {role === 'founder' ? (
                      <KuruviMascot
                        state={getKuruviStateForPending(pendingTurn.rawInput)}
                        size="sm"
                        autoReturnToIdle={false}
                      />
                    ) : (
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#6D28D9] text-white">
                        <Sparkles className="h-3.5 w-3.5 animate-pulse" />
                      </div>
                    )}
                    <p className="text-xs font-medium text-[#6B6687]">
                      {role === 'founder'
                        ? 'Kuruvi is thinking through your mission update...'
                        : `Processing within ${roleDef.title} scope...`}
                    </p>
                  </div>
                </div>
              )}
            </>
          )}

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div ref={bottomRef} className="h-2" />
        </div>
      </div>

      <ChatComposer
        placeholder={roleDef.composerPlaceholder}
        getIdToken={getIdToken}
        prefillText={prefillText}
        onConsumePrefill={() => setPrefillText(undefined)}
        isSubmitting={isSubmitting}
        onSubmitMessage={onSubmitMessage}
        fixedBottom
      />

      <KuruviMilestoneCelebration
        open={Boolean(celebrationModal?.open)}
        onClose={() => setCelebrationModal(null)}
        milestoneTitle={celebrationModal?.title || ''}
        ventureName={selectedVenture?.name}
        xpAwarded={celebrationModal?.xpAwarded}
        stageName={celebrationModal?.stageName}
      />
    </div>
  );
};
