// Claude MCP Bridge — Figma plugin main thread.
// Receives commands from the local MCP server (via ui.html's WebSocket) and runs them with the Plugin API.
// Written without optional chaining / nullish coalescing to stay compatible with the plugin sandbox.

figma.showUI(__html__, { width: 280, height: 150, themeColors: true });

// ---------------------------------------------------------------- utils

function round(n) {
  return typeof n === "number" ? Math.round(n * 100) / 100 : n;
}

function isMixed(v) {
  return v === figma.mixed;
}

function hexToRgb(hex) {
  if (typeof hex !== "string") throw new Error("Expected a hex color string, got " + JSON.stringify(hex));
  var h = hex.trim().replace(/^#/, "");
  if (h.length === 3 || h.length === 4) h = h.split("").map(function (c) { return c + c; }).join("");
  if (!/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(h)) throw new Error("Invalid hex color: " + hex);
  return {
    r: parseInt(h.slice(0, 2), 16) / 255,
    g: parseInt(h.slice(2, 4), 16) / 255,
    b: parseInt(h.slice(4, 6), 16) / 255,
    a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
  };
}

function toHex2(v) {
  var s = Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16);
  return s.length === 1 ? "0" + s : s;
}

function rgbToHex(c, alpha) {
  var hex = "#" + toHex2(c.r) + toHex2(c.g) + toHex2(c.b);
  var a = alpha !== undefined ? alpha : c.a;
  if (a !== undefined && a < 0.999) hex += toHex2(a);
  return hex.toUpperCase();
}

function toRgba(input) {
  if (typeof input === "string") return hexToRgb(input);
  if (input && typeof input === "object" && "r" in input) {
    return { r: input.r, g: input.g, b: input.b, a: input.a === undefined ? 1 : input.a };
  }
  throw new Error("Invalid color: " + JSON.stringify(input));
}

async function getNode(id) {
  var node = await figma.getNodeByIdAsync(id);
  if (!node) throw new Error("Node not found: " + id);
  return node;
}

function clonePlain(v) {
  return JSON.parse(JSON.stringify(v));
}

// ---------------------------------------------------------------- name caches (styles / variables)

var cache = null;

function resetCache() {
  cache = null;
}

async function getCache() {
  if (cache) return cache;
  var c = { styles: [], styleNames: {}, variables: [], variableNames: {}, collections: [] };
  var lists = await Promise.all([
    figma.getLocalPaintStylesAsync(),
    figma.getLocalTextStylesAsync(),
    figma.getLocalEffectStylesAsync(),
    figma.getLocalGridStylesAsync(),
  ]);
  lists.forEach(function (l) {
    l.forEach(function (s) {
      c.styles.push(s);
      c.styleNames[s.id] = s.name;
    });
  });
  c.variables = await figma.variables.getLocalVariablesAsync();
  c.variables.forEach(function (v) {
    c.variableNames[v.id] = v.name;
  });
  c.collections = await figma.variables.getLocalVariableCollectionsAsync();
  cache = c;
  return c;
}

async function resolveVariable(ref, collectionId) {
  if (ref && typeof ref === "object" && ref.id) ref = ref.id;
  if (typeof ref !== "string") throw new Error("Variable reference must be an id or name");
  if (ref.indexOf("VariableID:") === 0) {
    var v = await figma.variables.getVariableByIdAsync(ref);
    if (!v) throw new Error("Variable not found: " + ref);
    return v;
  }
  var c = await getCache();
  var matches = c.variables.filter(function (v) {
    return v.name === ref && (!collectionId || v.variableCollectionId === collectionId);
  });
  if (!matches.length) {
    // allow "Collection/variable/name"
    matches = c.variables.filter(function (v) {
      var col = c.collections.find(function (cc) { return cc.id === v.variableCollectionId; });
      return col && col.name + "/" + v.name === ref;
    });
  }
  if (!matches.length) throw new Error("Variable not found: " + ref);
  return matches[0];
}

async function resolveCollection(ref) {
  if (ref.indexOf("VariableCollectionId:") === 0) {
    var col = await figma.variables.getVariableCollectionByIdAsync(ref);
    if (!col) throw new Error("Collection not found: " + ref);
    return col;
  }
  var c = await getCache();
  var found = c.collections.find(function (cc) { return cc.name === ref; });
  if (!found) throw new Error("Collection not found: " + ref);
  return found;
}

async function resolveStyle(ref, type) {
  if (typeof ref !== "string") throw new Error("Style reference must be an id or name");
  if (ref.indexOf("S:") === 0) {
    var s = await figma.getStyleByIdAsync(ref);
    if (!s) throw new Error("Style not found: " + ref);
    return s;
  }
  var c = await getCache();
  var found = c.styles.find(function (st) { return st.name === ref && (!type || st.type === type); });
  if (!found) throw new Error("Style not found: " + ref + (type ? " (" + type + ")" : ""));
  return found;
}

// ---------------------------------------------------------------- fonts

var WEIGHT_STYLES = {
  100: ["Thin", "Hairline"],
  200: ["ExtraLight", "Extra Light", "UltraLight", "Ultra Light"],
  300: ["Light"],
  400: ["Regular", "Normal", "Book", "Roman"],
  500: ["Medium"],
  600: ["SemiBold", "Semi Bold", "DemiBold", "Demi Bold"],
  700: ["Bold"],
  800: ["ExtraBold", "Extra Bold", "UltraBold", "Heavy"],
  900: ["Black", "Heavy"],
};

async function loadFont(family, styleOrWeight) {
  var candidates = [];
  if (typeof styleOrWeight === "number" || /^\d+$/.test(String(styleOrWeight || ""))) {
    var w = Math.round(Number(styleOrWeight) / 100) * 100;
    candidates = WEIGHT_STYLES[w] || ["Regular"];
  } else {
    var s = styleOrWeight || "Regular";
    candidates = [s, s.replace(/\s+/g, ""), s.replace(/([a-z])([A-Z])/g, "$1 $2")];
  }
  var tried = [];
  for (var i = 0; i < candidates.length; i++) {
    var fn = { family: family, style: candidates[i] };
    if (tried.indexOf(candidates[i]) >= 0) continue;
    tried.push(candidates[i]);
    try {
      await figma.loadFontAsync(fn);
      return fn;
    } catch (e) {}
  }
  var available = (await figma.listAvailableFontsAsync())
    .filter(function (f) { return f.fontName.family === family; })
    .map(function (f) { return f.fontName.style; });
  throw new Error(
    "Could not load font " + family + " " + tried.join("/") +
      (available.length ? ". Available styles: " + available.join(", ") : ". Font family not available.")
  );
}

async function loadFontsFor(node) {
  if (node.type !== "TEXT") return;
  if (node.characters.length === 0 || !isMixed(node.fontName)) {
    if (!isMixed(node.fontName)) await figma.loadFontAsync(node.fontName);
    return;
  }
  var fonts = node.getRangeAllFontNames(0, node.characters.length);
  await Promise.all(fonts.map(function (f) { return figma.loadFontAsync(f); }));
}

