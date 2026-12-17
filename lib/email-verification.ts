import "server-only";

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { createHash, randomBytes } from "node:crypto";

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  })[character] ?? character);
}

export async function prepareEmailVerification(fullName: string, email: string) {
  const { env } = await getCloudflareContext({ async: true });
  const sender = env.VERIFICATION_FROM_EMAIL?.trim();
  const appUrl = env.APP_URL?.trim();
  if (!env.EMAIL) {
    throw new Error("The Cloudflare Email Service binding is not configured.");
  }
  if (!sender || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sender)) {
    throw new Error("Set VERIFICATION_FROM_EMAIL to a valid, onboarded sender address.");
  }

  let verificationUrl: URL;
  try {
    const baseUrl = new URL(appUrl);
    if (
      (baseUrl.protocol !== "https:" && !(baseUrl.protocol === "http:" && baseUrl.hostname === "localhost")) ||
      baseUrl.username ||
      baseUrl.password
    ) {
      throw new Error("APP_URL must use HTTPS, except for localhost development.");
    }
    verificationUrl = new URL("/verify-email", baseUrl);
  } catch (error) {
    const message = error instanceof Error ? error.message : "APP_URL is invalid.";
    throw new Error(`Configure APP_URL before sending verification email: ${message}`);
  }

  const token = randomBytes(32).toString("base64url");
  verificationUrl.searchParams.set("token", token);
  const tokenHash = createHash("sha256").update(token).digest("hex");
  const displayName = fullName.replace(/[\r\n]/g, " ").trim();

  return {
    tokenHash,
    async send() {
      await env.EMAIL.send({
        from: sender,
        to: email,
        subject: "Verify your Duty Track email address",
        html: `<p>Hi ${escapeHtml(displayName)},</p><p>An administrator registered you for Duty Track. Verify this email address to sign in:</p><p><a href="${verificationUrl.toString()}">Verify email address</a></p><p>If you did not expect this email, you can ignore it.</p><p>Thank you,<br>Duty Track</p>`,
        text: `Hi ${displayName},\n\nAn administrator registered you for Duty Track. Verify this email address to sign in:\n${verificationUrl.toString()}\n\nIf you did not expect this email, you can ignore it.\n\nThank you,\nDuty Track`,
      });
    },
  };
}
