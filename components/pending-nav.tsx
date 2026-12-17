"use client";

import { useEffect, useTransition, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2Icon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Wraps filter links and GET forms: a click or submit inside navigates in a transition, and
 * while the new page loads the controls are dimmed, unclickable and show a spinner.
 */
export function PendingNav({ children, className }: { children: ReactNode; className?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  // Page-wide loading state (top bar + faded content, see globals.css) while the new data loads.
  useEffect(() => {
    if (!pending) return;
    const root = document.documentElement;
    const count = Number(root.dataset.navPending ?? 0) + 1;
    root.dataset.navPending = String(count);
    return () => {
      const left = Number(root.dataset.navPending ?? 1) - 1;
      if (left > 0) root.dataset.navPending = String(left);
      else delete root.dataset.navPending;
    };
  }, [pending]);

  function go(href: string) {
    startTransition(() => router.push(href, { scroll: false }));
  }

  function onClick(event: MouseEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as HTMLElement).closest("a[href]") as HTMLAnchorElement | null;
    if (!link || (link.target && link.target !== "_self")) return;
    const url = new URL(link.href, window.location.href);
    if (url.origin !== window.location.origin) return;
    event.preventDefault();
    if (url.pathname + url.search === window.location.pathname + window.location.search) return;
    go(url.pathname + url.search);
  }

  function onSubmit(event: FormEvent<HTMLDivElement>) {
    const form = event.target as HTMLFormElement;
    if (form.method.toLowerCase() !== "get") return;
    event.preventDefault();
    const url = new URL(form.action, window.location.href);
    const data = new FormData(form);
    url.search = new URLSearchParams(
      [...data.entries()].filter((e): e is [string, string] => typeof e[1] === "string"),
    ).toString();
    go(url.pathname + url.search);
  }

  return (
    <div
      // Capture phase: runs before next/link's own click handler, which then sees the click is handled.
      onClickCapture={onClick}
      onSubmit={onSubmit}
      aria-busy={pending || undefined}
      inert={pending}
      className={cn(
        "flex items-center gap-2 transition-opacity",
        pending && "pointer-events-none opacity-50",
        className,
      )}
    >
      {children}
      {pending && <Loader2Icon className="size-4 animate-spin text-muted-foreground" aria-label="Loading" />}
    </div>
  );
}
