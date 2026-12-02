# SHARE Service360 — consolidated corporate UAT handover

**Scope:** Application-only transfer from personal `krispradip/SHARELens` `main` into corporate `majidalfuttaim/customer-care/SHARE-Service360/`.

## Immutable corporate infrastructure

Do NOT replace or edit any of these:
- `charts/grid2-dev/grid/share-service360/` or Helm values
- `.github/workflows/dev-share-service360-cicd.yaml`, `static.yml`
- Kubernetes RBAC, ingress, PostgreSQL StatefulSet/storage, Vault paths, ECR/Argo CD configuration
- Corporate `.dockerignore`, which already excludes Git metadata and local environment files

**CI/CD caveat:** Pushing application files under `SHARE-Service360/**` to corporate `main` automatically builds a new ECR image and updates the image tag through Argo CD. Avoid piecemeal commits to corporate main.

## What to copy into SHARE-Service360/

From the personal GitHub snapshot, copy **complete files** (not snippets):
- Root: `Dockerfile`, `index.html`, `app.js`, `style.css`, `showcase.html`
- Entire directories: `pages/`, `services/`, `data/`, `styles/`
- Backend: `backend/server.js`, `backend/access.js`, `backend/core.js`, `backend/migrate.js`, `backend/package.json`
- SQL: `backend/sql/001_identity.sql` through `backend/sql/007_notification_reads.sql`
- Optional local-only helper and tests (not needed in Docker runtime): `backend/generate-admin-sql.js`, `backend/*.test.js`, `backend/uat.smoke.js`, `backend/uat.browser.js`

The root Dockerfile preserves Debian CA certificates, Node 22, the nonroot user, port 8080 and the existing server startup. The **only necessary COPY addition relative to the supplied corporate file** is `backend/core.js` beside `server.js`, `access.js`, and `migrate.js`.

Do not put application files directly at corporate repository root.

## First deployment and first Admin

1. Commit the complete application transfer **as one corporate update**, or use a review branch/PR until approved. A merge to `main` runs the existing deployment workflow.
2. Backend detects corporate API mode automatically when `NODE_ENV=production` and the existing Vault-injected `DATABASE_URL` is present. No extra Helm env key is required.
3. On application startup, the app runs all versioned, additive SQL migrations `001–007` against the **existing PostgreSQL database** using `DATABASE_URL`; database account must have schema DDL permissions. Do not drop or reinitialize the PostgreSQL StatefulSet. No browser-demo data is migrated.
4. Check `GET /health/ready`; it should return database connected. If migrations fail, inspect deployment logs. Do not invite testers yet.
5. To bootstrap the **first and only initial Admin** without changing Vault: on a trusted computer with Node 22 and dependencies installed (`cd backend && npm install`), run `node generate-admin-sql.js uat-admin`. Store the randomly generated password in the approved password manager. In the *existing corporate pgAdmin Query Tool* connected to `share_service360`, execute the generated one-time INSERT. The INSERT does nothing if any Admin already exists. Do not commit that SQL or temporary password.
6. Open `https://share-service360.dev.grid2.maf.ae/` behind existing corporate network controls and sign in as Admin. Initial SQL bootstrap account requires changing its temporary password. Thereafter, Admin creates Programme Leads and BU Leads in **Users & Access**, and Admin / Programme Leads create Ambassadors in **Ambassador Management**.
7. Each created user has a temporary password that requires change on first login. Ambassadors have an independent SHARE Ambassador ID; employer staff ID is optional. Scope permissions are enforced by the backend, not by browser selections.
8. Invite UAT participants **only after** role/permission and write/read smoke checks pass in corporate DEV.

## Leaderboard on every home

The home page includes the engagement leaderboard for Admin, Programme Lead, BU Lead and Ambassador.
- Admin and Programme Lead: entire programme.
- BU Lead: only assigned country/BU/brand/store scopes.
- Ambassador: all active peers sharing **both their assigned country and business unit**. Peer identifiers are masked; the signed-in Ambassador sees their own rank.
- Ranking counts completed, nonrejected form submissions and unique communication responses. It does not claim to be an acquisition or weighted performance metric. Communications responses are not counted twice.

