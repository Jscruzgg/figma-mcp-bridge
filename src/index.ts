#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { FigmaBridge } from "./bridge.js";

const PORT = Number(process.env.FIGMA_BRIDGE_PORT ?? 3055);
const bridge = new FigmaBridge(PORT);
bridge.start();

const server = new McpServer({ name: "figma-bridge", version: "1.0.0" });

type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

const json = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value, null, 1) }] });

/** Wraps a tool body so bridge/plugin errors come back as tool errors instead of crashing. */
function tool<A>(fn: (args: A) => Promise<{ content: Content[] }>) {
  return async (args: A) => {
    try {
      return await fn(args);
    } catch (err) {
      return { content: [{ type: "text" as const, text: `Error: ${(err as Error).message}` }], isError: true };
    }
  };
}

const PROPS_DOC = `Props object (all optional, applied in a safe order):
- Basics: name, visible, locked, opacity, rotation, blendMode, x, y, width, height, parentId (+ index) to reparent.
- Paints: fills / strokes = array of: "#RRGGBB" | "#RRGGBBAA" | {type:"SOLID", color:"#hex", opacity?, variable?: "<variableId or name>"} | {type:"GRADIENT_LINEAR"|"GRADIENT_RADIAL", angle?: deg, stops:[{position:0..1,color:"#hex"}]} | {type:"IMAGE", imageHash, scaleMode?:"FILL"|"FIT"|"CROP"|"TILE"}. [] = none.
- Stroke: strokeWeight, strokeAlign ("INSIDE"|"OUTSIDE"|"CENTER"), dashPattern, strokeTopWeight...
- Shape: cornerRadius, topLeftRadius, topRightRadius, bottomLeftRadius, bottomRightRadius, clipsContent.
- Effects: effects = [{type:"DROP_SHADOW"|"INNER_SHADOW", color:"#00000040", offset:{x,y}, radius, spread?} | {type:"LAYER_BLUR"|"BACKGROUND_BLUR", radius}].
- Auto-layout: layoutMode ("HORIZONTAL"|"VERTICAL"|"NONE"), padding (number | {top,right,bottom,left} | [v,h]), paddingTop/Right/Bottom/Left, itemSpacing ("AUTO" = space-between), counterAxisSpacing, layoutWrap ("WRAP"), primaryAxisAlignItems ("MIN"|"CENTER"|"MAX"|"SPACE_BETWEEN"), counterAxisAlignItems ("MIN"|"CENTER"|"MAX"|"BASELINE"), itemReverseZIndex, strokesIncludedInLayout.
- Child sizing: layoutSizingHorizontal / layoutSizingVertical ("FIXED"|"HUG"|"FILL"), layoutGrow, layoutAlign, layoutPositioning ("ABSOLUTE"), minWidth, maxWidth, minHeight, maxHeight, constraints {horizontal, vertical}.
- Text: characters, fontFamily, fontStyle ("Bold", "Semi Bold"...) or fontWeight (100-900), fontSize, lineHeight (px number | "150%" | "AUTO"), letterSpacing (px | "2%"), textAlignHorizontal, textAlignVertical, textAutoResize ("WIDTH_AND_HEIGHT"|"HEIGHT"|"NONE"|"TRUNCATE"), textCase, textDecoration, paragraphSpacing.
- Styles (id or exact name): fillStyle, strokeStyle, textStyle, effectStyle, gridStyle.
- Variables: boundVariables = {"<field>": "<variableId or name>"} for fields like width, height, itemSpacing, paddingLeft, cornerRadius, opacity, fontSize, characters... (colors: use {type:"SOLID", variable} in fills/strokes).
- Components: componentProperties = {"Prop name": value} on instances; variantProperties on instances.
- Anything else is assigned directly (node[key] = value).`;

const propsSchema = z.record(z.string(), z.any()).describe(PROPS_DOC);

const nodeSpec: z.ZodType<any> = z.lazy(() =>
  z
    .object({
      type: z
        .enum(["FRAME", "RECTANGLE", "ELLIPSE", "TEXT", "LINE", "POLYGON", "STAR", "SECTION", "COMPONENT", "INSTANCE", "SVG", "CLONE"])
        .describe("INSTANCE needs componentId or componentKey; SVG needs svg; CLONE needs sourceId."),
      props: propsSchema.optional(),
      children: z.array(nodeSpec).optional(),
      componentId: z.string().optional(),
      componentKey: z.string().optional(),
      svg: z.string().optional(),
      sourceId: z.string().optional(),
      ref: z.string().optional().describe("Optional label; returned with the created id so you can map specs to ids."),
    })
    .passthrough()
);