// ---------------------------------------------------------------- paints / effects

function gradientTransformFromAngle(angle) {
  var rad = ((angle || 0) * Math.PI) / 180;
  var cos = Math.cos(rad);
  var sin = Math.sin(rad);
  return [
    [cos, sin, 0.5 - cos / 2 - sin / 2],
    [-sin, cos, 0.5 + sin / 2 - cos / 2],
  ];
}

async function toPaint(spec) {
  if (typeof spec === "string") {
    var c = hexToRgb(spec);
    return { type: "SOLID", color: { r: c.r, g: c.g, b: c.b }, opacity: c.a };
  }
  if (!spec || typeof spec !== "object") throw new Error("Invalid paint: " + JSON.stringify(spec));
  var type = spec.type || (spec.color || spec.variable ? "SOLID" : null);
  if (type === "SOLID") {
    var col = spec.color ? toRgba(spec.color) : { r: 0, g: 0, b: 0, a: 1 };
    var paint = {
      type: "SOLID",
      color: { r: col.r, g: col.g, b: col.b },
      opacity: spec.opacity !== undefined ? spec.opacity : col.a,
    };
    if (spec.visible === false) paint.visible = false;
    if (spec.blendMode) paint.blendMode = spec.blendMode;
    if (spec.variable) {
      var v = await resolveVariable(spec.variable);
      paint = figma.variables.setBoundVariableForPaint(paint, "color", v);
    }
    return paint;
  }
  if (type && type.indexOf("GRADIENT_") === 0) {
    return {
      type: type,
      gradientTransform: spec.gradientTransform || gradientTransformFromAngle(spec.angle),
      gradientStops: (spec.stops || spec.gradientStops || []).map(function (s) {
        return { position: s.position, color: toRgba(s.color) };
      }),
      opacity: spec.opacity !== undefined ? spec.opacity : 1,
    };
  }
  if (type === "IMAGE") {
    var img = { type: "IMAGE", imageHash: spec.imageHash, scaleMode: spec.scaleMode || "FILL" };
    if (spec.opacity !== undefined) img.opacity = spec.opacity;
    return img;
  }
  return spec;
}

async function toPaints(list) {
  if (!Array.isArray(list)) list = [list];
  var out = [];
  for (var i = 0; i < list.length; i++) out.push(await toPaint(list[i]));
  return out;
}

function toEffect(spec) {
  if (spec.type === "DROP_SHADOW" || spec.type === "INNER_SHADOW") {
    var e = {
      type: spec.type,
      color: toRgba(spec.color || "#00000040"),
      offset: spec.offset || { x: 0, y: 4 },
      radius: spec.radius !== undefined ? spec.radius : 8,
      spread: spec.spread || 0,
      visible: spec.visible !== false,
      blendMode: spec.blendMode || "NORMAL",
    };
    if (spec.type === "DROP_SHADOW" && spec.showShadowBehindNode !== undefined) e.showShadowBehindNode = spec.showShadowBehindNode;
    return e;
  }
  if (spec.type === "LAYER_BLUR" || spec.type === "BACKGROUND_BLUR") {
    return { type: spec.type, radius: spec.radius !== undefined ? spec.radius : 4, visible: spec.visible !== false };
  }
  return spec;
}

function parseLineHeight(v) {
  if (v && typeof v === "object") return v;
  if (v === "AUTO" || v === "auto") return { unit: "AUTO" };
  if (typeof v === "string" && /%$/.test(v)) return { unit: "PERCENT", value: parseFloat(v) };
  return { unit: "PIXELS", value: Number(v) };
}

function parseLetterSpacing(v) {
  if (v && typeof v === "object") return v;
  if (typeof v === "string" && /%$/.test(v)) return { unit: "PERCENT", value: parseFloat(v) };
  return { unit: "PIXELS", value: Number(v) };
}

// ---------------------------------------------------------------- applyProps

var HANDLED = [
  "parentId", "index", "fontFamily", "fontStyle", "fontWeight", "characters", "fontSize", "lineHeight",
  "letterSpacing", "layoutMode", "padding", "width", "height", "x", "y", "layoutSizingHorizontal",
  "layoutSizingVertical", "fills", "strokes", "effects", "fillStyle", "strokeStyle", "textStyle", "effectStyle",
  "gridStyle", "boundVariables", "componentProperties", "variantProperties", "textAutoResize", "itemSpacing",
];

var TEXT_FIRST = ["textCase", "textDecoration", "paragraphSpacing", "paragraphIndent", "textAlignHorizontal", "textAlignVertical", "listSpacing", "hangingPunctuation"];
var LAYOUT_FIRST = ["layoutWrap", "primaryAxisSizingMode", "counterAxisSizingMode", "primaryAxisAlignItems", "counterAxisAlignItems", "counterAxisSpacing", "counterAxisAlignContent", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "itemReverseZIndex", "strokesIncludedInLayout"];

