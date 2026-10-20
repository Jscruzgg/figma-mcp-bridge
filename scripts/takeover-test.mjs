// Two bridges on one port: whichever sends a command takes the plugin over.
// Run: node scripts/takeover-test.mjs
import { WebSocket } from "ws";
import { FigmaBridge } from "../dist/bridge.js";

const PORT = 3999;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const assert = (cond, msg) => {
  if (!cond) {
    console.error("FAIL:", msg);
    process.exit(1);
  }
  console.log("ok:", msg);
};

// Fake plugin UI: answers every command with the command name, reconnects like ui.html.
let reconnects = 0;
function plugin() {
  const ws = new WebSocket(`ws://localhost:${PORT}`);
  let handoff = false;
  ws.on("open", () => ws.send(JSON.stringify({ type: "hello", info: { fileName: "Test", fileKey: null, pageName: "P", user: null } })));
  ws.on("message", (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.type === "takeover") return void (handoff = true);
    if (msg.id) ws.send(JSON.stringify({ id: msg.id, result: { echo: msg.command } }));
  });
  ws.on("close", () => {
    reconnects++;
    setTimeout(plugin, handoff ? 300 : 2000);
  });
  ws.on("error", () => {});
}

const a = new FigmaBridge(PORT);
a.start();
await sleep(200);
const b = new FigmaBridge(PORT);
b.start();
await sleep(200);
assert(a.status().role === "owner" && b.status().role === "standby", "A owns the port, B is standby");

plugin();
await sleep(500);
assert((await a.send("from_a")).echo === "from_a", "A talks to the plugin");

const r = await b.send("from_b");
assert(r.echo === "from_b", "B took over and talks to the plugin");
assert(a.status().role === "standby" && b.status().role === "owner", "roles swapped");

assert((await a.send("from_a_again")).echo === "from_a_again", "A takes it back on its next call");
assert(reconnects === 2, `plugin reconnected twice (${reconnects})`);
process.exit(0);
