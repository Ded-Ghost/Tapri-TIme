"use client";
import { Camera, Check, ImageUp, Keyboard, Link2, Mic, Minus, Plus, Send, Share2, Sparkles, Trash2, UserPlus, Users } from "lucide-react";
import Link from "next/link";
import QRCode from "qrcode";
import { useEffect, useMemo, useRef, useState } from "react";
import { Avatar, ClinkingGlasses, FoodIcon } from "@/components/art";
import { CopyButton } from "@/components/copy-button";
import { Button, Card, Chip, cn, ErrorNote, Input, Label, Sheet, Spinner, TopBar } from "@/components/ui";
import type { BillAnalysis } from "@/lib/engine/bill";
import { formatINR, paiseToDecimal, parseRupees } from "@/lib/engine/money";
import { formatUnits } from "@/lib/engine/quantity";
import { api, ApiError, DEVICE_MODE, useLive } from "@/lib/client/api";
import { to } from "@/lib/client/routes";
import { errorText } from "@/lib/client/image";
import { shareText } from "@/lib/client/share";
import { SAMPLE_BILLS, scanReceipt } from "@/lib/client/scan";
import type { InterpretResult } from "@/lib/interpret/types";
import { shareMessage } from "@/lib/shareText";
import type { Charge, Claim, Participant, Receipt, ReceiptItem, Session, Transfer, User } from "@/lib/types";

type P = Participant & { upiId: string | null };
type View = { session: Session; group: { id: string; name: string; emoji: string }; participants: P[]; claims: Claim[]; transfers: Transfer[]; analysis: BillAnalysis; geminiEnabled: boolean };

const rid = () => Math.random().toString(36).slice(2, 10);

export default function BillView({ sessionId }: { sessionId: string }) {
  const [me, setMe] = useState<User | null>(null);
  const { data: v, error } = useLive<View>(`/api/sessions/${sessionId}`, `session:${sessionId}`, "session:update", "replace");
  useEffect(() => {
    api<{ user: User | null }>("/api/me").then((r) => setMe(r.user));
  }, []);

  if (error) return <main className="mx-auto max-w-md p-6 space-y-3"><ErrorNote>{error.message}</ErrorNote><Link className="text-brew underline" href="/">Go home</Link></main>;
  if (!v || !me) return <Spinner label="Opening the bill…" />;

  const isHost = v.session.hostUserId === me.id;
  const mine = v.participants.find((p) => p.userId === me.id) ?? null;
  const back = to.group(v.group.id);
  const s = v.session.status;

  return (
    <>
      <TopBar
        back={back}
        title={s === "draft" ? "Scan the bill" : s === "open" ? "Who Had What? • Live" : "Settlement & Chai Maths"}
        right={DEVICE_MODE ? undefined : <ShareBill code={v.session.joinCode} title={v.session.title} />}
      />
      <main className="mx-auto max-w-5xl px-4 pb-32 pt-4">
        {s === "draft" && (isHost ? <DraftEditor v={v} /> : <Waiting v={v} />)}
        {s === "open" && <Claiming v={v} me={mine} isHost={isHost} />}
        {(s === "settling" || s === "settled") && <Settlement v={v} me={me} mine={mine} isHost={isHost} />}
      </main>
    </>
  );
}

function ShareBill({ code, title }: { code: string; title: string }) {
  const [open, setOpen] = useState(false);
  const [qr, setQr] = useState("");
  const link = typeof window !== "undefined" ? `${window.location.origin}${to.guest(code)}` : "";
  useEffect(() => {
    if (open) QRCode.toDataURL(link, { margin: 1, width: 240, color: { dark: "#3a2a1d", light: "#fffaf2" } }).then(setQr);
  }, [open, link]);
  return (
    <>
      <button onClick={() => setOpen(true)} className="grid h-9 w-9 place-items-center rounded-full text-brew hover:bg-chai-wash" aria-label="Share bill">
        <Link2 className="h-5 w-5" />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Bring someone onto this bill">
        <div className="space-y-3 text-center">
          <p className="text-sm text-muted">Anyone with this link joins <b>{title}</b> as a guest (not the group).</p>
          {qr && <img src={qr} alt="Bill QR code" className="mx-auto h-48 w-48 rounded-xl border border-line" />}
          <p className="break-all rounded-xl bg-paper p-2 font-mono text-xs">{link}</p>
          <CopyButton text={link} label="Copy link" className="w-full" />
        </div>
      </Sheet>
    </>
  );
}

function Waiting({ v }: { v: View }) {
  const host = v.participants.find((p) => p.userId === v.session.hostUserId);
  return (
    <Card className="mx-auto max-w-md text-center">
      <FoodIcon name="chai" className="mx-auto h-14 w-12" />
      <p className="mt-2 font-hand text-2xl text-brew">{host?.name ?? "The host"} is scanning the bill…</p>
      <p className="text-sm text-muted">This page updates by itself the moment it's shared.</p>
    </Card>
  );
}

// ---------------------------------------------------------------- draft

