import Link from "next/link";
import { verifyEmail } from "./actions";

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  const verificationToken = typeof token === "string" ? token : "";
  const validToken = /^[A-Za-z0-9_-]{43}$/.test(verificationToken);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f3f5f8] px-5 py-10 text-[#101b36]">
      <section className="w-full max-w-md rounded-3xl border border-[#dde3ed] bg-white p-8 text-center shadow-[0_24px_70px_-32px_rgba(16,27,54,0.28)] sm:p-10">
        <Link href="/" className="mx-auto mb-8 flex w-fit items-center gap-3" aria-label="Duty Track home">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#101b36] text-sm font-black text-[#b8f26b]">DT</span>
          <span className="text-lg font-bold tracking-tight">dutytrack<span className="text-[#79a93e]">.</span></span>
        </Link>
        <p className="mb-3 text-xs font-bold uppercase tracking-[0.18em] text-[#66873a]">Email verification</p>
        <h1 className="text-2xl font-semibold tracking-tight">Verify your email address</h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">
          Confirm this email address to finish setting up your Duty Track staff account.
        </p>
        {validToken ? (
          <form action={verifyEmail} className="mt-7">
            <input type="hidden" name="token" value={verificationToken} />
            <button type="submit" className="h-12 w-full rounded-xl bg-[#101b36] px-4 text-sm font-bold text-white transition hover:bg-[#19284a]">
              Verify email address
            </button>
          </form>
        ) : (
          <p role="alert" className="mt-6 rounded-xl border border-rose-100 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            This verification link is invalid or has already been used.
          </p>
        )}
        <Link href="/login" className="mt-5 inline-block text-sm font-semibold text-slate-500 hover:text-[#101b36]">
          Return to sign in
        </Link>
      </section>
    </main>
  );
}
