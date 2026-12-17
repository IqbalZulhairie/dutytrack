"use client";

import { useEffect, useMemo, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getOneYearLater } from "@/lib/duty-schedule";
import type { CleaningTask, Duty, Staff, Store } from "@/lib/types";
import {
  deleteDuty as deleteDutyFromDatabase,
  getDashboardData,
  saveCleaningTask as saveCleaningTaskToDatabase,
  saveDuty as saveDutyToDatabase,
  saveReminderTime as saveReminderTimeToDatabase,
  toggleCleaningTask as toggleCleaningTaskInDatabase,
  toggleDutyTask as toggleDutyTaskInDatabase,
  toggleStaffAvailability,
  toggleStaffStatus,
  updateStaffDetails,
} from "./actions";
import { signOut } from "../login/actions";
import { registerUser } from "./user/actions";
import { useAdminUser } from "./admin-user-provider";

type Section = "Overview" | "Schedule" | "Team" | "Checklist" | "Reminders";
type DutyDraft = {
  id?: string;
  startDate: string;
  endDate: string;
  repeatWeekly: boolean;
  repeatDays: number[];
  staffIds: string[];
  taskIds: string[];
};

const WEEK_DAYS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];

function sectionLabel(section: Section) {
  return section === "Checklist" ? "Task" : section;
}

function createDutyDraft(date: string): DutyDraft {
  return {
    startDate: date,
    endDate: date,
    repeatWeekly: false,
    repeatDays: [],
    staffIds: [],
    taskIds: [],
  };
}

const SECTION_ROUTES: Record<Section, string> = {
  Overview: "/admin",
  Schedule: "/admin/schedule",
  Team: "/admin/team",
  Checklist: "/admin/checklist",
  Reminders: "/admin/reminders",
};

function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function shiftDate(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function shiftMonth(date: Date, months: number) {
  const next = new Date(date);
  next.setDate(1);
  next.setMonth(next.getMonth() + months);
  return next;
}

function initials(name: string) {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

function formatDate(value: string, options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) {
  return new Date(`${value}T12:00:00`).toLocaleDateString("en-US", options);
}

function formatTime(value: string) {
  const [hours, minutes] = value.split(":").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(Date.UTC(2000, 0, 1, hours, minutes)));
}

function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const paths: Record<string, ReactNode> = {
    grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></>,
    users: <><path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="10" cy="7" r="4" /><path d="M20 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
    check: <><path d="m5 12 4 4L19 6" /><circle cx="12" cy="12" r="9" /></>,
    mail: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></>,
    plus: <><path d="M12 5v14M5 12h14" /></>,
    search: <><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></>,
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
    chevron: <path d="m9 18 6-6-6-6" />,
    left: <path d="m15 18-6-6 6-6" />,
    right: <path d="m9 18 6-6-6-6" />,
    edit: <><path d="m15 5 4 4M4 20l4-.8L19 8a2.1 2.1 0 0 0-3-3L5 16l-1 4Z" /></>,
    trash: <><path d="M3 6h18M8 6V4h8v2m3 0-1 14H6L5 6m4 4v6m6-6v6" /></>,
    close: <><path d="m18 6-12 12M6 6l12 12" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    logout: <><path d="M10 17l5-5-5-5M15 12H3" /><path d="M15 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4" /></>,
    sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" /></>,
    more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
  };
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      {paths[name] ?? paths.grid}
    </svg>
  );
}

function Avatar({ name, color = "bg-indigo-100 text-indigo-700", size = "h-9 w-9" }: { name: string; color?: string; size?: string }) {
  return <span className={`inline-flex shrink-0 items-center justify-center rounded-full text-xs font-bold ${size} ${color}`}>{initials(name)}</span>;
}

