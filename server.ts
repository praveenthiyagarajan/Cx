import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  APP_ALLOWED_HOSTS,
  APP_CANONICAL_URL,
  APP_DOMAIN,
  isAllowedAppOrigin,
} from './src/lib/appConfig.ts';
import {
  ALL_WORKSPACE_ROLES,
  PRIMARY_ADMIN_EMAIL,
  getAllowedRolesForCaller,
  isPrimaryAdminEmail,
  makeRoleAssignmentId,
  normalizeAssignmentEmail,
} from './src/lib/roleDirectory.ts';
import {
  detectReminderTimingAmbiguity,
  resolveConversationContext,
  type ScopeVentureDescriptor,
} from './src/lib/scopeResolver.ts';
import type { ActiveWorkspaceRole, RoleAssignment, ScopeType } from './src/types/ventureos.ts';

const PORT = Number(process.env.PORT || 3000);

interface FirebaseConfig {
  projectId?: string;
  apiKey?: string;
  authDomain?: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseConfig(): FirebaseConfig {
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(process.cwd(), '..', 'firebase-applet-config.json'),
    path.resolve(process.cwd(), '..', '..', 'firebase-applet-config.json'),
  ];
  if (typeof import.meta?.url === 'string' && import.meta.url.startsWith('file:')) {
    const serverDir = path.dirname(fileURLToPath(import.meta.url));
    candidates.push(path.resolve(serverDir, 'firebase-applet-config.json'));
  }
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        const raw = fs.readFileSync(candidate, 'utf8');
        return JSON.parse(raw) as FirebaseConfig;
      }
    } catch {
      // try next candidate
    }
  }
  return {
    projectId: process.env.FIREBASE_PROJECT_ID,
    apiKey: process.env.FIREBASE_API_KEY,
    authDomain: process.env.FIREBASE_AUTH_DOMAIN,
    firestoreDatabaseId: process.env.FIREBASE_DATABASE_ID,
  };
}

function getPinnedFirebaseAuthOrigin(authDomain?: string): string | null {
  const clean = (authDomain || '').trim().toLowerCase();
  if (!/^[a-z0-9-]+\.firebaseapp\.com$/.test(clean)) {
    return null;
  }
  return `https://${clean}`;
}

const firebaseConfig = loadFirebaseConfig();

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please set GEMINI_API_KEY in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isQuotaOrRateLimitError(raw: string): boolean {
  const lower = raw.toLowerCase();
  return (
    raw.includes('429') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  );
}

function isServiceUnavailableError(raw: string): boolean {
  return raw.includes('503') || raw.includes('UNAVAILABLE');
}

function getGeminiErrorStatus(err: unknown): number {
  const raw = err instanceof Error ? err.message : '';
  if (isQuotaOrRateLimitError(raw)) return 429;
  if (isServiceUnavailableError(raw)) return 503;
  return 502;
}

function formatGeminiError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : fallback;
  if (isServiceUnavailableError(raw)) {
    return 'The AI service is experiencing high demand right now. Please try again in a few seconds.';
  }
  if (isQuotaOrRateLimitError(raw)) {
    return 'AI request quota reached momentarily. Please wait a moment and try again.';
  }
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    if (parsed?.error?.message) return parsed.error.message;
  } catch {
    // raw string is already readable
  }
  return raw || fallback;
}

async function generateWithRetry(
  ai: GoogleGenAI,
  params: Parameters<GoogleGenAI['models']['generateContent']>[0]
) {
  const delaysMs = [900, 1800];
  let lastError: unknown;
  for (let attempt = 0; attempt <= delaysMs.length; attempt += 1) {
    try {
      return await ai.models.generateContent(params);
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : '';
      const isTransient = isServiceUnavailableError(msg) || isQuotaOrRateLimitError(msg);
      if (!isTransient) {
        throw err;
      }
      if (attempt < delaysMs.length) {
        const jitter = Math.floor(Math.random() * 350);
        await new Promise((resolve) => setTimeout(resolve, delaysMs[attempt] + jitter));
      }
    }
  }

  const lastMsg = lastError instanceof Error ? lastError.message : '';
  if (
    params.model === 'gemini-4-hydrogen' &&
    (isServiceUnavailableError(lastMsg) || isQuotaOrRateLimitError(lastMsg))
  ) {
    const baseConfig =
      params.config && typeof params.config === 'object' ? { ...params.config } : {};
    if ('thinkingConfig' in baseConfig) {
      delete (baseConfig as Record<string, unknown>).thinkingConfig;
    }

    const fallbackParams: Parameters<GoogleGenAI['models']['generateContent']>[0] = {
      ...params,
      model: 'gemini-3.1-flash-lite',
      config: baseConfig,
    };

    try {
      return await ai.models.generateContent(fallbackParams);
    } catch (fallbackErr) {
      const fbMsg = fallbackErr instanceof Error ? fallbackErr.message : '';
      if (isServiceUnavailableError(fbMsg) || isQuotaOrRateLimitError(fbMsg)) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        return await ai.models.generateContent(fallbackParams);
      }
      throw fallbackErr;
    }
  }
  throw lastError;
}

const VALID_ASSIGNABLE_ROLES = new Set<Exclude<ActiveWorkspaceRole, 'founder'>>([
  'facilitator',
  'mentor',
  'operations',
  'finance',
  'ceo',
  'admin',
]);

interface FirestoreFieldValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  timestampValue?: string;
}

interface FirestoreDocumentPayload {
  name?: string;
  fields?: Record<string, FirestoreFieldValue>;
}

