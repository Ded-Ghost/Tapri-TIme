/* Hand-drawn style illustrations for the tapri look. Pure SVG, no assets. */

export function ChaiGlass({ className = "w-8 h-8", steam = false, dim = false }: { className?: string; steam?: boolean; dim?: boolean }) {
  return (
    <svg viewBox="0 0 32 40" className={className} style={{ opacity: dim ? 0.3 : 1 }} aria-hidden>
      {steam && (
        <g className="steam" stroke="#c9b49a" strokeWidth="1.6" fill="none" strokeLinecap="round">
          <path d="M11 8c-2-2 2-3 0-6" />
          <path d="M16 8c-2-2 2-3 0-6" />
          <path d="M21 8c-2-2 2-3 0-6" />
        </g>
      )}
      <path d="M5 11h22l-2.6 25a3 3 0 0 1-3 2.6H10.6a3 3 0 0 1-3-2.6z" fill="#f4e9dc" stroke="#9b7656" strokeWidth="1.3" />
      <path d="M6.2 16h19.6l-2 19.6a2.4 2.4 0 0 1-2.4 2.1H10.6a2.4 2.4 0 0 1-2.4-2.1z" fill="#c47a3a" />
      <path d="M6.2 16h19.6l-.3 3H6.5z" fill="#e3b583" />
      <path d="M9 22l1.2 12M13 22l.6 12M19 22l-.6 12M23 22l-1.2 12" stroke="#a9622a" strokeWidth=".8" opacity=".5" />
    </svg>
  );
}

export function TapriCart({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 140 110" className={className} aria-hidden>
      {/* awning */}
      <path d="M18 22h104l-6 14H24z" fill="#f1d9b5" />
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <path key={i} d={`M${24 + i * 14} 22h7l-1 14h-7z`} fill={i % 2 ? "#f1d9b5" : "#c9572f"} />
      ))}
      <path d="M18 36c4 6 10 6 14 0 4 6 10 6 14 0 4 6 10 6 14 0 4 6 10 6 14 0 4 6 10 6 14 0 4 6 10 6 14 0 4 6 10 6 14 0" fill="none" stroke="#7a4b28" strokeWidth="1.5" />
      <path d="M26 36v42M114 36v42" stroke="#6e4426" strokeWidth="3" />
      {/* counter */}
      <rect x="20" y="66" width="100" height="22" rx="3" fill="#8a5631" />
      <rect x="20" y="66" width="100" height="5" fill="#a96d3e" />
      {/* kettle */}
      <path d="M58 52h20l3 14H55z" fill="#d7d2c9" stroke="#8d8577" />
      <path d="M78 56c8 0 8 8 2 9" fill="none" stroke="#8d8577" strokeWidth="2" />
      <path d="M58 56l-8-5" stroke="#8d8577" strokeWidth="2.5" strokeLinecap="round" />
      <g className="steam" stroke="#fff" strokeOpacity=".8" strokeWidth="1.8" fill="none" strokeLinecap="round">
        <path d="M64 48c-2-3 2-4 0-8" />
        <path d="M69 48c-2-3 2-4 0-8" />
        <path d="M74 48c-2-3 2-4 0-8" />
      </g>
      {/* glasses on counter */}
      <path d="M90 56h7l-1 10h-5zM99 56h7l-1 10h-5z" fill="#c47a3a" stroke="#f4e9dc" />
      {/* wheels */}
      <circle cx="38" cy="94" r="10" fill="none" stroke="#5b3a22" strokeWidth="3" />
      <circle cx="102" cy="94" r="10" fill="none" stroke="#5b3a22" strokeWidth="3" />
      <path d="M38 84v20M28 94h20M102 84v20M92 94h20" stroke="#5b3a22" strokeWidth="1.4" />
    </svg>
  );
}

export function TapriBanner({ title = "Chai Maths", subtitle }: { title?: string; subtitle?: string }) {
  return (
    <div className="relative overflow-hidden rounded-b-[28px] bg-gradient-to-br from-[#9c5a2e] via-[#b06a37] to-[#c98a55] px-5 pb-6 pt-6 text-[#fff6ea] shadow-card sm:rounded-[28px]">
      <div className="pointer-events-none absolute inset-0 opacity-15" style={{ backgroundImage: "repeating-linear-gradient(115deg, #fff 0 1px, transparent 1px 14px)" }} />
      <div className="relative z-10 max-w-[60%]">
        <h1 className="flex items-center gap-1.5 whitespace-nowrap font-hand text-[2.1rem] font-bold leading-none drop-shadow-sm">
          {title} <ChaiGlass className="h-8 w-6 shrink-0" />
        </h1>
        {subtitle && <p className="mt-2 text-[13px] leading-snug text-[#fde9d2]">{subtitle}</p>}
      </div>
      <TapriCart className="absolute -bottom-2 right-1 h-28 w-36 sm:h-32 sm:w-40" />
      <ChaiGlass className="absolute bottom-2 right-28 h-12 w-10 sm:right-32" steam />
    </div>
  );
}

