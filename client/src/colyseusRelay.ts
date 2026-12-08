import { Client } from "@colyseus/sdk";
import { RELAY_PATH, RELAY_ROOM_TYPE } from "../../shared/protocol.js";

export async function connectRelay(origin: string) {
  const client = new Client(origin, {
    urlBuilder(url) {
      return new URL(RELAY_PATH, url).href;
    },
  });
  // Colyseus sends its normal handshake. The server allocates a real relay
  // on the socket's instance, and the app authenticates its Redis seat next.
  const room = await client.consumeSeatReservation({
    name: RELAY_ROOM_TYPE, roomId: RELAY_ROOM_TYPE, sessionId: RELAY_ROOM_TYPE,
  });
  room.reconnection.enabled = false;
  return room;
}