function parseFirestoreInt(field?: FirestoreFieldValue, fallback = 0): number {
  if (!field) return fallback;
  if (typeof field.integerValue === 'string') {
    const parsed = Number.parseInt(field.integerValue, 10);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  if (typeof field.doubleValue === 'number' && Number.isFinite(field.doubleValue)) {
    return Math.round(field.doubleValue);
  }
  return fallback;
}

function parseFirestoreVentureDoc(
  docPayload: FirestoreDocumentPayload,
  fallbackProgrammeId: string,
  activeMembershipVentureIds: Set<string>,
  callerUid: string
): ScopeVentureDescriptor | null {
  const fields = docPayload.fields;
  if (!fields) return null;
  const docIdFromName = docPayload.name ? docPayload.name.split('/').pop() ?? '' : '';
  const id = (fields.id?.stringValue ?? docIdFromName).trim();
  const name = (fields.name?.stringValue ?? '').trim();
  const ownerId = (fields.ownerId?.stringValue ?? '').trim();
  if (!id || !name || !ownerId) return null;

  const memberUserIds: string[] = [ownerId];
  if (ownerId !== callerUid && activeMembershipVentureIds.has(id)) {
    memberUserIds.push(callerUid);
  }

  return {
    id,
    name,
    ownerId,
    founderName: fields.founderName?.stringValue || undefined,
    stageIndex: parseFirestoreInt(fields.stageIndex, 1),
    stageName: fields.stageName?.stringValue || 'Idea & Discovery',
    industry: fields.industry?.stringValue || 'Technology',
    tagline: fields.tagline?.stringValue || undefined,
    programmeId: fields.programmeId?.stringValue || fallbackProgrammeId,
    organisationId: fields.organisationId?.stringValue || 'org_campusx',
    memberUserIds,
    customerDiscoveryCount: parseFirestoreInt(fields.customerDiscoveryCount, 0),
    productProgressPct: parseFirestoreInt(fields.productProgressPct, 0),
    businessSummary: fields.businessSummary?.stringValue || undefined,
  };
}

async function runFirestoreEqualityQuery(
  idToken: string,
  collectionId: string,
  fieldPath: string,
  value: string
): Promise<FirestoreDocumentPayload[]> {
  if (!firebaseConfig.projectId) return [];
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents:runQuery`;
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          where: {
            fieldFilter: {
              field: { fieldPath },
              op: 'EQUAL',
              value: { stringValue: value },
            },
          },
          limit: 50,
        },
      }),
    });
    if (!resp.ok) return [];
    const rows = (await resp.json()) as Array<{ document?: FirestoreDocumentPayload }>;
    return rows
      .map((row) => row.document)
      .filter((d): d is FirestoreDocumentPayload => Boolean(d && d.fields));
  } catch {
    return [];
  }
}

async function fetchVentureDocFromFirestore(
  idToken: string,
  ventureId: string
): Promise<FirestoreDocumentPayload | null> {
  if (!firebaseConfig.projectId || !/^[a-zA-Z0-9_-]{1,128}$/.test(ventureId)) return null;
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents/ventures/${encodeURIComponent(ventureId)}`;
  try {
    const resp = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!resp.ok) return null;
    const raw = (await resp.json()) as FirestoreDocumentPayload;
    return raw.fields ? raw : null;
  } catch {
    return null;
  }
}

async function fetchAuthorisedVenturesFromFirestore(
  idToken: string,
  callerUid: string,
  requestedRole: ActiveWorkspaceRole,
  programmeId: string,
  candidateVentureIds: string[],
  clientFallbackVentures: ScopeVentureDescriptor[]
): Promise<ScopeVentureDescriptor[]> {
  const [ownedDocs, membershipDocs, programmeDocs] = await Promise.all([
    runFirestoreEqualityQuery(idToken, 'ventures', 'ownerId', callerUid),
    runFirestoreEqualityQuery(idToken, 'ventureMemberships', 'userId', callerUid),
    requestedRole !== 'founder'
      ? runFirestoreEqualityQuery(idToken, 'ventures', 'programmeId', programmeId)
      : Promise.resolve([] as FirestoreDocumentPayload[]),
  ]);

  const activeMembershipVentureIds = new Set<string>();
  for (const mDoc of membershipDocs) {
    const status = mDoc.fields?.status?.stringValue;
    const vId = mDoc.fields?.ventureId?.stringValue;
    if (status === 'active' && vId) {
      activeMembershipVentureIds.add(vId);
    }
  }

  const verifiedMap = new Map<string, ScopeVentureDescriptor>();
  for (const docPayload of [...ownedDocs, ...programmeDocs]) {
    const parsed = parseFirestoreVentureDoc(
      docPayload,
      programmeId,
      activeMembershipVentureIds,
      callerUid
    );
    if (parsed) verifiedMap.set(parsed.id, parsed);
  }

  const idsToFetch = new Set<string>();
  for (const vid of activeMembershipVentureIds) {
    if (!verifiedMap.has(vid)) idsToFetch.add(vid);
  }
  for (const vid of candidateVentureIds) {
    if (vid && !verifiedMap.has(vid)) idsToFetch.add(vid);
  }
  for (const v of clientFallbackVentures.slice(0, 20)) {
    if (v.id && !verifiedMap.has(v.id)) idsToFetch.add(v.id);
  }

  const fetchedDocs = await Promise.all(
    Array.from(idsToFetch)
      .slice(0, 20)
      .map((vid) => fetchVentureDocFromFirestore(idToken, vid))
  );
  for (const docPayload of fetchedDocs) {
    if (!docPayload) continue;
    const parsed = parseFirestoreVentureDoc(
      docPayload,
      programmeId,
      activeMembershipVentureIds,
      callerUid
    );
    if (parsed) verifiedMap.set(parsed.id, parsed);
  }

  const result: ScopeVentureDescriptor[] = Array.from(verifiedMap.values());

  // Never trust client-supplied ownership for founder requests: any client venture not
  // verified in Firestore is marked with an unowned sentinel so mentioning/selecting it
  // triggers an explicit 403 block instead of trusting spoofed client fields.
  for (const clientV of clientFallbackVentures) {
    if (verifiedMap.has(clientV.id)) continue;
    if (requestedRole === 'founder') {
      result.push({
        ...clientV,
        ownerId: '__unverified_other_owner__',
        memberUserIds: [],
      });
    } else if (!clientV.programmeId || clientV.programmeId === programmeId) {
      result.push(clientV);
    }
  }

  return result;
}

