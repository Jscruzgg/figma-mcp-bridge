import { WebSocketServer, WebSocket } from "ws";
import { randomUUID } from "node:crypto";

/** Info a plugin instance reports when it connects (one per open Figma file running the plugin). */
export interface PluginInfo {
  fileName: string;
  fileKey: string | null;
  pageName: string;
  user: string | null;
  connectedAt: string;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

interface Client {
  id: string;
  ws: WebSocket;
  info: PluginInfo | null;
  lastSeen: number;
}

const log = (...args: unknown[]) => console.error("[figma-bridge]", ...args);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Local WebSocket server the Figma plugin UI connects to. Commands are sent to the
 * plugin as {id, command, params} and answered with {id, result} or {id, error}.
 *
 * Several Claude sessions can run this bridge at once, but only one can own the port.
 * The others stay in standby; when one of them is used it asks the owner to release
 * the port ({type:"takeover"}), binds it, and the plugin reconnects to it.
 */
export class FigmaBridge {
  private wss: WebSocketServer | null = null;
  private clients = new Map<string, Client>();
  private activeId: string | null = null;
  private pending = new Map<string, Pending>();
  private startError: string | null = null;
  private claiming: Promise<void> | null = null;

  constructor(private port: number) {}

  start(): void {
    this.listen().then((ok) => {
      if (!ok) log(`port ${this.port} in use by another session; standby until a tool is called`);
    });
  }

  get owner(): boolean {
    return this.wss !== null;
  }

  /** Try to bind the port. Resolves false if another process holds it. */
  private listen(): Promise<boolean> {
    return new Promise((resolve) => {
      const wss = new WebSocketServer({ host: "127.0.0.1", port: this.port, maxPayload: 256 * 1024 * 1024 });
      wss.once("listening", () => {
        this.wss = wss;
        this.startError = null;
        wss.on("error", (err) => log(`WebSocket server error: ${err.message}`));
        log(`listening on ws://localhost:${this.port}`);
        resolve(true);
      });
      wss.once("error", (err: NodeJS.ErrnoException) => {
        if (err.code !== "EADDRINUSE") this.startError = `WebSocket server error: ${err.message}`;
        wss.close();
        resolve(false);
      });
      wss.on("connection", (ws) => this.onConnection(ws));
    });
  }

  /** Another session took over: tell the plugins, drop them and free the port. */
  private release() {
    log("another Claude session took over the port; going to standby");
    for (const c of this.clients.values()) {
      try {
        c.ws.send(JSON.stringify({ type: "takeover" }));
      } catch {}
      c.ws.close();
    }
    this.clients.clear();
    this.activeId = null;
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer);
      p.reject(new Error("Another Claude session took over the Figma plugin."));
      this.pending.delete(id);
    }
    this.wss?.close();
    this.wss = null;
  }

  /** Make this session the owner of the port and wait for the plugin to reconnect. */
  claim(): Promise<void> {
    if (this.owner) return Promise.resolve();
    if (!this.claiming) this.claiming = this.doClaim().finally(() => (this.claiming = null));
    return this.claiming;
  }

  private async doClaim() {
    if (await this.listen()) return this.waitForPlugin();
    // Ask the current owner to let go.
    await new Promise<void>((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${this.port}`);
      const done = () => resolve();
      ws.on("open", () => {
        ws.send(JSON.stringify({ type: "takeover", pid: process.pid }));
        setTimeout(() => ws.terminate(), 300);
      });
      ws.on("close", done);
      ws.on("error", done);
    });
    for (let i = 0; i < 25; i++) {
      if (await this.listen()) return this.waitForPlugin();
      await sleep(200);
    }
    throw new Error(
      `Port ${this.port} is held by a figma-bridge that did not release it (probably an older version in another Claude session). Close that session once, then retry.`
    );
  }

  private async waitForPlugin(ms = 8000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if ([...this.clients.values()].some((c) => c.info)) return;
      await sleep(150);
    }
  }

  private onConnection(ws: WebSocket) {
    const client: Client = { id: randomUUID(), ws, info: null, lastSeen: Date.now() };
    this.clients.set(client.id, client);
    log("plugin connected", client.id);

    ws.on("message", (raw) => {
      client.lastSeen = Date.now();
      let msg: any;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg.type === "takeover") {
        this.release();
        return;
      }
      if (msg.type === "hello" || msg.type === "context") {
        client.info = { ...msg.info, connectedAt: client.info?.connectedAt ?? new Date().toISOString() };
        if (msg.type === "hello" || msg.focused || !this.activeId) this.activeId = client.id;
        return;
      }
      if (msg.type === "ping") {
        ws.send(JSON.stringify({ type: "pong" }));
        return;
      }
      const p = msg.id && this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(msg.error));
      else p.resolve(msg.result);
    });

    ws.on("close", () => {
      this.clients.delete(client.id);
      if (this.activeId === client.id) {
        const next = [...this.clients.values()].filter((c) => c.info).sort((a, b) => b.lastSeen - a.lastSeen)[0];
        this.activeId = next ? next.id : null;
      }
      log("plugin disconnected", client.id);
    });
  }

  status() {
    const plugins = [...this.clients.values()].filter((c) => c.info);
    return {
      port: this.port,
      role: this.owner ? "owner" : "standby",
      serverError: this.startError,
      connected: plugins.length > 0,
      active: this.activeId ? this.clients.get(this.activeId)?.info ?? null : null,
      connections: plugins.map((c) => ({ id: c.id, ...c.info, active: c.id === this.activeId })),
    };
  }

  /** Make a specific connection (by connection id or file name) the target for commands. */
  setActive(target: string): PluginInfo | null {
    for (const c of this.clients.values()) {
      if (c.id === target || c.info?.fileName === target || c.info?.fileKey === target) {
        this.activeId = c.id;
        return c.info;
      }
    }
    throw new Error(`No connected Figma file matches "${target}".`);
  }

  async send<T = any>(command: string, params: Record<string, unknown> = {}, timeoutMs = 30_000): Promise<T> {
    await this.claim();
    if (this.startError) throw new Error(this.startError);
    const client = this.activeId ? this.clients.get(this.activeId) : undefined;
    if (!client || client.ws.readyState !== WebSocket.OPEN) {
      throw new Error(
        "The Figma plugin is not connected. In Figma Desktop open the file, then run Plugins → Development → Claude MCP Bridge and wait for the green 'Connected' status."
      );
    }
    const id = randomUUID();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Figma plugin did not answer "${command}" within ${timeoutMs / 1000}s.`));
      }, timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      client.ws.send(JSON.stringify({ id, command, params }));
    });
  }
}
