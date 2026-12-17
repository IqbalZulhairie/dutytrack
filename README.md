# Duty Track

Duty Track is a cleaning-duty dashboard for office teams. Administrators manage staff, cleaning tasks, schedules, checklist progress, and the daily reminder time. App data and email-delivery records are stored in Cloudflare D1.

## Local development

1. Install dependencies and generate Cloudflare types:

   ```bash
   npm install
   npm run cf-typegen
   ```

2. Create the local D1 tables:

   ```bash
   npm run d1:apply:local
   ```

3. If you have existing local MySQL data, apply these MySQL migrations in order: `migrate-profiles-auth.sql`, `migrate-duty-tasks.sql`, `migrate-normalized-duties.sql`, `migrate-schedule-task-status.sql`, `migrate-duty-reminders.sql`, then `migrate-duty-reminder-deliveries.sql`. Export and import the data once:

   ```powershell
   node .\scripts\export-mysql-to-d1.mjs
   npx wrangler d1 execute duty-track --local --file=database/d1-import.sql
   ```

   The export contains staff personal data and password hashes. It is git-ignored; do not commit or share it. The exporter only reads MySQL and does not change the source database.
   Existing login sessions are not migrated; users must sign in again after the import.

4. Copy `.dev.vars.example` to `.dev.vars`:

   ```env
   NEXTJS_ENV=development
   GOOGLE_CLIENT_ID=your-google-oauth-client-id
   GOOGLE_CLIENT_SECRET=your-google-oauth-client-secret
   GOOGLE_REDIRECT_URI=http://localhost:3000/api/auth/google/callback
   ```

   To enable Google sign-in, create a Google OAuth client for a web application and add the configured redirect URI to its authorized redirect URIs. Set the three values above for local development. Google sign-in only works for an active profile already registered by an administrator.

5. Start Next.js:

   ```bash
   npm run dev
   ```

`next dev` uses OpenNext's local Cloudflare bindings and the local D1 emulator; running it requires Cloudflare's `workerd` runtime to start on your machine. If Windows blocks `workerd`, use WSL or another supported environment for local D1 development. The old Windows Task Scheduler reminder job has been replaced by a Cloudflare Cron Worker.

Staff registration sends a verification email through the Cloudflare Email Service binding. Set `VERIFICATION_FROM_EMAIL` in `.dev.vars` to a sender address onboarded with Cloudflare Email Service. `APP_URL` is set to `http://localhost:3000` in `.dev.vars.example`; the email binding may deliver real email when its `remote` option is enabled.

On registration, Duty Track also adds the staff address to Cloudflare Email Routing's destination addresses through the Cloudflare API. Set `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` in `.dev.vars`; the token needs the account-level `Email Routing Addresses Read` and `Email Routing Addresses Write` permissions. Cloudflare sends a separate destination-verification email. The staff member must verify it before the admin submits the registration form again.

For an existing local D1 database, apply the one-time email-verification migration:

```bash
npx wrangler d1 execute duty-track --local --file=database/migrate-email-verification.sql
```

## Cloudflare deployment

1. Authenticate Wrangler:

   ```bash
   npx wrangler login
   ```

2. Create the D1 database:

   ```bash
   npx wrangler d1 create duty-track
   ```

   Copy the returned database ID into both `wrangler.jsonc` and `wrangler.reminders.jsonc`, replacing the local placeholder. Both Workers must use the same D1 database.

3. Apply the schema and import existing data once:

   ```bash
   npm run d1:apply:remote
   node .\scripts\export-mysql-to-d1.mjs
   npx wrangler d1 execute duty-track --remote --file=database/d1-import.sql
   ```

4. Onboard your sender domain in Cloudflare Email Service, then configure the sender address for the reminder Worker:

   ```bash
   npx wrangler secret put REMINDER_FROM_EMAIL --name duty-track-reminders
   ```

5. Configure Google OAuth for the app. Add `https://dutytrack.my/api/auth/google/callback` as an authorized redirect URI in the Google OAuth client, then set the app's credentials and callback URL:

   ```bash
   npx wrangler secret put GOOGLE_CLIENT_ID --name duty-track
   npx wrangler secret put GOOGLE_CLIENT_SECRET --name duty-track
   npx wrangler secret put GOOGLE_REDIRECT_URI --name duty-track
   ```

6. Configure a sender address onboarded with Cloudflare Email Service for staff verification emails:

   ```bash
   npx wrangler secret put VERIFICATION_FROM_EMAIL --name duty-track
   ```

   `APP_URL` is configured as `https://dutytrack.my` in `wrangler.jsonc`. Staff accounts remain unable to sign in until they verify the email link.

7. Create a Cloudflare API token scoped to the `duty-track` account with `Email Routing Addresses Read` and `Email Routing Addresses Write` permissions, then configure the token and account ID as Worker secrets:

   ```bash
   npx wrangler secret put CLOUDFLARE_ACCOUNT_ID --name duty-track
   npx wrangler secret put CLOUDFLARE_API_TOKEN --name duty-track
   ```

   The account ID is available in the Cloudflare dashboard. Cloudflare sends a separate verification email for each new destination address; staff must verify it before the admin submits registration again.

8. For an existing D1 database, apply the one-time email-verification migration (skip this for a new database initialized from the updated schema):

   ```bash
   npx wrangler d1 execute duty-track --remote --file=database/migrate-email-verification.sql
   ```

9. Deploy the app and scheduled reminder Worker:

   ```bash
   npm run deploy
   npm run deploy:reminders
   ```

The reminder Worker checks every minute, uses `REMINDER_TIMEZONE` (default `Asia/Kuala_Lumpur`) and the administrator-configured reminder time, and sends through the Cloudflare Email Service `EMAIL` binding. D1 delivery records prevent duplicate sends when a delivery has already been recorded. Set the same `REMINDER_TIMEZONE` value on both Workers if changing the default.

To preview the scheduled Worker locally, run:

```bash
npx wrangler dev --config wrangler.reminders.jsonc --test-scheduled
```

For local scheduled testing, add `REMINDER_FROM_EMAIL` to `.dev.vars` and trigger the schedule through Wrangler's local test endpoint. By default, Wrangler simulates email delivery locally without sending real email. To send real email during local testing, configure the `EMAIL` binding with `"remote": true` in `wrangler.reminders.jsonc`; this sends real messages to real recipients.

## Email test page

The local-only `/admin/resend` test page still uses Resend; it does not test the scheduled reminder Worker's Cloudflare Email Service binding. For local testing of that page, set `RESEND_API_KEY`, `RESEND_TEST_RECIPIENT`, and optionally `RESEND_FROM_EMAIL` in `.env.local`. The recipient is fixed by server configuration. This sends immediately, does not create a duty, and is disabled in production.
