import test from "node:test";
import assert from "node:assert/strict";

await import("../assets/drone-system.js");
const DS = globalThis.NexusDroneSystem;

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

const features = [
  { id: "F1", type: "fire", x: -8, z: 2, r: 1 },
  { id: "F2", type: "survivor", x: 9, z: -3, r: 1 }
];

test("drone system exposes a complete public API", () => {
  assert.equal(DS.VERSION, "6.0.0");
  assert.equal(DS.AUTONOMY_MODES.length, 7);
  assert.deepEqual(DS.RELAY_PHASES, [0, 1, 2, 6, 7, 10]);
  assert.equal(typeof DS.DroneSystem, "function");
  assert.equal(typeof DS.createDroneSystem, "function");
  assert.equal(typeof DS.angleBetween, "function");
});

test("mission planner produces waypoint routes and matching task queues", () => {
  const sys = makeSystem();
  const state = makeState();
  const drones = sys.createDrones(4, features, state);
  assert.equal(drones.length, 4);
  assert.equal(state.drones, drones);
  for (const d of drones) {
    assert.ok(d.mission);
    assert.ok(d.waypoints.length >= 2);
    assert.equal(d.taskQueue.length, d.waypoints.length);
    assert.ok(Number.isFinite(d.heading));
    assert.equal(d.autonomyMode, "takeoff");
  }
  const scans = drones.filter((d) => d.mission === "area scan");
  assert.equal(scans.length, drones.length, "every drone should own a scan lane");
  const starts = scans.map((d) => ({ x: d.waypoints[0].x, z: d.waypoints[0].z }));
  const spread = Math.max(...starts.map((a) => Math.max(...starts.map((b) => Math.hypot(a.x - b.x, a.z - b.z)))));
  assert.ok(spread > 30, `scan lanes must span the map, got ${spread.toFixed(1)}`);
  for (const d of scans) {
    assert.ok(d.waypoints.length >= 3, "scan lane must have a route");
    const xs = d.waypoints.map((w) => w.x);
    const zs = d.waypoints.map((w) => w.z);
    const swept = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
    assert.ok(swept > 30, `scan route must sweep the map, got ${swept.toFixed(1)}`);
  }
});

test("explicit task queue helpers add, read and clear tasks", () => {
  const sys = makeSystem();
  const state = makeState();
  const [d] = sys.createDrones(1, features, state);
  sys.clearTasks(d);
  assert.equal(d.waypoints.length, 0);
  const task = sys.enqueueTask(d, sys.createTask("waypoint", { x: 4, z: -2, hold: 1 }));
  assert.equal(sys.nextTask(d).id, task.id);
  assert.equal(d.waypoints.length, 1);
  sys.setMission(d, "test route", [{ x: 1, z: 1 }, { x: 2, z: 2 }]);
  assert.equal(d.mission, "test route");
  assert.equal(d.taskQueue.length, 2);
});

test("autonomy state machine flies missions and respects local safety", () => {
  const sys = makeSystem();
  const state = makeState();
  const drones = sys.createDrones(4, features, state);
  for (const d of drones) d.connected = true;
  for (let i = 0; i < 60; i++) {
    state.time += 0.1;
    sys.updateAutonomy(0.1, state);
  }
  assert.ok(drones.some((d) => d.autonomyMode === "route" || d.autonomyMode === "survey"));
  assert.ok(drones.every((d) => d.flightTime > 0));

  const [failed, held, reserve] = drones;
  failed.failed = true;
  held.trusted = false;
  reserve.battery = 5;
  for (const d of drones) {
    d.connected = true;
    d.autonomyMode = "route";
  }
  sys.updateAutonomy(0.1, state);
  assert.equal(failed.autonomyMode, "failed");
  assert.equal(held.autonomyMode, "hold");
  assert.equal(reserve.autonomyMode, "rtl");
});

