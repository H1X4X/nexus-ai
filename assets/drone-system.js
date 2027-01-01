/* ============================================================
   NEXUS AI — reusable drone system
   Dependency-free browser/Node module. No DOM, no network, no
   external libraries. The command center and the tests both use
   this implementation as the single source of drone behaviour.
   ============================================================ */
(function (root, factory) {
  "use strict";
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.NexusDroneSystem = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const VERSION = "6.0.0";
  const TAU = Math.PI * 2;

  const AUTONOMY_MODES = [
    { id: "takeoff", label: "Takeoff / climb" },
    { id: "route", label: "Mission route" },
    { id: "survey", label: "Sensor survey" },
    { id: "rtl", label: "Return to outpost" },
    { id: "landing", label: "Landing" },
    { id: "hold", label: "Ground hold" },
    { id: "failed", label: "Emergency landing" }
  ];

  // Relay aircraft are spaced around the whole post-to-post corridor. Mixed
  // parity keeps the short approach legs to both posts occupied as the group
  // rotates, instead of letting every relay drift to one end.
  const RELAY_PHASES = [0, 1, 2, 6, 7, 10];

  const DEFAULT_CONFIG = {
    count: 12,
    droneRange: 28,
    mainRange: 24,
    backupRange: 24,
    handover: 2.5,
    networkStep: 0.16,
    maxSevered: 9,
    recordStep: 3.2,
    sensorRange: 8.6,
    mapSyncStep: 2.5,
    cruiseSpeed: 2.35,
    climbRate: 1.25,
    descentRate: 1.05,
    sensorFov: 110,
    obstacleMargin: 1,
    takeoffSeconds: 2.4,
    landingSeconds: 2.2,
    // Landing envelope: the last couple of metres are flown as a flare, so the
    // aircraft kisses the pad at touchdownSink instead of at full descent rate.
    landingClearance: 0.28,   // skid height: a parked airframe rests on its skids
    flareHeight: 2.2,
    touchdownSink: 0.3,
    // Outpost pads are raised discs in the scene; landings on them rest on top.
    padRadius: 2.05,
    padTop: 0.18,
    // Parking plan: six slots per pad on a ring inside the deck, plus the
    // distance at which an arriving aircraft stops tracking and starts its
    // approach to the slot (close enough that it cannot touch down off the pad).
    parkSlots: 6,
    parkRadius: 1.62,
    padApproach: 0.4,
    // Fixed integration step. Real time is accumulated and consumed in whole
    // steps of this size, so the physics is the same at 1× and 4× and does not
    // depend on the display's frame rate. maxSubsteps bounds one frame.
    simStep: 1 / 60,
    maxSubsteps: 12,
    surveySeconds: 1.6,
    windDrift: 0.32,
    // Airframe dynamics. The aircraft is a mass with limits, not a cursor:
    // guidance requests a velocity, the airframe may only accelerate and yaw
    // so fast, and gusts act on top. Numbers follow small-quad autopilot
    // envelopes (PX4 MPC_ACC_HOR / MPC_YAWRAKE style limits).
    maxAccel: 2.8,
    maxSpeed: 3.5,
    maxYawRate: 2.1,
    lookahead: 2.6,
    separationRadius: 2.8,
    separationGain: 3.2,
    trafficConflict: 1.35,
    evadeSeconds: 1.1,
    turbulence: 0.22,
    enduranceDrain: 0.052,
    pendingTtl: 45,
    maxPending: 90,
    maxLocalQueue: 14,
    batteryReserve: 25,
    observationTtl: 30,
    maxObservations: 60
  };

  const DEFAULT_WORLD = { scale: 2, halfExtent: 39 };
  const DEFAULT_POSTS = {
    main: { x: -30, y: 0.4, z: 30 },
    backup: { x: 30, y: 0.4, z: -30 }
  };

  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const angleBetween = (a, b) => Math.abs(((a - b + Math.PI * 3) % TAU) - Math.PI);
  const defaultRandom = () => Math.random();

  function ensureArray(value) {
    return Array.isArray(value) ? value : [];
  }

  function ensureState(state) {
    return state || {};
  }

  /* ---------------- AI assistant: plain-language orders ----------------
     A small, deterministic intent parser for the command console. It is
     deliberately rule-based: no network, no model files and no randomness, so
     the same order parses the same way in the browser and in the tests. It
     turns text such as "scan the fire with two drones" into an intent, a
     target and an aircraft count; the caller owns dispatch and logging. */

  const ORDER_WORD_NUMBERS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8 };
  const ORDER_NUMBER_WORDS = Object.keys(ORDER_WORD_NUMBERS).join("|");
  const ORDER_MAX_AIRCRAFT = 8;

  // Compass sectors in world axes: north is -Z, east is +X. Longer phrases are
  // tested first so "north-east" does not fall back to plain north.
  const ORDER_COMPASS = [
    { id: "north east", label: "north-east sector", x: 1, z: -1 },
    { id: "north west", label: "north-west sector", x: -1, z: -1 },
    { id: "south east", label: "south-east sector", x: 1, z: 1 },
    { id: "south west", label: "south-west sector", x: -1, z: 1 },
    { id: "north", label: "north sector", x: 0, z: -1 },
    { id: "south", label: "south sector", x: 0, z: 1 },
    { id: "east", label: "east sector", x: 1, z: 0 },
    { id: "west", label: "west sector", x: -1, z: 0 }
  ];

  // Verbs that mean "go look at this", used when an order names a place but
  // no explicit action.
  const ORDER_SCAN_WORDS = /\b(scan|inspect|survey|check|search|sweep|look at|look for|find|locate|recon|cover|patrol|monitor|watch|fly to|go to|head to|move to|take a look at|check out)\b/;

  const orderWordHit = (token, word) =>
    token === word ||
    token === word + "s" ||
    token === word + "es" ||
    (word.length > 3 && token.length > word.length && token.indexOf(word) === 0);

  // A feature is matched by its full label, its id, a word from its label, or
  // its type. A label number ("fire 2") then picks between same-type features.
  function matchOrderFeature(tokens, text, features) {
    let best = null;
    let bestScore = 0;
    for (const f of ensureArray(features)) {
      const label = String(f.label || "").toLowerCase();
      const words = label.split(/\s+/);
      const number = (label.match(/\d+/) || [])[0];
      let score = 0;
      if (label && (" " + text + " ").indexOf(" " + label + " ") >= 0) score = 4;
      else if (f.id && tokens.indexOf(String(f.id).toLowerCase()) >= 0) score = 3;
      else if (words.some((w) => w.length > 2 && tokens.some((t) => orderWordHit(t, w)))) score = 2;
      else if (f.type && tokens.some((t) => orderWordHit(t, String(f.type).toLowerCase()))) score = 1;
      if (score && number && tokens.indexOf(number) >= 0) score += 2;
      if (score > bestScore) {
        bestScore = score;
        best = f;
      }
    }
    return best;
  }

  // Splits "scan the fire then resume routes" into single-intent segments.
  // A trailing "and" left over from "and then" is dropped.
  function splitOrderSteps(normalized) {
    return normalized
      .split(/\s*(?:,|;)?\s*(?:and\s+)?(?:then|after that|followed by)\s+/)
      .map((step) => step.trim())
      .filter(Boolean);
  }

  // Parses one already-normalized segment. `ok` means the step can be
  // executed; a false `ok` still carries a note the console can show, so the
  // caller never has to invent the failure text. `count` is 0 for steps that
  // act on the whole fleet.
  function parseOrderStep(text, features, halfExtent) {
    const step = {
      ok: false,
      intent: "unknown",
      count: 0,
      target: null,
      wide: false,
      featureId: null,
      droneIds: [],
      label: "",
      summary: "",
      note: ""
    };

    const has = (pattern) => pattern.test(text);
    const tokens = text.split(" ");

    let intent = null;
    if (has(/\b(help|commands?|what can you do|examples?)\b/)) intent = "help";
    else if (has(/\b(recall|rtl|rtb|come home|come back|return home|return to base|return to the outposts?|return (?:(?:all|the)\s+)?(?:(?:drones?|fleet|aircraft|units?)\s+)?to\s+(?:base|the outposts?|home)|bring (?:the )?(?:drones?|fleet|aircraft|units?)?\s*home|head home|go home|stop and (?:come|return)(?: back)?)\b/)) intent = "recall";
    else if (has(/\b(resume|continue|carry on|return to (?:its|their) route|cancel (?:the )?task|abort(?: the)? task|start (?:the )?mission|begin (?:the )?mission|launch (?:the )?mission)\b/)) intent = "resume";
    else if (has(/\b(status|sitrep|situation report|what\s+s\s+(?:happening|going on)|what\s+is\s+(?:happening|going on)|how\s+s\s+(?:the\s+)?(?:fleet|drones?)|how\s+are\s+(?:the\s+)?(?:drones?|things)|how is the fleet|fleet health|battery status|battery level|battery percentage|low battery|how many (?:drones?|aircraft|units?)|number of drones|tell me about (?:the )?fleet|which map|what map|what is the fleet doing|what are the drones doing|report status|give me a report)\b/)) intent = "status";

    const counted = text.match(
      new RegExp("\\b(\\d{1,2}|" + ORDER_NUMBER_WORDS + ")\\s+(?:of\\s+)?(?:the\\s+)?(?:drones?|aircraft|units?|uavs?)\\b")
    );
    const countToken = counted && counted[1];
    const requested = countToken ? ORDER_WORD_NUMBERS[countToken] || Number(countToken) : 0;

    const droneIds = [];
    for (const match of text.matchAll(/\b(?:drone|d)\s*#?(\d{1,2})\b/g)) {
      const id = "D" + String(Number(match[1])).padStart(2, "0");
      if (droneIds.indexOf(id) < 0) droneIds.push(id);
    }
    step.droneIds = droneIds;

    const feature = matchOrderFeature(tokens, text, features);
    const compass = ORDER_COMPASS.find((dir) => text.indexOf(dir.id) >= 0) || null;
    const wide = has(/\b(?:whole|entire|full)\s+(?:area|sector|map|arena|field|ground)\b/) ||
      has(/\b(everything|all of it|wide area|search area|spread out)\b/) ||
      has(/\b(?:search|sweep|scan|cover|find)\s+(?:the\s+)?(?:area|map|arena|survivors?|people|victims|targets|hazards)\b/) ||
      has(/\b(?:start|begin)\s+(?:the\s+)?(?:search|sweep)\b/);
    const spread = halfExtent * 0.58;

    if (feature) {
      step.featureId = feature.id || null;
      step.label = feature.label || feature.id || "feature";
      step.target = { x: Number(feature.x) || 0, z: Number(feature.z) || 0 };
    } else if (compass) {
      step.label = compass.label;
      step.target = { x: compass.x * spread, z: compass.z * spread };
    } else if (wide) {
      step.label = "whole sector";
      step.target = { x: 0, z: 0 };
      step.wide = true;
    }

    // A named place implies a scan even when the order has no verb.
    if (!intent) intent = step.target || has(ORDER_SCAN_WORDS) ? "scan" : "unknown";
    step.intent = intent;

    if (intent === "help" || intent === "status" || intent === "recall" || intent === "resume") {
      step.ok = true;
      if (intent === "recall") step.summary = "Recall · whole fleet";
      else if (intent === "resume") step.summary = "Resume routes · tasked aircraft";
      else if (intent === "status") step.summary = "Fleet status · live simulation";
      return step;
    }
    if (intent === "unknown") {
      step.note = "No order recognised. Name a hazard, a compass sector, or ask for help.";
      return step;
    }

    if (!step.target) {
      step.label = "centre sector";
      step.target = { x: 0, z: 0 };
    }
    step.count = clamp(Math.round(step.droneIds.length || requested || (step.wide ? 4 : feature ? 2 : 3)), 1, ORDER_MAX_AIRCRAFT);
    step.ok = true;
    step.summary = "Scan · " + step.label + " · " + step.count + " aircraft";
    return step;
  }

  // A plain plan object. "then" chains steps: `steps` holds each one in the
  // order it should run, and the top-level fields mirror the first step so a
  // single-intent order reads exactly as it always did.
  function parseOrder(text, options = {}) {
    const raw = String(text == null ? "" : text).trim();
    const features = ensureArray(options.features);
    const halfExtent = Math.max(6, Number(options.halfExtent) || DEFAULT_WORLD.halfExtent);
    const normalized = raw
      .toLowerCase()
      .replace(/\bnortheast\b/g, "north east")
      .replace(/\bnorthwest\b/g, "north west")
      .replace(/\bsoutheast\b/g, "south east")
      .replace(/\bsouthwest\b/g, "south west")
      .replace(/[-_/]+/g, " ")
      .replace(/[^a-z0-9 ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

    const order = {
      ok: false,
      intent: "unknown",
      count: 0,
      target: null,
      wide: false,
      featureId: null,
      label: "",
      summary: "",
      note: "",
      steps: [],
      chain: false
    };
    if (!normalized) {
      order.note = "Type an order before sending it.";
      return order;
    }

    const steps = splitOrderSteps(normalized).map((step) => parseOrderStep(step, features, halfExtent));
    Object.assign(order, steps[0]);
    order.steps = steps;
    order.chain = steps.length > 1;

    const failed = steps.findIndex((step) => !step.ok);
    if (failed >= 0) {
      order.ok = false;
      order.intent = "unknown";
      order.note = (order.chain ? "Step " + (failed + 1) + " — " : "") + steps[failed].note;
      return order;
    }
    if (order.chain) {
      order.summary = "Chain · " + steps.length + " steps · " +
        steps.map((step) => (step.intent === "scan" ? step.label : step.intent)).join(" → ");
    }
    return order;
  }

  class DroneSystem {
    constructor(options = {}) {
      this.version = VERSION;
      this.config = Object.assign({}, DEFAULT_CONFIG, options.config || {});
      this.world = Object.assign({}, DEFAULT_WORLD, options.world || {});
      const posts = Object.assign({}, DEFAULT_POSTS, options.posts || {});
      this.main = posts.main || DEFAULT_POSTS.main;
      this.backup = posts.backup || DEFAULT_POSTS.backup;

      this.random = options.random || defaultRandom;
      this.heightAt = options.heightAt || (() => 0);
      this.buildings = options.buildings || (() => []);
      this.waterLevel = options.waterLevel || (() => 0);
      this.situation = options.situation || (() => ({}));
      this.dataTypeFor = options.dataTypeFor || (() => "terrain");
      this.log = options.log || options.logEvent || (() => {});
      this.audit = options.audit || (() => {});
      this.state = options.state || null;

      this.taskSeq = 0;
      this.stepAccumulator = 0;
    }

    get cfg() {
      return this.config;
    }

    get posts() {
      return { main: this.main, backup: this.backup };
    }

    clampToArena(v) {
      const extent = Math.max(1, (this.world.halfExtent || 39) - 2);
      return clamp(v, -extent, extent);
    }

    corridor() {
      const dx = this.backup.x - this.main.x;
      const dz = this.backup.z - this.main.z;
      const len = Math.hypot(dx, dz) || 1;
      const px = -dz / len;
      const pz = dx / len;
      return {
        dx, dz, len, px, pz,
        point(t, lane = 0) {
          return {
            x: clamp(this.mainX + dx * t + px * lane, this.minX, this.maxX),
            z: clamp(this.mainZ + dz * t + pz * lane, this.minZ, this.maxZ)
          };
        },
        tFor(x, z) {
          return ((x - this.mainX) * dx + (z - this.mainZ) * dz) / (len * len);
        },
        mainX: this.main.x,
        mainZ: this.main.z,
        minX: -(this.world.halfExtent - 2),
        maxX: this.world.halfExtent - 2,
        minZ: -(this.world.halfExtent - 2),
        maxZ: this.world.halfExtent - 2
      };
    }

    relayLane(i) {
      return ((i % 3) - 1) * 1.3;
    }

    createTask(type, options = {}) {
      return Object.assign({
        id: "T" + String(++this.taskSeq).padStart(4, "0"),
        type: type || "waypoint",
        status: "queued",
        hold: 0
      }, options);
    }

    enqueueTask(d, task) {
      if (!d) return null;
      const item = task && task.id ? task : this.createTask(task && task.type, task);
      d.taskQueue = ensureArray(d.taskQueue);
      d.taskQueue.push(item);
      d.waypoints = ensureArray(d.waypoints);
      d.waypoints.push({
        x: item.x,
        z: item.z,
        type: item.type,
        hold: item.hold || 0,
        featureId: item.featureId || null,
        taskId: item.id
      });
      return item;
    }

    nextTask(d) {
      if (!d || !d.taskQueue || !d.taskQueue.length) return null;
      return d.taskQueue[d.wpIndex % d.taskQueue.length] || null;
    }

    clearTasks(d) {
      if (!d) return;
      d.taskQueue = [];
      d.waypoints = [];
      d.wpIndex = 0;
      d.waypointTime = 0;
    }

    setMission(d, mission, waypoints, startIndex = 0) {
      if (!d) return;
      // Any planned mission replaces an operator task, so the off-route mark
      // lives exactly as long as the task does.
      d.operatorTask = null;
      d.mission = mission || "unassigned";
      d.waypoints = ensureArray(waypoints).slice();
      d.wpIndex = startIndex % Math.max(1, d.waypoints.length);
      d.waypointTime = 0;
      d.taskQueue = d.waypoints.map((wp, index) => this.createTask(wp.type || "waypoint", {
        x: wp.x,
        z: wp.z,
        hold: wp.hold || 0,
        featureId: wp.featureId || null,
        routeIndex: index
      }));
      d.lastSurveyFeature = null;
      d.rtlNotified = false;
    }

    // Area scan: the fleet mows the whole map instead of tracing one corridor.
    // Each aircraft owns one longitudinal slice of the post-to-post axis and
    // sweeps that slice from one side of the arena to the other and back, so
    // twelve aircraft cover twelve strips and, together, the whole battlefield.
    // Neighbours stay in adjacent slices the whole time, which keeps the relay
    // chain from MAIN to BACKUP closed at every point of the sweep.
    missionPlanFor(i, features = [], count = this.config.count) {
      const corridor = this.corridor();
      const lanes = Math.max(1, count);
      const t = (i + 0.5) / lanes;
      const reach = Math.max(3, (this.world.halfExtent || 39) - 4);
      // Launch on the corridor line, then cross the slice edge to edge and
      // return to the line, so every pass scans the full width of the slice.
      const sequence = [0, -reach, reach];
      // Uniform shape and no per-drone dwells: any lane that lingered would
      // drift out of formation and open the mesh.
      const waypoints = sequence.map((lane, k) => Object.assign(corridor.point(t, lane), {
        type: "scan",
        hold: 0,
        leg: k
      }));
      return { mission: "area scan", waypoints, startIndex: 0 };
    }

    assignMissions(drones = [], features = [], state = this.state) {
      const ctx = ensureState(state);
      const count = drones.length || this.config.count;
      for (const d of drones) {
        const plan = this.missionPlanFor(d.idx, features, count);
        this.setMission(d, plan.mission, plan.waypoints, plan.startIndex);
        const start = d.waypoints[d.wpIndex] || d.waypoints[0] || this.main;
        const next = d.waypoints[(d.wpIndex + 1) % d.waypoints.length] || this.main;
        const gh = this.heightAt(start.x, start.z);
        d.pos = d.pos || { x: 0, y: 1, z: 0 };
        d.pos.x = start.x;
        d.pos.z = start.z;
        d.pos.y = this.landingSurface(start.x, start.z) + this.config.landingClearance;
        d.cruiseAlt = gh + 5.2 + (d.idx % 4) * 0.7;
        d.heading = Math.atan2(next.z - start.z, next.x - start.x);
        d.autonomyMode = "takeoff";
        d.modeTime = d.idx * 0.18;
        d.flightTime = 0;
        d.windOffset = { x: 0, z: 0 };
        d.vel = { x: 0, y: 0, z: 0 };
        d.accel = { x: 0, z: 0 };
        d.airspeed = 0;
        d.bank = 0;
        d.pitch = 0;
        d.landed = false;
        d.touchdown = 0;
        d.downwash = 0;
        d.sinkRate = 0;
        d.avoidSide = d.idx % 2 ? 1 : -1;
        d.evadeUntil = 0;
        d.localQueue = [];
        d.deliveryDelay = 0;
        d.bufferedObservations = 0;
        d.obsAge = 1;
        d.obstacleState = "clear";
        if (!ctx.recall && !d.failed) d.status = d.status || "connected";
      }
    }

    // Operator dispatch: a named aircraft is sent to a point the human picked.
    // It goes through the same mission API the planner uses, so the task queue,
    // waypoint logic and local safety all behave exactly as they do on a planned
    // route. A hazard target is surveyed on arrival (the aircraft holds over it
    // and keeps re-observing); bare ground becomes a hold-and-scan station.
    dispatchTo(d, target = {}, feature = null) {
      if (!d) return null;
      const x = Number(target.x) || 0;
      const z = Number(target.z) || 0;
      const waypoint = feature
        ? { x, z, type: "survey", hold: 0, featureId: feature.id || null, leg: 0 }
        : { x, z, type: "scan", hold: 5, leg: 0 };
      const mission = feature ? "inspect " + (feature.label || feature.id || "hazard") : "manual task";
      this.setMission(d, mission, [waypoint], 0);
      d.operatorTask = { mission, featureId: feature ? feature.id || null : null };
      const grounded = d.landed || d.autonomyMode === "hold" ||
        d.autonomyMode === "landing" || d.autonomyMode === "failed";
      this.setAutonomyMode(d, grounded ? "takeoff" : "route");
      return { mission, waypoint, grounded, operatorTask: d.operatorTask };
    }

    // A dispatched task reports completion once: the survey rotation or the
    // hold at a scan point has finished. The console reads this flag to chain
    // a multi-step order, so it is never set for planned route legs.
    completeTask(d) {
      if (d && d.operatorTask) d.operatorTask.done = true;
    }

    // Hand the aircraft back to its planned lane after a task.
    resumeMission(d) {
      if (!d) return null;
      const plan = this.missionPlanFor(d.idx, [], this.config.count);
      this.setMission(d, plan.mission, plan.waypoints, plan.startIndex);
      const grounded = d.landed || d.autonomyMode === "hold" || d.autonomyMode === "landing";
      this.setAutonomyMode(d, grounded ? "takeoff" : "route");
      return plan;
    }

    resetMissionState(drones = [], features = [], state = this.state) {
      const ctx = ensureState(state);
      ctx.pendingObservations = [];
      for (const d of drones) d.localQueue = [];
      this.assignMissions(drones, features, ctx);
    }

    createDrones(count = this.config.count, features = [], state = this.state) {
      const drones = [];
      for (let i = 0; i < count; i++) {
        drones.push({
          id: "D" + String(i + 1).padStart(2, "0"),
          identity: "NEXUS-D" + String(i + 1).padStart(3, "0"),
          trusted: true,
          safetyMode: "nominal",
          idx: i,
          mission: "area scan",
          operatorTask: null,
          waypoints: [],
          taskQueue: [],
          wpIndex: 0,
          waypointTime: 0,
          lastSurveyFeature: null,
          autonomyMode: "takeoff",
          modeTime: 0,
          flightTime: 0,
          heading: 0,
          cruiseAlt: 5.4,
          rtlNotified: false,
          localQueue: [],
          deliveryDelay: 0,
          bufferedObservations: 0,
          obstacleState: "clear",
          windOffset: { x: 0, z: 0 },
          battery: Math.round(this.random() * 25 + 72),
          phase: this.random() * TAU,
          failed: false,
          failedAt: 0,
          hops: null,
          connected: false,
          group: null,
          leader: false,
          status: "connected",
          obsAge: 1,
          pos: { x: 0, y: 1, z: 0 },
          vel: { x: 0, y: 0, z: 0 },
          accel: { x: 0, z: 0 },
          airspeed: 0,
          bank: 0,
          pitch: 0,
          landed: false,
          touchdown: 0,
          downwash: 0,
          sinkRate: 0,
          avoidSide: i % 2 ? 1 : -1,
          evadeUntil: 0,
          trafficConflicts: 0
        });
      }
      const ctx = ensureState(state);
      this.assignMissions(drones, features, ctx);
      if (ctx && Array.isArray(ctx.drones)) ctx.drones = drones;
      return drones;
    }

    setAutonomyMode(d, mode) {
      if (!d || d.autonomyMode === mode) return;
      d.autonomyMode = mode;
      d.modeTime = 0;
      // Leaving the pad spins the props back up; only parked modes stay grounded.
      if (mode !== "hold" && mode !== "landing" && mode !== "failed") d.landed = false;
    }

    nearestPost(d) {
      if (!d) return this.main;
      const mainDist = Math.hypot(d.pos.x - this.main.x, d.pos.z - this.main.z);
      const backupDist = Math.hypot(d.pos.x - this.backup.x, d.pos.z - this.backup.z);
      return mainDist <= backupDist ? this.main : this.backup;
    }

    // Parking is planned, not improvised. Each aircraft owns one slot on one
    // pad, and the slots are spread around a ring that stays inside the deck
    // with room for the airframe, so a full recall can put the whole fleet down
    // without two aircraft converging on the same spot or landing beside the pad.
    parkPost(d) {
      return ((d && d.idx) || 0) % 2 === 0 ? this.main : this.backup;
    }

    parkSlot(d) {
      const slots = this.config.parkSlots;
      return Math.floor(((d && d.idx) || 0) / 2) % slots;
    }

    parkTarget(d) {
      const post = this.parkPost(d);
      const slots = this.config.parkSlots;
      const a = (this.parkSlot(d) / slots) * TAU + Math.PI / slots;
      const r = this.config.parkRadius;
      return {
        x: post.x + Math.cos(a) * r,
        z: post.z + Math.sin(a) * r,
        heading: a,
        post
      };
    }

    // Probe the corridor ahead rather than a single point in front of the nose.
    // A real avoidance layer sees the structure early enough to turn, then has
    // three probe distances to notice that it is still closing on the corner.
    pathBlockedAhead(d, ux, uz) {
      const margin = this.config.obstacleMargin;
      const look = this.config.lookahead;
      for (const t of [0.45, 0.8, 1.0]) {
        const testX = d.pos.x + ux * look * t;
        const testZ = d.pos.z + uz * look * t;
        for (const b of this.buildings()) {
          if (d.pos.y > this.heightAt(b.x, b.z) + b.h + margin) continue;
          if (Math.abs(testX - b.x) < b.w / 2 + margin &&
              Math.abs(testZ - b.z) < b.d / 2 + margin) return true;
        }
      }
      return false;
    }

    // Steer-to-avoid: keep the smallest heading change that clears the wall.
    // The chosen side is remembered so the aircraft commits to one detour
    // instead of oscillating left/right in front of a building.
    steerAroundObstacles(d, dx, dz) {
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      if (!this.pathBlockedAhead(d, ux, uz)) return { x: dx, z: dz };
      const preferred = d.avoidSide || (d.idx % 2 ? 1 : -1);
      for (const step of [0.4, 0.8, 1.2, 1.6, 2.0]) {
        for (const side of [preferred, -preferred]) {
          const a = step * side;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          const nx = ux * ca - uz * sa;
          const nz = ux * sa + uz * ca;
          if (!this.pathBlockedAhead(d, nx, nz)) {
            d.avoidSide = side;
            return { x: nx * len, z: nz * len };
          }
        }
      }
      d.avoidSide = preferred;
      return { x: -uz * len * preferred, z: ux * len * preferred };
    }

    // Wind is a mean vector plus gusts, and every airframe carries its own
    // turbulence phase, so the fleet sways individually instead of in lockstep.
    gustVector(d, sit, time) {
      const cfg = this.config;
      const t = time || 0;
      const base = sit && sit.wind ? sit.wind : { x: 0, z: 0 };
      const gust = 0.7 + 0.3 * Math.sin(t * 0.31 + d.phase) * Math.sin(t * 0.11 + d.phase * 0.5);
      const turb = (seed) => (
        Math.sin(t * 1.9 + seed) * 0.55 +
        Math.sin(t * 3.7 + seed * 1.7) * 0.3 +
        Math.sin(t * 6.1 + seed * 2.3) * 0.15
      ) * cfg.turbulence;
      return {
        x: base.x * cfg.windDrift * gust + turb(d.phase),
        z: base.z * cfg.windDrift * gust + turb(d.phase + 2.1)
      };
    }

    // Local traffic deconfliction. Nearby aircraft inside the keep-out ring
    // push the guidance solution apart; a close pass commits a short evasive
    // turn so the pair visibly breaks the conflict and the event is audited.
    separationSteer(d, state = this.state) {
      const cfg = this.config;
      const ctx = ensureState(state);
      const radius = cfg.separationRadius;
      let sx = 0;
      let sz = 0;
      let conflict = false;
      for (const o of ensureArray(ctx.drones)) {
        if (o === d || o.failed) continue;
        if (Math.abs(d.pos.y - o.pos.y) > 2.2) continue;
        const ox = d.pos.x - o.pos.x;
        const oz = d.pos.z - o.pos.z;
        const dist = Math.hypot(ox, oz);
        if (dist > radius) continue;
        // Both keep out of each other's way, but the higher index yields more:
        // a deterministic right-of-way rule stops the pair from mirroring the
        // same sidestep into each other.
        const yieldFactor = d.idx < o.idx ? 0.45 : 1;
        const nx = dist < 1e-3 ? Math.cos(d.idx * 1.7) : ox / dist;
        const nz = dist < 1e-3 ? Math.sin(d.idx * 1.7) : oz / dist;
        const weight = (1 - dist / radius) * yieldFactor;
        sx += nx * weight;
        sz += nz * weight;
        if (dist < cfg.trafficConflict) {
          conflict = true;
          if ((ctx.time || 0) >= (d.evadeUntil || 0)) {
            d.evadeUntil = (ctx.time || 0) + cfg.evadeSeconds;
            d.trafficConflicts = (d.trafficConflicts || 0) + 1;
            ctx.stats = ctx.stats || {};
            ctx.stats.trafficConflicts = (ctx.stats.trafficConflicts || 0) + 1;
            this.audit("DRONE", "evade", d.id + " · traffic conflict with " + o.id);
          }
        }
      }
      const evading = (ctx.time || 0) < (d.evadeUntil || 0);
      if (evading) {
        sx *= 1.8;
        sz *= 1.8;
      }
      d.separation = conflict;
      d.evading = evading;
      return { x: sx, z: sz, conflict };
    }

    // Velocity-target tracker with acceleration, speed and yaw-rate limits.
    // This is the piece that turns a waypoint command into flight: speed builds
    // up, the nose follows the velocity vector, and the airframe banks into the
    // turn from its lateral acceleration.
    applyFlight(d, vx, vz, dt) {
      const cfg = this.config;
      const step = Math.max(dt, 0.0001);
      d.vel = d.vel || { x: 0, y: 0, z: 0 };
      d.accel = d.accel || { x: 0, z: 0 };
      const requested = Math.hypot(vx, vz);
      if (requested > cfg.maxSpeed) {
        vx = (vx / requested) * cfg.maxSpeed;
        vz = (vz / requested) * cfg.maxSpeed;
      }
      let ax = (vx - d.vel.x) / step;
      let az = (vz - d.vel.z) / step;
      const amag = Math.hypot(ax, az);
      if (amag > cfg.maxAccel) {
        ax = (ax / amag) * cfg.maxAccel;
        az = (az / amag) * cfg.maxAccel;
      }
      d.vel.x += ax * dt;
      d.vel.z += az * dt;
      d.accel.x = ax;
      d.accel.z = az;
      const rawX = d.pos.x + d.vel.x * dt;
      const rawZ = d.pos.z + d.vel.z * dt;
      d.pos.x = this.clampToArena(rawX);
      d.pos.z = this.clampToArena(rawZ);
      if (d.pos.x !== rawX) d.vel.x *= -0.15;
      if (d.pos.z !== rawZ) d.vel.z *= -0.15;
      const ground = Math.hypot(d.vel.x, d.vel.z);
      if (ground > 0.06) {
        const target = Math.atan2(d.vel.z, d.vel.x);
        const delta = ((target - d.heading + Math.PI * 3) % TAU) - Math.PI;
        const limit = cfg.maxYawRate * dt * (0.6 + 0.4 * Math.min(1, ground / cfg.cruiseSpeed));
        d.heading += clamp(delta, -limit, limit);
      }
      const sinH = Math.sin(d.heading);
      const cosH = Math.cos(d.heading);
      const lateral = -ax * sinH + az * cosH;
      const forward = ax * cosH + az * sinH;
      const bankTarget = clamp(Math.atan2(lateral, 9.81) * 1.8, -0.62, 0.62);
      const pitchTarget = clamp(-Math.atan2(forward, 9.81) * 1.4, -0.32, 0.32);
      d.bank = lerp(d.bank || 0, bankTarget, clamp(dt * 5, 0, 1));
      d.pitch = lerp(d.pitch || 0, pitchTarget, clamp(dt * 4, 0, 1));
      d.airspeed = ground;
      return ground;
    }

    // Rate-limited climb and descent, so altitude changes are flown rather than
    // interpolated. Hovering still costs power, but climbing costs more.
    applyAltitude(d, targetY, dt, climb = this.config.climbRate, sink = this.config.descentRate) {
      d.vel = d.vel || { x: 0, y: 0, z: 0 };
      const want = clamp((targetY - d.pos.y) * 1.8, -sink, climb);
      d.vel.y = lerp(d.vel.y || 0, want, clamp(dt * 3.2, 0, 1));
      d.pos.y += d.vel.y * dt;
    }

    // Landings happen on the outpost pads, which stand about 0.18 above the
    // terrain, so the resting surface there is the pad top, not the ground.
    landingSurface(x, z) {
      const r = this.config.padRadius;
      for (const post of [this.main, this.backup]) {
        if (Math.hypot(x - post.x, z - post.z) <= r) {
          return this.heightAt(post.x, post.z) + this.config.padTop;
        }
      }
      return this.heightAt(x, z);
    }

    // Ground effect: inside the last couple of metres the aircraft flares,
    // trading descent rate for a soft contact, and the wash it throws starts
    // kicking dust off the pad. Returns true on the frame it touches down.
    land(d, dt) {
      if (!d || d.landed) return false;
      const cfg = this.config;
      const g = this.landingSurface(d.pos.x, d.pos.z);
      const clearance = cfg.landingClearance;
      const height = Math.max(0, d.pos.y - g - clearance);
      const flare = clamp(height / cfg.flareHeight, 0, 1);
      const sink = lerp(cfg.touchdownSink, cfg.descentRate, flare);
      d.sinkRate = sink;
      d.vel.y = -sink;
      d.pos.y = Math.max(g + clearance, d.pos.y - sink * dt);
      d.downwash = clamp((sink / cfg.descentRate) * (1 - flare), 0, 1);
      if (height <= 0.04) {
        this.touchDown(d, sink);
        return true;
      }
      return false;
    }

    // Contact: the skids compress, the airframe levels and the props begin to
    // unwind. `touchdown` decays in updateAutonomy and drives the visual dip.
    touchDown(d, sink) {
      const cfg = this.config;
      d.landed = true;
      d.touchdown = clamp(0.4 + (sink / cfg.descentRate) * 0.6, 0.25, 1);
      d.downwash = Math.max(d.downwash || 0, d.touchdown);
      d.vel.x = 0;
      d.vel.z = 0;
      d.vel.y = 0;
      d.airspeed = 0;
      d.bank = 0;
      d.pitch = 0;
      d.obstacleState = "parked";
    }

    // A stopped aircraft keeps a little momentum, then settles. Used by hold,
    // emergency descent and landing so nothing snaps to a halt.
    settleDrone(d, dt, damping = 2.2) {
      d.vel = d.vel || { x: 0, y: 0, z: 0 };
      d.accel = d.accel || { x: 0, z: 0 };
      d.vel.x = lerp(d.vel.x, 0, clamp(dt * damping, 0, 1));
      d.vel.z = lerp(d.vel.z, 0, clamp(dt * damping, 0, 1));
      d.accel.x = 0;
      d.accel.z = 0;
      d.pos.x = this.clampToArena(d.pos.x + d.vel.x * dt);
      d.pos.z = this.clampToArena(d.pos.z + d.vel.z * dt);
      d.airspeed = Math.hypot(d.vel.x, d.vel.z);
      d.bank = lerp(d.bank || 0, 0, clamp(dt * 3, 0, 1));
      d.pitch = lerp(d.pitch || 0, 0, clamp(dt * 3, 0, 1));
    }

    lineOfSightBlocked(d, f, state = this.state) {
      if (!d || !f) return true;
      const ctx = ensureState(state);
      const wl = ctx.terrain ? ctx.terrain.waterLevel : this.waterLevel();
      const groundY = Math.max(this.heightAt(f.x, f.z), wl * 0.9);
      const steps = 6;
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        const x = d.pos.x + (f.x - d.pos.x) * t;
        const z = d.pos.z + (f.z - d.pos.z) * t;
        const rayY = d.pos.y + (groundY + 0.35 - d.pos.y) * t;
        if (this.heightAt(x, z) > rayY - 0.2) return true;
        for (const b of ctx.terrain ? ensureArray(ctx.terrain.buildings) : this.buildings()) {
          if (Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2 &&
              rayY < this.heightAt(b.x, b.z) + b.h + 0.25) return true;
        }
      }
      return false;
    }

    canObserve(d, f, range, fov, state = this.state) {
      if (!d || !f || d.failed || !d.trusted) return false;
      if (d.autonomyMode === "hold" || d.autonomyMode === "landing" || d.autonomyMode === "failed") return false;
      const fRadius = f.r || 0;
      if (Math.hypot(d.pos.x - f.x, d.pos.z - f.z) > range + fRadius * 0.35) return false;
      const bearing = Math.atan2(f.z - d.pos.z, f.x - d.pos.x);
      const halfFov = (fov * Math.PI / 180) / 2;
      if (angleBetween(bearing, d.heading) > halfFov) return false;
      return !this.lineOfSightBlocked(d, f, state);
    }

    observationChannel(d) {
      return d && d.idx % 5 === 0 ? "bulk" : "telemetry";
    }

    queueObservation(record, source, state = this.state) {
      if (!record || !source) return null;
      const ctx = ensureState(state);
      const channels = ctx.channels || {};
      const ch = channels[record.channel] || channels.telemetry || { latency: 0 };
      const hops = source.hops === null || source.hops === undefined ? 4 : source.hops;
      const delay = this.config.mapSyncStep * 0.7 +
        ch.latency * 4 * (1 + hops * 0.5) + (source.idx % 3) * 0.12;
      const queued = Object.assign({}, record, { deliverAt: ctx.time + delay });
      ctx.pendingObservations = ensureArray(ctx.pendingObservations);
      ctx.pendingObservations.push(queued);
      if (ctx.pendingObservations.length > this.config.maxPending) ctx.pendingObservations.shift();
      source.deliveryDelay = delay;
      return queued;
    }

    applyObservation(record, state = this.state) {
      const ctx = ensureState(state);
      const features = ensureArray(ctx.features);
      const f = features.find((x) => x.id === record.featureId);
      ctx.stats = ctx.stats || {};
      if (!f || record.expiresAt <= ctx.time) {
        ctx.stats.expiredObservations = (ctx.stats.expiredObservations || 0) + 1;
        return false;
      }
      const epoch = ctx.coordination ? ctx.coordination.epoch : 1;
      if (record.epoch !== epoch) {
        ctx.stats.staleRejected = (ctx.stats.staleRejected || 0) + 1;
        return false;
      }
      f.observedAt = record.at;
      f.observers = record.observers.length;
      f.confidence = record.confidence;
      f.fused = record.observers.length >= 2;
      f.sourceDrone = record.source;
      f.observationId = record.id;
      f.dataType = record.dataType;
      ctx.observations = ensureArray(ctx.observations);
      ctx.observations.push(record);
      if (ctx.observations.length > this.config.maxObservations) ctx.observations.shift();
      ctx.stats.deliveredObservations = (ctx.stats.deliveredObservations || 0) + 1;
      const delay = Math.max(0, (Number.isFinite(ctx.time) ? ctx.time : (record.at || 0)) - (record.at || 0));
      ctx.stats.deliveryDelaySum = (ctx.stats.deliveryDelaySum || 0) + delay;
      if (ctx.stats.firstDetectionAt === null || ctx.stats.firstDetectionAt === undefined) {
        ctx.stats.firstDetectionAt = Number.isFinite(ctx.time) ? ctx.time : record.at;
      }
      return true;
    }

    updateMapFeatures(dt, state = this.state) {
      const ctx = ensureState(state);
      const sit = this.situation();
      const hazardTypes = { fire: true, flood: true, hotspot: true, hazard: true };
      const now = ctx.time || 0;

      // Physical feature motion is continuous; shared-map truth is refreshed
      // only when a routed observation is actually delivered.
      for (const f of ensureArray(ctx.features)) {
        if (sit.wind && (f.type === "smoke" || f.type === "fire" || f.type === "hotspot")) {
          const k = Math.min(6, now * 0.05);
          f.x = this.clampToArena(f.homeX + sit.wind.x * k);
          f.z = this.clampToArena(f.homeZ + sit.wind.z * k);
        } else if (sit.drift && (f.type === "survivor" || f.type === "vehicle")) {
          const wave = now * 0.11 + f.phase;
          f.x = this.clampToArena(f.homeX + Math.cos(wave) * 2.5);
          f.z = this.clampToArena(f.homeZ + Math.sin(wave * 0.8) * 2.5);
        } else {
          f.x = f.homeX;
          f.z = f.homeZ;
        }
      }

      ctx.mapSyncAcc = (ctx.mapSyncAcc || 0) + dt * (sit.sync || 1);
      let syncTick = false;
      if (ctx.mapSyncAcc >= this.config.mapSyncStep) {
        ctx.mapSyncAcc -= this.config.mapSyncStep;
        syncTick = true;
      }

      if (syncTick) {
        const range = this.config.sensorRange * sit.sensor * (sit.night ? 0.86 : 1);
        const fov = this.config.sensorFov * (sit.night ? 0.82 : 1);
        const active = ensureArray(ctx.activeDrones.length ? ctx.activeDrones : ctx.drones);
        const allDrones = ensureArray(ctx.drones);

        for (const f of ensureArray(ctx.features)) {
          const observerIds = [];
          for (const d of active) {
            if (this.canObserve(d, f, range, fov, ctx)) observerIds.push(d.id);
          }
          if (!observerIds.length) continue;

          const source = allDrones.find((d) => d.id === observerIds[0]);
          if (!source) continue;
          const channel = this.observationChannel(source);
          const confidence = Math.round(clamp(
            76 + observerIds.length * 7 + (sit.sensor - 0.6) * 18 + Math.sin(f.phase) * 3,
            55, 99
          ));
          const at = Math.round(now * 10) / 10;
          ctx.obsSeq = (ctx.obsSeq || 0) + 1;
          const record = {
            id: "O" + String(ctx.obsSeq).padStart(4, "0"),
            featureId: f.id,
            source: source.id,
            observers: observerIds.slice(),
            at,
            x: Math.round(f.x * 10) / 10,
            z: Math.round(f.z * 10) / 10,
            confidence,
            dataType: this.dataTypeFor(f.type),
            status: observerIds.length >= 2 ? "confirmed" : "provisional",
            expiresAt: Math.round((now + this.config.observationTtl) * 10) / 10,
            channel,
            epoch: ctx.coordination ? ctx.coordination.epoch : 1
          };
          ctx.stats = ctx.stats || {};
          ctx.stats.observations = (ctx.stats.observations || 0) + 1;
          if (source.connected && source.hops !== null) {
            this.queueObservation(record, source, ctx);
          } else {
            source.localQueue = ensureArray(source.localQueue);
            source.localQueue.push(record);
            if (source.localQueue.length > this.config.maxLocalQueue) source.localQueue.shift();
            source.bufferedObservations = source.localQueue.length;
          }
        }

        // A restored route flushes the onboard buffer, but records still pay
        // the channel delay so reconnection is visible, not instantaneous.
        for (const d of active) {
          if (!d.connected || !ensureArray(d.localQueue).length) continue;
          const held = d.localQueue.splice(0, d.localQueue.length);
          d.bufferedObservations = 0;
          for (const record of held) this.queueObservation(record, d, ctx);
        }

        ctx.pendingObservations = ensureArray(ctx.pendingObservations);
        for (let i = ctx.pendingObservations.length - 1; i >= 0; i--) {
          const record = ctx.pendingObservations[i];
          if (now < record.deliverAt) continue;
          ctx.pendingObservations.splice(i, 1);
          this.applyObservation(record, ctx);
        }
      }

      for (const f of ensureArray(ctx.features)) {
        f.age = Math.max(0, now - f.observedAt);
        f.liveState = f.age <= sit.liveFor ? "live" : f.age <= sit.staleFor ? "stale" : "lost";
        f.confidence = Math.round(clamp(
          f.confidence - Math.max(0, f.age - sit.liveFor) * 1.1, 42, 99
        ));
        f.expiresAt = f.observedAt + this.config.observationTtl;
        if (sit.spread && hazardTypes[f.type]) {
          const grow = f.liveState === "live" ? 0.022 : sit.spread;
          f.r = Math.min(f.baseR * 2.2, f.r + grow * Math.max(dt, 0));
        } else {
          f.r = f.baseR;
        }
      }
    }

    // Fixed-timestep advance. Real time is scaled by the speed preset and then
    // consumed in whole steps, so 4× flies the same dynamics as 1× (it just
    // buys more simulated seconds per real second) and a 20 fps display flies
    // the same aircraft as a 120 fps one. One frame may only run maxSubsteps
    // steps: a stall or a background tab drops simulated time instead of
    // queueing a backlog that would then run at once.
    advance(dt, speed = 1, stepFn = null, state = this.state) {
      const step = this.config.simStep;
      const maxSteps = Math.max(1, this.config.maxSubsteps || 1);
      const scale = Math.max(0, Number(speed) || 0);
      const run = typeof stepFn === "function"
        ? stepFn
        : (h) => this.updateAutonomy(h, state);
      const budget = step * maxSteps;
      this.stepAccumulator = (this.stepAccumulator || 0) +
        Math.max(0, Number(dt) || 0) * scale;
      if (this.stepAccumulator > budget) this.stepAccumulator = budget;
      let steps = 0;
      // The epsilon keeps float drift from swallowing the step that lands
      // exactly on a frame boundary (1/30 s is not 2/60 s in binary).
      while (this.stepAccumulator + 1e-9 >= step && steps < maxSteps) {
        run(step);
        this.stepAccumulator -= step;
        steps++;
      }
      return steps;
    }

    updateAutonomy(dt, state = this.state) {
      const ctx = ensureState(state);
      const sit = this.situation();
      const reserveLimit = ctx.safety && ctx.safety.reserve !== undefined
        ? ctx.safety.reserve
        : this.config.batteryReserve;

      for (const d of ensureArray(ctx.drones)) {
        const gh = this.heightAt(d.pos.x, d.pos.z);
        d.vel = d.vel || { x: 0, y: 0, z: 0 };
        d.accel = d.accel || { x: 0, z: 0 };
        d.obstacleState = d.landed ? "parked" : "clear";
        // Compression and rotor wash fade on their own timers.
        d.touchdown = Math.max(0, (d.touchdown || 0) - dt * 4.2);
        d.downwash = Math.max(0, (d.downwash || 0) - dt * 1.1);

        // Local safety always outranks mission intent and higher layers.
        if (d.failed) {
          this.setAutonomyMode(d, "failed");
          this.settleDrone(d, dt, 1.4);
          this.land(d, dt);
          continue;
        }
        if (!d.trusted) {
          this.setAutonomyMode(d, "hold");
          this.settleDrone(d, dt, 2.6);
          d.pos.y = Math.max(d.pos.y, gh + 2.2);
          d.vel.y = 0;
          continue;
        }

        const reserve = d.battery <= reserveLimit;
        if ((reserve || ctx.recall || (!d.connected && !d.group)) &&
            (d.autonomyMode === "route" || d.autonomyMode === "survey" || d.autonomyMode === "takeoff")) {
          this.setAutonomyMode(d, "rtl");
          if (!d.rtlNotified) {
            d.rtlNotified = true;
            const reason = reserve ? "Battery reserve reached" : ctx.recall ? "Safe recall received" : "Lost link";
            this.log(reason + " · " + d.id + " returning to its outpost pad", "warn");
            this.audit("DRONE", "rtl", d.id + " · " + (reserve ? "reserve" : ctx.recall ? "manual recall" : "lost link"));
            if (ctx.stats) ctx.stats.rtlEvents = (ctx.stats.rtlEvents || 0) + 1;
          }
        }

        d.modeTime += dt;
        const flying = d.autonomyMode !== "hold" && d.autonomyMode !== "landing" && d.autonomyMode !== "failed";
        if (flying) d.flightTime = (d.flightTime || 0) + dt;

        if (d.autonomyMode === "takeoff") {
          const k = clamp(d.modeTime / this.config.takeoffSeconds, 0, 1);
          d.pos.y = lerp(this.landingSurface(d.pos.x, d.pos.z) + this.config.landingClearance, d.cruiseAlt, k);
          if (k >= 1) this.setAutonomyMode(d, "route");
        } else if (d.autonomyMode === "route" || d.autonomyMode === "survey") {
          if (d.autonomyMode === "survey") {
            d.heading += dt * 0.42;
            if (d.modeTime >= this.config.surveySeconds) {
              this.completeTask(d);
              d.wpIndex = (d.wpIndex + 1) % Math.max(1, d.waypoints.length);
              d.waypointTime = 0;
              this.setAutonomyMode(d, "route");
            }
          } else {
            const wp = d.waypoints[d.wpIndex % Math.max(1, d.waypoints.length)];
            let dx = wp.x - d.pos.x;
            let dz = wp.z - d.pos.z;
            const dist = Math.hypot(dx, dz);
            if (dist < 0.9 && wp.hold) {
              d.waypointTime += dt;
              d.heading += dt * 0.12;
              if (d.waypointTime >= wp.hold) {
                this.completeTask(d);
                d.wpIndex = (d.wpIndex + 1) % d.waypoints.length;
                d.waypointTime = 0;
              }
            } else if (dist < 0.9) {
              d.waypointTime = 0;
              if (wp.type === "survey") {
                d.lastSurveyFeature = wp.featureId || null;
                this.setAutonomyMode(d, "survey");
              } else {
                d.wpIndex = (d.wpIndex + 1) % d.waypoints.length;
              }
            } else {
              const cfg = this.config;
              // Cascaded position guidance: distance becomes a velocity
              // setpoint with a braking curve, so the aircraft slows into the
              // waypoint instead of overshooting it at cruise speed.
              const closing = Math.sqrt(2 * cfg.maxAccel * Math.max(0, dist - 0.8));
              const desiredSpeed = Math.min(cfg.cruiseSpeed, closing) *
                (d.battery < reserveLimit + 10 ? 0.78 : 1);
              const desired = { x: dx / dist, z: dz / dist };
              const steered = this.steerAroundObstacles(d, desired.x, desired.z);
              const steeringLength = Math.hypot(steered.x, steered.z) || 1;
              const separ = this.separationSteer(d, ctx);
              const gust = this.gustVector(d, sit, ctx.time);
              d.obstacleState = steered.x !== desired.x || steered.z !== desired.z
                ? "avoiding structure"
                : d.pos.y - gh < 1.4
                  ? "terrain clearance"
                  : separ.conflict ? "traffic give-way" : "clear";
              d.windOffset.x += (gust.x - d.windOffset.x) * clamp(dt * 1.2, 0, 1);
              d.windOffset.z += (gust.z - d.windOffset.z) * clamp(dt * 1.2, 0, 1);
              this.applyFlight(
                d,
                (steered.x / steeringLength) * desiredSpeed + separ.x * cfg.separationGain + gust.x,
                (steered.z / steeringLength) * desiredSpeed + separ.z * cfg.separationGain + gust.z,
                dt
              );
              this.applyAltitude(d, Math.max(d.cruiseAlt, gh + 2.2), dt);
            }
          }
        } else if (d.autonomyMode === "rtl" || d.autonomyMode === "landing") {
          const spot = this.parkTarget(d);
          const dx = spot.x - d.pos.x;
          const dz = spot.z - d.pos.z;
          const dist = Math.hypot(dx, dz);
          if (dist > this.config.padApproach && d.autonomyMode === "rtl") {
            const approach = this.config.padApproach;
            const closing = Math.sqrt(2 * this.config.maxAccel * Math.max(0, dist - approach));
            const speed = Math.min(this.config.cruiseSpeed * 1.15, closing);
            this.applyFlight(d, (dx / dist) * speed, (dz / dist) * speed, dt);
            this.applyAltitude(d, Math.max(gh + 2, d.cruiseAlt * 0.55), dt);
          } else {
            this.setAutonomyMode(d, "landing");
            this.settleDrone(d, dt, 2.4);
            // Turn nose-out on the slot so the parked fleet reads as a formation.
            const headErr = ((spot.heading - d.heading + Math.PI * 3) % TAU) - Math.PI;
            d.heading += clamp(headErr, -this.config.maxYawRate * dt, this.config.maxYawRate * dt);
            if (this.land(d, dt)) {
              this.setAutonomyMode(d, "hold");
              if (!ctx.recall && !reserve) d.rtlNotified = false;
            }
          }
        }

        d.pos.y = Math.max(d.pos.y, this.landingSurface(d.pos.x, d.pos.z) + this.config.landingClearance);
        if (d.autonomyMode !== "landing" && d.autonomyMode !== "hold") {
          // Endurance tracks airspeed and climb: fast and high work costs more
          // than a slow survey pass, so returns are driven by how it was flown.
          const load = 0.55 +
            0.45 * Math.pow((d.airspeed || 0) / this.config.cruiseSpeed, 2) +
            Math.max(0, d.vel.y || 0) * 0.12;
          d.battery = Math.max(14, d.battery - dt * this.config.enduranceDrain * load);
        }
        d.obsAge = ctx.time ? Math.max(0, ctx.time - (d.lastObservationAt || 0)) : d.obsAge || 1;
      }
    }

    failDrone(d, state = this.state, time = 0) {
      if (!d) return;
      d.failed = true;
      d.failedAt = time || 0;
      d.trusted = true;
      d.localQueue = [];
      this.setAutonomyMode(d, "failed");
      this.audit("DRONE", "fail", d.id + " emergency landing");
    }

    restoreDrone(d) {
      if (!d) return;
      d.failed = false;
      d.failedAt = 0;
      d.localQueue = [];
      d.bufferedObservations = 0;
      d.rtlNotified = false;
      this.setAutonomyMode(d, "takeoff");
    }

    isolateDrone(d) {
      if (!d) return;
      d.trusted = false;
      d.localQueue = [];
      this.setAutonomyMode(d, "hold");
    }

    trustDrone(d) {
      if (!d) return;
      d.trusted = true;
      this.setAutonomyMode(d, "route");
    }

    recallAll(state = this.state) {
      const ctx = ensureState(state);
      ctx.recall = true;
      ctx.recallStart = ctx.time || 0;
    }

    releaseRecall(state = this.state) {
      const ctx = ensureState(state);
      ctx.recall = false;
      for (const d of ensureArray(ctx.drones)) d.rtlNotified = false;
    }

    radioLineBlocked(a, b, idA, idB, state = this.state) {
      const ctx = ensureState(state);
      if (!ctx.terrain) return false;
      const postA = idA === "MAIN" || idA === "BKUP";
      const postB = idB === "MAIN" || idB === "BKUP";
      if (!postA && a.y < this.heightAt(a.x, a.z) + 1.5) return false;
      if (!postB && b.y < this.heightAt(b.x, b.z) + 1.5) return false;
      const ay = a.y + (postA ? 3.2 : 0.8);
      const by = b.y + (postB ? 3.2 : 0.8);
      const steps = 8;
      for (let s = 1; s < steps; s++) {
        const t = s / steps;
        const x = lerp(a.x, b.x, t);
        const z = lerp(a.z, b.z, t);
        const rayY = lerp(ay, by, t);
        if (this.heightAt(x, z) > rayY - 0.4) return true;
        for (const building of ensureArray(ctx.terrain.buildings)) {
          if (Math.abs(x - building.x) < building.w / 2 + 0.3 &&
              Math.abs(z - building.z) < building.d / 2 + 0.3 &&
              rayY < this.heightAt(building.x, building.z) + building.h + 0.3) return true;
        }
      }
      return false;
    }

    // A run's verdict in one object: how much of the hazard picture the fleet is
    // actually holding under live observation, how fresh that picture is, and
    // what the counters say the effort cost. The view renders this rather than
    // recomputing it, so the panel and the run export cannot disagree.
    outcomes(state = this.state) {
      const ctx = ensureState(state);
      const sit = this.situation() || {};
      const liveFor = Number.isFinite(sit.liveFor) ? sit.liveFor : 7;
      const staleFor = Number.isFinite(sit.staleFor) ? sit.staleFor : liveFor * 2;
      const now = Number.isFinite(ctx.time) ? ctx.time : 0;
      const features = ensureArray(ctx.features);
      const stats = ctx.stats || {};
      let live = 0;
      let stale = 0;
      let lost = 0;
      let ageSum = 0;
      for (const f of features) {
        const age = Number.isFinite(f.age) ? f.age : Math.max(0, now - (f.observedAt || 0));
        ageSum += age;
        const shown = f.liveState || (age <= liveFor ? "live" : age <= staleFor ? "stale" : "lost");
        if (shown === "live") live++;
        else if (shown === "stale") stale++;
        else lost++;
      }
      const hazards = features.length;
      const gaps = stale + lost;
      return {
        hazards,
        live,
        stale,
        lost,
        gaps,
        coverage: hazards ? Math.round((live / hazards) * 100) / 100 : 1,
        meanAge: hazards ? Math.round((ageSum / hazards) * 10) / 10 : 0,
        detected: stats.observations || 0,
        expired: stats.expiredObservations || 0,
        staleRejected: stats.staleRejected || 0,
        conflicts: stats.trafficConflicts || 0,
        rtlEvents: stats.rtlEvents || 0
      };
    }

    buildFleetSummary(drones = []) {
      return drones.map((d) => ({
        id: d.id,
        identity: d.identity,
        mission: d.mission,
        mode: d.autonomyMode,
        battery: Math.round(d.battery),
        waypointCount: ensureArray(d.waypoints).length,
        currentWaypoint: d.wpIndex,
        flightTime: Math.round((d.flightTime || 0) * 10) / 10,
        obstacleState: d.obstacleState,
        airspeed: Math.round((d.airspeed || 0) * 10) / 10,
        bank: Math.round((d.bank || 0) * 180 / Math.PI),
        trafficConflicts: d.trafficConflicts || 0,
        operatorTask: d.operatorTask ? d.operatorTask.mission : null,
        buffered: ensureArray(d.localQueue).length,
        connected: !!d.connected,
        trusted: !!d.trusted,
        failed: !!d.failed
      }));
    }
  }

  function createDroneSystem(options) {
    return new DroneSystem(options);
  }

  return {
    VERSION,
    AUTONOMY_MODES,
    RELAY_PHASES,
    DEFAULT_CONFIG,
    DEFAULT_WORLD,
    DEFAULT_POSTS,
    clamp,
    lerp,
    angleBetween,
    parseOrder,
    DroneSystem,
    createDroneSystem
  };
});
