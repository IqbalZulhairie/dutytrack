"use server";

import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { batch, getDb } from "@/lib/db";

export async function verifyEmail(formData: FormData) {
  const token = formData.get("token");
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    redirect("/login?error=verification_failed");
  }

  let verified = false;
  try {
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const db = await getDb();
    const results = await batch(db, [
      {
        sql: `UPDATE profiles
              SET email_verified = 1
              WHERE email_verified = 0
                AND id = (
                  SELECT user_id
                  FROM email_verification_tokens
                  WHERE token_hash = ?
                )`,
        values: [tokenHash],
      },
      {
        sql: "DELETE FROM email_verification_tokens WHERE token_hash = ?",
        values: [tokenHash],
      },
    ]);
    verified = results[0]?.meta.changes === 1;
  } catch (error) {
    console.error("Email verification failed.", error);
    redirect("/login?error=verification_failed");
  }

  if (!verified) redirect("/login?error=verification_failed");
  redirect("/login?verified=1");
}
