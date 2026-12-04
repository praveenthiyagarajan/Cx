# CampusX VentureOS — Security Specification

## 1. Data Invariants
1. **Owner & Verified Identity Binding**: Every user-owned document (`founders`, `ventures`, `milestones`, `missions`, `tasks`, `conversations`, `checkIns`, `activities`, `evidence`, `auditLogs`, etc.) binds `userId` (or `ownerId`) strictly to `request.auth.uid` on creation and forbids changing it on update.
2. **PII Isolation**: User email and phone reside only in `/users/{userId}/private/{docId}` and are readable/writable strictly by the owning user or an admin.
3. **Human-Gated Transitions**: Client writes cannot self-approve `stageGateStatus: 'approved'`, `verificationStatus: 'verified'`, or financial `approvalStatus: 'approved'` unless `isAdmin()`.
4. **Temporal & Volumetric Integrity**: `createdAt` and `updatedAt` are enforced against `request.time`; every string field has bounded `.size()`, and document IDs match `^[a-zA-Z0-9_\-]+$`.
5. **Zero Blanket List Reads**: Every `allow list` rule evaluates `resource.data.userId == request.auth.uid` (or `ownerId == request.auth.uid` or `isPublic == true` on public catalogs) with zero `get()` lookups inside `list` blocks.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Identity Spoof on Founder**: `{ id: "f1", userId: "victim-uid", name: "Eve" }` -> rejected (`userId != request.auth.uid`).
2. **Ghost Shadow Field on Venture**: Venture payload + `{ isAdminVerified: true }` -> rejected (`keys().hasOnly(...)`).
3. **Self-Approved Stage Progression**: Venture create/update with `stageIndex: 2, stageGateStatus: "approved"` -> rejected (invalid enum / immutable stageGate approval).
4. **Unverified Email Write**: Auth token with `email_verified: false` attempting to create a venture -> rejected.
5. **PII Cross-Read**: Signed-in User B reading `/users/userA/private/info` -> rejected.
6. **ID Poisoning**: Document ID with `../admin` or 1,500-char string -> rejected by `isValidId()`.
7. **Timestamp Forgery**: `createdAt` set to past date instead of `request.time` -> rejected.
8. **Self-Verified Evidence**: Creating/updating `evidence` with `verificationStatus: "verified"` as non-admin -> rejected.
9. **Self-Approved Expense**: Creating/updating `expenses` with `approvalStatus: "approved"` as non-admin -> rejected.
10. **Blanket List Scraping**: Querying `/activities` without `where('userId', '==', uid)` -> rejected by `resource.data.userId == request.auth.uid`.
11. **Immutable Owner Mutation**: Updating venture `ownerId` from User A to User B -> rejected.
12. **Oversized String Exhaustion**: Check-in `rawInput` exceeding 2,000 characters or Report `summary` exceeding 4,000 characters -> rejected.
13. **PII-Free Team Collaborators**: `ventureMemberships` validates optional `memberName` (no raw emails/phones) and forbids updating `ventureId` or `userId` after creation.
14. **Startup-Scoped Write Isolation**: Founders cannot write to or reference a `ventureId` they do not own or hold active membership on; `exists()` and `ownerId` checks enforce parent ownership, and the server `/api/ai/checkin` rejects unauthorized `ventureId` targets with HTTP 403.
15. **Non-Overwriting Multi-Role Attribution**: `conversations`, `generatedActions`, `reminders`, `observations`, `activities`, and `tasks` bind `actorRole` and `conversationId`, while `checkIns`, `generatedActions`, and `observations` prevent cross-actor silent overwrites.
16. **Programme Announcement Governance**: Only verified `isAdmin()` or authorised staff accounts can publish `programmeAnnouncements` in Firestore, while individual `allow list` rules remain scoped to `userId` or explicit public cohort flags.
17. **Admin-Managed Role Directory**: Only verified `isAdmin()` (`campusx.business@gmail.com`) can create, update, or revoke `roleAssignments` documents. Verified users can read/query only their own matching `email == request.auth.token.email.lower()` record; self-assignment, email spoofing (`email_verified: false`), or reading other staff members' emails is strictly denied.
18. **Server-Side Venture Authorisation & Action Ledger Integrity**: In Firebase mode, `/api/ai/checkin` verifies venture ownership and active `ventureMemberships` directly against Firestore instead of trusting client-supplied `ownerId` or `memberUserIds`, and persists bounded `conversationId`, `actionId`, and `actionPayloadSummary` fields without exposing cross-tenant records.
19. **Programme-Scoped Live Staff Portfolio & Cross-Owner Approval Integrity**: Verified active staff members (resolved O(1) via their own `roleAssignments/{ra_email}` document) can list ventures within their assigned `programmeId` and role-appropriate venture sub-records (e.g., `expenses`/`invoices` limited to `finance`/`operations`/`ceo`/`admin`), while cross-owner approval updates validate full document shape (`isValid*Shape`) and lock immutable ownership/creation fields.
20. **Attendance Record Integrity**: Only verified active staff (`facilitator`, `operations`, `ceo`, `admin`) can create `attendanceRecords`, always validated against an existing `ventureId`, `recordedByUserId == request.auth.uid`, and `createdAt == request.time`. Founders can only read attendance records matching `ventureOwnerId == request.auth.uid`.
21. **Cross-Role Handoff Directives & Terminal Locking**: Only verified staff can create `handoffDirectives` (always starting with `status == 'open'`). Founders can only read or update `status` on directives explicitly targeting `'founder'` with `targetVentureOwnerId == request.auth.uid`. Once `status == 'done'`, directives are terminally locked except for `isAdmin()`.
22. **Admin-Only Programme Settings**: `programmeSettings` stores strictly public-safe display labels (`ventureCentreName`, `cohortName`, `currencySymbol`, `isPublic: true`) readable by signed-in users, and writable exclusively by verified `isAdmin()` (`campusx.business@gmail.com`).
