"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

const INTERVAL = 15 * 60_000;
const indiaDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" });

export function DashboardAutoRefresh({ today }: { today: string }) {
  const router = useRouter();

  useEffect(() => {
    let lastDay = today;
    let lastRefresh = Date.now();
    const check = () => {
      if (document.hidden || !navigator.onLine) return;
      const now = Date.now();
      const day = indiaDate.format(now);
      if (day === lastDay && now - lastRefresh < INTERVAL) return;
      lastDay = day;
      lastRefresh = now;
      router.refresh();
    };
    check();
    const timer = window.setInterval(check, 60_000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("online", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("online", check);
    };
  }, [router, today]);

  return null;
}
