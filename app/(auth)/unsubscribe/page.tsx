import type { Metadata } from "next";
import { UnsubscribeForm } from "@/components/unsubscribe-form";

export const metadata: Metadata = { title: "Announcement emails", robots: { index: false } };

export default async function UnsubscribePage({ searchParams }: PageProps<"/unsubscribe">) {
  const sp = await searchParams;
  const token = typeof sp.t === "string" && /^[0-9a-f-]{36}$/i.test(sp.t) ? sp.t : null;
  return (
    <>
      <h1 className="xm-title-sm">Announcement emails</h1>
      {token ? (
        <UnsubscribeForm token={token} />
      ) : (
        <p className="mt-3 text-[16px] text-body">This link is not complete. Open it again from the email, or turn the emails off on your Profile page in the Hub.</p>
      )}
    </>
  );
}
