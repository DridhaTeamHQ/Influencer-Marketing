import Image from "next/image";
import { cn } from "@/lib/utils";

/** The DailyMattr logo, the same file as the browser tab icon (app/icon.svg). */
export function BrandMark({ className }: { className?: string }) {
  return <Image src="/icon.svg" alt="" width={32} height={32} unoptimized className={cn("size-8 rounded-lg", className)} />;
}
