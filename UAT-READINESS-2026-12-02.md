# SHARE Service360 DEV/UAT handoff (2026-12-02)

This code is **not yet approved for general-user release**. Do not mistake GitHub Pages demonstration content for live programme data.

## Required database setup
Apply in order to existing `share_service360` database, with a migration identity:
1. `backend/sql/001_identity.sql`
2. `backend/sql/002_first_login.sql`
3. `backend/sql/003_programme_data.sql`

Do not recreate the PostgreSQL volume. Verify all tables and indexes are present before activating API mode.

## Existing authentication
- `BOOTSTRAP_ADMIN_LOGIN` and `BOOTSTRAP_ADMIN_PASSWORD` (minimum 16 characters) are securely injected from Vault for the very first administrator.
- Admin uses Users & Access / Ambassador Management to create accounts with temporary passwords.
- New users must change that password at first login. Temporary passwords expire after 7 days.
- Existing login sessions are revoked after an administrator password reset.
- Current first-login flow uses a browser prompt; needs dedicated tested full-screen change-password form before general release.
- `S360_API_MODE=enabled` only after DB migrations and admin bootstrap verification. Disable demo sign-in on the deployed UAT build.

## PostgreSQL programme model
`003_programme_data.sql` establishes form definitions, submissions, attached file metadata, review history,
campaigns/broadcasts, training records, knowledge attempts, activity events, score rules, score entries,
import batches and a knowledge index. Submitted answers preserve original event date and event-time store scope.

**Only POST/GET /api/submissions APIs are implemented so far. Existing frontend forms and dashboards STILL use browser
storage/seeded counters. Do not consider their save confirmations, reports, or KPI metrics reliable across users yet.**
Submission activity events are explicitly ineligible for scoring until approved rules are implemented.

## S3 Knowledge Base
- Node-only AWS SDK adapter: `backend/knowledge.js` with GET `/api/knowledge/articles`
and `/api/knowledge/article?key=...`.
- Configure `S360_KB_S3_BUCKET`, `S360_KB_AWS_REGION` (or AWS_REGION), optional `S360_KB_S3_PREFIX` as pod environment variables.
- Use scoped EKS IRSA/Pod Identity with **s3:ListBucket** (prefix-limited) and **s3:GetObject** (prefix-limited). Never put access keys in GitHub or browser.
- Only .md/.markdown/.txt articles up to 128 KiB are supported in this initial connector. PDF/DOCX need a separate approved extractor.
- No S3 write access or AI. If configuration is absent, corporate knowledge UI reports the connector unavailable.

## QR acquisition fallback
- The Ambassador home shows public Google Play and Apple App Store QR codes until unique Adjust URLs are available.
- These public links are **not attributable** to an Ambassador; do not count them toward acquisition or sales KPIs.
- They currently render through a third-party public QR image service. For enterprise deployment, review the external image domain / CSP and consider self-hosted QR images.
- Do not label either public code "Personal QR" or claim attribution.

## Must-pass checks before inviting users
1. EKS liveness `/health/live` = 200 and readiness `/health/ready` = connected.
2. DB migrations applied and schema verified; postgres account has appropriate runtime DML grants.
3. Admin bootstrap works, login works, new account initial password change works, subsequent login works.
4. No test credentials or demonstration statistics shown in corporate UAT mode.
5. Ambassador forms submit to PostgreSQL, report persisted records after sign-out/sign-in, and show authorized team/programme aggregation.
6. Cross-store authorization and application audit checks pass.
7. S3 KB items can list/open or are clearly unavailable if corporate integration pending.
8. Verify QR codes resolve to provided Android/iOS URLs; no false Adjust attribution.
9. Run integrated Node/backend, UI and concurrency tests; package installation/build and release deployment.
10. Capture and review security/data-privacy approval for user testing.

## Worktree source of truth
Personal GitHub `krispradip/SHARELens`, branch `main`.
User copies reviewed artifacts into corporate `customer-care/SHARE-Service360`.
Corporate GitHub is never modified by this repository automation.
