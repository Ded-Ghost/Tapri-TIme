"use client";
import { RotateCcw } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Avatar, TapriBanner } from "@/components/art";
import { Button, Card, Chip, ErrorNote, Spinner } from "@/components/ui";
import { SAMPLE_BILLS } from "@/lib/client/scan";
import { api, DEVICE_MODE } from "@/lib/client/api";

type DemoInfo = {
  enabled: boolean;
  users: { id: string; name: string; upiId: string | null }[];
  current: { id: string; name: string; demo: boolean } | null;
  previous: { id: string; name: string } | null;
};

const ROLE: Record<string, string> = {
  Sid: "Host of tonight's ₹650 bill: still has to pick, then finalise",
  Rahul: "Done picking. Paid his share of Maggi night",
  Aman: "Done picking. Marked Maggi night as sent; Neha must confirm",
  Priya: "Shared the bun maska with Sid",
  Neha: "Paid for Maggi night: confirm Aman's payment",
};

export default function DemoView() {
  const router = useRouter();
  const [info, setInfo] = useState<DemoInfo | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");

  const load = useCallback(() => api<DemoInfo>("/api/demo").then(setInfo, (e) => setErr(e.message)), []);
  useEffect(() => void load(), [load]);

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const become = (id: string) => run(id, async () => {
    await api(`/api/demo/login/${id}`, { method: "POST" });
    router.push("/");
  });

  if (!info) return <Spinner label="Setting up the tapri…" />;

  return (
    <main className="mx-auto max-w-md pb-12 sm:pt-6">
      <TapriBanner title="Demo Tapri" subtitle="Five friends, real bills, every stage of splitting" />
      <div className="space-y-4 px-4 pt-5">
        <ErrorNote>{err}</ErrorNote>
        {!info.enabled ? (
          <Card>Demo mode is off on this server. Set <code>DEMO_MODE=1</code> to turn it on.</Card>
        ) : (
          <>
            <Card className="space-y-3">
              <p className="text-sm text-muted">
                Loads <b>College Chai Gang</b> (5 friends) and <b>Hostel Roommates</b> with:
              </p>
              <ul className="space-y-1 text-sm">
                <li>☕ <b>Live:</b> Chai &amp; Bun Maska at Raju Tapri: ₹650, 4 of 5 ready, Samosa Pav unclaimed</li>
                <li>🍜 <b>Settling:</b> Maggi night: one paid, one awaiting confirmation, one unpaid</li>
                <li>🥟 <b>Settled:</b> Sunday momos (two people paid), exam chai, late-night parathas</li>
              </ul>
              <Button size="lg" busy={busy === "seed"} onClick={() => run("seed", async () => { await api("/api/demo/seed", { method: "POST" }); await load(); })}>
                {info.users.length ? <><RotateCcw className="h-4 w-4" /> Reset demo data</> : "Load demo data"}
              </Button>
              <p className="text-[11px] text-muted">Only demo data is touched. Demo UPI IDs end in @chaidemo, which no UPI app accepts, so no real money can move.</p>
            </Card>

            {info.users.length > 0 && (
              <section className="space-y-2">
                <h2 className="font-hand text-xl text-brew">Be one of the gang</h2>
                {info.users.map((u) => (
                  <Card key={u.id} className="flex items-center gap-3 py-3">
                    <Avatar seed={u.id} name={u.name} size={44} ring={info.current?.id === u.id} />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{u.name} {info.current?.id === u.id && <Chip tone="leaf">you now</Chip>}</p>
                      <p className="text-xs text-muted">{ROLE[u.name]}</p>
                    </div>
                    <Button size="sm" variant={info.current?.id === u.id ? "soft" : "brew"} busy={busy === u.id} onClick={() => become(u.id)}>
                      {info.current?.id === u.id ? "Open" : `Be ${u.name}`}
                    </Button>
                  </Card>
                ))}
                <p className="text-xs text-muted">{DEVICE_MODE ? "Tip: switch between friends here to see each person's side of the same bills." : "Tip: open two browsers (or one incognito) as Sid and Rahul to watch claims sync live."}</p>
              </section>
            )}

            {info.previous && (
              <Button variant="outline" className="w-full" busy={busy === "restore"} onClick={() => run("restore", async () => { await api("/api/demo/restore", { method: "POST" }); router.push("/"); })}>
                Switch back to my own profile ({info.previous.name})
              </Button>
            )}
            {info.current?.demo && !info.previous && (
              <Button variant="ghost" className="w-full" onClick={() => run("logout", async () => { await api("/api/demo/logout", { method: "POST" }); await load(); })}>
                Leave demo
              </Button>
            )}
          </>
        )}

        <section className="space-y-2">
          <h2 className="font-hand text-xl text-brew">Sample bills to scan</h2>
          <p className="text-sm text-muted">Start a new bill and tap a sample, or download one and upload it like a photo.</p>
          <div className="grid grid-cols-3 gap-2">
            {SAMPLE_BILLS.map((b) => (
              <a key={b.file} href={b.file} download className="rounded-xl border border-line bg-paper p-2 text-center shadow-card">
                <img src={b.file} alt={`Sample bill: ${b.label}`} className="h-24 w-full rounded-md object-cover object-top" />
                <span className="mt-1 block text-xs font-semibold">{b.label}</span>
              </a>
            ))}
          </div>
        </section>
        <Link href="/" className="block text-center text-sm text-brew underline">Back to the app</Link>
      </div>
    </main>
  );
}