async function fetchActiveRoleAssignmentFromFirestore(
  idToken: string,
  email: string
): Promise<RoleAssignment | null> {
  const cleanEmail = normalizeAssignmentEmail(email);
  if (!cleanEmail || !firebaseConfig.projectId) return null;
  const dbId = firebaseConfig.firestoreDatabaseId || '(default)';
  const docId = makeRoleAssignmentId(cleanEmail);
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseConfig.projectId)}/databases/${encodeURIComponent(dbId)}/documents/roleAssignments/${encodeURIComponent(docId)}`;

  try {
    const resp = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!resp.ok) return null;
    const raw = (await resp.json()) as {
      fields?: Record<string, { stringValue?: string; timestampValue?: string }>;
    };
    const fields = raw.fields;
    if (!fields) return null;

    const docEmail = normalizeAssignmentEmail(fields.email?.stringValue);
    const status = fields.status?.stringValue;
    const role = fields.role?.stringValue as Exclude<ActiveWorkspaceRole, 'founder'> | undefined;
    if (
      docEmail !== cleanEmail ||
      status !== 'active' ||
      !role ||
      !VALID_ASSIGNABLE_ROLES.has(role)
    ) {
      return null;
    }

    return {
      id: fields.id?.stringValue ?? docId,
      email: docEmail,
      assignedName: fields.assignedName?.stringValue ?? cleanEmail,
      role,
      programmeId: fields.programmeId?.stringValue ?? 'prog_campusx_builder',
      status: 'active',
      assignedBy: fields.assignedBy?.stringValue ?? '',
      createdAt: fields.createdAt?.timestampValue ?? '',
      updatedAt: fields.updatedAt?.timestampValue ?? '',
    };
  } catch {
    return null;
  }
}

export interface VerifiedCaller {
  ok: boolean;
  uid?: string;
  email?: string;
  idToken?: string;
  isAdmin?: boolean;
  assignedRole?: Exclude<ActiveWorkspaceRole, 'founder'> | null;
  assignedName?: string | null;
  allowedRoles: ActiveWorkspaceRole[];
  isDemo?: boolean;
  error?: string;
}

async function verifyCaller(req: express.Request): Promise<VerifiedCaller> {
  const modeHeader = req.header('x-campusx-mode');
  const authHeader = req.header('authorization');

  if (authHeader && authHeader.startsWith('Bearer ')) {
    const idToken = authHeader.slice('Bearer '.length).trim();
    if (!idToken || idToken.length > 4096) {
      return { ok: false, allowedRoles: [], error: 'Invalid authorization token.' };
    }
    if (!firebaseConfig.apiKey) {
      return { ok: false, allowedRoles: [], error: 'Firebase configuration missing on server.' };
    }
    try {
      const verifyResp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idToken }),
        }
      );
      if (!verifyResp.ok) {
        return { ok: false, allowedRoles: [], error: 'Unable to verify Firebase session token.' };
      }
      const data = (await verifyResp.json()) as {
        users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
      };
      const user = data.users?.[0];
      const uid = user?.localId;
      if (!uid) {
        return { ok: false, allowedRoles: [], error: 'Session token did not resolve to a user.' };
      }
      const normalizedEmail = normalizeAssignmentEmail(user?.email);
      const isPrimaryAdmin = Boolean(user?.emailVerified && isPrimaryAdminEmail(normalizedEmail));

      let assignment: RoleAssignment | null = null;
      if (!isPrimaryAdmin && user?.emailVerified && normalizedEmail) {
        assignment = await fetchActiveRoleAssignmentFromFirestore(idToken, normalizedEmail);
      }

      const allowedRoles = getAllowedRolesForCaller({
        isDemo: false,
        email: normalizedEmail,
        emailVerified: Boolean(user?.emailVerified),
        assignment,
      });
      const assignedRole = isPrimaryAdmin ? 'admin' : (assignment?.role ?? null);
      const isAdmin = isPrimaryAdmin || assignedRole === 'admin';

      return {
        ok: true,
        uid,
        email: user?.email,
        idToken,
        isAdmin,
        assignedRole,
        assignedName: assignment?.assignedName ?? null,
        allowedRoles,
        isDemo: false,
      };
    } catch {
      return { ok: false, allowedRoles: [], error: 'Token verification request failed.' };
    }
  }

  if (modeHeader === 'demo') {
    return {
      ok: true,
      uid: 'local_founder_session',
      isAdmin: false,
      assignedRole: null,
      assignedName: null,
      allowedRoles: ALL_WORKSPACE_ROLES,
      isDemo: true,
    };
  }

  return {
    ok: false,
    allowedRoles: [],
    error: 'Authentication required. Please sign in with Google.',
  };
}

const VALID_WORKSPACE_ROLES = new Set<ActiveWorkspaceRole>([
  'founder',
  'facilitator',
  'mentor',
  'operations',
  'finance',
  'ceo',
  'admin',
]);

function normalizeVentureList(
  rawList: unknown,
  fallbackName: string,
  fallbackStageName: string,
  fallbackStageIndex: number,
  fallbackIndustry: string,
  callerUid: string,
  programmeId: string
): ScopeVentureDescriptor[] {
  if (Array.isArray(rawList) && rawList.length > 0) {
    const parsed: ScopeVentureDescriptor[] = [];
    for (const item of rawList.slice(0, 30)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
      const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : '';
      if (!id || !name) continue;
      parsed.push({
        id,
        name,
        ownerId: typeof obj.ownerId === 'string' && obj.ownerId ? obj.ownerId : callerUid,
        founderName: typeof obj.founderName === 'string' ? obj.founderName : undefined,
        stageIndex: typeof obj.stageIndex === 'number' ? obj.stageIndex : 1,
        stageName: typeof obj.stageName === 'string' ? obj.stageName : 'Idea & Discovery',
        industry: typeof obj.industry === 'string' ? obj.industry : 'Technology',
        tagline: typeof obj.tagline === 'string' ? obj.tagline : undefined,
        programmeId: typeof obj.programmeId === 'string' ? obj.programmeId : programmeId,
        organisationId: typeof obj.organisationId === 'string' ? obj.organisationId : 'org_campusx',
        memberUserIds: Array.isArray(obj.memberUserIds)
          ? obj.memberUserIds.filter((m): m is string => typeof m === 'string')
          : undefined,
        customerDiscoveryCount:
          typeof obj.customerDiscoveryCount === 'number' ? obj.customerDiscoveryCount : undefined,
        productProgressPct:
          typeof obj.productProgressPct === 'number' ? obj.productProgressPct : undefined,
        businessSummary: typeof obj.businessSummary === 'string' ? obj.businessSummary : undefined,
      });
    }
    if (parsed.length > 0) return parsed;
  }

  return [
    {
      id: 'venture_active_default',
      name: fallbackName,
      ownerId: callerUid,
      stageIndex: fallbackStageIndex,
      stageName: fallbackStageName,
      industry: fallbackIndustry,
      programmeId,
      organisationId: 'org_campusx',
      memberUserIds: [callerUid],
    },
  ];
}

const ALLOWED_IMAGE_MIME = new Set(['image/png', 'image/jpeg', 'image/webp']);
const ALLOWED_DOC_BINARY_MIME = new Set(['application/pdf', 'video/mp4', 'video/webm']);
const ALLOWED_TEXT_MIME = new Set([
  'text/csv',
  'text/plain',
  'text/tab-separated-values',
  'application/csv',
]);
const ALLOWED_AUDIO_MIME = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/mp3',
  'audio/wav',
  'audio/ogg',
]);

export interface ServerDependencies {
  verifyCallerFn?: (req: express.Request) => Promise<VerifiedCaller>;
  resolveVenturesFn?: (params: {
    authCheck: VerifiedCaller;
    requestedRole: ActiveWorkspaceRole;
    programmeId: string;
    candidateVentureIds: string[];
    clientFallbackVentures: ScopeVentureDescriptor[];
  }) => Promise<ScopeVentureDescriptor[]>;
  generateCheckInJsonFn?: (params: {
    systemInstruction: string;
    message: string;
  }) => Promise<Record<string, unknown>>;
  proxyFetchFn?: typeof fetch;
}

const FIREBASE_AUTH_HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
  'accept-encoding',
  'x-forwarded-host',
  'x-forwarded-for',
  'x-forwarded-proto',
  'forwarded',
]);

async function readRawRequestBody(req: express.Request, maxBytes = 1024 * 1024): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error('Request payload too large');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

export function createApp(deps?: ServerDependencies): express.Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && isAllowedAppOrigin(origin, process.env.APP_URL)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  });

  // Reverse proxy for Firebase Auth custom authDomain (cx.educationally.in)
  const pinnedAuthOrigin = getPinnedFirebaseAuthOrigin(firebaseConfig.authDomain);
  const proxyFetch = deps?.proxyFetchFn ?? fetch;

  const handleFirebaseAuthProxy: express.RequestHandler = async (req, res) => {
    if (!pinnedAuthOrigin) {
      res.status(503).json({ error: 'Firebase auth domain is not configured.' });
      return;
    }

    const method = req.method.toUpperCase();
    const isInitJson = req.path === '/__/firebase/init.json';
    const allowedMethods = isInitJson ? ['GET', 'HEAD'] : ['GET', 'HEAD', 'POST'];
    if (!allowedMethods.includes(method)) {
      res.status(405).json({ error: 'Method not allowed.' });
      return;
    }

    if (
      req.path.includes('..') ||
      req.path.includes('\\') ||
      req.path.includes('//') ||
      (!isInitJson && !req.path.startsWith('/__/auth/'))
    ) {
      res.status(400).json({ error: 'Invalid auth proxy path.' });
      return;
    }

    let upstreamUrl: URL;
    try {
      upstreamUrl = new URL(req.originalUrl, pinnedAuthOrigin);
    } catch {
      res.status(400).json({ error: 'Invalid auth proxy URL.' });
      return;
    }

    if (
      upstreamUrl.origin !== pinnedAuthOrigin ||
      (upstreamUrl.pathname !== '/__/firebase/init.json' &&
        !upstreamUrl.pathname.startsWith('/__/auth/'))
    ) {
      res.status(400).json({ error: 'Disallowed auth proxy target.' });
      return;
    }

    try {
      const forwardHeaders: Record<string, string> = {};
      for (const [key, value] of Object.entries(req.headers)) {
        const lower = key.toLowerCase();
        if (FIREBASE_AUTH_HOP_BY_HOP_HEADERS.has(lower) || value === undefined) continue;
        forwardHeaders[key] = Array.isArray(value) ? value.join(', ') : value;
      }

      const body = method === 'POST' ? await readRawRequestBody(req) : undefined;
      const upstreamRes = await proxyFetch(upstreamUrl.toString(), {
        method,
        headers: forwardHeaders,
        body: body && body.length > 0 ? new Uint8Array(body) : undefined,
        redirect: 'manual',
      });

      res.status(upstreamRes.status);
      const setCookies =
        typeof upstreamRes.headers.getSetCookie === 'function'
          ? upstreamRes.headers.getSetCookie()
          : [];
      if (setCookies.length > 0) {
        res.setHeader('Set-Cookie', setCookies);
      }

      upstreamRes.headers.forEach((value, key) => {
        const lower = key.toLowerCase();
        if (
          lower === 'set-cookie' ||
          lower === 'content-encoding' ||
          lower === 'content-length' ||
          lower === 'transfer-encoding' ||
          lower === 'connection'
        ) {
          return;
        }
        res.setHeader(key, value);
      });

      if (method === 'HEAD') {
        res.end();
        return;
      }

      const responseBuffer = Buffer.from(await upstreamRes.arrayBuffer());
      if (isInitJson && upstreamRes.status === 200) {
        const requestHost = (req.hostname || '').trim().toLowerCase();
        if (requestHost === APP_DOMAIN || requestHost === `www.${APP_DOMAIN}`) {
          try {
            const parsed = JSON.parse(responseBuffer.toString('utf8')) as Record<string, unknown>;
            parsed.authDomain = requestHost;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.send(JSON.stringify(parsed));
            return;
          } catch {
            // fall through and return original upstream payload
          }
        }
      }
      res.send(responseBuffer);
    } catch (err) {
      console.error(
        'Firebase auth proxy error:',
        err instanceof Error ? err.message : String(err)
      );
      res.status(502).json({ error: 'Unable to reach Firebase authentication handler.' });
    }
  };

  app.all('/__/auth/*', handleFirebaseAuthProxy);
  app.all('/__/firebase/init.json', handleFirebaseAuthProxy);

  const resolveCaller = deps?.verifyCallerFn ?? verifyCaller;
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'campusx-ventureos',
      domain: APP_DOMAIN,
      url: APP_CANONICAL_URL,
    });
  });

  app.get('/api/auth/role-status', async (req, res) => {
    const authCheck = await resolveCaller(req);
    if (!authCheck.ok) {
      res.status(401).json({ error: authCheck.error });
      return;
    }
    res.json({
      authenticated: true,
      isDemo: Boolean(authCheck.isDemo),
      email: authCheck.email ?? null,
      isAdmin: Boolean(authCheck.isAdmin),
      assignedRole: authCheck.assignedRole ?? null,
      assignedName: authCheck.assignedName ?? null,
      allowedRoles: authCheck.allowedRoles,
    });
  });

  app.post('/api/ai/transcribe', async (req, res) => {
    const authCheck = await resolveCaller(req);
    if (!authCheck.ok) {
      res.status(401).json({ error: authCheck.error });
      return;
    }

    const body = req.body as { audioBase64?: unknown; mimeType?: unknown };
    if (typeof body.audioBase64 !== 'string' || body.audioBase64.length < 16) {
      res.status(400).json({ error: 'Audio payload is required.' });
      return;
    }
    if (body.audioBase64.length > 8_000_000) {
      res.status(400).json({ error: 'Audio clip is too large. Please keep voice notes under 60 seconds.' });
      return;
    }

    const rawMime = typeof body.mimeType === 'string' ? body.mimeType.split(';')[0].trim() : 'audio/webm';
    const mimeType = ALLOWED_AUDIO_MIME.has(rawMime) ? rawMime : 'audio/webm';

    try {
      const ai = getGeminiClient();
      const response = await generateWithRetry(ai, {
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: body.audioBase64,
              },
            },
            {
              text: 'Transcribe this startup founder voice check-in accurately into clean English text. Return only the transcript.',
            },
          ],
        },
      });

      const transcript = (response.text ?? '').trim();
      if (!transcript) {
        res.status(422).json({ error: 'No speech could be transcribed from the recording.' });
        return;
      }

      res.json({ transcript });
    } catch (err) {
      const message = formatGeminiError(err, 'Transcription failed.');
      console.error('Gemini transcription error:', message);
      res.status(502).json({ error: message });
    }
  });

  app.post('/api/ai/checkin', async (req, res) => {
    const authCheck = await resolveCaller(req);
    if (!authCheck.ok || !authCheck.uid) {
      res.status(401).json({ error: authCheck.error });
      return;
    }

    const body = req.body as {
      message?: unknown;
      imageBase64?: unknown;
      imageMimeType?: unknown;
      attachmentBase64?: unknown;
      attachmentMimeType?: unknown;
      attachmentName?: unknown;
      actorRole?: unknown;
      programmeId?: unknown;
      organisationId?: unknown;
      selectedVentureId?: unknown;
      clientSuppliedVentureId?: unknown;
      preferredScopeMode?: unknown;
      conversationContext?: {
        conversationId?: unknown;
        activeVentureId?: unknown;
        scopeType?: unknown;
      };
      portfolioVentures?: unknown;
      portfolioDigest?: unknown;
      ventureContext?: {
        id?: unknown;
        name?: unknown;
        stageIndex?: unknown;
        stageName?: unknown;
        industry?: unknown;
        venturesList?: unknown;
      };
      founderContext?: {
        name?: unknown;
        questLevelName?: unknown;
        questXp?: unknown;
      };
    };

    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const rawAttachmentBase64 =
      typeof body.attachmentBase64 === 'string' && body.attachmentBase64.length > 0
        ? body.attachmentBase64
        : typeof body.imageBase64 === 'string' && body.imageBase64.length > 0
          ? body.imageBase64
          : '';
    const hasAttachment = rawAttachmentBase64.length > 0;
    const attachmentName =
      typeof body.attachmentName === 'string' ? body.attachmentName.slice(0, 140) : 'attachment';

    if (!message && !hasAttachment) {
      res.status(400).json({ error: 'Please enter an update or attach a file.' });
      return;
    }
    if (message.length > 2000) {
      res.status(400).json({ error: 'Check-in message must be 2,000 characters or fewer.' });
      return;
    }
    if (hasAttachment && rawAttachmentBase64.length > 6_000_000) {
      res.status(400).json({ error: 'Attached file must be smaller than 4.5MB.' });
      return;
    }

    const rawMimeCandidate =
      typeof body.attachmentMimeType === 'string'
        ? body.attachmentMimeType
        : typeof body.imageMimeType === 'string'
          ? body.imageMimeType
          : 'image/jpeg';
    const rawMime = rawMimeCandidate.split(';')[0].trim().toLowerCase();

    const isBinaryInline = ALLOWED_IMAGE_MIME.has(rawMime) || ALLOWED_DOC_BINARY_MIME.has(rawMime);
    const isTextSheet = ALLOWED_TEXT_MIME.has(rawMime);

    if (hasAttachment && !isBinaryInline && !isTextSheet) {
      res.status(400).json({
        error:
          'Unsupported file type. Attach PNG, JPEG, WebP, PDF, CSV/TSV/TXT spreadsheets, or short MP4/WebM clips.',
      });
      return;
    }

    const requestedRole: ActiveWorkspaceRole =
      typeof body.actorRole === 'string' && VALID_WORKSPACE_ROLES.has(body.actorRole as ActiveWorkspaceRole)
        ? (body.actorRole as ActiveWorkspaceRole)
        : 'founder';

    // Server-side role authorisation gate in Firebase mode
    if (!authCheck.isDemo && !authCheck.allowedRoles.includes(requestedRole)) {
      res.status(403).json({
        error: `Your Google account is authorised for: ${authCheck.allowedRoles.join(', ')}. Ask the Programme Admin (${PRIMARY_ADMIN_EMAIL}) to assign ${requestedRole} access.`,
        status: 'blocked',
      });
      return;
    }

    const activeVentureName =
      typeof body.ventureContext?.name === 'string' ? body.ventureContext.name : 'Active Venture';
    const stageName =
      typeof body.ventureContext?.stageName === 'string'
        ? body.ventureContext.stageName
        : 'Idea & Discovery';
    const stageIndex =
      typeof body.ventureContext?.stageIndex === 'number' ? body.ventureContext.stageIndex : 1;
    const industry =
      typeof body.ventureContext?.industry === 'string' ? body.ventureContext.industry : 'Technology';
    const programmeId =
      typeof body.programmeId === 'string' && body.programmeId.trim()
        ? body.programmeId.trim()
        : 'prog_campusx_builder';
    const organisationId =
      typeof body.organisationId === 'string' && body.organisationId.trim()
        ? body.organisationId.trim()
        : 'org_campusx';

    const clientFallbackVentures = normalizeVentureList(
      body.portfolioVentures,
      activeVentureName,
      stageName,
      stageIndex,
      industry,
      authCheck.uid,
      programmeId
    );

    const selectedVentureId =
      typeof body.selectedVentureId === 'string' && body.selectedVentureId.trim()
        ? body.selectedVentureId.trim()
        : typeof body.ventureContext?.id === 'string' && body.ventureContext.id.trim()
          ? body.ventureContext.id.trim()
          : null;

    const conversationActiveVentureId =
      typeof body.conversationContext?.activeVentureId === 'string' &&
      body.conversationContext.activeVentureId.trim()
        ? body.conversationContext.activeVentureId.trim()
        : null;

    const clientSuppliedVentureId =
      typeof body.clientSuppliedVentureId === 'string' && body.clientSuppliedVentureId.trim()
        ? body.clientSuppliedVentureId.trim()
        : null;

    const candidateVentureIds = [
      selectedVentureId,
      conversationActiveVentureId,
      clientSuppliedVentureId,
    ].filter((id): id is string => Boolean(id));

    const allKnownVentures = deps?.resolveVenturesFn
      ? await deps.resolveVenturesFn({
          authCheck,
          requestedRole,
          programmeId,
          candidateVentureIds,
          clientFallbackVentures,
        })
      : !authCheck.isDemo && authCheck.idToken
        ? await fetchAuthorisedVenturesFromFirestore(
            authCheck.idToken,
            authCheck.uid,
            requestedRole,
            programmeId,
            candidateVentureIds,
            clientFallbackVentures
          )
        : clientFallbackVentures;

    const preferredScopeMode =
      body.preferredScopeMode === 'venture' ||
      body.preferredScopeMode === 'programme' ||
      body.preferredScopeMode === 'portfolio'
        ? (body.preferredScopeMode as ScopeType)
        : 'auto';

    const scopeResult = resolveConversationContext({
      message,
      actorUserId: authCheck.uid,
      actorRole: requestedRole,
      organisationId,
      programmeId,
      selectedVentureId,
      conversationActiveVentureId,
      clientSuppliedVentureId,
      preferredScopeMode,
      allKnownVentures,
    });

    if (scopeResult.status === 'blocked') {
      res.status(403).json({
        error: scopeResult.blockReason || 'Permission denied for requested startup scope.',
        status: 'blocked',
        scopeType: scopeResult.scopeType,
        resolutionSource: scopeResult.resolutionSource,
        resolvedVentureId: null,
      });
      return;
    }

    if (scopeResult.status === 'clarification_needed') {
      res.json({
        status: 'clarification_needed',
        scopeType: scopeResult.scopeType,
        resolutionSource: scopeResult.resolutionSource,
        resolvedVentureId: null,
        resolvedVentureName: null,
        clarificationQuestion: scopeResult.clarificationQuestion,
        detectedVentureName: 'Clarification Needed',
        assistantReply: scopeResult.clarificationQuestion,
        activitySummary: scopeResult.clarificationQuestion ?? 'Startup clarification required.',
        structuredRows: [
          {
            kind: 'issue',
            label: 'Clarification Needed',
            detail:
              scopeResult.clarificationQuestion ??
              'Please select or name the startup before applying updates.',
          },
        ],
        badgeLabel: '',
        extractedActivities: [],
        routineTasks: [],
        blockers: [],
        nextBestAction: 'Select or name the exact startup to continue.',
        xpAwarded: 0,
        customerDiscoveryIncrement: 0,
        productProgressIncrement: 0,
        gatedRequests: [],
      });
      return;
    }

    const founderName =
      typeof body.founderContext?.name === 'string' ? body.founderContext.name : 'Founder';
    const questLevelName =
      typeof body.founderContext?.questLevelName === 'string'
        ? body.founderContext.questLevelName
        : 'Problem Explorer';

    const targetVenture = scopeResult.targetVenture;
    const timingAnalysis = detectReminderTimingAmbiguity(message);

    const roleDisplayTitle =
      requestedRole === 'facilitator'
        ? 'Facilitator / Chief Facilitator (Execute & Review)'
        : requestedRole === 'operations'
          ? 'CampusX Coordinator (Operate)'
          : requestedRole === 'ceo'
            ? 'GIEC CEO (Oversee)'
            : 'Student / Founder (Contribute)';

    const rolePlaybook =
      requestedRole === 'facilitator'
        ? `ROLE PLAYBOOK — Facilitator / Chief Facilitator (Execute & Review):
