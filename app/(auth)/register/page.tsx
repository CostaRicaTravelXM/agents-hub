import type { Metadata } from "next";
import Link from "next/link";
import { RegisterForm } from "@/components/auth-forms";
import { env } from "@/lib/env";
import { RegisterCommissionNote } from "@/components/register-commission-note";

export const metadata: Metadata = { title: "Create your account" };

export default async function RegisterPage({ searchParams }: PageProps<"/register">) {
  const sp = await searchParams;
  const next = typeof sp.next === "string" ? sp.next : undefined;
  return (
    <div className="xm-reveal">
      <h1 className="xm-title">Create your account</h1>
      <p className="mt-3 mb-7 text-[17px] text-muted">Free for travel advisors who sell Costa Rica. It takes about a minute.</p>
      {/* One sentence about commission, once the owner has chosen it. Renders nothing until then. */}
      <RegisterCommissionNote />
      <RegisterForm next={next} google={env.googleAuth} turnstileSiteKey={env.turnstile?.siteKey} />
      <p className="mt-7 text-[15px] text-body">
        Already have an account?{" "}
        <Link href={`/login${next ? `?next=${encodeURIComponent(next)}` : ""}`} className="xm-link font-semibold">
          Sign in
        </Link>
      </p>
    </div>
  );
}
