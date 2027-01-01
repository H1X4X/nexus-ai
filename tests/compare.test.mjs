import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import vm from "node:vm";

const root = fileURLToPath(new URL("..", import.meta.url));
let source = readFileSync(join(root, "assets/app.js"), "utf8");
const droneSystemSource = readFileSync(join(root, "assets/drone-system.js"), "utf8");

const exportLine = `
  globalThis.__NEXUS_TEST__ = {
    state, CFG, WORLD, SCENARIOS, MAPS, SITUATIONS,
    setSeed, makeDrones, makeFeatures, computeNetwork, applyScenarioFaults,
    resetSim, updateSim, captureCompareMetrics, compareTargetStep, replayRunTo,
    runComparison, cloneTape, compareRows, renderCompare, seekToStep,
    setView, toggleMain, toggleBackup, severLink, toggleStorm, toggleInterference,
    failDrone, restoreAll, runAction, updatePauseButton, updateSpeedButtons,
    syncURL, updateUI, updateRunMeta, render, drainTape, recordInput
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
      addEventListener: noop,
      open: () => null
    }
  };
  vm.runInNewContext(droneSystemSource, sandbox, { filename: "drone-system.js" });
  sandbox.window.NexusDroneSystem = sandbox.NexusDroneSystem;
  vm.runInNewContext(source, sandbox, { filename: "app.js" });
  return { app: sandbox.__NEXUS_TEST__, sandbox };
}

function stepTo(app, seconds) {
  const stepSize = 1 / 60;
  const steps = Math.ceil(seconds / stepSize);
  for (let i = 0; i < steps; i++) app.updateSim(stepSize);
}

function bootScenario(app, id, seed = 42, mapId = "wildfire", situation = "routine") {
  app.state.mapId = mapId;
  app.state.situation = situation;
  app.state.scenario = id;
  app.state.seed = seed;
  app.setSeed(seed);
  app.makeDrones();
  app.makeFeatures();
  app.computeNetwork();
  assert.equal(app.state.connectedCount, 12, "run must start fully connected");
  if (id) app.applyScenarioFaults(id);
}

function snapshotLive(app) {
  return {
    time: app.state.time,
    step: app.state.step,
    horizon: app.state.horizon,
    paused: app.state.paused,
    speed: app.state.speed,
    view: app.state.view,
    selected: app.state.selected,
    tape: JSON.parse(JSON.stringify(app.state.tape)),
    seed: app.state.seed,
    mapId: app.state.mapId,
    situation: app.state.situation,
    scenario: app.state.scenario,
    selfHealing: app.state.selfHealing,
    acting: app.state.acting,
    handoverTimer: app.state.handoverTimer,
    records: app.state.records,
    buffered: app.state.buffered,
    stats: JSON.parse(JSON.stringify(app.state.stats)),
    metrics: JSON.parse(JSON.stringify(app.state.metrics)),
    connectedCount: app.state.connectedCount,
    droneCount: app.state.drones.length,
    dronePositions: app.state.drones.map((d) => ({ id: d.id, x: d.pos.x, y: d.pos.y, z: d.pos.z, failed: !!d.failed })),
    mainActive: app.state.main.active,
    backupActive: app.state.backup.active,
    camGoal: JSON.parse(JSON.stringify(app.state.camGoal)),
    camera: JSON.parse(JSON.stringify(app.state.camera)),
  };
}

test("compare uses observation units, shows delivered count next to avg delay, and runs >= 120s", () => {
  const { app } = loadApp();
  bootScenario(app, "blackout", 42);

  // Current run is at t=0.2s (<120s) when compare is triggered.
  stepTo(app, 0.2);
  assert.ok(app.state.time < 10, "precondition: run is near the start");

  const result = app.runComparison();
  assert.ok(result, "compare returned a result");
  assert.ok(result.config.durationSeconds >= 120, "compare window must be at least 120s");
  assert.equal(result.config.targetStep, Math.max(app.state.step, app.state.horizon, Math.round(120 / (1 / 60))));

  for (const side of [result.healing, result.baseline]) {
    assert.equal(typeof side.deliveredObservations, "number");
    assert.equal(typeof side.lostObservations, "number");
    assert.equal(typeof side.notYetDelivered, "number");
    assert.equal(typeof side.avgDeliveryDelaySeconds === "number" || side.avgDeliveryDelaySeconds === null, true);
    assert.equal(typeof side.connectedPct, "number");
    assert.equal(typeof side.areaCoveredPct, "number");
    // Delivered observations are applied-to-map observations, not state.records.
    assert.notEqual(side.deliveredObservations, app.state.records);
    assert.ok(side.notYetDelivered >= 0);
    assert.ok(side.lostObservations >= 0);
  }

  // Lost = expired + stale-rejected (observation units).
  for (const side of [result.healing, result.baseline]) {
    // sanity: lost is a non-negative integer count
    assert.equal(Number.isFinite(side.lostObservations), true);
  }

  const rows = app.compareRows(result);
  const delayRow = rows.find((r) => r.label.toLowerCase().includes("average delivery delay"));
  assert.ok(delayRow, "average delivery delay row exists");
  assert.match(delayRow.healing, /\(n=\d+\)/, "healing delay shows delivered count (n)");
  assert.match(delayRow.baseline, /\(n=\d+\)/, "baseline delay shows delivered count (n)");

  const deliveredRow = rows.find((r) => r.label.toLowerCase().includes("observations delivered"));
  const lostRow = rows.find((r) => r.label.toLowerCase().includes("lost"));
  const pendingRow = rows.find((r) => r.label.toLowerCase().includes("not yet delivered"));
  assert.ok(deliveredRow && lostRow && pendingRow, "record rows exist");
  for (const row of [deliveredRow, lostRow, pendingRow]) {
    assert.match(row.healing, /\bobs\b/);
    assert.match(row.baseline, /\bobs\b/);
  }

  // Report config contains duration (printed in report).
  assert.equal(result.config.seed, 42);
  assert.equal(result.config.mapId, "wildfire");
  assert.equal(result.config.situation, "routine");
  assert.equal(result.config.scenario, "blackout");
  assert.equal(result.config.durationSeconds >= 120, true);
});

test("baseline has no mesh rerouting and no coordinator failover while MAIN is lost until MAIN is restored", () => {
  const { app } = loadApp();
  bootScenario(app, "mesh", 42);
  stepTo(app, 5);

  // Compare the same mesh scenario: baseline must not use drone-to-drone mesh edges.
  const targetStep = Math.round(30 / (1 / 60));
  const healing = app.replayRunTo(targetStep, true);
  const healingMeshEdges = app.state.edges.filter((e) => e.kind === "mesh").length;
  const healingGroups = app.state.groups.length;

  const baseline = app.replayRunTo(targetStep, false);
  const baselineMeshEdges = app.state.edges.filter((e) => e.kind === "mesh").length;
  const baselineGroups = app.state.groups.length;

  assert.equal(baselineMeshEdges, 0, "baseline must not create drone-to-drone mesh edges");
  assert.equal(baselineGroups, 0, "baseline must not form local mesh groups");
  // Self-healing should be able to use mesh in this storm-partition scenario (sanity).
  assert.ok(healingMeshEdges > 0 || healingGroups >= 0, "self-healing run completed");
  // In this deterministic mesh scenario, self-healing actually creates mesh links.
  assert.ok(healingMeshEdges > 0, "self-healing should create mesh edges in mesh scenario");

  // The metrics should reflect the connectivity difference.
  assert.ok(healing.connectedPct >= baseline.connectedPct, "self-healing should not be worse on connectivity in mesh scenario");

  // Coordinator failover: in self-healing mode, MAIN failure promotes BKUP.
  const { app: app2 } = loadApp();
  bootScenario(app2, "main", 42);
  stepTo(app2, 1);
  assert.equal(app2.state.main.active, false);
  assert.equal(app2.state.acting, null, "during handover, no acting coordinator");
  stepTo(app2, 5); // past 2.5s handover
  assert.equal(app2.state.main.active, false);
  assert.equal(app2.state.acting, "BKUP", "self-healing promotes BKUP after handover");
  assert.ok(app2.state.stats.failovers >= 1);

  // Baseline: no acting coordinator while MAIN is lost, even after handover window.
  const { app: app3 } = loadApp();
  app3.state.mapId = "wildfire";
  app3.state.situation = "routine";
  app3.state.scenario = "main";
  app3.setSeed(42);
  app3.makeDrones();
  app3.makeFeatures();
  app3.state.selfHealing = false; // baseline before scenario faults
  app3.computeNetwork();
  app3.applyScenarioFaults("main");

  stepTo(app3, 1);
  assert.equal(app3.state.main.active, false);
  assert.equal(app3.state.acting, null, "baseline: no acting coordinator during handover");

  stepTo(app3, 5);
  assert.equal(app3.state.main.active, false);
  assert.equal(app3.state.acting, null, "baseline: no acting coordinator while MAIN is lost (after handover)");
  assert.equal(app3.state.stats.failovers, 0, "baseline: no failover counted");

  stepTo(app3, 30);
  assert.equal(app3.state.main.active, false);
  assert.equal(app3.state.acting, null, "baseline: still no acting coordinator while MAIN is lost");
  assert.equal(app3.state.stats.failovers, 0, "baseline: still no failover counted");

  // Restore MAIN -> acting becomes MAIN again.
  app3.toggleMain(); // MAIN is currently inactive; toggle restores it
  assert.equal(app3.state.main.active, true);
  assert.equal(app3.state.acting, "MAIN", "after MAIN is restored, MAIN is acting again");
  stepTo(app3, 5);
  assert.equal(app3.state.acting, "MAIN", "MAIN remains acting after restore");
});

test("compare restores the live run exactly (time, timeline length, paused state and operator inputs)", () => {
  const { app } = loadApp();
  bootScenario(app, "mesh", 77);
  app.state.layers.coverage = true;
  app.state.layers.packets = true;

  // Advance, then create operator inputs (through the real action path so tape is recorded).
  stepTo(app, 5);
  app.runAction("storm");
  stepTo(app, 2);
  app.runAction("severLink");
  stepTo(app, 3);

  // Rewind to an earlier point so horizon > step and future tape entries exist.
  const midStep = app.state.step;
  stepTo(app, 2);
  const fullHorizon = app.state.horizon;
  assert.ok(fullHorizon > midStep, "precondition: horizon ahead of mid step");
  app.seekToStep(midStep, { silent: true });
  assert.equal(app.state.step, midStep);
  assert.equal(app.state.horizon, fullHorizon, "rewind keeps horizon");
  assert.ok(app.state.tape.length >= 2, "precondition: operator inputs recorded");

  // Set a non-default paused/speed/view/selection state.
  app.state.paused = true;
  app.state.speed = 2;
  app.setView("topology", true);
  app.state.selected = "D01";
  app.state.camGoal.yaw = 1.23;
  app.state.camGoal.pitch = 0.42;
  app.state.camGoal.dist = 55;
  app.state.camGoal.target = [1, 2, 3];
  app.state.camGoal.auto = false;
  app.state.camera.yaw = 1.1;
  app.state.camera.pitch = 0.4;
  app.state.camera.dist = 54;
  app.state.camera.target = [1, 2, 2.5];

  const before = snapshotLive(app);
  assert.ok(before.horizon > before.step, "precondition: timeline length exceeds current time");

  const result = app.runComparison();
  assert.ok(result);

  const after = snapshotLive(app);

  assert.equal(after.time, before.time, "time restored");
  assert.equal(after.step, before.step, "step restored");
  assert.equal(after.horizon, before.horizon, "timeline length (horizon) restored");
  assert.equal(after.paused, before.paused, "paused state restored");
  assert.equal(after.speed, before.speed, "speed restored");
  assert.equal(after.view, before.view, "view restored");
  assert.equal(after.selected, before.selected, "selection restored");
  assert.deepEqual(after.tape, before.tape, "operator inputs (tape) restored");
  assert.equal(after.seed, before.seed);
  assert.equal(after.mapId, before.mapId);
  assert.equal(after.situation, before.situation);
  assert.equal(after.scenario, before.scenario);
  assert.equal(after.selfHealing, before.selfHealing);
  assert.equal(after.acting, before.acting);
  assert.equal(after.mainActive, before.mainActive);
  assert.equal(after.backupActive, before.backupActive);
  assert.deepEqual(after.camGoal, before.camGoal, "camera goal restored");
  assert.deepEqual(after.camera, before.camera, "camera restored");
  assert.deepEqual(after.dronePositions, before.dronePositions, "drone positions restored");
  assert.deepEqual(after.stats, before.stats, "stats restored");
  assert.deepEqual(after.metrics, before.metrics, "metrics restored");
});

test("running Compare twice gives identical numbers with packets and coverage layers both on and off", () => {
  const { app } = loadApp();
  bootScenario(app, "blackout", 42);
  stepTo(app, 10);

  for (const layers of [
    { packets: true, coverage: true },
    { packets: false, coverage: false }
  ]) {
    app.state.layers.packets = layers.packets;
    app.state.layers.coverage = layers.coverage;

    const a = app.runComparison();
    const b = app.runComparison();
    assert.deepEqual(b, a, "compare results must be identical on second run for layers " + JSON.stringify(layers));
  }

  // Also confirm the compare itself is deterministic across fresh boots.
  const { app: appA } = loadApp();
  bootScenario(appA, "blackout", 42);
  stepTo(appA, 10);
  appA.state.layers.packets = false;
  appA.state.layers.coverage = false;
  const r1 = appA.runComparison();

  const { app: appB } = loadApp();
  bootScenario(appB, "blackout", 42);
  stepTo(appB, 10);
  appB.state.layers.packets = false;
  appB.state.layers.coverage = false;
  const r2 = appB.runComparison();
  assert.deepEqual(JSON.parse(JSON.stringify(r2)), JSON.parse(JSON.stringify(r1)), "compare is deterministic across fresh boots");
});

test("normal resets clear compare results but compare replays do not", () => {
  {
    const { app } = loadApp();
    bootScenario(app, "mesh", 42);
    stepTo(app, 1);
    const result = app.runComparison();
    assert.ok(result);
    assert.ok(app.state.compare);
    app.resetSim(); // normal reset
    assert.equal(app.state.compare, null);
  }

  {
    const { app } = loadApp();
    bootScenario(app, "mesh", 42);
    stepTo(app, 1);
    app.runComparison();
    assert.ok(app.state.compare);
    app.resetSim({ scenario: "main", silent: true }); // scenario change
    assert.equal(app.state.compare, null);
  }

  {
    const { app } = loadApp();
    bootScenario(app, "mesh", 42);
    stepTo(app, 1);
    app.runComparison();
    assert.ok(app.state.compare);
    app.resetSim({ map: "flood", silent: true }); // map change
    assert.equal(app.state.compare, null);
  }

  {
    const { app } = loadApp();
    bootScenario(app, "mesh", 42);
    stepTo(app, 1);
    app.runComparison();
    assert.ok(app.state.compare);
    app.resetSim({ situation: "storm", silent: true }); // situation change
    assert.equal(app.state.compare, null);
  }

  {
    const { app } = loadApp();
    bootScenario(app, "mesh", 42);
    stepTo(app, 1);
    app.runComparison();
    assert.ok(app.state.compare);
    app.replayRunTo(app.state.step, true); // keepTape replay used by compare
    assert.ok(app.state.compare, "keepTape replay must not clear compare");
  }
});

