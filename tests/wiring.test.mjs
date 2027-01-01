import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (rel) => readFileSync(join(root, rel), "utf8");

const html = read("index.html");
const js = read("assets/app.js");
const css = read("assets/styles.css");
const readme = read("README.md");
const architecture = read("docs/ARCHITECTURE.md");
const ci = read(".github/workflows/ci.yml");

const valuesFor = (source, attr) =>
  Array.from(source.matchAll(new RegExp(`data-${attr}="([^"]+)"`, "g")), (m) => m[1]);

test("required files exist", () => {
  const required = [
    "index.html",
    "favicon.svg",
    "LICENSE",
    "robots.txt",
    "sitemap.xml",
    "README.md",
    "docs/ARCHITECTURE.md",
    "docs/DRONE_SYSTEM.md",
    "docs/UPGRADES.md",
    "package.json",
    "assets/app.js",
    "assets/drone-system.js",
    "assets/styles.css",
    "assets/vendor/three.min.js",
    "assets/vendor/GLTFLoader.js",
    "assets/models/folding-camera-drone.glb",
    "THIRD_PARTY_NOTICES.md",
    "assets/fonts/fonts.css",
    "scripts/serve.mjs",
    ".github/workflows/ci.yml"
  ];
  for (const file of required) {
    assert.ok(existsSync(join(root, file)), `missing ${file}`);
  }
});

