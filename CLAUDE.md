# Figma MCP Bridge

This repo is a local MCP server (`src/`, compiled to `dist/`) plus a Figma plugin (`plugin/`) that lets Claude read and edit Figma Design files through the Plugin API with no rate limits.

## Using the bridge to design

- Prefer the `figma-bridge` tools (`figma_*`) over the official Figma MCP (`plugin:figma`): the official one is limited to 20 calls/month on the user's Starter plan.
- Always start with `figma_status`. If it's not connected, ask the user to open the file in Figma Desktop and run *Plugins → Development → Claude MCP Bridge*.
- Explore cheaply: `figma_get_document` (depth 1) → `figma_get_nodes` on the section you need → `figma_screenshot` to see it. On big files keep depth low; don't dump whole pages.
- Before designing, call `figma_get_design_system` and reuse existing variables, styles and components (bind colors with `{type:"SOLID", variable:"..."}`, `textStyle`, `figma_create_instance`) instead of hardcoding values. When basing work on the user's own designs, read an existing section first and match its spacing, type scale and colors.
- Build sections with `figma_create_nodes` as a single tree: auto-layout frames (`layoutMode`, `padding`, `itemSpacing`), children with `layoutSizingHorizontal: "FILL"` / `"HUG"`. New frames have no fill unless one is set.
- Verify every significant change with `figma_screenshot`, then fix issues. Check the `warnings` in responses: a warning means that property was not applied.
- Homie design system rules (tokens, components, icons, layout conventions): see `DESIGN_SYSTEM_RULES.md`.
- Use `figma_execute` (raw Plugin API JS) for anything the specific tools don't cover. The file uses dynamic page loading: use the `*Async` APIs.

## Developing the bridge

- Build: `npm run build`. Plugin is plain JS (no build); keep it free of `?.`/`??`.
- Tests: `node scripts/smoke-test.mjs` (MCP ↔ WebSocket round-trip), `node scripts/plugin-mock-test.mjs` (plugin handlers against a mocked `figma`) and `node scripts/takeover-test.mjs` (two sessions sharing the port).
- Several Claude sessions can run the bridge; only one owns port 3055. The rest are in standby, and the first `figma_*` call in a session takes the port over (`{type:"takeover"}`): the owner drops the plugin and frees the port, and the plugin reconnects to the caller. `figma_status` reports `role`.
- New tool = `server.registerTool` in `src/index.ts` + handler in the `commands` object in `plugin/code.js`. After changing the plugin, re-run it in Figma; after changing the server, restart Claude Code (`/mcp` → reconnect).
