"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { DemoBar } from "@/components/demo-bar";
import { signConsole } from "@/components/signature";
import { Spinner } from "@/components/ui";
import BillView from "@/views/bill";
import DemoView from "@/views/demo";
import GroupView from "@/views/group";
import HomeView from "@/views/home";
import JoinBillView from "@/views/join-bill";
import JoinGroupView from "@/views/join-group";
import MeView from "@/views/me";

/** The one page of the app. See src/lib/client/routes.ts for why. */
export default function App() {
  useEffect(signConsole, []);
  return (
    <Suspense fallback={<Spinner label="Brewing…" />}>
      <Screen />
    </Suspense>
  );
}

function Screen() {
  const q = useSearchParams();
  // Keyed by the address, so it notices when someone switches demo person or leaves the demo.
  return (
    <>
      <DemoBar key={q.toString()} />
      <View q={q} />
    </>
  );
}

function View({ q }: { q: URLSearchParams }) {
  const bill = q.get("bill");
  const group = q.get("group");
  const join = q.get("join");
  const guest = q.get("guest");
  const page = q.get("page");
  // key: a new id means a fresh screen, not leftover state from the last one.
  if (bill) return <BillView key={bill} sessionId={bill} />;
  if (group) return <GroupView key={group} groupId={group} />;
  if (join) return <JoinGroupView key={join} code={join} />;
  if (guest) return <JoinBillView key={guest} code={guest} />;
  if (page === "me") return <MeView />;
  if (page === "demo") return <DemoView />;
  return <HomeView />;
}
