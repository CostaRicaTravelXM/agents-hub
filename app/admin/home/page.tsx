import type { Metadata } from "next";
import Link from "next/link";
import { Eye } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { ViewOnly } from "@/components/admin/permissions";
import { AdminHeader } from "@/components/admin/ui";
import { Tour } from "@/components/shell/tour";
import { HomeEditor } from "@/components/admin/home-editor";
import { Button } from "@/components/ui/button";
import { getBannerClicks, getHomeSettings, homeEditorName } from "@/lib/hub/home-settings";
import { hubToday } from "@/lib/hub/today";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Home" };

export default async function AdminHomePage() {
  await requirePermission("home");
  const [settings, clicks] = await Promise.all([getHomeSettings(), getBannerClicks()]);
  const editor = await homeEditorName(settings.updatedBy);
  return (
    <>
      <AdminHeader
        title="Home"
        description="The first page advisors see when they sign in."
        actions={
          <Button asChild variant="secondary">
            <Link href="/dashboard" target="_blank">
              <Eye aria-hidden /> Preview Home <span className="sr-only">(opens in a new tab)</span>
            </Link>
          </Button>
        }
      />
      <p data-home-changed className="-mt-3 mb-6 text-[15px] text-muted">
        {settings.updatedAt
          ? `Last changed ${editor ? `by ${editor} ` : ""}on ${formatDate(settings.updatedAt, { month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Costa_Rica" })}, Costa Rica time.`
          : "Nobody has changed Home yet: advisors see the standard layout, with no banners."}
      </p>
      <ViewOnly>
        <HomeEditor
          top={settings.top}
          right={settings.right}
          sections={settings.sections}
          clicks={clicks}
          today={hubToday()}
        />
      </ViewOnly>
      <Tour name="admin.home" />
    </>
  );
}
