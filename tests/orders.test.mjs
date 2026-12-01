import test from "node:test";
import assert from "node:assert/strict";

await import("../assets/drone-system.js");
const DS = globalThis.NexusDroneSystem;

const features = [
  { id: "F1", type: "fire", label: "Fire 1", x: -8.4, z: 4.6, r: 3.4 },
  { id: "F2", type: "fire", label: "Fire 2", x: 6.8, z: -5.2, r: 2.7 },
  { id: "S1", type: "survivor", label: "Survivor 1", x: 9.4, z: 6.4, r: 1.1 }
];
const options = { features, halfExtent: 39 };

function makeSystem(overrides = {}) {
  return DS.createDroneSystem(Object.assign({
    config: Object.assign({}, DS.DEFAULT_CONFIG, { count: 4 }),
    world: DS.DEFAULT_WORLD,
    posts: DS.DEFAULT_POSTS,
    random: () => 0.5,
    heightAt: () => 0,
    situation: () => ({ sensor: 1, liveFor: 7, staleFor: 16, sync: 1 }),
    log: () => {},
    audit: () => {}
  }, overrides));
}

function makeState(overrides = {}) {
  return Object.assign({
    time: 0,
    recall: false,
    features: [],
    drones: [],
    activeDrones: [],
    observations: [],
    pendingObservations: [],
    obsSeq: 0,
    mapSyncAcc: 0,
    stats: { observations: 0, expiredObservations: 0, staleRejected: 0 },
    coordination: { epoch: 1 },
    channels: {
      telemetry: { latency: 0.08 },
      bulk: { latency: 0.24 }
    },
    safety: { reserve: 25 },
    terrain: null
  }, overrides);
}

test("AI assistant resolves a named feature and a spoken aircraft count", () => {
  const order = DS.parseOrder("scan the fire 2 with two drones", options);
  assert.equal(order.ok, true);
  assert.equal(order.intent, "scan");
  assert.equal(order.featureId, "F2");
  assert.equal(order.label, "Fire 2");
  assert.equal(order.count, 2);
  assert.deepEqual(order.target, { x: 6.8, z: -5.2 });
  assert.equal(order.summary, "Scan · Fire 2 · 2 aircraft");

  const bare = DS.parseOrder("inspect survivor 1", options);
  assert.equal(bare.intent, "scan");
  assert.equal(bare.featureId, "S1");
  assert.equal(bare.count, 2, "a feature order without a count defaults to two aircraft");
});

test("AI assistant resolves compass sectors and whole-arena sweeps", () => {
  const northEast = DS.parseOrder("scan the north-east corner", options);
  assert.equal(northEast.ok, true);
  assert.equal(northEast.label, "north-east sector");
  assert.equal(northEast.count, 3);
  assert.ok(northEast.target.x > 0 && northEast.target.z < 0, "north-east is +X/-Z");

  const west = DS.parseOrder("send 4 drones to the west", options);
  assert.equal(west.intent, "scan");
  assert.equal(west.count, 4);
  assert.ok(west.target.x < 0 && Math.abs(west.target.z) < 0.001, "west is -X");

  const whole = DS.parseOrder("scan the whole area", options);
  assert.equal(whole.label, "whole sector");
  assert.equal(whole.count, 4);
  assert.deepEqual(whole.target, { x: 0, z: 0 });
});

test("AI assistant parses fleet orders and rejects what it cannot resolve", () => {
  const recall = DS.parseOrder("recall the fleet", options);
  assert.equal(recall.intent, "recall");
  assert.equal(recall.ok, true);
  assert.equal(recall.count, 0);

  const resume = DS.parseOrder("resume routes", options);
  assert.equal(resume.intent, "resume");
  assert.equal(resume.ok, true);

  const status = DS.parseOrder("fleet status", options);
  assert.equal(status.intent, "status");
  assert.equal(status.ok, true);
  assert.equal(status.summary, "Fleet status · live simulation");

  const help = DS.parseOrder("what can you do?", options);
  assert.equal(help.intent, "help");
  assert.equal(help.ok, true);

  const unknown = DS.parseOrder("make me a sandwich", options);
  assert.equal(unknown.ok, false);
  assert.equal(unknown.intent, "unknown");
  assert.ok(unknown.note.length > 0, "an unknown order explains itself");

  assert.equal(DS.parseOrder("   ", options).ok, false);
});

