"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

/**
 * Built into the Android app (NEXT_PUBLIC_DEVICE_MODE=1): everything runs and is
 * stored on this phone. Otherwise the app talks to a Chai Maths server.
 */
export const DEVICE_MODE = process.env.NEXT_PUBLIC_DEVICE_MODE === "1";

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = init.method ?? (init.body ? "POST" : "GET");
  if (DEVICE_MODE) {
    const { deviceRequest } = await import("./device");
    const r = await deviceRequest(method, path, init.body);
    const data = r.data as { error?: string; details?: unknown };
    if (r.status >= 400) throw new ApiError(r.status, data.error ?? "Something went wrong", data.details);
    return r.data as T;
  }
  const res = await fetch(path, {
    method,
    headers: init.body ? { "content-type": "application/json" } : undefined,
    body: init.body ? JSON.stringify(init.body) : undefined,
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? "Something went wrong", (data as { details?: unknown }).details);
  // The live socket learns who you are from the cookie once, when it connects.
  // After you create a profile or switch persona, reconnect so it uses the new one.
  if (res.headers.has("x-identity-changed")) resetSocket();
  return data as T;
}

let socket: Socket | null = null;
// What mounted pages want, so a replacement socket can pick it all up again.
const rooms = new Map<string, number>(); // room -> number of hooks using it
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const subs = new Set<{ event: string; handler: (...args: any[]) => void }>();

export function getSocket() {
  if (!socket) {
    const s = io({ withCredentials: true });
    s.on("connect", () => rooms.forEach((_, room) => s.emit("join", room))); // also rejoins after a reconnect
    subs.forEach((sub) => s.on(sub.event, sub.handler));
    socket = s;
  }
  return socket;
}
function resetSocket() {
  if (!socket) return;
  socket.disconnect();
  socket = null;
  if (rooms.size) getSocket();
}

/** Load a resource, and refresh/replace it whenever the server pushes on `room`. */
export function useLive<T>(path: string | null, room: string | null, event: string, mode: "replace" | "refetch") {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const pathRef = useRef(path);
  pathRef.current = path;

  const reload = useCallback(async () => {
    if (!pathRef.current) return;
    try {
      setData(await api<T>(pathRef.current));
      setError(null);
    } catch (e) {
      setError(e as ApiError);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [path, reload]);

  useEffect(() => {
    if (!room) return;
    const handler = (payload: T) => (mode === "replace" ? setData(payload) : void reload());
    if (DEVICE_MODE) {
      let off: (() => void) | null = null;
      let cancelled = false;
      void import("./device").then(({ subscribeRoom }) => {
        if (!cancelled) off = subscribeRoom(room, (ev, payload) => ev === event && handler(payload as T));
      });
      return () => {
        cancelled = true;
        off?.();
      };
    }
    const sub = { event, handler };
    const s = getSocket();
    subs.add(sub);
    s.on(event, handler);
    rooms.set(room, (rooms.get(room) ?? 0) + 1);
    if (s.connected) s.emit("join", room);
    return () => {
      subs.delete(sub);
      socket?.off(event, handler);
      const left = (rooms.get(room) ?? 1) - 1;
      if (left > 0) rooms.set(room, left);
      else {
        rooms.delete(room);
        socket?.emit("leave", room);
      }
    };
  }, [room, event, mode, reload]);

  return { data, setData, error, reload };
}
