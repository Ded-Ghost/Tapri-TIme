"use client";
import { Server } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, Card } from "@/components/ui";

/** True inside the Chai Maths Android app (its WebView appends this to the user agent). */
export function useInAndroidApp() {
  const [inApp, setInApp] = useState(false);
  useEffect(() => setInApp(navigator.userAgent.includes("ChaiMathsApp")), []);
  return inApp;
}

/** Back to the app's launcher screen to pick a different server. Renders nothing in a browser. */
export function ChangeServerButton() {
  const inApp = useInAndroidApp();
  const [host, setHost] = useState("");
  useEffect(() => setHost(window.location.host), []);
  if (!inApp) return null;
  return (
    <Card className="flex items-center gap-3">
      <Server className="h-5 w-5 shrink-0 text-chai" />
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Server</p>
        <p className="truncate text-sm font-medium">{host}</p>
      </div>
      <Button variant="outline" size="sm" onClick={() => (window.location.href = "https://localhost/?change=1")}>
        Change
      </Button>
    </Card>
  );
}
