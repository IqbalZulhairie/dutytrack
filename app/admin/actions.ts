"use server";

import { requireAdmin } from "@/lib/auth";
import {
  batch,
  execute,
  getDb,
  isValidId,
  query,
  type SqlStatement,
  type SqlValue,
} from "@/lib/db";
import { getDutyDates, getOneYearLater } from "@/lib/duty-schedule";
import { prepareEmailVerification } from "@/lib/email-verification";
import { dutyScheduleStatusStatement } from "@/lib/duty-schedule-status";
import type { CleaningTask, Staff, Store } from "@/lib/types";

type StaffRow = {
  id: number | string;
  full_name: string;
  staff_id: string | null;
  email: string;
  is_active: number | boolean;
  is_available: number | boolean;
};

type TaskRow = {
  id: number | string;
  task_name: string;
  description: string | null;
  is_active: number | boolean;
};

type DutyRow = {
  id: number | string;
  date: string;
};

type DutyAssignmentRow = {
  schedule_id: number | string;
  staff_id: number | string;
};

type ScheduleTaskRow = {
  schedule_id: number | string;
  task_id: number | string;
  status: "Pending" | "Completed";
};

type ReminderSettingRow = {
  reminder_time: string;
};

function mapStaff(row: StaffRow): Staff {
  return {
    id: String(row.id),
    name: row.full_name,
    email: row.email,
    staffId: row.staff_id ?? undefined,
    active: Boolean(row.is_active),
    available: Boolean(row.is_available),
  };
}

function mapTask(row: TaskRow): CleaningTask {
  return {
    id: String(row.id),
    label: row.task_name,
    description: row.description ?? "",
    active: Boolean(row.is_active),
  };
}

function isValidDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function readDutyId(value: unknown): string {
  const id = typeof value === "number" ? String(value) : value;
  if (!isValidId(id)) throw new Error("Invalid duty ID.");
  return String(id);
}

function readTaskId(value: unknown): string {
  const id = typeof value === "number" ? String(value) : value;
  if (!isValidId(id)) throw new Error("Invalid cleaning task ID.");
  return String(id);
}

function readProfileId(value: unknown) {
  if (!isValidId(value)) throw new Error("Invalid staff ID.");
  return typeof value === "number" ? String(value) : value;
}

function insertStatements(
  table: string,
  columns: string[],
  rows: SqlValue[][],
): SqlStatement[] {
  const chunkSize = 50;
  const statements: SqlStatement[] = [];
  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    const chunk = rows.slice(offset, offset + chunkSize);
    statements.push({
      sql: `INSERT INTO ${table} (${columns.join(", ")}) VALUES ${chunk
        .map(() => `(${columns.map(() => "?").join(", ")})`)
        .join(", ")}`,
      values: chunk.flat(),
    });
  }
  return statements;
}

function removeScheduleStatements(scheduleId: string): SqlStatement[] {
  return [
    { sql: "DELETE FROM duty_assignments WHERE schedule_id = ?", values: [scheduleId] },
    { sql: "DELETE FROM schedule_tasks WHERE schedule_id = ?", values: [scheduleId] },
    { sql: "DELETE FROM duty_schedules WHERE id = ?", values: [scheduleId] },
  ];
}

function deleteInStatements(table: string, column: string, ids: string[]): SqlStatement[] {
  const chunkSize = 50;
  const statements: SqlStatement[] = [];
  for (let offset = 0; offset < ids.length; offset += chunkSize) {
    const chunk = ids.slice(offset, offset + chunkSize);
    statements.push({
      sql: `DELETE FROM ${table} WHERE ${column} IN (${chunk.map(() => "?").join(", ")})`,
      values: chunk,
    });
  }
  return statements;
}