test("observations are routed with delay, heading and line-of-sight checks", () => {
  const sys = makeSystem({ config: Object.assign({}, DS.DEFAULT_CONFIG, { count: 1 }) });
  const f = {
    id: "F1", type: "fire", label: "Test fire", homeX: 0, homeZ: 0, x: 0, z: 0,
    baseR: 1, r: 1, phase: 0, observedAt: 0, age: 0, confidence: 50,
    observers: 0, liveState: "live", sourceDrone: null, dataType: "thermal",
    fused: false, expiresAt: 30, observationId: null
  };
  const state = makeState({ features: [f] });
  const [d] = sys.createDrones(1, [f], state);
  d.pos = { x: -5, y: 4, z: 0 };
  d.heading = 0;
  d.autonomyMode = "route";
  d.connected = true;
  d.hops = 0;
  state.activeDrones = [d];

  sys.updateMapFeatures(2.6, state);
  assert.equal(state.pendingObservations.length, 1);
  assert.equal(state.observations.length, 0);

  state.time = 10;
  sys.updateMapFeatures(2.6, state);
  assert.equal(state.observations.length, 1);
  assert.equal(state.stats.observations, 2);

  state.observations = [];
  state.pendingObservations = [];
  state.mapSyncAcc = 0;
  state.time = 20;
  state.activeDrones = [d];
  d.heading = Math.PI;
  sys.updateMapFeatures(2.6, state);
  assert.equal(state.pendingObservations.length, 0);
});

test("fault helpers isolate, recall, fail and restore aircraft", () => {
  const sys = makeSystem();
  const state = makeState();
  const [d] = sys.createDrones(1, features, state);
  d.connected = true;

  sys.isolateDrone(d);
  assert.equal(d.trusted, false);
  assert.equal(d.autonomyMode, "hold");
  sys.trustDrone(d);
  assert.equal(d.trusted, true);
  assert.equal(d.autonomyMode, "route");

  sys.recallAll(state);
  sys.updateAutonomy(0.1, state);
  assert.equal(d.autonomyMode, "rtl");
  sys.releaseRecall(state);
  assert.equal(state.recall, false);

  sys.failDrone(d, state, 5);
  assert.equal(d.failed, true);
  assert.equal(d.failedAt, 5);
  sys.restoreDrone(d);
  assert.equal(d.failed, false);
  assert.equal(d.autonomyMode, "takeoff");
});

test("radio line of sight is blocked by terrain and structures", () => {
  const sys = makeSystem({
    heightAt: () => 0,
    buildings: () => [{ x: 0, z: 0, w: 2, d: 2, h: 5 }]
  });
  const state = makeState({ terrain: { buildings: [{ x: 0, z: 0, w: 2, d: 2, h: 5 }], waterLevel: 0 } });
  assert.equal(sys.radioLineBlocked({ x: -5, y: 4, z: 0 }, { x: 5, y: 4, z: 0 }, "D1", "D2", state), true);
  assert.equal(sys.radioLineBlocked({ x: -5, y: 10, z: 0 }, { x: 5, y: 10, z: 0 }, "D1", "D2", state), false);
});

test("fleet summary reports mission and flight state", () => {
  const sys = makeSystem();
  const state = makeState();
  const drones = sys.createDrones(4, features, state);
  const summary = sys.buildFleetSummary(drones);
  assert.equal(summary.length, 4);
  assert.ok(summary.every((d) => d.waypointCount >= 2));
  assert.ok(summary.every((d) => Number.isFinite(d.battery)));
  assert.ok(summary.every((d) => typeof d.mode === "string"));
  assert.ok(summary.every((d) => Number.isFinite(d.airspeed)));
  assert.ok(summary.every((d) => Number.isFinite(d.bank)));
});