async function applyProps(node, props) {
  var warnings = [];
  if (!props) return warnings;
  function attempt(label, fn) {
    try {
      var r = fn();
      if (r && typeof r.then === "function") {
        return r.catch(function (e) { warnings.push(label + ": " + e.message); });
      }
    } catch (e) {
      warnings.push(label + ": " + e.message);
    }
  }
  function has(k) {
    return Object.prototype.hasOwnProperty.call(props, k) && props[k] !== undefined;
  }

  // 1. hierarchy
  if (has("parentId")) {
    await attempt("parentId", async function () {
      var parent = await getNode(props.parentId);
      if (has("index")) parent.insertChild(props.index, node);
      else parent.appendChild(node);
    });
  } else if (has("index") && node.parent) {
    await attempt("index", function () { node.parent.insertChild(props.index, node); });
  }

  // 2. text
  if (node.type === "TEXT") {
    await attempt("fonts", function () { return loadFontsFor(node); });
    if (has("fontFamily") || has("fontStyle") || has("fontWeight")) {
      await attempt("font", async function () {
        var current = isMixed(node.fontName) ? { family: "Inter", style: "Regular" } : node.fontName;
        var family = props.fontFamily || current.family;
        var style = has("fontStyle") ? props.fontStyle : has("fontWeight") ? props.fontWeight : current.style;
        node.fontName = await loadFont(family, style);
      });
    }
    if (has("textAutoResize")) attempt("textAutoResize", function () { node.textAutoResize = props.textAutoResize; });
    if (has("characters")) attempt("characters", function () { node.characters = String(props.characters); });
    if (has("fontSize")) attempt("fontSize", function () { node.fontSize = props.fontSize; });
    if (has("lineHeight")) attempt("lineHeight", function () { node.lineHeight = parseLineHeight(props.lineHeight); });
    if (has("letterSpacing")) attempt("letterSpacing", function () { node.letterSpacing = parseLetterSpacing(props.letterSpacing); });
    TEXT_FIRST.forEach(function (k) { if (has(k)) attempt(k, function () { node[k] = props[k]; }); });
  }

  // 3. auto-layout container
  if (has("layoutMode")) attempt("layoutMode", function () { node.layoutMode = props.layoutMode; });
  if (has("padding")) {
    attempt("padding", function () {
      var p = props.padding;
      var t, r, b, l;
      if (typeof p === "number") t = r = b = l = p;
      else if (Array.isArray(p)) {
        t = b = p[0];
        r = l = p.length > 1 ? p[1] : p[0];
        if (p.length === 4) { t = p[0]; r = p[1]; b = p[2]; l = p[3]; }
      } else { t = p.top || 0; r = p.right || 0; b = p.bottom || 0; l = p.left || 0; }
      node.paddingTop = t; node.paddingRight = r; node.paddingBottom = b; node.paddingLeft = l;
    });
  }
  LAYOUT_FIRST.forEach(function (k) { if (has(k)) attempt(k, function () { node[k] = props[k]; }); });
  if (has("itemSpacing")) {
    attempt("itemSpacing", function () {
      if (props.itemSpacing === "AUTO") node.primaryAxisAlignItems = "SPACE_BETWEEN";
      else node.itemSpacing = props.itemSpacing;
    });
  }

  // 4. size & position
  if (has("width") || has("height")) {
    attempt("resize", function () {
      var w = has("width") ? Math.max(0.01, props.width) : node.width;
      var h = has("height") ? props.height : node.height;
      if (node.type === "LINE") h = 0;
      else h = Math.max(0.01, h);
      if (node.type === "TEXT" && !has("textAutoResize") && has("width") && !has("height")) node.textAutoResize = "HEIGHT";
      if ("resize" in node) node.resize(w, h);
      else throw new Error(node.type + " cannot be resized");
    });
  }
  if (has("x")) attempt("x", function () { node.x = props.x; });
  if (has("y")) attempt("y", function () { node.y = props.y; });

  // 5. sizing inside auto-layout
  if (has("layoutSizingHorizontal")) attempt("layoutSizingHorizontal", function () { node.layoutSizingHorizontal = props.layoutSizingHorizontal; });
  if (has("layoutSizingVertical")) attempt("layoutSizingVertical", function () { node.layoutSizingVertical = props.layoutSizingVertical; });

  // 6. paints & effects
  if (has("fills")) await attempt("fills", async function () { node.fills = await toPaints(props.fills); });
  if (has("strokes")) await attempt("strokes", async function () { node.strokes = await toPaints(props.strokes); });
  if (has("effects")) attempt("effects", function () { node.effects = props.effects.map(toEffect); });

  // 7. styles
  if (has("fillStyle")) await attempt("fillStyle", async function () { await node.setFillStyleIdAsync((await resolveStyle(props.fillStyle, "PAINT")).id); });
  if (has("strokeStyle")) await attempt("strokeStyle", async function () { await node.setStrokeStyleIdAsync((await resolveStyle(props.strokeStyle, "PAINT")).id); });
  if (has("effectStyle")) await attempt("effectStyle", async function () { await node.setEffectStyleIdAsync((await resolveStyle(props.effectStyle, "EFFECT")).id); });
  if (has("gridStyle")) await attempt("gridStyle", async function () { await node.setGridStyleIdAsync((await resolveStyle(props.gridStyle, "GRID")).id); });
  if (has("textStyle")) {
    await attempt("textStyle", async function () {
      var st = await resolveStyle(props.textStyle, "TEXT");
      await figma.loadFontAsync(st.fontName);
      await node.setTextStyleIdAsync(st.id);
    });
  }

  // 8. variables
  if (has("boundVariables")) {
    var bv = props.boundVariables;
    for (var field in bv) {
      await attempt("boundVariables." + field, async function () {
        var v = await resolveVariable(bv[field]);
        await bindVariable(node, field, v);
      });
    }
  }

  // 9. components
  if (has("componentProperties") || has("variantProperties")) {
    await attempt("componentProperties", function () {
      if (node.type !== "INSTANCE") throw new Error("only instances have component properties");
      var wanted = Object.assign({}, props.variantProperties || {}, props.componentProperties || {});
      var existing = node.componentProperties;
      var out = {};
      Object.keys(wanted).forEach(function (k) {
        var key = k;
        if (!(k in existing)) {
          var match = Object.keys(existing).find(function (ek) { return ek.split("#")[0] === k; });
          if (!match) throw new Error('unknown property "' + k + '". Available: ' + Object.keys(existing).join(", "));
          key = match;
        }
        out[key] = wanted[k];
      });
      node.setProperties(out);
    });
  }

  // 10. everything else
  Object.keys(props).forEach(function (k) {
    if (HANDLED.indexOf(k) >= 0 || TEXT_FIRST.indexOf(k) >= 0 || LAYOUT_FIRST.indexOf(k) >= 0) return;
    if (props[k] === undefined) return;
    attempt(k, function () {
      if (!(k in node)) throw new Error("property not supported on " + node.type);
      node[k] = props[k];
    });
  });

  return warnings;
}

var TEXT_VAR_FIELDS = ["fontFamily", "fontSize", "fontStyle", "fontWeight", "letterSpacing", "lineHeight", "paragraphSpacing", "paragraphIndent"];

async function bindVariable(node, field, variable, paintIndex) {
  if (field === "fills" || field === "strokes") {
    var paints = clonePlain(node[field]);
    var i = paintIndex || 0;
    if (!paints[i]) paints[i] = { type: "SOLID", color: { r: 0, g: 0, b: 0 } };
    paints[i] = figma.variables.setBoundVariableForPaint(paints[i], "color", variable);
    node[field] = paints;
    return;
  }
  if (node.type === "TEXT" && TEXT_VAR_FIELDS.indexOf(field) >= 0) {
    await loadFontsFor(node);
    node.setRangeBoundVariable(0, node.characters.length, field, variable);
    return;
  }
  node.setBoundVariable(field, variable);
}

// ---------------------------------------------------------------- create

async function createTree(spec, parent) {
  var node;
  var t = (spec.type || "FRAME").toUpperCase();
  if (t === "FRAME") { node = figma.createFrame(); node.fills = []; }
  else if (t === "RECTANGLE") node = figma.createRectangle();
  else if (t === "ELLIPSE") node = figma.createEllipse();
  else if (t === "TEXT") node = figma.createText();
  else if (t === "LINE") node = figma.createLine();
  else if (t === "POLYGON") node = figma.createPolygon();
  else if (t === "STAR") node = figma.createStar();
  else if (t === "SECTION") node = figma.createSection();
  else if (t === "COMPONENT") { node = figma.createComponent(); node.fills = []; }
  else if (t === "SVG") {
    if (!spec.svg) throw new Error("SVG spec needs 'svg'");
    node = figma.createNodeFromSvg(spec.svg);
  } else if (t === "CLONE") {
    node = (await getNode(spec.sourceId)).clone();
  } else if (t === "INSTANCE") {
    var comp;
    if (spec.componentKey) comp = await figma.importComponentByKeyAsync(spec.componentKey);
    else if (spec.componentId) comp = await getNode(spec.componentId);
    else throw new Error("INSTANCE needs componentId or componentKey");
    if (comp.type === "COMPONENT_SET") comp = comp.defaultVariant;
    if (comp.type === "INSTANCE") comp = await comp.getMainComponentAsync();
    if (comp.type !== "COMPONENT") throw new Error(spec.componentId + " is not a component");
    node = comp.createInstance();
  } else throw new Error("Unsupported node type: " + t);

  if (parent) parent.appendChild(node);
  if (t === "TEXT") await figma.loadFontAsync(node.fontName);

  var warnings = await applyProps(node, spec.props || {});
  var result = { id: node.id, name: node.name, type: node.type };
  if (spec.ref) result.ref = spec.ref;
  if (warnings.length) result.warnings = warnings;

  if (spec.children && spec.children.length) {
    if (!("appendChild" in node)) {
      result.warnings = (result.warnings || []).concat(["children ignored: " + node.type + " cannot have children"]);
    } else {
      result.children = [];
      for (var i = 0; i < spec.children.length; i++) {
        try {
          result.children.push(await createTree(spec.children[i], node));
        } catch (e) {
          result.children.push({ error: e.message, spec: spec.children[i].ref || spec.children[i].type });
        }
      }
    }
  }
  return result;
}

