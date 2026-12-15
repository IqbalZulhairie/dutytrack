export type SqlValue = string | number | null;

export type SqlStatement = {
  sql: string;
  values?: SqlValue[];
};

function prepare(db: D1Database, sql: string, values: SqlValue[] = []) {
  const statement = db.prepare(sql);
  return values.length ? statement.bind(...values) : statement;
}

export async function query<T>(
  db: D1Database,
  sql: string,
  values: SqlValue[] = [],
): Promise<T[]> {
  const result = await prepare(db, sql, values).all<T>();
  if (!result.success) throw new Error("The D1 query did not complete successfully.");
  return result.results;
}

export async function execute(
  db: D1Database,
  sql: string,
  values: SqlValue[] = [],
): Promise<D1Result> {
  const result = await prepare(db, sql, values).run();
  if (!result.success) throw new Error("The D1 statement did not complete successfully.");
  return result;
}

export async function batch(
  db: D1Database,
  statements: SqlStatement[],
): Promise<D1Result[]> {
  if (!statements.length) return [];
  const results = await db.batch(
    statements.map(({ sql, values }) => prepare(db, sql, values)),
  );
  if (results.some((result) => !result.success)) {
    throw new Error("The D1 transaction did not complete successfully.");
  }
  return results;
}

export function createId(): null {
  return null;
}

export function isValidId(value: unknown): value is string | number {
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value > 0;
  }
  return typeof value === "string" && /^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value));
}

export function isUniqueConstraintError(error: unknown) {
  return error instanceof Error && /UNIQUE constraint failed/i.test(error.message);
}
