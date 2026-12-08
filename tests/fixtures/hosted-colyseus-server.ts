import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { POST } from "../../app/api/game/route.js";
import { connectColyseusRelay } from "../../server/src/hosted/ColyseusRelay.js";
import { RELAY_PATH } from "../../shared/protocol.js";

const server = createServer(async (request, response) => {
  if (request.method !== "POST" || request.url !== "/api/game") {
    response.writeHead(404).end();
    return;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const result = await POST(new Request("http://127.0.0.1/api/game", { method: "POST", body: Buffer.concat(chunks) }));
  response.writeHead(result.status, Object.fromEntries(result.headers)).end(Buffer.from(await result.arrayBuffer()));
});
const websocket = new WebSocketServer({ noServer: true, maxPayload: 16_384 });
server.on("upgrade", (request, socket, head) => {
  if (request.url !== RELAY_PATH) {
    socket.destroy();
    return;
  }
  websocket.handleUpgrade(request, socket, head, (client) => void connectColyseusRelay(client));
});
server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  if (address && typeof address !== "string") process.send?.(address.port);
});