// ---------------------------------------------------------------- serialize

var serializeBudget = 0;

function paintOut(p, names) {
  var bound = p.boundVariables && p.boundVariables.color;
  if (p.type === "SOLID") {
    var hex = rgbToHex(p.color, p.opacity);
    if (!bound && p.visible !== false && (!p.blendMode || p.blendMode === "NORMAL")) return hex;
    var o = { type: "SOLID", color: hex };
    if (bound) o.variable = names.variableNames[bound.id] || bound.id;
    if (p.visible === false) o.visible = false;
    return o;
  }
  if (p.type.indexOf("GRADIENT_") === 0) {
    return {
      type: p.type,
      stops: p.gradientStops.map(function (s) { return { position: round(s.position), color: rgbToHex(s.color) }; }),
      opacity: p.opacity,
    };
  }
  if (p.type === "IMAGE") return { type: "IMAGE", imageHash: p.imageHash, scaleMode: p.scaleMode };
  return { type: p.type };
}

function effectOut(e) {
  if (e.type === "DROP_SHADOW" || e.type === "INNER_SHADOW") {
    return { type: e.type, color: rgbToHex(e.color), offset: e.offset, radius: e.radius, spread: e.spread, visible: e.visible };
  }
  return { type: e.type, radius: e.radius, visible: e.visible };
}

function valueOut(v, names) {
  if (v && typeof v === "object") {
    if (v.type === "VARIABLE_ALIAS") return { alias: names.variableNames[v.id] || v.id };
    if ("r" in v && "g" in v && "b" in v) return rgbToHex(v);
  }
  return v;
}

function styleRef(id, names) {
  if (!id || isMixed(id)) return isMixed(id) ? "mixed" : undefined;
  return names.styleNames[id] ? names.styleNames[id] + " (" + id + ")" : id;
}

async function serialize(node, depth, detail) {
  var names = await getCache();
  serializeBudget--;
  var o = { id: node.id, name: node.name, type: node.type };
  if ("x" in node && node.type !== "PAGE") {
    o.x = round(node.x); o.y = round(node.y); o.width = round(node.width); o.height = round(node.height);
  }
  if (node.visible === false) o.visible = false;
  var full = detail === "full";

  if (node.type === "TEXT") {
    var max = full ? 2000 : 200;
    o.characters = node.characters.length > max ? node.characters.slice(0, max) + "…" : node.characters;
  }
  if ("layoutMode" in node && node.layoutMode !== "NONE") o.layoutMode = node.layoutMode;

  if (node.type === "INSTANCE") {
    try {
      var main = await node.getMainComponentAsync();
      if (main) {
        o.mainComponent = { id: main.id, name: main.name, key: main.key };
        if (main.parent && main.parent.type === "COMPONENT_SET") o.mainComponent.set = main.parent.name;
      }
    } catch (e) {}
  }

  if (full) {
    if ("opacity" in node && node.opacity < 1) o.opacity = round(node.opacity);
    if ("rotation" in node && node.rotation) o.rotation = round(node.rotation);
    if (node.locked) o.locked = true;
    if ("fills" in node) {
      if (isMixed(node.fills)) o.fills = "mixed";
      else if (node.fills.length) o.fills = node.fills.map(function (p) { return paintOut(p, names); });
    }
    if ("strokes" in node && node.strokes.length) {
      o.strokes = node.strokes.map(function (p) { return paintOut(p, names); });
      o.strokeWeight = isMixed(node.strokeWeight) ? "mixed" : node.strokeWeight;
      o.strokeAlign = node.strokeAlign;
    }
    if ("cornerRadius" in node) {
      if (isMixed(node.cornerRadius)) o.cornerRadius = [node.topLeftRadius, node.topRightRadius, node.bottomRightRadius, node.bottomLeftRadius];
      else if (node.cornerRadius) o.cornerRadius = node.cornerRadius;
    }
    if ("effects" in node && node.effects.length) o.effects = node.effects.map(effectOut);
    if ("clipsContent" in node && node.clipsContent) o.clipsContent = true;
    if (o.layoutMode) {
      o.padding = [node.paddingTop, node.paddingRight, node.paddingBottom, node.paddingLeft];
      o.itemSpacing = node.itemSpacing;
      o.primaryAxisAlignItems = node.primaryAxisAlignItems;
      o.counterAxisAlignItems = node.counterAxisAlignItems;
      if (node.layoutWrap === "WRAP") { o.layoutWrap = "WRAP"; o.counterAxisSpacing = node.counterAxisSpacing; }
    }
    var parentAL = node.parent && "layoutMode" in node.parent && node.parent.layoutMode !== "NONE";
    if ("layoutSizingHorizontal" in node && (parentAL || o.layoutMode || node.type === "TEXT")) {
      try {
        o.layoutSizingHorizontal = node.layoutSizingHorizontal;
        o.layoutSizingVertical = node.layoutSizingVertical;
      } catch (e) {}
    }
    if (parentAL && node.layoutPositioning === "ABSOLUTE") o.layoutPositioning = "ABSOLUTE";
    if (node.type === "TEXT") {
      o.fontName = isMixed(node.fontName) ? "mixed" : node.fontName.family + " " + node.fontName.style;
      o.fontSize = isMixed(node.fontSize) ? "mixed" : node.fontSize;
      if (!isMixed(node.lineHeight)) o.lineHeight = node.lineHeight.unit === "AUTO" ? "AUTO" : node.lineHeight.value + (node.lineHeight.unit === "PERCENT" ? "%" : "");
      if (!isMixed(node.letterSpacing) && node.letterSpacing.value) o.letterSpacing = node.letterSpacing.value + (node.letterSpacing.unit === "PERCENT" ? "%" : "");
      o.textAlignHorizontal = node.textAlignHorizontal;
      o.textAutoResize = node.textAutoResize;
      if (!isMixed(node.textCase) && node.textCase !== "ORIGINAL") o.textCase = node.textCase;
      if (isMixed(node.fontName) || isMixed(node.fontSize) || isMixed(node.fills)) {
        o.segments = node.getStyledTextSegments(["fontName", "fontSize", "fills", "textStyleId"]).slice(0, 30).map(function (s) {
          return {
            start: s.start, end: s.end, text: s.characters.slice(0, 80),
            font: s.fontName.family + " " + s.fontName.style, fontSize: s.fontSize,
            fills: s.fills.map(function (p) { return paintOut(p, names); }),
            textStyle: styleRef(s.textStyleId, names),
          };
        });
      }
      var ts = styleRef(node.textStyleId, names);
      if (ts) o.textStyle = ts;
    }
    ["fillStyleId", "strokeStyleId", "effectStyleId", "gridStyleId"].forEach(function (k) {
      if (k in node) {
        var r = styleRef(node[k], names);
        if (r) o[k.replace("Id", "")] = r;
      }
    });
    if (node.boundVariables && Object.keys(node.boundVariables).length) {
      var bv = {};
      Object.keys(node.boundVariables).forEach(function (k) {
        var val = node.boundVariables[k];
        var toName = function (a) { return names.variableNames[a.id] || a.id; };
        bv[k] = Array.isArray(val) ? val.map(toName) : val && val.id ? toName(val) : val;
      });
      o.boundVariables = bv;
    }
    if (node.type === "INSTANCE") {
      var cp = {};
      Object.keys(node.componentProperties).forEach(function (k) { cp[k] = node.componentProperties[k].value; });
      if (Object.keys(cp).length) o.componentProperties = cp;
    }
    if (node.type === "COMPONENT" || node.type === "COMPONENT_SET") {
      o.key = node.key;
      if (node.description) o.description = node.description;
      if (node.type === "COMPONENT_SET" || !(node.parent && node.parent.type === "COMPONENT_SET")) {
        try { o.componentPropertyDefinitions = propDefsOut(node.componentPropertyDefinitions); } catch (e) {}
      }
    }
    if (node.explicitVariableModes && Object.keys(node.explicitVariableModes).length) o.explicitVariableModes = node.explicitVariableModes;
  }

  if ("children" in node) {
    if (depth > 0 && serializeBudget > 0) {
      o.children = [];
      for (var i = 0; i < node.children.length; i++) {
        if (serializeBudget <= 0) { o.truncated = true; break; }
        o.children.push(await serialize(node.children[i], depth - 1, detail));
      }
    } else {
      o.childCount = node.children.length;
    }
  }
  return o;
}

