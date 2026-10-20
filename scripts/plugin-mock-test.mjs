// Runs plugin/code.js against a minimal mock of the Figma Plugin API to catch runtime errors
// in command handlers (create → update → serialize → find → delete). Not a substitute for real Figma.
// Run: node scripts/plugin-mock-test.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";

let nextId = 1;
const registry = new Map();
const MIXED = Symbol("mixed");

class Node {
  constructor(type) {
    this.id = `1:${nextId++}`;
    this.type = type;
    this.name = type.charAt(0) + type.slice(1).toLowerCase();
    this.x = 0; this.y = 0; this.width = 100; this.height = 100;
    this.visible = true; this.locked = false; this.opacity = 1; this.rotation = 0;
    this.fills = [{ type: "SOLID", color: { r: 1, g: 1, b: 1 }, opacity: 1 }];
    this.strokes = []; this.effects = []; this.strokeWeight = 1; this.strokeAlign = "INSIDE";
    this.cornerRadius = 0; this.parent = null; this.removed = false; this.boundVariables = {};
    this.fillStyleId = ""; this.strokeStyleId = ""; this.effectStyleId = "";
    registry.set(this.id, this);
  }
  resize(w, h) { this.width = w; this.height = h; }
  remove() { if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1); this.removed = true; registry.delete(this.id); }
  clone() { const c = new this.constructor(this.type); Object.assign(c, { ...this, id: c.id, parent: null, children: this.children ? [] : undefined }); registry.set(c.id, c); if (this.parent) this.parent.appendChild(c); return c; }
  async exportAsync() { return new Uint8Array([1, 2, 3]); }
  setBoundVariable(field, v) { this.boundVariables[field] = { type: "VARIABLE_ALIAS", id: v.id }; }
  async setFillStyleIdAsync(id) { this.fillStyleId = id; }
}
class Container extends Node {
  constructor(type) {
    super(type);
    this.children = []; this.layoutMode = "NONE"; this.clipsContent = false;
    Object.assign(this, { paddingTop: 0, paddingRight: 0, paddingBottom: 0, paddingLeft: 0, itemSpacing: 0, primaryAxisAlignItems: "MIN", counterAxisAlignItems: "MIN", layoutWrap: "NO_WRAP" });
    this.layoutSizingHorizontal = "FIXED"; this.layoutSizingVertical = "FIXED";
  }
  appendChild(n) { if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = this; this.children.push(n); }
  insertChild(i, n) { if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = this; this.children.splice(i, 0, n); }
  findAll(fn) { const out = []; const walk = (n) => (n.children || []).forEach((c) => { if (!fn || fn(c)) out.push(c); walk(c); }); walk(this); return out; }
  findAllWithCriteria({ types }) { return this.findAll((n) => types.includes(n.type)); }
}
class Text extends Node {
  constructor() {
    super("TEXT");
    this.fontName = { family: "Inter", style: "Regular" }; this.fontSize = 12; this._chars = "";
    this.lineHeight = { unit: "AUTO" }; this.letterSpacing = { unit: "PERCENT", value: 0 };
    this.textAlignHorizontal = "LEFT"; this.textAutoResize = "WIDTH_AND_HEIGHT"; this.textCase = "ORIGINAL"; this.textStyleId = "";
    this.layoutSizingHorizontal = "HUG"; this.layoutSizingVertical = "HUG";
  }
  get characters() { return this._chars; }
  set characters(v) { if (!loaded.has(`${this.fontName.family}|${this.fontName.style}`)) throw new Error("font not loaded"); this._chars = v; }
  getRangeAllFontNames() { return [this.fontName]; }
}

const loaded = new Set();
const page = new Container("PAGE"); page.name = "Page 1";
const root = new Container("DOCUMENT"); root.name = "Mock file"; root.appendChild(page);
page.loadAsync = async () => {};

