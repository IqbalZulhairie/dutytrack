CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY NOT NULL,
  role_name TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_roles_role_name
  ON roles (LOWER(role_name));

CREATE TABLE IF NOT EXISTS profiles (
  id INTEGER PRIMARY KEY NOT NULL,
  full_name TEXT NOT NULL,
  staff_id TEXT UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  role_id INTEGER NOT NULL,
  email_verified INTEGER NOT NULL DEFAULT 1 CHECK (email_verified IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  is_available INTEGER NOT NULL DEFAULT 1 CHECK (is_available IN (0, 1)),
  FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS email_verification_tokens (
  id INTEGER PRIMARY KEY NOT NULL,
  user_id INTEGER NOT NULL UNIQUE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (user_id) REFERENCES profiles (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES profiles (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id);

CREATE TABLE IF NOT EXISTS cleaning_tasks (
  id INTEGER PRIMARY KEY NOT NULL,
  task_name TEXT NOT NULL,
  description TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

CREATE TABLE IF NOT EXISTS duty_schedules (
  id INTEGER PRIMARY KEY NOT NULL,
  duty_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Scheduled'
    CHECK (status IN ('Scheduled', 'Completed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_duty_schedules_date
  ON duty_schedules (duty_date, id);

CREATE TABLE IF NOT EXISTS duty_assignments (
  id INTEGER PRIMARY KEY NOT NULL,
  schedule_id INTEGER NOT NULL,
  staff_id INTEGER NOT NULL,
  assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (schedule_id, staff_id),
  FOREIGN KEY (schedule_id) REFERENCES duty_schedules (id) ON DELETE RESTRICT,
  FOREIGN KEY (staff_id) REFERENCES profiles (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_duty_assignments_staff
  ON duty_assignments (staff_id, schedule_id);

CREATE TABLE IF NOT EXISTS schedule_tasks (
  id INTEGER PRIMARY KEY NOT NULL,
  schedule_id INTEGER NOT NULL,
  task_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending', 'Completed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (schedule_id, task_id),
  FOREIGN KEY (schedule_id) REFERENCES duty_schedules (id) ON DELETE RESTRICT,
  FOREIGN KEY (task_id) REFERENCES cleaning_tasks (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_schedule_tasks_task
  ON schedule_tasks (task_id, schedule_id);

CREATE TABLE IF NOT EXISTS duty_reminder_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  reminder_time TEXT NOT NULL DEFAULT '08:00:00'
);

INSERT OR IGNORE INTO duty_reminder_settings (id, reminder_time)
VALUES (1, '08:00:00');

CREATE TABLE IF NOT EXISTS duty_reminder_deliveries (
  id INTEGER PRIMARY KEY NOT NULL,
  duty_id INTEGER NOT NULL,
  staff_id INTEGER NOT NULL,
  duty_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sending', 'sent', 'failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_error TEXT,
  sent_at TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (duty_id, staff_id),
  FOREIGN KEY (duty_id) REFERENCES duty_schedules (id) ON DELETE RESTRICT,
  FOREIGN KEY (staff_id) REFERENCES profiles (id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_duty_reminder_date_status
  ON duty_reminder_deliveries (duty_date, status);
