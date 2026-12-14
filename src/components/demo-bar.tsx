"use client";
import { LogOut } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/client/api";
import { to } from "@/lib/client/routes";

const HEIGHT = "2.5rem";

/** Pinned to the top of every screen while someone is trying the demo, so there's always a way out. */
export function DemoBar() {
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ user: { name: string; demo?: boolean } | null }>("/api/me").then(
      (r) => setName(r.user?.demo ? r.user.name : null),
      () => setName(null),
    );
  }, []);
  // Screen headers stick just below the bar (see TopBar).
  useEffect(() => {
    if (!name) return;
    document.documentElement.style.setProperty("--demo-bar", HEIGHT);
    return () => {
      document.documentElement.style.removeProperty("--demo-bar");
    };
  }, [name]);

  if (!name) return null;
  const exit = async () => {
    setBusy(true);
    try {
      await api("/api/demo/exit", { method: "POST" });
    } finally {
      window.location.replace(to.home);
    }
  };
  return (
    <div className="sticky top-0 z-40 bg-brew text-[#fff6ea]" style={{ height: HEIGHT }}>
      <div className="mx-auto flex h-full max-w-5xl items-center gap-2 px-3 text-[13px]">
        <span className="rounded-full bg-[#fff6ea]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider">Demo</span>
        <span className="min-w-0 flex-1 truncate">You're <b>{name}</b></span>
        <Link href={to.demo} className="px-1 font-semibold underline underline-offset-2">Switch</Link>
        <button
          type="button"
          onClick={exit}
          disabled={busy}
          className="flex items-center gap-1 rounded-full bg-[#fff6ea] px-3 py-1 font-semibold text-brew disabled:opacity-60"
        >
          <LogOut className="h-3.5 w-3.5" /> Exit demo
        </button>
      </div>
    </div>
  );
}