const figma = {
  mixed: MIXED, root, currentPage: page, fileKey: undefined, currentUser: { name: "tester" },
  showUI() {}, on() {}, commitUndo() {},
  ui: { onmessage: null, postMessage: (m) => outbox.push(m) },
  createFrame: () => new Container("FRAME"),
  createComponent: () => new Container("COMPONENT"),
  createSection: () => new Container("SECTION"),
  createRectangle: () => new Node("RECTANGLE"),
  createEllipse: () => new Node("ELLIPSE"),
  createText: () => new Text(),
  async loadFontAsync(f) { if (f.family === "Nope") throw new Error("no font"); loaded.add(`${f.family}|${f.style}`); },
  async listAvailableFontsAsync() { return [{ fontName: { family: "Inter", style: "Regular" } }]; },
  async getNodeByIdAsync(id) { return registry.get(id) || null; },
  async getLocalPaintStylesAsync() { return []; }, async getLocalTextStylesAsync() { return []; },
  async getLocalEffectStylesAsync() { return []; }, async getLocalGridStylesAsync() { return []; },
  async loadAllPagesAsync() {}, async setCurrentPageAsync() {},
  base64Encode: (b) => Buffer.from(b).toString("base64"),
  viewport: { scrollAndZoomIntoView() {} },
  variables: {
    async getLocalVariablesAsync() { return []; }, async getLocalVariableCollectionsAsync() { return []; },
    setBoundVariableForPaint: (p, f, v) => ({ ...p, boundVariables: { color: { type: "VARIABLE_ALIAS", id: v.id } } }),
  },
};
Object.defineProperty(figma.currentPage, "selection", { value: [], writable: true });

const outbox = [];
vm.runInNewContext(readFileSync("plugin/code.js", "utf8"), { figma, __html__: "", console, Symbol });

let n = 0;
async function call(command, params) {
  const id = String(++n);
  outbox.length = 0;
  await figma.ui.onmessage({ type: "command", id, command, params });
  const res = outbox.find((m) => m.id === id);
  if (res.error) throw new Error(`${command}: ${res.error}`);
  return res.result;
}

const created = await call("create_nodes", {
  nodes: [{
    type: "FRAME", ref: "card",
    props: { name: "Card", layoutMode: "VERTICAL", padding: [24, 32], itemSpacing: 12, width: 360, fills: ["#FFFFFF"], cornerRadius: 16,
      effects: [{ type: "DROP_SHADOW", color: "#0000001A", offset: { x: 0, y: 8 }, radius: 24 }] },
    children: [
      { type: "TEXT", ref: "title", props: { characters: "Hola Simaruba", fontFamily: "Inter", fontWeight: 700, fontSize: 24, lineHeight: "120%", fills: ["#1A1A1A"] } },
      { type: "RECTANGLE", props: { height: 1, layoutSizingHorizontal: "FILL", fills: [{ type: "GRADIENT_LINEAR", angle: 90, stops: [{ position: 0, color: "#FF0000" }, { position: 1, color: "#0000FF" }] }] } },
    ],
  }],
});
const card = created.created[0];
if (card.error || card.children.some((c) => c.error)) throw new Error("create failed: " + JSON.stringify(created));
console.log("created:", card.id, card.children.map((c) => `${c.type}${c.warnings ? " warn:" + c.warnings : ""}`).join(", "));

const upd = await call("update_nodes", { updates: [{ id: card.children[0].id, props: { characters: "Actualizado", fontStyle: "Semi Bold", bogusProp: 1 } }] });
console.log("update warnings (expect bogusProp):", JSON.stringify(upd.results[0].warnings));

const nodes = await call("get_nodes", { ids: [card.id], depth: 2, detail: "full" });
const s = nodes.nodes[0];
console.log("serialized:", s.name, s.layoutMode, s.padding, s.fills, s.effects[0].color, "| text:", s.children[0].characters, s.children[0].fontName, "| grad:", JSON.stringify(s.children[1].fills[0].stops));

const found = await call("find_nodes", { text: "actualizado" });
console.log("find by text:", found.total, found.nodes[0].path);

const doc = await call("get_document", { depth: 1 });
console.log("document:", doc.fileName, doc.page.children.length, "top-level");

const ex = await call("execute", { code: "const n = await h.getNode(" + JSON.stringify(card.id) + "); log('name', n.name); return { n, list: [1, figma.mixed] };" });
console.log("execute:", ex.result.n.name, ex.result.list, ex.logs);

const shot = await call("export_node", { id: card.id, format: "PNG", maxDimension: 1400 });
console.log("export:", shot.base64, shot.scale);

const badFont = await call("update_nodes", { updates: [{ id: card.children[0].id, props: { fontFamily: "Nope" } }] });
console.log("bad font surfaced as warning:", badFont.results[0].warnings[0].slice(0, 60));

await call("delete_nodes", { ids: [card.id] });
console.log("after delete, page children:", page.children.length);
console.log("PLUGIN MOCK TEST PASSED");
