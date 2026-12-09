import { getCloudflareContext } from "@opennextjs/cloudflare";

const DEFAULT_TIMEZONE = process.env.REMINDER_TIMEZONE || "Asia/Kuala_Lumpur";

export async function getDateKey(date = new Date(), requestedTimeZone?: string) {
  const { env } = await getCloudflareContext({ async: true });
  const timeZone = requestedTimeZone || env.REMINDER_TIMEZONE || DEFAULT_TIMEZONE;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}
