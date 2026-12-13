import { createServer } from "node:http";
import os from "node:os";
import next from "next";
import { Server } from "socket.io";
import { canViewSession, handleApi, setBroadcast, userFromCookie } from "./api";
import { db } from "./store";

const dev = process.env.NODE_ENV !== "production";
const port = Number(process.env.PORT ?? 3000);
const hostname = process.env.HOST ?? "0.0.0.0";

const app = next({ dev, hostname, port });

async function main() {
await app.prepare();
const upgrade = app.getUpgradeHandler();
const handle = app.getRequestHandler();

const server = createServer((req, res) => {
  if (req.url?.startsWith("/api/")) return void handleApi(req, res);
  void handle(req, res);
});

// destroyUpgrade:false so Next's HMR websocket isn't killed by Socket.IO.
const io = new Server(server, { destroyUpgrade: false });
setBroadcast((room, event, payload) => io.to(room).emit(event, payload));

io.on("connection", (socket) => {
  const user = userFromCookie(socket.handshake.headers.cookie);
  socket.on("join", (room: unknown, ack?: (ok: boolean) => void) => {
    if (!user || typeof room !== "string") return ack?.(false);
    const [kind, id] = room.split(":");
    let ok = false;
    if (kind === "session") {
      const s = db.sessions.find((s) => s.id === id);
      ok = Boolean(s && canViewSession(s, user));
    } else if (kind === "group") {
      ok = db.memberships.some((m) => m.groupId === id && m.userId === user.id);
    }
    if (ok) void socket.join(room);
    ack?.(ok);
  });
  socket.on("leave", (room: unknown) => typeof room === "string" && void socket.leave(room));
});

server.on("upgrade", (req, socket, head) => {
  if (!req.url?.startsWith("/socket.io")) void upgrade(req, socket, head);
});

server.listen(port, hostname, () => {
  console.log(`☕ Chai Maths ready on http://localhost:${port}${dev ? " (dev)" : ""}`);
  // Addresses phones on the same network (and the Android app) can use.
  const lan = Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal)
    .map((i) => `http://${i!.address}:${port}`);
  if (hostname === "0.0.0.0" && lan.length) console.log(`   Phones on the same Wi-Fi: ${lan.join("  or  ")}`);
});
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
