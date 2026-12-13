"use client";
import { useState } from "react";
import { Button, ErrorNote, Input, Label } from "@/components/ui";
import { api } from "@/lib/client/api";
import type { User } from "@/lib/types";

export function ProfileForm({ user, onSaved, cta = "Let's go" }: { user: User | null; onSaved: (u: User) => void; cta?: string }) {
  const [name, setName] = useState(user?.name ?? "");
  const [upi, setUpi] = useState(user?.upiId ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr("");
        try {
          const r = await api<{ user: User }>("/api/me", { body: { name, upiId: upi.trim() || null } });
          onSaved(r.user);
        } catch (e) {
          setErr((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="block">
        <Label>Your name</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Sid" required maxLength={40} />
      </label>
      <label className="block">
        <Label>UPI ID (so friends can pay you back)</Label>
        <Input value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="sid@okaxis" autoCapitalize="none" />
      </label>
      <ErrorNote>{err}</ErrorNote>
      <Button size="lg" busy={busy} type="submit">{cta}</Button>
    </form>
  );
}

