"use client";
import { ReceiptText, Share2, UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { AvatarStack, ChaiGlass, TapriBanner } from "@/components/art";
import { Avatar } from "@/components/art";
import { Button, Card, Chip, ErrorNote, Input, Label, Sheet, Spinner } from "@/components/ui";
import { formatINR } from "@/lib/engine/money";
import { friends, gangSize } from "@/lib/words";
import { api, DEVICE_MODE, useLive } from "@/lib/client/api";
import { to } from "@/lib/client/routes";
import { CopyButton } from "@/components/copy-button";
import type { Receipt } from "@/lib/types";

type GroupData = {
  group: {
    id: string; name: string; emoji: string; inviteCode: string; iOwe: number; owedToMe: number;
    members: { userId: string; name: string; offline: boolean; upiId: string | null }[];
    sessions: { id: string; title: string; status: string; createdAt: string; merchant: string; total: number; participants: number; done: number; unassigned: string[]; receipt: Receipt }[];
  };
  insights: { outings: number; spent: number; favourite: { name: string; count: number } | null; average: number };
  activity: { id: string; message: string; createdAt: string }[];
};

const STATUS: Record<string, string> = { draft: "Scanning bill", open: "Active Session", settling: "Settling up", settled: "Settled" };

export default function GroupView({ groupId }: { groupId: string }) {
  const router = useRouter();
  const { data, error } = useLive<GroupData>(`/api/groups/${groupId}`, `group:${groupId}`, "group:update", "refetch");
  const [invite, setInvite] = useState(false);
  const [qr, setQr] = useState("");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const link = typeof window !== "undefined" && data ? `${window.location.origin}${to.join(data.group.inviteCode)}` : "";
  useEffect(() => {
    if (invite && link && !DEVICE_MODE) QRCode.toDataURL(link, { margin: 1, width: 240, color: { dark: "#3a2a1d", light: "#fffaf2" } }).then(setQr);
  }, [invite, link]);

  if (error) return <main className="mx-auto max-w-md p-6"><ErrorNote>{error.message}</ErrorNote><Link className="mt-4 block text-brew underline" href="/">Home</Link></main>;
  if (!data) return <Spinner label="Pouring chai…" />;
  const { group, insights, activity } = data;
  const unsettled = group.sessions.filter((s) => s.status !== "settled");
  // Feature the bill people are still picking from; list the rest below it.
  const active = unsettled.find((s) => s.status === "open" || s.status === "draft") ?? unsettled[0];
  const otherOpen = unsettled.filter((s) => s !== active);
  const history = group.sessions.filter((s) => s.status === "settled");

  const startBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ sessionId: string }>(`/api/groups/${group.id}/sessions`, { body: { title: title || `Chai at ${new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short" })}` } });
      router.push(to.bill(r.sessionId));
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-md pb-12 sm:pt-6">
      <Link href="/"><TapriBanner subtitle="Mini intelligent bill-splitting cutting chai stall" /></Link>
      <div className="space-y-4 px-4 pt-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="line-clamp-2 min-w-0 text-xl font-bold leading-tight">{group.emoji} {group.name}</h2>
          <button onClick={() => setInvite(true)} className="flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-paper px-2 py-1 text-xs font-medium shadow-card">
            <AvatarStack people={group.members.map((m) => ({ id: m.userId, name: m.name }))} size={20} />
            {gangSize(group.members.length)}
          </button>
        </div>

        {group.members.length === 1 && (
          <button onClick={() => setInvite(true)} className="flex w-full items-center gap-3 rounded-2xl border border-dashed border-chai/50 bg-chai-wash/60 p-3 text-left text-sm">
            <UserPlus className="h-5 w-5 shrink-0 text-chai" />
            <span><b>Add the friends you eat with.</b> {DEVICE_MODE ? "They don't need the app: you pick for them on this phone." : "Share the invite, or add friends who don't have the app."}</span>
          </button>
        )}

        {(group.iOwe > 0 || group.owedToMe > 0) && (
          <div className="flex gap-2">
            {group.iOwe > 0 && <Chip tone="haldi">You owe {formatINR(group.iOwe)}</Chip>}
            {group.owedToMe > 0 && <Chip tone="leaf">You're owed {formatINR(group.owedToMe)}</Chip>}
          </div>
        )}

        {active && (
          <Link href={to.bill(active.id)} className="block animate-rise">
            <Card className="flex items-center gap-3 bg-chai-wash/60">
              <div className="min-w-0 flex-1">
                <Chip tone="chai">{STATUS[active.status]}</Chip>
                <p className="mt-2 truncate font-semibold">{active.title}</p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-chai-soft">
                  <div className="h-full rounded-full bg-chai transition-all duration-500" style={{ width: `${active.participants ? (active.done / active.participants) * 100 : 0}%` }} />
                </div>
                <p className="mt-1 text-xs text-muted">{active.done} of {friends(active.participants)} ready</p>
              </div>
              <ChaiGlass className="h-14 w-11" steam />
            </Card>
          </Link>
        )}

        {active && active.receipt.items.length > 0 && (
          <div className="receipt-paper px-5 py-6 font-mono text-[13px]">
            {active.receipt.items.map((i) => (
              <div key={i.id} className="flex justify-between py-0.5"><span>{i.name} x{i.quantity}</span><span>— {formatINR(i.lineTotal)}</span></div>
            ))}
            <div className="my-2 border-t border-dashed border-line" />
            {active.receipt.charges.map((c) => (
              <div key={c.id} className="flex justify-between py-0.5 text-muted"><span>{c.label}</span><span>{formatINR(c.amount)}</span></div>
            ))}
            <div className="mt-2 flex justify-between border-t border-ink/20 pt-2 text-base font-bold"><span>Total</span><span>{formatINR(active.total)}</span></div>
          </div>
        )}

        {otherOpen.map((s) => (
          <Link key={s.id} href={to.bill(s.id)} className="block">
            <Card className="flex items-center justify-between gap-2 py-3">
              <div className="min-w-0">
                <p className="truncate font-semibold">{s.title}</p>
                <p className="text-xs text-muted">{STATUS[s.status]} · {formatINR(s.total)}</p>
              </div>
              <Chip tone={s.status === "settling" ? "haldi" : "chai"}>{s.status === "settling" ? "Payments due" : "Open"}</Chip>
            </Card>
          </Link>
        ))}

        {(!active || active.status === "settling") && (
          <form onSubmit={startBill} className="space-y-2">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Where are you? e.g. Chai & Bun Maska at Raju Tapri" maxLength={60} />
            <Button size="lg" busy={busy} type="submit"><ReceiptText className="h-5 w-5" /> Start the bill</Button>
            <p className="text-center text-xs text-muted">Next: scan it, upload a photo, or type the items in yourself.</p>
            <ErrorNote>{err}</ErrorNote>
          </form>
        )}
        {active?.unassigned.slice(0, 2).map((u) => (
          <p key={u} className="flex items-center gap-2 rounded-xl border border-haldi-ink/20 bg-haldi px-3 py-2 text-sm text-haldi-ink">⚠ {u}</p>
        ))}

        {insights.outings > 0 && (
          <Card className="grid grid-cols-3 gap-2 text-center">
            <div><p className="text-lg font-bold">{insights.outings}</p><p className="text-[11px] text-muted">outings</p></div>
            <div><p className="text-lg font-bold">{formatINR(insights.spent)}</p><p className="text-[11px] text-muted">spent together</p></div>
            <div><p className="truncate text-lg font-bold">{insights.favourite?.count ?? 0}×</p><p className="truncate text-[11px] text-muted">{insights.favourite?.name ?? "—"}</p></div>
          </Card>
        )}

        {history.length > 0 && (
          <section>
            <h3 className="mb-2 font-hand text-xl text-brew">Purane hisaab</h3>
            <div className="space-y-2">
              {history.map((s) => (
                <Link key={s.id} href={to.bill(s.id)}><Card className="mb-2 flex items-center justify-between py-3"><span className="truncate">{s.title}</span><span className="font-semibold">{formatINR(s.total)}</span></Card></Link>
              ))}
            </div>
          </section>
        )}

        <section>
          <h3 className="mb-2 font-hand text-xl text-brew">Tapri talk</h3>
          <Card className="space-y-2 py-3 text-sm">
            {activity.length === 0 && <p className="text-muted">Nothing yet.</p>}
            {activity.slice(0, 12).map((a) => (
              <p key={a.id} className="flex justify-between gap-3"><span>{a.message}</span><span className="shrink-0 text-xs text-muted">{new Date(a.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span></p>
            ))}
          </Card>
        </section>
      </div>

      <Sheet open={invite} onClose={() => setInvite(false)} title={DEVICE_MODE ? `Friends in ${group.name}` : `Invite to ${group.name}`}>
        <div className="space-y-4">
          {DEVICE_MODE ? (
            <p className="text-sm text-muted">Everyone's bills are kept on this phone. New bills include the whole gang; tap a face on the bill to pick for that friend.</p>
          ) : (
            <div className="space-y-3 text-center">
              {qr && <img src={qr} alt="Invite QR code" className="mx-auto h-48 w-48 rounded-xl border border-line" />}
              <p className="break-all rounded-xl bg-paper p-2 font-mono text-xs">{link}</p>
              <div className="flex gap-2">
                <CopyButton text={link} className="flex-1" />
                {typeof navigator !== "undefined" && "share" in navigator && (
                  <Button className="flex-1" onClick={() => navigator.share({ title: group.name, text: `Join ${group.name} on Chai Maths`, url: link }).catch(() => {})}><Share2 className="h-4 w-4" /> Share</Button>
                )}
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            {group.members.map((m) => (
              <div key={m.userId} className="flex items-center gap-2 text-sm">
                <Avatar seed={m.userId} name={m.name} size={28} />
                <span className="flex-1 truncate">{m.name}</span>
                <span className="truncate text-xs text-muted">{m.upiId ?? (m.offline ? "no UPI ID" : "")}</span>
              </div>
            ))}
          </div>
          <AddFriend groupId={group.id} />
        </div>
      </Sheet>
    </main>
  );
}

/** A friend without the app: the bill's host picks and settles for them. */
function AddFriend({ groupId }: { groupId: string }) {
  const [name, setName] = useState("");
  const [upi, setUpi] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <form
      className="space-y-2 rounded-2xl border border-dashed border-line p-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr("");
        try {
          await api(`/api/groups/${groupId}/friends`, { body: { name, upiId: upi.trim() || null } });
          setName("");
          setUpi("");
        } catch (e) {
          setErr((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Label>{DEVICE_MODE ? "Add a friend" : "Add a friend without the app"}</Label>
      <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name, e.g. Rahul" required maxLength={40} />
      <Input value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="Their UPI ID (optional, so you can pay them)" autoCapitalize="none" />
      <ErrorNote>{err}</ErrorNote>
      <Button variant="outline" className="w-full" busy={busy} type="submit"><UserPlus className="h-4 w-4" /> Add to the gang</Button>
    </form>
  );
}
