export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { PackageService } from "@/lib/server/services/packages/package.service";
import { processPackagesExpiringTodayAlerts } from "@/lib/server/services/packages/package-expiry-alerts.service";
import { isWebPushConfigured } from "@/lib/server/services/notifications/web-push.service";

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get("authorization");

  if (process.env.NODE_ENV === "production" && !cronSecret) {
    return NextResponse.json(
      { error: "CRON_SECRET não configurado" },
      { status: 500 },
    );
  }

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Não autorizado" }, { status: 401 });
  }

  let resumedPackagesCount = 0;
  let expiredPackagesCount = 0;
  let expiringTodayAlertsCount = 0;

  try {
    const resumeRes = await PackageService.processScheduledPackageResumes();
    resumedPackagesCount = resumeRes.resumedPackagesCount;
  } catch (err) {
    console.error("[CRON_NOTIFICATIONS processScheduledPackageResumes]", err);
  }

  try {
    const expiredRes = await PackageService.processExpiredPackages();
    expiredPackagesCount = expiredRes.expiredPackagesCount;
  } catch (err) {
    console.error("[CRON_NOTIFICATIONS processExpiredPackages]", err);
  }

  try {
    const expiringRes = await processPackagesExpiringTodayAlerts();
    expiringTodayAlertsCount = expiringRes.alertedCount;
  } catch (err) {
    console.error("[CRON_NOTIFICATIONS processPackagesExpiringTodayAlerts]", err);
  }

  return NextResponse.json({
    ok: true,
    resumedPackagesCount,
    expiredPackagesCount,
    expiringTodayAlertsCount,
    webPushConfigured: isWebPushConfigured(),
    executedAt: new Date().toISOString(),
  });
}
