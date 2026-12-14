"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ServerCard } from "@/components/app-shell";
import { ProfileForm } from "@/components/profile-form";
import { Signature } from "@/components/signature";
import { Card, Spinner, TopBar } from "@/components/ui";
import { api } from "@/lib/client/api";
import { to } from "@/lib/client/routes";
import type { User } from "@/lib/types";

export default function MeView() {
  const router = useRouter();
  const [me, setMe] = useState<User | null | undefined>(undefined);
  useEffect(() => {
    api<{ user: User | null }>("/api/me").then((r) => setMe(r.user));
  }, []);
  return (
    <>
      <TopBar title="Your profile" back={to.home} />
      <main className="mx-auto max-w-md space-y-4 p-4">
        {me === undefined ? <Spinner /> : <Card><ProfileForm user={me} onSaved={() => router.push(to.home)} cta="Save" /></Card>}
        <ServerCard />
        <Link href={to.demo} className="block text-center text-sm text-brew underline">Try the demo with sample bills</Link>
        <Signature />
      </main>
    </>
  );
}