const SKIN = ["#f1c7a0", "#e0ac7e", "#c98e5f", "#a8703f", "#8a5a33", "#edb98a"];
const BG = ["#f6d9a8", "#cfe3c8", "#f5c7b8", "#cbd9ee", "#ead3ee", "#f9e3a3", "#d8ece6"];
const HAIR = ["#2b1d14", "#3d2a1c", "#1d1410", "#5a3a22"];

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** A friendly face generated from the person's id, so it's stable on every device. */
export function Avatar({ seed, name, size = 32, ring = false, className = "" }: { seed: string; name: string; size?: number; ring?: boolean; className?: string }) {
  const h = hash(seed);
  const skin = SKIN[h % SKIN.length];
  const bg = BG[(h >> 3) % BG.length];
  const hair = HAIR[(h >> 6) % HAIR.length];
  const style = (h >> 9) % 4;
  const glasses = (h >> 12) % 5 === 0;
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} className={`shrink-0 rounded-full ${ring ? "ring-2 ring-chai ring-offset-2 ring-offset-paper" : "ring-2 ring-paper"} ${className}`} role="img" aria-label={name}>
      <circle cx="20" cy="20" r="20" fill={bg} />
      {style === 1 && <path d="M9 20c-1 9 2 16 4 18h14c2-2 5-9 4-18z" fill={hair} />}
      <path d="M11 40c1-6 5-8 9-8s8 2 9 8z" fill={(h >> 15) % 2 ? "#5b3a22" : "#2f6b3c"} />
      <rect x="17" y="26" width="6" height="6" rx="2" fill={skin} />
      <ellipse cx="20" cy="20" rx="8.2" ry="9" fill={skin} />
      {style === 0 && <path d="M11.5 18c0-7 4-10 8.5-10s8.5 3 8.5 9c-3-1-6-4-7-6-2 3-6 6-10 7z" fill={hair} />}
      {style === 1 && <path d="M11.5 19c0-7 4-11 8.5-11s8.5 4 8.5 11c-2-4-5-6-8.5-6s-6.5 2-8.5 6z" fill={hair} />}
      {style === 2 && (
        <>
          <circle cx="20" cy="8.5" r="3.6" fill={hair} />
          <path d="M11.6 18c0-6 4-9.5 8.4-9.5s8.4 3.5 8.4 9.5c-2-3-5-4.5-8.4-4.5s-6.4 1.5-8.4 4.5z" fill={hair} />
        </>
      )}
      {style === 3 && <path d="M11 19c-1-7 3-11 9-11s10 4 9 11c-1-2-2-3-3-3l-1-3-2 2-3-2-2 2-2-2-2 3c-1 0-2 1-3 3z" fill={hair} />}
      <circle cx="16.8" cy="20.5" r="1.1" fill="#2b1d14" />
      <circle cx="23.2" cy="20.5" r="1.1" fill="#2b1d14" />
      {glasses && (
        <g fill="none" stroke="#2b1d14" strokeWidth=".8">
          <circle cx="16.8" cy="20.5" r="2.4" />
          <circle cx="23.2" cy="20.5" r="2.4" />
          <path d="M19.2 20.5h1.6" />
        </g>
      )}
      <path d="M17.3 24.4c1.6 1.4 3.8 1.4 5.4 0" stroke="#7a3f2a" strokeWidth="1" fill="none" strokeLinecap="round" />
      <circle cx="14.6" cy="23.4" r="1.2" fill="#e98a6b" opacity=".35" />
      <circle cx="25.4" cy="23.4" r="1.2" fill="#e98a6b" opacity=".35" />
    </svg>
  );
}

export function AvatarStack({ people, size = 22, max = 4 }: { people: { id: string; name: string }[]; size?: number; max?: number }) {
  return (
    <span className="flex -space-x-2">
      {people.slice(0, max).map((p) => (
        <Avatar key={p.id} seed={p.id} name={p.name} size={size} />
      ))}
    </span>
  );
}

type Food = "chai" | "coffee" | "bun" | "samosa" | "sandwich" | "momo" | "cold" | "plate" | "biscuit" | "noodles";
export function foodKind(name: string): Food {
  const n = name.toLowerCase();
  if (/cold|shake|lassi|juice|soda|coke|cola|lime|nimbu|water|frappe/.test(n)) return "cold";
  if (/coffee|kaapi|latte|cappuccino|espresso/.test(n)) return "coffee";
  if (/chai|tea|cutting/.test(n)) return "chai";
  if (/samosa|kachori/.test(n)) return "samosa";
  if (/sandwich|toast|burger|roll|wrap|frankie/.test(n)) return "sandwich";
  if (/momo|dumpling|modak/.test(n)) return "momo";
  if (/bun|pav|maska|bread|vada pav|pao/.test(n)) return "bun";
  if (/biscuit|cookie|rusk|khari|parle/.test(n)) return "biscuit";
  if (/maggi|noodle|pasta|chowmein/.test(n)) return "noodles";
  return "plate";
}

