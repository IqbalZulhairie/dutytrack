import "server-only";

import { getCloudflareContext } from "@opennextjs/cloudflare";

type DestinationAddress = {
  email: string;
  verified: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readDestinationAddress(value: unknown): DestinationAddress {
  if (
    !isRecord(value) ||
    typeof value.email !== "string" ||
    (value.verified !== null && typeof value.verified !== "string")
  ) {
    throw new Error("Cloudflare returned an invalid destination-address response.");
  }
  return { email: value.email, verified: value.verified };
}

function getApiError(payload: unknown, status: number) {
  if (isRecord(payload) && Array.isArray(payload.errors)) {
    const messages = payload.errors
      .filter(isRecord)
      .map((error) => error.message)
      .filter((message): message is string => typeof message === "string");
    if (messages.length) return messages.join(" ");
  }
  return `Cloudflare Email Routing API returned HTTP ${status}.`;
}

async function requestCloudflareApi(
  url: URL,
  apiToken: string,
  init: RequestInit = {},
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${apiToken}`);
    headers.set("Content-Type", "application/json");
    response = await fetch(url, {
      ...init,
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Network request failed.";
    throw new Error(`Could not connect to Cloudflare Email Routing API: ${message}`);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Cloudflare Email Routing API returned unreadable JSON (HTTP ${response.status}).`);
  }

  if (!response.ok || !isRecord(payload) || payload.success !== true) {
    throw new Error(getApiError(payload, response.status));
  }
  return payload;
}

export async function ensureCloudflareDestinationAddress(email: string) {
  const { env } = await getCloudflareContext({ async: true });
  const accountId = env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const apiToken = env.CLOUDFLARE_API_TOKEN?.trim();
  if (!accountId || !/^[\da-f]{32}$/i.test(accountId)) {
    throw new Error("Set CLOUDFLARE_ACCOUNT_ID to the 32-character Cloudflare account ID.");
  }
  if (!apiToken) {
    throw new Error("Set CLOUDFLARE_API_TOKEN with Email Routing Addresses read/write permission.");
  }

  const apiUrl = new URL(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/email/routing/addresses`,
  );
  const perPage = 100;
  const firstPageUrl = new URL(apiUrl);
  firstPageUrl.searchParams.set("page", "1");
  firstPageUrl.searchParams.set("per_page", String(perPage));

  const firstPagePayload = await requestCloudflareApi(firstPageUrl, apiToken);
  if (!Array.isArray(firstPagePayload.result)) {
    throw new Error("Cloudflare returned an invalid destination-address list.");
  }
  const firstPageResult = firstPagePayload.result;
  const resultInfo = isRecord(firstPagePayload.result_info)
    ? firstPagePayload.result_info
    : {};
  const totalPages =
    typeof resultInfo.total_pages === "number" && resultInfo.total_pages >= 1
      ? resultInfo.total_pages
      : 1;

  const findEmail = (items: unknown[]) => items
    .map(readDestinationAddress)
    .find((address) => address.email.toLowerCase() === email.toLowerCase());
  const existing = findEmail(firstPageResult);
  if (existing) return { verified: Boolean(existing.verified) };

  for (let page = 2; page <= totalPages; page += 1) {
    const pageUrl = new URL(apiUrl);
    pageUrl.searchParams.set("page", String(page));
    pageUrl.searchParams.set("per_page", String(perPage));
    const pagePayload = await requestCloudflareApi(pageUrl, apiToken);
    if (!Array.isArray(pagePayload.result)) {
      throw new Error("Cloudflare returned an invalid destination-address list.");
    }
    const address = findEmail(pagePayload.result);
    if (address) return { verified: Boolean(address.verified) };
  }

  const createdPayload = await requestCloudflareApi(apiUrl, apiToken, {
    method: "POST",
    body: JSON.stringify({ email }),
  });
  const created = readDestinationAddress(createdPayload.result);
  return { verified: Boolean(created.verified) };
}
