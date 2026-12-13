"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { TapriBanner } from "@/components/art";
import { Button, Card, ErrorNote, Spinner } from "@/components/ui";
import { api } from "@/lib/client/api";
import { to } from "@/lib/client/routes";
import type { User } from "@/lib/types";
import { ProfileForm } from "@/components/profile-form";

/** Guest entry: join one bill without joining the group. */
export default function JoinBillView({ code }: { code: string }) {
  const router = useRouter();
  const [me, setMe] = useState<User | null | undefined>(undefined);
  const [bill, setBill] = useState<{ title: string; group: string } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ user: User | null }>("/api/me").then((r) => setMe(r.user));
    api<{ title: string; group: string }>(`/api/join/${code}`).then(setBill, (e) => setErr(e.message));
  }, [code]);

  const join = async () => {
    setBusy(true);
    try {
      const r = await api<{ sessionId: string }>(`/api/join/${code}`, { method: "POST" });
      router.replace(to.bill(r.sessionId));
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  if (me === undefined || (!bill && !err)) return <Spinner label="Opening bill…" />;
  return (
    <main className="mx-auto max-w-md pb-10 sm:pt-6">
      <TapriBanner subtitle="Pick what you had. Pay your share." />
      <Card className="mx-4 mt-6 space-y-4">
        <ErrorNote>{err}</ErrorNote>
        {bill && (
          <div className="text-center">
            <h2 className="text-xl font-bold">{bill.title}</h2>
            <p className="text-sm text-muted">with {bill.group} · joining as a guest</p>
          </div>
        )}
        {bill && (me ? <Button size="lg" busy={busy} onClick={join}>Open the bill</Button> : <ProfileForm user={null} onSaved={(u) => { setMe(u); void join(); }} cta="Open the bill" />)}
      </Card>
    </main>
  );
}
