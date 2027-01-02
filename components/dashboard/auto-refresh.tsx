"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { DAY_MS, reportStart } from "@/lib/dashboard/report-day";

export function DashboardAutoRefresh({ today }: { today: string }) {
  const router = useRouter();

  useEffect(() => {
    const next = reportStart(today) + DAY_MS;
    let refreshed = false;
    function check() {
      if (refreshed || document.hidden || !navigator.onLine || Date.now() < next) return;
      refreshed = true;
      router.refresh();
    }
    const timer = window.setTimeout(check, Math.max(0, next - Date.now()));
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, [router, today]);

  return null;
}