test("flight dynamics limit acceleration, speed and attitude", () => {
  const sys = makeSystem();
  const state = makeState();
  const [d] = sys.createDrones(1, [], state);
  d.connected = true;
  d.autonomyMode = "route";
  d.pos = { x: 0, y: 6, z: 0 };
  d.vel = { x: 0, y: 0, z: 0 };
  sys.setMission(d, "outbound", [{ x: 30, z: 0 }, { x: -30, z: 0 }]);
  let maxSpeed = 0;
  let maxAccel = 0;
  let prev = { x: 0, z: 0 };
  for (let i = 0; i < 120; i++) {
    state.time += 1 / 30;
    sys.updateAutonomy(1 / 30, state);
    maxSpeed = Math.max(maxSpeed, Math.hypot(d.vel.x, d.vel.z));
    maxAccel = Math.max(maxAccel, Math.hypot(d.vel.x - prev.x, d.vel.z - prev.z) * 30);
    prev = { x: d.vel.x, z: d.vel.z };
    assert.ok(Number.isFinite(d.bank) && Number.isFinite(d.pitch));
  }
  assert.ok(maxSpeed <= sys.config.maxSpeed + 0.01, "airspeed must stay bounded, got " + maxSpeed.toFixed(2));
  assert.ok(maxAccel <= sys.config.maxAccel + 0.05, "acceleration must be limited, got " + maxAccel.toFixed(2));
  assert.ok(maxSpeed > 1.5, "the airframe should build speed up, not teleport");

  sys.setMission(d, "turn", [{ x: 0.2, z: 30 }]);
  let maxBank = 0;
  for (let i = 0; i < 90; i++) {
    state.time += 1 / 30;
    sys.updateAutonomy(1 / 30, state);
    maxBank = Math.max(maxBank, Math.abs(d.bank));
  }
  assert.ok(maxBank > 0.05, "bank should follow the turn, got " + maxBank.toFixed(3));
  assert.ok(maxBank <= 0.65, "bank should stay inside the attitude limit");
});

test("close traffic triggers a committed evasive manoeuvre", () => {
  const sys = makeSystem({ config: Object.assign({}, DS.DEFAULT_CONFIG, { count: 2 }) });
  const state = makeState();
  const [a, b] = sys.createDrones(2, [], state);
  for (const d of [a, b]) {
    d.connected = true;
    d.autonomyMode = "route";
    d.vel = { x: 0, y: 0, z: 0 };
  }
  a.pos = { x: 0, y: 6, z: 0 };
  b.pos = { x: 0.6, y: 6, z: 0 };
  sys.setMission(a, "traffic", [{ x: 30, z: 0 }]);
  sys.setMission(b, "traffic", [{ x: 30, z: 0.6 }]);
  for (let i = 0; i < 90; i++) {
    state.time += 1 / 30;
    sys.updateAutonomy(1 / 30, state);
  }
  assert.ok(a.trafficConflicts + b.trafficConflicts >= 1, "a traffic conflict should be recorded");
  const gap = Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
  assert.ok(gap > 1.4, "aircraft should separate, gap " + gap.toFixed(2));
});

test("landing flares, touches down and reports the compression", () => {
  const sys = makeSystem();
  const state = makeState();
  const [d] = sys.createDrones(1, features, state);
  d.connected = true;
  d.autonomyMode = "landing";
  d.modeTime = 1;
  d.heading = 0.4;
  d.pos = { x: -30, y: 12, z: 30 };
  d.vel = { x: 0.8, y: 0, z: 0 };
  d.bank = 0.4;
  d.pitch = -0.2;
  let lowest = Infinity;
  let maxWash = 0;
  for (let i = 0; i < 900 && !d.landed; i++) {
    state.time += 1 / 30;
    sys.updateAutonomy(1 / 30, state);
    maxWash = Math.max(maxWash, d.downwash);
    if (d.pos.y < 2.4) lowest = Math.min(lowest, -d.vel.y);
  }
  assert.equal(d.landed, true, "the aircraft must reach the pad");
  assert.equal(d.autonomyMode, "hold");
  assert.ok(d.touchdown > 0, "touchdown compression must be reported");
  assert.ok(d.sinkRate < 0.35, "contact happens near the flare sink rate, got " + d.sinkRate.toFixed(2));
  assert.equal(d.bank, 0);
  assert.equal(d.pitch, 0);
  assert.ok(lowest < 0.4, "descent must flare, got " + lowest.toFixed(2) + " m/s");
  assert.ok(maxWash > 0.2, "rotor wash must build on the way down, got " + maxWash.toFixed(2));
  const rest = sys.landingSurface(d.pos.x, d.pos.z) + sys.config.landingClearance;
  assert.ok(Math.abs(d.pos.y - rest) < 0.05, "parked height must rest on the pad, got " + d.pos.y.toFixed(2));
  assert.ok(rest >= sys.config.padTop + sys.config.landingClearance - 0.001, "the outpost pad lifts the rest height");
});