- Focus: Record sessions, mentoring and interventions; answer startup progress & blocker questions; verify evidence and review reports.
- Never overwrite founder entries; record Facilitator observations in observationNote.
- If a mentor review or session intervention is described, log a separate extractedActivity with category "mentorship" and create concrete follow-up routineTasks.
- If session attendance (present/absent/excused) is mentioned for one or more startups, populate attendanceEntries with exact startup names from the authorised list.
- Set xpAwarded = 0, badgeLabel = "", customerDiscoveryIncrement = 0, productProgressIncrement = 0.`
        : requestedRole === 'operations'
          ? `ROLE PLAYBOOK — CampusX Coordinator (Operate):
- Focus: Record attendance and operational activities; update expenditure and documentation; follow up on missing information; prepare reporting data.
- Currency is Indian Rupees (₹ INR). If bills, receipts, expenses, or invoices are mentioned or attached (including photos), extract receiptExtraction (vendor, amountInr in Rupees, category, dateLabel) AND queue gatedRequests ("expense_approval" or "payment_approval") with amountCents = Math.round(amountInr * 100).
- If attendance (present/absent/excused) is reported for a session/workshop, populate attendanceEntries for every mentioned startup using exact startup names from the authorised list.
- If following up on missing documents, receipts, or information from a startup, populate handoffDraft with targetRole = "founder" and the target ventureName.
- Record operational follow-ups as routineTasks with category "operations" and keep observationNote concise.
- Set xpAwarded = 0, badgeLabel = "", customerDiscoveryIncrement = 0, productProgressIncrement = 0.`
          : requestedRole === 'ceo'
            ? `ROLE PLAYBOOK — GIEC CEO (Oversee):
