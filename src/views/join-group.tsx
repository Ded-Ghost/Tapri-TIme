"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { TapriBanner } from "@/components/art";
import { Button, Card, ErrorNote, Spinner } from "@/components/ui";
import { api } from "@/lib/client/api";
import { to } from "@/lib/client/routes";
import type { User } from "@/lib/types";
import { ProfileForm } from "@/components/profile-form";
import { friends } from "@/lib/words";

export default function JoinGroupView({ code }: { code: string }) {
  const router = useRouter();
  const [me, setMe] = useState<User | null | undefined>(undefined);
  const [group, setGroup] = useState<{ name: string; emoji: string; members: number } | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ user: User | null }>("/api/me").then((r) => setMe(r.user));
    api<{ group: { name: string; emoji: string; members: number } }>(`/api/invites/${code}`).then((r) => setGroup(r.group), (e) => setErr(e.message));
  }, [code]);

  const join = async () => {
    setBusy(true);
    try {
      const r = await api<{ groupId: string }>(`/api/invites/${code}`, { method: "POST" });
      router.replace(to.group(r.groupId));
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  };

  if (me === undefined || (!group && !err)) return <Spinner label="Opening invite…" />;
  return (
    <main className="mx-auto max-w-md pb-10 sm:pt-6">
      <TapriBanner subtitle="You've been invited to a chai gang" />
      <Card className="mx-4 mt-6 space-y-4">
        <ErrorNote>{err}</ErrorNote>
        {group && (
          <div className="text-center">
            <div className="text-4xl">{group.emoji}</div>
            <h2 className="text-xl font-bold">{group.name}</h2>
            <p className="text-sm text-muted">{friends(group.members)} already here</p>
          </div>
        )}
        {group && (me ? <Button size="lg" busy={busy} onClick={join}>Join {group.name}</Button> : <ProfileForm user={null} onSaved={(u) => { setMe(u); void join(); }} cta={`Join ${group.name}`} />)}
      </Card>
    </main>
  );
}
