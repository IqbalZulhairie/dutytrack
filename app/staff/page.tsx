import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getDateKey } from "@/lib/date";
import { getDb, query } from "@/lib/db";
import type { CleaningTask, Duty } from "@/lib/types";
import StaffDashboard from "./dashboard";

type DutyRow = {
  id: number | string;
  date: string;
};

type ScheduleTaskRow = {
  schedule_id: number | string;
  task_id: number | string;
  status: "Pending" | "Completed";
};

type TaskRow = {
  id: number | string;
  task_name: string;
  description: string | null;
};

type DutyAssignmentRow = {
  schedule_id: number | string;
  staff_id: number | string;
  full_name: string;
};

export default async function Page() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.role !== "staff") redirect("/admin");

  const today = await getDateKey();
  const db = await getDb();
  const [dutyResult, scheduleTaskResult, taskResult, assignmentResult] = await Promise.all([
    query<DutyRow>(
      db,
      `SELECT id, duty_date AS date
       FROM duty_schedules
       WHERE duty_date >= ?
         AND EXISTS (
           SELECT 1 FROM duty_assignments
           WHERE duty_assignments.schedule_id = duty_schedules.id
             AND duty_assignments.staff_id = ?
         )
       ORDER BY duty_date, id`,
      [today, user.id],
    ),
    query<ScheduleTaskRow>(
      db,
      `SELECT schedule_tasks.schedule_id, schedule_tasks.task_id, schedule_tasks.status
       FROM schedule_tasks
       INNER JOIN duty_schedules ON duty_schedules.id = schedule_tasks.schedule_id
       WHERE duty_schedules.duty_date >= ?
         AND EXISTS (
           SELECT 1 FROM duty_assignments
           WHERE duty_assignments.schedule_id = duty_schedules.id
             AND duty_assignments.staff_id = ?
         )
       ORDER BY schedule_tasks.schedule_id, schedule_tasks.id`,
      [today, user.id],
    ),
    query<TaskRow>(
      db,
      "SELECT id, task_name, description FROM cleaning_tasks WHERE is_active = 1 ORDER BY task_name",
    ),
    query<DutyAssignmentRow>(
      db,
      `SELECT duty_assignments.schedule_id, duty_assignments.staff_id, profiles.full_name
       FROM duty_assignments
       INNER JOIN duty_schedules ON duty_schedules.id = duty_assignments.schedule_id
       INNER JOIN profiles ON profiles.id = duty_assignments.staff_id
       WHERE duty_schedules.duty_date >= ?
         AND EXISTS (
           SELECT 1 FROM duty_assignments AS member_assignment
           WHERE member_assignment.schedule_id = duty_schedules.id
             AND member_assignment.staff_id = ?
         )
         AND profiles.is_active = 1
       ORDER BY duty_assignments.schedule_id, profiles.full_name`,
      [today, user.id],
    ),
  ]);

  const scheduleTasksByDuty = new Map<string, ScheduleTaskRow[]>();
  for (const row of scheduleTaskResult) {
    const scheduleId = String(row.schedule_id);
    scheduleTasksByDuty.set(scheduleId, [...(scheduleTasksByDuty.get(scheduleId) ?? []), row]);
  }
  const staffByDuty = new Map<string, { id: string; name: string }[]>();
  for (const row of assignmentResult) {
    const scheduleId = String(row.schedule_id);
    staffByDuty.set(scheduleId, [
      ...(staffByDuty.get(scheduleId) ?? []),
      { id: String(row.staff_id), name: row.full_name },
    ]);
  }
  const duties: Duty[] = dutyResult.map((row) => {
    const dutyId = String(row.id);
    const scheduleTasks = scheduleTasksByDuty.get(dutyId) ?? [];
    return {
      id: dutyId,
      date: row.date,
      staffIds: (staffByDuty.get(dutyId) ?? []).map((staff) => staff.id),
      taskIds: scheduleTasks.map((task) => String(task.task_id)),
      completedTaskIds: scheduleTasks
        .filter((task) => task.status === "Completed")
        .map((task) => String(task.task_id)),
    };
  });
  const tasks: CleaningTask[] = taskResult.map((row) => ({
    id: String(row.id),
    label: row.task_name,
    description: row.description ?? "",
    active: true,
  }));
  return (
    <StaffDashboard
      name={user.name}
      email={user.email}
      today={today}
      duties={duties.map(({ id, date, taskIds, completedTaskIds }) => ({
        id,
        date,
        taskIds,
        completedTaskIds,
        staff: staffByDuty.get(id) ?? [],
      }))}
      tasks={tasks}
    />
  );
}