- Focus: Provide concise executive briefings on monthly & weekly progress, individual startup status, attendance & programme execution, inactive teams & risks, expenditure (in ₹ INR) & outcomes, and reports/explanations.
- When the CEO gives a direction or requests a follow-up for the Facilitator or CampusX Coordinator (e.g., "Ask the facilitator to review...", "Tell coordinator to chase receipts..."), ALWAYS populate handoffDraft with targetRole ("facilitator" or "operations"), a concise title, detail, and optional ventureName.
- When focused on a specific startup, also create clear routineTasks (category "operations") and/or reminderDraft without modifying founder-authored history.
- Keep executive replies crisp, decision-oriented, and strictly grounded in provided records (never invent metrics).
- Set xpAwarded = 0, badgeLabel = "", customerDiscoveryIncrement = 0, productProgressIncrement = 0.`
            : `ROLE PLAYBOOK — Student / Founder (Contribute):
- Focus: Help submit daily work, voice notes, photos and bills; explain personal startup progress; guide what to work on next.
- Award xpAwarded (25-120) and badgeLabel ONLY for real venture execution progress (0 XP for greetings or pure questions).
- Currency is Indian Rupees (₹ INR). If a bill, receipt, or purchase is attached (photo/PDF) or described, extract receiptExtraction (vendor, amountInr in Rupees, category, dateLabel), queue it in gatedRequests ("expense_approval") with amountCents = Math.round(amountInr * 100), and include evidenceDraft.`;

    const serializedDigest =
      body.portfolioDigest && typeof body.portfolioDigest === 'object'
        ? JSON.stringify(body.portfolioDigest).slice(0, 14_000)
        : '';

    const authorisedRosterNames = scopeResult.authorisedVentures.map((v) => v.name).join(', ');

    let scopeDirective = '';
    if (scopeResult.scopeType === 'programme') {
      scopeDirective = `SCOPE: PROGRAMME-WIDE (${programmeId}).
