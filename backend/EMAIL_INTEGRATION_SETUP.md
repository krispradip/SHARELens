# SHARE Service360 — v0.14.6 UAT, onboarding and notification setup

## Temporary UAT-only one-time credential handover (before corporate email setup)

If the Graph/Power Automate mail integration is not configured yet, set the following backend-only environment variable through EKS/Vault configuration:

```
S360_UAT_SHOW_TEMP_PASSWORD=true
```

When this flag is enabled AND `emailReady()` is false, a Programme Lead or Admin performing authorised Ambassador account creation/reset can see the randomly generated temporary password **once** immediately after successful creation or reset. A single onboarding shows one record, and bulk onboarding shows the generated IDs/passwords for each successfully created row. The UI provides Copy Credentials and Close & Clear; the display also clears automatically after two minutes. Do not share generated passwords in insecure channels.

No plaintext temporary password is saved to PostgreSQL. The only persisted password value remains the Argon2id hash. This is an **explicit UAT-only exception**: API responses temporarily include the plaintext password for the privileged initiating user, so avoid exposing HTTP logs, tracing, proxy captures, browser console logs, and shared screenshots. Existing passwords cannot be retrieved; reset generates a new password.

After mail is configured, remove `S360_UAT_SHOW_TEMP_PASSWORD` (or set it to `false`) and verify credential exposure no longer occurs. The code also suppresses exposure whenever an email provider is fully configured.


Base: validated v0.14.5 personal main. This release implements Programme Lead-managed single and bulk Ambassador creation, offboarding, mandatory email, Employment Type (MAF/Tenant), generated S360 login credentials, email-based password reset, and actual assessed Service Pulse store/location.

## Data migration
Apply backend/sql/1001_uat_onboarding_email.sql AFTER all preceding migrations (backend/migrate.js orders by numeric prefix). Non-destructive: historical Ambassadors remain; new Ambassador creation requires a valid email. The permanent S360 Ambassador login ID remains distinct from the optional SHARE membership ID.

## Mail delivery: prefer Microsoft Graph for corporate EKS

Set these environment variables in the backend deployment via Vault/injected EKS secrets (never in the UI, GitHub, ZIP, or Power Automate run history):

```
MAIL_PROVIDER=graph
S360_MAIL_FROM=ssd@maf.ae
S360_PUBLIC_URL=https://share-service360.dev.grid2.maf.ae/
AZURE_TENANT_ID=<corporate Entra tenant ID>
AZURE_CLIENT_ID=<approved app registration client ID>
AZURE_CLIENT_SECRET=<approved app credential from Vault>
```

MAF Microsoft 365/Exchange team:
1. Confirm that ssd@maf.ae is an Exchange mailbox/shared mailbox that can send externally to both corporate and personal addresses.
2. Grant the service principal Microsoft Graph Mail.Send application permission; configure Exchange Online application RBAC restricting it to the intended sender mailbox, and obtain consent.
3. Confirm EKS egress can reach login.microsoftonline.com and graph.microsoft.com.
4. Verify that an onboarding email is accepted and actually delivered to a controlled internal address and a permitted external address.
5. Verify that an email reset link expires after 30 minutes and that first-login temporary passwords expire after seven days.

Graph returns HTTP 202 when it accepts the send request; this does NOT prove the message reached the recipient.

## Alternative: Power Automate (requires workflow setup)

```
MAIL_PROVIDER=powerautomate
S360_MAIL_FROM=ssd@maf.ae
S360_MAIL_FLOW_URL=<secret signed HTTPS trigger URL>
S360_MAIL_FLOW_SECRET=<shared secret stored in Vault>
S360_PUBLIC_URL=https://share-service360.dev.grid2.maf.ae/
```

Build a cloud flow with an HTTPS request trigger consuming `from`, `to`, `subject`, `html`. The flow MUST validate the `x-s360-secret` header and only allow the approved sender. Use "Send an email from a shared mailbox (V2)" with the authorised mailbox connection. Ensure secure inputs/outputs for the trigger and mail action so temporary passwords do not appear in flow run history. Protect the trigger URL, restrict access, and validate production permissions. Prefer tenant-authenticated triggers with Entra bearer tokens when available, and extend the backend adapter accordingly; the supplied shared-secret mode is not equivalent to OAuth. Power Automate may require a premium license for HTTP triggers.

## Account flows
- Programme Lead creates one Ambassador, or validates/upload up to 100 records from a CSV/XLSX template.
- MAF requires one of the specified BU dropdown values, employer is MAF; Tenant has no BU selection (stored internally as Tenant for legacy scope compatibility), and a company name is mandatory.
- Server generates a random permanent `S360-...` login ID and a secure temporary password and submits mail from ssd@maf.ae. The backend does not return password text to browsers.
- A failed email is reported separately from account creation; use a generated-password reset to reissue credentials.
- Programme Lead offboards immediately by disabling the account and revoking sessions. Prior programme records remain.
- Login page accepts email or S360 login for the forgot-password action; successful recovery requires a one-time 30-minute link and creates a new password.
- Legacy Admin nomination/approval POST routes respond 410 (retired); historical requests remain viewable.
- For historical accounts without an email, Programme Lead should update email and employment type prior to using automated recovery.

## Required smoke tests before rollout
1. New MAF Ambassador, correct BU, email sent, first-login password change.
2. New Tenant Ambassador, no BU dropdown, company name required, email sent.
3. CSV and XLSX import dropdown values, 1-100 rows, duplicate email rejection and error row numbers.
4. Programme Lead offboarding revokes sessions, preserves scores, and BU Lead cannot create/deactivate accounts.
5. Forgot-password email with correct/unknown ID, expired/used token, reset session invalidation.
6. Programme Lead and BU Lead email-based recovery, and Admin exception reset.
7. Service Pulse assessed store and location independent of Ambassador profile, visible in lead reporting.
8. Verify no email credentials or temporary passwords appear in logs, database plain text, API responses or browser state.
9. Visual checks for desktop/mobile onboarding, upload and reset forms.
