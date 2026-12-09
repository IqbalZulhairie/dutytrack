import "server-only";

import { getCloudflareContext } from "@opennextjs/cloudflare";

export {
  batch,
  createId,
  execute,
  isUniqueConstraintError,
  isValidId,
  query,
} from "./d1";
export type { SqlStatement, SqlValue } from "./d1";

export async function getDb(): Promise<D1Database> {
  const { env } = await getCloudflareContext({ async: true });
  if (!env.DB) throw new Error("The Cloudflare D1 binding 'DB' is not configured.");
  return env.DB;
}