- Authorised Startups in Cohort: ${authorisedRosterNames || 'None registered yet'}.
- This message is a programme/cohort-wide update, attendance log, operational notice, or executive directive — NOT a single-startup activity edit.
- If attendance is being logged, populate attendanceEntries with exact startup names from Authorised Startups above (and omit programmeAnnouncementDraft unless an announcement was also requested).
- If an executive/operational handoff is requested, populate handoffDraft.
- Otherwise populate programmeAnnouncementDraft with a clear title and cohort message.
- Keep extractedActivities = [], routineTasks = [], xpAwarded = 0, customerDiscoveryIncrement = 0, productProgressIncrement = 0.
- Set detectedVentureName = "Cohort Programme".${serializedDigest ? `\nGrounded Programme Context:\n${serializedDigest}` : ''}`;
    } else if (scopeResult.scopeType === 'portfolio') {
      const portfolioSummaryJson = JSON.stringify(
        scopeResult.readOnlyVentures.map((v) => ({
          id: v.id,
          name: v.name,
          founderName: v.founderName,
          stageIndex: v.stageIndex,
          stageName: v.stageName,
          industry: v.industry,
          customerDiscoveryCount: v.customerDiscoveryCount,
          productProgressPct: v.productProgressPct,
          businessSummary: v.businessSummary,
        }))
      );
      scopeDirective = `SCOPE: PORTFOLIO / VENTURE CENTRE READ-ONLY ANALYSIS across authorised startups:
Ventures: ${portfolioSummaryJson}
${serializedDigest ? `Operational, Attendance & Expenditure Metrics (₹ INR):\n${serializedDigest}` : ''}
- Provide a grounded, clear answer in assistantReply and activitySummary strictly from the data above (never invent startups, metrics, attendance rates, or expenditure totals; if 0 ventures exist, clearly state that no startups are registered yet).
- If the CEO or Coordinator explicitly instructs a follow-up to another role, you may populate handoffDraft.
- READ-ONLY RULE: Do NOT modify any individual startup records. Set extractedActivities = [], routineTasks = [], xpAwarded = 0, customerDiscoveryIncrement = 0, productProgressIncrement = 0, gatedRequests = [].
- Set detectedVentureName = "Venture Centre Portfolio".`;
    } else if (targetVenture) {
      scopeDirective = `SCOPE: SINGLE STARTUP ("${targetVenture.name}", ID: ${targetVenture.id}, Stage ${targetVenture.stageIndex}: ${targetVenture.stageName}, Founder: ${targetVenture.founderName ?? founderName}).
