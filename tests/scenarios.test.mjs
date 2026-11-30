import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import vm from "node:vm";

const root = fileURLToPath(new URL("..", import.meta.url));
let source = readFileSync(join(root, "assets/app.js"), "utf8");
const droneSystemSource = readFileSync(join(root, "assets/drone-system.js"), "utf8");

/* Same sandbox trick as simulation.test.mjs: replace the boot call with an
   export of the private helpers, then boot the app by hand. The scenario
   faults, the fixed step and the criteria are the production ones. */
const exportLine = `
  globalThis.__NEXUS_TEST__ = {
    state, SCENARIOS, SCENARIO_CHECKS, SCENARIO_CHECKPOINT, CFG, WORLD,
    setSeed, makeDrones, makeFeatures, computeNetwork, applyScenarioFaults,
    updateSim, scenarioStatus, scenarioMetrics,
    COVER_N, COVER_TTL, ensureCoverage, resetCoverage, stampCoverage
  };
`;
const end = source.lastIndexOf("})();");
assert.ok(end > 0, "could not find IIFE terminator in app.js");
source = source.slice(0, end) + exportLine + source.slice(end);

function loadApp() {
  const noop = () => {};
  const sandbox = {
    console,
    Math,
    Map,
    Set,
    URL,
    Blob,
    Date,
    JSON,
    Number,
    String,
    Array,
    Object,
    performance: { now: () => 0 },
    requestAnimationFrame: noop,
    setTimeout: noop,
    clearTimeout: noop,
    navigator: { clipboard: null },
    document: {
      readyState: "loading",
      addEventListener: noop,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({
        style: {},
        setAttribute: noop,
        appendChild: noop,
        click: noop,
        remove: noop,
        getContext: () => null
      }),
      body: { appendChild: noop, classList: { toggle: noop } }
    },
    window: {
      matchMedia: () => ({ matches: false }),
      crypto: { getRandomValues: (buf) => { buf[0] = 123456; return buf; } },
      location: { href: "https://example.test/", search: "", hash: "" },
      history: { replaceState: noop },
      devicePixelRatio: 1,
      innerHeight: 900,
      addEventListener: noop
    }
  };
  vm.runInNewContext(droneSystemSource, sandbox, { filename: "drone-system.js" });
  sandbox.window.NexusDroneSystem = sandbox.NexusDroneSystem;
  vm.runInNewContext(source, sandbox, { filename: "app.js" });
  return sandbox.__NEXUS_TEST__;
}

// Mirrors boot(): world, fleet, map features, then the scenario faults, all at
// T+00:00 from one seed, stepped with the same fixed 1/60 s step the page uses.
function runScenario(id, seconds) {
  const app = loadApp();
  app.state.mapId = "wildfire";
  app.state.situation = "routine";
  app.state.scenario = id;
  app.setSeed(42);
  app.makeDrones();
  app.makeFeatures();
  app.computeNetwork();
  assert.equal(app.state.connectedCount, 12, "a run must start fully connected");
  app.applyScenarioFaults(id);
  const stepSize = 1 / 60;
  const steps = Math.ceil(seconds / stepSize);
  for (let i = 0; i < steps; i++) app.updateSim(stepSize);
  return app;
}

test("the coverage layer stamps the sweep and lets it decay", () => {
  const app = loadApp();
  app.state.mapId = "wildfire";
  app.state.situation = "routine";
  app.setSeed(42);
  app.makeDrones();
  app.makeFeatures();
  app.state.layers.coverage = true;
  app.resetCoverage();
  const grid = app.ensureCoverage();
  const n = app.COVER_N;
  const half = app.WORLD.halfExtent;
  assert.equal(Array.from(grid).filter((v) => v > -1e5).length, 0, "a fresh layer is empty");

  for (let i = 0; i < 120; i++) app.updateSim(1 / 60);
  const swept = Array.from(grid).filter((v) => v > -1e5).length;
  assert.ok(swept > 20, "two seconds of sweep should cover ground, got " + swept);
  const now = app.state.time;
  assert.ok(
    Array.from(grid).every((v) => v < -1e5 || Math.abs(now - v) <= 2.1),
    "every stamp carries the simulation clock"
  );

  // The cell under an aircraft is swept; a far corner stays cold.
  const first = app.state.drones[0];
  const cell = (half * 2) / n;
  const ci = Math.min(n - 1, Math.max(0, Math.floor((first.pos.x + half) / cell)));
  const cj = Math.min(n - 1, Math.max(0, Math.floor((first.pos.z + half) / cell)));
  assert.ok(grid[cj * n + ci] > -1e5, "the aircraft's own cell must be swept");
  assert.equal(grid[0], -1e6, "the far corner must stay unswept");

  // Park the fleet and let the sweep age out of the shared-map TTL.
  for (const drone of app.state.drones) drone.failed = true;
  for (let i = 0; i < 60 * 40; i++) app.updateSim(1 / 60);
  const live = Array.from(grid).filter(
    (v) => v > -1e5 && app.state.time - v <= app.COVER_TTL
  ).length;
  assert.equal(live, 0, "every swept cell must expire after the observation TTL");
});

test("every guided scenario declares pass/fail criteria", () => {
  const app = loadApp();
  assert.deepEqual(Object.keys(app.SCENARIO_CHECKS).sort(), Object.keys(app.SCENARIOS).sort());
  for (const [id, checks] of Object.entries(app.SCENARIO_CHECKS)) {
    assert.ok(checks.length >= 2, `${id} needs at least two criteria`);
    for (const check of checks) {
      assert.ok(check.id && check.label, `${id} has an unlabelled criterion`);
      assert.equal(typeof check.test, "function", `${id}/${check.id} is not testable`);
    }
  }
});

for (const id of ["mesh", "main", "drone", "blackout"]) {
  test(`scenario "${id}" meets every criterion at its checkpoint`, () => {
    const app = runScenario(id, 46);
    const result = app.state.scenarioResult;
    assert.ok(result, `${id} never captured a scenario result`);
    assert.equal(result.scenario, id);
    assert.equal(result.results.length, app.SCENARIO_CHECKS[id].length);
    const failed = result.results.filter((r) => !r.pass).map((r) => r.label);
    assert.equal(result.passed, result.total, `${id} failed criteria: ${failed.join("; ")}`);
  });
}