function propDefsOut(defs) {
  var out = {};
  Object.keys(defs).forEach(function (k) {
    var d = defs[k];
    out[k] = { type: d.type, default: d.defaultValue };
    if (d.variantOptions) out[k].options = d.variantOptions;
  });
  return out;
}

async function serializeRoot(node, depth, detail) {
  serializeBudget = 2500;
  var r = await serialize(node, depth, detail);
  if (serializeBudget <= 0) r._note = "Output truncated (node budget reached). Request smaller subtrees or lower depth.";
  return r;
}

function nodePath(node) {
  var parts = [];
  var p = node.parent;
  while (p && p.type !== "DOCUMENT") {
    parts.unshift(p.name);
    p = p.parent;
  }
  return parts.join(" / ");
}

async function toJsonSafe(value, depth) {
  depth = depth || 0;
  if (value === undefined || value === null) return value === undefined ? null : value;
  if (isMixed(value)) return "mixed";
  if (typeof value === "function") return undefined;
  if (value instanceof Uint8Array) return "<" + value.length + " bytes>";
  if (typeof value !== "object") return value;
  if (depth > 8) return "<max depth>";
  if (typeof value.id === "string" && typeof value.type === "string" && "removed" in value) {
    serializeBudget = 500;
    return serialize(value, 0, "full");
  }
  if (Array.isArray(value)) {
    var arr = [];
    for (var i = 0; i < Math.min(value.length, 2000); i++) arr.push(await toJsonSafe(value[i], depth + 1));
    return arr;
  }
  var out = {};
  for (var k in value) out[k] = await toJsonSafe(value[k], depth + 1);
  return out;
}

// ---------------------------------------------------------------- commands

function info() {
  var user = null;
  try { user = figma.currentUser ? figma.currentUser.name : null; } catch (e) {}
  return {
    fileName: figma.root.name,
    fileKey: figma.fileKey || null,
    pageName: figma.currentPage.name,
    user: user,
  };
}

async function selectAndZoom(nodes) {
  nodes = nodes.filter(function (n) { return n && n.type !== "PAGE" && n.type !== "DOCUMENT"; });
  if (!nodes.length) return;
  var page = nodes[0];
  while (page && page.type !== "PAGE") page = page.parent;
  if (page && page !== figma.currentPage) await figma.setCurrentPageAsync(page);
  figma.currentPage.selection = nodes.filter(function (n) {
    var p = n; while (p && p.type !== "PAGE") p = p.parent; return p === figma.currentPage;
  });
  figma.viewport.scrollAndZoomIntoView(nodes);
}