export async function getDashboardData(): Promise<Store> {
  await requireAdmin();
  const db = await getDb();
  const [staffRows, taskRows, dutyRows, assignmentRows, scheduleTaskRows, reminderRows] = await Promise.all([
    query<StaffRow>(
      db,
      `SELECT profiles.id, profiles.full_name, profiles.staff_id, profiles.email, profiles.is_active, profiles.is_available
       FROM profiles
       INNER JOIN roles ON roles.id = profiles.role_id
       WHERE LOWER(roles.role_name) = 'staff'
       ORDER BY profiles.full_name`,
    ),
    query<TaskRow>(
      db,
      "SELECT id, task_name, description, is_active FROM cleaning_tasks ORDER BY task_name",
    ),
    query<DutyRow>(
      db,
      "SELECT id, duty_date AS date FROM duty_schedules ORDER BY duty_date, id",
    ),
    query<DutyAssignmentRow>(
      db,
      `SELECT duty_assignments.schedule_id, duty_assignments.staff_id
       FROM duty_assignments
       INNER JOIN duty_schedules ON duty_schedules.id = duty_assignments.schedule_id
       ORDER BY duty_assignments.schedule_id, duty_assignments.id`,
    ),
    query<ScheduleTaskRow>(
      db,
      `SELECT schedule_tasks.schedule_id, schedule_tasks.task_id, schedule_tasks.status
       FROM schedule_tasks
       INNER JOIN duty_schedules ON duty_schedules.id = schedule_tasks.schedule_id
       ORDER BY schedule_tasks.schedule_id, schedule_tasks.id`,
    ),
    query<ReminderSettingRow>(
      db,
      "SELECT substr(reminder_time, 1, 5) AS reminder_time FROM duty_reminder_settings WHERE id = 1",
    ),
  ]);

  const reminderTime = reminderRows[0]?.reminder_time;
  if (!reminderTime || !/^([01]\d|2[0-3]):[0-5]\d$/.test(reminderTime)) {
    throw new Error("The daily reminder time is missing or invalid.");
  }

  const staffIdsByDuty = new Map<string, string[]>();
  for (const row of assignmentRows) {
    const scheduleId = String(row.schedule_id);
    staffIdsByDuty.set(scheduleId, [
      ...(staffIdsByDuty.get(scheduleId) ?? []),
      String(row.staff_id),
    ]);
  }
  const tasksByDuty = new Map<string, ScheduleTaskRow[]>();
  for (const row of scheduleTaskRows) {
    const scheduleId = String(row.schedule_id);
    tasksByDuty.set(scheduleId, [
      ...(tasksByDuty.get(scheduleId) ?? []),
      row,
    ]);
  }
  return {
    staff: staffRows.map(mapStaff),
    tasks: taskRows.map(mapTask),
    duties: dutyRows.map((row) => {
      const dutyId = String(row.id);
      const tasks = tasksByDuty.get(dutyId) ?? [];
      return {
        id: dutyId,
        date: row.date,
        staffIds: staffIdsByDuty.get(dutyId) ?? [],
        taskIds: tasks.map((task) => String(task.task_id)),
        completedTaskIds: tasks
          .filter((task) => task.status === "Completed")
          .map((task) => String(task.task_id)),
      };
    }),
    reminderTime,
  };
}

export async function saveReminderTime(reminderTime: string) {
  await requireAdmin();
  if (typeof reminderTime !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(reminderTime)) {
    throw new Error("Choose a valid reminder time.");
  }

  const db = await getDb();
  await execute(
    db,
    "UPDATE duty_reminder_settings SET reminder_time = ? WHERE id = 1",
    [`${reminderTime}:00`],
  );
  const rows = await query<ReminderSettingRow>(
    db,
    "SELECT substr(reminder_time, 1, 5) AS reminder_time FROM duty_reminder_settings WHERE id = 1",
  );
  if (!rows[0]) throw new Error("The reminder settings have not been initialized.");
  return rows[0].reminder_time;
}

