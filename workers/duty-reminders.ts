import { batch, createId, execute, query } from "../lib/d1";

type DutyRow = {
  id: string;
  date: string;
};

type StaffRow = {
  id: string;
  full_name: string;
  email: string;
};

type AssignmentRow = {
  schedule_id: string;
  staff_id: string;
};

type TaskRow = {
  schedule_id: string;
  task_name: string;
  description: string | null;
};

type ReminderSettingRow = {
  reminder_time: string;
};

type ReminderRecipient = {
  id: string;
  full_name: string;
  email: string;
};

type ReminderTask = {
  task_name: string;
  description: string | null;
};

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidSender(value: string) {
  if (emailPattern.test(value)) return true;
  const displayNameAddress = value.match(/^(.+?)\s*<([^<>]+)>$/);
  return Boolean(displayNameAddress?.[1].trim() && emailPattern.test(displayNameAddress[2]));
}

function getLocalDateTime(timezone: string, date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    minutesAfterMidnight: Number(values.hour) * 60 + Number(values.minute),
  };
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

function formatDutyDate(date: string, timezone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date(`${date}T12:00:00.000Z`));
}

function getReminderEmail(
  recipient: ReminderRecipient,
  dutyDate: string,
  tasks: ReminderTask[],
  assignedStaff: StaffRow[],
  timezone: string,
) {
  const formattedDate = formatDutyDate(dutyDate, timezone);
  const staffList = assignedStaff.length
    ? assignedStaff.map((staff) => `<li>${escapeHtml(staff.full_name)}</li>`).join("")
    : "<li>No staff are assigned.</li>";
  const textStaff = assignedStaff.length
    ? assignedStaff.map((staff) => `- ${staff.full_name}`).join("\n")
    : "- No staff are assigned.";
  const taskList = tasks.length
    ? tasks.map((task) =>
        `<li>${escapeHtml(task.task_name)}${task.description ? ` — ${escapeHtml(task.description)}` : ""}</li>`,
      ).join("")
    : "<li>No active cleaning tasks are assigned.</li>";
  const textTasks = tasks.length
    ? tasks.map((task) =>
        `- ${task.task_name}${task.description ? `: ${task.description}` : ""}`,
      ).join("\n")
    : "- No active cleaning tasks are assigned.";

  return {
    subject: `Cleaning duty reminder - ${dutyDate}`,
    html: `<p>Hi ${escapeHtml(recipient.full_name)},</p><p>This is a reminder that you are assigned to the cleaning duty today, ${escapeHtml(formattedDate)}.</p><p>Assigned staff:</p><ul>${staffList}</ul><p>Today's cleaning tasks:</p><ul>${taskList}</ul><p>Thank you,<br>Duty Track</p>`,
    text: `Hi ${recipient.full_name},\n\nThis is a reminder that you are assigned to the cleaning duty today, ${formattedDate}.\n\nAssigned staff:\n${textStaff}\n\nToday's cleaning tasks:\n${textTasks}\n\nThank you,\nDuty Track`,
  };
}

async function claimDelivery(db: D1Database, dutyId: string, staffId: string, dutyDate: string) {
  const results = await batch(db, [
    {
      sql: `INSERT INTO duty_reminder_deliveries
              (id, duty_id, staff_id, duty_date, status, attempt_count)
            VALUES (?, ?, ?, ?, 'pending', 0)
            ON CONFLICT (duty_id, staff_id) DO NOTHING`,
      values: [createId(), dutyId, staffId, dutyDate],
    },
    {
      sql: `UPDATE duty_reminder_deliveries
            SET status = 'sending',
                attempt_count = attempt_count + 1,
                last_error = NULL,
                updated_at = CURRENT_TIMESTAMP
            WHERE duty_id = ? AND staff_id = ?
              AND (
                status = 'pending'
                OR (status = 'failed' AND datetime(updated_at) < datetime('now', '-15 minutes'))
                OR (status = 'sending' AND datetime(updated_at) < datetime('now', '-15 minutes'))
              )`,
      values: [dutyId, staffId],
    },
  ]);
  return results[1]?.meta.changes === 1;
}

async function updateDelivery(
  db: D1Database,
  dutyId: string,
  staffId: string,
  status: "sent" | "failed",
  errorMessage: string | null = null,
) {
  await execute(
    db,
    `UPDATE duty_reminder_deliveries
     SET status = ?,
         sent_at = CASE WHEN ? = 'sent' THEN CURRENT_TIMESTAMP ELSE sent_at END,
         last_error = ?,
         updated_at = CURRENT_TIMESTAMP
     WHERE duty_id = ? AND staff_id = ?`,
    [status, status, errorMessage, dutyId, staffId],
  );
}

async function sendReminder(
  env: CloudflareEnv,
  recipient: ReminderRecipient,
  duty: DutyRow,
  tasks: ReminderTask[],
  assignedStaff: StaffRow[],
  timezone: string,
) {
  const message = getReminderEmail(recipient, duty.date, tasks, assignedStaff, timezone);
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
      "Idempotency-Key": `duty-reminder-${duty.id}-${recipient.id}-${duty.date}`,
    },
    body: JSON.stringify({
      from: env.RESEND_FROM_EMAIL,
      to: [recipient.email],
      ...message,
    }),
    signal: AbortSignal.timeout(15000),
  });

  const responseText = await response.text();
  let payload: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(responseText);
    if (typeof parsed === "object" && parsed !== null) {
      payload = parsed as Record<string, unknown>;
    }
  } catch {
    if (response.ok) return;
  }
  if (!response.ok) {
    const detail = typeof payload.message === "string" ? payload.message : `HTTP ${response.status}`;
    throw new Error(`Resend rejected the email: ${detail}`);
  }
}

