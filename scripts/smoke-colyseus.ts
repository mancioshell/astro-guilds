import assert from "node:assert/strict";
import { connectRelay } from "../client/src/colyseusRelay.js";
import type { HostedFrame, HostedRelayReply, RoomReply } from "../shared/protocol.js";

type SmokeState = { phase: string; pendingRole: string; revision: number };
type Relay = Awaited<ReturnType<typeof connectRelay>>;

function assertFrame(reply: HostedRelayReply): HostedFrame {
  if (!reply.ok) throw new Error(`The Colyseus relay rejected the request (HTTP ${reply.status}).`);
  return reply.frame;
}

function snapshotAfterRoleSelection(relay: Relay): Promise<HostedFrame> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      remove();
      reject(new Error("Colyseus did not deliver the role selection to the other player."));
    }, 12_000);
    const remove = relay.onMessage("snapshot", (frame: HostedFrame) => {
      if ((frame.state as SmokeState).pendingRole !== "engineer") return;
      clearTimeout(timer);
      remove();
      resolve(frame);
    });
  });
}

export async function verifyColyseus(origin: string, secondOrigin = origin): Promise<void> {
  const sockets = new Set<Relay>();
  const tokens = new Set<string>();

  async function post<T>(body: object): Promise<T> {
    const response = await fetch(new URL("/api/game", origin), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`The game API returned HTTP ${response.status}.`);
    return await response.json() as T;
  }

  async function attach(url: string, token: string) {
    const relay = await connectRelay(url);
    sockets.add(relay);
    relay.onMessage("snapshot", () => undefined);
    const frame = assertFrame(await relay.request("attach", token, { timeout: 10_000 }) as HostedRelayReply);
    return { relay, frame };
  }

  async function command(relay: Relay, message: string, payload?: object): Promise<HostedFrame> {
    return assertFrame(await relay.request("command", { message, payload }, { timeout: 10_000 }) as HostedRelayReply);
  }

  try {
    const host = await post<HostedFrame>({ action: "create", name: "Deploy test host", capacity: 2 });
    assert.ok(host.token, "The host received a seat token");
    tokens.add(host.token);
    const guest = await post<HostedFrame>({ action: "join", roomId: host.roomId, name: "Deploy test guest" });
    assert.ok(guest.token, "The guest received a seat token");
    tokens.add(guest.token);

    const { relay: hostSocket } = await attach(origin, host.token);
    const { relay: guestSocket } = await attach(secondOrigin, guest.token);
    const started = await command(hostSocket, "start");
    assert.deepEqual(started.reply, { ok: true });

    const [chosen, shared] = await Promise.all([
      command(hostSocket, "move", { revision: (started.state as SmokeState).revision, move: { kind: "chooseRole", role: "engineer" } }),
      snapshotAfterRoleSelection(guestSocket),
    ]);
    assert.deepEqual(chosen.reply, { ok: true });
    assert.equal(shared.roomId, host.roomId);
    assert.equal((shared.state as SmokeState).revision, (chosen.state as SmokeState).revision);

    hostSocket.connection.close(4001);
    sockets.delete(hostSocket);
    const { relay: reopened, frame: reattached } = await attach(secondOrigin, host.token);
    assert.equal(reattached.roomId, host.roomId);
    assert.equal(reattached.playerId, host.playerId);
    assert.equal((reattached.state as SmokeState).pendingRole, "engineer");
    const confirmed = await command(reopened, "move", { revision: (reattached.state as SmokeState).revision, move: { kind: "confirmRole" } });
    assert.deepEqual(confirmed.reply, { ok: true });
    assert.equal((confirmed.state as SmokeState).phase, "build");

    assert.deepEqual((await command(reopened, "suspend")).reply, { ok: true } satisfies RoomReply);
    const resumed = await post<HostedFrame>({ action: "resume", token: host.token });
    assert.ok(resumed.token, "Resuming issued a fresh seat token");
    tokens.delete(host.token);
    tokens.add(resumed.token);
    const { frame: restored } = await attach(origin, resumed.token);
    assert.equal(restored.playerId, host.playerId);
    assert.equal((restored.state as SmokeState).phase, "build");
  } finally {
    await Promise.allSettled([...sockets].map((socket) => socket.leave()));
    await Promise.allSettled([...tokens].map((token) => post({ action: "leave", token })));
  }
}

if (process.env.ASTRO_DEPLOYMENT_URL) {
  await verifyColyseus(process.env.ASTRO_DEPLOYMENT_URL);
  console.log("Verified Colyseus multiplayer, reconnect and saved games on Vercel.");
}
