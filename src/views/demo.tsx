"use client";
import { LogOut, Play, RotateCcw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Avatar } from "@/components/art";
import { Button, Card, Chip, ErrorNote, Spinner, TopBar } from "@/components/ui";
import { SAMPLE_BILLS } from "@/lib/client/scan";
import { api, DEVICE_MODE } from "@/lib/client/api";
import { to } from "@/lib/client/routes";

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

/** The demo lives here, away from the main screens: start it, switch person, or leave. */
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
      setBusy(null);
    }
  };
  // Become a demo person and open the gang's page.
  const become = async (id: string) => {
    await api(`/api/demo/login/${id}`, { method: "POST" });
    const { groups } = await api<{ groups: { id: string; name: string }[] }>("/api/groups");
    const gang = groups.find((g) => g.name === "College Chai Gang") ?? groups[0];
    router.push(gang ? to.group(gang.id) : to.home);
  };
  const seed = async () => (await api<{ users: DemoInfo["users"] }>("/api/demo/seed", { method: "POST" })).users;
  const asSid = (users: DemoInfo["users"]) => become(users.find((u) => u.name === "Sid")?.id ?? users[0].id);
  // Carry on as the same person, or start fresh as Sid.
  const start = () => run("start", async () => {
    if (info?.current?.demo) return become(info.current.id);
    await asSid(info?.users.length ? info.users : await seed());
  });
  const exit = () => run("exit", async () => {
    await api("/api/demo/exit", { method: "POST" });
    window.location.replace(to.home);
  });

  const inDemo = Boolean(info?.current?.demo);

  return (
    <>
      <TopBar title="Try the demo" back={to.home} />
      <main className="mx-auto max-w-md space-y-4 p-4 pb-12">
        <ErrorNote>{err}</ErrorNote>
        {!info ? (
          <Spinner label="Setting up the tapri…" />
        ) : !info.enabled ? (
          <Card>Demo mode is off on this server. Set <code>DEMO_MODE=1</code> to turn it on.</Card>
        ) : (
          <>
            <Card className="space-y-3">
              <p className="font-hand text-2xl leading-tight text-brew">Look around with a sample gang</p>
              <p className="text-sm text-muted">
                Five friends in <b>College Chai Gang</b>, with a bill at every stage:
              </p>
              <ul className="space-y-1 text-sm">
                <li>☕ <b>Live:</b> Chai &amp; Bun Maska at Raju Tapri, ₹650, still being picked</li>
                <li>🍜 <b>Settling:</b> Maggi night, with one paid, one waiting for a “Got it” and one unpaid</li>
                <li>🥟 <b>Settled:</b> Sunday momos, exam chai and late-night parathas</li>
              </ul>
              <Button size="lg" busy={busy === "start"} onClick={start}>
                <Play className="h-5 w-5" /> {inDemo ? "Back to the demo gang" : "Start the demo"}
              </Button>
              <p className="text-[11px] text-muted">
                {DEVICE_MODE ? "Your own gangs and bills aren't touched. " : ""}
                Demo UPI IDs end in @chaidemo, which no UPI app accepts, so no real money can move. Leave any time with <b>Exit demo</b> at the top.
              </p>
            </Card>

            {inDemo && (
              <section className="space-y-2">
                <h2 className="font-hand text-xl text-brew">Be someone else in the gang</h2>
                {info.users.map((u) => (
                  <Card key={u.id} className="flex items-center gap-3 py-3">
                    <Avatar seed={u.id} name={u.name} size={44} ring={info.current?.id === u.id} />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{u.name} {info.current?.id === u.id && <Chip tone="leaf">you now</Chip>}</p>
                      <p className="text-xs text-muted">{ROLE[u.name]}</p>
                    </div>
                    <Button size="sm" variant={info.current?.id === u.id ? "soft" : "brew"} busy={busy === u.id} onClick={() => run(u.id, () => become(u.id))}>
                      {info.current?.id === u.id ? "Open" : `Be ${u.name}`}
                    </Button>
                  </Card>
                ))}
                <p className="text-xs text-muted">{DEVICE_MODE ? "Switch between friends to see each person's side of the same bills." : "Tip: open two browsers (or one incognito) as Sid and Rahul to watch claims sync live."}</p>
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <Button variant="outline" busy={busy === "reset"} onClick={() => run("reset", async () => asSid(await seed()))}>
                    <RotateCcw className="h-4 w-4" /> Start over
                  </Button>
                  <Button variant="outline" busy={busy === "exit"} onClick={exit}>
                    <LogOut className="h-4 w-4" /> Exit demo
                  </Button>
                </div>
              </section>
            )}
          </>
        )}

        <section className="space-y-2 pt-2">
          <h2 className="font-hand text-xl text-brew">Sample bills to scan</h2>
          <p className="text-sm text-muted">Start a bill in any gang and tap a sample, or save one here and upload it like a photo.</p>
          <div className="grid grid-cols-3 gap-2">
            {SAMPLE_BILLS.map((b) => (
              <a key={b.file} href={b.file} download className="rounded-xl border border-line bg-paper p-2 text-center shadow-card">
                <img src={b.file} alt={`Sample bill: ${b.label}`} className="h-24 w-full rounded-md object-cover object-top" />
                <span className="mt-1 block text-xs font-semibold">{b.label}</span>
              </a>
            ))}
          </div>
        </section>
      </main>
    </>
  );
}
