"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import { getVisitGreeting } from "@/lib/home-greetings";

export default function HomeGreeting({ name }: { name?: string | null }) {
  const [greeting, setGreeting] = useState<ReturnType<typeof getVisitGreeting> | null>(null);
  useEffect(() => {
    let active = true;
    // Consume a line only for a committed visit, including in React Strict Mode.
    queueMicrotask(() => {
      if (active) setGreeting(getVisitGreeting());
    });
    return () => { active = false; };
  }, []);

  const firstName = name?.trim().split(/\s+/u)[0];
  const Icon = greeting?.period === "night" || greeting?.period === "evening" ? Moon : Sun;
  return (
    <p className="flex min-h-7 items-center justify-center gap-2.5 text-lg leading-snug md:text-xl"
      style={{ color: "var(--color-text-secondary)", fontFamily: "system-ui, sans-serif" }}>
      {greeting && <>
        <Icon aria-hidden="true" size={20} strokeWidth={1.7} className="shrink-0 text-[var(--color-accent-hover)]" />
        <span className="min-w-0 text-balance break-words" style={{ fontFamily: "inherit" }}>
          {greeting.text}{firstName && `, ${firstName}`}
        </span>
      </>}
    </p>
  );
}
