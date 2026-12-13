"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(path, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: init.body ? { "content-type": "application/json" } : undefined,
    body: init.body ? JSON.stringify(init.body) : undefined,
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? "Something went wrong", (data as { details?: unknown }).details);
  return data as T;
}

let socket: Socket | null = null;
export function getSocket() {
  if (!socket) socket = io({ withCredentials: true });
  return socket;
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
    const s = getSocket();
    const join = () => s.emit("join", room);
    join();
    s.on("connect", join);
    const onEvent = (payload: T) => (mode === "replace" ? setData(payload) : void reload());
    s.on(event, onEvent);
    return () => {
      s.off("connect", join);
      s.off(event, onEvent);
      s.emit("leave", room);
    };
  }, [room, event, mode, reload]);

  return { data, setData, error, reload };
}
