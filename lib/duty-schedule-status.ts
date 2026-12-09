import { execute, type SqlStatement } from "./db";

export function dutyScheduleStatusStatement(scheduleId: string): SqlStatement {
  return {
    sql: `UPDATE duty_schedules
          SET status = CASE
            WHEN EXISTS (SELECT 1 FROM schedule_tasks WHERE schedule_id = ?)
              AND NOT EXISTS (
                SELECT 1 FROM schedule_tasks
                WHERE schedule_id = ? AND status <> 'Completed'
              )
            THEN 'Completed'
            ELSE 'Scheduled'
          END
          WHERE id = ?`,
    values: [scheduleId, scheduleId, scheduleId],
  };
}

export async function updateDutyScheduleStatus(db: D1Database, scheduleId: string) {
  const statement = dutyScheduleStatusStatement(scheduleId);
  await execute(db, statement.sql, statement.values);
}