export async function saveCleaningTask(input: {
  id?: string;
  label: string;
  description: string;
}): Promise<CleaningTask> {
  await requireAdmin();
  if (!input || typeof input !== "object") throw new Error("Invalid cleaning task.");
  if (input.id !== undefined) readTaskId(input.id);
  if (typeof input.label !== "string" || typeof input.description !== "string") {
    throw new Error("Enter a task name and description.");
  }
  const label = input.label.trim();
  const description = input.description.trim();
  if (!label || label.length > 120) throw new Error("Enter a task name between 1 and 120 characters.");
  if (description.length > 500) throw new Error("Description must be 500 characters or fewer.");

  const db = await getDb();
  if (input.id) {
    const id = readTaskId(input.id);
    await execute(
      db,
      "UPDATE cleaning_tasks SET task_name = ?, description = ? WHERE id = ?",
      [label, description || null, id],
    );
    const rows = await query<TaskRow>(
      db,
      "SELECT id, task_name, description, is_active FROM cleaning_tasks WHERE id = ? LIMIT 1",
      [id],
    );
    if (!rows[0]) throw new Error("The cleaning task no longer exists.");
    return mapTask(rows[0]);
  }

  const insertedRows = await query<{ id: number }>(
    db,
    "INSERT INTO cleaning_tasks (task_name, description, is_active) VALUES (?, ?, 1) RETURNING id",
    [label, description || null],
  );
  if (!insertedRows[0]) throw new Error("The cleaning task could not be created.");
  const id = String(insertedRows[0].id);
  return { id, label, description, active: true };
}

export async function toggleCleaningTask(taskId: string): Promise<boolean> {
  await requireAdmin();
  const id = readTaskId(taskId);
  const db = await getDb();
  const rows = await query<TaskRow>(
    db,
    `UPDATE cleaning_tasks
     SET is_active = CASE WHEN is_active = 1 THEN 0 ELSE 1 END
     WHERE id = ?
     RETURNING id, task_name, description, is_active`,
    [id],
  );
  if (!rows[0]) throw new Error("The cleaning task no longer exists.");
  return Boolean(rows[0].is_active);
}

export async function updateStaffDetails(input: {
  id: string;
  name: string;
  email: string;
}) {
  await requireAdmin();
  if (!input || typeof input !== "object") throw new Error("Invalid staff details.");
  readProfileId(input.id);
  if (typeof input.name !== "string" || typeof input.email !== "string") {
    throw new Error("Enter a name and email address.");
  }
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  if (!name || name.length > 100) throw new Error("Enter a name between 1 and 100 characters.");
  if (email.length > 25 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Enter a valid email address.");
  }

  const db = await getDb();
  const currentRows = await query<{ email: string; email_verified: number | boolean }>(
    db,
    `SELECT profiles.email, profiles.email_verified
     FROM profiles
     INNER JOIN roles ON roles.id = profiles.role_id
     WHERE profiles.id = ? AND LOWER(roles.role_name) = 'staff'
     LIMIT 1`,
    [input.id],
  );
  const current = currentRows[0];
  if (!current) throw new Error("The staff account no longer exists.");

  const needsVerification = current.email.toLowerCase() !== email || !Boolean(current.email_verified);
  const verification = needsVerification
    ? await prepareEmailVerification(name, email)
    : null;

  if (verification) {
    await batch(db, [
      {
        sql: `UPDATE profiles
              SET full_name = ?, email = ?, email_verified = 0
              WHERE id = ? AND role_id = (
                SELECT id FROM roles WHERE LOWER(role_name) = 'staff' LIMIT 1
              )`,
        values: [name, email, input.id],
      },
      {
        sql: "DELETE FROM email_verification_tokens WHERE user_id = ?",
        values: [input.id],
      },
      {
        sql: "DELETE FROM sessions WHERE user_id = ?",
        values: [input.id],
      },
      {
        sql: "INSERT INTO email_verification_tokens (user_id, token_hash) VALUES (?, ?)",
        values: [input.id, verification.tokenHash],
      },
    ]);
    try {
      await verification.send();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Email delivery failed.";
      throw new Error(`Staff details were saved, but the verification email could not be sent. Save again to retry: ${message}`);
    }
  } else {
    await execute(
      db,
      `UPDATE profiles
       SET full_name = ?, email = ?
       WHERE id = ? AND role_id = (
         SELECT id FROM roles WHERE LOWER(role_name) = 'staff' LIMIT 1
       )`,
      [name, email, input.id],
    );
  }

  const rows = await query<StaffRow>(
    db,
    `SELECT profiles.id, profiles.full_name, profiles.staff_id, profiles.email, profiles.is_active, profiles.is_available
     FROM profiles
     INNER JOIN roles ON roles.id = profiles.role_id
     WHERE profiles.id = ? AND LOWER(roles.role_name) = 'staff'
     LIMIT 1`,
    [input.id],
  );
  if (!rows[0]) throw new Error("The staff account no longer exists.");
  return { staff: mapStaff(rows[0]), verificationEmailSent: Boolean(verification) };
}

