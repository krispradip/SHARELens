# SHARE Service360 — v0.14.6 UAT, onboarding and notification setup

## UAT QUICK DEPLOY — No password-specific configuration needed

The UAT password handover works automatically when no email provider is configured. Do **not** set `S360_UAT_SHOW_TEMP_PASSWORD` or `S360_UAT_CREDENTIAL_KEY`: neither is required by the current application. Ignore any older guidance below mentioning those two variables.

Forgot Password creates a pending recovery request without disabling the original password. On Programme Lead/Admin **Reveal Once**, the backend automatically generates a temporary password, activates it, revokes prior sessions and displays it just once. Newly created Ambassador passwords are likewise displayed once. When Graph/Power Automate email is configured, email delivery takes over.

Existing UAT records and logins remain in place. New accounts have short sequential `SA-000001`-style IDs.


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