export default function Dashboard({ section }: { section: Section }) {
  const router = useRouter();
  const adminUser = useAdminUser();
  const [store, setStore] = useState<Store>({ staff: [], duties: [], tasks: [], reminderTime: "08:00" });
  const [ready, setReady] = useState(false);
  const [today, setToday] = useState("2026-11-18");
  const [selectedDate, setSelectedDate] = useState("2026-11-18");
  const [calendarMode, setCalendarMode] = useState<"Day" | "Week" | "Month">("Week");
  const [dutyModal, setDutyModal] = useState<DutyDraft | null>(null);
  const [staffModal, setStaffModal] = useState<Staff | "new" | null>(null);
  const [taskModal, setTaskModal] = useState<CleaningTask | "new" | null>(null);
  const [staffSearch, setStaffSearch] = useState("");
  const [reminderTimeDraft, setReminderTimeDraft] = useState("08:00");
  const [staffFormMessage, setStaffFormMessage] = useState("");
  const [taskFormMessage, setTaskFormMessage] = useState("");
  const [teamLoading, setTeamLoading] = useState(true);
  const [teamError, setTeamError] = useState("");
  const [tasksLoading, setTasksLoading] = useState(true);
  const [tasksError, setTasksError] = useState("");
  const [isSavingStaff, setIsSavingStaff] = useState(false);
  const [updatingStaffId, setUpdatingStaffId] = useState<string | null>(null);
  const [updatingAvailabilityId, setUpdatingAvailabilityId] = useState<string | null>(null);
  const [isSavingTask, setIsSavingTask] = useState(false);
  const [isSavingReminderTime, setIsSavingReminderTime] = useState(false);
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  useEffect(() => {
    let active = true;
    const frame = window.requestAnimationFrame(() => {
      void (async () => {
        const currentDate = dateKey(new Date());
        setToday(currentDate);
        setSelectedDate(currentDate);
        try {
          const loadedStore = await getDashboardData();
          if (active) setStore(loadedStore);
        } catch (error) {
          if (active) {
            const message = error instanceof Error ? error.message : "Could not load workspace data.";
            setTeamError(message);
            setTasksError(message);
          }
        } finally {
          if (active) {
            setTeamLoading(false);
            setTasksLoading(false);
            setReady(true);
          }
        }
      })();
    });
    return () => {
      active = false;
      window.cancelAnimationFrame(frame);
    };
  }, []);
  
  useEffect(() => {
    if (!ready) return;
    const params = new URLSearchParams(window.location.search);
    const requestedDate = params.get("date");
    const validDate = requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate) ? requestedDate : null;

    if (validDate) setSelectedDate(validDate);
    if (section === "Schedule" && params.get("newDuty") === "1") {
      setDutyModal(createDutyDraft(validDate ?? dateKey(new Date())));
    }
    if (params.has("date") || params.has("newDuty")) {
      window.history.replaceState(null, "", SECTION_ROUTES[section]);
    }
  }, [ready, section]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    setStaffFormMessage("");
  }, [staffModal]);

  useEffect(() => {
    setTaskFormMessage("");
  }, [taskModal]);

  useEffect(() => {
    setReminderTimeDraft(store.reminderTime);
  }, [store.reminderTime]);

  useEffect(() => {
    if (section !== "Team") setStaffSearch("");
  }, [section]);

  const todayDuties = store.duties.filter((duty) => duty.date === today);
  const todayDuty: Duty | undefined = todayDuties.length ? {
    id: todayDuties.map((duty) => duty.id).join(","),
    date: today,
    staffIds: [...new Set(todayDuties.flatMap((duty) => duty.staffIds))],
    taskIds: [...new Set(todayDuties.flatMap((duty) => duty.taskIds))],
    completedTaskIds: [...new Set(todayDuties.flatMap((duty) => duty.completedTaskIds))],
  } : undefined;
  const activeStaff = store.staff.filter((person) => person.active);
  const assignableStaff = activeStaff.filter((person) => person.available);
  const filteredStaff = useMemo(
    () => store.staff.filter((person) =>
      `${person.name} ${person.email}`.toLowerCase().includes(staffSearch.toLowerCase()),
    ),
    [staffSearch, store.staff],
  );
  const activeStaffCount = activeStaff.length;
  const activeTasks = store.tasks.filter((task) => task.active);
  const tasksForDuty = (duty: Duty | undefined) =>
    duty ? activeTasks.filter((task) => duty.taskIds.includes(task.id)) : [];
  const todayTasks = tasksForDuty(todayDuty);
  const upcoming = useMemo(
    () => store.duties.filter((duty) => duty.date >= today).sort((a, b) => a.date.localeCompare(b.date)),
    [store.duties, today],
  );
  const completedDutyCount = store.duties.filter((duty) => {
    const dutyTasks = tasksForDuty(duty);
    return dutyTasks.length > 0 && dutyTasks.every((task) => duty.completedTaskIds.includes(task.id));
  }).length;
  const pendingDutyCount = store.duties.length - completedDutyCount;

  function completedTaskCount(duty: Duty) {
    return tasksForDuty(duty).filter((task) => duty.completedTaskIds.includes(task.id)).length;
  }

  function navigateToSection(nextSection: Section, options?: { date?: string; newDuty?: boolean }) {
    const params = new URLSearchParams();
    if (options?.date) params.set("date", options.date);
    if (options?.newDuty) params.set("newDuty", "1");
    const query = params.toString();
    router.push(`${SECTION_ROUTES[nextSection]}${query ? `?${query}` : ""}`);
  }

  async function handleLogout() {
    if (isLoggingOut) return;

    setIsLoggingOut(true);
    try {
      await signOut();
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Unable to log out.");
      setIsLoggingOut(false);
    }
  }

  function updateDuty(id: string, update: (duty: Duty) => Duty) {
    setStore((current) => ({ ...current, duties: current.duties.map((duty) => duty.id === id ? update(duty) : duty) }));
  }

  async function toggleTask(duty: Duty, taskId: string) {
    try {
      await toggleDutyTaskInDatabase(duty.id, taskId);
      updateDuty(duty.id, (current) => ({
        ...current,
        completedTaskIds: current.completedTaskIds.includes(taskId)
          ? current.completedTaskIds.filter((id) => id !== taskId)
          : [...current.completedTaskIds, taskId],
      }));
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Could not update task progress.");
    }
  }

  async function saveCleaningTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const taskToEdit = taskModal;
    if (!taskToEdit) return;

    const formData = new FormData(event.currentTarget);
    const label = String(formData.get("taskName") ?? "").trim();
    const description = String(formData.get("taskDescription") ?? "").trim();
    if (!label || label.length > 120) {
      setTaskFormMessage("Enter a task name between 1 and 120 characters.");
      return;
    }
    if (description.length > 500) {
      setTaskFormMessage("Description must be 500 characters or fewer.");
      return;
    }

    setIsSavingTask(true);
    try {
      const task = await saveCleaningTaskToDatabase({
        id: taskToEdit === "new" ? undefined : taskToEdit.id,
        label,
        description,
      });
      setStore((current) => ({
        ...current,
        tasks: taskToEdit === "new"
          ? [...current.tasks, task]
          : current.tasks.map((item) => item.id === task.id ? task : item),
      }));
      setToast(taskToEdit === "new" ? "Cleaning task added." : "Cleaning task updated.");

      setTaskModal(null);
    } catch (error) {
      setTaskFormMessage(error instanceof Error ? error.message : "Could not save cleaning task.");
    } finally {
      setIsSavingTask(false);
    }
  }

  async function toggleCleaningTask(task: CleaningTask) {
    if (updatingTaskId) return;

    setUpdatingTaskId(task.id);
    try {
      const updatedActive = await toggleCleaningTaskInDatabase(task.id);

      setStore((current) => ({
        ...current,
        tasks: current.tasks.map((item) => item.id === task.id ? { ...item, active: updatedActive } : item),
      }));
      setToast(updatedActive ? "Cleaning task activated." : "Cleaning task deactivated.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Could not update cleaning task status.");
    } finally {
      setUpdatingTaskId(null);
    }
  }

  async function saveDuty(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dutyModal) return;
    if (dutyModal.staffIds.length < 2) {
      setToast("Select at least two active staff members.");
      return;
    }
    if (dutyModal.taskIds.length === 0) {
      setToast("Select at least one active cleaning task.");
      return;
    }
    try {
      const savedDates = await saveDutyToDatabase(dutyModal);
      setStore(await getDashboardData());
      setSelectedDate(dutyModal.startDate);
      setDutyModal(null);
      setToast(
        savedDates.length === 1
          ? "Cleaning duty saved."
          : `${savedDates.length} weekly cleaning duties saved.`,
      );
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Could not save cleaning duty.");
    }
  }

  async function saveReminderSchedule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSavingReminderTime(true);
    try {
      const reminderTime = await saveReminderTimeToDatabase(reminderTimeDraft);
      setStore((current) => ({ ...current, reminderTime }));
      setToast("Reminder time saved.");
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Could not save reminder time.");
    } finally {
      setIsSavingReminderTime(false);
    }
  }

  async function deleteDuty(duty: Duty) {
    try {
      await deleteDutyFromDatabase(duty.id);
      setStore((current) => ({ ...current, duties: current.duties.filter((item) => item.id !== duty.id) }));
      setToast("Cleaning duty removed.");
      return true;
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Could not remove cleaning duty.");
      return false;
    }
  }

  async function saveStaff(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("fullName") ?? "").trim();
    const email = String(data.get("email") ?? "").trim().toLowerCase();
    if (!name || !email) return;
    if (staffModal === "new") {
      setIsSavingStaff(true);
      try {
        const result = await registerUser({ status: "idle", message: "" }, data);
        const createdUser = result.createdUser;
        if (result.status !== "success" || !createdUser) {
          setStaffFormMessage(result.message || "Unable to register the staff account.");
          return;
        }
        setStore((current) => ({
          ...current,
          staff: [...current.staff, {
            id: createdUser.id,
            name: createdUser.fullName,
            email: createdUser.email,
            staffId: createdUser.staffId,
            active: true,
            available: true,
          }],
        }));
        setToast(result.message);
        setStaffModal(null);
      } catch (error) {
        setStaffFormMessage(error instanceof Error ? error.message : "Unable to register the staff account.");
      } finally {
        setIsSavingStaff(false);
      }
      return;
    }
    if (staffModal) {
      setIsSavingStaff(true);
      try {
        const { staff: updatedStaff, verificationEmailSent } = await updateStaffDetails({
          id: staffModal.id,
          name,
          email,
        });

        setStore((current) => ({
          ...current,
          staff: current.staff.map((person) => person.id === staffModal.id ? updatedStaff : person),
        }));
        setToast(
          verificationEmailSent
            ? `Verification email sent to ${updatedStaff.email}.`
            : "Staff details updated.",
        );
        setStaffModal(null);
      } catch (error) {
        setStaffFormMessage(error instanceof Error ? error.message : "Could not update staff details.");
      } finally {
        setIsSavingStaff(false);
      }
    }
  }

  async function toggleStaff(person: Staff) {
    if (updatingStaffId) return;

    const active = !person.active;
    setUpdatingStaffId(person.id);
    try {
      await toggleStaffStatus({ id: person.id, active, today });

      setStore((current) => ({
        ...current,
        staff: current.staff.map((item) => item.id === person.id ? { ...item, active } : item),
        duties: active ? current.duties : current.duties.flatMap((duty) => {
          if (duty.date < today) return [duty];
          const staffIds = duty.staffIds.filter((id) => id !== person.id);
          return staffIds.length >= 2 ? [{ ...duty, staffIds }] : [];
        }),
      }));
      setToast(active ? `${person.name} reactivated.` : `${person.name} deactivated. Future duties with fewer than two staff were removed.`);
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Could not update staff status.");
    } finally {
      setUpdatingStaffId(null);
    }
  }

  async function toggleAvailability(person: Staff) {
    if (updatingAvailabilityId) return;

    const available = !person.available;
    setUpdatingAvailabilityId(person.id);
    try {
      await toggleStaffAvailability({ id: person.id, available });
      setStore((current) => ({
        ...current,
        staff: current.staff.map((item) =>
          item.id === person.id ? { ...item, available } : item,
        ),
      }));
      setToast(available ? `${person.name} marked available.` : `${person.name} marked unavailable.`);
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Could not update staff availability.");
    } finally {
      setUpdatingAvailabilityId(null);
    }
  }

  return (
    <div className="min-h-screen bg-[#f7f8fc] text-slate-900">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-[248px] flex-col bg-[#101b36] px-5 py-6 text-white lg:flex">
        <Link href="/" className="flex items-center gap-3 px-2" aria-label="Duty Track home">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#b8f26b] text-sm font-black text-[#14223d]">DT</span>
          <span className="text-[17px] font-bold tracking-tight">DutyTrack<span className="text-[#b8f26b]"></span></span>
        </Link>
        <p className="mb-3 mt-10 px-3 text-[10px] font-bold uppercase tracking-[.18em] text-slate-500">Workspace</p>
        <nav className="space-y-1" aria-label="Main navigation">
          {(["Overview", "Schedule", "Team", "Checklist", "Reminders"] as Section[]).map((item) => {
            const icon = item === "Overview" ? "grid" : item === "Schedule" ? "calendar" : item === "Team" ? "users" : item === "Checklist" ? "check" : "mail";
            return (
              <Link key={item} href={SECTION_ROUTES[item]} aria-current={section === item ? "page" : undefined} className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-[13px] font-medium transition ${section === item ? "bg-white/10 text-[#c5f58a]" : "text-slate-400 hover:bg-white/5 hover:text-white"}`}>
                <Icon name={icon} size={17} />{sectionLabel(item)}
              </Link>
            );
          })}
        </nav>
        <div className="mt-auto border-t border-white/10 pt-4">
          <div className="mb-3 flex items-center gap-3 px-2">
            <Avatar name={adminUser.name} color="bg-violet-300 text-violet-900" size="h-9 w-9" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-xs font-semibold">{adminUser.name}</span>
              <span className="block truncate text-[10px] text-slate-400">{adminUser.email}</span>
            </span>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            disabled={isLoggingOut}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2.5 text-xs font-semibold text-slate-300 transition hover:border-rose-400/30 hover:bg-rose-400/10 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-60"
            aria-label="Log out"
          >
            <Icon name={isLoggingOut ? "clock" : "logout"} size={16} />
            {isLoggingOut ? "Logging out..." : "Log out"}
          </button>
        </div>
      </aside>

      <div className="lg:pl-[248px]">
        <header className="sticky top-0 z-10 flex h-[72px] items-center justify-between border-b border-slate-200/80 bg-white/90 px-5 backdrop-blur-md sm:px-8">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#101b36] text-xs font-black text-[#b8f26b] lg:hidden">DT</span>
            <div className="hidden text-xs text-slate-400 sm:block">Workspace <span className="mx-2 text-slate-300">/</span><span className="font-medium text-slate-600">{sectionLabel(section)}</span></div>
            <span className="text-sm font-bold text-slate-900 sm:hidden">{sectionLabel(section)}</span>
          </div>
          <div className="flex items-center gap-3 sm:gap-5">
            <span className="hidden text-xs font-medium text-slate-500 md:block">{formatDate(today, { weekday: "long", month: "long", day: "numeric" })}</span>
            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-60 lg:hidden"
              aria-label="Log out"
            >
              <Icon name={isLoggingOut ? "clock" : "logout"} size={17} />
            </button>
            <button onClick={() => navigateToSection("Schedule", { date: selectedDate, newDuty: true })} className="inline-flex items-center gap-2 rounded-xl bg-[#b8f26b] px-3.5 py-2.5 text-xs font-bold text-[#1b2b42] shadow-sm transition hover:bg-[#a8e95a] sm:px-4"><Icon name="plus" size={15} /><span className="hidden sm:inline">New duty</span><span className="sm:hidden">Add</span></button>
          </div>
        </header>

        <div className="flex min-h-[calc(100vh-72px)]">
          <nav className="fixed bottom-0 left-0 right-0 z-30 flex justify-around border-t border-slate-200 bg-white px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] lg:hidden" aria-label="Mobile navigation">
            {(["Overview", "Schedule", "Team", "Checklist", "Reminders"] as Section[]).map((item) => (
              <Link key={item} href={SECTION_ROUTES[item]} aria-label={sectionLabel(item)} aria-current={section === item ? "page" : undefined} className={`flex min-h-11 flex-1 flex-col items-center justify-center gap-1 px-1 py-1 text-[10px] font-medium ${section === item ? "text-indigo-700" : "text-slate-400"}`}>
                <Icon name={item === "Overview" ? "grid" : item === "Schedule" ? "calendar" : item === "Team" ? "users" : item === "Checklist" ? "check" : "mail"} size={18} />{sectionLabel(item)}
              </Link>
            ))}
          </nav>
          <main className="mx-auto w-full max-w-[1400px] px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-6 sm:px-8 sm:pt-7 lg:px-10 lg:pb-10 lg:pt-9">
            {section !== "Team" && (
              <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
                {section === "Schedule" && (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-indigo-600">Duty Schedule</p>
                  </div>
                )}
                {section === "Checklist" && (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-indigo-600">Task Management</p>
                  </div>
                )}
                {section === "Schedule" && <button onClick={() => setDutyModal(createDutyDraft(selectedDate))} className="inline-flex items-center gap-2 rounded-xl bg-[#172543] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#24375d]"><Icon name="plus" size={15} />Assign a duty</button>}
                {section === "Checklist" && <button onClick={() => setTaskModal("new")} className="inline-flex items-center gap-2 rounded-xl bg-[#172543] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#24375d]"><Icon name="plus" size={15} />Add task</button>}
              </div>
            )}

            {section === "Overview" && (
              <>
                <section className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2 sm:gap-4 md:grid-cols-3 xl:grid-cols-5">
                  <StatCard label="Total staff" value={store.staff.length} note="Registered staff accounts" icon="users" tone="lime" />
                  <StatCard label="Assigned today" value={todayDuty?.staffIds.length ?? 0} note="Team members on duty" icon="users" tone="lime" />
                  <StatCard label="Upcoming duties" value={upcoming.length} note="Scheduled from today" icon="calendar" tone="blue" />
                  <StatCard label="Duties completed" value={completedDutyCount} note="All checklist tasks finished" icon="check" tone="purple" />
                  <StatCard label="Duties pending" value={pendingDutyCount} note="Scheduled duties in progress" icon="clock" tone="amber" />
                </section>
                <section className="mt-6 grid min-w-0 gap-5 xl:grid-cols-[1.4fr_.9fr]">
                  <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div><h2 className="text-base font-bold text-[#17233c]">Today’s cleaning teams</h2><p className="mt-1 text-xs text-slate-500">{formatDate(today, { weekday: "long", month: "long", day: "numeric" })}</p></div>
                      {todayDuties.length > 0 && <span className="rounded-full bg-indigo-50 px-3 py-1 text-[10px] font-semibold text-indigo-700">{todayDuties.length} {todayDuties.length === 1 ? "duty" : "duties"}</span>}
                    </div>
                    {todayDuties.length > 0 ? (
                      <div className="mt-5 space-y-4">
                        {todayDuties.map((duty, dutyIndex) => {
                          const dutyTasks = tasksForDuty(duty);
                          return (
                            <div key={duty.id} className="rounded-xl border border-slate-100 p-4">
                              <div className="mb-3 flex items-center justify-between">
                                <p className="text-xs font-bold text-slate-700">Duty {dutyIndex + 1}</p>
                                <p className="text-[10px] font-semibold text-slate-500">{completedTaskCount(duty)} of {dutyTasks.length} complete</p>
                              </div>
                              <div className="flex flex-col gap-2">
                                {duty.staffIds.map((id) => store.staff.find((person) => person.id === id)).filter((person): person is Staff => Boolean(person)).map((person, index) => (
                                  <div key={person.id} className="flex w-full min-w-0 items-center gap-3 rounded-xl bg-[#f7f8fc] p-3">
                                    <Avatar name={person.name} color={["bg-indigo-100 text-indigo-700", "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-700"][index % 3]} />
                                    <div className="min-w-0"><p className="truncate text-sm font-semibold">{person.name}</p><p className="truncate text-[11px] text-slate-500">{person.email}</p></div>
                                    <span className="ml-auto rounded-full bg-white px-2 py-1 text-[9px] font-semibold text-emerald-700">Assigned</span>
                                  </div>
                                ))}
                              </div>
                              <div className="mt-4">
                                <ProgressBar value={completedTaskCount(duty)} total={dutyTasks.length} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : <EmptyState title="No team assigned yet" text="Add at least two staff members to today’s cleaning duty." action="Assign today’s duty" onClick={() => navigateToSection("Schedule", { date: today, newDuty: true })} />}
                  </div>
                  <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
                    <div className="flex items-center justify-between"><div><h2 className="text-base font-bold text-[#17233c]">Coming up</h2><p className="mt-1 text-xs text-slate-500">Your next cleaning duties</p></div><button onClick={() => navigateToSection("Schedule")} className="text-xs font-semibold text-indigo-600 hover:text-indigo-800">See schedule</button></div>
                    <div className="mt-4 space-y-3">
                      {upcoming.slice(0, 4).map((duty, index) => <UpcomingDuty key={duty.id} duty={duty} staff={store.staff} index={index} onClick={() => navigateToSection("Checklist", { date: duty.date })} />)}
                      {!upcoming.length && <p className="py-8 text-center text-xs text-slate-400">No upcoming duties scheduled.</p>}
                    </div>
                  </div>
                </section>
                <section className="mt-6 min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
                    <div className="flex items-center justify-between"><div><h2 className="text-base font-bold text-[#17233c]">Cleaning checklists</h2><p className="mt-1 text-xs text-slate-500">Tasks for today’s duties</p></div><span className="rounded-full bg-indigo-50 px-3 py-1 text-[10px] font-semibold text-indigo-700">{todayDuties.length} {todayDuties.length === 1 ? "duty" : "duties"}</span></div>
                    {todayDuties.length > 0 ? (
                      <div className="mt-4 space-y-4">
                        {todayDuties.map((duty, dutyIndex) => {
                          const dutyTasks = tasksForDuty(duty);
                          return (
                            <div key={duty.id} className="rounded-xl border border-slate-100 p-3">
                              <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">Duty {dutyIndex + 1}</p>
                              {dutyTasks.length > 0 ? (
                                <div className="space-y-1">{dutyTasks.slice(0, 4).map((task) => <TaskRow key={task.id} task={task} done={duty.completedTaskIds.includes(task.id)} onToggle={() => toggleTask(duty, task.id)} />)}</div>
                              ) : <p className="text-xs text-slate-400">No active tasks assigned.</p>}
                            </div>
                          );
                        })}
                      </div>
                    ) : <p className="mt-5 text-sm text-slate-400">Assign a team to see their checklist.</p>}
                    <button onClick={() => navigateToSection("Checklist")} className="mt-4 w-full rounded-xl border border-slate-200 py-2.5 text-xs font-semibold text-slate-600 transition hover:border-indigo-200 hover:text-indigo-700">View all cleaning tasks</button>
                   
                </section>
              </>
            )}

            {section === "Schedule" && (
              <section className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6">
                <div className="mb-4 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex w-full min-w-0 items-center gap-1 sm:w-auto sm:gap-2">
                    <button onClick={() => setSelectedDate(dateKey(calendarMode === "Month" ? shiftMonth(new Date(`${selectedDate}T12:00:00`), -1) : shiftDate(new Date(`${selectedDate}T12:00:00`), calendarMode === "Day" ? -1 : -7)))} aria-label="Previous period" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"><Icon name="left" size={16} /></button>
                    <h2 className="min-w-0 flex-1 truncate px-1 text-center text-xs font-bold text-slate-800 sm:min-w-[155px] sm:flex-none sm:text-sm">
                      {calendarMode === "Month" ? (
                        <>
                          <span className="sm:hidden">{new Date(`${selectedDate}T12:00:00`).toLocaleDateString("en-US", { month: "short", year: "numeric" })}</span>
                          <span className="hidden sm:inline">{new Date(`${selectedDate}T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" })}</span>
                        </>
                      ) : calendarMode === "Week" ? `Week of ${formatDate(dateKey(shiftDate(new Date(`${selectedDate}T12:00:00`), -new Date(`${selectedDate}T12:00:00`).getDay() + 1)), { month: "short", day: "numeric" })}` : (
                        <>
                          <span className="sm:hidden">{formatDate(selectedDate, { month: "short", day: "numeric" })}</span>
                          <span className="hidden sm:inline">{formatDate(selectedDate, { weekday: "long", month: "long", day: "numeric" })}</span>
                        </>
                      )}
                    </h2>
                    <button onClick={() => setSelectedDate(dateKey(calendarMode === "Month" ? shiftMonth(new Date(`${selectedDate}T12:00:00`), 1) : shiftDate(new Date(`${selectedDate}T12:00:00`), calendarMode === "Day" ? 1 : 7)))} aria-label="Next period" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"><Icon name="right" size={16} /></button>
                    <button onClick={() => setSelectedDate(today)} className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-2.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 sm:ml-1 sm:px-3">Today</button>
                  </div>
                  <div className="flex w-full rounded-lg bg-slate-100 p-1 sm:w-auto">{(["Day", "Week", "Month"] as const).map((mode) => <button key={mode} onClick={() => setCalendarMode(mode)} className={`min-h-10 flex-1 rounded-md px-2 py-1.5 text-[11px] font-semibold sm:flex-none sm:px-3 ${calendarMode === mode ? "bg-white text-slate-800 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}>{mode}</button>)}</div>
                </div>
                <CalendarView mode={calendarMode} selectedDate={selectedDate} today={today} duties={store.duties} staff={store.staff} onSelect={(date) => { setSelectedDate(date); if (store.duties.some((duty) => duty.date === date)) navigateToSection("Checklist", { date }); }} onAdd={(date) => setDutyModal(createDutyDraft(date))} onEdit={(duty) => setDutyModal({ id: duty.id, startDate: duty.date, endDate: duty.date, repeatWeekly: false, repeatDays: [], staffIds: duty.staffIds, taskIds: duty.taskIds })} />
              </section>
            )}

            {section === "Team" && (
              <>
                <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-indigo-600">Staff management</p>
                  </div>
                  <button onClick={() => setStaffModal("new")} className="inline-flex items-center gap-2 rounded-xl bg-[#172543] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#24375d]">
                    <Icon name="plus" size={15} />
                    Add staff member
                  </button>
                </div>

                <section className="rounded-2xl border border-slate-200/80 bg-white shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6">
                    <div>
                      <h2 className="text-sm font-bold text-[#17233c]">
                        Staff members <span className="ml-1 rounded-md bg-slate-100 px-2 py-1 text-[10px] text-slate-500">{activeStaffCount} active</span>
                      </h2>
                      <p className="mt-1 text-xs text-slate-500">Add and manage your cleaning team.</p>
                    </div>
                    <label className="relative block">
                      <span className="sr-only">Search staff</span>
                      <span className="pointer-events-none absolute left-3 top-2.5 text-slate-400"><Icon name="search" size={15} /></span>
                      <input
                        value={staffSearch}
                        onChange={(event) => setStaffSearch(event.target.value)}
                        placeholder="Search staff..."
                        className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-xs outline-none focus:border-indigo-300 sm:w-56"
                      />
                    </label>
                  </div>
                  <div className="hidden overflow-x-auto sm:block">
                    <table className="w-full min-w-[650px] text-left">
                      <thead>
                        <tr className="border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          <th className="px-6 py-3">Team member</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3">Availability</th>
                          <th className="px-4 py-3">Upcoming duties</th>
                          <th className="px-5 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredStaff.map((person, index) => {
                          const dutyCount = store.duties.filter(
                            (duty) => duty.date >= today && duty.staffIds.includes(person.id),
                          ).length;
                          const avatarColors = [
                            "bg-indigo-100 text-indigo-700",
                            "bg-emerald-100 text-emerald-700",
                            "bg-amber-100 text-amber-700",
                            "bg-rose-100 text-rose-700",
                            "bg-sky-100 text-sky-700",
                          ];
                          return (
                            <tr key={person.id} className="border-b border-slate-50 last:border-0 hover:bg-slate-50/60">
                              <td className="px-6 py-4">
                                <div className="flex items-center gap-3">
                                  <Avatar name={person.name} color={avatarColors[index % avatarColors.length]} />
                                  <div>
                                    <p className={`text-xs font-semibold ${person.active ? "text-slate-800" : "text-slate-400"}`}>{person.name}</p>
                                    <p className="mt-1 text-[11px] text-slate-500">{person.email}</p>
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-4">
                                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold ${person.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                                  <span className={`h-1.5 w-1.5 rounded-full ${person.active ? "bg-emerald-500" : "bg-slate-400"}`} />
                                  {person.active ? "Active" : "Inactive"}
                                </span>
                              </td>
                              <td className="px-4 py-4">
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={person.available}
                                    aria-label={`Mark ${person.name} ${person.available ? "unavailable" : "available"}`}
                                    onClick={() => toggleAvailability(person)}
                                    disabled={!person.active || updatingAvailabilityId !== null}
                                    title={person.available ? "Available" : "Unavailable"}
                                    className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50 ${person.available ? "bg-emerald-500" : "bg-slate-300"}`}
                                  >
                                    <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition ${person.available ? "left-[22px]" : "left-0.5"}`} />
                                  </button>
                                  <span className={`text-[10px] font-semibold ${person.available ? "text-emerald-700" : "text-slate-500"}`}>
                                    {updatingAvailabilityId === person.id ? "Saving..." : person.available ? "Available" : "Unavailable"}
                                  </span>
                                </div>
                              </td>
                              <td className="px-4 py-4 text-xs text-slate-600">{dutyCount} {dutyCount === 1 ? "duty" : "duties"}</td>
                              <td className="px-5 py-4">
                                <div className="flex justify-end gap-2">
                                  <button onClick={() => setStaffModal(person)} aria-label={`Edit ${person.name}`} className="rounded-lg p-2 text-slate-400 hover:bg-indigo-50 hover:text-indigo-700">
                                    <Icon name="edit" size={15} />
                                  </button>
                                  <button
                                    onClick={() => toggleStaff(person)}
                                    disabled={updatingStaffId !== null}
                                    className={`rounded-lg px-2.5 py-2 text-[10px] font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${person.active ? "text-slate-500 hover:bg-rose-50 hover:text-rose-600" : "text-emerald-700 hover:bg-emerald-50"}`}
                                  >
                                    {updatingStaffId === person.id ? "Saving..." : person.active ? "Deactivate" : "Reactivate"}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                        {!teamLoading && !teamError && !filteredStaff.length && store.staff.length > 0 && (
                          <tr><td colSpan={5} className="px-6 py-8 text-center text-xs text-slate-500">No staff members match your search.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="divide-y divide-slate-100 sm:hidden">
                    {filteredStaff.map((person, index) => {
                      const dutyCount = store.duties.filter(
                        (duty) => duty.date >= today && duty.staffIds.includes(person.id),
                      ).length;
                      const avatarColors = [
                        "bg-indigo-100 text-indigo-700",
                        "bg-emerald-100 text-emerald-700",
                        "bg-amber-100 text-amber-700",
                        "bg-rose-100 text-rose-700",
                        "bg-sky-100 text-sky-700",
                      ];
                      return (
                        <article key={person.id} className="p-4">
                          <div className="flex items-start gap-3">
                            <Avatar name={person.name} color={avatarColors[index % avatarColors.length]} />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className={`text-sm font-semibold ${person.active ? "text-slate-800" : "text-slate-400"}`}>{person.name}</p>
                                <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold ${person.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                                  <span className={`h-1.5 w-1.5 rounded-full ${person.active ? "bg-emerald-500" : "bg-slate-400"}`} />
                                  {person.active ? "Active" : "Inactive"}
                                </span>
                              </div>
                              <p className="mt-1 break-all text-xs text-slate-500">{person.email}</p>
                              <p className="mt-2 text-xs text-slate-600">{dutyCount} upcoming {dutyCount === 1 ? "duty" : "duties"}</p>
                              <div className="mt-3 flex flex-wrap gap-2">
                                <button onClick={() => setStaffModal(person)} aria-label={`Edit ${person.name}`} className="flex min-h-11 items-center justify-center rounded-lg border border-slate-200 px-3 text-slate-500 hover:bg-indigo-50 hover:text-indigo-700">
                                  <Icon name="edit" size={15} />
                                </button>
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={person.available}
                                  aria-label={`Mark ${person.name} ${person.available ? "unavailable" : "available"}`}
                                  onClick={() => toggleAvailability(person)}
                                  disabled={!person.active || updatingAvailabilityId !== null}
                                  className={`min-h-11 rounded-lg px-3 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${person.available ? "border border-emerald-200 bg-emerald-50 text-emerald-700" : "border border-slate-200 bg-slate-50 text-slate-600"}`}
                                >
                                  {updatingAvailabilityId === person.id ? "Saving..." : person.available ? "Available" : "Unavailable"}
                                </button>
                                <button
                                  onClick={() => toggleStaff(person)}
                                  disabled={updatingStaffId !== null}
                                  className={`min-h-11 rounded-lg px-3 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${person.active ? "border border-slate-200 text-slate-600 hover:bg-rose-50 hover:text-rose-600" : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"}`}
                                >
                                  {updatingStaffId === person.id ? "Saving..." : person.active ? "Deactivate" : "Reactivate"}
                                </button>
                              </div>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                    {teamLoading && <p role="status" className="p-6 text-center text-xs text-slate-500">Loading team from profiles...</p>}
                    {!teamLoading && teamError && <p role="alert" className="m-4 rounded-xl border border-rose-100 bg-rose-50 p-4 text-xs text-rose-700">{teamError}</p>}
                    {!teamLoading && !teamError && !store.staff.length && (
                      <div className="py-10 text-center">
                        <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-400"><Icon name="calendar" size={18} /></span>
                        <p className="mt-3 text-sm font-semibold text-slate-700">No staff members yet</p>
                        <p className="mt-1 text-xs text-slate-500">Add your first team member to get started.</p>
                        <button onClick={() => setStaffModal("new")} className="mt-4 rounded-lg bg-[#172543] px-3.5 py-2 text-[11px] font-semibold text-white hover:bg-[#24375d]">
                          Add staff member
                        </button>
                      </div>
                    )}
                </section>
              </>
            )}

            {section === "Checklist" && (
              <div className="grid gap-5">
                <section className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm sm:p-6 lg:p-8">
                  <h2 className="text-base font-bold text-[#17233c]">Manage cleaning tasks</h2><p className="mt-1 text-xs leading-5 text-slate-500">Add, edit, or deactivate checklist tasks.</p>
                  {tasksLoading && <p role="status" className="mt-5 text-xs text-slate-500">Loading cleaning tasks...</p>}
                  {!tasksLoading && tasksError && <p role="alert" className="mt-5 rounded-xl border border-rose-100 bg-rose-50 p-4 text-xs text-rose-700">{tasksError}</p>}
                  {!tasksLoading && !tasksError && !store.tasks.length && <p className="mt-5 text-xs text-slate-500">No cleaning tasks yet. Add the first task to get started.</p>}
                  {!tasksLoading && !tasksError && <div className="mt-5 space-y-2">{store.tasks.map((task) => (
                    <div key={task.id} className="flex min-w-0 flex-col gap-3 rounded-xl border border-slate-100 p-3 sm:flex-row sm:items-center sm:gap-2">
                      <div className="min-w-0 flex-1">
                        <p className={`truncate text-xs font-semibold ${task.active ? "text-slate-800" : "text-slate-400"}`}>{task.label}</p>
                        {task.description && <p className="mt-1 line-clamp-2 text-[10px] leading-4 text-slate-500">{task.description}</p>}
                        <p className={`mt-1 text-[10px] ${task.active ? "text-emerald-700" : "text-slate-400"}`}>{task.active ? "Active" : "Inactive"}</p>
                      </div>
                      <div className="flex shrink-0 items-center justify-end gap-2 sm:justify-start">
                        <button type="button" onClick={() => setTaskModal(task)} disabled={updatingTaskId !== null} aria-label={`Edit ${task.label}`} className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-50"><Icon name="edit" size={14} /></button>
                        <button type="button" onClick={() => toggleCleaningTask(task)} disabled={updatingTaskId !== null} className={`min-h-10 whitespace-nowrap rounded-lg px-3 py-2 text-[10px] font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${task.active ? "text-slate-500 hover:bg-rose-50 hover:text-rose-600" : "text-emerald-700 hover:bg-emerald-50"}`}>{updatingTaskId === task.id ? "Saving..." : task.active ? "Deactivate" : "Activate"}</button>
                      </div>
                    </div>
                  ))}</div>}
                </section>
              </div>
            )}

            {section === "Reminders" && (
              <div className="grid gap-5 xl:grid-cols-[1fr_.9fr]">
                <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
                  <div className="flex items-start gap-4"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700"><Icon name="mail" size={20} /></span><div><h2 className="text-base font-bold text-[#17233c]">Duty day email reminders</h2><p className="mt-1 text-xs leading-5 text-slate-500">Send each assigned team member a reminder on the day of their cleaning duty.</p></div></div>
                  <form onSubmit={saveReminderSchedule} className="mt-4 flex flex-wrap items-end gap-3 rounded-xl border border-slate-100 bg-slate-50 p-4">
                    <label className="flex flex-1 flex-col gap-1.5 text-xs font-semibold text-slate-700">
                      Reminder time (Malaysia time)
                      <input
                        type="time"
                        required
                        value={reminderTimeDraft}
                        onChange={(event) => setReminderTimeDraft(event.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-800 outline-none focus:border-indigo-400"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={isSavingReminderTime || reminderTimeDraft === store.reminderTime}
                      className="rounded-lg bg-[#172543] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#24375d] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {isSavingReminderTime ? "Saving..." : "Save time"}
                    </button>
                  </form>
                  <div className="mt-5 divide-y divide-slate-100 rounded-xl border border-slate-100">
                    <div className="flex items-center justify-between px-4 py-3.5"><div><p className="text-xs font-semibold text-slate-700">Send time</p><p className="mt-1 text-[10px] text-slate-500">On each assigned duty day, Malaysia time</p></div><span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700"><Icon name="clock" size={14} />{formatTime(store.reminderTime)}</span></div>
                    <div className="flex items-center justify-between px-4 py-3.5"><div><p className="text-xs font-semibold text-slate-700">Duplicate protection</p><p className="mt-1 text-[10px] text-slate-500">Tracked per staff member and duty date</p></div><span className="rounded-full bg-slate-100 px-2.5 py-1 text-[9px] font-semibold text-slate-600">Enabled</span></div>
                    <div className="flex items-center justify-between px-4 py-3.5"><div><p className="text-xs font-semibold text-slate-700">Reminder includes</p><p className="mt-1 text-[10px] text-slate-500">Duty date, assigned team, and cleaning tasks</p></div><span className="text-[10px] font-semibold text-slate-500">{todayTasks.length} tasks</span></div>
                  </div>
                </section>
                <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6">
                  <h2 className="text-base font-bold text-[#17233c]">Reminder preview</h2><p className="mt-1 text-xs text-slate-500">A preview of the email assigned staff will receive.</p>
                  {todayDuty ? <div className="mt-5 overflow-hidden rounded-xl border border-slate-200">
                    <div className="flex items-center gap-2 bg-[#172543] px-4 py-3"><span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[#b8f26b] text-[9px] font-black text-[#172543]">DT</span><span className="text-xs font-semibold text-white">Your cleaning duty is today</span></div>
                    <div className="p-4"><p className="text-[10px] text-slate-400">To: {todayDuty.staffIds.map((id) => store.staff.find((person) => person.id === id)?.email).filter(Boolean).join(", ")}</p><p className="mt-4 text-xs font-bold text-slate-800">Hi team,</p><p className="mt-2 text-xs leading-5 text-slate-600">You’re scheduled for the office cleaning duty today, {formatDate(today, { weekday: "long", month: "long", day: "numeric" })}.</p><p className="mt-4 text-[10px] font-bold uppercase tracking-wider text-slate-500">Today’s cleaning tasks</p><ul className="mt-2 space-y-2">{todayTasks.map((task) => <li key={task.id} className="flex items-center gap-2 text-[11px] text-slate-600"><span className="h-1.5 w-1.5 rounded-full bg-indigo-400" />{task.label}</li>)}</ul><p className="mt-4 text-xs text-slate-600">Thanks for keeping our office fresh!</p></div>
                  </div> : <p className="mt-5 rounded-xl bg-slate-50 p-4 text-xs text-slate-500">Assign a team to today’s duty to preview a reminder.</p>}
                </section>
              </div>
            )}
          </main>
        </div>
      </div>

      {dutyModal && <Modal title={dutyModal.id ? "Edit cleaning duty" : "Assign cleaning duty"} className="max-w-3xl" onClose={() => setDutyModal(null)}>
        <form onSubmit={saveDuty} className="space-y-5">
          {!dutyModal.id && (
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={dutyModal.repeatWeekly}
                onChange={(event) => {
                  if (event.target.checked) {
                    const weekday = new Date(`${dutyModal.startDate}T00:00:00`).getDay();
                    setDutyModal({ ...dutyModal, repeatWeekly: true, repeatDays: [weekday] });
                  } else {
                    setDutyModal({
                      ...dutyModal,
                      repeatWeekly: false,
                      repeatDays: [],
                      endDate: dutyModal.startDate,
                    });
                  }
                }}
                className="h-4 w-4 rounded border-slate-300 accent-indigo-600"
              />
              Repeat weekly
            </label>
          )}
          <div className={dutyModal.repeatWeekly ? "grid gap-4 sm:grid-cols-2" : ""}>
            <label className="block">
              <span className="mb-2 block text-xs font-semibold text-slate-700">
                {dutyModal.id ? "Duty date" : "Start date"}
              </span>
              <input
                type="date"
                required
                value={dutyModal.startDate}
                onChange={(event) => {
                  const startDate = event.target.value;
                  setDutyModal({
                    ...dutyModal,
                    startDate,
                    endDate: dutyModal.repeatWeekly && dutyModal.endDate < startDate
                      ? startDate
                      : dutyModal.repeatWeekly ? dutyModal.endDate : startDate,
                  });
                }}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
              />
            </label>
            {dutyModal.repeatWeekly && (
              <label className="block">
                <span className="mb-2 block text-xs font-semibold text-slate-700">End date</span>
                <input
                  type="date"
                  required
                  min={dutyModal.startDate}
                max={getOneYearLater(dutyModal.startDate)}
                  value={dutyModal.endDate}
                  onChange={(event) => setDutyModal({ ...dutyModal, endDate: event.target.value })}
                  className="w-full rounded-xl border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                />
                <span className="mt-1 block text-[10px] text-slate-500">Repeat schedules can span up to one year.</span>
              </label>
            )}
          </div>
          {dutyModal.repeatWeekly && (
            <fieldset>
              <legend className="mb-2 text-xs font-semibold text-slate-700">Repeat on</legend>
              <div className="flex flex-wrap gap-2">
                {WEEK_DAYS.map(({ value, label }) => (
                  <label key={value} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={dutyModal.repeatDays.includes(value)}
                      onChange={(event) => setDutyModal({
                        ...dutyModal,
                        repeatDays: event.target.checked
                          ? [...dutyModal.repeatDays, value]
                          : dutyModal.repeatDays.filter((day) => day !== value),
                      })}
                      className="h-3.5 w-3.5 rounded border-slate-300 accent-indigo-600"
                    />
                    {label}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <div className="grid gap-4 md:grid-cols-2">
            <fieldset>
              <legend className="mb-2 text-xs font-semibold text-slate-700">
                Assign staff <span className="font-normal text-slate-400">(select at least 2)</span>
              </legend>
              <div className="max-h-64 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-2">
                {assignableStaff.map((person) => (
                  <label key={person.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2.5 hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={dutyModal.staffIds.includes(person.id)}
                      onChange={(event) => setDutyModal({
                        ...dutyModal,
                        staffIds: event.target.checked
                          ? [...dutyModal.staffIds, person.id]
                          : dutyModal.staffIds.filter((id) => id !== person.id),
                      })}
                      className="h-4 w-4 rounded border-slate-300 accent-indigo-600"
                    />
                    <Avatar name={person.name} size="h-8 w-8" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-semibold text-slate-800">{person.name}</span>
                      <span className="block truncate text-[10px] text-slate-500">{person.email}</span>
                    </span>
                  </label>
                ))}
                {!assignableStaff.length && <p className="p-4 text-xs text-slate-500">Mark team members available before creating a duty.</p>}
              </div>
              <p className="mt-2 text-[10px] text-slate-500">{dutyModal.staffIds.length} selected</p>
            </fieldset>
            <fieldset>
              <legend className="mb-2 text-xs font-semibold text-slate-700">
                Assign tasks <span className="font-normal text-slate-400">(select at least 1)</span>
              </legend>
              <div className="max-h-64 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-2">
                {activeTasks.map((task) => (
                  <label key={task.id} className="flex cursor-pointer items-start gap-2.5 rounded-lg px-2.5 py-2.5 hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={dutyModal.taskIds.includes(task.id)}
                      onChange={(event) => setDutyModal({
                        ...dutyModal,
                        taskIds: event.target.checked
                          ? [...dutyModal.taskIds, task.id]
                          : dutyModal.taskIds.filter((id) => id !== task.id),
                      })}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-indigo-600"
                    />
                    <span className="text-xs font-semibold text-slate-800">{task.label}</span>
                  </label>
                ))}
                {!activeTasks.length && <p className="p-4 text-xs text-slate-500">Add an active cleaning task before creating a duty.</p>}
              </div>
              <p className="mt-2 text-[10px] text-slate-500">{dutyModal.taskIds.length} selected</p>
            </fieldset>
          </div>
          <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
            {dutyModal.id ? <button type="button" onClick={async () => { const duty = store.duties.find((item) => item.id === dutyModal.id); if (duty && await deleteDuty(duty)) setDutyModal(null); }} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-semibold text-rose-600 hover:bg-rose-50 sm:justify-start"><Icon name="trash" size={14} />Remove duty</button> : <span className="hidden sm:block" />}
            <div className="grid grid-cols-2 gap-2 sm:flex"><button type="button" onClick={() => setDutyModal(null)} className="min-h-11 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 sm:px-4">Cancel</button><button type="submit" className="min-h-11 rounded-xl bg-[#172543] px-2 py-2.5 text-xs font-semibold text-white hover:bg-[#24375d] sm:px-4">{dutyModal.id ? "Save changes" : dutyModal.repeatWeekly ? "Assign recurring duties" : "Assign duty"}</button></div>
          </div>
        </form>
      </Modal>}

      {staffModal && <Modal title={staffModal === "new" ? "Add staff member" : "Edit staff member"} onClose={() => setStaffModal(null)}>
        <form key={staffModal === "new" ? "new" : staffModal.id} onSubmit={saveStaff} className="space-y-4">
          <label className="block"><span className="mb-2 block text-xs font-semibold text-slate-700">Full name</span><input name="fullName" required maxLength={100} autoComplete="name" defaultValue={staffModal === "new" ? "" : staffModal.name} placeholder="e.g. Alex Morgan" className="w-full rounded-xl border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" /></label>
          {staffModal === "new" && <label className="block"><span className="mb-2 block text-xs font-semibold text-slate-700">Staff ID</span><input name="staffId" required maxLength={10} placeholder="e.g. STF001" className="w-full rounded-xl border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" /></label>}
          <label className="block"><span className="mb-2 block text-xs font-semibold text-slate-700">Email</span><input name="email" required type="email" autoComplete="email" maxLength={25} defaultValue={staffModal === "new" ? "" : staffModal.email} placeholder="alex@company.com" className="w-full rounded-xl border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" /></label>
          {staffModal === "new" && <>
            <label className="block"><span className="mb-2 block text-xs font-semibold text-slate-700">Password</span><input name="password" required type="password" minLength={8} maxLength={72} autoComplete="new-password" className="w-full rounded-xl border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" /></label>
            <label className="block"><span className="mb-2 block text-xs font-semibold text-slate-700">Confirm password</span><input name="confirmPassword" required type="password" minLength={8} maxLength={72} autoComplete="new-password" className="w-full rounded-xl border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" /></label>
          </>}
          {staffFormMessage && <p role="alert" className="rounded-xl border border-rose-100 bg-rose-50 px-3.5 py-3 text-xs text-rose-700">{staffFormMessage}</p>}
          <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-4 sm:flex sm:justify-end"><button type="button" disabled={isSavingStaff} onClick={() => setStaffModal(null)} className="min-h-11 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 sm:px-4">Cancel</button><button type="submit" disabled={isSavingStaff} className="min-h-11 rounded-xl bg-[#172543] px-2 py-2.5 text-xs font-semibold text-white hover:bg-[#24375d] disabled:cursor-not-allowed disabled:opacity-60 sm:px-4">{isSavingStaff ? staffModal === "new" ? "Creating account..." : "Saving changes..." : staffModal === "new" ? "Create staff account" : "Save changes"}</button></div>
        </form>
      </Modal>}
      {taskModal && <Modal title={taskModal === "new" ? "Add cleaning task" : "Edit cleaning task"} onClose={() => { if (!isSavingTask) setTaskModal(null); }}>
        <form key={taskModal === "new" ? "new-task" : taskModal.id} onSubmit={saveCleaningTask} className="space-y-4">
          <label className="block">
            <span className="mb-2 block text-xs font-semibold text-slate-700">Task name</span>
            <input name="taskName" required maxLength={120} autoFocus defaultValue={taskModal === "new" ? "" : taskModal.label} placeholder="e.g. Wipe tables and shared surfaces" className="w-full rounded-xl border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" />
          </label>
          <label className="block">
            <span className="mb-2 block text-xs font-semibold text-slate-700">Description <span className="font-normal text-slate-400">(optional)</span></span>
            <textarea name="taskDescription" maxLength={500} rows={3} defaultValue={taskModal === "new" ? "" : taskModal.description} placeholder="Add any useful instructions for this task." className="w-full resize-y rounded-xl border border-slate-200 px-3.5 py-3 text-sm outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100" />
          </label>
          {taskFormMessage && <p role="alert" className="rounded-xl border border-rose-100 bg-rose-50 px-3.5 py-3 text-xs text-rose-700">{taskFormMessage}</p>}
          <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-4 sm:flex sm:justify-end">
            <button type="button" disabled={isSavingTask} onClick={() => setTaskModal(null)} className="min-h-11 rounded-xl border border-slate-200 px-3 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 sm:px-4">Cancel</button>
            <button type="submit" disabled={isSavingTask} className="min-h-11 rounded-xl bg-[#172543] px-2 py-2.5 text-xs font-semibold text-white hover:bg-[#24375d] disabled:cursor-not-allowed disabled:opacity-60 sm:px-4">{isSavingTask ? "Saving task..." : taskModal === "new" ? "Add task" : "Save changes"}</button>
          </div>
        </form>
      </Modal>}
      {toast && <div role="status" className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-[#172543] px-4 py-3 text-xs font-semibold text-white shadow-xl lg:bottom-6">{toast}</div>}
    </div>
  );
}

function StatCard({ label, value, note, icon, tone }: { label: string; value: number; note: string; icon: string; tone: string }) {
  const tones: Record<string, string> = { lime: "bg-[#f0f9e7] text-[#598331]", blue: "bg-[#edf4ff] text-[#4779d7]", purple: "bg-[#f3efff] text-[#8064cb]", amber: "bg-[#fff5e8] text-[#c48330]" };
  return <div className="min-w-0 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm sm:p-5"><div className="flex min-w-0 items-start justify-between gap-2"><div className="min-w-0"><p className="text-[11px] font-medium text-slate-500">{label}</p><p className="mt-2 text-2xl font-bold leading-none tracking-tight text-[#17233c] sm:text-[27px]">{value}</p></div><span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${tones[tone]}`}><Icon name={icon} size={17} /></span></div><p className="mt-3 text-[10px] text-slate-400">{note}</p></div>;
}

function ProgressBar({ value, total }: { value: number; total: number }) {
  const percent = total ? Math.min(100, Math.round((value / total) * 100)) : 0;
  return <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#9fe451] transition-all" style={{ width: `${percent}%` }} /></div>;
}

function UpcomingDuty({ duty, staff, index, onClick }: { duty: Duty; staff: Staff[]; index: number; onClick: () => void }) {
  const assigned = duty.staffIds.map((id) => staff.find((person) => person.id === id)).filter((person): person is Staff => Boolean(person));
  const colors = ["bg-indigo-100 text-indigo-700", "bg-emerald-100 text-emerald-700", "bg-amber-100 text-amber-700", "bg-rose-100 text-rose-700"];
  return <button onClick={onClick} className="flex w-full items-center gap-3 rounded-xl p-2.5 text-left transition hover:bg-slate-50"><span className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl bg-[#f4f6fb]"><span className="text-[9px] font-bold uppercase text-slate-400">{formatDate(duty.date, { month: "short" })}</span><span className="text-sm font-bold leading-4 text-[#17233c]">{new Date(`${duty.date}T12:00:00`).getDate()}</span></span><span className="min-w-0 flex-1"><span className="block text-xs font-semibold text-slate-800">{formatDate(duty.date, { weekday: "long" })}</span><span className="mt-1 block truncate text-[10px] text-slate-500">{assigned.map((person) => person.name.split(" ")[0]).join(" & ") || "No team assigned"}</span></span><span className="flex -space-x-2">{assigned.slice(0, 3).map((person, i) => <Avatar key={person.id} name={person.name} color={colors[(index + i) % colors.length]} size="h-7 w-7" />)}</span><Icon name="chevron" size={15} /></button>;
}

function TaskRow({ task, done, onToggle, large = false }: { task: CleaningTask; done: boolean; onToggle: () => void; large?: boolean }) {
  return <label className={`flex cursor-pointer items-start gap-3 rounded-xl transition ${large ? "border border-slate-100 px-4 py-3.5 hover:bg-slate-50" : "px-2 py-2.5 hover:bg-slate-50"}`}><input type="checkbox" checked={done} onChange={onToggle} className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-indigo-600" /><span className="min-w-0 flex-1"><span className={`block text-xs ${done ? "text-slate-400 line-through" : "font-medium text-slate-700"}`}>{task.label}</span>{task.description && <span className="mt-1 block text-[10px] leading-4 text-slate-500">{task.description}</span>}</span>{done && <span className="text-[9px] font-semibold text-emerald-600">Done</span>}</label>;
}

function EmptyState({ title, text, action, onClick }: { title: string; text: string; action: string; onClick: () => void }) {
  return <div className="py-10 text-center"><span className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-400"><Icon name="calendar" size={18} /></span><p className="mt-3 text-sm font-semibold text-slate-700">{title}</p><p className="mt-1 text-xs text-slate-500">{text}</p><button onClick={onClick} className="mt-4 rounded-lg bg-[#172543] px-3.5 py-2 text-[11px] font-semibold text-white hover:bg-[#24375d]">{action}</button></div>;
}

function CalendarView({ mode, selectedDate, today, duties, staff, onSelect, onAdd, onEdit }: { mode: "Day" | "Week" | "Month"; selectedDate: string; today: string; duties: Duty[]; staff: Staff[]; onSelect: (date: string) => void; onAdd: (date: string) => void; onEdit: (duty: Duty) => void }) {
  const selected = new Date(`${selectedDate}T12:00:00`);
  const start = new Date(selected);
  if (mode === "Week") start.setDate(selected.getDate() - selected.getDay() + 1);
  if (mode === "Month") { start.setDate(1); start.setDate(start.getDate() - ((start.getDay() + 6) % 7)); }
  const count = mode === "Day" ? 1 : mode === "Week" ? 7 : 42;
  const dates = Array.from({ length: count }, (_, i) => {
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    return dateKey(date);
  });
  if (mode === "Day") {
    const dayDuties = duties.filter((item) => item.date === selectedDate);
    return <div>
      <div className="mb-5 rounded-xl bg-[#f7f8fc] p-4"><p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Selected day</p><p className="mt-1 text-lg font-bold text-[#17233c]">{formatDate(selectedDate, { weekday: "long", month: "long", day: "numeric", year: "numeric" })}</p></div>
      {dayDuties.length ? <div className="space-y-3">
        {dayDuties.map((duty, dutyIndex) => {
          const assigned = duty.staffIds.map((id) => staff.find((person) => person.id === id)).filter((person): person is Staff => Boolean(person));
          return <div key={duty.id} className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><p className="text-sm font-bold text-slate-800">Duty assignment {dutyIndex + 1}</p><p className="mt-1 text-xs text-slate-500">{assigned.length} team members assigned · {duty.taskIds.length} tasks</p></div>
              <button onClick={() => onEdit(duty)} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] font-semibold text-slate-600 hover:text-indigo-700"><Icon name="edit" size={13} />Edit assignment</button>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">{assigned.map((person) => <span key={person.id} className="inline-flex items-center gap-2 rounded-full bg-white py-1 pl-1 pr-3 text-[11px] font-semibold text-slate-700"><Avatar name={person.name} size="h-6 w-6" />{person.name}</span>)}</div>
          </div>;
        })}
      </div> : <EmptyState title="Nothing scheduled" text="Assign at least two active staff members to this date." action="Assign cleaning team" onClick={() => onAdd(selectedDate)} />}
    </div>;
  }
  const weekDays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return <div className={mode === "Month" ? "grid grid-cols-7 border-l border-t border-slate-100" : "grid grid-cols-1 gap-2 md:grid-cols-7"}>
    {mode === "Month" && weekDays.map((day) => <div key={day} className="border-b border-r border-slate-100 px-0.5 py-2 text-center text-[8px] font-bold uppercase text-slate-400 sm:px-2 sm:text-[10px]">{day}</div>)}
    {dates.map((date) => {
      const dayDuties = duties.filter((item) => item.date === date);
      const isOutside = mode === "Month" && new Date(`${date}T12:00:00`).getMonth() !== selected.getMonth();
      return <div key={date} className={`${mode === "Month" ? "min-h-[76px] border-b border-r border-slate-100 p-1 sm:min-h-[112px] sm:p-2" : "min-h-[190px] rounded-xl border border-slate-100 p-3"} ${isOutside ? "bg-slate-50/70" : "bg-white"} ${date === selectedDate ? "ring-2 ring-inset ring-indigo-300" : ""} ${mode === "Week" ? "hover:border-indigo-200 hover:bg-indigo-50/30" : ""}`}>
        <div className="flex items-center justify-between"><button onClick={(event) => { event.stopPropagation(); onSelect(date); }} className={`flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-semibold sm:h-7 sm:w-7 sm:text-xs ${date === today ? "bg-[#172543] text-white" : isOutside ? "text-slate-300" : "text-slate-600"}`}>{new Date(`${date}T12:00:00`).getDate()}</button>{mode === "Week" && <button onClick={(event) => { event.stopPropagation(); onAdd(date); }} aria-label={`Add duty on ${date}`} className="flex h-6 w-6 items-center justify-center rounded-md text-slate-300 hover:bg-indigo-100 hover:text-indigo-700"><Icon name="plus" size={14} /></button>}</div>
        {dayDuties.length ? <div className="mt-2 space-y-1.5">
          {dayDuties.map((duty, dutyIndex) => {
            const assigned = duty.staffIds.map((id) => staff.find((person) => person.id === id)).filter((person): person is Staff => Boolean(person));
            return <button key={duty.id} onClick={(event) => { event.stopPropagation(); onEdit(duty); }} className={`w-full min-w-0 rounded-lg bg-[#eff5e7] p-2 text-left hover:bg-[#e6f1d8] ${mode === "Month" ? "p-1 sm:p-1.5" : ""}`}>
              <span className="block text-[8px] font-bold text-[#527337] sm:text-[9px]">Duty {dutyIndex + 1}</span>
              <span className="mt-1 block truncate text-[9px] font-semibold text-slate-700 sm:text-[10px]">{assigned.map((person) => person.name.split(" ")[0]).join(", ")}</span>
              {mode === "Week" && <span className="mt-1 block text-[9px] text-slate-500">{duty.completedTaskIds.filter((id) => duty.taskIds.includes(id)).length}/{duty.taskIds.length} tasks done</span>}
            </button>;
          })}
        </div> : mode === "Week" && <button onClick={(event) => { event.stopPropagation(); onAdd(date); }} className="mt-3 text-[10px] text-slate-300 hover:text-indigo-600">+ Add duty</button>}
      </div>;
    })}
  </div>;
}

function Modal({ title, onClose, children, className = "max-w-md" }: { title: string; onClose: () => void; children: ReactNode; className?: string }) {
  return <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#101b36]/45 px-3 py-3 backdrop-blur-sm sm:px-4 sm:py-6" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section role="dialog" aria-modal="true" aria-labelledby="modal-title" className={`max-h-[calc(100dvh-1.5rem)] w-full ${className} overscroll-contain overflow-y-auto rounded-2xl bg-white p-4 shadow-2xl sm:max-h-[calc(100vh-3rem)] sm:p-6`}><div className="mb-4 flex items-center justify-between gap-3 sm:mb-5"><h2 id="modal-title" className="text-base font-bold text-[#17233c]">{title}</h2><button type="button" onClick={onClose} aria-label="Close dialog" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"><Icon name="close" size={17} /></button></div>{children}</section></div>;
}
