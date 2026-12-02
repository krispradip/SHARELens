# SHARE Service360 — PostgreSQL Core Build Handoff
Date: 2026-12-02

## Status: not yet approved for a real-user UAT release

The existing UI and CSS are retained. New backend routes and client adapters are in personal GitHub main.
This is development code. JavaScript parses and basic permission checks passed, but a full deployment,
PostgreSQL migration, browser regression and concurrent-user test could not be executed from outside GRID2 DEV.
Do not represent unverified functions as operational.

## System of record
- PostgreSQL for user accounts, roles and scopes, Ambassador master data, submissions and form answers,
  evidence bytes, campaigns, notifications/audience assignments, responses, training assignments,
  management reviews, activity events, leaderboard counts, audit logs, configuration registry.
- No localStorage, IndexedDB or sessionStorage used for application persistence.
- In-memory browser state is rendering-only; reads come from authenticated API on login and periodically.
- App secrets remain in Vault; no credentials in the codebase.
- Gravity SHARE sales, Adjust personalised QR attribution, and S3 Knowledge Base are postponed.
  Public App Store/Google Play QR codes do not count as attributed acquisitions.

## PostgreSQL migrations (apply in order with authorised migration identity)
1. backend/sql/001_identity.sql
2. backend/sql/002_first_login.sql
3. backend/sql/003_programme_data.sql
4. backend/sql/004_core_admin.sql
5. backend/sql/005_form_evidence.sql

Never drop the existing database or PVC. Verify privileges and tables before enabling API authentication.

## Config / secrets
- DATABASE_URL (already connected in current DEV, check again after redeploy)
- BOOTSTRAP_ADMIN_LOGIN, BOOTSTRAP_ADMIN_PASSWORD (minimum 16 chars) in Vault for initial Admin.
- S360_API_MODE=enabled only once the migrations, admin bootstrap and APIs pass checks.
- PORT=8080, Node 22+.
- Use root Dockerfile at SHARE-Service360/Dockerfile for the combined frontend+backend image.
- Do not use the separate backend Dockerfile for the combined application build.
- Do not rerun the old corporate repair workflow pinned to an outdated source SHA.

## Core endpoints
GET /health/live ; GET /health/ready
POST /api/auth/login ; GET /api/auth/me ; POST /api/auth/change-password ; POST /api/auth/logout
GET/POST /api/ambassadors ; GET/PATCH /api/ambassadors/:id ; POST /api/ambassadors/:id/deactivate or activate
GET/POST /api/users ; GET/PATCH /api/users/:id ; POST /api/users/reset-password
GET/POST /api/submissions ; PATCH /api/submissions/:id
POST /api/submissions/:id/files ; GET /api/submissions/:id/files/:fileId
GET /api/core/bootstrap ; GET /api/core/dashboard ; GET /api/core/leaderboard
GET/POST /api/core/communications ; POST /api/core/communications/:id/respond
GET/POST /api/core/training ; GET/POST /api/core/reviews
GET /api/core/admin/health ; GET /api/core/admin/audit
GET/PATCH /api/core/admin/integrations ; POST /api/core/admin/integrations/:key/test
GET/PATCH /api/core/admin/settings

## RBAC
Admin: all records, users, audits, integration registry/diagnostics.
Programme Lead (service): all countries/BUs/Ambassadors and aggregate leaderboard.
BU Lead (manager): only assigned scope tuples country/business_unit/brand/store; '*' is wildcard.
Ambassador: own forms and responses; own ranking position within BU; not other peoples' personal records.

## Smoke-test sequence inside corporate GRID2 DEV
1. Run 001-005 migrations; confirm permissions, table list and indexes in PostgreSQL.
2. Deploy root Dockerfile; verify /health/live returns ok and /health/ready returns database connected.
3. Configure bootstrap credentials from Vault and confirm Admin account created.
4. Set S360_API_MODE=enabled; sign in as Admin and confirm demo credentials cannot sign in.
5. Create a Programme Lead, BU Lead with selected BU/countries, and three Ambassadors in different scopes.
6. Use each temporary password once, force change, log out, refresh, sign in again.
7. Create a Campaign for one BU, confirm only assigned Ambassadors receive it.
8. Ambassador responds; reload another browser; response and campaign participation count must persist,
   and BU Lead/Programme Lead dashboards must show scoped and programme-level totals respectively.
9. Repeat a thumbs-up/down broadcast reaction; verify one acknowledgement counted per Ambassador
   and reaction is updated rather than duplicated.
10. Submit every live form including photo/receipt evidence (<=5 MiB each);
    log out/sign back in, inspect reports and retrieve evidence bytes from PostgreSQL.
11. Verify inactive users and changed BU scopes cannot read previous-scope data;
    Admin can inspect audit history and runtime health.
12. Verify Gravity/Adjust/KB-dependent metrics say unavailable, not zero or fabricated values.
13. Run concurrency, validation and mobile regression tests.

## Known release gaps that still require review
- The actual deployed corporate codebase could not be compared: corporate GitHub connection returned 404.
- Live PostgreSQL integration tests and DB migration execution are not completed by this code update.
- Some legacy dashboard widgets and the old Knowledge Check demonstration remain in the large frontend;
  these require a final zero-fixture regression pass before broad user testing.
- Scoring-rule configuration is defined in database but not yet fully migrated from existing
  client-side target logic, so composite scores must not be treated as fully governed production KPIs.
- In-app image/receipt upload requires real browser and PostgreSQL integration validation.
- The initial forced-password-change flow uses browser prompts, not a polished full-page screen.
- S3 Knowledge Base runtime is intentionally disabled, pending integration.
- Admin can inspect/reconfigure pending connector registry settings and health; this does not
  activate or validate Gravity, Adjust or Knowledge integrations.
- No production backup/retention and concurrency/load benchmark has been established.

## Source and ownership
Source: personal GitHub krispradip/SHARELens main.
The owner manually merges verified application source into corporate
majidalfuttaim/customer-care/SHARE-Service360.
Do not modify corporate GitHub automatically.
