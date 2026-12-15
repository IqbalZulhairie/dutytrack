PRAGMA foreign_keys = OFF;

CREATE TABLE IF NOT EXISTS roles_new (
  id INTEGER PRIMARY KEY NOT NULL,
  role_name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS profiles_new (
  id INTEGER PRIMARY KEY NOT NULL,
  full_name TEXT NOT NULL,
  staff_id TEXT UNIQUE,
  email TEXT NOT NULL UNIQUE,
  password TEXT NOT NULL,
  role_id INTEGER NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS sessions_new (
  id INTEGER PRIMARY KEY NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  user_id INTEGER NOT NULL,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (user_id) REFERENCES profiles (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS cleaning_tasks_new (
  id INTEGER PRIMARY KEY NOT NULL,
  task_name TEXT NOT NULL,
  description TEXT,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1))
);

CREATE TABLE IF NOT EXISTS duty_schedules_new (
  id INTEGER PRIMARY KEY NOT NULL,
  duty_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Scheduled'
    CHECK (status IN ('Scheduled', 'Completed')),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS duty_assignments_new (
  id INTEGER PRIMARY KEY NOT NULL,
  schedule_id INTEGER NOT NULL,
  staff_id INTEGER NOT NULL,
  assigned_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (schedule_id, staff_id),
  FOREIGN KEY (schedule_id) REFERENCES duty_schedules (id) ON DELETE RESTRICT,
  FOREIGN KEY (staff_id) REFERENCES profiles (id) ON DELETE RESTRICT
);

CREATE TABLE IF NOT EXISTS schedule_tasks_new (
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

CREATE TABLE IF NOT EXISTS duty_reminder_deliveries_new (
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

INSERT OR IGNORE INTO roles_new (id, role_name)
SELECT CAST(id AS INTEGER), role_name FROM roles;

INSERT OR IGNORE INTO cleaning_tasks_new (id, task_name, description, is_active)
SELECT CAST(id AS INTEGER), task_name, description, is_active FROM cleaning_tasks;

INSERT OR IGNORE INTO duty_schedules_new (id, duty_date, status, created_at)
SELECT CAST(id AS INTEGER), duty_date, status, created_at FROM duty_schedules;

INSERT OR IGNORE INTO profiles_new (id, full_name, staff_id, email, password, role_id, is_active)
SELECT CAST(id AS INTEGER), full_name, staff_id, email, password, CAST(role_id AS INTEGER), is_active
FROM profiles;

INSERT OR IGNORE INTO sessions_new (id, token_hash, user_id, expires_at)
SELECT CAST(id AS INTEGER), token_hash, CAST(user_id AS INTEGER), expires_at FROM sessions;

INSERT OR IGNORE INTO duty_assignments_new (id, schedule_id, staff_id, assigned_at)
SELECT CAST(id AS INTEGER), CAST(schedule_id AS INTEGER), CAST(staff_id AS INTEGER), assigned_at
FROM duty_assignments;

INSERT OR IGNORE INTO schedule_tasks_new (id, schedule_id, task_id, status, created_at)
SELECT CAST(id AS INTEGER), CAST(schedule_id AS INTEGER), CAST(task_id AS INTEGER), status, created_at
FROM schedule_tasks;

INSERT OR IGNORE INTO duty_reminder_deliveries_new
  (duty_id, staff_id, duty_date, status, attempt_count, last_error, sent_at, updated_at)
SELECT CAST(duty_id AS INTEGER), CAST(staff_id AS INTEGER), duty_date, status,
  attempt_count, last_error, sent_at, updated_at
FROM duty_reminder_deliveries;

DROP TABLE duty_reminder_deliveries;
ALTER TABLE duty_reminder_deliveries_new RENAME TO duty_reminder_deliveries;

DROP TABLE schedule_tasks;
ALTER TABLE schedule_tasks_new RENAME TO schedule_tasks;

DROP TABLE duty_assignments;
ALTER TABLE duty_assignments_new RENAME TO duty_assignments;

DROP TABLE sessions;
ALTER TABLE sessions_new RENAME TO sessions;

DROP TABLE profiles;
ALTER TABLE profiles_new RENAME TO profiles;

DROP TABLE cleaning_tasks;
ALTER TABLE cleaning_tasks_new RENAME TO cleaning_tasks;

DROP TABLE duty_schedules;
ALTER TABLE duty_schedules_new RENAME TO duty_schedules;

DROP TABLE roles;
ALTER TABLE roles_new RENAME TO roles;

CREATE UNIQUE INDEX IF NOT EXISTS uq_roles_role_name
  ON roles (LOWER(role_name));
CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_duty_schedules_date
  ON duty_schedules (duty_date, id);
CREATE INDEX IF NOT EXISTS idx_duty_assignments_staff
  ON duty_assignments (staff_id, schedule_id);
CREATE INDEX IF NOT EXISTS idx_schedule_tasks_task
  ON schedule_tasks (task_id, schedule_id);
CREATE INDEX IF NOT EXISTS idx_duty_reminder_date_status
  ON duty_reminder_deliveries (duty_date, status);

PRAGMA foreign_keys = ON;