test("the landing surface is the pad on an outpost and the terrain elsewhere", () => {
  const sys = makeSystem({ heightAt: (x) => x * 0.01 });
  assert.equal(sys.landingSurface(0, 0), 0);
  assert.equal(sys.landingSurface(sys.main.x, sys.main.z), sys.main.x * 0.01 + sys.config.padTop);
  assert.equal(sys.landingSurface(sys.main.x + sys.config.padRadius + 0.5, sys.main.z), (sys.main.x + sys.config.padRadius + 0.5) * 0.01);
});

test("parking lays the whole fleet out on both pads without sharing a spot", () => {
  const sys = makeSystem();
  const state = makeState();
  const drones = sys.createDrones(12, features, state);
  const byPad = new Map();
  const spots = new Set();
  for (const d of drones) {
    const spot = sys.parkTarget(d);
    const pad = spot.post === sys.main ? "main" : "backup";
    const key = pad + ":" + spot.x.toFixed(3) + ":" + spot.z.toFixed(3);
    assert.ok(!spots.has(key), d.id + " shares a parking spot with another aircraft");
    spots.add(key);
    assert.equal(sys.landingSurface(spot.x, spot.z), sys.config.padTop, d.id + " must park on the deck");
    assert.ok(Math.hypot(spot.x - spot.post.x, spot.z - spot.post.z) <= sys.config.padRadius - 0.35,
      d.id + " must park inside the deck edge");
    const peers = byPad.get(pad) || [];
    for (const p of peers) {
      const gap = Math.hypot(spot.x - p.x, spot.z - p.z);
      assert.ok(gap >= 1.5, d.id + " parks too close to a neighbour, gap " + gap.toFixed(2));
    }
    peers.push(spot);
    byPad.set(pad, peers);
  }
  assert.equal(byPad.get("main").length, 6);
  assert.equal(byPad.get("backup").length, 6);
});

test("a recalled aircraft parks in its own slot on the deck", () => {
  const sys = makeSystem();
  const state = makeState();
  const drones = sys.createDrones(12, features, state);
  const d = drones[3];
  d.connected = true;
  d.battery = 90;
  d.pos = { x: 40, y: 9, z: -40 };
  sys.recallAll(state);
  for (let i = 0; i < 4000 && !d.landed; i++) {
    state.time += 1 / 30;
    sys.updateAutonomy(1 / 30, state);
  }
  assert.equal(d.landed, true, "the recalled aircraft must land");
  const spot = sys.parkTarget(d);
  const off = Math.hypot(d.pos.x - spot.x, d.pos.z - spot.z);
  assert.ok(off < 1, "it must touch down in its own slot, off by " + off.toFixed(2));
  assert.equal(sys.landingSurface(d.pos.x, d.pos.z), sys.config.padTop, "the slot must be on the deck");
});

test("the loop consumes whole fixed steps whatever the frame time or speed", () => {
  const sys = makeSystem();
  let calls = 0;
  const count = () => { calls++; };
  for (let i = 0; i < 30; i++) sys.advance(1 / 30, 1, count);
  assert.equal(calls, 60, "one second at 30 fps is 60 fixed steps");
  calls = 0;
  sys.stepAccumulator = 0;
  for (let i = 0; i < 144; i++) sys.advance(1 / 144, 1, count);
  assert.equal(calls, 60, "one second at 144 fps is the same 60 fixed steps");
  calls = 0;
  sys.stepAccumulator = 0;
  for (let i = 0; i < 60; i++) sys.advance(1 / 60, 4, count);
  assert.equal(calls, 240, "4x buys four times the simulated seconds, not bigger steps");
  calls = 0;
  sys.stepAccumulator = 0;
  assert.equal(sys.advance(5, 1, count), sys.config.maxSubsteps, "a stalled frame is bounded");
  assert.equal(sys.advance(1 / 60, 1, count), 1, "and leaves no backlog behind");
});

function flyRecall(sys, state, frameDt, speed, maxFrames) {
  const step = (h) => {
    state.time += h;
    sys.updateAutonomy(h, state);
  };
  for (let i = 0; i < maxFrames; i++) sys.advance(frameDt, speed, step);
}

