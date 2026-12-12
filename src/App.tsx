import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { Flame, FolderArchive, Loader2, PanelLeft, Presentation, Shield, SquarePen } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthGateView } from './components/AuthGateView';
import { CampusXLogo } from './components/CampusXLogo';
import type { ComposerSubmitPayload } from './components/ChatComposer';
import { CompanyVaultModal } from './components/CompanyVaultModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { OnboardingWizard } from './components/OnboardingWizard';
import { PitchDeckMaker } from './components/PitchDeckMaker';
import { OfflineIndicator } from './components/PWAControls';
import { StreakCelebrationModal } from './components/StreakCelebrationModal';
import { SuperAdminConsole } from './components/SuperAdminConsole';
import { WorkspaceChatView, type PendingChatTurn } from './components/WorkspaceChatView';
import { WorkspaceDrawer } from './components/WorkspaceDrawer';
import {
  computeAttendanceStats,
  downloadExecutiveBriefMarkdown,
  downloadOperationsCsv,
  getAllPortfolioVentures,
} from './lib/exportUtils';
import { buildApiUrl, parseApiJson } from './lib/apiClient';
import { auth, googleProvider } from './lib/firebase';
import {
  canAccessSuperAdminConsole,
  getAllowedRolesForCaller,
  getRoleDefinition,
  normalizeAssignmentEmail,
  toCanonicalFourRole,
  type CanonicalFourRole,
} from './lib/roleDirectory';
import { toVentureDescriptor } from './lib/scopeResolver';
import {
  addVentureCollaborator,
  applyAICheckInResult,
  claimInvitation,
  createInvitation,
  createManualHandoffDirective,
  createNewConversationThread,
  createOnboardingWorkspace,
  createVentureRecord,
  importCohortSpreadsheetData,
  loadActiveRolePreference,
  loadFirebaseWorkspace,
  logUserSessionEvent,
  publishVentureReport,
  requestVentureStageReview,
  resolveReminderDueLabel,
  reviewEvidenceItem,
  reviewFinancialEntry,
  reviewStageGateTransition,
  revertAuditRecord,
  saveActiveRolePreference,
  saveGeneratedReport,
  savePitchDeck,
  saveProgrammeSettings,
  setFacilitatorActiveVenture,
  switchActiveVenture,
  toggleCollaboratorStatus,
  toggleMilestoneStatus,
  toggleTaskStatus,
  updateFounderProfile,
  updateHandoffDirectiveStatus,
  updateRoleAssignment,
  updateVentureDetails,
  upsertCompanyDocument,
  upsertRoleAssignment,
  type OnboardingInput,
} from './services/ventureRepository';
import type {
  AICheckInResponse,
  PitchDeck,
  ScopeType,
  SourceChannel,
  Venture,
  VentureStageIndex,
  WorkspaceState,
} from './types/ventureos';

function getDefaultConversationIdForRole(role: CanonicalFourRole): string {
  if (role === 'facilitator') return 'conv_facilitator_default';
  if (role === 'operations') return 'conv_operations_default';
  if (role === 'ceo') return 'conv_ceo_default';
  return 'conv_founder_default';
}

