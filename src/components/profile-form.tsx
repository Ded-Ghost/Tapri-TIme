"use client";
import { QrCode } from "lucide-react";
import { useRef, useState } from "react";
import { Button, ErrorNote, Input, Label } from "@/components/ui";
import { api } from "@/lib/client/api";
import { errorText } from "@/lib/client/image";
import { readUpiQr } from "@/lib/client/upiQr";
import type { User } from "@/lib/types";

export function ProfileForm({ user, onSaved, cta = "Let's go" }: { user: User | null; onSaved: (u: User) => void; cta?: string }) {
  const [name, setName] = useState(user?.name ?? "");
  const [upi, setUpi] = useState(user?.upiId ?? "");
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const qrRef = useRef<HTMLInputElement>(null);

  const fromQr = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    setErr("");
    setNote("");
    try {
      const r = await readUpiQr(file);
      setUpi(r.upiId);
      if (!name.trim() && r.name) setName(r.name.split(" ")[0]);
      setNote(`Got it: ${r.upiId}. Friends' UPI apps will show your name from your bank.`);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setReading(false);
    }
  };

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
      <div>
        <label htmlFor="profile-upi"><Label>UPI ID (so friends can pay you back)</Label></label>
        <div className="flex gap-2">
          <Input id="profile-upi" value={upi} onChange={(e) => setUpi(e.target.value)} placeholder="sid@okaxis" autoCapitalize="none" spellCheck={false} />
          <Button type="button" variant="outline" className="shrink-0 px-3" busy={reading} onClick={() => qrRef.current?.click()} aria-label="Fill in from my UPI QR">
            <QrCode className="h-4 w-4" /> My QR
          </Button>
        </div>
        <input ref={qrRef} type="file" accept="image/*" className="hidden" onChange={(e) => { void fromQr(e.target.files?.[0]); e.target.value = ""; }} />
        <p className="mt-1 text-[11px] text-muted">
          {note || "Don't remember it? Tap My QR and pick a screenshot (or photo) of the “my QR” code in GPay, PhonePe or Paytm."}
        </p>
      </div>
      <ErrorNote>{err}</ErrorNote>
      <Button size="lg" busy={busy} type="submit">{cta}</Button>
    </form>
  );
}
