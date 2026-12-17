"use server";

import { getCurrentUser, hashPassword } from "@/lib/auth";
import { execute, getDb, isUniqueConstraintError, query } from "@/lib/db";
import { ensureCloudflareDestinationAddress } from "@/lib/cloudflare-destination-addresses";
import { prepareEmailVerification } from "@/lib/email-verification";

export type RegisterUserState = {
  status: "idle" | "success" | "error";
  message: string;
  createdUser?: { id: string; fullName: string; staffId: string; email: string };
};

function readField(formData: FormData, name: string, trim = true) {
  const value = formData.get(name);
  if (typeof value !== "string") return "";
  return trim ? value.trim() : value;
}

export async function registerUser(
  _previousState: RegisterUserState,
  formData: FormData,
): Promise<RegisterUserState> {
  void _previousState;

  const currentUser = await getCurrentUser();
  if (!currentUser) {
    return { status: "error", message: "Sign in to register users." };
  }
  if (currentUser.role !== "admin") {
    return { status: "error", message: "Only administrators can register staff accounts." };
  }

  const fullName = readField(formData, "fullName");
  const staffId = readField(formData, "staffId");
  const email = readField(formData, "email").toLowerCase();
  const password = readField(formData, "password", false);
  const confirmPassword = readField(formData, "confirmPassword", false);

  if (!fullName || fullName.length > 100) {
    return { status: "error", message: "Enter a name between 1 and 100 characters." };
  }
  if (!staffId || staffId.length > 10) {
    return { status: "error", message: "Enter a staff ID between 1 and 10 characters." };
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 25) {
    return { status: "error", message: "Enter a valid email address." };
  }
  if (password.length < 8 || password.length > 128 || Buffer.byteLength(password, "utf8") > 72) {
    return { status: "error", message: "Password must contain between 8 and 72 UTF-8 bytes." };
  }
  if (password !== confirmPassword) {
    return { status: "error", message: "The passwords do not match." };
  }

  let verification: Awaited<ReturnType<typeof prepareEmailVerification>>;
  try {
    verification = await prepareEmailVerification(fullName, email);
  } catch (error) {
    const message = error instanceof Error ? error.message : "APP_URL is invalid.";
    return { status: "error", message: `Could not prepare staff email verification: ${message}` };
  }
  try {
    const destination = await ensureCloudflareDestinationAddress(email);
    if (!destination.verified) {
      return {
        status: "error",
        message: `This email is not verified as a Cloudflare destination address. Ask the staff member to verify Cloudflare's email (or resend it from Cloudflare), then submit this form again.`,
      };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Cloudflare API request failed.";
    return { status: "error", message: `Could not add the staff email to Cloudflare: ${message}` };
  }

  let userId: string | null = null;
  let db: D1Database | null = null;

  try {
    const passwordHash = await hashPassword(password);
    db = await getDb();
    const roleRows = await query<{ id: string }>(
      db,
      "SELECT id FROM roles WHERE LOWER(role_name) = 'staff' LIMIT 1",
    );
    if (!roleRows[0]) return { status: "error", message: "The Staff role is missing from the roles table." };

    const insertedRows = await query<{ id: number }>(
      db,
      `INSERT INTO profiles (full_name, staff_id, email, password, role_id, email_verified, is_active)
       VALUES (?, ?, ?, ?, ?, 0, 1)
       RETURNING id`,
      [fullName, staffId, email, passwordHash, roleRows[0].id],
    );
    if (!insertedRows[0]) throw new Error("The new staff profile could not be read.");
    userId = String(insertedRows[0].id);
    await execute(
      db,
      "INSERT INTO email_verification_tokens (user_id, token_hash) VALUES (?, ?)",
      [userId, verification.tokenHash],
    );
    await verification.send();

    return {
      status: "success",
      message: `Verification email sent to ${email}.`,
      createdUser: { id: userId, fullName, staffId, email },
    };
  } catch (error) {
    if (userId && db) {
      try {
        await execute(db, "DELETE FROM profiles WHERE id = ? AND email_verified = 0", [userId]);
      } catch (cleanupError) {
        console.error("Could not remove the unverified profile after registration failed.", cleanupError);
        return {
          status: "error",
          message: "The verification email could not be sent and the pending account could not be cleaned up. Contact an administrator.",
        };
      }
    }
    const message = error instanceof Error ? error.message : "The database request failed.";
    if (isUniqueConstraintError(error)) {
      return { status: "error", message: "A user with that email address or staff ID already exists." };
    }
    return { status: "error", message: `Could not create the staff account or send its verification email: ${message}` };
  }
}