export async function sendDueReminders(env: CloudflareEnv) {
  if (!env.DB) throw new Error("The Cloudflare D1 binding 'DB' is not configured.");
  const timezone = env.REMINDER_TIMEZONE || "Asia/Kuala_Lumpur";
  const dateTime = getLocalDateTime(timezone);
  const settings = await query<ReminderSettingRow>(
    env.DB,
    "SELECT substr(reminder_time, 1, 5) AS reminder_time FROM duty_reminder_settings WHERE id = 1",
  );
  const reminderTime = settings[0]?.reminder_time;
  if (!reminderTime || !/^([01]\d|2[0-3]):[0-5]\d$/.test(reminderTime)) {
    throw new Error("The daily reminder time is missing or invalid.");
  }
  const [hour, minute] = reminderTime.split(":").map(Number);
  if (dateTime.minutesAfterMidnight < hour * 60 + minute) return;

  if (!env.RESEND_API_KEY) throw new Error("RESEND_API_KEY is not configured.");
  if (!env.RESEND_FROM_EMAIL || !isValidSender(env.RESEND_FROM_EMAIL.trim())) {
    throw new Error("Set RESEND_FROM_EMAIL to a verified Resend sender address.");
  }

  const [dutyRows, staffRows, assignmentRows, taskRows] = await Promise.all([
    query<DutyRow>(
      env.DB,
      "SELECT id, duty_date AS date FROM duty_schedules WHERE duty_date = ? ORDER BY id",
      [dateTime.date],
    ),
    query<StaffRow>(
      env.DB,
      `SELECT profiles.id, profiles.full_name, profiles.email
       FROM profiles
       INNER JOIN roles ON roles.id = profiles.role_id
       WHERE LOWER(roles.role_name) = 'staff' AND profiles.is_active = 1`,
    ),
    query<AssignmentRow>(
      env.DB,
      `SELECT duty_assignments.schedule_id, duty_assignments.staff_id
       FROM duty_assignments
       INNER JOIN duty_schedules ON duty_schedules.id = duty_assignments.schedule_id
       WHERE duty_schedules.duty_date = ?
       ORDER BY duty_assignments.schedule_id, duty_assignments.id`,
      [dateTime.date],
    ),
    query<TaskRow>(
      env.DB,
      `SELECT schedule_tasks.schedule_id, cleaning_tasks.task_name, cleaning_tasks.description
       FROM schedule_tasks
       INNER JOIN duty_schedules ON duty_schedules.id = schedule_tasks.schedule_id
       INNER JOIN cleaning_tasks ON cleaning_tasks.id = schedule_tasks.task_id
       WHERE duty_schedules.duty_date = ? AND cleaning_tasks.is_active = 1
       ORDER BY schedule_tasks.schedule_id, cleaning_tasks.task_name`,
      [dateTime.date],
    ),
  ]);
  if (!dutyRows.length) return;

  const staffById = new Map(staffRows.map((staff) => [staff.id, staff]));
  const staffIdsByDuty = new Map<string, string[]>();
  for (const assignment of assignmentRows) {
    staffIdsByDuty.set(assignment.schedule_id, [
      ...(staffIdsByDuty.get(assignment.schedule_id) ?? []),
      assignment.staff_id,
    ]);
  }
  const tasksByDuty = new Map<string, ReminderTask[]>();
  for (const task of taskRows) {
    tasksByDuty.set(task.schedule_id, [
      ...(tasksByDuty.get(task.schedule_id) ?? []),
      task,
    ]);
  }

  for (const duty of dutyRows) {
    const staffIds = [...new Set(staffIdsByDuty.get(duty.id) ?? [])];
    const assignedStaff = staffIds
      .map((id) => staffById.get(id))
      .filter((staff): staff is StaffRow => Boolean(staff));
    const tasks = tasksByDuty.get(duty.id) ?? [];

    for (const staffId of staffIds) {
      const recipient = staffById.get(staffId);
      if (!recipient || !emailPattern.test(recipient.email)) {
        console.warn(`Skipped duty ${duty.id}, staff ${staffId}: no active staff account with a valid email.`);
        continue;
      }

      let claimed = false;
      try {
        claimed = await claimDelivery(env.DB, duty.id, staffId, duty.date);
        if (!claimed) continue;

        await sendReminder(env, recipient, duty, tasks, assignedStaff, timezone);
        await updateDelivery(env.DB, duty.id, staffId, "sent");
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : "Unknown email delivery error.";
        if (claimed) {
          try {
            await updateDelivery(
              env.DB,
              duty.id,
              staffId,
              "failed",
              errorMessage.slice(0, 2000),
            );
          } catch (updateError) {
            const updateMessage = updateError instanceof Error
              ? updateError.message
              : "Unknown delivery status error.";
            console.error(`Could not record failure for duty ${duty.id}, staff ${staffId}: ${updateMessage}`);
          }
        }
        console.error(`Reminder delivery failed for duty ${duty.id}, staff ${staffId}: ${errorMessage}`);
      }
    }
  }
}

const dutyReminderWorker = {
  async scheduled(_controller: ScheduledController, env: CloudflareEnv) {
    await sendDueReminders(env);
  },
};

export default dutyReminderWorker;