function DraftEditor({ v }: { v: View }) {
  const [r, setR] = useState<Receipt>(v.session.receipt);
  const [busy, setBusy] = useState(false);
  const [scanMsg, setScanMsg] = useState("");
  const [note, setNote] = useState("");
  const [rawText, setRawText] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  // After "Add item" or "Type it in", put the cursor in the new row's name box.
  const paperRef = useRef<HTMLDivElement>(null);
  const focusNewItem = useRef(false);
  useEffect(() => {
    if (!focusNewItem.current) return;
    focusNewItem.current = false;
    const names = paperRef.current?.querySelectorAll<HTMLInputElement>("input[data-item-name]");
    names?.[names.length - 1]?.focus();
  }, [r.items.length]);
  const addItem = () => {
    focusNewItem.current = true;
    setR((cur) => ({ ...cur, items: [...cur.items, { id: rid(), name: "", quantity: 1, lineTotal: 0 }] }));
  };

  const itemsTotal = r.items.reduce((a, i) => a + i.lineTotal, 0);
  const total = itemsTotal + r.charges.reduce((a, c) => a + c.amount, 0);
  const mismatch = r.printedTotal !== null && r.printedTotal !== total;

  // Half-typed rows (no name yet) stay on screen but aren't sent to the server.
  const save = async (next = r) => {
    const clean = { ...next, items: next.items.filter((i) => i.name.trim()), charges: next.charges.filter((c) => c.label.trim()) };
    await api(`/api/sessions/${v.session.id}/receipt`, { method: "PUT", body: clean });
  };
  // Save as you type, so a refresh or a dropped connection doesn't lose a hand-typed bill.
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const firstRender = useRef(true);
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    setSaveState("saving");
    const t = window.setTimeout(() => {
      save(r).then(() => setSaveState("saved"), () => setSaveState("error"));
    }, 700);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r]);
  const onFile = async (f: Blob | undefined) => {
    if (!f) return;
    setErr("");
    setNote("");
    setRawText(null);
    setScanMsg("Opening photo…");
    try {
      const res = await scanReceipt(v.session.id, f, v.geminiEnabled, (m, p) => setScanMsg(p !== undefined ? `${m} ${Math.round(p * 100)}%` : m));
      setR(res.receipt); // autosave sends it
      setNote(res.note);
      setRawText(res.rawText);
    } catch (e) {
      setErr(`Couldn't read that photo: ${errorText(e)}. You can type the items in instead.`);
    } finally {
      setScanMsg("");
    }
  };
  const share = async () => {
    setBusy(true);
    setErr("");
    try {
      await save();
      await api(`/api/sessions/${v.session.id}/open`, { method: "POST" });
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };
  const setItem = (id: string, patch: Partial<ReceiptItem>) => setR({ ...r, items: r.items.map((i) => (i.id === id ? { ...i, ...patch } : i)) });
  const setCharge = (id: string, patch: Partial<Charge>) => setR({ ...r, charges: r.charges.map((c) => (c.id === id ? { ...c, ...patch } : c)) });

  return (
    <div className="mx-auto max-w-xl space-y-4">
      {/* Two inputs: one opens the camera straight away, the other the gallery. */}
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <Button size="lg" className="whitespace-nowrap" onClick={() => cameraRef.current?.click()} busy={!!scanMsg}>
          <Camera className="h-5 w-5" /> {rawText ? "Scan again" : "Scan Receipt"}
        </Button>
        <Button size="lg" variant="outline" className="whitespace-nowrap px-4" onClick={() => fileRef.current?.click()} disabled={!!scanMsg} aria-label="Upload a photo of the bill">
          <ImageUp className="h-5 w-5" /> Upload
        </Button>
      </div>
      {scanMsg && <p className="animate-rise text-center font-hand text-lg text-brew">{scanMsg}</p>}
      {!v.geminiEnabled && (
        <p className="text-center text-xs text-muted">
          {DEVICE_MODE
            ? "Read right here on your phone, even offline. Flat, bright photos read best."
            : "Scanning on this device with Tesseract. Add a GEMINI_API_KEY on the server for sharper reading."}
        </p>
      )}
      {!r.items.length && !scanMsg && (
        <Button variant="outline" className="w-full" onClick={addItem}>
          <Keyboard className="h-4 w-4" /> No photo? Type the items in
        </Button>
      )}
      {!r.items.length && !scanMsg && (
        <div className="rounded-2xl border border-dashed border-line p-3">
          <p className="mb-2 text-center text-xs font-semibold uppercase tracking-wide text-muted">No bill handy? Try a sample</p>
          <div className="grid grid-cols-3 gap-2">
            {SAMPLE_BILLS.map((b) => (
              <button
                key={b.file}
                className="flex flex-col items-center gap-1 rounded-xl border border-line bg-paper p-2 text-center transition hover:-translate-y-0.5 hover:shadow-card"
                onClick={async () => onFile(await (await fetch(b.file)).blob())}
              >
                <img src={b.file} alt={`Sample bill: ${b.label}`} className="h-20 w-full rounded-md object-cover object-top" />
                <span className="text-xs font-semibold leading-tight">{b.label}</span>
                <span className="text-[10px] leading-tight text-muted">{b.hint}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {note && <p className="rounded-xl border border-haldi-ink/20 bg-haldi px-3 py-2 text-sm text-haldi-ink">{note}</p>}
      {rawText && (
        <details className="rounded-xl border border-line bg-paper px-3 py-2 text-sm">
          <summary className="cursor-pointer text-muted">What the scanner read</summary>
          <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-snug">{rawText}</pre>
        </details>
      )}
      <ErrorNote>{err}</ErrorNote>

      <div ref={paperRef} className="receipt-paper space-y-3 px-4 py-7">
        <Input value={r.merchant} onChange={(e) => setR({ ...r, merchant: e.target.value })} placeholder="Shop name (Raju Tapri)" className="text-center font-hand text-xl" />
        <div className="grid grid-cols-[1fr_3.2rem_5.5rem_2rem] gap-1.5 text-[11px] font-semibold uppercase text-muted">
          <span>Item</span><span className="text-center">Qty</span><span className="text-right">Amount ₹</span><span />
        </div>
        {r.items.map((i) => (
          <div key={i.id} className="animate-rise grid grid-cols-[1fr_3.2rem_5.5rem_2rem] items-center gap-1.5">
            <Input data-item-name value={i.name} onChange={(e) => setItem(i.id, { name: e.target.value })} placeholder="Item" aria-label="Item name" className="h-9 px-2 text-sm" />
            <Input type="number" min={1} value={i.quantity} onChange={(e) => setItem(i.id, { quantity: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} className="h-9 px-1 text-center text-sm" />
            <MoneyInput value={i.lineTotal} onChange={(p) => setItem(i.id, { lineTotal: Math.max(0, p) })} />
            <button className="grid h-9 place-items-center text-muted hover:text-[#8a3517]" onClick={() => setR({ ...r, items: r.items.filter((x) => x.id !== i.id) })} aria-label={`Remove ${i.name}`}><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
        <Button variant="soft" size="sm" onClick={addItem}><Plus className="h-4 w-4" /> Add item</Button>

        <div className="border-t border-dashed border-line pt-3" />
        {r.charges.map((c) => (
          <div key={c.id} className="grid grid-cols-[6rem_1fr_5.5rem_2rem] items-center gap-1.5">
            <select value={c.kind} onChange={(e) => setCharge(c.id, { kind: e.target.value as Charge["kind"], split: e.target.value === "tip" ? "equal" : "proportional" })} className="h-9 rounded-xl border border-line bg-white/80 px-1 text-sm">
              <option value="tax">Tax/GST</option><option value="service">Service</option><option value="discount">Discount</option><option value="tip">Tip</option><option value="roundoff">Round off</option><option value="other">Other</option>
            </select>
            <Input value={c.label} onChange={(e) => setCharge(c.id, { label: e.target.value })} className="h-9 px-2 text-sm" />
            <MoneyInput value={c.amount} onChange={(p) => setCharge(c.id, { amount: c.kind === "discount" ? -Math.abs(p) : p })} allowNegative />
            <button className="grid h-9 place-items-center text-muted" onClick={() => setR({ ...r, charges: r.charges.filter((x) => x.id !== c.id) })} aria-label="Remove charge"><Trash2 className="h-4 w-4" /></button>
          </div>
        ))}
        <Button variant="soft" size="sm" onClick={() => setR({ ...r, charges: [...r.charges, { id: rid(), kind: "tax", label: "GST", amount: 0, split: "proportional" }] })}><Plus className="h-4 w-4" /> Tax, tip or discount</Button>

        <div className="space-y-1 border-t border-ink/20 pt-3 text-sm">
          <div className="flex justify-between"><span>Items</span><span>{formatINR(itemsTotal)}</span></div>
          <div className="flex justify-between text-lg font-bold"><span>Total</span><span>{formatINR(total)}</span></div>
          <label className="flex items-center justify-between gap-2 text-muted">
            <span>Total printed on bill</span>
            <span className="w-28"><MoneyInput value={r.printedTotal ?? 0} onChange={(p) => setR({ ...r, printedTotal: p || null })} /></span>
          </label>
          {mismatch && (
            <div className="rounded-xl bg-haldi p-2 text-haldi-ink">
              Bill says {formatINR(r.printedTotal!)} but lines add up to {formatINR(total)}.{" "}
              <button className="font-semibold underline" onClick={() => setR({ ...r, charges: [...r.charges, { id: rid(), kind: "roundoff", label: "Round off", amount: r.printedTotal! - total, split: "proportional" }] })}>Add {formatINR(r.printedTotal! - total, { signed: true })} round-off</button>
            </div>
          )}
        </div>
      </div>

      <p className={cn("text-center text-xs", saveState === "error" ? "text-[#8a3517]" : "text-muted")}>
        {saveState === "saving"
          ? "Saving…"
          : saveState === "saved"
            ? DEVICE_MODE ? "Saved on this phone." : "Saved. Others see it once you share."
            : saveState === "error"
              ? DEVICE_MODE ? "Couldn't save on this phone; your edits are still here." : "Couldn't save. Check the connection; your edits are still here."
              : "\u00a0"}
      </p>
      <Button size="lg" busy={busy} disabled={!r.items.length || r.items.some((i) => !i.name.trim())} onClick={share}>
        <Share2 className="h-5 w-5" /> {DEVICE_MODE ? "Done: now pick who had what" : `Share with ${v.group.name}`}
      </Button>
    </div>
  );
}

function MoneyInput({ value, onChange, allowNegative }: { value: number; onChange: (paise: number) => void; allowNegative?: boolean }) {
  const [text, setText] = useState(value ? paiseToDecimal(value).replace(/\.00$/, "") : "");
  useEffect(() => {
    const parsed = parseRupees(text || "0");
    if (parsed !== value) setText(value ? paiseToDecimal(value).replace(/\.00$/, "") : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <Input
      inputMode="decimal"
      value={text}
      placeholder="0"
      onChange={(e) => {
        setText(e.target.value);
        const p = parseRupees(e.target.value || "0");
        if (p !== null && (allowNegative || p >= 0)) onChange(p);
      }}
      className="h-9 px-2 text-right text-sm"
    />
  );
}

// ---------------------------------------------------------------- claiming

/** How much of the item one sharer ends up with, in centi-units (for display). */
function sharePortion(st: BillAnalysis["items"][number], participantId: string): number {
  const total = st.shareClaims.reduce((a, c) => a + c.value, 0);
  const mine = st.shareClaims.find((c) => c.participantId === participantId)?.value ?? 0;
  return total ? Math.round((st.remainingCenti * mine) / total) : 0;
}

function Claiming({ v, me, isHost }: { v: View; me: P | null; isHost: boolean }) {
  const [actingId, setActingId] = useState<string | null>(me?.id ?? null);
  const acting = v.participants.find((p) => p.id === actingId) ?? me;
  const [err, setErr] = useState("");
  const [detail, setDetail] = useState<string | null>(null);
  const [payersOpen, setPayersOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const a = v.analysis;
  const byId = useMemo(() => new Map(v.participants.map((p) => [p.id, p])), [v.participants]);
  const myBreakdown = acting ? a.breakdown.find((b) => b.participantId === acting.id) : null;
  const doneCount = v.participants.filter((p) => p.done).length;

  const setClaim = async (itemId: string, mode: "units" | "share", value: number, pid = acting?.id) => {
    if (!pid) return;
    setErr("");
    try {
      await api(`/api/sessions/${v.session.id}/claims`, { method: "PUT", body: { participantId: pid, itemId, mode, value } });
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const finalize = async () => {
    setBusy(true);
    setErr("");
    try {
      await api(`/api/sessions/${v.session.id}/finalize`, { method: "POST" });
    } catch (e) {
      const d = (e as ApiError).details as { message: string }[] | undefined;
      setErr(d?.length ? d.map((x) => x.message).join(" · ") : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const blocking = a.issues.filter((i) => i.severity === "block");
  const payerNames = v.session.payers.filter((p) => p.amount > 0).map((p) => byId.get(p.participantId)?.name).join(" + ");

  return (
    <div className="lg:grid lg:grid-cols-[1fr_360px] lg:gap-6">
      <div className="space-y-3">
        {/* who's here */}
        <div className="flex flex-wrap items-center justify-center gap-2 py-2">
          {v.participants.map((p) => (
            <button key={p.id} onClick={() => (isHost || p.id === me?.id) && setActingId(p.id)} className={cn("relative flex flex-col items-center transition", p.id === acting?.id ? "scale-110" : "opacity-90")} title={p.name}>
              <Avatar seed={p.userId ?? p.id} name={p.name} size={p.id === acting?.id ? 54 : 40} ring={p.id === acting?.id} />
              {p.done && <span className="animate-pop absolute -right-1 top-0 grid h-4 w-4 place-items-center rounded-full bg-leaf text-[10px] text-white">✓</span>}
              <span className="mt-1 max-w-16 truncate text-[11px] text-muted">{p.id === me?.id ? "You" : p.name}</span>
            </button>
          ))}
          {isHost && <AddPerson sessionId={v.session.id} onError={setErr} />}
        </div>
        {isHost && acting && acting.id !== me?.id && (
          <p className="rounded-xl bg-chai-wash px-3 py-2 text-center text-sm">
            Picking for <b>{acting.name}</b>. <button className="underline" onClick={() => setActingId(me?.id ?? null)}>Back to me</button>
            {!v.claims.some((c) => c.participantId === acting.id) && acting.userId !== v.session.hostUserId && (
              <>
                {" · "}
                <button
                  className="underline"
                  onClick={() =>
                    api(`/api/sessions/${v.session.id}/participants/${acting.id}/remove`, { method: "POST" }).then(
                      () => setActingId(me?.id ?? null),
                      (e) => setErr((e as Error).message),
                    )
                  }
                >
                  Wasn't here? Remove
                </button>
              </>
            )}
          </p>
        )}
        {isHost && acting?.id === me?.id && v.participants.length > 1 && (
          <p className="text-center text-xs text-muted">Tip: tap a friend's face to pick what they had.</p>
        )}

        {acting && <Assistant v={v} participantId={acting.id} onApplied={setErr} />}

        {v.session.receipt.items.map((item) => {
          const st = a.items.find((x) => x.itemId === item.id)!;
          const myClaim = v.claims.find((c) => c.itemId === item.id && c.participantId === acting?.id);
          const unit = Math.round(item.lineTotal / item.quantity);
          const claimedUnits = Math.min(item.quantity, Math.floor(st.unitsClaimedCenti / 100));
          const step = myClaim?.mode === "units" && myClaim.value % 100 ? 50 : 100;
          return (
            <Card key={item.id} className={cn("space-y-2 transition", st.state === "overclaimed" && "border-[#e8b4a0] bg-[#fdf3ee]")}>
              <div className="flex items-start justify-between gap-2">
                <button className="text-left font-semibold" onClick={() => setDetail(item.id)}>
                  {item.name} <span className="font-normal text-muted">({formatINR(unit)} each)</span>
                </button>
                <span className="text-sm text-muted">x{item.quantity}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex flex-wrap gap-0.5">
                  {Array.from({ length: Math.min(item.quantity, 10) }).map((_, i) => (
                    <FoodIcon key={i} name={item.name} className="h-8 w-7" dim={i >= claimedUnits && !(st.shareClaims.length && st.state === "complete")} />
                  ))}
                  {item.quantity > 10 && <span className="self-center text-xs text-muted">+{item.quantity - 10}</span>}
                </div>
                {acting && (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      onClick={() => setClaim(item.id, "share", myClaim?.mode === "share" ? 0 : 100)}
                      className={cn("grid h-8 w-8 place-items-center rounded-lg border", myClaim?.mode === "share" ? "border-chai bg-chai text-white" : "border-line text-brew")}
                      aria-label="We shared this" title="We shared this"
                    >
                      <Users className="h-4 w-4" />
                    </button>
                    <button
                      disabled={!myClaim}
                      onClick={() => setClaim(item.id, "units", myClaim?.mode === "units" ? Math.max(0, myClaim.value - step) : 0)}
                      className="grid h-8 w-8 place-items-center rounded-lg border border-line text-brew disabled:opacity-40" aria-label={`One less ${item.name}`}
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="w-7 text-center text-sm font-semibold" title={myClaim?.mode === "share" ? "Your part of the shared portion" : undefined}>
                      {myClaim ? (myClaim.mode === "share" ? formatUnits(sharePortion(st, myClaim.participantId)) : formatUnits(myClaim.value)) : 0}
                    </span>
                    <button
                      onClick={() => setClaim(item.id, "units", (myClaim?.mode === "units" ? myClaim.value : 0) + 100)}
                      className="grid h-8 w-8 place-items-center rounded-lg bg-chai text-white shadow-[0_2px_0_#8b4c1f] active:translate-y-px" aria-label={`One more ${item.name}`}
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {st.unitClaims.map((c) => (
                  <Chip key={c.participantId} className="animate-pop"><Avatar seed={byId.get(c.participantId)?.userId ?? c.participantId} name="" size={16} />{byId.get(c.participantId)?.name} {formatUnits(c.value)}</Chip>
                ))}
                {st.shareClaims.length > 0 && (
                  <Chip tone="chai" className="animate-pop">
                    {st.shareClaims.map((c) => byId.get(c.participantId)?.name).join(" & ")} sharing{" "}
                    {st.shareClaims.every((c) => c.value === st.shareClaims[0].value)
                      ? `${formatUnits(sharePortion(st, st.shareClaims[0].participantId))} each`
                      : formatUnits(st.remainingCenti)}
                  </Chip>
                )}
                {st.state === "unassigned" && <Chip tone="haldi">{formatUnits(st.remainingCenti)} left · {formatINR(st.unassignedAmount)}</Chip>}
                {st.state === "overclaimed" && <Chip tone="haldi">Over-claimed!</Chip>}
              </div>
            </Card>
          );
        })}
        <ErrorNote>{err}</ErrorNote>
      </div>

      <aside className="mt-4 space-y-3 lg:sticky lg:top-20 lg:mt-0 lg:self-start">
        {myBreakdown && (
          <Card className="border-chai/40 bg-chai-wash text-center">
            <p className="text-sm text-muted">{acting?.id === me?.id ? "Your share so far" : `${acting?.name}'s share so far`}</p>
            <p key={myBreakdown.total} className="animate-pop text-3xl font-bold text-brew">{formatINR(myBreakdown.total)}</p>
            <p className="text-xs text-muted">Items {formatINR(myBreakdown.itemsSubtotal)}{myBreakdown.charges.filter((c) => c.amount).map((c) => ` + ${c.label} ${formatINR(c.amount)}`).join("")}</p>
          </Card>
        )}
        <Card className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span>Bill total</span><b>{formatINR(a.computedTotal)}</b>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span>Paid by</span>
            {isHost ? <button className="font-semibold text-chai underline" onClick={() => setPayersOpen(true)}>{payerNames || "Choose"}</button> : <b>{payerNames || "—"}</b>}
          </div>
          <div className="flex items-center justify-between text-sm"><span>Ready</span><b>{doneCount} of {v.participants.length}</b></div>
          {a.issues.map((i, k) => (
            <div key={k} className={cn("rounded-lg px-2 py-1.5 text-xs", i.severity === "block" ? "bg-haldi text-haldi-ink" : "bg-chai-wash text-muted")}>
              ⚠ {i.message}
              {isHost && i.code === "item-unassigned" && i.itemId && (
                <button className="ml-1 font-semibold underline" onClick={() => api(`/api/sessions/${v.session.id}/split-remaining`, { body: { itemId: i.itemId } }).catch((e) => setErr((e as Error).message))}>Split among everyone</button>
              )}
              {isHost && i.code === "item-overclaimed" && i.itemId && <button className="ml-1 font-semibold underline" onClick={() => setDetail(i.itemId!)}>Fix</button>}
            </div>
          ))}
          {isHost && (
            <Button variant="leaf" className="w-full" busy={busy} disabled={blocking.length > 0} onClick={finalize}>
              <Check className="h-4 w-4" /> Finalise bill
            </Button>
          )}
        </Card>
      </aside>

      {acting && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-cream/95 p-3 backdrop-blur">
          <div className="mx-auto max-w-md">
            <Button size="lg" variant={acting.done ? "leaf" : "brew"} onClick={() => api(`/api/sessions/${v.session.id}/done`, { body: { participantId: acting.id, done: !acting.done } }).catch((e) => setErr((e as Error).message))}>
              {acting.done ? <>✓ Confirmed · {formatINR(myBreakdown?.total ?? 0)} (tap to edit)</> : <>Confirm {acting.id === me?.id ? "My" : `${acting.name}'s`} Share • {formatINR(myBreakdown?.total ?? 0)}</>}
            </Button>
          </div>
        </div>
      )}

      <ItemSheet v={v} itemId={detail} onClose={() => setDetail(null)} isHost={isHost} setClaim={setClaim} />
      {isHost && <PayersSheet v={v} open={payersOpen} onClose={() => setPayersOpen(false)} />}
    </div>
  );
}

function AddPerson({ sessionId, onError }: { sessionId: string; onError: (msg: string) => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  return (
    <>
      <button onClick={() => setOpen(true)} className="flex flex-col items-center" title="Add someone without a phone">
        <span className="grid h-10 w-10 place-items-center rounded-full border-2 border-dashed border-line text-muted"><UserPlus className="h-4 w-4" /></span>
        <span className="mt-1 text-[11px] text-muted">Add</span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Add someone without a phone">
        <form className="space-y-3" onSubmit={async (e) => { e.preventDefault(); try { await api(`/api/sessions/${sessionId}/participants`, { body: { name } }); setName(""); } catch (err) { onError((err as Error).message); } setOpen(false); }}>
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" required maxLength={40} />
          <p className="text-xs text-muted">You'll pick items for them by tapping their face.</p>
          <Button size="lg" type="submit">Add</Button>
        </form>
      </Sheet>
    </>
  );
}

function ItemSheet({ v, itemId, onClose, isHost, setClaim }: { v: View; itemId: string | null; onClose: () => void; isHost: boolean; setClaim: (itemId: string, mode: "units" | "share", value: number, pid?: string) => Promise<void> }) {
  const item = v.session.receipt.items.find((i) => i.id === itemId);
  if (!item) return null;
  const claims = v.claims.filter((c) => c.itemId === item.id);
  return (
    <Sheet open onClose={onClose} title={item.name}>
      <p className="mb-3 text-sm text-muted">{item.quantity} on the bill · {formatINR(item.lineTotal)}. Sharers split whatever is left after individual picks, by their ratio.</p>
      <div className="space-y-2">
        {v.participants.map((p) => {
          const c = claims.find((x) => x.participantId === p.id);
          const editable = isHost || p.userId !== null;
          return (
            <div key={p.id} className="flex items-center gap-2 rounded-xl border border-line bg-paper p-2">
              <Avatar seed={p.userId ?? p.id} name={p.name} size={28} />
              <span className="flex-1 truncate text-sm">{p.name}</span>
              {editable && isHost ? (
                <>
                  <select value={c?.mode ?? "units"} onChange={(e) => setClaim(item.id, e.target.value as "units" | "share", 100, p.id)} className="h-8 rounded-lg border border-line bg-white px-1 text-xs">
                    <option value="units">ate</option>
                    <option value="share">shared ×</option>
                  </select>
                  <Input type="number" step={0.5} min={0} className="h-8 w-16 px-1 text-center text-sm" value={c ? c.value / 100 : 0} onChange={(e) => setClaim(item.id, c?.mode ?? "units", Math.round((Number(e.target.value) || 0) * 100), p.id)} />
                </>
              ) : (
                <span className="text-sm text-muted">{c ? (c.mode === "share" ? `shares ×${c.value / 100}` : formatUnits(c.value)) : "—"}</span>
              )}
            </div>
          );
        })}
      </div>
    </Sheet>
  );
}

function PayersSheet({ v, open, onClose }: { v: View; open: boolean; onClose: () => void }) {
  const total = v.analysis.computedTotal;
  const [amounts, setAmounts] = useState<Record<string, number>>({});
  const [err, setErr] = useState("");
  useEffect(() => {
    if (open) setAmounts(Object.fromEntries(v.session.payers.map((p) => [p.participantId, p.amount])));
  }, [open, v.session.payers]);
  const sum = Object.values(amounts).reduce((a, b) => a + b, 0);
  return (
    <Sheet open={open} onClose={onClose} title="Who paid the tapri?">
      <div className="space-y-2">
        {v.participants.map((p) => (
          <div key={p.id} className="flex items-center gap-2">
            <button className="flex flex-1 items-center gap-2 text-left text-sm" onClick={() => setAmounts({ [p.id]: total })}>
              <Avatar seed={p.userId ?? p.id} name={p.name} size={28} /> {p.name} <span className="text-xs text-chai">(paid all)</span>
            </button>
            <span className="w-28"><MoneyInput value={amounts[p.id] ?? 0} onChange={(x) => setAmounts({ ...amounts, [p.id]: x })} /></span>
          </div>
        ))}
        <p className={cn("text-sm", sum === total ? "text-leaf" : "text-haldi-ink")}>Paid {formatINR(sum)} of {formatINR(total)}</p>
        <ErrorNote>{err}</ErrorNote>
        <Button size="lg" onClick={async () => {
          try {
            await api(`/api/sessions/${v.session.id}/payers`, { method: "PUT", body: { payers: Object.entries(amounts).filter(([, a]) => a > 0).map(([participantId, amount]) => ({ participantId, amount })) } });
            onClose();
          } catch (e) { setErr((e as Error).message); }
        }}>Save</Button>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- AI assistant

type SpeechRec = { lang: string; interimResults: boolean; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; start: () => void };

function Assistant({ v, participantId, onApplied }: { v: View; participantId: string; onApplied: (err: string) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<InterpretResult | null>(null);
  const [listening, setListening] = useState(false);
  const items = new Map(v.session.receipt.items.map((i) => [i.id, i]));
  const SR = typeof window !== "undefined" ? ((window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => SpeechRec }).webkitSpeechRecognition) : undefined;

  const ask = async (t = text) => {
    if (!t.trim()) return;
    setBusy(true);
    try {
      setResult(await api<InterpretResult>(`/api/sessions/${v.session.id}/interpret`, { body: { text: t } }));
    } catch (e) {
      onApplied((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const apply = async () => {
    if (!result) return;
    for (const m of result.matches) {
      await api(`/api/sessions/${v.session.id}/claims`, { method: "PUT", body: { participantId, itemId: m.itemId, mode: m.mode, value: m.value } }).catch((e) => onApplied((e as Error).message));
    }
    setResult(null);
    setText("");
  };

  return (
    <div className="space-y-2">
      <form onSubmit={(e) => { e.preventDefault(); void ask(); }} className="flex items-center gap-2 rounded-2xl border border-line bg-paper p-1.5 pl-2 shadow-card">
        {SR && (
          <button type="button" aria-label="Speak your order" className={cn("grid h-9 w-9 place-items-center rounded-xl", listening ? "bg-chai text-white" : "text-brew")}
            onClick={() => {
              const rec = new SR();
              rec.lang = "en-IN";
              rec.interimResults = false;
              rec.onresult = (e) => { const t = e.results[0][0].transcript; setText(t); void ask(t); };
              rec.onend = () => setListening(false);
              setListening(true);
              rec.start();
            }}>
            <Mic className="h-4 w-4" />
          </button>
        )}
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Speak: "I had 2 chai and half a sandwich"`} className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted/80" />
        <Button size="sm" type="submit" busy={busy} aria-label="Understand"><Sparkles className="h-4 w-4" /></Button>
      </form>
      {result && (
        <Card className="animate-rise space-y-2 text-sm">
          {result.matches.length > 0 && (
            <>
              <p className="font-semibold">Got it:</p>
              {result.matches.map((m) => (
                <p key={m.itemId + m.mode}>• {m.mode === "share" ? "Shared" : formatUnits(m.value)} {items.get(m.itemId)?.name} <span className="text-muted">(“{m.phrase}”)</span></p>
              ))}
            </>
          )}
          {result.clarifications.map((c, k) => (
            <div key={k} className="rounded-lg bg-haldi p-2 text-haldi-ink">
              <p>{c.question}</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {c.candidateItemIds.map((id) => (
                  <button key={id} className="rounded-full border border-haldi-ink/30 bg-paper px-2 py-0.5 text-xs" onClick={() => api(`/api/sessions/${v.session.id}/claims`, { method: "PUT", body: { participantId, itemId: id, mode: "units", value: 100 } }).catch((e) => onApplied((e as Error).message))}>+1 {items.get(id)?.name}</button>
                ))}
              </div>
            </div>
          ))}
          <div className="flex gap-2">
            {result.matches.length > 0 && <Button size="sm" onClick={apply}>Add to my order</Button>}
            <Button size="sm" variant="ghost" onClick={() => setResult(null)}>Dismiss</Button>
          </div>
          <p className="text-[11px] text-muted">Understood by {result.engine === "gemini" ? "Gemini" : "on-server rules"} · nothing is added until you tap.</p>
        </Card>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- settlement

function Settlement({ v, me, mine, isHost }: { v: View; me: User; mine: P | null; isHost: boolean }) {
  const st = v.session.settlement!;
  const byId = new Map(v.participants.map((p) => [p.id, p]));
  const myB = mine ? st.breakdown.find((b) => b.participantId === mine.id) : null;
  const myBal = mine ? st.balances.find((b) => b.participantId === mine.id) : null;
  const payers = v.session.payers.filter((p) => p.amount > 0).map((p) => byId.get(p.participantId)?.name).join(" & ");
  const settled = v.session.status === "settled";
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<{ id: string; mode: "pay" | "collect" } | null>(null);
  const [sendTo, setSendTo] = useState<string | null>(null);
  const act = (id: string, action: string) => api(`/api/transfers/${id}/${action}`, { method: "POST" }).catch((e) => setErr((e as Error).message));
  const myDebt = v.transfers.find((t) => t.fromParticipantId === mine?.id && t.status === "pending");

  const summary = (b: typeof myB) => {
    if (!b) return "";
    const tax = b.charges.filter((c) => c.kind === "tax").reduce((a, c) => a + c.amount, 0);
    const rest = b.charges.filter((c) => c.kind !== "tax" && c.amount);
    return [`Items ${formatINR(b.itemsSubtotal)}`, tax ? `GST ${formatINR(tax)}` : "", ...rest.map((c) => `${c.label} ${formatINR(c.amount)}`)].filter(Boolean).join(" + ");
  };

  return (
    <div className="mx-auto max-w-md space-y-4">
      <Card className="flex items-center justify-between">
        <div>
          <p className="font-semibold">Total Bill: {formatINR(st.billTotal)} • Paid by {payers}</p>
          <p className="text-sm text-muted">{v.session.title}</p>
        </div>
        <span className={cn("stamp animate-stamp px-2 py-1 text-center text-[11px] font-bold uppercase leading-tight", settled ? "text-leaf" : "text-chai")}>
          {settled ? <>Hisaab<br />barabar</> : <>Settlement<br />pending</>}
        </span>
      </Card>

      {myB && (
        <Card className="border-2 border-chai/60 bg-chai-wash text-center">
          <p className="text-2xl font-bold text-brew">Your Net Share: {formatINR(myB.total)}</p>
          <p className="text-sm text-muted">{summary(myB)}</p>
          {myBal && myBal.net > 0 && <p className="mt-1 text-sm text-leaf">You paid {formatINR(myBal.paid)} — friends owe you {formatINR(myBal.net)}</p>}
        </Card>
      )}

      <section className="space-y-2">
        <h3 className="font-semibold">Who pays whom <span className="text-xs font-normal text-muted">(fewest payments possible)</span></h3>
        {v.transfers.length === 0 && <p className="text-sm text-muted">Nobody owes anybody. 🎉</p>}
        {v.transfers.map((t) => {
          const from = byId.get(t.fromParticipantId)!;
          const to = byId.get(t.toParticipantId)!;
          const meFrom = from.userId === me.id;
          // The host acts for friends without the app.
          const canSend = meFrom || (isHost && from.kind === "offline");
          const canReceive = to.userId === me.id || (isHost && to.kind === "offline");
          const actions = [
            !meFrom && (canReceive || isHost) && t.status === "pending" && <Button key="send" size="sm" variant="outline" onClick={() => setSendTo(from.id)} aria-label={`Send ${from.name} their share`}><Send className="h-3.5 w-3.5" /> Send</Button>,
            canSend && !canReceive && t.status === "pending" && <Button key="pay" size="sm" variant="outline" onClick={() => setOpen({ id: t.id, mode: "pay" })}>Pay</Button>,
            canSend && !canReceive && t.status === "sent" && <Button key="undo-sent" size="sm" variant="ghost" onClick={() => act(t.id, "undo")}>Undo</Button>,
            canReceive && !meFrom && t.status === "pending" && <Button key="collect" size="sm" variant="outline" onClick={() => setOpen({ id: t.id, mode: "collect" })}>Collect</Button>,
            canReceive && t.status !== "confirmed" && <Button key="got" size="sm" variant="leaf" onClick={() => act(t.id, "confirm")}>Got it</Button>,
            canReceive && t.status === "confirmed" && <Button key="undo-got" size="sm" variant="ghost" onClick={() => act(t.id, "unconfirm")} title="Tapped Got it by mistake?">Undo</Button>,
          ].filter(Boolean);
          return (
            <Card key={t.id} className="animate-rise py-3">
              <div className="flex items-center gap-3">
                <Avatar seed={from.userId ?? from.id} name={from.name} size={32} />
                <p className="min-w-0 flex-1 text-sm">
                  <b>{meFrom ? "You" : from.name}</b> owe{meFrom ? "" : "s"} <b>{to.userId === me.id ? "you" : to.name}</b> — {formatINR(t.amount)}
                  <br />
                  <span className={cn("text-xs", t.status === "confirmed" ? "text-leaf" : t.status === "sent" ? "text-chai" : "text-muted")}>
                    {t.status === "confirmed" ? "✓ Received" : t.status === "sent" ? `Marked sent — waiting for ${to.name} to confirm` : "Not paid yet"}
                  </span>
                </p>
                {/* One button fits beside the text; more get their own row. */}
                {actions.length === 1 && actions}
              </div>
              {actions.length > 1 && <div className="mt-2 flex flex-wrap justify-end gap-2">{actions}</div>}
            </Card>
          );
        })}
      </section>

      {myDebt && (
        <Button size="lg" onClick={() => setOpen({ id: myDebt.id, mode: "pay" })}>
          Pay {byId.get(myDebt.toParticipantId)?.name} {formatINR(myDebt.amount)} via UPI
        </Button>
      )}
      {myDebt && <p className="text-center text-xs text-muted">Opens GPay, PhonePe, Paytm or any UPI app · marked paid only when {byId.get(myDebt.toParticipantId)?.name} confirms</p>}
      <ErrorNote>{err}</ErrorNote>

      {settled && (
        <div className="flex flex-col items-center py-4">
          <ClinkingGlasses />
          <p className="mt-2 font-hand text-2xl font-bold text-leaf">Settled!</p>
        </div>
      )}

      <details className="rounded-2xl border border-line bg-paper p-4">
        <summary className="cursor-pointer font-semibold">Everyone's breakdown</summary>
        <div className="mt-3 space-y-4">
          {st.breakdown.map((b) => (
            <div key={b.participantId} className="text-sm">
              <p className="flex justify-between font-semibold"><span>{byId.get(b.participantId)?.name}</span><span>{formatINR(b.total)}</span></p>
              {b.items.map((i) => <p key={i.itemId} className="flex justify-between text-muted"><span>{i.mode === "share" ? `shared ${i.name}` : `${formatUnits(i.value)} × ${i.name}`}</span><span>{formatINR(i.amount)}</span></p>)}
              {b.charges.filter((c) => c.amount).map((c) => <p key={c.chargeId} className="flex justify-between text-muted"><span>{c.label}</span><span>{formatINR(c.amount)}</span></p>)}
            </div>
          ))}
        </div>
      </details>

      {isHost && v.session.status === "settling" && v.transfers.every((t) => t.status === "pending") && (
        <Button variant="ghost" className="w-full" onClick={() => api(`/api/sessions/${v.session.id}/reopen`, { method: "POST" }).catch((e) => setErr(e.message))}>Reopen bill for changes</Button>
      )}

      <PaySheet
        transfer={v.transfers.find((t) => t.id === open?.id) ?? null}
        mode={open?.mode ?? "pay"}
        v={v}
        onClose={() => setOpen(null)}
        onSent={(id) => act(id, "sent")}
        onReceived={(id) => act(id, "confirm")}
      />
      {sendTo && <SendSheet debtorId={sendTo} v={v} onClose={() => setSendTo(null)} />}
    </div>
  );
}

/** A friend's share as a WhatsApp/SMS message, so they get their amount on their own phone without the app. */
function SendSheet({ debtorId, v, onClose }: { debtorId: string; v: View; onClose: () => void }) {
  const [note, setNote] = useState("");
  const st = v.session.settlement!;
  const from = v.participants.find((p) => p.id === debtorId);
  if (!from) return null;
  const text = shareMessage({
    name: from.name,
    billTitle: v.session.title,
    breakdown: st.breakdown.find((b) => b.participantId === from.id),
    paid: st.balances.find((b) => b.participantId === from.id)?.paid ?? 0,
    pay: v.transfers
      .filter((t) => t.fromParticipantId === from.id && t.status === "pending")
      .map((t) => {
        const to = v.participants.find((p) => p.id === t.toParticipantId);
        return { name: to?.name ?? "them", upiId: to?.upiId ?? null, amount: t.amount };
      }),
  });
  const send = async () => {
    const r = await shareText(text, `Send ${from.name} their share`);
    setNote(r === "copied" ? `Copied. Paste it in your chat with ${from.name}.` : r === "failed" ? "Couldn't open sharing here. Use Copy message instead." : "");
  };
  return (
    <Sheet open onClose={onClose} title={`Send ${from.name} their share`}>
      <p className="text-sm text-muted">Goes out from your phone on WhatsApp or SMS. {from.name} doesn't need the app.</p>
      <p className="mt-3 max-h-[50dvh] overflow-y-auto whitespace-pre-wrap rounded-xl border border-line bg-paper p-3 text-sm leading-relaxed">{text}</p>
      <Button size="lg" className="mt-4" onClick={send}><Send className="h-4 w-4" /> Send on WhatsApp, SMS…</Button>
      <CopyButton text={text} label="Copy message" failed="Long-press the message to copy" className="mt-2 w-full" />
      {note && <p role="status" className="mt-2 text-center text-xs text-muted">{note}</p>}
    </Sheet>
  );
}

/**
 * pay: the payer opens their UPI app (or scans the QR on a laptop), then says they paid.
 * collect: the receiver shows their UPI QR to the friend who owes them; amount pre-filled.
 */
function PaySheet({ transfer, mode, v, onClose, onSent, onReceived }: { transfer: Transfer | null; mode: "pay" | "collect"; v: View; onClose: () => void; onSent: (id: string) => void; onReceived: (id: string) => void }) {
  const [qr, setQr] = useState("");
  const from = transfer ? v.participants.find((p) => p.id === transfer.fromParticipantId) : null;
  const to = transfer ? v.participants.find((p) => p.id === transfer.toParticipantId) : null;
  const upi = transfer && to?.upiId
    ? `upi://pay?${new URLSearchParams({ pa: to.upiId, pn: to.name, am: paiseToDecimal(transfer.amount), cu: "INR", tn: `Chai Maths: ${v.session.title}`.slice(0, 50) }).toString()}`
    : "";
  useEffect(() => {
    if (upi) QRCode.toDataURL(upi, { margin: 1, width: 260 }).then(setQr);
  }, [upi]);
  if (!transfer || !to || !from) return null;
  const demoUpi = to.upiId?.endsWith("@chaidemo") && (
    <p className="rounded-xl bg-chai-wash p-2 text-xs text-brew">Demo UPI ID: UPI apps will refuse it and no money moves. Tap the button below to carry on with the demo.</p>
  );

  if (mode === "collect")
    return (
      <Sheet open onClose={onClose} title={`Collect ${formatINR(transfer.amount)} from ${from.name}`}>
        {to.upiId ? (
          <div className="space-y-3 text-center">
            <p className="text-sm">Ask {from.name} to scan this with GPay, PhonePe, Paytm or any UPI app. The amount is already filled in.</p>
            {qr && <img src={qr} alt={`UPI QR to pay ${to.upiId}`} className="mx-auto h-56 w-56 rounded-xl border border-line" />}
            <p className="font-mono text-xs">{to.upiId}</p>
            {demoUpi}
          </div>
        ) : (
          <p className="rounded-xl bg-haldi p-3 text-sm text-haldi-ink">
            {to.kind === "offline" ? `${to.name} has no UPI ID saved, so there's no QR to show.` : "Add your UPI ID in your profile to show a payment QR here."} Cash works too.
          </p>
        )}
        <div className="mt-4 border-t border-line pt-4">
          <Button variant="leaf" size="lg" onClick={() => { onReceived(transfer.id); onClose(); }}>Got it: {from.name} paid {formatINR(transfer.amount)}</Button>
          <p className="mt-2 text-center text-[11px] text-muted">Tap only once the money has arrived, or you got cash.</p>
        </div>
      </Sheet>
    );

  return (
    <Sheet open onClose={onClose} title={`Pay ${to.name} ${formatINR(transfer.amount)}`}>
      {to.upiId ? (
        <div className="space-y-3 text-center">
          <a href={upi} className="flex h-14 w-full items-center justify-center rounded-2xl bg-brew px-5 text-base font-semibold text-[#fff6ea] shadow-[0_3px_0_#3a2414] active:translate-y-[2px]">Open UPI app</a>
          <p className="text-xs text-muted">On a laptop? Scan this with your phone's UPI app.</p>
          {qr && <img src={qr} alt={`UPI QR for ${to.upiId}`} className="mx-auto h-44 w-44 rounded-xl border border-line" />}
          <p className="font-mono text-xs">{to.upiId}</p>
          {demoUpi}
        </div>
      ) : (
        <p className="rounded-xl bg-haldi p-3 text-sm text-haldi-ink">{to.name} hasn't added a UPI ID yet. Pay them in cash or ask them to add it in their profile.</p>
      )}
      <div className="mt-4 border-t border-line pt-4">
        <Button variant="outline" className="w-full" onClick={() => { onSent(transfer.id); onClose(); }}>I've paid: ask {to.name} to confirm</Button>
        <p className="mt-2 text-center text-[11px] text-muted">Opening a UPI app doesn't count as paid. {to.name} confirms when the money lands.</p>
      </div>
    </Sheet>
  );
}