export async function toggleStaffStatus(input: {
  id: string;
  active: boolean;
  today: string;
}) {
  await requireAdmin();
  if (!input || typeof input !== "object") throw new Error("Invalid staff status update.");
  readProfileId(input.id);
  if (typeof input.active !== "boolean" || typeof input.today !== "string" || !isValidDate(input.today)) {
    throw new Error("Invalid staff status update.");
  }

  const db = await getDb();
  const staffRows = await query<{ id: string }>(
    db,
    `SELECT profiles.id
     FROM profiles
     INNER JOIN roles ON roles.id = profiles.role_id
     WHERE profiles.id = ? AND LOWER(roles.role_name) = 'staff'
     LIMIT 1`,
    [input.id],
  );
  if (!staffRows[0]) throw new Error("The staff account no longer exists.");

  const updateStaff: SqlStatement = {
    sql: "UPDATE profiles SET is_active = ? WHERE id = ?",
    values: [input.active ? 1 : 0, input.id],
  };
  if (input.active) {
    await batch(db, [updateStaff]);
    return;
  }

  const assignments = await query<DutyAssignmentRow>(
    db,
    `SELECT duty_assignments.schedule_id, duty_assignments.staff_id
     FROM duty_assignments
     INNER JOIN duty_schedules ON duty_schedules.id = duty_assignments.schedule_id
     WHERE duty_schedules.duty_date >= ?`,
    [input.today],
  );
  const staffBySchedule = new Map<string, string[]>();
  for (const assignment of assignments) {
    const scheduleId = String(assignment.schedule_id);
    staffBySchedule.set(scheduleId, [
      ...(staffBySchedule.get(scheduleId) ?? []),
      String(assignment.staff_id),
    ]);
  }
  const removeScheduleIds: string[] = [];
  const removeAssignmentIds: string[] = [];
  for (const [scheduleId, staffIds] of staffBySchedule) {
    if (!staffIds.includes(input.id)) continue;
    if (staffIds.length <= 2) removeScheduleIds.push(scheduleId);
    else removeAssignmentIds.push(scheduleId);
  }

  await batch(db, [
    updateStaff,
    ...deleteInStatements("schedule_tasks", "schedule_id", removeScheduleIds),
    ...deleteInStatements("duty_assignments", "schedule_id", removeScheduleIds),
    ...deleteInStatements("duty_schedules", "id", removeScheduleIds),
    ...removeAssignmentIds.map((scheduleId) => ({
      sql: "DELETE FROM duty_assignments WHERE staff_id = ? AND schedule_id = ?",
      values: [input.id, scheduleId],
    })),
  ]);
}

export async function toggleStaffAvailability(input: {
  id: string;
  available: boolean;
}) {
  await requireAdmin();
  if (!input || typeof input !== "object") {
    throw new Error("Invalid staff availability update.");
  }
  readProfileId(input.id);
  if (typeof input.available !== "boolean") {
    throw new Error("Invalid staff availability update.");
  }

  const db = await getDb();
  const rows = await query<{ id: number | string }>(
    db,
    `UPDATE profiles
     SET is_available = ?
     WHERE id = ? AND role_id = (
       SELECT id FROM roles WHERE LOWER(role_name) = 'staff' LIMIT 1
     )
     RETURNING id`,
    [input.available ? 1 : 0, input.id],
  );
  if (!rows[0]) throw new Error("The staff account no longer exists.");
  return input.available;
}