- Actor role speaking: ${roleDisplayTitle}.
- ALL extracted activities, tasks, observations, receipts, and reminders apply strictly and exclusively to "${targetVenture.name}".
${serializedDigest ? `Grounded Startup & Workspace Context (₹ INR):\n${serializedDigest}` : ''}
- ${
        timingAnalysis.hasReminderIntent
          ? timingAnalysis.isTimingAmbiguous
            ? `Reminder intent detected with AMBIGUOUS date/time ("${timingAnalysis.dueLabel}"). Populate reminderDraft with title, dueLabel="${timingAnalysis.dueLabel}", needsDateClarification=true, and ask clearly in assistantReply: "${timingAnalysis.clarificationQuestion}"`
            : `Reminder intent detected with specific timing ("${timingAnalysis.dueLabel}"). Populate reminderDraft with title, dueLabel="${timingAnalysis.dueLabel}", needsDateClarification=false.`
          : 'No reminder scheduling requested.'
      }`;
    }

    const systemInstruction = `You are CampusX VentureOS, the conversational operating system assisting ${founderName} acting as ${roleDisplayTitle}.

${rolePlaybook}

${scopeDirective}

Return strictly structured JSON:
1. detectedVentureName: "${targetVenture ? targetVenture.name : scopeResult.scopeType === 'programme' ? 'Cohort Programme' : 'Venture Centre Portfolio'}"
2. assistantReply: concise, natural, helpful conversational reply tailored to the caller's role and scope. Use Indian Rupees (₹) when referencing expenditure or bill amounts.
3. structuredRows (0 to 5 concise breakdown rows) using kinds: 'activity' | 'purchase' | 'execution' | 'testing' | 'issue'.
4. Extract 0-3 concrete extractedActivities (when scopeType is 'venture' and work/session/activity was reported) with category ('customer_discovery' | 'product' | 'business' | 'mentorship').
5. Suggest 0-3 routineTasks (when scopeType is 'venture' and follow-ups/directions are requested or useful) with category ('customer_discovery' | 'product' | 'business' | 'operations').
6. Include evidenceDraft only when an artifact/receipt/document is attached or explicitly submitted.
7. Include receiptExtraction when a bill, invoice, or expense photo/text is submitted (vendor, amountInr in Rupees, category, dateLabel).
8. Include attendanceEntries when staff logs session attendance (present/absent/excused).
9. Include handoffDraft when staff directs a follow-up to another role (founder / facilitator / operations).
10. Identify blockers cleanly and recommend one concrete nextBestAction.
11. GOVERNANCE RULE: NEVER auto-approve stage advancement, expenses/payments, evidence verification, public communication, or permission changes; queue those in gatedRequests.`;

    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
    if (hasAttachment && isBinaryInline) {
      parts.push({
        inlineData: {
          mimeType: rawMime,
          data: rawAttachmentBase64,
        },
      });
    } else if (hasAttachment && isTextSheet) {
      const decodedText = Buffer.from(rawAttachmentBase64, 'base64')
        .toString('utf8')
        .slice(0, 16_000);
      parts.push({
        text: `Attached document/spreadsheet (${attachmentName}, ${rawMime}):\n${decodedText}`,
      });
    }
    parts.push({
      text:
        message ||
        `Attached ${attachmentName} (${rawMime}) for ${targetVenture?.name ?? 'current scope'}. Analyze it and summarize the activity, metrics/expenses, and evidence.`,
    });

    try {
      let parsed: Record<string, unknown>;
      if (deps?.generateCheckInJsonFn) {
        parsed = await deps.generateCheckInJsonFn({ systemInstruction, message });
      } else {
        const ai = getGeminiClient();
        const requestConfig = {
          model: 'gemini-4-hydrogen',
          contents: { parts },
          config: {
            systemInstruction,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                detectedVentureName: { type: Type.STRING },
                assistantReply: { type: Type.STRING },
                activitySummary: { type: Type.STRING },
                structuredRows: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      kind: {
                        type: Type.STRING,
                        enum: ['activity', 'purchase', 'execution', 'testing', 'issue'],
                      },
                      label: { type: Type.STRING },
                      detail: { type: Type.STRING },
                    },
                    required: ['kind', 'label', 'detail'],
                  },
                },
                badgeLabel: { type: Type.STRING },
                extractedActivities: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      outcome: { type: Type.STRING },
                      category: {
                        type: Type.STRING,
                        enum: ['customer_discovery', 'product', 'business', 'mentorship'],
                      },
                    },
                    required: ['title', 'outcome', 'category'],
                  },
                },
                routineTasks: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      title: { type: Type.STRING },
                      category: {
                        type: Type.STRING,
                        enum: ['customer_discovery', 'product', 'business', 'operations'],
                      },
                    },
                    required: ['title', 'category'],
                  },
                },
                evidenceDraft: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    summary: { type: Type.STRING },
                  },
                  required: ['title', 'summary'],
                },
                observationNote: { type: Type.STRING },
                reminderDraft: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    dueLabel: { type: Type.STRING },
                    needsDateClarification: { type: Type.BOOLEAN },
                    clarificationQuestion: { type: Type.STRING },
                  },
                  required: ['title', 'dueLabel', 'needsDateClarification'],
                },
                programmeAnnouncementDraft: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    message: { type: Type.STRING },
                  },
                  required: ['title', 'message'],
                },
                attendanceEntries: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      ventureName: { type: Type.STRING },
                      status: {
                        type: Type.STRING,
                        enum: ['present', 'absent', 'excused'],
                      },
                      sessionTitle: { type: Type.STRING },
                      sessionDate: { type: Type.STRING },
                      note: { type: Type.STRING },
                    },
                    required: ['ventureName', 'status', 'sessionTitle'],
                  },
                },
                handoffDraft: {
                  type: Type.OBJECT,
                  properties: {
                    targetRole: {
                      type: Type.STRING,
                      enum: ['founder', 'facilitator', 'operations'],
                    },
                    title: { type: Type.STRING },
                    detail: { type: Type.STRING },
                    ventureName: { type: Type.STRING },
                  },
                  required: ['targetRole', 'title', 'detail'],
                },
                receiptExtraction: {
                  type: Type.OBJECT,
                  properties: {
                    vendor: { type: Type.STRING },
                    amountInr: { type: Type.NUMBER },
                    category: { type: Type.STRING },
                    dateLabel: { type: Type.STRING },
                  },
                  required: ['vendor', 'amountInr', 'category'],
                },
                blockers: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                nextBestAction: { type: Type.STRING },
                xpAwarded: { type: Type.INTEGER },
                customerDiscoveryIncrement: { type: Type.INTEGER },
                productProgressIncrement: { type: Type.INTEGER },
                gatedRequests: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      actionType: {
                        type: Type.STRING,
                        enum: [
                          'venture_stage_progression',
                          'expense_approval',
                          'payment_approval',
                          'evidence_verification',
                          'public_communication',
                          'permission_change',
                        ],
                      },
                      title: { type: Type.STRING },
                      reason: { type: Type.STRING },
                      amountCents: { type: Type.INTEGER },
                    },
                    required: ['actionType', 'title', 'reason'],
                  },
                },
              },
              required: [
                'detectedVentureName',
                'assistantReply',
                'activitySummary',
                'structuredRows',
                'badgeLabel',
                'extractedActivities',
                'routineTasks',
                'blockers',
                'nextBestAction',
                'xpAwarded',
                'customerDiscoveryIncrement',
                'productProgressIncrement',
                'gatedRequests',
              ],
            },
          },
        };

        const response = await generateWithRetry(ai, requestConfig);
        const rawText = (response.text ?? '{}').trim();
        parsed = JSON.parse(rawText) as Record<string, unknown>;
      }

      // Enforce server-authoritative scope & read-only/programme isolation
      const finalResponse: Record<string, unknown> = {
        ...parsed,
        status: 'executed',
        actorRole: requestedRole,
        actorUserId: authCheck.uid,
        organisationId,
        programmeId,
        scopeType: scopeResult.scopeType,
        resolutionSource: scopeResult.resolutionSource,
        resolvedVentureId: targetVenture ? targetVenture.id : null,
        resolvedVentureName: targetVenture ? targetVenture.name : null,
        detectedVentureName: targetVenture
          ? targetVenture.name
          : scopeResult.scopeType === 'programme'
            ? 'Cohort Programme'
            : 'Authorised Portfolio',
      };

      if (!scopeResult.allowVentureMutations) {
        finalResponse.extractedActivities = [];
        finalResponse.routineTasks = [];
        finalResponse.xpAwarded = 0;
        finalResponse.badgeLabel = '';
        finalResponse.customerDiscoveryIncrement = 0;
        finalResponse.productProgressIncrement = 0;
        finalResponse.gatedRequests = [];
        delete finalResponse.evidenceDraft;
        delete finalResponse.reminderDraft;
        delete finalResponse.observationNote;
        delete finalResponse.receiptExtraction;
        // Founders cannot create attendance entries or cross-role handoffs
        if (requestedRole === 'founder') {
          delete finalResponse.attendanceEntries;
          delete finalResponse.handoffDraft;
        }
      } else if (requestedRole !== 'founder') {
        // Staff & oversight roles do not earn Founder Quest XP
        finalResponse.xpAwarded = 0;
        finalResponse.badgeLabel = '';
        finalResponse.customerDiscoveryIncrement = 0;
        finalResponse.productProgressIncrement = 0;
      } else {
        delete finalResponse.attendanceEntries;
        delete finalResponse.handoffDraft;
      }

      if (scopeResult.allowVentureMutations && timingAnalysis.hasReminderIntent) {
        const aiReminder = (parsed.reminderDraft ?? {}) as Record<string, unknown>;
        finalResponse.reminderDraft = {
          title:
            typeof aiReminder.title === 'string' && aiReminder.title.trim()
              ? aiReminder.title.trim()
              : 'Follow-up reminder',
          dueLabel: timingAnalysis.dueLabel,
          needsDateClarification: timingAnalysis.isTimingAmbiguous,
          clarificationQuestion: timingAnalysis.isTimingAmbiguous
            ? timingAnalysis.clarificationQuestion
            : undefined,
        };
        if (timingAnalysis.isTimingAmbiguous) {
          finalResponse.clarificationQuestion = timingAnalysis.clarificationQuestion;
        }
      }

      res.json(finalResponse);
    } catch (err) {
      const errMsg = formatGeminiError(err, 'AI check-in analysis failed.');
      const status = getGeminiErrorStatus(err);
      console.error('Gemini check-in error:', errMsg);
      res.status(status).json({ error: errMsg });
    }
  });

  app.post('/api/ai/report', async (req, res) => {
    const authCheck = await resolveCaller(req);
    if (!authCheck.ok) {
      res.status(401).json({ error: authCheck.error });
      return;
    }
    if (
      !authCheck.isDemo &&
      !authCheck.isAdmin &&
      !['facilitator', 'operations', 'ceo', 'admin'].includes(authCheck.assignedRole ?? '')
    ) {
      res.status(403).json({
        error: 'Authorised Facilitator, Operations, CEO, or Admin credentials are required to generate dossier reports.',
      });
      return;
    }

    const body = req.body as {
      venture?: Record<string, unknown>;
      stageRequirements?: unknown;
      milestones?: unknown;
      activities?: unknown;
      evidence?: unknown;
      expenses?: unknown;
      invoices?: unknown;
      tasks?: unknown;
      checkInsCount?: unknown;
      mentorshipSessions?: unknown;
      feedbackList?: unknown;
    };

    if (!body.venture || typeof body.venture !== 'object') {
      res.status(400).json({ error: 'Venture snapshot is required to generate a report.' });
      return;
    }

    const snapshotJson = JSON.stringify(body).slice(0, 24_000);
    const systemInstruction = `You are the CampusX VentureOS Institutional Reporting Engine.
