"use server";

import { requireUser } from "@/lib/auth";
import { getDateKey } from "@/lib/date";
import { batch, getDb, isValidId, query } from "@/lib/db";
import { dutyScheduleStatusStatement } from "@/lib/duty-schedule-status";

type ScheduleTaskRow = {
  task_id: number | string;
  status: "Pending" | "Completed";
};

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

export async function toggleMyDutyTask(dutyId: string, taskId: string): Promise<string[]> {
  const user = await requireUser();
  if (user.role !== "staff") throw new Error("Staff access is required.");
  const dutyKey = readDutyId(dutyId);
  const taskKey = readTaskId(taskId);
  const db = await getDb();
  const today = await getDateKey();

  const [taskRows, dutyRows, assignmentRows, scheduleTaskRows] = await Promise.all([
    query<{ id: string }>(
      db,
      "SELECT id FROM cleaning_tasks WHERE id = ? AND is_active = 1 LIMIT 1",
      [taskKey],
    ),
    query<{ id: string }>(
      db,
      "SELECT id FROM duty_schedules WHERE id = ? AND duty_date = ? LIMIT 1",
      [dutyKey, today],
    ),
    query<{ id: string }>(
      db,
      "SELECT id FROM duty_assignments WHERE schedule_id = ? AND staff_id = ? LIMIT 1",
      [dutyKey, user.id],
    ),
    query<ScheduleTaskRow>(
      db,
      "SELECT task_id, status FROM schedule_tasks WHERE schedule_id = ? AND task_id = ? LIMIT 1",
      [dutyKey, taskKey],
    ),
  ]);
  if (!taskRows[0]) throw new Error("The cleaning task is no longer active.");
  if (!dutyRows[0]) throw new Error("No cleaning duty is assigned for today.");
  if (!assignmentRows[0]) throw new Error("You are not assigned to this cleaning duty.");
  const task = scheduleTaskRows[0];
  if (!task) throw new Error("The cleaning task is not assigned to this duty.");

  const results = await batch(db, [
    {
      sql: `UPDATE schedule_tasks
            SET status = ?
            WHERE schedule_id = ? AND task_id = ? AND status = ?`,
      values: [
        task.status === "Completed" ? "Pending" : "Completed",
        dutyKey,
        taskKey,
        task.status,
      ],
    },
    dutyScheduleStatusStatement(dutyKey),
  ]);
  if (results[0]?.meta.changes !== 1) {
    throw new Error("The cleaning task changed at the same time. Refresh and try again.");
  }

  const completedRows = await query<ScheduleTaskRow>(
    db,
    "SELECT task_id, status FROM schedule_tasks WHERE schedule_id = ? AND status = 'Completed'",
    [dutyKey],
  );
  return completedRows.map((row) => String(row.task_id));
}
