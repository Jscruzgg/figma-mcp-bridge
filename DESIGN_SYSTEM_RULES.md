# Homie design system rules (Figma via figma-bridge)

This repo has no UI code: no React/Vue, CSS, token files, icon assets or bundler for an app.
The design system lives **inside Figma** (file *Homie Design system*, page **🧩 Primitive Component**)
and is read and applied through the `figma-bridge` MCP tools. These rules cover that workflow.

> IDs below were recorded in *Homie Design system (Copy)* (2026-09-29). The official file may use
> different IDs: **look things up by name** (`figma_get_design_system`, `figma_find_nodes`) and
> treat IDs only as hints. Full session notes: `FIGMA.md` (same folder).

## 1. Tokens (Figma variables and styles)

| Kind | Where | Structure |
|---|---|---|
| Colors | Collection **Semantic colors** (modes Light/Dark) + **Fixed Colors** | `Typography/typography{0..950}`, `Background/background{0..950}`, `Border/border{..}`, `Primary/primary{..}`, `Error/error{..}`, … (gluestack-style, monochrome primary) |
| Prototype colors | Collection **Homie Prototype** (if present) | `text/*`, `icon/*`, `surface/*`, `action/*`, `nav/*`, `status/*`, `chart/*`: the app's own palette ("essence") |
| Spacing | Number variables | 4, 8, 12, 16, 20, 24, 32, 40, 48 |
| Radius | Number variables | xs 2, sm 4, md 6, lg 8, xl 12, 2xl 16, 3xl 24, full 9999 |
| Type | Text styles | `Heading/{xs..5xl}` (14→60), `Text-{weight}/{2xs..6xl}`; DS font is Roboto |
| Shadows | Effect styles | `softShadow: 1–4`, `hardShadow: 1–5` |

There is no token transformation pipeline (no Style Dictionary or JSON export). Tokens are consumed by **binding** them:

```js
// inside figma_execute
const v = await figma.variables.getVariableByIdAsync(id);
node.fills = [figma.variables.setBoundVariableForPaint({type:'SOLID',color:{r:0,g:0,b:0}}, 'color', v)];
node.setBoundVariable('itemSpacing', spacing16);           // spacing
for (const f of ['topLeftRadius','topRightRadius','bottomLeftRadius','bottomRightRadius'])
  node.setBoundVariable(f, radiusXl);                        // radius
await text.setTextStyleIdAsync(style.id);                    // type
```

With the dedicated tools: `fills: [{type:"SOLID", variable:"Background/background50"}]`,
`boundVariables: {itemSpacing: "<var>"}`, `textStyle: "Heading/md"`.

**Rule:** never hardcode a hex, spacing or radius value when a variable exists. When no variable exists (for example, a prototype-only color), add it to a collection first, then bind it.

## 2. Components

- **DS component sets** (page Primitive Component): Button (sm 36 / md 40 / lg 44 / xl 48 high, radius 4), Avatar (xs 24 … 2xl 128), Badge, Icon (`size=<2xs..xl>, Type=<Name>`; xl = 24), Fab, Menu item, Divider, Tabs, Tag, Input, Select, Checkbox, Switch, Modal, Toast, Alert.
- **Local app components** (on Homie Wireframe): `Homie/*` (DS-styled: Header, Top bar, Section header, Settings row, Activity item, Tab item, Tab bar, Icon button) and `Homie P/*` (prototype essence: Icon button, Button, Header, Residence selector, Segment, Housing tabs, Nav item, Tab bar).
- Architecture: variants plus component properties (TEXT, BOOLEAN, INSTANCE_SWAP). Property keys carry a suffix (`Label#712:819`), so match them on `key.split('#')[0]`.
- Prefer `figma_create_instance` of an existing component over drawing. If a pattern repeats 2+ times, make it a local component first, then instance it.
- There is no Storybook. Documentation is the Primitive Component page itself; screenshot it with `figma_screenshot`.

## 3. Frameworks and build (the bridge itself)

- Server: TypeScript, ESM, `@modelcontextprotocol/sdk`, `ws`, `zod`. Build with `npm run build` (`tsc` → `dist/`).
- Plugin: plain JS (`plugin/code.js`, `ui.html`), with no build step and no `?.`/`??`.
- Tests: `node scripts/smoke-test.mjs`, `node scripts/plugin-mock-test.mjs`.

## 4. Assets

- Images go in with `figma_import_image` (as a node fill, scale mode FILL/FIT/CROP/TILE) and out with `figma_export_assets`. There is no CDN or optimization step.

## 5. Icons

- DS icons: the `Icon` component set, variant names `size=xl, Type=Bell`. Size xl = 24, lg = 20, md = 18.
- Icons missing from the DS were made into local components `Homie Icon/<Name>` (24×24, all inner layers named `Vector`, so color overrides survive an instance swap).
- Recolor icons by binding the `Vector` fill/stroke to a `Typography/*` or `icon/*` variable.

## 6. Styling and layout rules

- **Auto-layout everywhere.** Screens are vertical frames of 412 × 917. Children use `layoutSizingHorizontal: "FILL"` or `"HUG"`. Avoid absolute positioning, except the tab bar and FAB, which are absolute, pinned to the bottom, and the **last child** so they draw on top.
- Screen padding is 20 on the sides and 48 on top. Sections are 24–32 apart. Card and list internals are 8–16. Cards use radius 12–16, and pills use full.
- Type scale is 12 / 14 / 16 / 18 / 20 / 30. For "essence" rebuilds, keep the prototype font (Rethink Sans) and colors, but snap size, spacing, padding and radius to the DS scale.
- To center a child in vertical auto-layout, `layoutAlign = 'CENTER'` does not apply. Use the child in FILL with `primaryAxisAlignItems = 'CENTER'`.
- For scrims, use node `opacity`, not paint opacity on a bound paint.
- There is no responsive system: mobile only (412 wide).

## 7. Figma file structure and workflow

- Page **Homie Wireframe**: one Section per feature (Dashboard, Housing, Tasks, Calendar, …), each holding its screens, plus a components section.
- Page **🧩 Primitive Component**: the DS source of truth.
- Workflow: `figma_status` → `figma_get_document` (depth 1) → `figma_get_nodes` on one section → `figma_screenshot` → `figma_get_design_system` → build or edit → screenshot again and fix → check the `warnings` in each response.
- The file uses dynamic page loading, so always use the `*Async` APIs (`getNodeByIdAsync`, `getMainComponentAsync`, `page.loadAsync`). Load fonts before editing text. Pass a high `timeoutMs` for big `figma_execute` calls.