function recalledAircraft(frameDt, speed = 1) {
  const sys = makeSystem();
  const state = makeState();
  const d = sys.createDrones(12, features, state)[3];
  d.connected = true;
  d.battery = 90;
  d.pos = { x: 40, y: 9, z: -40 };
  sys.recallAll(state);
  flyRecall(sys, state, frameDt, speed, Math.ceil(120 / frameDt));
  return { d, sys };
}

test("the speed preset does not change how the aircraft flies", () => {
  const oneX = recalledAircraft(1 / 60, 1);
  const fourX = recalledAircraft(1 / 60, 4);
  assert.ok(Math.abs(oneX.d.pos.x - fourX.d.pos.x) < 1e-6, "x must match, " + oneX.d.pos.x.toFixed(4) + " vs " + fourX.d.pos.x.toFixed(4));
  assert.ok(Math.abs(oneX.d.pos.z - fourX.d.pos.z) < 1e-6, "z must match");
  assert.ok(Math.abs(oneX.d.pos.y - fourX.d.pos.y) < 1e-6, "altitude must match");
  assert.equal(oneX.d.heading, fourX.d.heading);
  assert.equal(oneX.d.autonomyMode, fourX.d.autonomyMode);
});

test("frame rate does not change where a recalled aircraft lands", () => {
  const coarse = recalledAircraft(1 / 20);
  const fine = recalledAircraft(1 / 120);
  assert.equal(coarse.d.landed, true, "the 20 fps run must land");
  assert.equal(fine.d.landed, true, "the 120 fps run must land");
  const off = Math.hypot(coarse.d.pos.x - fine.d.pos.x, coarse.d.pos.z - fine.d.pos.z);
  assert.ok(off < 1e-6, "both frame rates park in the same place, off by " + off.toFixed(4));
  assert.equal(coarse.d.pos.y, fine.d.pos.y);
  assert.equal(coarse.d.heading, fine.d.heading);
  assert.equal(coarse.d.obstacleState, "parked");
  assert.equal(fine.d.obstacleState, "parked");
});

test("an operator task flies a named aircraft to the point and surveys it", () => {
  const sys = makeSystem();
  const state = makeState();
  const drones = sys.createDrones(4, features, state);
  const d = drones[1];
  d.connected = true;
  d.pos = { x: 0, y: 5, z: 0 };
  const hazard = features[0];
  const task = sys.dispatchTo(d, { x: hazard.x, z: hazard.z }, hazard);
  assert.equal(task.mission, "inspect F1");
  assert.equal(d.mission, "inspect F1");
  assert.equal(d.waypoints.length, 1);
  assert.equal(d.waypoints[0].featureId, "F1");
  assert.equal(d.waypoints[0].type, "survey");
  assert.equal(d.autonomyMode, "route");
  let sawSurvey = false;
  for (let i = 0; i < 900; i++) {
    state.time += 1 / 60;
    sys.updateAutonomy(1 / 60, state);
    if (d.autonomyMode === "survey") sawSurvey = true;
  }
  const off = Math.hypot(d.pos.x - hazard.x, d.pos.z - hazard.z);
  assert.ok(off < 1.5, "it must hold over the hazard, " + off.toFixed(2) + " m out");
  assert.ok(sawSurvey, "and survey it on arrival");
});

test("a grounded aircraft lifts for a task and can be handed back its route", () => {
  const sys = makeSystem();
  const state = makeState();
  const drones = sys.createDrones(12, features, state);
  const d = drones[3];
  d.connected = true;
  d.autonomyMode = "hold";
  d.landed = true;
  d.pos = { x: 30, y: 0.46, z: -28.38 };
  sys.dispatchTo(d, { x: 0, z: 0 }, null);
  assert.equal(d.mission, "manual task");
  assert.equal(d.waypoints[0].type, "scan");
  assert.equal(d.waypoints[0].hold, 5);
  assert.equal(d.autonomyMode, "takeoff", "a parked aircraft takes off for its task");
  assert.equal(d.landed, false);
  const plan = sys.resumeMission(d);
  assert.equal(d.mission, plan.mission);
  assert.equal(d.mission, "area scan");
  assert.equal(d.waypoints.length, 3, "its lane has three legs again");
  assert.equal(d.autonomyMode, "route");
  assert.equal(d.taskQueue.length, 3);
});

