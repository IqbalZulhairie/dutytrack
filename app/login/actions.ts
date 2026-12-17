"use server";

import { redirect } from "next/navigation";
import { clearSession, createSession, verifyPassword } from "@/lib/auth";
import { getDb, query } from "@/lib/db";

type LoginRow = {
  id: number | string;
  password: string;
  role: string;
  is_active: number | boolean;
  email_verified: number | boolean;
};

export async function signIn(email: string, password: string) {
  if (typeof email !== "string" || typeof password !== "string" || password.length > 128) {
    return { success: false as const, message: "Enter a valid email address and password." };
  }
  const normalizedEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) || normalizedEmail.length > 25 || !password) {
    return { success: false as const, message: "Enter a valid email address and password." };
  }

  try {
    const db = await getDb();
    const rows = await query<LoginRow>(
      db,
      `SELECT profiles.id, profiles.password, LOWER(roles.role_name) AS role, profiles.is_active,
              profiles.email_verified
       FROM profiles
       INNER JOIN roles ON roles.id = profiles.role_id
       WHERE profiles.email = ?
       LIMIT 1`,
      [normalizedEmail],
    );
    const user = rows[0];
    if (!user || !Boolean(user.is_active) || !(await verifyPassword(password, user.password))) {
      return { success: false as const, message: "Email or password is incorrect." };
    }
    const role = user.role.toLowerCase();
    if (role !== "admin" && role !== "staff") {
      return { success: false as const, message: "This account does not have a supported role." };
    }
    if (role === "staff" && !Boolean(user.email_verified)) {
      return {
        success: false as const,
        message: "Verify your email address using the link we sent before signing in.",
      };
    }

    await createSession(String(user.id));
    return { success: true as const, destination: role === "admin" ? "/admin" : "/staff" };
  } catch {
    return {
      success: false as const,
      message: "Unable to sign in because of a server or database error. Check the Cloudflare D1 configuration.",
    };
  }
}

export async function signOut() {
  await clearSession();
  redirect("/login");
}
