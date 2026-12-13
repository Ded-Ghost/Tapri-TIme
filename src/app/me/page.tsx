"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Card, Spinner, TopBar } from "@/components/ui";
import { api } from "@/lib/client/api";
import type { User } from "@/lib/types";
import { ProfileForm } from "@/components/profile-form";

export default function MePage() {
  const router = useRouter();
  const [me, setMe] = useState<User | null | undefined>(undefined);
  useEffect(() => {
    api<{ user: User | null }>("/api/me").then((r) => setMe(r.user));
  }, []);
  return (
    <>
      <TopBar title="Your profile" back="/" />
      <main className="mx-auto max-w-md p-4">
        {me === undefined ? <Spinner /> : <Card><ProfileForm user={me} onSaved={() => router.push("/")} cta="Save" /></Card>}
      </main>
    </>
  );
}