export async function saveDuty(input: {
  id?: string;
  startDate: string;
  endDate: string;
  repeatWeekly: boolean;
  repeatDays: number[];
  staffIds: string[];
  taskIds: string[];
}) {
  await requireAdmin();
  if (
    !input ||
    typeof input.startDate !== "string" ||
    typeof input.endDate !== "string" ||
    !isValidDate(input.startDate) ||
    !isValidDate(input.endDate) ||
    input.endDate < input.startDate
  ) {
    throw new Error("Choose a valid start and end date.");
  }
  const dutyId = input.id === undefined ? undefined : readDutyId(input.id);
  if (typeof input.repeatWeekly !== "boolean" || !Array.isArray(input.repeatDays)) {
    throw new Error("Choose valid repeat days.");
  }
  const repeatDays = [...new Set(input.repeatDays)];
  if (repeatDays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) {
    throw new Error("Choose valid repeat days.");
  }
  if (input.repeatWeekly && repeatDays.length === 0) {
    throw new Error("Select at least one day for the weekly repeat.");
  }
  if (input.repeatWeekly && input.endDate > getOneYearLater(input.startDate)) {
    throw new Error("Weekly duty schedules cannot span more than one year.");
  }
  if (!input.repeatWeekly && input.startDate !== input.endDate) {
    throw new Error("Without repeat, choose one duty date.");
  }
  if (input.id && input.repeatWeekly) {
    throw new Error("Edit one duty at a time; create a new duty to repeat.");
  }
  if (!Array.isArray(input.staffIds) || input.staffIds.some((id) => typeof id !== "string")) {
    throw new Error("Choose valid staff members.");
  }
  const staffIds = [...new Set(input.staffIds.map(readProfileId))];
  if (staffIds.length < 2) throw new Error("Select at least two active staff members.");
  if (!Array.isArray(input.taskIds) || input.taskIds.some((id) => typeof id !== "string")) {
    throw new Error("Choose valid cleaning tasks.");
  }
  const taskIds = [...new Set(input.taskIds.map(readTaskId))];
  if (taskIds.length === 0) throw new Error("Select at least one cleaning task.");

  const dates = getDutyDates(input.startDate, input.endDate, input.repeatWeekly ? repeatDays : []);
  if (!dates.length) throw new Error("The selected weekdays do not occur in this date range.");

  const db = await getDb();
  const staffRows = await query<{ id: string }>(
    db,
    `SELECT profiles.id
     FROM profiles
     INNER JOIN roles ON roles.id = profiles.role_id
     WHERE LOWER(roles.role_name) = 'staff'
       AND profiles.is_active = 1
       AND profiles.is_available = 1
       AND profiles.id IN (${staffIds.map(() => "?").join(", ")})`,
    staffIds,
  );
  if (staffRows.length !== staffIds.length) {
    throw new Error("Choose at least two active staff members.");
  }
  const activeTaskRows = await query<{ id: string }>(
    db,
    `SELECT id FROM cleaning_tasks
     WHERE is_active = 1 AND id IN (${taskIds.map(() => "?").join(", ")})`,
    taskIds,
  );
  if (activeTaskRows.length !== taskIds.length) {
    throw new Error("Choose only active cleaning tasks.");
  }

  if (dutyId) {
    const sourceRows = await query<DutyRow>(
      db,
      "SELECT id, duty_date AS date FROM duty_schedules WHERE id = ? LIMIT 1",
      [dutyId],
    );
    if (!sourceRows[0]) throw new Error("The cleaning duty no longer exists.");
    const existingTasks = await query<ScheduleTaskRow>(
      db,
      "SELECT schedule_id, task_id, status FROM schedule_tasks WHERE schedule_id = ?",
      [dutyId],
    );
    const completedTaskIds = new Set(
      existingTasks
        .filter((task) => task.status === "Completed" && taskIds.includes(String(task.task_id)))
        .map((task) => String(task.task_id)),
    );
    const statements: SqlStatement[] = [
      { sql: "UPDATE duty_schedules SET duty_date = ? WHERE id = ?", values: [dates[0], dutyId] },
      { sql: "DELETE FROM duty_assignments WHERE schedule_id = ?", values: [dutyId] },
      { sql: "DELETE FROM schedule_tasks WHERE schedule_id = ?", values: [dutyId] },
      ...insertStatements(
        "duty_assignments",
        ["id", "schedule_id", "staff_id"],
        staffIds.map((staffId) => [null, dutyId, staffId]),
      ),
      ...insertStatements(
        "schedule_tasks",
        ["id", "schedule_id", "task_id", "status"],
        taskIds.map((taskId) => [
          null,
          dutyId,
          taskId,
          completedTaskIds.has(taskId) ? "Completed" : "Pending",
        ]),
      ),
      dutyScheduleStatusStatement(dutyId),
    ];
    await batch(db, statements);
  } else {
    for (const date of dates) {
      const scheduleRows = await query<{ id: number }>(
        db,
        "INSERT INTO duty_schedules (duty_date, status) VALUES (?, 'Scheduled') RETURNING id",
        [date],
      );
      const scheduleId = scheduleRows[0]?.id;
      if (!scheduleId) throw new Error("The cleaning duty could not be created.");
      await batch(db, [
        ...insertStatements(
          "duty_assignments",
          ["schedule_id", "staff_id"],
          staffIds.map((staffId) => [scheduleId, staffId]),
        ),
        ...insertStatements(
          "schedule_tasks",
          ["schedule_id", "task_id", "status"],
          taskIds.map((taskId) => [scheduleId, taskId, "Pending"]),
        ),
      ]);
    }
  }

  return dates;
}