export function FoodIcon({ name, className = "w-7 h-7", dim = false }: { name: string; className?: string; dim?: boolean }) {
  const kind = foodKind(name);
  const o = { opacity: dim ? 0.28 : 1, filter: dim ? "grayscale(0.6)" : undefined };
  if (kind === "chai") return <ChaiGlass className={className} dim={dim} />;
  return (
    <svg viewBox="0 0 32 32" className={className} style={o} aria-hidden>
      {kind === "coffee" && (
        <>
          <path d="M6 12h17v8a7 7 0 0 1-7 7h-3a7 7 0 0 1-7-7z" fill="#fff" stroke="#9b7656" strokeWidth="1.3" />
          <path d="M23 14c5 0 5 7 0 7" fill="none" stroke="#9b7656" strokeWidth="1.6" />
          <ellipse cx="14.5" cy="12.5" rx="8" ry="1.8" fill="#7b4a26" />
          <path d="M4 28h21" stroke="#c9b49a" strokeWidth="1.6" strokeLinecap="round" />
        </>
      )}
      {kind === "cold" && (
        <>
          <path d="M9 7h14l-2 21H11z" fill="#f3e4d2" stroke="#9b7656" strokeWidth="1.2" />
          <path d="M9.7 13h12.6l-1.4 14H11.1z" fill="#a8693a" />
          <rect x="12" y="15" width="3" height="3" rx=".6" fill="#fff" opacity=".7" />
          <rect x="16.5" y="18" width="3" height="3" rx=".6" fill="#fff" opacity=".7" />
          <path d="M18 7l3-5" stroke="#2f6b3c" strokeWidth="1.6" strokeLinecap="round" />
        </>
      )}
      {kind === "bun" && (
        <>
          <ellipse cx="16" cy="19" rx="12" ry="8" fill="#d99a52" />
          <path d="M5 19c3-9 19-9 22 0" fill="#e9b673" />
          <path d="M6 20.5h20" stroke="#fff3cf" strokeWidth="2.4" strokeLinecap="round" />
          <circle cx="12" cy="14" r=".8" fill="#fff6e0" />
          <circle cx="17" cy="12.6" r=".8" fill="#fff6e0" />
          <circle cx="21" cy="14.5" r=".8" fill="#fff6e0" />
        </>
      )}
      {kind === "samosa" && (
        <>
          <path d="M16 4L29 26H3z" fill="#e0a148" stroke="#b8732b" strokeWidth="1.3" strokeLinejoin="round" />
          <path d="M16 4l3 22" stroke="#b8732b" strokeWidth="1" opacity=".6" />
          <circle cx="11" cy="20" r=".8" fill="#9c5f23" />
          <circle cx="21" cy="19" r=".8" fill="#9c5f23" />
        </>
      )}
      {kind === "sandwich" && (
        <>
          <path d="M3 24L16 6l13 18z" fill="#f0d29a" stroke="#c49152" strokeWidth="1.2" strokeLinejoin="round" />
          <path d="M6 21h20" stroke="#5c9a4a" strokeWidth="2.2" />
          <path d="M7.5 23h17" stroke="#f2c230" strokeWidth="1.6" />
          <path d="M3 24h26v2H3z" fill="#e1b878" />
        </>
      )}
      {kind === "momo" && (
        <>
          <path d="M4 22c0-7 5-12 12-12s12 5 12 12c0 3-5 4-12 4S4 25 4 22z" fill="#fbf3e6" stroke="#c9b49a" strokeWidth="1.2" />
          <path d="M16 10c-1 3-4 5-6 6M16 10c1 3 4 5 6 6M16 10v6" stroke="#c9b49a" strokeWidth="1" fill="none" />
        </>
      )}
      {kind === "biscuit" && (
        <>
          <circle cx="16" cy="16" r="11" fill="#d9a35b" stroke="#b07a38" strokeWidth="1.2" />
          {[[12, 12], [19, 11], [11, 19], [17, 17], [21, 21]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r=".9" fill="#8a5a2a" />)}
        </>
      )}
      {kind === "noodles" && (
        <>
          <path d="M4 15h24a12 11 0 0 1-24 0z" fill="#c9572f" />
          <path d="M6 15c2-4 4 0 6-4s4 0 6-4 4 0 6-3 3 4 3 4" stroke="#f2c96b" strokeWidth="1.8" fill="none" />
        </>
      )}
      {kind === "plate" && (
        <>
          <ellipse cx="16" cy="20" rx="13" ry="7" fill="#fff" stroke="#c9b49a" strokeWidth="1.2" />
          <ellipse cx="16" cy="18" rx="8" ry="4.5" fill="#d98a3a" />
          <circle cx="13" cy="17" r="1.2" fill="#5c9a4a" />
          <circle cx="18" cy="16.5" r="1" fill="#f2c230" />
        </>
      )}
    </svg>
  );
}

export function ClinkingGlasses({ className = "w-24 h-16" }: { className?: string }) {
  return (
    <div className={`relative flex items-end justify-center ${className}`}>
      <div className="clink-l"><ChaiGlass className="h-14 w-11" /></div>
      <div className="clink-r -ml-1"><ChaiGlass className="h-14 w-11" /></div>
      <span className="animate-pop absolute -right-1 -top-1 grid h-6 w-6 place-items-center rounded-full bg-leaf text-xs text-white">✓</span>
    </div>
  );
}
