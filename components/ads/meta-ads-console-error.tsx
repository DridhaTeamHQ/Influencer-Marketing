"use client";

import { useEffect, useRef } from "react";

export function MetaAdsConsoleError({ message }: { message: string }) {
  const lastMessage = useRef<string | null>(null);

  useEffect(() => {
    if (lastMessage.current === message) return;
    lastMessage.current = message;
    console.error(`[Meta Ads] ${message}`);
  }, [message]);

  return null;
}