// ---------- Connection ----------

server.registerTool(
  "figma_status",
  {
    description:
      "Connection status of the Figma plugin(s): which file/page is active. Call this first. If another Claude session holds the plugin, this (like any figma_* tool) takes it over for this session. Optionally switch the active file when several are connected.",
    inputSchema: { setActive: z.string().optional().describe("Connection id, file name or file key to target.") },
  },
  tool(async ({ setActive }: { setActive?: string }) => {
    const claimError = await bridge.claim().then(() => null, (e: Error) => e.message);
    if (setActive) bridge.setActive(setActive);
    const status = bridge.status();
    let context = null;
    if (status.connected) context = await bridge.send("get_status").catch((e) => ({ error: e.message }));
    return json({ ...status, claimError, context });
  })
);

// ---------- Read ----------

server.registerTool(
  "figma_get_document",
  {
    description:
      "Pages of the file plus the top-level structure of a page (default: current page). Use depth to go deeper (keep it small on big files; drill down with figma_get_nodes).",
    inputSchema: {
      pageId: z.string().optional(),
      depth: z.number().int().min(0).max(6).default(1),
    },
  },
  tool(async (args) => json(await bridge.send("get_document", args)))
);

server.registerTool(
  "figma_get_selection",
  {
    description: "Nodes the user currently has selected in Figma (with properties). Useful for 'edit what I selected'.",
    inputSchema: { depth: z.number().int().min(0).max(6).default(1), detail: z.enum(["basic", "full"]).default("full") },
  },
  tool(async (args) => json(await bridge.send("get_selection", args)))
);

server.registerTool(
  "figma_get_nodes",
  {
    description:
      "Read nodes by id with their properties (fills, text, auto-layout, styles, bound variables, component info) and children up to depth.",
    inputSchema: {
      ids: z.array(z.string()).min(1),
      depth: z.number().int().min(0).max(10).default(2),
      detail: z.enum(["basic", "full"]).default("full"),
    },
  },
  tool(async (args) => json(await bridge.send("get_nodes", args, 60_000)))
);

server.registerTool(
  "figma_find_nodes",
  {
    description: "Search nodes inside a scope (node id, page id, or current page; 'ALL' = every page) by name, type and/or text content.",
    inputSchema: {
      scopeId: z.string().optional(),
      name: z.string().optional().describe("Case-insensitive substring or /regex/flags."),
      types: z.array(z.string()).optional().describe('e.g. ["TEXT","FRAME","INSTANCE","COMPONENT"]'),
      text: z.string().optional().describe("Match text layers containing this (case-insensitive)."),
      limit: z.number().int().min(1).max(1000).default(100),
    },
  },
  tool(async (args) => json(await bridge.send("find_nodes", args, 60_000)))
);

server.registerTool(
  "figma_get_design_system",
  {
    description:
      "Local design system of the file: variable collections (modes + values), paint/text/effect/grid styles and components/component sets. Optionally also enabled team-library variable collections. Use before designing so you reuse tokens instead of hardcoding.",
    inputSchema: {
      include: z
        .array(z.enum(["variables", "styles", "components", "libraries"]))
        .default(["variables", "styles", "components"]),
    },
  },
  tool(async (args) => json(await bridge.send("get_design_system", args, 120_000)))
);

server.registerTool(
  "figma_screenshot",
  {
    description: "Render a node (frame, section, component...) to an image so you can see it. Use after edits to verify.",
    inputSchema: {
      id: z.string(),
      maxDimension: z.number().int().min(64).max(4096).default(1400),
      format: z.enum(["PNG", "JPG"]).default("PNG"),
    },
  },
  tool(async ({ id, maxDimension, format }: { id: string; maxDimension: number; format: "PNG" | "JPG" }) => {
    const r = await bridge.send("export_node", { id, format, maxDimension }, 90_000);
    return {
      content: [
        { type: "image" as const, data: r.base64, mimeType: format === "PNG" ? "image/png" : "image/jpeg" },
        { type: "text" as const, text: `${r.name} (${id}) — rendered ${r.width}×${r.height}px at scale ${r.scale}` },
      ],
    };
  })
);

