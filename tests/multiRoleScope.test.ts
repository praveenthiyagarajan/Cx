import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { handler as netlifyApiHandler, normalizeNetlifyApiPath } from '../netlify/functions/api.ts';
import { createApp } from '../server.ts';
import { parseApiJson } from '../src/lib/apiClient.ts';
import {
  DEFAULT_ORGANISATION_ID,
  DEFAULT_PROGRAMME_ID,
  DEMO_USER_ID,
  createInitialDemoWorkspace,
} from '../src/data/demoSeed.ts';
import {
  detectAttendanceLogIntent,
  detectReminderTimingAmbiguity,
  resolveConversationContext,
  toVentureDescriptor,
} from '../src/lib/scopeResolver.ts';
import {
  buildExecutiveBriefMarkdown,
  buildOperationsCsvContent,
  computeAttendanceStats,
  formatCurrencyInr,
} from '../src/lib/exportUtils.ts';
import {
  APP_CANONICAL_URL,
  APP_DOMAIN,
  buildInviteUrl,
  isAllowedAppOrigin,
  resolveFirebaseAuthDomain,
} from '../src/lib/appConfig.ts';
import {
  ALL_WORKSPACE_ROLES,
  PRIMARY_ADMIN_EMAIL,
  canAccessSuperAdminConsole,
  getAllowedRolesForCaller,
  makeRoleAssignmentId,
  normalizeAssignmentEmail,
} from '../src/lib/roleDirectory.ts';
import {
  addVentureCollaborator,
  applyAICheckInResult,
  claimInvitation,
  createInvitation,
  createManualHandoffDirective,
  createNewConversationThread,
  createVentureRecord,
  generateInitialPitchDeck,
  getStaffPortfolioLoadPlan,
  importCohortSpreadsheetData,
  loadActiveRolePreference,
  loadDemoWorkspace,
  mergeByIdDesc,
  reviewStageGateTransition,
  saveActiveRolePreference,
  saveDemoWorkspace,
  saveGeneratedReport,
  savePitchDeck,
  saveProgrammeSettings,
  setFacilitatorActiveVenture,
  submitMentorSessionFeedback,
  switchActiveVenture,
  toggleCollaboratorStatus,
  updateHandoffDirectiveStatus,
  updateRoleAssignment,
  updateVentureDetails,
  upsertCompanyDocument,
  upsertRoleAssignment,
} from '../src/services/ventureRepository.ts';
import { BASELINE_COHORT_STARTUPS, parseCohortSpreadsheetCsv } from '../src/lib/cohortBaselineData.ts';
import type { AICheckInResponse, RoleAssignment, Venture, WorkspaceState } from '../src/types/ventureos.ts';

function setupMockLocalStorage() {
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
  return store;
}

function makeVenture(overrides: Partial<Venture> & { id: string; ownerId: string; name: string }): Venture {
  const now = new Date().toISOString();
  return {
    id: overrides.id,
    ownerId: overrides.ownerId,
    founderName: overrides.founderName ?? 'Founder',
    name: overrides.name,
    tagline: overrides.tagline ?? `${overrides.name} tagline`,
    industry: overrides.industry ?? 'Technology',
    stageIndex: overrides.stageIndex ?? 1,
    stageName: overrides.stageName ?? 'Idea & Discovery',
    stageGateStatus: 'active',
    customerDiscoveryCount: overrides.customerDiscoveryCount ?? 0,
    productProgressPct: overrides.productProgressPct ?? 20,
    organisationId: overrides.organisationId ?? DEFAULT_ORGANISATION_ID,
    programmeId: overrides.programmeId ?? DEFAULT_PROGRAMME_ID,
    memberUserIds: overrides.memberUserIds ?? [overrides.ownerId],
    createdAt: now,
    updatedAt: now,
  };
}

function makeBaseAIResponse(overrides: Partial<AICheckInResponse> = {}): AICheckInResponse {
  return {
    status: 'executed',
    scopeType: 'venture',
    resolvedVentureId: 'venture_local_1',
    resolvedVentureName: 'My Venture',
    resolutionSource: 'single_membership',
    detectedVentureName: 'My Venture',
    assistantReply: 'Recorded your update.',
    activitySummary: 'Logged structured update.',
    structuredRows: [{ kind: 'activity', label: 'Activity', detail: 'Logged update' }],
    badgeLabel: '',
    extractedActivities: [],
    routineTasks: [],
    blockers: [],
    nextBestAction: 'Proceed with next validation step.',
    xpAwarded: 50,
    customerDiscoveryIncrement: 0,
    productProgressIncrement: 5,
    gatedRequests: [],
    ...overrides,
  };
}

test('1. Founder A submits an activity -> updates only Founder A startup', async () => {
  setupMockLocalStorage();
  const base = createInitialDemoWorkspace();
  const founderAVenture = base.activeVenture!;
  const founderBVenture = makeVenture({
    id: 'venture_founder_b',
    ownerId: 'founder_b_uid',
    founderName: 'Priya',
    name: 'BetaPulse',
  });
  const state: WorkspaceState = {
    ...base,
    portfolioVentures: [founderBVenture, ...base.portfolioVentures],
  };
  const allDescriptors = [...state.ventures, ...state.portfolioVentures].map(toVentureDescriptor);

  const scope = resolveConversationContext({
    message: 'Today I interviewed 3 clinic directors about onboarding workflows.',
    actorUserId: DEMO_USER_ID,
    actorRole: 'founder',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    selectedVentureId: founderAVenture.id,
    allKnownVentures: allDescriptors,
  });

  assert.equal(scope.status, 'resolved');
  assert.equal(scope.httpStatus, 200);
  assert.equal(scope.targetVenture?.id, founderAVenture.id);

  const updated = await applyAICheckInResult('demo', state, {
    rawInput: 'Today I interviewed 3 clinic directors.',
    inputMode: 'text',
    actorRole: 'founder',
    actorName: state.founder!.name,
    selectedVentureId: scope.targetVenture!.id,
    aiResult: makeBaseAIResponse({
      resolvedVentureId: scope.targetVenture!.id,
      resolvedVentureName: scope.targetVenture!.name,
      detectedVentureName: scope.targetVenture!.name,
      extractedActivities: [
        {
          title: 'Clinic director discovery interviews',
          outcome: '3 interviews completed',
          category: 'customer_discovery',
        },
      ],
    }),
  });

  assert.equal(updated.activities.filter((a) => a.ventureId === founderAVenture.id).length, 1);
  assert.equal(updated.activities.filter((a) => a.ventureId === founderBVenture.id).length, 0);
  assert.equal(updated.activities.filter((a) => a.ventureId === 'venture_vialflow').length, 0);
});

test('2. Founder B submits an expense -> updates only Founder B startup', async () => {
  setupMockLocalStorage();
  const base = createInitialDemoWorkspace();
  const founderBVenture = makeVenture({
    id: 'venture_founder_b',
    ownerId: 'founder_b_uid',
    founderName: 'Founder B',
    name: 'BetaPulse',
  });
  const state: WorkspaceState = {
    ...base,
    founder: {
      ...base.founder!,
      userId: 'founder_b_uid',
      name: 'Founder B',
      activeVentureId: founderBVenture.id,
    },
    ventures: [founderBVenture],
    activeVenture: founderBVenture,
  };
  const allDescriptors = [...state.ventures, ...state.portfolioVentures].map(toVentureDescriptor);

  const scope = resolveConversationContext({
    message: 'Bought 2 sensors for ₹1,800 today.',
    actorUserId: 'founder_b_uid',
    actorRole: 'founder',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    selectedVentureId: founderBVenture.id,
    allKnownVentures: allDescriptors,
  });

  assert.equal(scope.status, 'resolved');
  assert.equal(scope.targetVenture?.id, founderBVenture.id);

  const updated = await applyAICheckInResult('demo', state, {
    rawInput: 'Bought 2 sensors for ₹1,800 today.',
    inputMode: 'text',
    actorRole: 'founder',
    actorName: 'Founder B',
    selectedVentureId: founderBVenture.id,
    aiResult: makeBaseAIResponse({
      resolvedVentureId: founderBVenture.id,
      resolvedVentureName: founderBVenture.name,
      detectedVentureName: founderBVenture.name,
      gatedRequests: [
        {
          actionType: 'expense_approval',
          title: '2 sensors purchase',
          reason: 'Financial expense requires approval',
          amountCents: 180000,
        },
      ],
    }),
  });

  assert.equal(updated.expenses.length, 1);
  assert.equal(updated.expenses[0].ventureId, founderBVenture.id);
  assert.equal(updated.expenses.filter((e) => e.ventureId === 'venture_local_1').length, 0);
});

