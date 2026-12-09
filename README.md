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
   ```

5. Start Next.js:

   ```bash
   npm run dev
   ```

`next dev` uses OpenNext's local Cloudflare bindings and the local D1 emulator; running it requires Cloudflare's `workerd` runtime to start on your machine. If Windows blocks `workerd`, use WSL or another supported environment for local D1 development. The old Windows Task Scheduler reminder job has been replaced by a Cloudflare Cron Worker.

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

4. Add Resend credentials to both Workers. `RESEND_FROM_EMAIL` must be a sender verified by Resend:

   ```bash
   npx wrangler secret put RESEND_API_KEY --name duty-track
   npx wrangler secret put RESEND_FROM_EMAIL --name duty-track
   npx wrangler secret put RESEND_API_KEY --name duty-track-reminders
   npx wrangler secret put RESEND_FROM_EMAIL --name duty-track-reminders
   ```

5. Deploy the app and scheduled reminder Worker:

   ```bash
   npm run deploy
   npm run deploy:reminders
   ```

The reminder Worker checks every minute, uses `REMINDER_TIMEZONE` (default `Asia/Kuala_Lumpur`) and the administrator-configured reminder time, and uses D1 delivery records plus Resend idempotency keys to avoid duplicate sends. Set the same `REMINDER_TIMEZONE` value on both Workers if changing the default.

To preview the scheduled Worker locally, run:

```bash
npx wrangler dev --config wrangler.reminders.jsonc --test-scheduled
```

For local scheduled delivery, add `RESEND_API_KEY` and `RESEND_FROM_EMAIL` to `.dev.vars` and trigger the schedule through Wrangler's local test endpoint. This sends real email. The manual test-email page remains disabled in production.

## Email test page

For local testing, set `RESEND_API_KEY`, `RESEND_TEST_RECIPIENT`, and optionally `RESEND_FROM_EMAIL` in `.env.local`. The recipient is fixed by server configuration. Open `/admin/user/resend` and click **Send one test email**. This sends immediately, does not create a duty, and is disabled in production.
