export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { runAppointmentLifecycleChecks } from "@/lib/server/services/appointments/appointment-lifecycle.service";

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

  const result = await runAppointmentLifecycleChecks();
  return NextResponse.json({
    ok: true,
    ...result,
    executedAt: new Date().toISOString(),
  });
}
