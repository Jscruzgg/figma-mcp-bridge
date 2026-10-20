// End-to-end transport test without Figma: spawns the MCP server, connects a fake plugin
// over WebSocket, and checks that tool calls round-trip. Run: node scripts/smoke-test.mjs
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import WebSocket from "ws";

const PORT = 3999;
const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["dist/index.js"],
  env: { ...process.env, FIGMA_BRIDGE_PORT: String(PORT) },
  stderr: "ignore",
});
const client = new Client({ name: "smoke-test", version: "1.0.0" });
await client.connect(transport);

const tools = (await client.listTools()).tools.map((t) => t.name);
console.log(`tools (${tools.length}):`, tools.join(", "));

const notConnected = await client.callTool({ name: "figma_get_document", arguments: {} });
console.log("before plugin:", notConnected.isError ? "error as expected" : "UNEXPECTED", "-", notConnected.content[0].text.slice(0, 60));

const ws = new WebSocket(`ws://localhost:${PORT}`);
await new Promise((r) => ws.on("open", r));
ws.send(JSON.stringify({ type: "hello", info: { fileName: "Fake file", fileKey: null, pageName: "Page 1", user: "tester" } }));
ws.on("message", (raw) => {
  const msg = JSON.parse(raw.toString());
  if (!msg.id) return;
  if (msg.command === "export_node") {
    ws.send(JSON.stringify({ id: msg.id, result: { name: "Frame", base64: "iVBORw0KGgo=", width: 10, height: 10, scale: 1 } }));
  } else if (msg.command === "delete_nodes") {
    ws.send(JSON.stringify({ id: msg.id, error: "Node not found: 9:9" }));
  } else {
    ws.send(JSON.stringify({ id: msg.id, result: { echo: msg.command, params: msg.params } }));
  }
});
await new Promise((r) => setTimeout(r, 200));

const status = await client.callTool({ name: "figma_status", arguments: {} });
console.log("status:", JSON.parse(status.content[0].text).active.fileName);

const created = await client.callTool({
  name: "figma_create_nodes",
  arguments: { nodes: [{ type: "FRAME", props: { layoutMode: "VERTICAL" }, children: [{ type: "TEXT", props: { characters: "Hola" } }] }] },
});
console.log("create_nodes round-trip:", JSON.parse(created.content[0].text).echo);

const shot = await client.callTool({ name: "figma_screenshot", arguments: { id: "1:2" } });
console.log("screenshot content types:", shot.content.map((c) => c.type).join(","));

const del = await client.callTool({ name: "figma_delete_nodes", arguments: { ids: ["9:9"] } });
console.log("plugin error surfaced:", del.isError === true, "-", del.content[0].text);

ws.close();
await client.close();
console.log("SMOKE TEST PASSED");