Generate a grounded venture dossier and stage-readiness gap analysis strictly from the provided canonical JSON snapshot.

CRITICAL HONESTY & MISSING INFORMATION RULES:
- ONLY reference facts, counts, activities, expenses, milestones, and evidence that actually appear in the supplied JSON snapshot.
- NEVER fabricate user counts, revenue figures, interviews, or completed milestones that are not in the data.
- In "missingInformation", explicitly call out every absent or unverified requirement for the venture's current stage (e.g., missing problem statement, zero verified evidence items, uncompleted stage milestones, pending expense/invoice approvals, zero customer discovery records, no mentor feedback).
- Keep executiveSummary concise (2-4 factual sentences).`;

    try {
      const ai = getGeminiClient();
      const requestConfig = {
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              text: `Generate a venture progress dossier and missing-information gap report for this venture record:\n${snapshotJson}`,
            },
          ],
        },
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              executiveSummary: { type: Type.STRING },
              highlights: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              missingInformation: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              recommendedNextSteps: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: [
              'title',
              'executiveSummary',
              'highlights',
              'missingInformation',
              'recommendedNextSteps',
            ],
          },
        },
      };

      const response = await generateWithRetry(ai, requestConfig);

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err) {
      const errMsg = formatGeminiError(err, 'AI report generation failed.');
      const status = getGeminiErrorStatus(err);
      console.error('Gemini report error:', errMsg);
      res.status(status).json({ error: errMsg });
    }
  });

  return app;
}

export async function startServer() {
  const app = createApp();
  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const viteModule = 'vite';
    const { createServer: createViteServer } = await import(viteModule);
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: { server: httpServer },
        allowedHosts: APP_ALLOWED_HOSTS,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`CampusX VentureOS server listening on http://0.0.0.0:${PORT}`);
  });
}

const isMainModule =
  typeof process.argv[1] === 'string' &&
  typeof import.meta?.url === 'string' &&
  import.meta.url.startsWith('file:') &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  void startServer();
}