test('3. Chief Facilitator selects VialFlow and logs mentor review + follow-up task + next-week reminder clarification', async () => {
  setupMockLocalStorage();
  let state = createInitialDemoWorkspace();
  state = await setFacilitatorActiveVenture('demo', state, 'venture_vialflow');
  const allDescriptors = [...state.ventures, ...state.portfolioVentures].map(toVentureDescriptor);
  const msg = 'The mentor reviewed their prototype. Schedule a follow-up for next week.';

  const scope = resolveConversationContext({
    message: msg,
    actorUserId: DEMO_USER_ID,
    actorRole: 'facilitator',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    selectedVentureId: state.facilitatorActiveVentureId,
    allKnownVentures: allDescriptors,
  });

  assert.equal(scope.status, 'resolved');
  assert.equal(scope.resolutionSource, 'workspace_selector');
  assert.equal(scope.targetVenture?.id, 'venture_vialflow');

  const timing = detectReminderTimingAmbiguity(msg);
  assert.equal(timing.hasReminderIntent, true);
  assert.equal(timing.isTimingAmbiguous, true);

  const updated = await applyAICheckInResult('demo', state, {
    rawInput: msg,
    inputMode: 'text',
    actorRole: 'facilitator',
    actorName: 'Chief Facilitator',
    conversationId: 'conv_facilitator_default',
    sourceChannel: 'facilitator_chat',
    selectedVentureId: scope.targetVenture!.id,
    aiResult: makeBaseAIResponse({
      resolvedVentureId: 'venture_vialflow',
      resolvedVentureName: 'VialFlow',
      detectedVentureName: 'VialFlow',
      xpAwarded: 120, // verify repository clamps facilitator XP to 0
      extractedActivities: [
        {
          title: 'Mentor prototype review',
          outcome: 'Mentor reviewed VialFlow prototype',
          category: 'mentorship',
        },
      ],
      routineTasks: [
        {
          title: 'Conduct VialFlow mentor follow-up session',
          category: 'operations',
        },
      ],
      observationNote: 'Mentor reviewed prototype; awaiting exact follow-up slot.',
      reminderDraft: {
        title: 'VialFlow mentor follow-up',
        dueLabel: timing.dueLabel,
        needsDateClarification: true,
        clarificationQuestion: timing.clarificationQuestion,
      },
    }),
  });

  assert.equal(updated.tasks.filter((t) => t.ventureId === 'venture_vialflow').length, 1);
  assert.equal(updated.tasks[0].actorRole, 'facilitator');
  assert.equal(updated.activities.filter((a) => a.ventureId === 'venture_vialflow').length, 1);
  assert.equal(updated.activities[0].category, 'mentorship');
  assert.equal(updated.reminders[0].ventureId, 'venture_vialflow');
  assert.equal(updated.reminders[0].status, 'needs_date_clarification');
  assert.equal(updated.founder!.questXp, 0);
  // Other startups unaffected
  assert.equal(updated.tasks.filter((t) => t.ventureId === 'venture_gridpulse').length, 0);
  assert.equal(updated.tasks.filter((t) => t.ventureId === 'venture_local_1').length, 0);
});

test('4. Chief Facilitator switches to another startup (GridPulse Energy) and creates a task -> new startup receives it', async () => {
  setupMockLocalStorage();
  let state = createInitialDemoWorkspace();
  state = await setFacilitatorActiveVenture('demo', state, 'venture_gridpulse');
  const allDescriptors = [...state.ventures, ...state.portfolioVentures].map(toVentureDescriptor);

  const scope = resolveConversationContext({
    message: 'Create a task to verify campus inverter telemetry logs.',
    actorUserId: DEMO_USER_ID,
    actorRole: 'facilitator',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    selectedVentureId: state.facilitatorActiveVentureId,
    allKnownVentures: allDescriptors,
  });

  assert.equal(scope.status, 'resolved');
  assert.equal(scope.targetVenture?.id, 'venture_gridpulse');

  const updated = await applyAICheckInResult('demo', state, {
    rawInput: 'Create a task to verify campus inverter telemetry logs.',
    inputMode: 'text',
    actorRole: 'facilitator',
    actorName: 'Chief Facilitator',
    selectedVentureId: 'venture_gridpulse',
    aiResult: makeBaseAIResponse({
      resolvedVentureId: 'venture_gridpulse',
      resolvedVentureName: 'GridPulse Energy',
      detectedVentureName: 'GridPulse Energy',
      routineTasks: [{ title: 'Verify campus inverter telemetry logs', category: 'product' }],
    }),
  });

  assert.equal(updated.tasks.filter((t) => t.ventureId === 'venture_gridpulse').length, 1);
  assert.equal(updated.tasks.filter((t) => t.ventureId === 'venture_vialflow').length, 0);
});

test('5. Chief Facilitator mentions a startup by name differing from current selection -> resolves named startup only if authorised', () => {
  const base = createInitialDemoWorkspace();
  const unauthorisedOtherProgramme = makeVenture({
    id: 'venture_external',
    ownerId: 'ext_owner',
    name: 'SolarExternal',
    programmeId: 'prog_external_cohort',
  });
  const allDescriptors = [
    ...base.ventures,
    ...base.portfolioVentures,
    unauthorisedOtherProgramme,
  ].map(toVentureDescriptor);

  const authorisedScope = resolveConversationContext({
    message: 'Add a task for MedBridge Labs to submit nurse interview notes.',
    actorUserId: DEMO_USER_ID,
    actorRole: 'facilitator',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    selectedVentureId: 'venture_vialflow',
    allKnownVentures: allDescriptors,
  });
  assert.equal(authorisedScope.status, 'resolved');
  assert.equal(authorisedScope.resolutionSource, 'explicit_message');
  assert.equal(authorisedScope.targetVenture?.id, 'venture_medbridge');

  const unauthorisedScope = resolveConversationContext({
    message: 'Add a task for SolarExternal.',
    actorUserId: DEMO_USER_ID,
    actorRole: 'facilitator',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    selectedVentureId: 'venture_vialflow',
    allKnownVentures: allDescriptors,
  });
  assert.equal(unauthorisedScope.status, 'blocked');
  assert.equal(unauthorisedScope.httpStatus, 403);
});

test('6. Chief Facilitator makes an ambiguous startup reference -> AI asks for clarification with zero mutations', async () => {
  setupMockLocalStorage();
  const state = createInitialDemoWorkspace();
  const allDescriptors = [...state.ventures, ...state.portfolioVentures].map(toVentureDescriptor);

  const scope = resolveConversationContext({
    message: 'Update the health startup with mentor feedback.',
    actorUserId: DEMO_USER_ID,
    actorRole: 'facilitator',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    selectedVentureId: 'venture_vialflow',
    allKnownVentures: allDescriptors,
  });

  assert.equal(scope.status, 'clarification_needed');
  assert.equal(scope.allowVentureMutations, false);

  const updated = await applyAICheckInResult('demo', state, {
    rawInput: 'Update the health startup with mentor feedback.',
    inputMode: 'text',
    actorRole: 'facilitator',
    actorName: 'Chief Facilitator',
    aiResult: makeBaseAIResponse({
      status: 'clarification_needed',
      clarificationQuestion: scope.clarificationQuestion,
      assistantReply: scope.clarificationQuestion!,
      xpAwarded: 100,
    }),
  });

  assert.equal(updated.activities.length, 0);
  assert.equal(updated.tasks.length, 0);
  assert.equal(updated.reminders.length, 0);
  assert.equal(updated.founder!.questXp, 0);
  assert.equal(updated.generatedActions[0].executionStatus, 'clarification_needed');
});

test('7. Founder attempts to modify an unauthorised startup -> server blocks with HTTP 403', async () => {
  setupMockLocalStorage();
  const state = createInitialDemoWorkspace();
  const allDescriptors = [...state.ventures, ...state.portfolioVentures].map(toVentureDescriptor);

  const scopeByName = resolveConversationContext({
    message: 'Update VialFlow prototype progress to 90%.',
    actorUserId: DEMO_USER_ID,
    actorRole: 'founder',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    selectedVentureId: state.activeVenture!.id,
    allKnownVentures: allDescriptors,
  });

  assert.equal(scopeByName.status, 'blocked');
  assert.equal(scopeByName.httpStatus, 403);
  assert.equal(scopeByName.allowVentureMutations, false);

  const scopeBySpoofId = resolveConversationContext({
    message: 'Logged work today.',
    actorUserId: DEMO_USER_ID,
    actorRole: 'founder',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    clientSuppliedVentureId: 'venture_vialflow',
    allKnownVentures: allDescriptors,
  });

  assert.equal(scopeBySpoofId.status, 'blocked');
  assert.equal(scopeBySpoofId.httpStatus, 403);

  await assert.rejects(() =>
    applyAICheckInResult('demo', state, {
      rawInput: 'Hack VialFlow',
      inputMode: 'text',
      actorRole: 'founder',
      aiResult: makeBaseAIResponse({
        resolvedVentureId: 'venture_vialflow',
        resolvedVentureName: 'VialFlow',
        detectedVentureName: 'VialFlow',
      }),
    })
  );
});

test('8. Programme-wide announcement is NOT recorded as a venture-specific activity', async () => {
  setupMockLocalStorage();
  const state = createInitialDemoWorkspace();
  const allDescriptors = [...state.ventures, ...state.portfolioVentures].map(toVentureDescriptor);
  const msg = 'Programme-wide announcement: Demo Day pitch decks are due next Friday.';

  const scope = resolveConversationContext({
    message: msg,
    actorUserId: DEMO_USER_ID,
    actorRole: 'facilitator',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    selectedVentureId: 'venture_vialflow',
    allKnownVentures: allDescriptors,
  });

  assert.equal(scope.status, 'resolved');
  assert.equal(scope.scopeType, 'programme');
  assert.equal(scope.allowVentureMutations, false);

  const updated = await applyAICheckInResult('demo', state, {
    rawInput: msg,
    inputMode: 'text',
    actorRole: 'facilitator',
    actorName: 'Chief Facilitator',
    aiResult: makeBaseAIResponse({
      scopeType: 'programme',
      resolvedVentureId: null,
      resolvedVentureName: null,
      programmeAnnouncementDraft: {
        title: 'Demo Day Pitch Deck Deadline',
        message: 'Pitch decks are due next Friday.',
      },
      extractedActivities: [],
      routineTasks: [],
    }),
  });

  assert.equal(updated.programmeAnnouncements.length, 1);
  assert.equal(updated.activities.length, 0);
  assert.equal(updated.tasks.length, 0);
  assert.equal(updated.generatedActions[0].ventureId, null);
  assert.equal(updated.generatedActions[0].programmeId, DEFAULT_PROGRAMME_ID);
});

