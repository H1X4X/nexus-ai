import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import vm from "node:vm";

const root = fileURLToPath(new URL("..", import.meta.url));
let source = readFileSync(join(root, "assets/app.js"), "utf8");
const droneSystemSource = readFileSync(join(root, "assets/drone-system.js"), "utf8");

/* Same sandbox trick as simulation.test.mjs: export the private helpers, then
   boot the app by hand so a chained order runs on the production step loop. */
const exportLine = `
  globalThis.__NEXUS_TEST__ = {
    state, WORLD, setSeed, makeDrones, makeFeatures, computeNetwork,
    updateSim, runOrder, executeOrderStep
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

function boot() {
  const app = loadApp();
  app.state.mapId = "wildfire";
  app.state.situation = "routine";
  app.setSeed(42);
  app.makeDrones();
  app.makeFeatures();
  app.computeNetwork();
  assert.equal(app.state.connectedCount, 12, "a run must start fully connected");
  return app;
}

const STEP = 1 / 60;

test("the AI assistant gives a plain-language order to real drones", () => {
  const app = boot();
  const order = app.runOrder("scan the fire with two drones");
  assert.equal(order.ok, true);
  const tasked = app.state.drones.filter((d) => d.operatorTask);
  assert.equal(tasked.length, 2, "the assistant should task two aircraft");
  assert.ok(
    tasked.every((d) => /Fire 1/.test(d.operatorTask.mission)),
    "the order should point the aircraft at the named feature"
  );
});

test("the AI assistant reports the live fleet without tasking drones", () => {
  const app = boot();
  const result = app.executeOrderStep({ intent: "status" }, 0, 1);
  assert.match(result.reply, /12\/12 drones linked/);
  assert.match(result.reply, /Wildfire/);
  assert.equal(app.state.drones.filter((d) => d.operatorTask).length, 0);
});

test("a chained order dispatches its steps in sequence", () => {
  const app = boot();
  const order = app.runOrder("scan the fire with one drone then resume routes");
  assert.equal(order.ok, true);
  assert.equal(order.chain, true);
  assert.ok(app.state.orderRun, "the chain keeps a queue while it runs");
  assert.equal(
    app.state.drones.filter((d) => d.operatorTask).length,
    1,
    "only the first step's aircraft are tasked at once"
  );

  let started = app.state.time;
  for (let i = 0; i < 60 * 90 && app.state.orderRun; i++) app.updateSim(STEP);

  assert.equal(app.state.orderRun, null, "the chain completes");
  assert.equal(
    app.state.drones.filter((d) => d.operatorTask).length,
    0,
    "the resume step put the aircraft back on its lane"
  );
  assert.ok(
    app.state.time - started < 70,
    "the next step started when the survey finished, not on the safety timeout"
  );
});

test("help never runs as a chain step", () => {
  const app = boot();
  const order = app.runOrder("scan the fire then what can you do");
  assert.equal(order.steps.length, 2);
  assert.equal(app.state.orderRun, null, "a help step stops the chain");
  assert.equal(app.state.drones.filter((d) => d.operatorTask).length, 0);
});

test("a later step is released only after the previous task completes", () => {
  const app = boot();
  app.runOrder("scan the fire with one drone then scan the north-east with two drones");

  let sawFirstStep = false;
  let sawSecondStep = false;
  for (let i = 0; i < 60 * 90 && app.state.orderRun; i++) {
    app.updateSim(STEP);
    const run = app.state.orderRun;
    if (!run) break;
    if (run.index === 0) {
      assert.ok(
        !sawSecondStep,
        "the second step must not start while the first is running"
      );
      sawFirstStep = true;
    } else {
      assert.ok(sawFirstStep, "the first step ran before the second");
      const northeast = app.state.drones.filter((d) => {
        const wp = d.waypoints[0];
        return d.operatorTask && wp && wp.x > 5 && wp.z < -5;
      });
      if (northeast.length) sawSecondStep = true;
    }
  }
  assert.ok(sawFirstStep, "the first step ran");
  assert.ok(sawSecondStep, "the north-east sweep was dispatched after the survey");
  assert.equal(app.state.orderRun, null, "the chain completes");
});