## Data contract and boundaries

PostgreSQL is the only durable source of truth for application records. Browser demo data is **not** migrated or seeded. Production UI requires authenticated API mode.

Supported core flows: user creation/edit/reset/deactivation, first-login changes, assigned audience campaigns/broadcasts, acknowledgements/reactions, native form submissions, evidence records, training events, authorized management read models, administrative settings, audit, leaderboard, and database-backed notification read state.

**External integrations not connected in this release:** Gravity sales, Adjust acquisition/QR, Mitti live completion/knowledge checks, knowledge S3 and CRM/OneView/email delivery. Show unavailable/pending where source data cannot be verified. Manual Transaction requests are saved to PostgreSQL and tracked in a routing queue; configuring an email address does **not** send mail.

## Validation and limitations

The personal repository has a separate `SHARE Service360 - UAT source checks` GitHub Actions workflow that runs Node 22 syntax checks, backend unit tests, an isolated PostgreSQL 16 end-to-end API smoke test and a build of the same Dockerfile/context as corporate. Browser smoke testing additionally exercises the real login, Admin user creation and role-specific home leaderboard.

This is **not a corporate EKS/SMTP/CRM/Mitti integration test**. Corporate database privileges, certificate behavior and Argo CD deployment must be checked in DEV. Do not claim integrations are operational until their adapters and external credentials are provisioned and independently tested.

## Suggested first corporate acceptance checks

1. Database readiness; `s360_schema_migrations` has `001–007`; no old browser records imported.
2. Bootstrap Admin logs in, changes temporary password.
3. Admin creates one Programme Lead, two BU Leads in different countries/BUs, and Ambassadors in each scope.
4. Role-limited visibility and forbidden access (including unauthorized API requests).
5. Every native form: submit, upload evidence, reload on another browser, review and report without changing the submitted identity or location.
6. Campaign and broadcast publication, targeting, responses, persisted notification reads and KPI refresh.
7. Home leaderboard for every role, especially Ambassador BU+country separation.
8. Service Pulse, training, feedback, SHARE Wall, Manual Transaction queue and audit data stay consistent after refresh.
9. Confirm unavailable external metrics are clearly labeled and no fake CRM/OneView references appear.
10. Verify UAT sessions and password reset/deactivation revoke the intended sessions.

## Unified Admin integration configuration (migration 008)

The Admin **Integrations & Health** page now supports a common typed configuration editor:
- SAP CPI → C4C for Manual Transactions (HTTPS CPI base URL, path, method, auth type, C4C target, timeout, fallback destination/queue switch).
- HTTP APIs: Gravity, Adjust, Mitti/SafetyCulture, OneView, Genesys, Infobip and knowledge checks.
- S3 knowledge: bucket, prefix, region and access mode.
- File/Excel workflows: Alida feedback, SHARE Wall, in-store training and Service Pass source locations.
- Email fallback: recipient/sender alias and approved delivery-service description.

**Secrets:** Enter a **Vault reference**, e.g. `secret/data/approved/path#CLIENT_SECRET`, not credential values. PostgreSQL stores non-secret configuration only. No browser-visible secret is returned.

**Important:** The editor does not implement outbound CPI/C4C calls, SMTP/email dispatch or a fully authenticated connector. The “test” action deliberately reports `adapter_not_connected` rather than fabricating a pass. An allowlisted integration adapter and approved secrets resolution are required to activate each integration. A fallback request stays queued and visible until delivery actually succeeds. No EKS/Helm/Vault changes are included in this code update.

**Update scope:** Include `backend/sql/008_integration_catalogue.sql` in the complete corporate transfer, alongside the updated `backend/core.js`, `pages/adminOpsPage.js` and `app.js`.