test('9. Multiple startups can be analyzed without accidentally modifying their records (portfolio read-only)', async () => {
  setupMockLocalStorage();
  const state = createInitialDemoWorkspace();
  const allDescriptors = [...state.ventures, ...state.portfolioVentures].map(toVentureDescriptor);
  const msg = 'Compare VialFlow and GridPulse Energy customer discovery progress.';

  const scope = resolveConversationContext({
    message: msg,
    actorUserId: DEMO_USER_ID,
    actorRole: 'facilitator',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    selectedVentureId: 'venture_vialflow',
    allKnownVentures: allDescriptors,
  });

  assert.equal(scope.status, 'resolved');
  assert.equal(scope.scopeType, 'portfolio');
  assert.equal(scope.allowVentureMutations, false);
  assert.equal(scope.readOnlyVentures.length, 2);

  const updated = await applyAICheckInResult('demo', state, {
    rawInput: msg,
    inputMode: 'text',
    actorRole: 'facilitator',
    actorName: 'Chief Facilitator',
    aiResult: makeBaseAIResponse({
      scopeType: 'portfolio',
      resolvedVentureId: null,
      resolvedVentureName: null,
      assistantReply: 'VialFlow has 14 interviews (68% product), GridPulse has 11 interviews (74%).',
      extractedActivities: [],
      routineTasks: [],
    }),
  });

  assert.equal(updated.activities.length, 0);
  assert.equal(updated.tasks.length, 0);
  assert.equal(updated.observations.length, 0);
  assert.equal(updated.generatedActions[0].actionType, 'portfolio_analysis');
  assert.equal(updated.generatedActions[0].ventureId, null);
});

test('10. Two different roles update the same venture without overwriting each other history', async () => {
  setupMockLocalStorage();
  const state = createInitialDemoWorkspace();

  const afterFounder = await applyAICheckInResult('demo', state, {
    rawInput: 'Assembled the first hardware board today.',
    inputMode: 'text',
    actorRole: 'founder',
    actorName: 'Aarav Mehta',
    conversationId: 'conv_founder_default',
    sourceChannel: 'founder_chat',
    selectedVentureId: 'venture_local_1',
    aiResult: makeBaseAIResponse({
      resolvedVentureId: 'venture_local_1',
      extractedActivities: [
        { title: 'Hardware board assembled', outcome: 'Board powered on', category: 'product' },
      ],
      routineTasks: [{ title: 'Run sensor calibration', category: 'product' }],
    }),
  });

  const afterFacilitator = await applyAICheckInResult('demo', afterFounder, {
    rawInput: 'Reviewed My Venture progress and scheduled cohort check.',
    inputMode: 'text',
    actorRole: 'facilitator',
    actorName: 'Chief Facilitator',
    conversationId: 'conv_facilitator_default',
    sourceChannel: 'facilitator_chat',
    selectedVentureId: 'venture_local_1',
    aiResult: makeBaseAIResponse({
      resolvedVentureId: 'venture_local_1',
      extractedActivities: [
        {
          title: 'Facilitator readiness review',
          outcome: 'Prototype progress checked',
          category: 'mentorship',
        },
      ],
      routineTasks: [{ title: 'Prepare review summary', category: 'operations' }],
      observationNote: 'Hardware board progressing steadily.',
      xpAwarded: 0,
    }),
  });

  const ventureActs = afterFacilitator.activities.filter((a) => a.ventureId === 'venture_local_1');
  assert.equal(ventureActs.length, 2);
  assert.ok(ventureActs.some((a) => a.actorRole === 'founder' && a.actorName === 'Aarav Mehta'));
  assert.ok(
    ventureActs.some((a) => a.actorRole === 'facilitator' && a.actorName === 'Chief Facilitator')
  );
  assert.equal(afterFacilitator.observations.length, 1);
  assert.equal(afterFacilitator.observations[0].actorRole, 'facilitator');
});

test('11. Follow-up request correctly uses previously selected startup and conversation context', async () => {
  setupMockLocalStorage();
  let state = createInitialDemoWorkspace();
  state = await setFacilitatorActiveVenture('demo', state, 'venture_vialflow');
  const facConv = state.conversations.find((c) => c.conversationId === 'conv_facilitator_default');
  assert.equal(facConv?.activeVentureId, 'venture_vialflow');

  const allDescriptors = [...state.ventures, ...state.portfolioVentures].map(toVentureDescriptor);
  const followUpScope = resolveConversationContext({
    message: 'Also schedule a check for Friday at 3pm.',
    actorUserId: DEMO_USER_ID,
    actorRole: 'facilitator',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    selectedVentureId: null,
    conversationActiveVentureId: facConv?.activeVentureId,
    allKnownVentures: allDescriptors,
  });

  assert.equal(followUpScope.status, 'resolved');
  assert.equal(followUpScope.resolutionSource, 'conversation_context');
  assert.equal(followUpScope.targetVenture?.id, 'venture_vialflow');

  const timing = detectReminderTimingAmbiguity('Set a reminder for Friday at 3pm');
  assert.equal(timing.hasReminderIntent, true);
  assert.equal(timing.isTimingAmbiguous, false);
});

test('12. Refreshing and reopening the chat preserves the correct active venture context and role', async () => {
  setupMockLocalStorage();
  let state = createInitialDemoWorkspace();
  const secondFounderVenture = makeVenture({
    id: 'venture_founder_2',
    ownerId: DEMO_USER_ID,
    founderName: state.founder!.name,
    name: 'CarbonLedger',
  });
  state = {
    ...state,
    ventures: [secondFounderVenture, ...state.ventures],
  };
  state = await switchActiveVenture('demo', state, 'venture_founder_2');
  state = await setFacilitatorActiveVenture('demo', state, 'venture_gridpulse');
  saveDemoWorkspace(state);
  saveActiveRolePreference('facilitator');

  // Simulate full browser reload
  const reloadedWorkspace = loadDemoWorkspace();
  const reloadedRole = loadActiveRolePreference();

  assert.equal(reloadedRole, 'facilitator');
  assert.equal(reloadedWorkspace.activeVenture?.id, 'venture_founder_2');
  assert.equal(reloadedWorkspace.facilitatorActiveVentureId, 'venture_gridpulse');
  const facConv = reloadedWorkspace.conversations.find(
    (c) => c.conversationId === 'conv_facilitator_default'
  );
  assert.equal(facConv?.activeVentureId, 'venture_gridpulse');
});