test("a tasked aircraft is marked off its lane until it resumes", () => {
  const sys = makeSystem();
  const state = makeState();
  const d = sys.createDrones(4, features, state)[2];
  assert.equal(d.operatorTask, null, "a planned mission is not an operator task");
  sys.dispatchTo(d, { x: 3, z: 4 }, features[1]);
  assert.equal(d.operatorTask.featureId, "F2");
  assert.equal(d.operatorTask.mission, "inspect F2");
  assert.equal(sys.buildFleetSummary([d])[0].operatorTask, "inspect F2");
  sys.resumeMission(d);
  assert.equal(d.operatorTask, null, "resuming clears the off-route mark");
  assert.equal(sys.buildFleetSummary([d])[0].operatorTask, null);
  sys.dispatchTo(d, { x: 0, z: 0 }, null);
  assert.ok(d.operatorTask, "a ground task marks it too");
  sys.setMission(d, "area scan", [{ x: 0, z: 0 }]);
  assert.equal(d.operatorTask, null, "any planned mission clears the mark");
});

test("outcomes turn the counters into a verdict", () => {
  const sys = makeSystem();
  const state = makeState({ time: 20 });
  state.features = [
    { id: "F1", type: "fire", x: 0, z: 0, r: 1, observedAt: 18, age: 2, liveState: "live" },
    { id: "F2", type: "smoke", x: 0, z: 0, r: 1, observedAt: 12, age: 8, liveState: "stale" },
    { id: "F3", type: "survivor", x: 0, z: 0, r: 1, observedAt: 0, age: 20, liveState: "lost" }
  ];
  state.stats = { observations: 31, expiredObservations: 4, staleRejected: 2, trafficConflicts: 5 };
  const o = sys.outcomes(state);
  assert.equal(o.hazards, 3);
  assert.equal(o.live, 1);
  assert.equal(o.stale, 1);
  assert.equal(o.lost, 1);
  assert.equal(o.gaps, 2, "anything not live is a gap");
  assert.equal(o.coverage, 0.33);
  assert.equal(o.meanAge, 10, "mean age is the mean of the per-feature ages");
  assert.equal(o.detected, 31);
  assert.equal(o.expired, 4);
  assert.equal(o.staleRejected, 2);
  assert.equal(o.conflicts, 5);
  assert.equal(o.rtlEvents, 0, "counters that never fired read as zero");

  const empty = sys.outcomes(makeState());
  assert.equal(empty.hazards, 0);
  assert.equal(empty.coverage, 1, "no hazards is not a coverage gap");
  assert.equal(empty.meanAge, 0);
});

test("emergency descent lands a failed aircraft and stops it", () => {
  const sys = makeSystem();
  const state = makeState();
  const [d] = sys.createDrones(1, features, state);
  d.failed = true;
  d.pos = { x: -30, y: 6, z: 30 };
  d.vel = { x: 1.2, y: 0, z: -0.5 };
  for (let i = 0; i < 900 && !d.landed; i++) {
    state.time += 1 / 30;
    sys.updateAutonomy(1 / 30, state);
  }
  assert.equal(d.landed, true, "a failed aircraft still lands itself");
  assert.equal(d.vel.x, 0);
  assert.equal(d.vel.z, 0);
  assert.equal(d.vel.y, 0);
  assert.equal(d.obstacleState, "parked");
});

test("lookahead steering sees a structure before the nose reaches it", () => {
  const buildings = [{ x: 5, z: 0, w: 6, d: 6, h: 8 }];
  const sys = makeSystem({ buildings: () => buildings, heightAt: () => 0 });
  const [d] = sys.createDrones(1, [], makeState());
  d.pos = { x: 0, y: 6, z: 0 };
  const avoided = sys.steerAroundObstacles(d, 1, 0);
  assert.ok(Math.abs(avoided.z) > 0.3, "should turn away from the wall");
  assert.ok(avoided.x > 0, "should keep working toward the mission");
  d.pos = { x: 0, y: 6, z: 20 };
  assert.deepEqual(sys.steerAroundObstacles(d, 1, 0), { x: 1, z: 0 });
});
