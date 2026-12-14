"use client";
import { ChevronLeft, X } from "lucide-react";
import Link from "next/link";
import { useEffect } from "react";

export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "brew" | "soft" | "ghost" | "leaf" | "outline"; size?: "sm" | "md" | "lg"; busy?: boolean };
export function Button({ variant = "brew", size = "md", busy, className, children, disabled, ...rest }: BtnProps) {
  const v = {
    brew: "bg-brew text-[#fff6ea] hover:bg-brew-dark shadow-[0_3px_0_#3a2414] active:translate-y-[2px] active:shadow-[0_1px_0_#3a2414]",
    leaf: "bg-leaf text-white hover:brightness-110 shadow-[0_3px_0_#1f4a29] active:translate-y-[2px] active:shadow-none",
    soft: "bg-chai-wash text-brew hover:bg-chai-soft border border-line",
    outline: "bg-paper text-brew border border-line hover:bg-chai-wash",
    ghost: "text-brew hover:bg-chai-wash",
  }[variant];
  const s = { sm: "h-8 px-3 text-sm rounded-lg", md: "h-11 px-4 text-[15px] rounded-xl", lg: "h-14 px-5 text-base rounded-2xl w-full" }[size];
  return (
    <button
      className={cn("inline-flex select-none items-center justify-center gap-2 font-semibold transition disabled:cursor-not-allowed disabled:opacity-50", v, s, className)}
      disabled={disabled || busy}
      {...rest}
    >
      {busy && <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
      {children}
    </button>
  );
}

export function Card({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("rounded-2xl border border-line bg-paper p-4 shadow-card", className)} {...rest}>
      {children}
    </div>
  );
}

export function Input({ className, ...rest }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn("h-11 w-full rounded-xl border border-line bg-white/80 px-3 text-[15px] outline-none transition placeholder:text-muted/70 focus:border-chai focus:ring-2 focus:ring-chai/20", className)}
      {...rest}
    />
  );
}

export function Label({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("mb-1 block text-xs font-semibold uppercase tracking-wide text-muted", className)}>{children}</span>;
}

export function Chip({ children, className, tone = "cream" }: { children: React.ReactNode; className?: string; tone?: "cream" | "chai" | "leaf" | "haldi" }) {
  const t = { cream: "bg-chai-wash text-brew border-line", chai: "bg-chai-soft text-brew border-chai/30", leaf: "bg-leaf-soft text-leaf border-leaf/20", haldi: "bg-haldi text-haldi-ink border-haldi-ink/20" }[tone];
  return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium", t, className)}>{children}</span>;
}

export function TopBar({ title, back, right }: { title: string; back?: string; right?: React.ReactNode }) {
  return (
    <header className="sticky top-[var(--demo-bar,0px)] z-30 border-b border-line/70 bg-cream/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-5xl items-center gap-2 px-3">
        {back ? (
          <Link href={back} className="grid h-9 w-9 place-items-center rounded-full text-brew hover:bg-chai-wash" aria-label="Back">
            <ChevronLeft className="h-5 w-5" />
          </Link>
        ) : (
          <span className="w-9" />
        )}
        <h1 className="min-w-0 flex-1 truncate text-center text-[17px] font-semibold">{title}</h1>
        <div className="flex w-9 justify-end">{right}</div>
      </div>
    </header>
  );
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal
        aria-label={title}
        className="animate-rise max-h-[88dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-line bg-cream p-5 sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">{title}</h2>
          <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-full hover:bg-chai-wash" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ErrorNote({ children }: { children: React.ReactNode }) {
  if (!children) return null;
  return <p className="animate-rise rounded-xl border border-[#e8b4a0] bg-[#fdebe4] px-3 py-2 text-sm text-[#8a3517]">{children}</p>;
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="grid min-h-[50dvh] place-items-center text-muted">
      <div className="flex flex-col items-center gap-3">
        <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-chai border-t-transparent" />
        {label && <span className="font-hand text-lg">{label}</span>}
      </div>
    </div>
  );
}