test("no external runtime scripts or stylesheets", () => {
  // Metadata URLs (canonical / og:image) are fine; only fetches are not.
  const remoteScript = /<script[^>]*src="https?:\/\//i;
  const remoteStyle = /<link[^>]*rel="stylesheet"[^>]*href="https?:\/\//i;
  assert.equal(remoteScript.test(html), false, "index.html loads a remote script");
  assert.equal(remoteStyle.test(html), false, "index.html loads a remote stylesheet");
  assert.equal(/https?:\/\/[^"'\s]+\.js/.test(js), false, "app.js references a remote script");
  assert.equal(/@import\s+url\(https?:/i.test(css), false, "styles.css imports a remote stylesheet");
});

test("UX pass: simple view, tooltips, touch lock and honest privacy copy", () => {
  for (const id of [
    "ops-advanced", "ops-lowpower", "canvas-lock", "canvas-unlock",
    "sim-live-summary", "run-param", "ai-key-warning"
  ]) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.match(css, /body:not\(\.is-advanced\) \.arch-strip/);
  assert.match(css, /\.canvas-lock/);
  assert.match(css, /\.ai-key-warning/);
  assert.match(css, /\.arch-term/);
  assert.match(js, /function setAdvanced\(/);
  assert.match(js, /function setLowPower\(/);
  assert.match(js, /setupCanvasLock/);
  assert.match(js, /updateLiveSummary/);
  assert.match(html, /Copy run link/);
  assert.match(html, /Security/);
  assert.match(js, /sessionStorage/);
});
test("AI assistant console is wired to the live fleet", () => {
  for (const id of [
    "ai-console", "ai-console-tag", "ai-order-form", "ai-order", "ai-order-send",
    "ai-order-reply", "ai-chat", "ai-chat-new", "ai-settings", "ai-provider",
    "ai-key", "ai-model", "ai-endpoint", "ai-save", "ai-test", "ai-clear",
    "ai-settings-status"
  ]) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.match(html, /AI ASSISTANT/);
  for (const provider of ["local", "openai", "openrouter", "groq", "gemini", "ollama", "custom"]) {
    assert.match(html, new RegExp(`<option value="${provider}">`), `missing ${provider} provider`);
  }
  assert.match(js, /function runAssistantTurn/);
  assert.match(js, /function sendAssistantMessage/);
  assert.match(js, /function dispatchParsedOrder/);
  assert.match(js, /function parseAssistantPayload/);
  assert.match(js, /function buildAiSystemPrompt/);
  assert.match(js, /Live simulation snapshot/);
  assert.match(js, /droneSystem\.dispatchTo/);
  assert.match(js, /AI assistant/);
  assert.match(css, /\.ai-msg\.assistant/);
  assert.match(css, /\.ai-chat\s*\{/);
});

test("every #id selector used by app.js exists in index.html", () => {
  const ids = new Set(Array.from(js.matchAll(/\$\("#([A-Za-z0-9_-]+)"\)/g), (m) => m[1]));
  assert.ok(ids.size > 20, "expected the app to reference many DOM ids");
  for (const id of ids) {
    assert.ok(html.includes(`id="${id}"`), `#${id} is referenced in JS but missing from HTML`);
  }
});

test("data-action hooks are handled by runAction", () => {
  const actions = new Set(valuesFor(html, "action"));
  assert.ok(actions.size >= 8);
  for (const action of actions) {
    assert.ok(js.includes(`case "${action}":`), `data-action="${action}" has no handler`);
  }
});

test("data-scenario hooks exist in SCENARIOS", () => {
  const scenarios = new Set(valuesFor(html, "scenario"));
  assert.deepEqual([...scenarios].sort(), ["blackout", "drone", "main", "mesh"]);
  for (const scenario of scenarios) {
    assert.ok(
      new RegExp(`id:\\s*"${scenario}"`).test(js),
      `data-scenario="${scenario}" is not defined in SCENARIOS`
    );
  }
});

test("data-camera hooks exist in CAM_PRESETS", () => {
  const cameras = new Set(valuesFor(html, "camera"));
  assert.deepEqual([...cameras].sort(), ["front", "orbit", "overview", "top"]);
  for (const camera of cameras) {
    assert.ok(
      new RegExp(`\\b${camera}:\\s*\\{ yaw`).test(js),
      `data-camera="${camera}" is not defined in CAM_PRESETS`
    );
  }
});

test("data-layer hooks exist in state.layers", () => {
  // Only the map-layer checkboxes use data-layer as a state key; the
  // architecture tabs reuse the attribute for numeric panel ids.
  const layers = new Set(
    Array.from(html.matchAll(/<input[^>]*data-layer="([^"]+)"/g), (m) => m[1])
  );
  assert.equal(layers.size, 7);
  for (const layer of layers) {
    assert.ok(
      new RegExp(`\\b${layer}:\\s*(?:true|false)`).test(js),
      `data-layer="${layer}" is not defined in state.layers`
    );
  }
});

test("speed presets include the v2 slow-motion option", () => {
  const speeds = valuesFor(html, "speed").map(Number);
  assert.deepEqual(speeds, [0.5, 1, 2, 4]);
  assert.ok(speeds.every((n) => Number.isFinite(n) && n > 0));
});

test("v2 UI, logic and styles are all present", () => {
  for (const id of ["run-snapshot", "sim-step", "sim-focus", "metrics-chart"]) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  }
  for (const fn of [
    "exportSnapshot",
    "stepSimulation",
    "toggleFocus",
    "sampleTelemetry",
    "drawTelemetryChart"
  ]) {
    assert.ok(new RegExp(`function ${fn}\\(`).test(js), `missing ${fn}()`);
  }
  assert.ok(css.includes(".metrics-chart"), "missing chart styles");
  assert.ok(css.includes("body.focus-mode"), "missing focus-mode styles");
});

test("v6.22 full-screen simulator is wired", () => {
  for (const id of ["sim-fullscreen", "i-expand", "i-collapse"]) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  }
  for (const fn of ["toggleSimFullscreen", "syncSimFullscreen", "simFullscreenElement"]) {
    assert.ok(new RegExp(`function ${fn}\\(`).test(js), `missing ${fn}()`);
  }
  assert.match(js, /requestFullscreen/);
  assert.match(js, /fullscreenchange/);
  assert.match(js, /e\.shiftKey/);
  assert.ok(css.includes("#sim-fullscreen[aria-pressed=\"true\"]"), "missing fullscreen button state styles");
  assert.ok(css.includes("#ops:fullscreen"), "missing fullscreen backdrop styles");
  assert.ok(css.includes("body.sim-fullscreen #ops"), "missing fullscreen layout styles");
  assert.match(js, /enterSimWindowFullscreen/, "missing window-filling fullscreen fallback");
  assert.ok(html.includes("<kbd>Shift</kbd>+<kbd>F</kbd> full screen"), "shortcut legend missing full screen");
  assert.ok(readme.includes("Shift+F"), "README missing full-screen shortcut");
});

test("v6.23 map labels and smooth-motion polish are wired", () => {
  assert.equal((html.match(/class="obs-sub"/g) || []).length, 4, "map observation sub-labels must be SVG <text> elements");
  assert.equal(/<small\s+x=/.test(html), false, "no <small> elements inside the map SVG");
  assert.ok(html.includes('class="nav-indicator"'), "missing sliding nav indicator");
  assert.match(js, /placeIndicator/);
  assert.match(js, /nav-indicator/);
  assert.match(css, /\.nav-indicator\s*\{/);
  assert.equal(/\.primary-nav a::after/.test(css), false, "old per-link underline should be replaced by the indicator");
  assert.match(css, /--ease-out:/);
  assert.match(css, /\.mobile-nav\.is-open/);
  assert.match(css, /\.observation text\.obs-sub/);
  assert.match(js, /\.map-art \.packet/);
  assert.ok(css.includes(".map-art .packet { display: none; }"), "reduced motion should hide map packet markers");
  assert.equal(/html\.js-anim \.reveal\s*\{[^}]*will-change/s.test(css), false, "reveal blocks must not keep permanent will-change");
});

test("v6.24 redesign, live 3D drone and storm lighting are wired", () => {
  for (const id of ["hero-visual", "hero-drone-canvas", "ops-canvas-3d"]) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.ok(html.includes('src="assets/vendor/GLTFLoader.js"'), "index.html does not load the local GLTFLoader");
  assert.ok(html.indexOf("assets/vendor/GLTFLoader.js") < html.indexOf("assets/app.js"), "GLTFLoader must load before app.js");
  assert.ok(html.includes("hero-bolt"), "missing hero lightning bolts");
  assert.ok(html.includes("hero-horizon"), "missing hero horizon");
  assert.ok(html.includes("v6.24.2"), "version strings were not bumped to v6.24.2");
  assert.equal(/v6\.24\.[01]/.test(html), false, "stale v6.24.0/v6.24.1 version string left in index.html");
  for (const token of [
    "DRONE_MODEL_URL", "assets/models/folding-camera-drone.glb", "loadDroneTemplate",
    "buildDroneAsset", "dressDroneMaterials", "attachDroneModel", "initHeroDrone",
    "renderHeroDrone", "droneTemplate", "nextBolt", "attachFallback",
    "shapeLightningBolt", "boltLine"
  ]) {
    assert.ok(js.includes(token), `app.js missing v6.24 token ${token}`);
  }
  assert.ok(js.includes("T.droneTemplate") && js.includes("sharedGeo"), "map rebuild must not dispose template geometries");
  for (const token of [
    ".hero-drone-canvas", ".hero-horizon", ".hero-bolt", ".hero-callout",
    ".section-head::before", "counter(sec, decimal-leading-zero)",
    "scrollbar-width: none", "body.sim-fullscreen #ops .ops-left", ".ops-shell",
    "body.sim-fullscreen .site-header", "prefers-reduced-motion"
  ]) {
    assert.ok(css.includes(token), `styles.css missing v6.24 token ${token}`);
  }
  const notices = read("THIRD_PARTY_NOTICES.md");
  for (const phrase of ["GLTFLoader", "Folding Camera Drone", "CC BY 4.0"]) {
    assert.ok(notices.includes(phrase), `THIRD_PARTY_NOTICES.md missing: ${phrase}`);
  }
  const upgrades = read("docs/UPGRADES.md");
  for (const phrase of ["v6.24.0", "Folding Camera Drone", "storm lightning"]) {
    assert.ok(upgrades.includes(phrase), `UPGRADES.md missing: ${phrase}`);
  }
  assert.ok(ci.includes("assets/vendor/GLTFLoader.js"), "CI required-file list missing GLTFLoader");
  assert.ok(ci.includes("assets/models/folding-camera-drone.glb"), "CI required-file list missing drone model");
  assert.match(readme, /folding-camera-drone\.glb/);
  assert.match(readme, /v6\.24|Live 3D drone|Mission-dossier redesign/);
});

test("v6.24.2 header capsule fits every viewport", () => {
  assert.match(css, /\.version-pill \{\s*display: none;/);
  assert.match(css, /@media \(max-width: 1260px\)\s*\{\s*\.primary-nav \{ display: none; \}/);
  assert.match(css, /\.site-header \.header-inner \{[^}]*gap: 12px;[^}]*padding: 0 18px 0 14px;/);
  assert.match(css, /\.primary-nav a \{\s*padding: 7px 10px;/);
  const upgrades = read("docs/UPGRADES.md");
  assert.ok(upgrades.includes("v6.24.2"), "UPGRADES.md missing v6.24.2 entry");
  assert.ok(read("package.json").includes('"version": "6.24.2"'), "package.json version not bumped");
});

test("v4 distributed architecture hooks are present", () => {
  for (const id of [
    "arch-status", "arch-levels", "arch-authority", "arch-heartbeats",
    "arch-lease", "arch-guard", "arch-channels", "arch-safety",
    "arch-trust", "arch-audit"
  ]) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  }
  assert.ok(html.includes('data-action="isolate"'), "missing isolate action");
  assert.ok(js.includes('case "isolate":'), "isolate action has no handler");
  assert.ok(css.includes(".arch-strip"), "missing architecture strip styles");
  for (const token of [
    "AI_LEVELS", "COMM_CHANNELS", "PERF_TARGETS", "auditEvent",
    "splitBrainRisk", "quorum", "epoch", "dataType", "expiresAt"
  ]) {
    assert.ok(js.includes(token), `app.js missing ${token}`);
  }
  for (const phrase of ["Heartbeats", "Leader leases", "Three communication channels", "Zero-trust security", "Privacy by design", "Measurable prototype targets"]) {
    assert.ok(architecture.includes(phrase), `ARCHITECTURE.md missing: ${phrase}`);
  }
});

test("v5 physical world and mission hooks are present", () => {
  for (const token of [
    "const WORLD =", "AUTONOMY_MODES", "missionPlanFor", "assignMissions",
    "updateAutonomy", "lineOfSightBlocked", "radioLineBlocked", "queueObservation", "pendingObservations",
    "obstacleState", "sensorFov", "cruiseSpeed", "windDrift", "warehouse", "apartment"
  ]) {
    assert.ok(js.includes(token), `app.js missing v5 token ${token}`);
  }
  for (const phrase of [
    "1a. Physical world and mission execution",
    "store-and-forward",
    "return-to-nearest-post",
    "78×78"
  ]) {
    assert.ok(architecture.includes(phrase), `ARCHITECTURE.md missing: ${phrase}`);
  }
  const upgrades = read("docs/UPGRADES.md");
  for (const phrase of ["v5 — doubled world", "One world descriptor", "Mission routes instead of circles", "5.0.0"]) {
    assert.ok(upgrades.includes(phrase), `UPGRADES.md missing: ${phrase}`);
  }
  assert.ok(readme.includes("Mission-driven fleet"), "README is missing mission fleet summary");
});

test("reusable drone system is loaded and drives the simulator", () => {
  assert.ok(html.includes('src="assets/drone-system.js"'), "index.html does not load drone-system.js");
  assert.ok(js.includes("NexusDroneSystem"), "app.js does not reference the drone system");
  assert.ok(js.includes("droneSystem.updateAutonomy"), "app.js does not delegate autonomy");
  assert.ok(js.includes("droneSystem.updateMapFeatures"), "app.js does not delegate observations");
  const droneJs = read("assets/drone-system.js");
  for (const token of [
    "class DroneSystem", "createDroneSystem", "missionPlanFor", "enqueueTask",
    "updateAutonomy", "updateMapFeatures", "radioLineBlocked", "buildFleetSummary",
    "6.0.0"
  ]) {
    assert.ok(droneJs.includes(token), `drone-system.js missing token ${token}`);
  }
});

test("render loop idles off screen and respects reduced motion", () => {
  assert.ok(js.includes("function setupStageVisibility"), "missing off-screen render gate");
  assert.ok(js.includes("stageOnScreen"), "missing stage visibility state");
  assert.ok(
    /if \(state\.stageOnScreen\) \{\r?\n\s+updateCamera\(dt\);\r?\n\s+render\(/.test(js),
    "frame() does not gate camera and rendering on stage visibility"
  );
  assert.ok(
    /const auto = !!preset\.auto && !reducedMotion/.test(js),
    "auto-orbit ignores the reduced-motion preference"
  );
  assert.ok(html.includes('class="skip-link"'), "missing keyboard skip link");
  assert.ok(css.includes(".skip-link"), "missing skip-link styles");
});

test("scene models are instanced 3D geometry, not flat cards", () => {
  for (const token of [
    "makeConiferGeometry", "makeBroadleafGeometry", "mergeGeometryParts",
    "shadowBlob: makeAOTexture()", "collectWindows", "strobeMat"
  ]) {
    assert.ok(js.includes(token), `app.js missing scene detail: ${token}`);
  }
  assert.ok(js.includes("new THREE.InstancedMesh(unitBox"), "building windows are not instanced");
  assert.ok(js.includes("flatShading: true"), "foliage is not flat-shaded 3D geometry");
});

test("dressed industrial and urban blocks use instanced street props", () => {
  for (const token of [
    "addIndustrialYard", "addUrbanFrontage", "addSidewalk", "addParkingLot",
    "propBoxBatches", "propCylBatches", "flushProps", "areaClear", "nearRoad"
  ]) {
    assert.ok(js.includes(token), `app.js missing street detail: ${token}`);
  }
  assert.ok(
    js.includes("new THREE.InstancedMesh(unitBox, mat, list.length)"),
    "street furniture is not instanced"
  );
  assert.ok(
    js.includes("new THREE.InstancedMesh(unitCyl, mat, list.length)"),
    "round street props are not instanced"
  );
});

test("docs and CI describe the v2 workflow", () => {
  for (const phrase of ["Focus mode", "Telemetry history", "PNG", "Comms blackout", "npm test"]) {
    assert.ok(readme.includes(phrase), `README is missing: ${phrase}`);
  }
  assert.ok(ci.includes("npm test"), "CI does not run npm test");
  assert.ok(ci.includes("npm run check"), "CI does not run npm run check");
});

test("CI smoke tokens still exist", () => {
  for (const token of [
    "ops-canvas-3d",
    "map-options",
    "situation-options",
    "feature-chips",
    "assets/vendor/three.min.js",
    "assets/app.js"
  ]) {
    assert.ok(html.includes(token), `HTML missing smoke token ${token}`);
  }
  for (const token of ["SITUATIONS", "MAPS", "wind", "rain", "compass", "threeAvailable"]) {
    assert.ok(js.includes(token), `JS missing smoke token ${token}`);
  }
});

test("compare mode UI and logic are wired", () => {
  for (const id of ["run-compare", "compare-block", "compare-meta", "compare-body", "compare-note", "compare-report"]) {
    assert.ok(html.includes(`id="${id}"`), `missing #${id}`);
  }
  for (const fn of ["runComparison", "renderCompare", "compareRows", "exportCompareReport", "captureCompareMetrics", "replayRunTo"]) {
    assert.ok(new RegExp(`function ${fn}\\(`).test(js), `missing ${fn}()`);
  }
  assert.match(js, /el\.runCompare\)\s*el\.runCompare\.addEventListener\("click"/);
  assert.match(js, /el\.compareReport\)\s*el\.compareReport\.addEventListener\("click",\s*exportCompareReport\)/);
  assert.match(js, /state\.selfHealing/);
  assert.match(js, /deliveredObservations/);
  assert.match(js, /deliveryDelaySum/);
  assert.match(js, /firstDetectionAt/);
  assert.match(js, /Baseline disables mesh rerouting and coordinator failover/);
  assert.match(js, /not yet delivered/i);
  assert.match(js, /Average delivery delay/);
  assert.match(css, /\.compare-block/);
  assert.match(css, /\.compare-table/);
  assert.match(css, /\.compare-better/);
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.scripts.test, "node --test tests/*.test.mjs");
});