var commands = {
  get_status: async function () {
    var i = info();
    i.currentPage = { id: figma.currentPage.id, name: figma.currentPage.name };
    i.selection = figma.currentPage.selection.map(function (n) { return { id: n.id, name: n.name, type: n.type }; });
    i.pages = figma.root.children.map(function (p) { return { id: p.id, name: p.name }; });
    return i;
  },

  get_document: async function (p) {
    var page = p.pageId ? await getNode(p.pageId) : figma.currentPage;
    if (page.type !== "PAGE") throw new Error(p.pageId + " is not a page");
    await page.loadAsync();
    return {
      fileName: figma.root.name,
      currentPageId: figma.currentPage.id,
      pages: figma.root.children.map(function (pg) { return { id: pg.id, name: pg.name }; }),
      page: await serializeRoot(page, p.depth === undefined ? 1 : p.depth, "basic"),
    };
  },

  get_selection: async function (p) {
    var sel = figma.currentPage.selection;
    var out = [];
    serializeBudget = 2500;
    for (var i = 0; i < sel.length; i++) out.push(await serialize(sel[i], p.depth === undefined ? 1 : p.depth, p.detail || "full"));
    return { page: figma.currentPage.name, count: sel.length, nodes: out };
  },

  get_nodes: async function (p) {
    var out = [];
    serializeBudget = 2500;
    for (var i = 0; i < p.ids.length; i++) {
      try {
        var node = await getNode(p.ids[i]);
        if (node.type === "PAGE") await node.loadAsync();
        var s = await serialize(node, p.depth === undefined ? 2 : p.depth, p.detail || "full");
        if (node.type !== "PAGE") s.path = nodePath(node);
        out.push(s);
      } catch (e) {
        out.push({ id: p.ids[i], error: e.message });
      }
    }
    return serializeBudget <= 0 ? { nodes: out, _note: "Output truncated; request smaller subtrees." } : { nodes: out };
  },

  find_nodes: async function (p) {
    var scopes;
    if (p.scopeId === "ALL") {
      await figma.loadAllPagesAsync();
      scopes = figma.root.children.slice();
    } else if (p.scopeId) {
      var s = await getNode(p.scopeId);
      if (s.type === "PAGE") await s.loadAsync();
      scopes = [s];
    } else scopes = [figma.currentPage];

    var nameTest = null;
    if (p.name) {
      var m = /^\/(.*)\/([a-z]*)$/.exec(p.name);
      var re = m ? new RegExp(m[1], m[2]) : null;
      var lower = p.name.toLowerCase();
      nameTest = re ? function (n) { return re.test(n); } : function (n) { return n.toLowerCase().indexOf(lower) >= 0; };
    }
    var textLower = p.text ? p.text.toLowerCase() : null;
    var limit = p.limit || 100;
    var found = [];
    var total = 0;
    scopes.forEach(function (scope) {
      var candidates = p.types && p.types.length && "findAllWithCriteria" in scope
        ? scope.findAllWithCriteria({ types: p.types })
        : "findAll" in scope ? scope.findAll() : [];
      candidates.forEach(function (n) {
        if (nameTest && !nameTest(n.name)) return;
        if (p.types && p.types.length && p.types.indexOf(n.type) < 0) return;
        if (textLower && (n.type !== "TEXT" || n.characters.toLowerCase().indexOf(textLower) < 0)) return;
        total++;
        if (found.length < limit) found.push(n);
      });
    });
    var out = [];
    serializeBudget = 5000;
    for (var i = 0; i < found.length; i++) {
      var s = await serialize(found[i], 0, "basic");
      s.path = nodePath(found[i]);
      out.push(s);
    }
    return { total: total, returned: out.length, nodes: out };
  },

  get_design_system: async function (p) {
    var include = p.include || ["variables", "styles", "components"];
    var names = await getCache();
    var out = {};
    if (include.indexOf("variables") >= 0) {
      out.variableCollections = names.collections.map(function (c) {
        var modeName = {};
        c.modes.forEach(function (m) { modeName[m.modeId] = m.name; });
        return {
          id: c.id, name: c.name,
          modes: c.modes.map(function (m) { return { id: m.modeId, name: m.name }; }),
          variables: names.variables.filter(function (v) { return v.variableCollectionId === c.id; }).map(function (v) {
            var values = {};
            Object.keys(v.valuesByMode).forEach(function (mid) { values[modeName[mid] || mid] = valueOut(v.valuesByMode[mid], names); });
            var o = { id: v.id, name: v.name, type: v.resolvedType, values: values };
            if (v.description) o.description = v.description;
            return o;
          }),
        };
      });
    }
    if (include.indexOf("styles") >= 0) {
      out.styles = { paint: [], text: [], effect: [], grid: [] };
      names.styles.forEach(function (s) {
        if (s.type === "PAINT") out.styles.paint.push({ id: s.id, name: s.name, paints: s.paints.map(function (pp) { return paintOut(pp, names); }) });
        else if (s.type === "TEXT") out.styles.text.push({
          id: s.id, name: s.name, font: s.fontName.family + " " + s.fontName.style, fontSize: s.fontSize,
          lineHeight: s.lineHeight.unit === "AUTO" ? "AUTO" : s.lineHeight.value + (s.lineHeight.unit === "PERCENT" ? "%" : ""),
          letterSpacing: s.letterSpacing.value + (s.letterSpacing.unit === "PERCENT" ? "%" : ""), textCase: s.textCase,
        });
        else if (s.type === "EFFECT") out.styles.effect.push({ id: s.id, name: s.name, effects: s.effects.map(effectOut) });
        else if (s.type === "GRID") out.styles.grid.push({ id: s.id, name: s.name, layoutGrids: s.layoutGrids });
      });
    }
    if (include.indexOf("components") >= 0) {
      await figma.loadAllPagesAsync();
      var comps = figma.root.findAllWithCriteria({ types: ["COMPONENT", "COMPONENT_SET"] });
      out.components = comps
        .filter(function (c) { return !(c.type === "COMPONENT" && c.parent && c.parent.type === "COMPONENT_SET"); })
        .slice(0, 500)
        .map(function (c) {
          var o = { id: c.id, name: c.name, type: c.type, key: c.key, path: nodePath(c) };
          if (c.description) o.description = c.description;
          try { o.properties = propDefsOut(c.componentPropertyDefinitions); } catch (e) {}
          if (c.type === "COMPONENT_SET") o.variantCount = c.children.length;
          return o;
        });
    }
    if (include.indexOf("libraries") >= 0) {
      try {
        var libs = await figma.teamLibrary.getAvailableLibraryVariableCollectionsAsync();
        out.libraryVariableCollections = [];
        for (var i = 0; i < libs.length && i < 30; i++) {
          var vars = await figma.teamLibrary.getVariablesInLibraryCollectionAsync(libs[i].key);
          out.libraryVariableCollections.push({
            key: libs[i].key, name: libs[i].name, library: libs[i].libraryName,
            variables: vars.map(function (v) { return { key: v.key, name: v.name, type: v.resolvedType }; }),
          });
        }
      } catch (e) {
        out.libraryVariableCollections = { error: e.message };
      }
    }
    return out;
  },

  export_node: async function (p) {
    var node = await getNode(p.id);
    if (!("exportAsync" in node)) throw new Error(node.type + " cannot be exported");
    var format = p.format || "PNG";
    var scale = p.scale || 1;
    if (p.maxDimension && "width" in node) {
      scale = Math.min(2, p.maxDimension / Math.max(node.width, node.height, 1));
    }
    var settings = format === "SVG" || format === "PDF"
      ? { format: format }
      : { format: format, constraint: { type: "SCALE", value: scale } };
    var bytes = await node.exportAsync(settings);
    return {
      name: node.name,
      base64: figma.base64Encode(bytes),
      width: Math.round(node.width * scale),
      height: Math.round(node.height * scale),
      scale: round(scale),
    };
  },

  create_nodes: async function (p) {
    var parent = p.parentId ? await getNode(p.parentId) : figma.currentPage;
    var results = [];
    var created = [];
    for (var i = 0; i < p.nodes.length; i++) {
      try {
        var r = await createTree(p.nodes[i], parent);
        results.push(r);
        created.push(await figma.getNodeByIdAsync(r.id));
      } catch (e) {
        results.push({ error: e.message, spec: p.nodes[i].ref || p.nodes[i].type });
      }
    }
    figma.commitUndo();
    if (p.select !== false) await selectAndZoom(created);
    return { created: results };
  },

  update_nodes: async function (p) {
    var results = [];
    for (var i = 0; i < p.updates.length; i++) {
      var u = p.updates[i];
      try {
        var node = await getNode(u.id);
        var warnings = await applyProps(node, u.props);
        var r = { id: node.id, name: node.name, ok: warnings.length === 0 };
        if (warnings.length) r.warnings = warnings;
        results.push(r);
      } catch (e) {
        results.push({ id: u.id, error: e.message });
      }
    }
    figma.commitUndo();
    return { results: results };
  },

  delete_nodes: async function (p) {
    var deleted = [];
    var errors = [];
    for (var i = 0; i < p.ids.length; i++) {
      try {
        var n = await getNode(p.ids[i]);
        n.remove();
        deleted.push(p.ids[i]);
      } catch (e) {
        errors.push({ id: p.ids[i], error: e.message });
      }
    }
    figma.commitUndo();
    return { deleted: deleted, errors: errors };
  },

  clone_nodes: async function (p) {
    var parent = p.parentId ? await getNode(p.parentId) : null;
    var out = [];
    for (var i = 0; i < p.ids.length; i++) {
      var src = await getNode(p.ids[i]);
      var c = src.clone();
      if (parent) parent.appendChild(c);
      var warnings = await applyProps(c, p.props);
      out.push({ sourceId: src.id, id: c.id, name: c.name, warnings: warnings.length ? warnings : undefined });
    }
    figma.commitUndo();
    return { clones: out };
  },

  group_nodes: async function (p) {
    var nodes = [];
    for (var i = 0; i < p.ids.length; i++) nodes.push(await getNode(p.ids[i]));
    var parent = nodes[0].parent;
    var results = [];
    if (p.action === "group") results = [figma.group(nodes, parent)];
    else if (p.action === "ungroup") nodes.forEach(function (n) { results = results.concat(figma.ungroup(n)); });
    else if (p.action === "flatten") results = [figma.flatten(nodes, parent)];
    else if (p.action === "create_component") results = nodes.map(function (n) { return figma.createComponentFromNode(n); });
    else if (p.action === "combine_as_variants") results = [figma.combineAsVariants(nodes, parent)];
    else if (p.action === "wrap_in_frame") {
      var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      nodes.forEach(function (n) {
        minX = Math.min(minX, n.x); minY = Math.min(minY, n.y);
        maxX = Math.max(maxX, n.x + n.width); maxY = Math.max(maxY, n.y + n.height);
      });
      var frame = figma.createFrame();
      frame.fills = [];
      parent.insertChild(parent.children.indexOf(nodes[0]), frame);
      frame.x = minX; frame.y = minY;
      frame.resize(Math.max(1, maxX - minX), Math.max(1, maxY - minY));
      nodes.forEach(function (n) { n.x = n.x - minX; n.y = n.y - minY; frame.appendChild(n); });
      results = [frame];
    } else throw new Error("Unknown action " + p.action);

    var out = [];
    for (var j = 0; j < results.length; j++) {
      var w = p.props ? await applyProps(results[j], p.props) : [];
      out.push({ id: results[j].id, name: results[j].name, type: results[j].type, warnings: w.length ? w : undefined });
    }
    figma.commitUndo();
    return { result: out };
  },

  import_image: async function (p) {
    var node;
    if (p.svg) {
      node = figma.createNodeFromSvg(p.svg);
      var svgParent = p.parentId ? await getNode(p.parentId) : p.nodeId ? await getNode(p.nodeId) : figma.currentPage;
      svgParent.appendChild(node);
      var w0 = await applyProps(node, p.props);
      figma.commitUndo();
      await selectAndZoom([node]);
      return { id: node.id, name: node.name, type: node.type, warnings: w0.length ? w0 : undefined };
    }
    var image = figma.createImage(figma.base64Decode(p.base64));
    var fill = { type: "IMAGE", imageHash: image.hash, scaleMode: p.scaleMode || "FILL" };
    if (p.nodeId) {
      node = await getNode(p.nodeId);
      if (!("fills" in node)) throw new Error(node.type + " has no fills");
      node.fills = [fill];
      figma.commitUndo();
      return { id: node.id, imageHash: image.hash };
    }
    var size = await image.getSizeAsync();
    node = figma.createRectangle();
    node.name = "Image";
    var parent = p.parentId ? await getNode(p.parentId) : figma.currentPage;
    parent.appendChild(node);
    var props = Object.assign({}, p.props || {});
    var w = props.width, h = props.height;
    if (w && !h) h = (w * size.height) / size.width;
    if (h && !w) w = (h * size.width) / size.height;
    node.resize(w || size.width, h || size.height);
    delete props.width; delete props.height;
    node.fills = [fill];
    var warnings = await applyProps(node, props);
    figma.commitUndo();
    await selectAndZoom([node]);
    return { id: node.id, imageHash: image.hash, width: node.width, height: node.height, originalSize: size, warnings: warnings.length ? warnings : undefined };
  },

  manage_variables: async function (p) {
    var a = p.action;
    var q = p.params || {};
    function modeIdFor(col, key) {
      var m = col.modes.find(function (mm) { return mm.modeId === key || mm.name === key; });
      if (!m) throw new Error('Mode "' + key + '" not in collection ' + col.name + ". Modes: " + col.modes.map(function (mm) { return mm.name; }).join(", "));
      return m.modeId;
    }
    async function convert(value, type) {
      if (value && typeof value === "object" && value.alias) return figma.variables.createVariableAlias(await resolveVariable(value.alias));
      if (type === "COLOR") return toRgba(value);
      return value;
    }
    async function setValues(v, values) {
      var col = await figma.variables.getVariableCollectionByIdAsync(v.variableCollectionId);
      if (values === undefined) return;
      if (values === null || typeof values !== "object" || Array.isArray(values) || "r" in values || "alias" in values) {
        values = { [col.modes[0].modeId]: values };
      }
      for (var k in values) v.setValueForMode(modeIdFor(col, k), await convert(values[k], v.resolvedType));
    }

    if (a === "create_collection") {
      var col = figma.variables.createVariableCollection(q.name);
      var modes = q.modes || [];
      if (modes.length) col.renameMode(col.modes[0].modeId, modes[0]);
      for (var i = 1; i < modes.length; i++) col.addMode(modes[i]);
      resetCache();
      return { id: col.id, name: col.name, modes: col.modes };
    }
    if (a === "add_mode") {
      var c2 = await resolveCollection(q.collectionId);
      var mid = c2.addMode(q.name);
      return { collectionId: c2.id, modeId: mid, modes: c2.modes };
    }
    if (a === "create_variable") {
      var c3 = await resolveCollection(q.collectionId);
      var v = figma.variables.createVariable(q.name, c3, q.type || q.resolvedType || "COLOR");
      if (q.description) v.description = q.description;
      if (q.scopes) v.scopes = q.scopes;
      await setValues(v, q.values !== undefined ? q.values : q.value);
      resetCache();
      return { id: v.id, name: v.name, type: v.resolvedType };
    }
    if (a === "set_values") {
      var v2 = await resolveVariable(q.variableId);
      await setValues(v2, q.values !== undefined ? q.values : q.value);
      return { id: v2.id, ok: true };
    }
    if (a === "rename") {
      var v3 = await resolveVariable(q.variableId);
      v3.name = q.name;
      resetCache();
      return { id: v3.id, name: v3.name };
    }
    if (a === "delete") {
      var v4 = await resolveVariable(q.variableId);
      v4.remove();
      resetCache();
      return { deleted: q.variableId };
    }
    if (a === "delete_collection") {
      var c4 = await resolveCollection(q.collectionId);
      c4.remove();
      resetCache();
      return { deleted: q.collectionId };
    }
    if (a === "bind") {
      var node = await getNode(q.nodeId);
      var v5 = await resolveVariable(q.variableId);
      await bindVariable(node, q.field, v5, q.paintIndex);
      figma.commitUndo();
      return { nodeId: node.id, field: q.field, variable: v5.name };
    }
    if (a === "set_mode") {
      var n2 = await getNode(q.nodeId);
      var c5 = await resolveCollection(q.collectionId);
      n2.setExplicitVariableModeForCollection(c5, modeIdFor(c5, q.modeId || q.modeName));
      return { nodeId: n2.id, collection: c5.name, ok: true };
    }
    if (a === "import") {
      var v6 = await figma.variables.importVariableByKeyAsync(q.key);
      resetCache();
      return { id: v6.id, name: v6.name, type: v6.resolvedType };
    }
    throw new Error("Unknown action " + a);
  },

  manage_styles: async function (p) {
    var a = p.action;
    var q = p.params || {};
    async function fill(style, props) {
      props = props || {};
      if (style.type === "PAINT" && props.paints) style.paints = await toPaints(props.paints);
      if (style.type === "EFFECT" && props.effects) style.effects = props.effects.map(toEffect);
      if (style.type === "GRID" && props.layoutGrids) {
        style.layoutGrids = props.layoutGrids.map(function (g) {
          var gg = Object.assign({}, g);
          if (gg.color) gg.color = toRgba(gg.color);
          return gg;
        });
      }
      if (style.type === "TEXT") {
        if (props.fontFamily || props.fontStyle || props.fontWeight) {
          style.fontName = await loadFont(props.fontFamily || style.fontName.family, props.fontStyle || props.fontWeight || style.fontName.style);
        } else {
          await figma.loadFontAsync(style.fontName);
        }
        if (props.fontSize !== undefined) style.fontSize = props.fontSize;
        if (props.lineHeight !== undefined) style.lineHeight = parseLineHeight(props.lineHeight);
        if (props.letterSpacing !== undefined) style.letterSpacing = parseLetterSpacing(props.letterSpacing);
        ["textCase", "textDecoration", "paragraphSpacing", "paragraphIndent"].forEach(function (k) {
          if (props[k] !== undefined) style[k] = props[k];
        });
      }
      if (props.description !== undefined) style.description = props.description;
    }

    if (a === "create") {
      var t = (q.styleType || "PAINT").toUpperCase();
      var s = t === "PAINT" ? figma.createPaintStyle() : t === "TEXT" ? figma.createTextStyle() : t === "EFFECT" ? figma.createEffectStyle() : t === "GRID" ? figma.createGridStyle() : null;
      if (!s) throw new Error("Unknown styleType " + t);
      s.name = q.name;
      await fill(s, q.props);
      resetCache();
      return { id: s.id, name: s.name, type: s.type };
    }
    if (a === "update") {
      var s2 = await resolveStyle(q.styleId);
      if (q.name) s2.name = q.name;
      await fill(s2, q.props);
      resetCache();
      return { id: s2.id, name: s2.name };
    }
    if (a === "delete") {
      var s3 = await resolveStyle(q.styleId);
      s3.remove();
      resetCache();
      return { deleted: q.styleId };
    }
    if (a === "apply") {
      var st = await resolveStyle(q.styleId);
      var ids = q.nodeIds || (q.nodeId ? [q.nodeId] : []);
      var out = [];
      for (var i = 0; i < ids.length; i++) {
        try {
          var n = await getNode(ids[i]);
          if (st.type === "PAINT") {
            if (q.field === "strokes") await n.setStrokeStyleIdAsync(st.id);
            else await n.setFillStyleIdAsync(st.id);
          } else if (st.type === "TEXT") {
            await loadFontsFor(n);
            await figma.loadFontAsync(st.fontName);
            await n.setTextStyleIdAsync(st.id);
          } else if (st.type === "EFFECT") await n.setEffectStyleIdAsync(st.id);
          else if (st.type === "GRID") await n.setGridStyleIdAsync(st.id);
          out.push({ id: n.id, ok: true });
        } catch (e) {
          out.push({ id: ids[i], error: e.message });
        }
      }
      figma.commitUndo();
      return { style: st.name, results: out };
    }
    if (a === "import") {
      var s4 = await figma.importStyleByKeyAsync(q.key);
      resetCache();
      return { id: s4.id, name: s4.name, type: s4.type };
    }
    throw new Error("Unknown action " + a);
  },

  navigate: async function (p) {
    if (p.pageId) {
      var page = await getNode(p.pageId);
      await figma.setCurrentPageAsync(page);
    }
    var ids = p.selectIds || p.zoomToIds || [];
    if (ids.length) {
      var nodes = [];
      for (var i = 0; i < ids.length; i++) nodes.push(await getNode(ids[i]));
      if (p.selectIds) await selectAndZoom(nodes);
      else figma.viewport.scrollAndZoomIntoView(nodes);
    }
    return { currentPage: figma.currentPage.name, selection: figma.currentPage.selection.map(function (n) { return n.id; }) };
  },

  execute: async function (p) {
    var AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    var logs = [];
    var log = function () {
      logs.push(Array.prototype.slice.call(arguments).map(function (a) {
        return typeof a === "string" ? a : JSON.stringify(a);
      }).join(" "));
    };
    var fn = new AsyncFunction("figma", "h", "log", p.code);
    var result = await fn(figma, helpers, log);
    figma.commitUndo();
    var out = { result: await toJsonSafe(result) };
    if (logs.length) out.logs = logs;
    return out;
  },
};

var helpers = {
  applyProps: applyProps,
  createTree: createTree,
  serialize: function (node, depth, detail) { serializeBudget = 2500; return serialize(node, depth || 0, detail || "full"); },
  toPaint: toPaint,
  toPaints: toPaints,
  toEffect: toEffect,
  hexToRgb: hexToRgb,
  rgbToHex: rgbToHex,
  loadFont: loadFont,
  loadFontsFor: loadFontsFor,
  getNode: getNode,
  resolveVariable: resolveVariable,
  resolveStyle: resolveStyle,
  bindVariable: bindVariable,
};

// ---------------------------------------------------------------- wiring

figma.ui.onmessage = async function (msg) {
  if (!msg || msg.type !== "command") return;
  var handler = commands[msg.command];
  try {
    if (!handler) throw new Error("Unknown command: " + msg.command);
    resetCache();
    var result = await handler(msg.params || {});
    figma.ui.postMessage({ type: "response", id: msg.id, result: result });
  } catch (e) {
    figma.ui.postMessage({ type: "response", id: msg.id, error: (e && e.message) || String(e) });
  }
};

function sendInfo() {
  figma.ui.postMessage({ type: "info", info: info() });
}

figma.on("currentpagechange", sendInfo);
sendInfo();
