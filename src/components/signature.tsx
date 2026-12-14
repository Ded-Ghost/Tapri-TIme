"use client";
import { useEffect, useId, useRef, useState } from "react";
import { MAKER, SIGNATURE } from "@/lib/maker";

/** A round tapri rubber stamp. The S in the middle is a curl of chai steam. */
export function SidStamp({ className = "h-16 w-16" }: { className?: string }) {
  const id = "sid" + useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="0 0 100 100" className={className} role="img" aria-label={`Brewed by ${MAKER}`}>
      <defs>
        <path id={`${id}-ring`} d="M16 50a34 34 0 1 1 68 0a34 34 0 1 1-68 0" />
        {/* Uneven ink, like a real rubber stamp. */}
        <filter id={`${id}-ink`}>
          <feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="2" seed="7" result="noise" />
          <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -1 1.55" result="speckle" />
          <feComposite in="SourceGraphic" in2="speckle" operator="in" />
        </filter>
      </defs>
      <g filter={`url(#${id}-ink)`} fill="none" stroke="currentColor">
        <circle cx="50" cy="50" r="46" strokeWidth="3" />
        <circle cx="50" cy="50" r="25" strokeWidth="1.6" />
        <text fill="currentColor" stroke="none" fontSize="10.5" fontWeight="800" style={{ fontFamily: "var(--font-sans)" }}>
          <textPath href={`#${id}-ring`} textLength="206" lengthAdjust="spacing">
            CHAI MATHS · BREWED BY {MAKER.toUpperCase()} ·
          </textPath>
        </text>
        <path d="M59 36c-4-6-17-5-17 3s16 8 16 17-13 10-17 4" strokeWidth="4.5" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/** The maker's mark at the bottom of a screen. Tap it for the credit. */
export function Signature({ className = "" }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const note = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (open) note.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [open]);
  return (
    <div className={`flex flex-col items-center pb-4 pt-8 text-center ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-label="Who made Chai Maths?"
        className="rounded-full text-chai/90 transition hover:text-chai"
      >
        <SidStamp className={`h-16 w-16 transition-transform duration-300 ${open ? "rotate-0 scale-110" : "-rotate-12"}`} />
      </button>
      <p className="mt-1 font-hand text-sm text-muted">brewed by {MAKER}</p>
      {open && (
        <p ref={note} className="mt-2 max-w-[17rem] animate-rise text-xs leading-relaxed text-muted">
          Designed and built by {MAKER}, 2026.
          <br />
          Copying it? At least buy {MAKER} a chai.
        </p>
      )}
    </div>
  );
}

let signed = false;
/** A note for anyone who opens the developer console. */
export function signConsole() {
  if (signed) return;
  signed = true;
  console.log(`%cChai Maths%c\n${SIGNATURE}`, "font: 700 22px Kalam, cursive; color: #b8692f", "color: #8a7560");
}