function buildPortfolioDigest(
  workspace: WorkspaceState,
  role: CanonicalFourRole,
  selectedVenture: Venture | null
) {
  const allVentures = getAllPortfolioVentures(workspace);
  const nowMs = Date.now();
  const centreName = workspace.programmeSettings?.ventureCentreName || 'GIEC Venture Centre';
  const cohortName = workspace.programmeSettings?.cohortName || 'CampusX Builder Cohort';

  if (role === 'founder' && selectedVenture) {
    const vMilestones = workspace.milestones.filter(
      (m) => m.ventureId === selectedVenture.id && m.stageIndex === selectedVenture.stageIndex
    );
    const vTasks = workspace.tasks.filter(
      (t) => t.ventureId === selectedVenture.id && t.status !== 'reverted'
    );
    const vEvidence = workspace.evidence.filter((e) => e.ventureId === selectedVenture.id);
    const vAtt = computeAttendanceStats(workspace.attendanceRecords, selectedVenture.id);
    return {
      scope: 'founder_venture',
      ventureCentreName: centreName,
      cohortName,
      currency: 'INR',
      ventureName: selectedVenture.name,
      stage: `${selectedVenture.stageIndex} - ${selectedVenture.stageName}`,
      stageGateStatus: selectedVenture.stageGateStatus,
      milestonesCompleted: vMilestones.filter((m) => m.status === 'completed').length,
      milestonesTotal: vMilestones.length,
      pendingMilestones: vMilestones.filter((m) => m.status !== 'completed').map((m) => m.title),
      openTasks: vTasks.filter((t) => t.status !== 'done').map((t) => t.title).slice(0, 8),
      pendingEvidenceCount: vEvidence.filter((e) => e.verificationStatus === 'pending_verification')
        .length,
      attendanceRatePct: vAtt.ratePct,
    };
  }

  const overallAttendance = computeAttendanceStats(workspace.attendanceRecords);

  const ventureSummaries = allVentures.slice(0, 25).map((v) => {
    const vCheckIns = workspace.checkIns.filter((c) => c.ventureId === v.id);
    const latestIso = vCheckIns[0]?.createdAt ?? v.updatedAt;
    const daysSinceLastUpdate = Math.max(
      0,
      Math.floor((nowMs - new Date(latestIso).getTime()) / (24 * 60 * 60 * 1000))
    );
    const vTasks = workspace.tasks.filter((t) => t.ventureId === v.id && t.status !== 'reverted');
    const vEvidence = workspace.evidence.filter((e) => e.ventureId === v.id);
    const vAtt = computeAttendanceStats(workspace.attendanceRecords, v.id);
    const vSpendPaise = [...workspace.expenses, ...workspace.invoices]
      .filter((item) => item.ventureId === v.id && item.approvalStatus !== 'rejected')
      .reduce((sum, item) => sum + (item.amountCents || 0), 0);

    return {
      id: v.id,
      name: v.name,
      founderName: v.founderName || 'Founder',
      stageIndex: v.stageIndex,
      stageName: v.stageName,
      stageGateStatus: v.stageGateStatus,
      checkInsCount: vCheckIns.length,
      daysSinceLastUpdate,
      inactiveOver7Days: daysSinceLastUpdate > 7,
      openTasksCount: vTasks.filter((t) => t.status !== 'done').length,
      pendingEvidenceCount: vEvidence.filter((e) => e.verificationStatus === 'pending_verification')
        .length,
      attendanceSessions: vAtt.total,
      attendanceRatePct: vAtt.ratePct,
      expenditureInr: Number((vSpendPaise / 100).toFixed(2)),
    };
  });

  const pendingExpenses = workspace.expenses.filter(
    (e) => e.approvalStatus === 'pending_human_approval'
  );
  const pendingInvoices = workspace.invoices.filter(
    (i) => i.approvalStatus === 'pending_human_approval'
  );
  const totalSpendPaise = [...workspace.expenses, ...workspace.invoices]
    .filter((item) => item.approvalStatus !== 'rejected')
    .reduce((sum, item) => sum + (item.amountCents || 0), 0);

  return {
    scope: selectedVenture ? 'single_venture_focus' : 'venture_centre_portfolio',
    ventureCentreName: centreName,
    cohortName,
    currency: 'INR',
    focusedVenture: selectedVenture?.name ?? null,
    totalStartups: allVentures.length,
    inactiveTeamsOver7Days: ventureSummaries
      .filter((v) => v.inactiveOver7Days)
      .map((v) => ({ name: v.name, daysSinceLastUpdate: v.daysSinceLastUpdate })),
    attendanceSummary: {
      totalRecords: overallAttendance.total,
      presentCount: overallAttendance.present,
      absentCount: overallAttendance.absent,
      excusedCount: overallAttendance.excused,
      attendanceRatePct: overallAttendance.ratePct,
    },
    pendingStageGateReviews: allVentures
      .filter((v) => v.stageGateStatus === 'pending_review')
      .map((v) => ({ name: v.name, currentStage: v.stageName })),
    pendingEvidenceCount: workspace.evidence.filter(
      (e) => e.verificationStatus === 'pending_verification'
    ).length,
    pendingExpensesCount: pendingExpenses.length,
    pendingInvoicesCount: pendingInvoices.length,
    totalExpenditureInr: Number((totalSpendPaise / 100).toFixed(2)),
    openDirectivesCount: workspace.handoffDirectives.filter((d) => d.status !== 'done').length,
    publishedReportsCount: workspace.reports.filter((r) => r.approvalStatus === 'published').length,
    recentAnnouncementsCount: workspace.programmeAnnouncements.length,
    ventures: ventureSummaries,
  };
}

