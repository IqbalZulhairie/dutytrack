import nextEnv from "@next/env";
import mysql from "mysql2/promise";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
nextEnv.loadEnvConfig(projectRoot);

const outputArgument = process.argv.find((argument) => argument.startsWith("--output="));
const outputPath = outputArgument
  ? path.resolve(projectRoot, outputArgument.slice("--output=".length))
  : path.join(projectRoot, "database", "d1-import.sql");

const tables = [
  {
    name: "roles",
    columns: ["id", "role_name"],
    stringColumns: ["id"],
  },
  {
    name: "profiles",
    columns: ["id", "full_name", "staff_id", "email", "password", "role_id", "is_active"],
    stringColumns: ["id", "staff_id", "role_id"],
  },
  {
    name: "cleaning_tasks",
    columns: ["id", "task_name", "description", "is_active"],
    stringColumns: ["id"],
  },
  {
    name: "duty_schedules",
    columns: ["id", "duty_date", "status", "created_at"],
    stringColumns: ["id"],
  },
  {
    name: "duty_assignments",
    columns: ["id", "schedule_id", "staff_id", "assigned_at"],
    stringColumns: ["id", "schedule_id", "staff_id"],
  },
  {
    name: "schedule_tasks",
    columns: ["id", "schedule_id", "task_id", "status", "created_at"],
    stringColumns: ["id", "schedule_id", "task_id"],
  },
  {
    name: "sessions",
    columns: ["id", "token_hash", "user_id", "expires_at"],
    stringColumns: ["id", "user_id"],
  },
  {
    name: "duty_reminder_settings",
    columns: ["id", "reminder_time"],
    stringColumns: [],
    upsert: true,
  },
  {
    name: "duty_reminder_deliveries",
    columns: [
      "id",
      "duty_id",
      "staff_id",
      "duty_date",
      "status",
      "attempt_count",
      "last_error",
      "sent_at",
      "updated_at",
    ],
    stringColumns: ["id", "duty_id", "staff_id"],
  },
];

function sqlValue(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "NULL";
  if (typeof value === "boolean") return value ? "1" : "0";
  const text = value instanceof Date ? value.toISOString().replace("T", " ").replace("Z", "") : String(value);
  return `'${text.replace(/'/g, "''")}'`;
}

function databaseConfig() {
  const { MYSQL_HOST, MYSQL_PORT, MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE } = process.env;
  const port = Number(MYSQL_PORT);
  if (
    !MYSQL_HOST ||
    !MYSQL_PORT ||
    !MYSQL_USER ||
    !MYSQL_DATABASE ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535
  ) {
    throw new Error("Configure MYSQL_HOST, MYSQL_PORT, MYSQL_USER, MYSQL_PASSWORD, and MYSQL_DATABASE in .env.local.");
  }
  return {
    host: MYSQL_HOST,
    port,
    user: MYSQL_USER,
    password: MYSQL_PASSWORD || "",
    database: MYSQL_DATABASE,
    dateStrings: true,
    timezone: "Z",
  };
}

async function exportData() {
  const connection = await mysql.createConnection(databaseConfig());
  const statements = [
    "-- Sensitive export of Duty Track data. Import only into the intended D1 database.",
  ];
  const counts = [];

  try {
    for (const table of tables) {
      const [rows] = await connection.query(
        `SELECT ${table.columns.map((column) => `\`${column}\``).join(", ")} FROM \`${table.name}\``,
      );
      counts.push(`${table.name}: ${rows.length}`);
      for (const row of rows) {
        const values = table.columns.map((column) => {
          const value = row[column];
          return table.stringColumns.includes(column) && value !== null
            ? sqlValue(String(value))
            : sqlValue(value);
        });
        const conflict = table.upsert
          ? ` ON CONFLICT ("id") DO UPDATE SET "reminder_time" = excluded."reminder_time"`
          : "";
        statements.push(
          `INSERT INTO "${table.name}" (${table.columns.map((column) => `"${column}"`).join(", ")}) VALUES (${values.join(", ")})${conflict};`,
        );
      }
    }
  } finally {
    await connection.end();
  }

  await writeFile(outputPath, `${statements.join("\n")}\n`, { flag: "wx" });
  console.info(`Exported ${counts.join(", ")} to ${path.relative(projectRoot, outputPath)}.`);
  console.info("The export contains personal data and password hashes; do not commit or share it.");
}

exportData().catch((error) => {
  console.error(error instanceof Error ? error.message : "MySQL-to-D1 export failed.");
  process.exitCode = 1;
});
