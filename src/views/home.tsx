"use client";
import { ChevronRight, Plus, Sparkles, UserRound, WifiOff } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { TapriBanner } from "@/components/art";
import { Button, Card, Chip, ErrorNote, Input, Label, Spinner } from "@/components/ui";
import { formatINR } from "@/lib/engine/money";
import { api, DEVICE_MODE } from "@/lib/client/api";
import { to } from "@/lib/client/routes";
import type { User } from "@/lib/types";
import { ProfileForm } from "@/components/profile-form";
import { Signature } from "@/components/signature";

type GroupRow = { id: string; name: string; emoji: string; members: { userId: string; name: string }[]; iOwe: number; owedToMe: number; sessions: { id: string; title: string; status: string }[] };

export default function HomeView() {
  const router = useRouter();
  const lostServer = useSearchParams().has("offline");
  const [demoBusy, setDemoBusy] = useState(false);
  const [me, setMe] = useState<User | null | undefined>(undefined);
  const [demoEnabled, setDemoEnabled] = useState(false);
  const [groups, setGroups] = useState<GroupRow[] | null>(null);
  const [newName, setNewName] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    api<{ user: User | null; demoEnabled: boolean }>("/api/me").then((r) => {
      setMe(r.user);
      setDemoEnabled(r.demoEnabled);
    });
  }, []);
  useEffect(() => {
    if (me) api<{ groups: GroupRow[] }>("/api/groups").then((r) => setGroups(r.groups));
  }, [me]);

  if (me === undefined) return <Spinner label="Brewing…" />;

  // One tap into a full example: five friends, a live bill, payments in progress.
  const tryDemo = async () => {
    setDemoBusy(true);
    setErr("");
    try {
      const { users } = await api<{ users: { id: string; name: string }[] }>("/api/demo/seed", { method: "POST" });
      await api(`/api/demo/login/${users.find((u) => u.name === "Sid")!.id}`, { method: "POST" });
      const { groups } = await api<{ groups: GroupRow[] }>("/api/groups");
      const gang = groups.find((g) => g.name === "College Chai Gang");
      router.push(gang ? to.group(gang.id) : to.home);
      if (!gang) window.location.reload();
    } catch (e) {
      setErr((e as Error).message);
      setDemoBusy(false);
    }
  };

  const offlineNote = lostServer && (
    <p className="mx-4 mt-4 flex items-start gap-2 rounded-xl border border-haldi-ink/20 bg-haldi px-3 py-2 text-sm text-haldi-ink">
      <WifiOff className="mt-0.5 h-4 w-4 shrink-0" /> Lost the connection to the server, so you're back on this phone. Reconnect from your profile.
    </p>
  );

  if (!me)
    return (
      <main className="mx-auto max-w-md pb-10 sm:pt-6">
        <TapriBanner subtitle="Split the tapri bill in 30 seconds. No mental maths." />
        {offlineNote}
        {DEVICE_MODE && (
          <Card className="mx-4 mt-6 animate-rise space-y-3 text-center">
            <p className="font-hand text-2xl leading-tight text-brew">Scan one bill. Everyone picks what they had. Settle over UPI.</p>
            <Button size="lg" busy={demoBusy} onClick={tryDemo}><Sparkles className="h-5 w-5" /> Try it with a demo gang</Button>
            <p className="text-xs text-muted">Five friends and real-looking bills at every stage. Nothing to set up, no real money.</p>
          </Card>
        )}
        <Card className="mx-4 mt-4 animate-rise">
          <h2 className="mb-1 text-xl font-bold">{DEVICE_MODE ? "Or start with your name" : "Namaste! Who's this?"}</h2>
          <p className="mb-4 text-sm text-muted">{DEVICE_MODE ? "No signup, no account. Everything stays on this phone." : "No signup. Your name and UPI ID stay on this device's profile."}</p>
          <ProfileForm user={null} onSaved={setMe} />
        </Card>
        <div className="mx-4 mt-2"><ErrorNote>{err}</ErrorNote></div>
        {!DEVICE_MODE && (
          <Link href={to.demo} className="mx-4 mt-3 block rounded-2xl border border-dashed border-line p-3 text-center text-sm text-brew">
            Just looking? <b>Try the demo gang →</b>
          </Link>
        )}
        <Signature />
      </main>
    );

  const owe = groups?.reduce((a, g) => a + g.iOwe, 0) ?? 0;
  const owed = groups?.reduce((a, g) => a + g.owedToMe, 0) ?? 0;

  return (
    <main className="mx-auto max-w-md pb-10 sm:pt-6">
      <TapriBanner subtitle={`Namaste, ${me.name}! Your chai gangs are below.`} />
      {offlineNote}
      <div className="space-y-4 px-4 pt-5">
        <div className="flex items-center justify-between">
          <div className="flex gap-2">
            <Chip tone={owe ? "haldi" : "cream"}>You owe {formatINR(owe)}</Chip>
            <Chip tone={owed ? "leaf" : "cream"}>You're owed {formatINR(owed)}</Chip>
          </div>
          <Link href={to.me} className="grid h-9 w-9 place-items-center rounded-full border border-line bg-paper" aria-label="Profile">
            <UserRound className="h-4 w-4 text-brew" />
          </Link>
        </div>
        {me.demo && (
          <Link href={to.demo} className="flex items-center justify-between rounded-xl border border-chai/30 bg-chai-wash px-3 py-2 text-sm">
            <span>Demo mode: you're <b>{me.name}</b></span>
            <span className="font-semibold text-chai underline">Switch person</span>
          </Link>
        )}

        {groups === null ? (
          <Spinner />
        ) : groups.length === 0 ? (
          <Card className="text-center">
            <p className="font-hand text-xl text-brew">No gangs yet</p>
            <p className="text-sm text-muted">{DEVICE_MODE ? "Create one below for the friends you eat out with." : "Create one below, or open an invite link from a friend."}</p>
          </Card>
        ) : (
          <div className="space-y-3">
            {groups.map((g) => {
              const active = g.sessions.find((s) => s.status === "open" || s.status === "draft" || s.status === "settling");
              return (
                <Link key={g.id} href={to.group(g.id)} className="block">
                  <Card className="flex items-center gap-3 transition hover:-translate-y-0.5">
                    <span className="grid h-12 w-12 place-items-center rounded-2xl bg-chai-wash text-2xl">{g.emoji}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-bold">{g.name}</p>
                      <p className="truncate text-xs text-muted">
                        {g.members.length} friend{g.members.length === 1 ? "" : "s"}
                        {active ? ` · Active: ${active.title}` : ""}
                      </p>
                    </div>
                    {g.iOwe > 0 && <Chip tone="haldi">−{formatINR(g.iOwe)}</Chip>}
                    {g.owedToMe > 0 && <Chip tone="leaf">+{formatINR(g.owedToMe)}</Chip>}
                    <ChevronRight className="h-4 w-4 text-muted" />
                  </Card>
                </Link>
              );
            })}
          </div>
        )}

        <Card>
          <form
            className="flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              setErr("");
              try {
                const r = await api<{ group: { id: string } }>("/api/groups", { body: { name: newName, emoji: "☕" } });
                router.push(to.group(r.group.id));
              } catch (e) {
                setErr((e as Error).message);
              }
            }}
          >
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="New gang, e.g. Hostel Roommates" required maxLength={40} />
            <Button type="submit" aria-label="Create group"><Plus className="h-4 w-4" /></Button>
          </form>
          {!DEVICE_MODE && (
            <form
              className="mt-2 flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const c = inviteCode(code);
                if (c) router.push(to.join(c));
              }}
            >
              <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Have an invite code or link?" />
              <Button variant="outline" type="submit">Join</Button>
            </form>
          )}
          <div className="mt-2"><ErrorNote>{err}</ErrorNote></div>
        </Card>
        {demoEnabled && !me.demo && (
          <Link href={to.demo} className="block text-center text-sm text-brew underline">Show the app with demo data</Link>
        )}
      </div>
      <Signature />
    </main>
  );
}

/** "K7M2QX9A", or a whole invite link (new "/?join=" or old "/join/") pasted from a chat. */
function inviteCode(text: string) {
  const t = text.trim();
  try {
    const u = new URL(t);
    return u.searchParams.get("join") ?? u.pathname.split("/").filter(Boolean).pop() ?? "";
  } catch {
    return t.split("/").filter(Boolean).pop() ?? "";
  }
}