export async function deleteDuty(dutyId: string) {
  await requireAdmin();
  const id = readDutyId(dutyId);
  const db = await getDb();
  const rows = await query<{ id: string }>(
    db,
    "SELECT id FROM duty_schedules WHERE id = ? LIMIT 1",
    [id],
  );
  if (!rows[0]) throw new Error("The cleaning duty no longer exists.");
  const results = await batch(db, removeScheduleStatements(id));
  if (results[2]?.meta.changes !== 1) throw new Error("The cleaning duty no longer exists.");
}

export async function toggleDutyTask(dutyId: string, taskId: string) {
  await requireAdmin();
  const dutyKey = readDutyId(dutyId);
  const taskKey = readTaskId(taskId);
  const db = await getDb();
  const [taskRows, dutyRows, scheduleTaskRows] = await Promise.all([
    query<{ id: string }>(
      db,
      "SELECT id FROM cleaning_tasks WHERE id = ? AND is_active = 1 LIMIT 1",
      [taskKey],
    ),
    query<{ id: string }>(
      db,
      "SELECT id FROM duty_schedules WHERE id = ? LIMIT 1",
      [dutyKey],
    ),
    query<ScheduleTaskRow>(
      db,
      "SELECT schedule_id, task_id, status FROM schedule_tasks WHERE schedule_id = ? AND task_id = ? LIMIT 1",
      [dutyKey, taskKey],
    ),
  ]);
  if (!taskRows[0]) throw new Error("The cleaning task is no longer active.");
  if (!dutyRows[0]) throw new Error("The cleaning duty no longer exists.");
  const scheduleTask = scheduleTaskRows[0];
  if (!scheduleTask) throw new Error("The cleaning task is not assigned to this duty.");

  const results = await batch(db, [
    {
      sql: "UPDATE schedule_tasks SET status = ? WHERE schedule_id = ? AND task_id = ? AND status = ?",
      values: [
        scheduleTask.status === "Completed" ? "Pending" : "Completed",
        dutyKey,
        taskKey,
        scheduleTask.status,
      ],
    },
    dutyScheduleStatusStatement(dutyKey),
  ]);
  if (results[0]?.meta.changes !== 1) {
    throw new Error("The cleaning task changed at the same time. Refresh and try again.");
  }
}