test('13. Role Directory helpers resolve allowed roles strictly by verified email and assignment status', () => {
  assert.equal(normalizeAssignmentEmail('  Mentor.Lead@CampusX.EDU '), 'mentor.lead@campusx.edu');
  assert.equal(makeRoleAssignmentId('Mentor.Lead@CampusX.EDU'), 'ra_mentor_lead_campusx_edu');

  // Primary root admin unlocks all roles
  assert.deepEqual(
    getAllowedRolesForCaller({
      isDemo: false,
      email: PRIMARY_ADMIN_EMAIL.toUpperCase(),
      emailVerified: true,
    }),
    ALL_WORKSPACE_ROLES
  );

  // Unassigned user only gets founder role
  assert.deepEqual(
    getAllowedRolesForCaller({
      isDemo: false,
      email: 'student.founder@example.com',
      emailVerified: true,
      assignment: null,
    }),
    ['founder']
  );

  const activeFacilitator: RoleAssignment = {
    id: makeRoleAssignmentId('chief.facilitator@campusx.org'),
    email: 'chief.facilitator@campusx.org',
    assignedName: 'Dr. Kavita Rao',
    role: 'facilitator',
    programmeId: DEFAULT_PROGRAMME_ID,
    status: 'active',
    assignedBy: 'admin_uid',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  // Active verified staff assignment unlocks founder + assigned staff role
  assert.deepEqual(
    getAllowedRolesForCaller({
      isDemo: false,
      email: 'Chief.Facilitator@campusx.org',
      emailVerified: true,
      assignment: activeFacilitator,
    }),
    ['founder', 'facilitator']
  );

  // Revoked assignment drops back to founder-only
  assert.deepEqual(
    getAllowedRolesForCaller({
      isDemo: false,
      email: 'chief.facilitator@campusx.org',
      emailVerified: true,
      assignment: { ...activeFacilitator, status: 'revoked' },
    }),
    ['founder']
  );

  // Mismatched email cannot inherit another user's assignment
  assert.deepEqual(
    getAllowedRolesForCaller({
      isDemo: false,
      email: 'other.person@campusx.org',
      emailVerified: true,
      assignment: activeFacilitator,
    }),
    ['founder']
  );
});

test('14. Admin can assign, update, revoke, and reload team role assignments cleanly', async () => {
  setupMockLocalStorage();
  let state = createInitialDemoWorkspace();

  state = await upsertRoleAssignment('demo', state, {
    email: '  finance.lead@campusx.org ',
    assignedName: 'Rohan Kulkarni',
    role: 'finance',
  });

  assert.equal(state.roleAssignments.length, 1);
  const created = state.roleAssignments[0];
  assert.equal(created.id, 'ra_finance_lead_campusx_org');
  assert.equal(created.email, 'finance.lead@campusx.org');
  assert.equal(created.role, 'finance');
  assert.equal(created.status, 'active');

  // Reassign role to CEO and verify reload persistence
  state = await updateRoleAssignment('demo', state, created.id, { role: 'ceo' });
  assert.equal(state.roleAssignments[0].role, 'ceo');

  // Revoke access
  state = await updateRoleAssignment('demo', state, created.id, { status: 'revoked' });
  assert.equal(state.roleAssignments[0].status, 'revoked');

  const reloaded = loadDemoWorkspace();
  assert.equal(reloaded.roleAssignments.length, 1);
  assert.equal(reloaded.roleAssignments[0].role, 'ceo');
  assert.equal(reloaded.roleAssignments[0].status, 'revoked');
});

test('15. Three roles (Founder, Chief Facilitator, Mentor) contribute to the same venture without overwriting each other', async () => {
  setupMockLocalStorage();
  const state = createInitialDemoWorkspace();
  const targetVentureId = state.activeVenture!.id;

  const afterFounder = await applyAICheckInResult('demo', state, {
    rawInput: 'Completed first customer pilot walkthrough.',
    inputMode: 'text',
    actorRole: 'founder',
    actorName: state.founder!.name,
    conversationId: 'conv_founder_default',
    sourceChannel: 'founder_chat',
    selectedVentureId: targetVentureId,
    aiResult: makeBaseAIResponse({
      resolvedVentureId: targetVentureId,
      resolvedVentureName: state.activeVenture!.name,
      extractedActivities: [
        { title: 'Customer pilot walkthrough', outcome: 'Positive feedback', category: 'customer_discovery' },
      ],
      routineTasks: [{ title: 'Send pilot follow-up form', category: 'customer_discovery' }],
    }),
  });

  const afterFacilitator = await applyAICheckInResult('demo', afterFounder, {
    rawInput: 'Facilitator checked pilot readiness.',
    inputMode: 'text',
    actorRole: 'facilitator',
    actorName: 'Chief Facilitator',
    conversationId: 'conv_facilitator_default',
    sourceChannel: 'facilitator_chat',
    selectedVentureId: targetVentureId,
    aiResult: makeBaseAIResponse({
      resolvedVentureId: targetVentureId,
      resolvedVentureName: state.activeVenture!.name,
      xpAwarded: 0,
      extractedActivities: [
        { title: 'Facilitator pilot readiness review', outcome: 'Ready for mentor check', category: 'mentorship' },
      ],
      routineTasks: [{ title: 'Share pilot rubric', category: 'operations' }],
    }),
  });

  const afterMentor = await submitMentorSessionFeedback('demo', afterFacilitator, {
    sessionId: 'sess_mentor_1',
    mentorName: 'Dr. Elena Rostova',
    summary: 'Reviewed hardware enclosure tolerances and pricing assumptions.',
    followUpActions: ['Run 48-hour thermal stress test'],
    ventureId: targetVentureId,
  });

  const ventureActs = afterMentor.activities.filter((a) => a.ventureId === targetVentureId);
  assert.equal(ventureActs.length, 3);
  assert.ok(ventureActs.some((a) => a.actorRole === 'founder' && a.sourceChannel === 'founder_chat'));
  assert.ok(
    ventureActs.some((a) => a.actorRole === 'facilitator' && a.sourceChannel === 'facilitator_chat')
  );
  assert.ok(
    ventureActs.some(
      (a) =>
        a.actorRole === 'mentor' &&
        a.actorName === 'Dr. Elena Rostova' &&
        a.sourceChannel === 'mentor_workspace'
    )
  );

  const ventureTasks = afterMentor.tasks.filter((t) => t.ventureId === targetVentureId);
  assert.equal(ventureTasks.length, 3);
  assert.ok(ventureTasks.some((t) => t.actorRole === 'founder'));
  assert.ok(ventureTasks.some((t) => t.actorRole === 'facilitator'));
  assert.ok(ventureTasks.some((t) => t.actorRole === 'mentor' && t.actorName === 'Dr. Elena Rostova'));

  const mentorAudits = afterMentor.auditLogs.filter(
    (log) => log.ventureId === targetVentureId && log.actorRole === 'mentor'
  );
  assert.equal(mentorAudits.length, 1);
  assert.equal(mentorAudits[0].sourceChannel, 'mentor_workspace');
});

test('16. Multi-venture founder requires explicit active context; facilitator stage-gate advances only selected portfolio startup', async () => {
  setupMockLocalStorage();
  const base = createInitialDemoWorkspace();
  const secondVenture = makeVenture({
    id: 'venture_founder_2',
    ownerId: DEMO_USER_ID,
    founderName: base.founder!.name,
    name: 'CarbonLedger',
  });
  const state: WorkspaceState = {
    ...base,
    ventures: [secondVenture, ...base.ventures],
  };
  const allDescriptors = [...state.ventures, ...state.portfolioVentures].map(toVentureDescriptor);

  // Founder with 2 ventures and no active selection must be asked to clarify
  const missingContextScope = resolveConversationContext({
    message: 'Logged 4 new customer calls today.',
    actorUserId: DEMO_USER_ID,
    actorRole: 'founder',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    selectedVentureId: null,
    conversationActiveVentureId: null,
    allKnownVentures: allDescriptors,
  });
  assert.equal(missingContextScope.status, 'clarification_needed');
  assert.equal(missingContextScope.allowVentureMutations, false);

  // Once founder explicitly selects CarbonLedger, updates apply strictly to CarbonLedger
  const selectedScope = resolveConversationContext({
    message: 'Logged 4 new customer calls today.',
    actorUserId: DEMO_USER_ID,
    actorRole: 'founder',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    selectedVentureId: secondVenture.id,
    allKnownVentures: allDescriptors,
  });
  assert.equal(selectedScope.status, 'resolved');
  assert.equal(selectedScope.targetVenture?.id, secondVenture.id);

  // Facilitator stage-gate review on VialFlow must advance ONLY VialFlow, leaving founder activeVenture unchanged
  const initialActiveStage = state.activeVenture!.stageIndex;
  const initialVialFlow = state.portfolioVentures.find((v) => v.id === 'venture_vialflow')!;
  const afterGate = await reviewStageGateTransition('demo', state, 'approved', 'venture_vialflow');
  const updatedVialFlow = afterGate.portfolioVentures.find((v) => v.id === 'venture_vialflow')!;

  assert.equal(updatedVialFlow.stageIndex, initialVialFlow.stageIndex + 1);
  assert.equal(afterGate.activeVenture!.stageIndex, initialActiveStage);
  assert.equal(afterGate.auditLogs[0].ventureId, 'venture_vialflow');
});

test('17. Portfolio bulk mutation request and vague startup reference require clarification without mutating records', () => {
  const state = createInitialDemoWorkspace();
  const allDescriptors = [...state.ventures, ...state.portfolioVentures].map(toVentureDescriptor);

  const bulkScope = resolveConversationContext({
    message: 'Update all startups to add a demo day preparation task.',
    actorUserId: DEMO_USER_ID,
    actorRole: 'facilitator',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    selectedVentureId: 'venture_vialflow',
    allKnownVentures: allDescriptors,
  });
  assert.equal(bulkScope.status, 'clarification_needed');
  assert.equal(bulkScope.allowVentureMutations, false);

  const vagueScope = resolveConversationContext({
    message: 'Update the other startup with the lab review notes.',
    actorUserId: DEMO_USER_ID,
    actorRole: 'facilitator',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    selectedVentureId: 'venture_vialflow',
    allKnownVentures: allDescriptors,
  });
  assert.equal(vagueScope.status, 'clarification_needed');
  assert.equal(vagueScope.allowVentureMutations, false);
});

async function withTestServer(
  app: ReturnType<typeof createApp>,
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const baseUrl = `http://127.0.0.1:${address.port}`;
  try {
    await run(baseUrl);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
  }
}

test('18. HTTP /api/ai/checkin rejects unauthenticated calls (401) and founder role escalation (403)', async () => {
  const unauthApp = createApp();
  await withTestServer(unauthApp, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/ai/checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Hello' }),
    });
    assert.equal(res.status, 401);
  });

  const founderApp = createApp({
    verifyCallerFn: async () => ({
      ok: true,
      uid: 'founder_a_uid',
      email: 'founder.a@example.com',
      emailVerified: true,
      isDemo: false,
      idToken: 'fake_token',
      allowedRoles: ['founder'],
      primaryRole: 'founder',
    }),
  });
  await withTestServer(founderApp, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/ai/checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fake_token' },
      body: JSON.stringify({
        message: 'Check VialFlow status',
        actorRole: 'facilitator',
        selectedVentureId: 'venture_vialflow',
      }),
    });
    assert.equal(res.status, 403);
    const data = (await res.json()) as { status?: string };
    assert.equal(data.status, 'blocked');
  });
});

