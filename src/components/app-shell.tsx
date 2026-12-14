"use client";
import { Server, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, Card, ErrorNote, Input } from "@/components/ui";
import { DEVICE_MODE } from "@/lib/client/api";

/** The app's own pages inside the Android app (see capacitor.config.json). */
const APP_HOME = "https://localhost/";
const SAVED = "chaiMaths.server";

/** True inside the Chai Maths Android app (its WebView appends this to the user agent). */
export function useInAndroidApp() {
  const [inApp, setInApp] = useState(false);
  useEffect(() => setInApp(navigator.userAgent.includes("ChaiMathsApp")), []);
  return inApp;
}

function normalise(raw: string) {
  let v = raw.trim().replace(/\/+$/, "");
  if (!v) return "";
  if (!/^https?:\/\//i.test(v)) v = `http://${v}`;
  try {
    const u = new URL(v);
    return `${u.protocol}//${u.host}`;
  } catch {
    return "";
  }
}

/** Resolves if anything answers at the address; rejects on network error or after 6 s. */
async function probe(url: string) {
  const ctrl = new AbortController();
  const t = window.setTimeout(() => ctrl.abort(), 6000);
  try {
    await fetch(`${url}/api/me`, { mode: "no-cors", cache: "no-store", signal: ctrl.signal });
  } finally {
    window.clearTimeout(t);
  }
}

/**
 * Profile card about where bills live.
 * - In the app, on this phone: optionally connect to a server so friends pick live on their own phones.
 * - In the app, on a server: go back to this phone.
 * - In a browser: nothing (the server is simply the website).
 */
export function ServerCard() {
  const inApp = useInAndroidApp();
  const [host, setHost] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [failed, setFailed] = useState("");
  useEffect(() => {
    setHost(window.location.host);
    setUrl(localStorage.getItem(SAVED) ?? "");
  }, []);

  if (!DEVICE_MODE) {
    if (!inApp) return null;
    return (
      <Card className="flex items-center gap-3">
        <Server className="h-5 w-5 shrink-0 text-chai" />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Live on a server</p>
          <p className="truncate text-sm font-medium">{host}</p>
        </div>
        <Button variant="outline" size="sm" onClick={() => (window.location.href = APP_HOME)}>
          <Smartphone className="h-4 w-4" /> This phone
        </Button>
      </Card>
    );
  }

  const go = (target: string) => {
    localStorage.setItem(SAVED, target);
    window.location.href = `${target}/`;
  };
  const connect = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = normalise(url);
    setErr("");
    setFailed("");
    if (!target) return setErr("That doesn't look like an address. Try something like 192.168.1.5:3000");
    setBusy(true);
    try {
      await probe(target);
      go(target);
    } catch {
      setFailed(target);
      setErr(`Can't reach ${target}. Is the server running, and is this phone on the same Wi-Fi?`);
      setBusy(false);
    }
  };

  return (
    <details className="group rounded-2xl border border-dashed border-line px-4 py-3 text-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-muted [&::-webkit-details-marker]:hidden">
        <Server className="h-4 w-4 shrink-0 text-chai" />
        <span className="flex-1">For developers: live sync</span>
        <span aria-hidden className="inline-block transition group-open:rotate-90">›</span>
      </summary>
      <div className="mt-3 space-y-3">
      <p className="text-sm text-muted">
        Right now everything is on this phone. To let each friend pick on their own phone in real time, run the Chai Maths server on a laptop
        (<code>npm run dev</code>), join the same Wi-Fi, and enter the address it prints. Bills there are separate from the ones here.
      </p>
      <form onSubmit={connect} className="flex gap-2">
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="192.168.1.5:3000" inputMode="url" autoCapitalize="none" spellCheck={false} />
        <Button type="submit" variant="outline" busy={busy}>Connect</Button>
      </form>
      <ErrorNote>{err}</ErrorNote>
      {failed && <button className="text-sm text-brew underline" onClick={() => go(failed)}>Open it anyway</button>}
      </div>
    </details>
  );
}
