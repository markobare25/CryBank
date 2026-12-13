# Firestore Security Specification

## 1. Data Invariants
- Every user profile document at `/users/{userId}` MUST have `uid == request.auth.uid == userId`, `role == 'CLIENT'` on self-creation, and server-verified `createdAt`/`updatedAt` timestamps (`request.time`).
- Users CANNOT escalate their own `role` or `status` on creation or self-update; `isVerified` and `kycStatus == 'VERIFIED'` self-completion requires a validated `kycDetails` payload with strict field size bounds, while admin controls can review or revoke any KYC status.
- Every client-owned financial record (`/deposits`, `/investments`, `/withdrawals`, `/withdrawalMethods`, `/loans`, `/loanRepayments`, `/ledger`, `/notifications`, `/miningLogs`) MUST carry `userId == request.auth.uid`, and `list` queries MUST enforce owner filtering unless `isAdmin()`.
- Internal transfer recipient lookups resolve via `/accountDirectory/{lookupKey}` (`allow get` only, zero `allow list`, minimal non-sensitive fields: `userId`, `customerId`, `displayName`, `emailLower`, `status`). Transfers disallow self-transfer (`senderUserId != recipientUserId`), enforce positive amounts, and lock transfer docs from client mutation after creation.
- Terminal states (`CONFIRMED`, `REJECTED` on deposits; `COMPLETED`, `REJECTED` on withdrawals; `MATURED`, `EARLY_WITHDRAWN`, `CANCELLED` on investments; `REJECTED`, `REPAID` on loans) are locked from client updates; only `isAdmin()` can override.
- Catalog collections (`/investmentPlans`, `/loanOffers`, `/miningPackages`, `/wallets`, `/settings`) are readable by authenticated clients and writable exclusively by `isAdmin()`.
- Mining earnings (`aethelBalance`, `miningActive`, `miningStartedAt`, `miningLastCheckpointAt`, `miningPackageId`) persist on `/users/{userId}` with atomic server-time transitions (`request.time`), monotonically non-decreasing `aethelBalance`, and strict per-second ceiling checks so balances cannot be reset or artificially inflated.
- Administrative balance adjustments (`ADMIN_BALANCE_ADJUSTMENT` ledger entries), administrative mining coin adjustments (`ADMIN_ADJUSTMENT` mining logs), and `/users/{userId}` account deletion or suspension (`status == 'SUSPENDED'`) are restricted exclusively to `isAdmin()`. Suspended accounts are blocked from client-side operational mutations and terminated on active backend requests.
- Customer support threads at `/supportThreads/{userId}` and `/supportThreads/{userId}/messages/{messageId}` enforce strict owner-or-admin read/create access, forbid arbitrary thread listing by non-admins, and disallow message tampering after creation.
- Referral attribution uses non-PII `/referralCodes/{code}` lookup (`allow get` only, zero `allow list`), deterministic referee-keyed `/referrals/ref_{refereeUid}` (disallowing self-referrals, duplicate referrals, and pre-KYC verification status), and admin-only immutable `/referralCommissions/{commissionId}` payouts at 1.5% on actual accrued referee investment profits only.
- Phone number uniqueness uses a private SHA-256 E.164 index at `/phoneRegistry/{phoneHash}` (`allow list: if false`, `allow create` only when `!exists(...)` and `uid == request.auth.uid`), preventing simultaneous or cross-format duplicate registrations without exposing a public directory of phone numbers.
- Every string field has strict `.size()` bounds and IDs match `^[a-zA-Z0-9_-]+$`.

## 2. Adversarial Protection Coverage
1. **Self-Assigned Admin Role on Signup**: `POST /users/{uid}` with `role: "ADMIN"` -> DENIED (`role == 'CLIENT'` enforced).
2. **Privilege Escalation on Profile Update**: `PATCH /users/{uid}` updating `role` or `status` -> DENIED (`affectedKeys().hasOnly(...)` blocks `role` and `status`).
3. **Spoofed Admin Email without Verification**: Auth token with admin email and `email_verified: false` -> DENIED (`isAdmin()` requires `email_verified == true`).
4. **Cross-User PII Read**: Authenticated User A reading `/users/{userB}` or `/supportThreads/{userB}` -> DENIED (`isOwner(userId)` fails).
5. **Blanket Collection Scrape**: `list /deposits`, `list /loans`, `list /transfers`, `list /supportThreads` without owner filter -> DENIED (`allow list` requires owner match or `isBootstrappedAdmin()`).
6. **Ghost Field Injection**: Creating financial or support documents with extra undocumented keys -> DENIED (`hasOnly` check rejects unknown keys).
7. **Forged Document Owner**: Creating deposits, investments, loans, transfers, or support messages with `userId` / `senderUserId != request.auth.uid` -> DENIED.
8. **Pre-Confirmed Fraud**: Creating deposit as `CONFIRMED`, loan as `APPROVED`/`DISBURSED`, or ledger `ADMIN_BALANCE_ADJUSTMENT` as client -> DENIED.
9. **Self-Transfer Abuse**: Creating `/transfers/{id}` with `senderUserId == recipientUserId` -> DENIED.
10. **Client-Forged Timestamps**: Creating ledger, loan, transfer, investment, or support docs without `request.time` -> DENIED.
11. **Oversized ID Poisoning**: Document IDs exceeding 128 chars or containing invalid characters -> DENIED (`isValidId`).
12. **Unauthorized Plan/Rate Tampering**: Non-admin creating or modifying `/investmentPlans`, `/loanOffers`, `/miningPackages`, `/wallets`, or `/settings` -> DENIED.
13. **Mining Balance Reset or Arbitrary Coin Minting**: Client attempting to decrease `aethelBalance`, modify `aethelBalance` while `miningActive == false`, or forge timestamps/earnings beyond elapsed rate bounds -> DENIED.
14. **Suspended Account Access**: Suspended client attempting financial mutations or API operations -> DENIED (`status == 'ACTIVE'` / `ACCOUNT_BLOCKED`).
15. **Self-Referral or Unverified Referral Fraud**: Creating `/referrals/ref_{uid}` with `referrerUserId == refereeUserId` or pre-setting `verificationStatus == 'VERIFIED'` / fake `commissionEarnedUSD` -> DENIED.
16. **Unauthorized Commission Minting**: Non-admin creating or modifying `/referralCommissions/{id}`, `REFERRAL_COMMISSION` ledger entries, or `referralEarningsUSD` -> DENIED.
