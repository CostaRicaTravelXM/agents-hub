import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { env } from "@/lib/env";
import { AdminHeader } from "@/components/admin/ui";
import { Tour } from "@/components/shell/tour";
import { EmailImages } from "@/components/admin/tools/email-images";

export const metadata: Metadata = { title: "Email Images" };

/** Admins only. Hosts the images of an email export so the HTML works without its images folder. */
export default async function EmailImagesPage() {
  await requireAdmin();
  return (
    <>
      <AdminHeader
        title="Email Images"
        description="Hosts the images of an email so it can be pasted into Zoho or Constant Contact without its images folder. The HTML comes back pointing at the hosted images."
      />
      {env.emailImages ? null : (
        <div role="status" className="mb-6 max-w-4xl rounded-lg bg-toucan/30 px-5 py-4 text-[15px] text-ink">
          <p className="font-ui font-semibold">Image hosting is not connected on this server yet</p>
          <p className="mt-1">You can open a .zip and see what is in it, but nothing uploads until the Hub has the bucket settings (EMAIL_R2_BUCKET and EMAIL_R2_PUBLIC_URL).</p>
        </div>
      )}
      <EmailImages />
      <Tour name="admin.email-images" />
    </>
  );
}