function VentureOSApp() {
  const [inviteNotice] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const p = new URLSearchParams(window.location.search).get('invite');
      if (p) return "You have received an invitation link. Sign in with Google to claim your assigned access.";
    }
    return null;
  });
  const [authStatus, setAuthStatus] = useState<'loading' | 'unauthenticated' | 'authenticated'>(
    'loading'
  );
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceState | null>(null);
  const [activeRole, setActiveRole] = useState<CanonicalFourRole>(() =>
    toCanonicalFourRole(loadActiveRolePreference())
  );
  const [staffSelectedVentureId, setStaffSelectedVentureId] = useState<string | null>(null);
  const [activeConversationByRole, setActiveConversationByRole] = useState<
    Partial<Record<CanonicalFourRole, string>>
  >({});

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [superAdminConsoleOpen, setSuperAdminConsoleOpen] = useState(false);
  const [pitchDeckOpen, setPitchDeckOpen] = useState(false);
  const [pitchDeckVentureId, setPitchDeckVentureId] = useState<string | null>(null);
  const [companyVaultOpen, setCompanyVaultOpen] = useState(false);
  const [companyVaultTab, setCompanyVaultTab] = useState<'documents' | 'identity' | 'team'>('documents');
  const [companyVaultVentureId, setCompanyVaultVentureId] = useState<string | null>(null);
  const [streakModalOpen, setStreakModalOpen] = useState(false);
  const [pendingTurn, setPendingTurn] = useState<PendingChatTurn | null>(null);
  const [isSubmittingChat, setIsSubmittingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isOnboarding, setIsOnboarding] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const updateActiveRole = useCallback((nextRole: CanonicalFourRole) => {
    setActiveRole(nextRole);
    saveActiveRolePreference(nextRole);
    setChatError(null);
  }, []);

  const currentUserAssignment = useMemo(() => {
    if (!firebaseUser?.email || !workspace) return null;
    const cleanEmail = normalizeAssignmentEmail(firebaseUser.email);
    return (
      workspace.roleAssignments.find(
        (r) => normalizeAssignmentEmail(r.email) === cleanEmail && r.status === 'active'
      ) ?? null
    );
  }, [firebaseUser?.email, workspace]);

  const isSuperAdmin = useMemo(() => {
    return canAccessSuperAdminConsole({
      email: firebaseUser?.email,
      emailVerified: firebaseUser?.emailVerified,
      assignment: currentUserAssignment,
    });
  }, [firebaseUser?.email, firebaseUser?.emailVerified, currentUserAssignment]);

  const allowedRoles = useMemo(
    () =>
      getAllowedRolesForCaller({
        isDemo: false,
        email: firebaseUser?.email,
        emailVerified: firebaseUser?.emailVerified,
        assignment: currentUserAssignment,
      }),
    [firebaseUser?.email, firebaseUser?.emailVerified, currentUserAssignment]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        setFirebaseUser(null);
        setWorkspace(null);
        setActiveConversationByRole({});
        setAuthStatus('unauthenticated');
        setActionError(null);
        return;
      }

      setFirebaseUser(user);
      setAuthError(null);
      setActionError(null);
      setAuthStatus('loading');

      try {
        let loaded = await loadFirebaseWorkspace(user.uid, user.email, user.displayName);

        if (typeof window !== 'undefined') {
          const urlParams = new URLSearchParams(window.location.search);
          const inviteParam = urlParams.get('invite');
          if (inviteParam) {
            try {
              const claimRes = await claimInvitation('firebase', loaded, inviteParam, {
                uid: user.uid,
                email: user.email || '',
                displayName: user.displayName || undefined,
              });
              loaded = claimRes.nextState;
              window.history.replaceState({}, document.title, window.location.pathname);
            } catch (claimErr) {
              console.warn('Invitation claim failed:', claimErr);
            }
          }
        }

        setWorkspace(loaded);

        const cleanEmail = normalizeAssignmentEmail(user.email);
        const matchedAssignment =
          loaded.roleAssignments.find(
            (r) => normalizeAssignmentEmail(r.email) === cleanEmail && r.status === 'active'
          ) ?? null;

        const callerRoles = getAllowedRolesForCaller({
          isDemo: false,
          email: user.email,
          emailVerified: user.emailVerified,
          assignment: matchedAssignment,
        });

        const savedRole = toCanonicalFourRole(loadActiveRolePreference());
        if (matchedAssignment && matchedAssignment.status === 'active') {
          updateActiveRole(toCanonicalFourRole(matchedAssignment.role));
        } else if (callerRoles.includes(savedRole)) {
          updateActiveRole(savedRole);
        } else {
          updateActiveRole(callerRoles[0] ?? 'founder');
        }

        setStaffSelectedVentureId(loaded.facilitatorActiveVentureId ?? null);
        setAuthStatus('authenticated');

        const loginRole =
          matchedAssignment && matchedAssignment.status === 'active'
            ? toCanonicalFourRole(matchedAssignment.role)
            : callerRoles[0] ?? 'founder';
        logUserSessionEvent('firebase', loaded, {
          userId: user.uid,
          userEmail: user.email || '',
          userName: user.displayName || loaded.founder?.name || 'User',
          role: loginRole,
          eventType: 'login',
          ventureId: loaded.activeVenture?.id,
          ventureName: loaded.activeVenture?.name,
          details: 'Signed in via Google Workspace',
        })
          .then((res) => setWorkspace(res.nextState))
          .catch(() => {});
      } catch (err) {
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Unable to load your workspace right now. Please try signing in again.'
        );
        setAuthStatus('unauthenticated');
      }
    });

    return () => unsub();
  }, [updateActiveRole]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In failed.';
      if (msg.includes('popup-closed-by-user')) {
        setAuthError('Sign-in popup was closed before completing.');
      } else {
        setAuthError('Unable to complete Google Sign-In right now.');
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setDrawerOpen(false);
    setSuperAdminConsoleOpen(false);
    setPitchDeckOpen(false);
    setCompanyVaultOpen(false);
    setStreakModalOpen(false);
    if (firebaseUser && workspace) {
      try {
        await logUserSessionEvent('firebase', workspace, {
          userId: firebaseUser.uid,
          userEmail: firebaseUser.email || '',
          userName: firebaseUser.displayName || workspace.founder?.name || 'User',
          role: effectiveRole,
          eventType: 'logout',
          ventureId: selectedVenture?.id,
          ventureName: selectedVenture?.name,
          details: 'User signed out',
        });
      } catch {
        // Proceed with sign-out even if session log fails
      }
    }
    await signOut(auth);
    setWorkspace(null);
    setFirebaseUser(null);
    setActiveConversationByRole({});
    setAuthStatus('unauthenticated');
  };

  const handleCompleteOnboarding = async (input: OnboardingInput) => {
    if (!firebaseUser) return;
    setIsOnboarding(true);
    setAuthError(null);
    try {
      const created = await createOnboardingWorkspace(
        'firebase',
        firebaseUser.uid,
        firebaseUser.email || 'founder@cx.educationally.in',
        firebaseUser.photoURL ?? undefined,
        input
      );
      setWorkspace(created);
      updateActiveRole('founder');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not create your startup workspace.');
    } finally {
      setIsOnboarding(false);
    }
  };

  const getIdToken = useCallback(async () => {
    if (!auth.currentUser) return null;
    return auth.currentUser.getIdToken();
  }, []);

  const runMutation = async (fn: () => Promise<WorkspaceState>) => {
    setIsBusy(true);
    setActionError(null);
    try {
      const updated = await fn();
      setWorkspace(updated);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Action could not be saved.');
    } finally {
      setIsBusy(false);
    }
  };

  const allPortfolioVentures = useMemo(
    () => (workspace ? getAllPortfolioVentures(workspace) : []),
    [workspace]
  );

  const effectiveRole: CanonicalFourRole = allowedRoles.includes(activeRole)
    ? activeRole
    : (allowedRoles[0] ?? 'founder');

  const selectedVenture: Venture | null = useMemo(() => {
    if (!workspace) return null;
    if (effectiveRole === 'founder') {
      return workspace.activeVenture;
    }
    if (!staffSelectedVentureId) return null;
    return allPortfolioVentures.find((v) => v.id === staffSelectedVentureId) ?? null;
  }, [workspace, effectiveRole, staffSelectedVentureId, allPortfolioVentures]);

  const activeConversationId = useMemo(() => {
    const chosen = activeConversationByRole[effectiveRole];
    if (chosen) return chosen;
    if (workspace) {
      const matchingRoleConvs = workspace.conversations
        .filter((c) => {
          if (effectiveRole === 'founder') return c.role === 'founder';
          if (effectiveRole === 'facilitator') return c.role === 'facilitator' || c.role === 'mentor';
          if (effectiveRole === 'operations') return c.role === 'operations' || c.role === 'finance';
          return c.role === 'ceo' || c.role === 'admin';
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      if (matchingRoleConvs[0]) {
        return matchingRoleConvs[0].conversationId;
      }
    }
    return getDefaultConversationIdForRole(effectiveRole);
  }, [activeConversationByRole, effectiveRole, workspace]);

  const handleSelectConversation = useCallback(
    (conversationId: string) => {
      setActiveConversationByRole((prev) => ({
        ...prev,
        [effectiveRole]: conversationId,
      }));
      setChatError(null);
    },
    [effectiveRole]
  );

  const handleNewChat = async () => {
    if (!workspace) return;
    setIsBusy(true);
    setActionError(null);
    setChatError(null);
    try {
      const { nextState, conversation } = await createNewConversationThread(
        'firebase',
        workspace,
        effectiveRole,
        selectedVenture?.id ?? null
      );
      setWorkspace(nextState);
      setActiveConversationByRole((prev) => ({
        ...prev,
        [effectiveRole]: conversation.conversationId,
      }));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not start a new chat.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSelectVentureScope = async (ventureId: string | null) => {
    if (!workspace) return;
    if (effectiveRole === 'founder') {
      if (ventureId) {
        await runMutation(() => switchActiveVenture('firebase', workspace, ventureId));
      }
      return;
    }
    setStaffSelectedVentureId(ventureId);
    if (ventureId) {
      await runMutation(() => setFacilitatorActiveVenture('firebase', workspace, ventureId));
    }
  };

  const handleSubmitChatMessage = async (payload: ComposerSubmitPayload) => {
    if (!workspace || !workspace.founder) return;

    const convId = activeConversationId;
    const sourceChannel: SourceChannel =
      effectiveRole === 'facilitator'
        ? 'facilitator_chat'
        : effectiveRole === 'operations'
          ? 'coordinator_chat'
          : effectiveRole === 'ceo'
            ? 'ceo_chat'
            : 'founder_chat';

    const activeConv = workspace.conversations.find((c) => c.conversationId === convId);
    const preferredScopeMode: 'auto' | ScopeType = 'auto';

    setChatError(null);
    setPendingTurn({
      rawInput: payload.rawInput,
      attachmentPreview: payload.attachmentPreview,
      attachmentName: payload.attachmentName,
      attachmentKind: payload.attachmentKind,
      createdAt: new Date().toISOString(),
    });
    setIsSubmittingChat(true);

    try {
      const token = await getIdToken();
      if (!token) {
        throw new Error('Your session expired. Please sign in again.');
      }

      const portfolioDescriptors = allPortfolioVentures.map(toVentureDescriptor);
      const digest = buildPortfolioDigest(workspace, effectiveRole, selectedVenture);
      const roleDef = getRoleDefinition(effectiveRole);

      const resp = await fetch(buildApiUrl('/api/ai/checkin'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          message: payload.rawInput,
          attachmentBase64: payload.attachmentBase64,
          attachmentMimeType: payload.attachmentMimeType,
          attachmentName: payload.attachmentName,
          actorRole: effectiveRole,
          programmeId: workspace.programmeId,
          organisationId: workspace.organisationId,
          selectedVentureId: selectedVenture?.id ?? null,
          preferredScopeMode,
          conversationContext: {
            conversationId: convId,
            activeVentureId: selectedVenture?.id ?? activeConv?.activeVentureId ?? null,
            scopeType: activeConv?.scopeType ?? (selectedVenture ? 'venture' : 'portfolio'),
          },
          portfolioVentures: portfolioDescriptors,
          portfolioDigest: digest,
          ventureContext: selectedVenture
            ? {
                id: selectedVenture.id,
                name: selectedVenture.name,
                stageIndex: selectedVenture.stageIndex,
                stageName: selectedVenture.stageName,
                industry: selectedVenture.industry,
                venturesList: workspace.ventures.map((v) => v.name),
              }
            : {
                name: workspace.programmeSettings?.ventureCentreName || 'Venture Centre Portfolio',
                stageIndex: 1,
                stageName: 'Portfolio Oversight',
                industry: 'Multi-Sector',
              },
          founderContext: {
            name:
              effectiveRole === 'founder'
                ? workspace.founder.name
                : firebaseUser?.displayName || roleDef.title,
            questLevelName: workspace.founder.questLevelName,
            questXp: workspace.founder.questXp,
          },
        }),
      });

      const data = await parseApiJson<AICheckInResponse & { error?: string }>(
        resp,
        'AI check-in failed.'
      );
      if (!resp.ok || !data.assistantReply) {
        throw new Error(data.error || 'Could not process your message.');
      }

      const updated = await applyAICheckInResult('firebase', workspace, {
        rawInput: payload.rawInput,
        inputMode: payload.inputMode,
        attachmentPreview: payload.attachmentPreview,
        attachmentName: payload.attachmentName,
        attachmentKind: payload.attachmentKind,
        aiResult: data,
        actorRole: effectiveRole,
        actorName:
          effectiveRole === 'founder'
            ? workspace.founder.name
            : firebaseUser?.displayName || roleDef.title,
        conversationId: convId,
        sourceChannel,
        selectedVentureId: selectedVenture?.id ?? null,
      });
      setWorkspace(updated);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to send message right now.');
    } finally {
      setPendingTurn(null);
      setIsSubmittingChat(false);
    }
  };

  if (authStatus === 'loading') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAF8FF] px-4 text-[#16132B]">
        <CampusXLogo />
        <div className="mt-4 inline-flex items-center gap-2 text-xs text-[#6B6687]">
          <Loader2 className="h-4 w-4 animate-spin text-[#6D28D9]" />
          <span>Opening workspace...</span>
        </div>
      </div>
    );
  }

  if (authStatus === 'unauthenticated' || !firebaseUser) {
    return (
      <AuthGateView
        onGoogleSignIn={handleGoogleSignIn}
        isSigningIn={isSigningIn}
        errorMessage={authError}
        inviteMessage={inviteNotice}
      />
    );
  }

  // New Student / Founder onboarding (only when no founder profile exists and not staff)
  if (!workspace || !workspace.founder || (effectiveRole === 'founder' && !workspace.activeVenture)) {
    return (
      <OnboardingWizard
        defaultName={firebaseUser.displayName || ''}
        onComplete={handleCompleteOnboarding}
        isSubmitting={isOnboarding}
        errorMessage={authError}
      />
    );
  }

  const userDisplayName = firebaseUser.displayName || workspace.founder.name;
  const userInitial = userDisplayName.charAt(0).toUpperCase() || 'C';
  const centreName = workspace.programmeSettings?.ventureCentreName || 'GIEC Venture Centre';

  return (
    <div className="flex h-[100dvh] flex-col bg-[#FAF8FF] text-[#16132B] overflow-hidden">
      {/* Minimal Single-Row ChatGPT-Style Top Header */}
      <header className="sticky top-0 z-30 flex h-13 sm:h-14 shrink-0 items-center justify-between gap-1.5 border-b border-[#EAE4F7] bg-white/95 px-2.5 backdrop-blur-md sm:gap-2 sm:px-5">
        {/* Left: Drawer trigger + Clean Brand (New Chat available in drawer on mobile, button on desktop) */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open workspace sidebar"
            className="flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-xl text-[#524C6B] hover:bg-[#F5F2FF] hover:text-[#16132B] transition-colors"
          >
            <PanelLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={handleNewChat}
            aria-label="Start new chat"
            title="New Chat"
            className="hidden sm:flex h-8.5 w-8.5 shrink-0 items-center justify-center rounded-xl text-[#524C6B] hover:bg-[#F5F2FF] hover:text-[#6D28D9] transition-colors disabled:opacity-50"
          >
            <SquarePen className="h-[18px] w-[18px]" />
          </button>
          <div className="pl-0.5 sm:pl-1">
            <CampusXLogo compact />
          </div>
        </div>

        {/* Center: Clean Startup / Scope Context Selector */}
        <div className="hidden min-w-0 max-w-xs flex-1 justify-center md:flex">
          {effectiveRole === 'founder' ? (
            workspace.ventures.length > 1 ? (
              <select
                aria-label="Active startup"
                value={workspace.activeVenture?.id ?? ''}
                onChange={(e) => handleSelectVentureScope(e.target.value)}
                className="h-8 max-w-[220px] truncate rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-2.5 text-xs font-semibold text-[#16132B] outline-none focus:border-[#6D28D9]"
              >
                {workspace.ventures.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} · {v.stageName}
                  </option>
                ))}
              </select>
            ) : (
              workspace.activeVenture && (
                <span className="truncate text-xs font-medium text-[#524C6B]">
                  <strong className="font-semibold text-[#16132B]">
                    {workspace.activeVenture.name}
                  </strong>{' '}
                  · {workspace.activeVenture.stageName}
                </span>
              )
            )
          ) : (
            <select
              aria-label="Venture focus scope"
              value={staffSelectedVentureId ?? '__all__'}
              onChange={(e) =>
                handleSelectVentureScope(e.target.value === '__all__' ? null : e.target.value)
              }
              className="h-8 max-w-[280px] truncate rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-2.5 text-xs font-semibold text-[#16132B] outline-none focus:border-[#6D28D9]"
            >
              <option value="__all__">
                All Ventures · {centreName} ({allPortfolioVentures.length})
              </option>
              {allPortfolioVentures.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} · {v.founderName || 'Founder'} · {v.stageName}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Right: Startup Tools + Super Admin Access + Account Avatar */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {(selectedVenture || workspace.activeVenture || allPortfolioVentures[0]) && (
            <>
              <button
                type="button"
                onClick={() => {
                  const target = selectedVenture ?? workspace.activeVenture ?? allPortfolioVentures[0] ?? null;
                  setPitchDeckVentureId(target?.id ?? null);
                  setPitchDeckOpen(true);
                }}
                title="Open Dynamic Pitch Deck Maker"
                className="hidden sm:inline-flex h-8 sm:h-8.5 items-center gap-1.5 rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-2.5 py-1 text-xs font-semibold text-[#4C1D95] hover:bg-[#EDE9FE] transition-colors whitespace-nowrap shrink-0"
              >
                <Presentation className="h-3.5 w-3.5 text-[#6D28D9]" />
                <span className="hidden lg:inline">Pitch Deck</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = selectedVenture ?? workspace.activeVenture ?? allPortfolioVentures[0] ?? null;
                  setCompanyVaultVentureId(target?.id ?? null);
                  setCompanyVaultTab('identity');
                  setCompanyVaultOpen(true);
                }}
                title="Startup Profile, Socials & Company Vault"
                className="hidden sm:inline-flex h-8 sm:h-8.5 items-center gap-1.5 rounded-lg border border-[#EAE4F7] bg-[#FAF8FF] px-2.5 py-1 text-xs font-semibold text-[#4C1D95] hover:bg-[#EDE9FE] transition-colors whitespace-nowrap shrink-0"
              >
                <FolderArchive className="h-3.5 w-3.5 text-[#6D28D9]" />
                <span className="hidden lg:inline">Profile &amp; Vault</span>
              </button>
            </>
          )}

          {effectiveRole === 'founder' && (
            <button
              type="button"
              onClick={() => setStreakModalOpen(true)}
              title="View & Share Your Builder Streak"
              className="hidden sm:inline-flex h-8 sm:h-8.5 items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 font-mono text-xs font-bold tabular-nums text-amber-800 hover:bg-amber-100 transition-colors whitespace-nowrap shrink-0"
            >
              <Flame className="h-3.5 w-3.5 text-amber-500" />
              <span>{workspace.founder.streakDays}d</span>
            </button>
          )}

          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => setSuperAdminConsoleOpen(true)}
              title="Open Super Admin Console (Master Oversight)"
              className="inline-flex h-8 sm:h-8.5 items-center gap-1.5 rounded-lg bg-[#5B21B6] px-2.5 py-1 text-xs font-bold text-white shadow-xs hover:bg-[#4C1D95] transition-colors whitespace-nowrap shrink-0"
            >
              <Shield className="h-3.5 w-3.5 text-amber-300" />
              <span className="hidden sm:inline">Super Admin</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open account and workspace controls"
            className="flex h-8 w-8 sm:h-8.5 sm:w-8.5 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#E4DCFC] text-xs font-bold text-[#4C1D95] hover:bg-[#D8CCFA] transition-colors"
          >
            {workspace.founder.avatarUrl ? (
              <img
                src={workspace.founder.avatarUrl}
                alt={userDisplayName}
                className="h-full w-full object-cover"
              />
            ) : (
              userInitial
            )}
          </button>
        </div>
      </header>

      {actionError && (
        <div
          role="alert"
          className="mx-auto mt-2 w-full max-w-3xl px-4 text-xs text-rose-800 sm:px-6"
        >
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2">
            {actionError}
          </div>
        </div>
      )}

      {/* Full-Height Conversation Canvas (No Bottom Navigation Bar) */}
      <WorkspaceChatView
        role={effectiveRole}
        activeConversationId={activeConversationId}
        workspace={workspace}
        selectedVenture={selectedVenture}
        getIdToken={getIdToken}
        pendingTurn={pendingTurn}
        isSubmitting={isSubmittingChat}
        isBusy={isBusy}
        errorMessage={chatError}
        onSubmitMessage={handleSubmitChatMessage}
        onRevertAudit={(auditId) =>
          runMutation(() => revertAuditRecord('firebase', workspace, auditId))
        }
        onResolveReminderDate={(reminderId, dueLabel) =>
          runMutation(() => resolveReminderDueLabel('firebase', workspace, reminderId, dueLabel))
        }
        onReviewEvidence={(evidenceId, status) =>
          runMutation(() => reviewEvidenceItem('firebase', workspace, evidenceId, status))
        }
        onReviewStageGate={(decision, ventureId) =>
          runMutation(() =>
            reviewStageGateTransition('firebase', workspace, decision, ventureId)
          )
        }
        onReviewFinancial={(kind, itemId, decision) =>
          runMutation(() => reviewFinancialEntry('firebase', workspace, kind, itemId, decision))
        }
        onCreateHandoff={(input) =>
          runMutation(() =>
            createManualHandoffDirective('firebase', workspace, {
              fromRole:
                effectiveRole === 'operations' || effectiveRole === 'ceo'
                  ? effectiveRole
                  : 'facilitator',
              fromName: userDisplayName,
              targetRole: input.targetRole,
              title: input.title,
              detail: input.detail,
              ventureId: input.ventureId,
              conversationId: activeConversationId,
            })
          )
        }
        onUpdateHandoffStatus={(directiveId, status) =>
          runMutation(() => updateHandoffDirectiveStatus('firebase', workspace, directiveId, status))
        }
        onExportCsv={() => downloadOperationsCsv(workspace)}
        onExportExecutiveBrief={() => downloadExecutiveBriefMarkdown(workspace)}
      />

      {/* Slide-Over Workspace & Role Controls Sidebar */}
      <WorkspaceDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        role={effectiveRole}
        activeConversationId={activeConversationId}
        workspace={workspace}
        userEmail={firebaseUser.email}
        userDisplayName={userDisplayName}
        selectedVentureId={
          effectiveRole === 'founder' ? (workspace.activeVenture?.id ?? null) : staffSelectedVentureId
        }
        onSelectVenture={handleSelectVentureScope}
        onSelectConversation={handleSelectConversation}
        onNewChat={handleNewChat}
        onCreateVenture={(input: {
          name: string;
          tagline: string;
          industry: string;
          problemStatement: string;
          stageIndex: VentureStageIndex;
        }) => runMutation(() => createVentureRecord('firebase', workspace, input))}
        onToggleMilestone={(milestoneId) =>
          runMutation(() => toggleMilestoneStatus('firebase', workspace, milestoneId))
        }
        onToggleTask={(taskId) =>
          runMutation(() => toggleTaskStatus('firebase', workspace, taskId))
        }
        onRequestStageReview={() =>
          runMutation(() => requestVentureStageReview('firebase', workspace))
        }
        onReviewStageGate={(decision, ventureId) =>
          runMutation(() =>
            reviewStageGateTransition('firebase', workspace, decision, ventureId)
          )
        }
        onReviewEvidence={(evidenceId, status) =>
          runMutation(() => reviewEvidenceItem('firebase', workspace, evidenceId, status))
        }
        onReviewFinancial={(kind, itemId, decision) =>
          runMutation(() => reviewFinancialEntry('firebase', workspace, kind, itemId, decision))
        }
        onPublishReport={(reportId) =>
          runMutation(() => publishVentureReport('firebase', workspace, reportId))
        }
        onSaveGeneratedReport={(rep, ventureId) =>
          runMutation(() => saveGeneratedReport('firebase', workspace, rep, ventureId))
        }
        onUpsertRoleAssignment={(input) =>
          runMutation(() => upsertRoleAssignment('firebase', workspace, input))
        }
        onUpdateRoleAssignment={(assignmentId, updates) =>
          runMutation(() => updateRoleAssignment('firebase', workspace, assignmentId, updates))
        }
        onUpdateHandoffStatus={(directiveId, status) =>
          runMutation(() => updateHandoffDirectiveStatus('firebase', workspace, directiveId, status))
        }
        onSaveProgrammeSettings={(input) =>
          runMutation(() => saveProgrammeSettings('firebase', workspace, input))
        }
        onExportCsv={() => downloadOperationsCsv(workspace)}
        onExportExecutiveBrief={() => downloadExecutiveBriefMarkdown(workspace)}
        getIdToken={getIdToken}
        onSignOut={handleSignOut}
        isBusy={isBusy}
        isSuperAdmin={isSuperAdmin}
        onOpenSuperAdminConsole={() => setSuperAdminConsoleOpen(true)}
        onOpenPitchDeck={() => {
          const target = selectedVenture ?? workspace.activeVenture ?? allPortfolioVentures[0] ?? null;
          setPitchDeckVentureId(target?.id ?? null);
          setPitchDeckOpen(true);
        }}
        onOpenCompanyVault={(initialTab = 'documents') => {
          const target = selectedVenture ?? workspace.activeVenture ?? allPortfolioVentures[0] ?? null;
          setCompanyVaultVentureId(target?.id ?? null);
          setCompanyVaultTab(initialTab);
          setCompanyVaultOpen(true);
        }}
        onOpenStreakModal={() => setStreakModalOpen(true)}
      />

      {isSuperAdmin && (
        <SuperAdminConsole
          open={superAdminConsoleOpen}
          onClose={() => setSuperAdminConsoleOpen(false)}
          workspace={workspace}
          userEmail={firebaseUser.email}
          onReviewStageGate={(decision, ventureId) =>
            runMutation(() =>
              reviewStageGateTransition('firebase', workspace, decision, ventureId)
            )
          }
          onReviewEvidence={(evidenceId, status) =>
            runMutation(() => reviewEvidenceItem('firebase', workspace, evidenceId, status))
          }
          onReviewFinancial={(kind, itemId, decision) =>
            runMutation(() => reviewFinancialEntry('firebase', workspace, kind, itemId, decision))
          }
          onToggleTask={(taskId) =>
            runMutation(() => toggleTaskStatus('firebase', workspace, taskId))
          }
          onToggleMilestone={(milestoneId) =>
            runMutation(() => toggleMilestoneStatus('firebase', workspace, milestoneId))
          }
          onUpsertRoleAssignment={(input) =>
            runMutation(() => upsertRoleAssignment('firebase', workspace, input))
          }
          onUpdateRoleAssignment={(assignmentId, updates) =>
            runMutation(() => updateRoleAssignment('firebase', workspace, assignmentId, updates))
          }
          onCreateInvitation={async (input) => {
            let createdUrl = '';
            await runMutation(async () => {
              let baseWorkspace = workspace;
              let resolvedVentureId = input.ventureId ?? null;
              let resolvedVentureName = input.ventureName ?? null;
              if (input.newStartup) {
                baseWorkspace = await createVentureRecord('firebase', baseWorkspace, {
                  ...input.newStartup,
                  keepActiveVenture: true,
                });
                const created = baseWorkspace.ventures[0];
                if (created) {
                  resolvedVentureId = created.id;
                  resolvedVentureName = created.name;
                }
              }
              const res = await createInvitation('firebase', baseWorkspace, {
                role: input.role,
                ventureId: resolvedVentureId,
                ventureName: resolvedVentureName,
                targetEmail: input.targetEmail,
                assignedName: input.assignedName,
                createdByUserId: firebaseUser.uid,
                createdByRole: effectiveRole,
                createdByName: firebaseUser.displayName || 'Super Admin',
              });
              createdUrl = res.inviteUrl;
              return res.nextState;
            });
            return createdUrl;
          }}
          onImportCohortSpreadsheet={async (rows) => {
            let importResult = {
              startupsImported: 0,
              membershipsCreated: 0,
              activitiesLogged: 0,
              evidenceItemsCreated: 0,
            };
            await runMutation(async () => {
              const res = await importCohortSpreadsheetData('firebase', workspace, rows);
              importResult = res.result;
              return res.nextState;
            });
            return importResult;
          }}
          onSaveProgrammeSettings={(input) =>
            runMutation(() => saveProgrammeSettings('firebase', workspace, input))
          }
          onUpdateVentureDetails={(ventureId, updates) =>
            runMutation(async () => {
              const res = await updateVentureDetails('firebase', workspace, ventureId, updates);
              return res.nextState;
            })
          }
          onCreateStartup={async (input) => {
            let createdVenture: Venture | null = null;
            await runMutation(async () => {
              const nextState = await createVentureRecord('firebase', workspace, {
                ...input,
                keepActiveVenture: true,
              });
              createdVenture = nextState.ventures[0] ?? null;
              return nextState;
            });
            return createdVenture;
          }}
          onAddTeamMember={(input) =>
            runMutation(() => addVentureCollaborator('firebase', workspace, input))
          }
          onToggleTeamMemberStatus={(membershipId) =>
            runMutation(() =>
              toggleCollaboratorStatus('firebase', workspace, membershipId, {
                allowToggleLead: true,
              })
            )
          }
          onOpenVenturePitchDeck={(ventureId) => {
            setPitchDeckVentureId(ventureId);
            setPitchDeckOpen(true);
          }}
          onOpenVentureVault={(ventureId) => {
            setCompanyVaultVentureId(ventureId);
            setCompanyVaultTab('documents');
            setCompanyVaultOpen(true);
          }}
          onExportCsv={() => downloadOperationsCsv(workspace)}
          onExportExecutiveBrief={() => downloadExecutiveBriefMarkdown(workspace)}
          activeRole={effectiveRole}
          onChangeRole={(r) => updateActiveRole(r)}
          isBusy={isBusy}
        />
      )}

      {/* Interactive Dynamic Pitch Deck Maker */}
      {(() => {
        const deckVenture =
          allPortfolioVentures.find((v) => v.id === pitchDeckVentureId) ??
          selectedVenture ??
          workspace.activeVenture ??
          allPortfolioVentures[0] ??
          null;
        const matchedDeck: PitchDeck | null = deckVenture
          ? (workspace.pitchDecks.find((d) => d.ventureId === deckVenture.id) ?? null)
          : null;
        return (
          <PitchDeckMaker
            open={pitchDeckOpen}
            onClose={() => setPitchDeckOpen(false)}
            venture={deckVenture}
            pitchDeck={matchedDeck}
            onUpdateDeck={(updatedDeck) =>
              runMutation(() => savePitchDeck('firebase', workspace, updatedDeck))
            }
            isBusy={isBusy}
          />
        );
      })()}

      {/* Startup Profile, Socials & Company Document Vault */}
      {(() => {
        const vaultVenture =
          allPortfolioVentures.find((v) => v.id === companyVaultVentureId) ??
          selectedVenture ??
          workspace.activeVenture ??
          allPortfolioVentures[0] ??
          null;
        return (
          <CompanyVaultModal
            open={companyVaultOpen}
            onClose={() => setCompanyVaultOpen(false)}
            venture={vaultVenture}
            founder={workspace.founder}
            documents={workspace.companyDocuments}
            memberships={workspace.memberships}
            initialTab={companyVaultTab}
            onUploadDocument={(input) =>
              runMutation(async () => {
                const res = await upsertCompanyDocument('firebase', workspace, {
                  ...input,
                  uploadedByUserId: firebaseUser.uid,
                  uploadedByUserName: userDisplayName,
                });
                return res.nextState;
              })
            }
            onUpdateVenture={(ventureId, updates) =>
              runMutation(async () => {
                const res = await updateVentureDetails('firebase', workspace, ventureId, updates);
                return res.nextState;
              })
            }
            onUpdateFounder={(updates) =>
              runMutation(async () => {
                const res = await updateFounderProfile('firebase', workspace, updates);
                return res.nextState;
              })
            }
            onAddTeamMember={(input) =>
              runMutation(() => addVentureCollaborator('firebase', workspace, input))
            }
            onToggleTeamMemberStatus={(membershipId) =>
              runMutation(() => toggleCollaboratorStatus('firebase', workspace, membershipId))
            }
            isBusy={isBusy}
          />
        );
      })()}

      {/* Shareable Builder Streak Modal (LinkedIn Post & Instagram Story) */}
      <StreakCelebrationModal
        open={streakModalOpen}
        onClose={() => setStreakModalOpen(false)}
        founder={workspace.founder}
        venture={selectedVenture ?? workspace.activeVenture}
        streakDays={Math.max(1, workspace.founder.streakDays)}
      />

      <OfflineIndicator />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <VentureOSApp />
    </ErrorBoundary>
  );
}
