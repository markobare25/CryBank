# Firestore Security Specification

## 1. Data Invariants
- Every user profile document at `/users/{userId}` MUST have `uid == request.auth.uid == userId`, `role == 'CLIENT'` on self-creation, `status == 'ACTIVE'`, `balance == 0`, `referralEarningsUSD == 0`, and server-verified `createdAt`/`updatedAt` timestamps (`request.time`).
- Users CANNOT escalate their own `role`, `status`, or arbitrarily inflate `balance` on creation or self-update; `isVerified` and `kycStatus == 'VERIFIED'` self-completion requires a validated `kycDetails` payload with strict field size bounds, while `isAdmin()` controls can review or revoke any KYC status or credit/debit client balances.
- Every client-owned financial record (`/deposits`, `/investments`, `/withdrawals`, `/withdrawalMethods`, `/loans`, `/loanRepayments`, `/ledger`, `/notifications`, `/miningLogs`) MUST carry `userId == request.auth.uid`, and `list` queries MUST enforce owner filtering unless `isAdmin()`.
- Internal transfer recipient lookups resolve via `/accountDirectory/{lookupKey}` (`allow get` only, zero `allow list`, minimal non-sensitive fields: `userId`, `customerId`, `displayName`, `status`). Transfers disallow self-transfer (`senderUserId != recipientUserId`), enforce positive amounts, and lock transfer docs from client mutation after creation.
- Terminal states (`CONFIRMED`, `REJECTED` on deposits; `COMPLETED`, `REJECTED` on withdrawals; `MATURED`, `EARLY_WITHDRAWN`, `CANCELLED` on investments; `REJECTED`, `REPAID` on loans) are locked from client updates; only `isAdmin()` can override.
- Catalog collections (`/investmentPlans`, `/loanOffers`, `/miningPackages`, `/wallets`) are readable by authenticated clients and writable exclusively by `isAdmin()`. `/settings/platform` is readable via `get` and writable exclusively by `isAdmin()`.
- Mining earnings (`aethelBalance`, `miningActive`, `miningStartedAt`, `miningLastCheckpointAt`, `miningPackageId`) persist on `/users/{userId}` with monotonically non-decreasing `aethelBalance` on client updates.
- Administrative balance adjustments, administrative mining coin adjustments, and `/users/{userId}` account deletion or suspension (`status == 'SUSPENDED'`) are restricted exclusively to `isAdmin()`.
- Customer support threads at `/supportThreads/{userId}` and `/supportThreads/{userId}/messages/{messageId}` enforce strict owner-or-admin read/create access, forbid arbitrary thread listing by non-admins, enforce `exists(/databases/$(database)/documents/supportThreads/$(userId))` Master Gate on message creation, and disallow message body tampering after creation (only `readByAdmin` / `readByClient` read-receipt flags may be toggled).
- Referral attribution uses `/referralCodes/{code}` lookup (`allow get` only, zero `allow list`), deterministic referee-keyed `/referrals/ref_{refereeUid}` (disallowing self-referrals, duplicate referrals, and pre-KYC verification status), and admin-only immutable `/referralCommissions/{commissionId}` payouts.
- Phone number uniqueness uses a private SHA-256 E.164 index at `/phoneRegistry/{phoneHash}` (`allow list: if false`, `allow create` only when `!exists(...)` and `uid == request.auth.uid`, zero PII stored), preventing simultaneous or cross-format duplicate registrations without exposing phone numbers.
- Every string field has strict `.size()` bounds and IDs match `^[a-zA-Z0-9_-]+$`.

## 2. Adversarial Protection Coverage ("Dirty Dozen" Payloads)
1. **Self-Assigned Admin Role on Signup**: `POST /users/{uid}` with `role: "ADMIN"` -> DENIED (`role == 'CLIENT'` enforced unless `isBootstrappedAdmin()`).
2. **Privilege Escalation on Profile Update**: `PATCH /users/{uid}` updating `role` or `status` -> DENIED (`affectedKeys().hasOnly(...)` blocks `role` and `status`).
3. **Spoofed Admin Email without Verification**: Auth token with admin email and `email_verified: false` -> DENIED (`isBootstrappedAdmin()` requires `email_verified == true`).
4. **Cross-User PII Read**: Authenticated User A reading `/users/{userB}` or `/supportThreads/{userB}` -> DENIED (`isOwner(userId)` fails).
5. **Blanket Collection Scrape**: `list /deposits`, `list /loans`, `list /transfers`, `list /supportThreads`, `list /phoneRegistry`, `list /users` without owner filter as non-admin -> DENIED.
6. **Ghost Field Injection**: Creating financial or support documents with extra undocumented keys -> DENIED (`hasOnly` check rejects unknown keys).
7. **Forged Document Owner**: Creating deposits, investments, loans, transfers, or support messages with `userId` / `senderUserId != request.auth.uid` -> DENIED.
8. **Pre-Confirmed Fraud**: Creating deposit as `CONFIRMED`, withdrawal as `COMPLETED`, loan as `APPROVED`/`DISBURSED`, or `ADMIN_BALANCE_ADJUSTMENT` ledger entry as client -> DENIED.
9. **Self-Transfer Abuse**: Creating `/transfers/{id}` with `senderUserId == recipientUserId` -> DENIED.
10. **Client-Forged Timestamps**: Creating `/users/{uid}`, `/phoneRegistry/{hash}`, or `/supportThreads/{uid}/messages/{id}` without `request.time` -> DENIED.
11. **Oversized ID Poisoning**: Document IDs exceeding 128 chars or containing invalid characters -> DENIED (`isValidId`).
12. **Message Body Tampering / Orphaned Message**: Updating `body` on existing `/supportThreads/{uid}/messages/{id}` or creating a message when parent `/supportThreads/{uid}` does not exist -> DENIED.