test("AI assistant chains steps joined with then", () => {
  const order = DS.parseOrder("scan the fire then resume routes", options);
  assert.equal(order.ok, true);
  assert.equal(order.chain, true);
  assert.equal(order.steps.length, 2);
  assert.deepEqual(order.steps.map((step) => step.intent), ["scan", "resume"]);
  assert.equal(order.label, "Fire 1", "top-level fields mirror the first step");
  assert.equal(order.summary, "Chain · 2 steps · Fire 1 → resume");

  const inspect = DS.parseOrder("inspect survivor 1 and then the north-east", options);
  assert.equal(inspect.chain, true);
  assert.deepEqual(inspect.steps.map((step) => step.intent), ["scan", "scan"]);
  assert.equal(inspect.steps[1].label, "north-east sector");
  assert.equal(inspect.steps[1].count, 3);

  const rejected = DS.parseOrder("scan the fire then make me a sandwich", options);
  assert.equal(rejected.ok, false);
  assert.match(rejected.note, /^Step 2/);

  const single = DS.parseOrder("scan the fire", options);
  assert.equal(single.chain, false);
  assert.equal(single.steps.length, 1);
});

test("AI assistant parsing is deterministic", () => {
  const first = DS.parseOrder("scan the fire with 3 drones", options);
  const second = DS.parseOrder("scan the fire with 3 drones", options);
  assert.deepEqual(first, second);
});

test("a parsed order can be dispatched as a real operator task", () => {
  const sys = makeSystem();
  const state = makeState({ features });
  const drones = sys.createDrones(4, features, state);
  const order = DS.parseOrder("scan the fire 2 with two drones", options);
  assert.equal(order.ok, true);

  const picks = drones.slice(0, order.count);
  const targets = [order.target, { x: order.target.x + 2.4, z: order.target.z }];
  picks.forEach((d, i) => {
    const result = sys.dispatchTo(d, targets[i], features[1]);
    assert.equal(result.mission, "inspect Fire 2");
    assert.equal(d.operatorTask.featureId, "F2");
    assert.equal(d.waypoints.length, 1, "an operator task replaces the lane plan");
    assert.equal(d.waypoints[0].type, "survey");
    assert.equal(d.autonomyMode, "route");
  });

  assert.equal(sys.buildFleetSummary([picks[0]])[0].operatorTask, "inspect Fire 2");
  sys.resumeMission(picks[0]);
  assert.equal(picks[0].operatorTask, null, "resuming clears the off-route mark");
});

test("AI assistant understands natural phrasing and named aircraft", () => {
  const bring = DS.parseOrder("bring the drones home", options);
  assert.equal(bring.intent, "recall");
  assert.equal(bring.ok, true);

  const returnAll = DS.parseOrder("return all drones to base", options);
  assert.equal(returnAll.intent, "recall");

  const stop = DS.parseOrder("stop and come back", options);
  assert.equal(stop.intent, "recall");

  const sitrep = DS.parseOrder("what's happening", options);
  assert.equal(sitrep.intent, "status");
  assert.equal(sitrep.ok, true);

  const goingOn = DS.parseOrder("what is going on", options);
  assert.equal(goingOn.intent, "status");

  const fleetCount = DS.parseOrder("how many drones do we have", options);
  assert.equal(fleetCount.intent, "status");

  const battery = DS.parseOrder("what is the battery level", options);
  assert.equal(battery.intent, "status");

  const aboutFleet = DS.parseOrder("tell me about the fleet", options);
  assert.equal(aboutFleet.intent, "status");

  const northwest = DS.parseOrder("fly to the northwest", options);
  assert.equal(northwest.label, "north-west sector");

  const survivors = DS.parseOrder("find the survivors", options);
  assert.equal(survivors.intent, "scan");
  assert.equal(survivors.featureId, "S1");

  const named = DS.parseOrder("send drone 4 to inspect the fire", options);
  assert.equal(named.ok, true);
  assert.deepEqual(named.droneIds, ["D04"]);
  assert.equal(named.count, 1);

  const spread = DS.parseOrder("spread out and search", options);
  assert.equal(spread.wide, true);
  assert.equal(spread.label, "whole sector");
});