server.registerTool(
  "figma_export_assets",
  {
    description: "Export nodes as files (PNG/JPG/SVG/PDF) into a local folder. Returns written paths.",
    inputSchema: {
      ids: z.array(z.string()).min(1),
      format: z.enum(["PNG", "JPG", "SVG", "PDF"]).default("PNG"),
      scale: z.number().min(0.1).max(4).default(2),
      outputDir: z.string().describe("Absolute or cwd-relative folder."),
    },
  },
  tool(async ({ ids, format, scale, outputDir }: { ids: string[]; format: string; scale: number; outputDir: string }) => {
    const dir = path.resolve(outputDir);
    await mkdir(dir, { recursive: true });
    const written: { id: string; path: string }[] = [];
    for (const id of ids) {
      const r = await bridge.send("export_node", { id, format, scale }, 120_000);
      const safe = String(r.name).replace(/[\\/:*?"<>|]+/g, "_").trim() || "node";
      const file = path.join(dir, `${safe}-${id.replace(/[:;]/g, "_")}.${format.toLowerCase()}`);
      await writeFile(file, Buffer.from(r.base64, "base64"));
      written.push({ id, path: file });
    }
    return json({ written });
  })
);

// ---------- Write ----------

server.registerTool(
  "figma_create_nodes",
  {
    description:
      "Create one or many nodes (whole trees in one call — ideal for building sections with auto-layout). Each spec: {type, props, children[]}. Nodes are appended to parentId (or the current page) before props are applied, so FILL/HUG sizing works. New FRAMEs have no fill unless you set fills.",
    inputSchema: {
      parentId: z.string().optional().describe("Parent for the top-level specs; default current page."),
      nodes: z.array(nodeSpec).min(1),
      select: z.boolean().default(true).describe("Select and zoom to the created nodes."),
    },
  },
  tool(async (args) => json(await bridge.send("create_nodes", args, 120_000)))
);

server.registerTool(
  "figma_update_nodes",
  {
    description: "Update properties of existing nodes (text, colors, auto-layout, sizing, styles, variables, reparenting...).",
    inputSchema: {
      updates: z.array(z.object({ id: z.string(), props: propsSchema })).min(1),
    },
  },
  tool(async (args) => json(await bridge.send("update_nodes", args, 120_000)))
);

server.registerTool(
  "figma_delete_nodes",
  {
    description: "Delete nodes by id.",
    inputSchema: { ids: z.array(z.string()).min(1) },
  },
  tool(async (args) => json(await bridge.send("delete_nodes", args)))
);

server.registerTool(
  "figma_clone_nodes",
  {
    description: "Duplicate nodes, optionally into another parent, with property overrides (e.g. position, name).",
    inputSchema: {
      ids: z.array(z.string()).min(1),
      parentId: z.string().optional(),
      props: propsSchema.optional(),
    },
  },
  tool(async (args) => json(await bridge.send("clone_nodes", args)))
);

server.registerTool(
  "figma_group_nodes",
  {
    description: "Group, ungroup, wrap in a new auto-layout frame, flatten, or convert frames into components / combine components as variants.",
    inputSchema: {
      action: z.enum(["group", "ungroup", "wrap_in_frame", "flatten", "create_component", "combine_as_variants"]),
      ids: z.array(z.string()).min(1),
      props: propsSchema.optional().describe("Props for the resulting node (e.g. name, layoutMode for wrap_in_frame)."),
    },
  },
  tool(async (args) => json(await bridge.send("group_nodes", args)))
);

server.registerTool(
  "figma_create_instance",
  {
    description: "Insert an instance of a local component (componentId) or a team-library component (componentKey), then apply props / component properties.",
    inputSchema: {
      componentId: z.string().optional(),
      componentKey: z.string().optional(),
      parentId: z.string().optional(),
      props: propsSchema.optional(),
    },
  },
  tool(async (args) => json(await bridge.send("create_nodes", { parentId: args.parentId, nodes: [{ type: "INSTANCE", ...args }] }, 60_000)))
);

server.registerTool(
  "figma_import_image",
  {
    description:
      "Import an image (PNG/JPG/GIF/WebP) or SVG from a local path or URL. Either sets it as the fill of nodeId, or creates a new node in parentId. SVGs become editable vector layers.",
    inputSchema: {
      source: z.string().describe("Local file path or http(s) URL."),
      nodeId: z.string().optional().describe("Existing node to receive the image fill."),
      parentId: z.string().optional(),
      scaleMode: z.enum(["FILL", "FIT", "CROP", "TILE"]).default("FILL"),
      props: propsSchema.optional().describe("Props for the created node (name, x, y, width, height, cornerRadius...)."),
    },
  },
  tool(async ({ source, ...rest }: { source: string; [k: string]: unknown }) => {
    let bytes: Buffer;
    if (/^https?:\/\//i.test(source)) {
      const res = await fetch(source);
      if (!res.ok) throw new Error(`Download failed: ${res.status} ${res.statusText}`);
      bytes = Buffer.from(await res.arrayBuffer());
    } else {
      bytes = await readFile(path.resolve(source));
    }
    const isSvg = /\.svg(\?|$)/i.test(source) || bytes.subarray(0, 512).toString("utf8").includes("<svg");
    const payload = isSvg ? { svg: bytes.toString("utf8"), ...rest } : { base64: bytes.toString("base64"), ...rest };
    return json(await bridge.send("import_image", payload, 120_000));
  })
);

server.registerTool(
  "figma_manage_variables",
  {
    description: `Create/edit design tokens (variables). Actions:
- create_collection {name, modes?: string[]} → collection with modes (first renames default mode)
- add_mode {collectionId, name}
- create_variable {collectionId, name ("color/primary/500"), type: COLOR|FLOAT|STRING|BOOLEAN, values: {"<mode name or id>": value}} (colors as "#hex"; alias as {alias:"<variableId or name>"})
- set_values {variableId, values}
- rename {variableId, name} / delete {variableId} / delete_collection {collectionId}
- bind {nodeId, field, variableId} (field: "fills"/"strokes" bind color of first paint, else width, itemSpacing, cornerRadius, fontSize...)
- set_mode {nodeId, collectionId, modeId|modeName} (explicit mode for a frame, e.g. dark)
- import {key} (team library variable key)`,
    inputSchema: {
      action: z.enum(["create_collection", "add_mode", "create_variable", "set_values", "rename", "delete", "delete_collection", "bind", "set_mode", "import"]),
      params: z.record(z.string(), z.any()),
    },
  },
  tool(async (args) => json(await bridge.send("manage_variables", args, 60_000)))
);

server.registerTool(
  "figma_manage_styles",
  {
    description: `Create/edit local styles. Actions:
- create {styleType: PAINT|TEXT|EFFECT|GRID, name, props} — PAINT props {paints:[...]}; TEXT props {fontFamily, fontStyle|fontWeight, fontSize, lineHeight, letterSpacing, textCase, textDecoration, paragraphSpacing}; EFFECT props {effects:[...]}; GRID props {layoutGrids:[...]}
- update {styleId, name?, props}
- delete {styleId}
- apply {nodeIds, styleId} (field inferred from style type; use field:"strokes" for stroke paint)
- import {key} (team library style key)`,
    inputSchema: {
      action: z.enum(["create", "update", "delete", "apply", "import"]),
      params: z.record(z.string(), z.any()),
    },
  },
  tool(async (args) => json(await bridge.send("manage_styles", args, 60_000)))
);

server.registerTool(
  "figma_navigate",
  {
    description: "Change current page, select nodes and/or zoom the viewport to them (so the user sees what you're doing).",
    inputSchema: {
      pageId: z.string().optional(),
      selectIds: z.array(z.string()).optional(),
      zoomToIds: z.array(z.string()).optional(),
    },
  },
  tool(async (args) => json(await bridge.send("navigate", args)))
);

server.registerTool(
  "figma_execute",
  {
    description: `Run arbitrary JavaScript in the Figma plugin sandbox (full Plugin API: https://developers.figma.com/docs/plugins/api/api-reference/). Use for anything the other tools don't cover (text ranges with mixed styles, prototyping, grids, bulk operations, complex queries).
The code is the body of an async function with 'figma' and 'h' (helpers) in scope; 'return' a JSON-serialisable value (nodes are auto-serialised).
Rules: this file uses dynamic page loading → use await figma.getNodeByIdAsync(id), await page.loadAsync(), figma.getLocalPaintStylesAsync(), node.setFillStyleIdAsync(...), etc. Load fonts before editing text (await h.loadFontsFor(textNode) or await figma.loadFontAsync(fontName)).
Helpers: h.applyProps(node, props), h.createTree(spec, parent), h.serialize(node, depth, detail), h.toPaint(spec), h.hexToRgb(hex), h.loadFontsFor(node), h.loadFont(family, style|weight), h.getNode(id).`,
    inputSchema: {
      code: z.string(),
      timeoutMs: z.number().int().min(1000).max(600_000).default(60_000),
    },
  },
  tool(async ({ code, timeoutMs }: { code: string; timeoutMs: number }) =>
    json(await bridge.send("execute", { code }, timeoutMs))
  )
);

await server.connect(new StdioServerTransport());
console.error(`[figma-bridge] MCP server ready (stdio). Waiting for Figma plugin on port ${PORT}.`);