test('19. HTTP /api/ai/checkin blocks founder spoofing selectedVentureId, clientSuppliedVentureId, or forged ownerId (403)', async () => {
  const authoritativeVentures = [
    {
      id: 'venture_founder_a',
      name: 'AlphaGrid',
      ownerId: 'founder_a_uid',
      stageIndex: 2,
      stageName: 'Validation',
      industry: 'Energy',
      programmeId: DEFAULT_PROGRAMME_ID,
      organisationId: DEFAULT_ORGANISATION_ID,
      memberUserIds: ['founder_a_uid'],
    },
    {
      id: 'venture_vialflow',
      name: 'VialFlow',
      ownerId: '__unverified_other_owner__',
      stageIndex: 2,
      stageName: 'Validation',
      industry: 'HealthTech',
      programmeId: DEFAULT_PROGRAMME_ID,
      organisationId: DEFAULT_ORGANISATION_ID,
      memberUserIds: [],
    },
  ];

  const app = createApp({
    verifyCallerFn: async () => ({
      ok: true,
      uid: 'founder_a_uid',
      email: 'founder.a@example.com',
      emailVerified: true,
      isDemo: false,
      idToken: 'fake_token',
      allowedRoles: ['founder'],
      primaryRole: 'founder',
    }),
    resolveVenturesFn: async () => authoritativeVentures,
  });

  await withTestServer(app, async (baseUrl) => {
    // Attempt 1: Spoof selectedVentureId with forged client ownerId
    const resSelected = await fetch(`${baseUrl}/api/ai/checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fake_token' },
      body: JSON.stringify({
        message: 'Logged progress today.',
        actorRole: 'founder',
        selectedVentureId: 'venture_vialflow',
        portfolioVentures: [
          {
            id: 'venture_vialflow',
            name: 'VialFlow',
            ownerId: 'founder_a_uid', // forged by malicious client
            memberUserIds: ['founder_a_uid'],
          },
        ],
      }),
    });
    assert.equal(resSelected.status, 403);
    const bodySelected = (await resSelected.json()) as { status?: string };
    assert.equal(bodySelected.status, 'blocked');

    // Attempt 2: Spoof clientSuppliedVentureId
    const resClientId = await fetch(`${baseUrl}/api/ai/checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fake_token' },
      body: JSON.stringify({
        message: 'Logged progress today.',
        actorRole: 'founder',
        selectedVentureId: 'venture_founder_a',
        clientSuppliedVentureId: 'venture_vialflow',
      }),
    });
    assert.equal(resClientId.status, 403);

    // Attempt 3: Reference unauthorised startup by name in message
    const resByName = await fetch(`${baseUrl}/api/ai/checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fake_token' },
      body: JSON.stringify({
        message: 'Update VialFlow to mark milestone done.',
        actorRole: 'founder',
        selectedVentureId: 'venture_founder_a',
      }),
    });
    assert.equal(resByName.status, 403);
  });
});

test('20. HTTP /api/ai/checkin blocks founder from posting programme-wide announcements (403)', async () => {
  const app = createApp({
    verifyCallerFn: async () => ({
      ok: true,
      uid: 'founder_a_uid',
      email: 'founder.a@example.com',
      emailVerified: true,
      isDemo: false,
      idToken: 'fake_token',
      allowedRoles: ['founder'],
      primaryRole: 'founder',
    }),
    resolveVenturesFn: async () => [
      {
        id: 'venture_founder_a',
        name: 'AlphaGrid',
        ownerId: 'founder_a_uid',
        stageIndex: 1,
        stageName: 'Idea & Discovery',
        industry: 'Energy',
        programmeId: DEFAULT_PROGRAMME_ID,
        organisationId: DEFAULT_ORGANISATION_ID,
        memberUserIds: ['founder_a_uid'],
      },
    ],
  });

  await withTestServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/ai/checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fake_token' },
      body: JSON.stringify({
        message: 'Programme-wide announcement: Demo Day moved to Friday.',
        actorRole: 'founder',
        selectedVentureId: 'venture_founder_a',
      }),
    });
    assert.equal(res.status, 403);
    const data = (await res.json()) as { status?: string };
    assert.equal(data.status, 'blocked');
  });
});

test('21. HTTP /api/ai/checkin Chief Facilitator on VialFlow preserves actorRole, mentor activity, zero XP, and ambiguous reminder flag', async () => {
  const base = createInitialDemoWorkspace();
  const portfolio = [...base.ventures, ...base.portfolioVentures].map(toVentureDescriptor);

  const app = createApp({
    verifyCallerFn: async () => ({
      ok: true,
      uid: 'facilitator_uid',
      email: 'chief.facilitator@campusx.org',
      emailVerified: true,
      isDemo: false,
      idToken: 'fake_token',
      allowedRoles: ['founder', 'facilitator'],
      primaryRole: 'facilitator',
    }),
    resolveVenturesFn: async () => portfolio,
    generateCheckInJsonFn: async () => ({
      detectedVentureName: 'VialFlow',
      assistantReply: 'Logged the mentor prototype review for VialFlow and queued a follow-up task.',
      activitySummary: 'Mentor reviewed VialFlow prototype; follow-up requested for next week.',
      structuredRows: [
        { kind: 'activity', label: 'Mentor Review', detail: 'Mentor reviewed VialFlow prototype' },
        { kind: 'task', label: 'Follow-up Task', detail: 'Schedule mentor follow-up session' },
      ],
      badgeLabel: '',
      extractedActivities: [
        {
          title: 'Mentor prototype review',
          outcome: 'Reviewed cold-chain prototype with mentor',
          category: 'mentorship',
        },
      ],
      routineTasks: [{ title: 'Schedule VialFlow mentor follow-up', category: 'operations' }],
      blockers: [],
      nextBestAction: 'Confirm exact day and time next week for the mentor follow-up.',
      xpAwarded: 95,
      customerDiscoveryIncrement: 0,
      productProgressIncrement: 0,
      gatedRequests: [],
    }),
  });

  await withTestServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/ai/checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fake_token' },
      body: JSON.stringify({
        message: 'The mentor reviewed their prototype. Schedule a follow-up for next week.',
        actorRole: 'facilitator',
        selectedVentureId: 'venture_vialflow',
        programmeId: DEFAULT_PROGRAMME_ID,
        organisationId: DEFAULT_ORGANISATION_ID,
      }),
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as AICheckInResponse & {
      actorRole?: string;
      actorUserId?: string;
    };
    assert.equal(data.status, 'executed');
    assert.equal(data.scopeType, 'venture');
    assert.equal(data.resolvedVentureId, 'venture_vialflow');
    assert.equal(data.resolvedVentureName, 'VialFlow');
    assert.equal(data.actorRole, 'facilitator');
    assert.equal(data.actorUserId, 'facilitator_uid');
    assert.equal(data.xpAwarded, 0);
    assert.equal(data.reminderDraft?.needsDateClarification, true);
    assert.ok(data.clarificationQuestion && data.clarificationQuestion.length > 0);
  });
});

test('22. HTTP /api/ai/checkin returns clarification_needed with zero mutations on ambiguous startup reference', async () => {
  const base = createInitialDemoWorkspace();
  const portfolio = [...base.ventures, ...base.portfolioVentures].map(toVentureDescriptor);

  const app = createApp({
    verifyCallerFn: async () => ({
      ok: true,
      uid: 'facilitator_uid',
      email: 'chief.facilitator@campusx.org',
      emailVerified: true,
      isDemo: false,
      idToken: 'fake_token',
      allowedRoles: ['founder', 'facilitator'],
      primaryRole: 'facilitator',
    }),
    resolveVenturesFn: async () => portfolio,
  });

  await withTestServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/ai/checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer fake_token' },
      body: JSON.stringify({
        message: 'Update the health startup with mentor feedback.',
        actorRole: 'facilitator',
        selectedVentureId: 'venture_vialflow',
      }),
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as AICheckInResponse;
    assert.equal(data.status, 'clarification_needed');
    assert.equal(data.resolvedVentureId, null);
    assert.equal(data.extractedActivities.length, 0);
    assert.equal(data.routineTasks.length, 0);
    assert.equal(data.xpAwarded, 0);
  });
});

test('23. Staff portfolio load plan enforces least-privilege collections per role and ignores revoked assignments', () => {
  const now = new Date().toISOString();
  const assignments: RoleAssignment[] = [
    {
      id: makeRoleAssignmentId('fac@campusx.org'),
      email: 'fac@campusx.org',
      assignedName: 'Chief Facilitator',
      role: 'facilitator',
      programmeId: 'prog_custom_2026',
      status: 'active',
      assignedBy: 'admin_uid',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: makeRoleAssignmentId('mentor@campusx.org'),
      email: 'mentor@campusx.org',
      assignedName: 'Lead Mentor',
      role: 'mentor',
      programmeId: 'prog_custom_2026',
      status: 'active',
      assignedBy: 'admin_uid',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: makeRoleAssignmentId('finance@campusx.org'),
      email: 'finance@campusx.org',
      assignedName: 'Finance Lead',
      role: 'finance',
      programmeId: 'prog_custom_2026',
      status: 'active',
      assignedBy: 'admin_uid',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: makeRoleAssignmentId('revoked@campusx.org'),
      email: 'revoked@campusx.org',
      assignedName: 'Former Staff',
      role: 'ceo',
      programmeId: 'prog_custom_2026',
      status: 'revoked',
      assignedBy: 'admin_uid',
      createdAt: now,
      updatedAt: now,
    },
  ];

  // Unassigned founder: zero cross-founder portfolio access
  const founderPlan = getStaffPortfolioLoadPlan({
    email: 'founder@example.com',
    roleAssignments: assignments,
  });
  assert.equal(founderPlan.canListPortfolioVentures, false);
  assert.equal(founderPlan.canListExecutionRecords, false);
  assert.equal(founderPlan.canListFinancialRecords, false);

  // Revoked staff: drops back to zero cross-founder portfolio access
  const revokedPlan = getStaffPortfolioLoadPlan({
    email: 'revoked@campusx.org',
    roleAssignments: assignments,
  });
  assert.equal(revokedPlan.canListPortfolioVentures, false);

  // Facilitator: execution + reports + audit, NOT financial
  const facPlan = getStaffPortfolioLoadPlan({
    email: 'fac@campusx.org',
    roleAssignments: assignments,
  });
  assert.equal(facPlan.programmeId, 'prog_custom_2026');
  assert.equal(facPlan.canListPortfolioVentures, true);
  assert.equal(facPlan.canListExecutionRecords, true);
  assert.equal(facPlan.canListFinancialRecords, false);
  assert.equal(facPlan.canListReportsAndActions, true);

  // Mentor: execution only, NOT financial/reports/audit
  const mentorPlan = getStaffPortfolioLoadPlan({
    email: 'mentor@campusx.org',
    roleAssignments: assignments,
  });
  assert.equal(mentorPlan.canListPortfolioVentures, true);
  assert.equal(mentorPlan.canListExecutionRecords, true);
  assert.equal(mentorPlan.canListFinancialRecords, false);
  assert.equal(mentorPlan.canListAuditLogs, false);

  // Finance: financial + audit only, NOT execution/reports
  const financePlan = getStaffPortfolioLoadPlan({
    email: 'finance@campusx.org',
    roleAssignments: assignments,
  });
  assert.equal(financePlan.canListPortfolioVentures, true);
  assert.equal(financePlan.canListExecutionRecords, false);
  assert.equal(financePlan.canListFinancialRecords, true);
  assert.equal(financePlan.canListAuditLogs, true);

  // Primary root admin: full portfolio access
  const adminPlan = getStaffPortfolioLoadPlan({
    email: PRIMARY_ADMIN_EMAIL,
    roleAssignments: [],
  });
  assert.equal(adminPlan.isPrimaryAdmin, true);
  assert.equal(adminPlan.canListPortfolioVentures, true);
  assert.equal(adminPlan.canListExecutionRecords, true);
  assert.equal(adminPlan.canListFinancialRecords, true);
  assert.equal(adminPlan.canListReportsAndActions, true);
});

test('24. Cross-founder merge deduplicates by ID descending and staff dossier generation scopes to target portfolio startup', async () => {
  setupMockLocalStorage();
  const merged = mergeByIdDesc(
    [
      { id: 'item_2', createdAt: '2026-12-02T10:00:00.000Z', label: 'owned' },
      { id: 'item_1', createdAt: '2026-12-01T10:00:00.000Z', label: 'owned' },
    ],
    [
      { id: 'item_2', createdAt: '2026-12-02T10:00:00.000Z', label: 'duplicate' },
      { id: 'item_3', createdAt: '2026-12-03T10:00:00.000Z', label: 'portfolio' },
    ]
  );
  assert.deepEqual(
    merged.map((m) => m.id),
    ['item_3', 'item_2', 'item_1']
  );
  assert.equal(merged.find((m) => m.id === 'item_2')?.label, 'owned');

  const state = createInitialDemoWorkspace();
  const afterReport = await saveGeneratedReport(
    'demo',
    state,
    {
      title: 'VialFlow Q4 Readiness Dossier',
      executiveSummary: 'VialFlow completed 14 clinic interviews with validated cold-chain telemetry.',
      highlights: ['14 customer discovery interviews completed'],
      missingInformation: ['Hospital compliance sign-off pending'],
      recommendedNextSteps: ['Complete pilot contract review'],
    },
    'venture_vialflow'
  );
  assert.equal(afterReport.reports[0].ventureId, 'venture_vialflow');
  assert.equal(afterReport.auditLogs[0].ventureId, 'venture_vialflow');
});

test('25. New chat thread creation and automatic thread titling on first message', async () => {
  setupMockLocalStorage();
  const base = createInitialDemoWorkspace();
  const { nextState, conversation } = await createNewConversationThread(
    'demo',
    base,
    'founder',
    base.activeVenture!.id
  );
  assert.equal(conversation.title, 'New conversation');
  assert.ok(nextState.conversations.some((c) => c.conversationId === conversation.conversationId));

  const afterTurn = await applyAICheckInResult('demo', nextState, {
    rawInput: 'Interviewed 5 hospital lab managers about cold-chain monitoring today.',
    inputMode: 'text',
    actorRole: 'founder',
    actorName: nextState.founder!.name,
    conversationId: conversation.conversationId,
    selectedVentureId: base.activeVenture!.id,
    aiResult: makeBaseAIResponse({
      resolvedVentureId: base.activeVenture!.id,
      resolvedVentureName: base.activeVenture!.name,
    }),
  });

  const titledConv = afterTurn.conversations.find(
    (c) => c.conversationId === conversation.conversationId
  );
  assert.ok(titledConv);
  assert.notEqual(titledConv.title, 'New conversation');
  assert.ok(titledConv.title?.includes('Interviewed 5 hospital'));
});

test('26. Multi-team attendance logging routes to programme scope and computes real attendance stats', async () => {
  setupMockLocalStorage();
  const base = createInitialDemoWorkspace();
  const allDescriptors = [...base.ventures, ...base.portfolioVentures].map(toVentureDescriptor);
  const msg = 'Mark attendance for today workshop: VialFlow present, GridPulse Energy absent.';

  assert.equal(detectAttendanceLogIntent(msg), true);

  const scope = resolveConversationContext({
    message: msg,
    actorUserId: DEMO_USER_ID,
    actorRole: 'operations',
    organisationId: DEFAULT_ORGANISATION_ID,
    programmeId: DEFAULT_PROGRAMME_ID,
    selectedVentureId: null,
    allKnownVentures: allDescriptors,
  });

  assert.equal(scope.status, 'resolved');
  assert.equal(scope.scopeType, 'programme');
  assert.equal(scope.allowVentureMutations, false);

  const updated = await applyAICheckInResult('demo', base, {
    rawInput: msg,
    inputMode: 'text',
    actorRole: 'operations',
    actorName: 'CampusX Coordinator',
    conversationId: 'conv_operations_default',
    aiResult: makeBaseAIResponse({
      scopeType: 'programme',
      resolvedVentureId: null,
      resolvedVentureName: null,
      xpAwarded: 0,
      attendanceEntries: [
        { sessionTitle: 'Weekly Cohort Workshop', ventureName: 'VialFlow', status: 'present' },
        { sessionTitle: 'Weekly Cohort Workshop', ventureName: 'GridPulse Energy', status: 'absent' },
      ],
    }),
  });

  assert.equal(updated.attendanceRecords.length, 2);
  assert.equal(updated.checkIns[0].loggedAttendanceCount, 2);
  const stats = computeAttendanceStats(updated.attendanceRecords);
  assert.equal(stats.total, 2);
  assert.equal(stats.present, 1);
  assert.equal(stats.absent, 1);
  assert.equal(stats.ratePct, 50);
});

test('27. Receipt extraction creates pending INR expense, and cross-role handoffs & Centre settings persist cleanly', async () => {
  setupMockLocalStorage();
  const base = createInitialDemoWorkspace();

  const afterReceipt = await applyAICheckInResult('demo', base, {
    rawInput: 'Uploaded PCB prototype bill from Robu.in for ₹2,450.',
    inputMode: 'image',
    actorRole: 'founder',
    actorName: base.founder!.name,
    selectedVentureId: base.activeVenture!.id,
    aiResult: makeBaseAIResponse({
      resolvedVentureId: base.activeVenture!.id,
      resolvedVentureName: base.activeVenture!.name,
      receiptExtraction: {
        vendor: 'Robu.in',
        amountInr: 2450,
        category: 'Hardware',
        dateLabel: '2026-12-02',
      },
    }),
  });

  assert.equal(afterReceipt.expenses.length, 1);
  assert.equal(afterReceipt.expenses[0].amountCents, 245000);
  assert.equal(afterReceipt.checkIns[0].extractedReceipt?.vendor, 'Robu.in');
  assert.equal(formatCurrencyInr(afterReceipt.expenses[0].amountCents), '₹2,450');

  // CEO creates a manual follow-up directive to Facilitator
  const afterHandoff = await createManualHandoffDirective('demo', afterReceipt, {
    fromRole: 'ceo',
    fromName: 'GIEC CEO',
    targetRole: 'facilitator',
    title: 'Review VialFlow weekly blockers',
    detail: 'Please check in with VialFlow before Friday cohort review.',
    ventureId: 'venture_vialflow',
  });
  assert.equal(afterHandoff.handoffDirectives.length, 1);
  assert.equal(afterHandoff.handoffDirectives[0].status, 'open');
  assert.equal(afterHandoff.handoffDirectives[0].ventureName, 'VialFlow');

  const afterAck = await updateHandoffDirectiveStatus(
    'demo',
    afterHandoff,
    afterHandoff.handoffDirectives[0].id,
    'done'
  );
  assert.equal(afterAck.handoffDirectives[0].status, 'done');

  // Admin saves Venture Centre settings and exports CSV + Executive Brief
  const afterSettings = await saveProgrammeSettings('demo', afterAck, {
    ventureCentreName: 'GIEC Innovation Hub',
    cohortName: 'Cohort 2026-B',
  });
  assert.equal(afterSettings.programmeSettings?.ventureCentreName, 'GIEC Innovation Hub');

  const csv = buildOperationsCsvContent(afterSettings);
  assert.ok(csv.includes('Approved Spend (INR)'));
  assert.ok(csv.includes('VialFlow'));

  const brief = buildExecutiveBriefMarkdown(afterSettings);
  assert.ok(brief.includes('# GIEC Innovation Hub — Executive Brief'));
  assert.ok(brief.includes('Cohort 2026-B'));
  assert.ok(brief.includes('₹2,450'));
});

test('28. Super Admin / Facilitator creates magic role invite links and claims them', async () => {
  setupMockLocalStorage();
  const ws = createInitialDemoWorkspace();

  // Create founder invite for FreeLa
  const { nextState: wsWithInv, invitation, inviteUrl } = await createInvitation('demo', ws, {
    role: 'founder',
    ventureId: 'v_freela',
    ventureName: 'FREELA',
    assignedName: 'Pinjari Mubeen',
    createdByUserId: 'admin_uid',
    createdByRole: 'ceo',
    createdByName: 'Super Admin',
  });

  assert.equal(wsWithInv.invitations.length, 1);
  assert.equal(invitation.status, 'pending');
  assert.ok(inviteUrl.includes(`?invite=${invitation.token}`));

  // User claims the invite
  const { nextState: wsClaimed, invitation: claimedInv } = await claimInvitation(
    'demo',
    wsWithInv,
    invitation.token,
    {
      uid: 'user_pinjari_123',
      email: 'pinjari.mubeen@example.com',
      displayName: 'Pinjari Mubeen',
    }
  );

  assert.equal(claimedInv.status, 'claimed');
  assert.equal(claimedInv.claimedByEmail, 'pinjari.mubeen@example.com');
  assert.equal(wsClaimed.invitations[0].status, 'claimed');

  // Verify that an invalid or reused invite throws
  await assert.rejects(
    async () => {
      await claimInvitation('demo', wsClaimed, invitation.token, {
        uid: 'user_other_456',
        email: 'other@example.com',
      });
    },
    { message: /invalid or has already been claimed/ }
  );
});

test('29. Ingesting cohort tracking sheet creates 8 startups, weekly progress logs, and Drive vaults', async () => {
  setupMockLocalStorage();
  const ws = createInitialDemoWorkspace();

  const { nextState: wsImported, result } = await importCohortSpreadsheetData(
    'demo',
    ws,
    BASELINE_COHORT_STARTUPS
  );

  assert.equal(result.startupsImported, 8);
  assert.ok(result.membershipsCreated >= 15);
  assert.ok(result.activitiesLogged >= 20);
  assert.ok(result.evidenceItemsCreated >= 6);

  // Check specific startups
  const freela = wsImported.portfolioVentures.find((v) => v.name === 'FREELA');
  assert.ok(freela);
  assert.equal(freela.stageIndex, 2); // Prototype is Seed Stage
  assert.equal(freela.founderName, 'Pinjari Mubeen');

  const nexlock = wsImported.portfolioVentures.find((v) => v.name === 'NEXLOCK');
  assert.ok(nexlock);
  assert.equal(nexlock.founderName, 'Annavarapu Naga Sai Ananya');

  const monkey = wsImported.portfolioVentures.find((v) => v.name === 'MONKEY BULLET');
  assert.ok(monkey);
  assert.equal(monkey.stageIndex, 2);

  // Check weekly activities exist for FreeLa
  const freelaActs = wsImported.activities.filter((a) => a.ventureId === 'v_freela');
  assert.equal(freelaActs.length, 4);
  assert.ok(freelaActs.some((a) => a.title.includes('Week 1')));
  assert.ok(freelaActs.some((a) => a.title.includes('Week 4')));

  // Check Google Drive link was added as evidence
  const freelaDrive = wsImported.evidence.find((e) => e.ventureId === 'v_freela');
  assert.ok(freelaDrive);
  assert.ok(freelaDrive.summary?.includes('FreeLa'));
  assert.equal(freelaDrive.verificationStatus, 'verified');
});

test('30. Super Admin Console access is restricted strictly to thiyagarajanpraveen@gmail.com and active assigned staff', () => {
  assert.equal(PRIMARY_ADMIN_EMAIL, 'thiyagarajanpraveen@gmail.com');

  assert.equal(
    canAccessSuperAdminConsole({
      email: 'thiyagarajanpraveen@gmail.com',
      emailVerified: true,
      assignment: null,
    }),
    true
  );

  assert.equal(
    canAccessSuperAdminConsole({
      email: 'campusx.business@gmail.com',
      emailVerified: true,
      assignment: null,
    }),
    false
  );

  assert.equal(
    canAccessSuperAdminConsole({
      email: 'student.founder@example.com',
      emailVerified: true,
      assignment: null,
    }),
    false
  );

  const now = new Date().toISOString();
  const activeFacilitator: RoleAssignment = {
    id: makeRoleAssignmentId('facilitator@giec.org'),
    email: 'facilitator@giec.org',
    assignedName: 'Cohort Facilitator',
    role: 'facilitator',
    programmeId: DEFAULT_PROGRAMME_ID,
    status: 'active',
    assignedBy: 'admin_uid',
    createdAt: now,
    updatedAt: now,
  };

  assert.equal(
    canAccessSuperAdminConsole({
      email: 'facilitator@giec.org',
      emailVerified: true,
      assignment: activeFacilitator,
    }),
    true
  );

  assert.equal(
    canAccessSuperAdminConsole({
      email: 'facilitator@giec.org',
      emailVerified: true,
      assignment: { ...activeFacilitator, status: 'revoked' },
    }),
    false
  );
});

test('31. In-place venture editing, company vault documents, and pitch deck saves persist cleanly', async () => {
  setupMockLocalStorage();
  let ws = createInitialDemoWorkspace();
  const targetVenture = ws.activeVenture!;

  const updatedVentureRes = await updateVentureDetails('demo', ws, targetVenture.id, {
    name: 'AquaSense Pro',
    solutionStatement: 'Low-power LoRaWAN telemetry pods for campus farms.',
    googleDriveLink: 'https://drive.google.com/drive/folders/aquasense-vault',
    customerDiscoveryCount: 24,
    productProgressPct: 72,
  });
  ws = updatedVentureRes.nextState;

  assert.equal(ws.activeVenture?.name, 'AquaSense Pro');
  assert.equal(
    ws.activeVenture?.solutionStatement,
    'Low-power LoRaWAN telemetry pods for campus farms.'
  );
  assert.equal(
    ws.activeVenture?.googleDriveLink,
    'https://drive.google.com/drive/folders/aquasense-vault'
  );
  assert.equal(ws.activeVenture?.customerDiscoveryCount, 24);
  assert.equal(ws.activeVenture?.productProgressPct, 72);

  const uploadedDocRes = await upsertCompanyDocument('demo', ws, {
    ventureId: targetVenture.id,
    ventureName: 'AquaSense Pro',
    title: 'Certificate of Incorporation',
    docType: 'incorporation',
    driveUrl: 'https://drive.google.com/file/d/inc-cert',
    notes: 'Filed with MCA',
    uploadedByUserId: DEMO_USER_ID,
    uploadedByUserName: ws.founder!.name,
  });
  ws = uploadedDocRes.nextState;

  assert.equal(ws.companyDocuments.length, 1);
  assert.equal(ws.companyDocuments[0].defaultAccessEmail, 'thiyagarajanpraveen@gmail.com');

  const initialDeck = generateInitialPitchDeck(ws.activeVenture!);
  const editedDeck = {
    ...initialDeck,
    version: initialDeck.version + 1,
    slides: initialDeck.slides.map((s, idx) =>
      idx === 0 ? { ...s, title: 'AquaSense Pro — Investor Deck' } : s
    ),
  };

  ws = await savePitchDeck('demo', ws, editedDeck);
  const savedDeck = ws.pitchDecks.find((d) => d.ventureId === targetVenture.id);
  assert.ok(savedDeck);
  assert.equal(savedDeck.slides[0].title, 'AquaSense Pro — Investor Deck');
});

test('32. Custom domain cx.educationally.in is used for invite links and allowed by CORS & health endpoint', async () => {
  assert.equal(APP_DOMAIN, 'cx.educationally.in');
  assert.equal(APP_CANONICAL_URL, 'https://cx.educationally.in');
  assert.equal(buildInviteUrl('tok_123'), 'https://cx.educationally.in/?invite=tok_123');
  assert.equal(isAllowedAppOrigin('https://cx.educationally.in'), true);
  assert.equal(isAllowedAppOrigin('https://www.cx.educationally.in'), true);
  assert.equal(isAllowedAppOrigin('https://evil.example.com'), false);

  const app = createApp();
  await withTestServer(app, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/health`, {
      headers: { Origin: 'https://cx.educationally.in' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://cx.educationally.in');
    const data = (await res.json()) as { domain?: string; url?: string };
    assert.equal(data.domain, 'cx.educationally.in');
    assert.equal(data.url, 'https://cx.educationally.in');
  });
});

test('33. Custom Firebase authDomain activates on cx.educationally.in and /__/auth/* proxy pins upstream Firebase host', async () => {
  const defaultDomain = 'gen-lang-client-0113192185.firebaseapp.com';
  assert.equal(resolveFirebaseAuthDomain(defaultDomain, 'cx.educationally.in'), 'cx.educationally.in');
  assert.equal(
    resolveFirebaseAuthDomain(defaultDomain, 'www.cx.educationally.in'),
    'www.cx.educationally.in'
  );
  assert.equal(
    resolveFirebaseAuthDomain(defaultDomain, 'ais-dev-demo.asia-southeast1.run.app'),
    defaultDomain
  );
  assert.equal(resolveFirebaseAuthDomain(defaultDomain, 'localhost'), defaultDomain);

  const requestedUrls: string[] = [];
  const forwardedHeadersList: Array<Record<string, string>> = [];
  const app = createApp({
    proxyFetchFn: (async (input: string | URL | Request, init?: RequestInit) => {
      const target = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(target);
      forwardedHeadersList.push((init?.headers as Record<string, string>) || {});
      if (target.includes('/__/firebase/init.json')) {
        return new Response(
          JSON.stringify({ apiKey: 'test', authDomain: defaultDomain, projectId: 'gen-lang-client-0113192185' }),
          {
            status: 200,
            headers: { 'content-type': 'application/json; charset=utf-8' },
          }
        );
      }
      return new Response('<html>auth-handler-ok</html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }) as typeof fetch,
  });

  await withTestServer(app, async (baseUrl) => {
    const handlerRes = await fetch(`${baseUrl}/__/auth/handler?apiKey=test&providerId=google.com`, {
      headers: { 'X-Forwarded-Host': 'cx.educationally.in' },
    });
    assert.equal(handlerRes.status, 200);
    assert.equal(await handlerRes.text(), '<html>auth-handler-ok</html>');
    assert.equal(
      requestedUrls[0],
      'https://gen-lang-client-0113192185.firebaseapp.com/__/auth/handler?apiKey=test&providerId=google.com'
    );
    assert.equal(forwardedHeadersList[0]['x-forwarded-host'], undefined);

    const initRes = await fetch(`${baseUrl}/__/firebase/init.json`, {
      headers: { 'X-Forwarded-Host': 'cx.educationally.in' },
    });
    assert.equal(initRes.status, 200);
    assert.equal(
      requestedUrls[1],
      'https://gen-lang-client-0113192185.firebaseapp.com/__/firebase/init.json'
    );
    const initJson = (await initRes.json()) as { authDomain?: string };
    assert.equal(initJson.authDomain, 'cx.educationally.in');

    const badMethodRes = await fetch(`${baseUrl}/__/auth/handler`, { method: 'DELETE' });
    assert.equal(badMethodRes.status, 405);
  });
});

test('34. Super Admin can create a new startup without switching activeVenture and invite founders for existing or yet-to-be-created startups', async () => {
  setupMockLocalStorage();
  const base = createInitialDemoWorkspace();
  const originalActiveId = base.activeVenture!.id;

  // 1. Pre-create a brand-new startup while keeping Admin activeVenture intact
  const afterCreate = await createVentureRecord('demo', base, {
    name: 'SolarMesh Labs',
    tagline: 'Campus solar microgrid optimization',
    industry: 'ClimateTech',
    problemStatement: '',
    stageIndex: 1,
    founderName: 'Ananya Rao',
    keepActiveVenture: true,
  });

  const createdStartup = afterCreate.ventures[0];
  assert.equal(createdStartup.name, 'SolarMesh Labs');
  assert.equal(createdStartup.founderName, 'Ananya Rao');
  assert.equal(afterCreate.activeVenture?.id, originalActiveId);
  assert.ok(afterCreate.portfolioVentures.some((v) => v.id === createdStartup.id));

  // 2. Link Magic Invite directly to the newly created startup
  const linkedInvite = await createInvitation('demo', afterCreate, {
    role: 'founder',
    ventureId: createdStartup.id,
    ventureName: createdStartup.name,
    assignedName: 'Ananya Rao',
    createdByUserId: DEMO_USER_ID,
    createdByRole: 'ceo',
    createdByName: 'Super Admin',
  });
  assert.equal(linkedInvite.invitation.ventureId, createdStartup.id);
  assert.equal(linkedInvite.invitation.ventureName, 'SolarMesh Labs');
  assert.ok(linkedInvite.inviteUrl.startsWith('https://cx.educationally.in/?invite='));

  // 3. Generate a Founder invite for a startup yet to be created on sign-in
  const openInvite = await createInvitation('demo', linkedInvite.nextState, {
    role: 'founder',
    ventureId: null,
    ventureName: 'New Startup (Founder creates on sign-in)',
    assignedName: 'New Builder',
    createdByUserId: DEMO_USER_ID,
    createdByRole: 'ceo',
    createdByName: 'Super Admin',
  });
  assert.equal(openInvite.invitation.ventureId, null);
  assert.equal(openInvite.invitation.ventureName, 'New Startup (Founder creates on sign-in)');
});

test('35. Both Founders and Super Admin can add and toggle startup team members with email and functional role', async () => {
  setupMockLocalStorage();
  const base = createInitialDemoWorkspace();
  const portfolioTarget = base.portfolioVentures[0];
  assert.ok(portfolioTarget);

  // Founder adds a co-founder to their active startup
  const afterFounderAdd = await addVentureCollaborator('demo', base, {
    memberName: 'Karthik Reddy',
    memberEmail: 'Karthik.Reddy@gmail.com',
    functionalRole: 'CTO & Hardware',
    role: 'cofounder',
  });
  const founderMember = afterFounderAdd.memberships.find(
    (m) => m.ventureId === base.activeVenture!.id && m.memberName === 'Karthik Reddy'
  );
  assert.ok(founderMember);
  assert.equal(founderMember.memberEmail, 'karthik.reddy@gmail.com');
  assert.equal(founderMember.functionalRole, 'CTO & Hardware');
  assert.equal(founderMember.ventureOwnerId, base.activeVenture!.ownerId);
  assert.equal(founderMember.status, 'active');

  // Super Admin adds an advisor to any portfolio startup by ventureId
  const afterAdminAdd = await addVentureCollaborator('demo', afterFounderAdd, {
    ventureId: portfolioTarget.id,
    memberName: 'Dr. Meera Iyer',
    memberEmail: 'meera@giec.org',
    functionalRole: 'Biotech Advisor',
    role: 'advisor',
  });
  const adminMember = afterAdminAdd.memberships.find(
    (m) => m.ventureId === portfolioTarget.id && m.memberName === 'Dr. Meera Iyer'
  );
  assert.ok(adminMember);
  assert.equal(adminMember.role, 'advisor');
  assert.equal(adminMember.ventureOwnerId, portfolioTarget.ownerId);

  // Toggle status to revoked and back to active
  const afterRevoke = await toggleCollaboratorStatus('demo', afterAdminAdd, founderMember.id);
  assert.equal(
    afterRevoke.memberships.find((m) => m.id === founderMember.id)?.status,
    'revoked'
  );
  const afterRestore = await toggleCollaboratorStatus('demo', afterRevoke, founderMember.id);
  assert.equal(
    afterRestore.memberships.find((m) => m.id === founderMember.id)?.status,
    'active'
  );
});

test('36. Netlify Function handles /api/* requests cleanly and parseApiJson catches HTML fallbacks', async () => {
  assert.equal(normalizeNetlifyApiPath('/api/ai/checkin'), '/api/ai/checkin');
  assert.equal(normalizeNetlifyApiPath('/.netlify/functions/api/ai/checkin'), '/api/ai/checkin');
  assert.equal(normalizeNetlifyApiPath('/.netlify/functions/api/api/health'), '/api/health');

  for (const path of ['/api/health', '/.netlify/functions/api/health']) {
    const result = (await netlifyApiHandler(
      {
        httpMethod: 'GET',
        path,
        headers: { host: 'cx.educationally.in' },
      },
      {}
    )) as { statusCode: number; body: string };

    assert.equal(result.statusCode, 200);
    const parsed = JSON.parse(result.body) as { status?: string; domain?: string };
    assert.equal(parsed.status, 'ok');
    assert.equal(parsed.domain, APP_DOMAIN);
  }

  // Verify parseApiJson converts HTML fallback responses into clear human-readable errors
  const htmlResp = new Response('<!DOCTYPE html><html><body>SPA</body></html>', {
    status: 200,
    headers: { 'Content-Type': 'text/html' },
  });
  await assert.rejects(
    () => parseApiJson(htmlResp, 'AI check-in failed.'),
    /received HTML instead of JSON/i
  );

  // Verify parseApiJson parses valid JSON cleanly
  const jsonResp = new Response(JSON.stringify({ ok: true, assistantReply: 'Logged!' }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
  const okData = await parseApiJson<{ ok: boolean; assistantReply: string }>(jsonResp);
  assert.equal(okData.ok, true);
  assert.equal(okData.assistantReply, 'Logged!');
});







