/* ============================================================
   NEXUS AI — interactive proposal + command center
   Plain browser JavaScript. No external data, no trackers.
   ============================================================ */
(() => {
  "use strict";

  /* ---------------- small helpers ---------------- */

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const TAU = Math.PI * 2;
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

  /* ---------------- seeded randomness ----------------
     A single PRNG drives every simulated random choice so the same
     seed + scenario always produces the same run on any device. */

  const SEED_LIMIT = 4294967296;
  let rngState = 0x9e3779b9;

  const normalizeSeed = (value) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return null;
    return ((Math.floor(Math.abs(n)) % SEED_LIMIT) >>> 0);
  };

  function setSeed(seed) {
    const normalized = normalizeSeed(seed);
    rngState = normalized === null ? 0x9e3779b9 : normalized;
  }

  function nextRandom() {
    rngState = (rngState + 0x6d2b79f5) >>> 0;
    let t = rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / SEED_LIMIT;
  }

  function makeSeed() {
    if (window.crypto && window.crypto.getRandomValues) {
      const buf = new Uint32Array(1);
      window.crypto.getRandomValues(buf);
      return buf[0] % 1000000000;
    }
    return Math.floor(Math.random() * 1000000000);
  }

  const rand = (min, max) => min + nextRandom() * (max - min);
  const pick = (arr) => arr[Math.floor(nextRandom() * arr.length)];
  const pairKey = (a, b) => (a < b ? a + "|" + b : b + "|" + a);
  const fmtClock = (t) => {
    const s = Math.max(0, Math.floor(t));
    const m = Math.floor(s / 60);
    return "T+" + String(m).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  };
  const fmtNum = (n) => Math.round(n).toLocaleString("en-US");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const C = {
    cyan: "#22d3ee",
    cyan2: "#67e8f9",
    teal: "#2dd4bf",
    blue: "#38bdf8",
    amber: "#fbbf24",
    red: "#fb7185",
    green: "#34d399",
    violet: "#a78bfa",
    ink: "#e8f3fa",
    muted: "#7c98ac",
    faint: "#557084"
  };

  /* Shared visual identity for every structure type. Numeric colours are
     used by the WebGL renderer; the *2 strings are the 2D fallback. */
  const BUILDING_STYLES = {
    cabin: {
      wall: 0x715a43, roof: 0x3b2f2a, win: 0xffc56b, trim: 0xc0a684,
      wall2: "rgba(113,90,67,0.92)", roof2: "rgba(59,47,42,0.96)", win2: "rgba(255,197,107,0.95)"
    },
    house: {
      wall: 0x8899a8, roof: 0x43596b, win: 0x8ce8ff, trim: 0xd0e2ec,
      wall2: "rgba(136,153,168,0.92)", roof2: "rgba(67,89,107,0.96)", win2: "rgba(140,232,255,0.95)"
    },
    plant: {
      wall: 0x52616e, roof: 0x36424c, win: 0x67e8f9, trim: 0x9fb8c8,
      wall2: "rgba(82,97,110,0.94)", roof2: "rgba(54,66,76,0.97)", win2: "rgba(103,232,249,0.95)"
    },
    tower: {
      wall: 0x2f4a5c, roof: 0x3e6479, win: 0x67e8f9, trim: 0x9fe8ff,
      wall2: "rgba(47,74,92,0.96)", roof2: "rgba(62,100,121,0.97)", win2: "rgba(103,232,249,0.95)"
    },
    tank: {
      wall: 0x5b6b74, roof: 0x8799a4, win: 0x9fe8ff, trim: 0xb9cbd6,
      wall2: "rgba(91,107,116,0.94)", roof2: "rgba(135,153,164,0.96)", win2: "rgba(159,232,255,0.85)"
    },
    bridge: {
      wall: 0x5d7180, roof: 0x405565, win: 0x9fe8ff, trim: 0xb9d4e4,
      wall2: "rgba(93,113,128,0.94)", roof2: "rgba(64,85,101,0.96)", win2: "rgba(159,232,255,0.85)"
    },
    warehouse: {
      wall: 0xb8ada2, roof: 0x8f9aa3, win: 0xffd9a0, trim: 0xd8d2c8,
      wall2: "rgba(184,173,162,0.94)", roof2: "rgba(143,154,163,0.96)", win2: "rgba(255,217,160,0.95)"
    },
    apartment: {
      wall: 0xd7dce0, roof: 0x8e979d, win: 0x8fc6dc, trim: 0xbfc7cd,
      wall2: "rgba(215,220,224,0.94)", roof2: "rgba(142,151,157,0.96)", win2: "rgba(143,198,220,0.95)"
    }
  };
  const styleFor = (type) => BUILDING_STYLES[type] || BUILDING_STYLES.house;
  const dataTypeFor = (type) =>
    type === "fire" || type === "hotspot" ? "thermal"
      : type === "flood" || type === "water" ? "depth"
        : type === "survivor" || type === "vehicle" ? "optical"
          : "terrain";

  // One source of truth for the enlarged physical arena. Layout tables remain
  // authored in the original sector coordinates and are scaled once at load,
  // so map seeds and relative layouts stay deterministic.
  const WORLD = {
    scale: 2,
    halfExtent: 39,
    gridN: 52,
    terrainSegments: 160,
    cameraScale: 1.85,
    minCameraDist: 24,
    maxCameraDist: 140,
    featureRadiusScale: 1.35,
    buildingFootprintScale: 1.55,
    buildingHeightScale: 1.35,
    vegetationDensity: 2.7,
    grassMax: 560,
    shadowExtent: 43,
    skyRadius: 260,
    rainCount: 1100,
    rainSpread: 52,
    rainHeight: 42
  };

  const CFG = {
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
    landingClearance: 0.28,
    flareHeight: 2.2,
    touchdownSink: 0.3,
    padRadius: 2.05,
    padTop: 0.18,
    parkSlots: 6,
    parkRadius: 1.62,
    padApproach: 0.4,
    simStep: 1 / 60,
    maxSubsteps: 12,
    surveySeconds: 1.6,
    windDrift: 0.32,
    enduranceDrain: 0.052,
    pendingTtl: 45,
    maxPending: 90,
    maxLocalQueue: 14,
    maxLog: 42,
    leaseSeconds: 2.5,
    quorumNeeded: 5,
    batteryReserve: 25,
    observationTtl: 30,
    maxObservations: 60
  };

  // The four responsibility levels described in docs/ARCHITECTURE.md. Local
  // safety never depends on a higher level being reachable.
  const AI_LEVELS = [
    { id: "drone", label: "Drone AI", role: "perception · navigation · local safety" },
    { id: "group", label: "Group AI", role: "local coordination · relay" },
    { id: "network", label: "Network AI", role: "shared picture · mission intent" },
    { id: "human", label: "Human administrator", role: "approval · supervision · override" }
  ];

  const AUTONOMY_MODES = [
    { id: "takeoff", label: "Takeoff / climb" },
    { id: "route", label: "Mission route" },
    { id: "survey", label: "Sensor survey" },
    { id: "rtl", label: "Return to outpost" },
    { id: "landing", label: "Landing" },
    { id: "hold", label: "Ground hold" },
    { id: "failed", label: "Emergency landing" }
  ];

  // Three logically separate traffic classes. Bulk traffic must never delay
  // safety/control messages; the simulator colours packets by channel.
  const COMM_CHANNELS = [
    { id: "safety", label: "Safety / control", priority: "highest", color: "#fbbf24" },
    { id: "telemetry", label: "Telemetry / coordination", priority: "medium", color: "#67e8f9" },
    { id: "bulk", label: "Bulk data", priority: "lowest", color: "#a78bfa" }
  ];

  // Proposed prototype goals, mirrored in docs/ARCHITECTURE.md.
  const PERF_TARGETS = {
    initialDrones: 5,
    scaleDrones: 50,
    statusSeconds: 2,
    failoverSeconds: 5,
    reconnectSync: true
  };

  // Fixed ground command posts: MAIN at the map start, BKUP at the far end.
  // y is refreshed from the terrain height whenever a map is rebuilt.
  const MAIN_POS = { x: -15 * WORLD.scale, y: 0.4, z: 15 * WORLD.scale };
  const BKUP_POS = { x: 15 * WORLD.scale, y: 0.4, z: -15 * WORLD.scale };
  const ZONE_POS = { x: -7.2 * WORLD.scale, z: 5.4 * WORLD.scale };
  const ZONE_R = 4.6 * WORLD.scale;
  const STORM_X = 2.4 * WORLD.scale;

  const CAM_PRESETS = {
    overview: { yaw: -0.65, pitch: 0.52, dist: 38 * WORLD.cameraScale, target: [0, 3.2, 0], auto: false },
    top: { yaw: 0, pitch: 1.47, dist: 42 * WORLD.cameraScale, target: [0, 0.6, 0], auto: false },
    front: { yaw: -1.48, pitch: 0.24, dist: 35 * WORLD.cameraScale, target: [0, 3.4, 0], auto: false },
    orbit: { yaw: -0.65, pitch: 0.44, dist: 38 * WORLD.cameraScale, target: [0, 3.2, 0], auto: true }
  };

  const SCENARIOS = {
    mesh: {
      id: "mesh",
      label: "Cut the mesh",
      toast: "Scenario: eastern mesh cut. A local group should form."
    },
    main: {
      id: "main",
      label: "Fail the Main AI",
      toast: "Scenario: Main AI down. Failover starts after a 2.5s health check."
    },
    drone: {
      id: "drone",
      label: "Lose a drone",
      toast: "Scenario: D07 lost. Its last observation is retained as stale."
    },
    blackout: {
      id: "blackout",
      label: "Comms blackout",
      toast: "Scenario: interference, storm partition and a lost drone. Watch the telemetry dip."
    }
  };

  /* ---------------- shared environmental map ----------------
     Each map is a monitored area with its own terrain and feature set.
     Features are refreshed when a connected drone has them in sensor
     range; otherwise their record ages and is clearly marked stale. */

  const FEATURE_TYPES = {
    fire: { label: "Fire", color: "#fb7185", rgba: "251, 113, 133", glyph: "flame" },
    hotspot: { label: "Hotspot", color: "#fbbf24", rgba: "251, 191, 36", glyph: "diamond" },
    survivor: { label: "Survivor", color: "#34d399", rgba: "52, 211, 153", glyph: "plus" },
    vehicle: { label: "Vehicle", color: "#38bdf8", rgba: "56, 189, 248", glyph: "square" },
    flood: { label: "Flood water", color: "#60a5fa", rgba: "96, 165, 250", glyph: "wave" },
    smoke: { label: "Smoke", color: "#94a3b8", rgba: "148, 163, 184", glyph: "circle" },
    structure: { label: "Structure", color: "#a78bfa", rgba: "167, 139, 250", glyph: "hex" },
    hazard: { label: "Hazard", color: "#fb923c", rgba: "251, 146, 60", glyph: "alert" }
  };

  const MAPS = {
    wildfire: {
      id: "wildfire",
      label: "Wildfire",
      place: "Sector 04 · Ridge line",
      hint: "Fire fronts, hotspots and smoke. Watch for wind-driven spread.",
      palette: {
        ground: "rgba(120, 53, 15, 0.14)",
        edge: "rgba(251, 146, 60, 0.28)",
        line: "rgba(251, 146, 60, 0.12)"
      },
      decor: [
        { kind: "ellipse", x: -5, z: 3, rx: 11, rz: 7, color: "rgba(251, 146, 60, 0.055)" },
        { kind: "ellipse", x: 6, z: -4, rx: 8, rz: 5, color: "rgba(251, 113, 133, 0.05)" },
        { kind: "ellipse", x: 0, z: 0, rx: 18, rz: 14, color: "rgba(251, 191, 36, 0.025)" }
      ],
      features: [
        { id: "F1", type: "fire", label: "Fire 1", x: -8.4, z: 4.6, r: 3.4 },
        { id: "F2", type: "fire", label: "Fire 2", x: 6.8, z: -5.2, r: 2.7 },
        { id: "S1", type: "survivor", label: "Survivor 1", x: 9.4, z: 6.4, r: 1.1 },
        { id: "V1", type: "vehicle", label: "Vehicle 1", x: -4.6, z: -8.8, r: 1.3 },
        { id: "H1", type: "hotspot", label: "Hotspot 1", x: 1.2, z: 9.2, r: 2.2 },
        { id: "M1", type: "smoke", label: "Smoke 1", x: -11.2, z: -2.4, r: 3.8 }
      ]
    },
    flood: {
      id: "flood",
      label: "Flood",
      place: "Lower basin · River district",
      hint: "Rising water, stranded people and damaged structures.",
      palette: {
        ground: "rgba(30, 64, 120, 0.2)",
        edge: "rgba(96, 165, 250, 0.34)",
        line: "rgba(96, 165, 250, 0.13)"
      },
      decor: [
        {
          kind: "poly",
          points: [[-20, -7], [-9, -9], [1, -4], [10, -6], [20, -2], [20, 6], [8, 4], [-2, 8], [-13, 5], [-20, 8]],
          color: "rgba(37, 99, 235, 0.16)"
        },
        {
          kind: "poly",
          points: [[-20, 9], [-10, 11], [2, 9], [12, 13], [20, 11], [20, 20], [-20, 20]],
          color: "rgba(56, 189, 248, 0.07)"
        },
        { kind: "rect", x1: -16, z1: -16, x2: 16, z2: -13, color: "rgba(148, 163, 184, 0.08)" }
      ],
      features: [
        { id: "W1", type: "flood", label: "Flood 1", x: -7.2, z: 4.2, r: 4.6 },
        { id: "W2", type: "flood", label: "Flood 2", x: 5.6, z: 5.8, r: 3.6 },
        { id: "S1", type: "survivor", label: "Survivor 1", x: 8.6, z: -6.4, r: 1.1 },
        { id: "V1", type: "vehicle", label: "Vehicle 1", x: -2.4, z: -9.2, r: 1.3 },
        { id: "B1", type: "structure", label: "Bridge 1", x: -10.8, z: -5.6, r: 2.4 },
        { id: "H1", type: "hazard", label: "Hazard 1", x: 2.8, z: 9.4, r: 1.8 }
      ]
    },
    sar: {
      id: "sar",
      label: "Search & rescue",
      place: "North forest · Trail network",
      hint: "Two survivors, a support vehicle and an active fire edge.",
      palette: {
        ground: "rgba(6, 78, 59, 0.18)",
        edge: "rgba(52, 211, 153, 0.28)",
        line: "rgba(52, 211, 153, 0.11)"
      },
      decor: [
        { kind: "ellipse", x: -6, z: -2, rx: 13, rz: 10, color: "rgba(16, 185, 129, 0.06)" },
        { kind: "ellipse", x: 7, z: 5, rx: 9, rz: 7, color: "rgba(16, 185, 129, 0.05)" },
        { kind: "rect", x1: -18, z1: -1, x2: 18, z2: 0.2, color: "rgba(148, 163, 184, 0.09)" },
        { kind: "rect", x1: 0, z1: -18, x2: 1.2, z2: 18, color: "rgba(148, 163, 184, 0.09)" }
      ],
      features: [
        { id: "S1", type: "survivor", label: "Survivor 1", x: -6.8, z: 5.6, r: 1.1 },
        { id: "S2", type: "survivor", label: "Survivor 2", x: 7.4, z: -5.2, r: 1.1 },
        { id: "V1", type: "vehicle", label: "Vehicle 1", x: -3.2, z: -8.6, r: 1.3 },
        { id: "F1", type: "fire", label: "Fire 1", x: 9.2, z: 6.8, r: 2.4 },
        { id: "B1", type: "structure", label: "Cabin 1", x: -10.4, z: -4.2, r: 2.2 },
        { id: "H1", type: "hotspot", label: "Hotspot 1", x: 1.6, z: 9.4, r: 1.6 }
      ]
    },
    industrial: {
      id: "industrial",
      label: "Industrial",
      place: "Zone 7 · Plant perimeter",
      hint: "Chemical hazards, a fire and workers inside a dense site.",
      palette: {
        ground: "rgba(76, 29, 149, 0.14)",
        edge: "rgba(167, 139, 250, 0.3)",
        line: "rgba(167, 139, 250, 0.11)"
      },
      decor: [
        { kind: "rect", x1: -15, z1: -12, x2: -5, z2: -2, color: "rgba(148, 163, 184, 0.07)" },
        { kind: "rect", x1: 1, z1: -14, x2: 13, z2: -5, color: "rgba(148, 163, 184, 0.07)" },
        { kind: "rect", x1: -12, z1: 3, x2: -2, z2: 12, color: "rgba(148, 163, 184, 0.07)" },
        { kind: "rect", x1: 4, z1: 4, x2: 15, z2: 13, color: "rgba(148, 163, 184, 0.07)" },
        { kind: "rect", x1: -1, z1: -2, x2: 0.4, z2: 3, color: "rgba(251, 191, 36, 0.1)" }
      ],
      features: [
        { id: "H1", type: "hazard", label: "Hazard 1", x: -7.8, z: 4.8, r: 3.0 },
        { id: "H2", type: "hazard", label: "Hazard 2", x: 5.6, z: -5.8, r: 2.6 },
        { id: "F1", type: "fire", label: "Fire 1", x: 7.8, z: 6.2, r: 2.2 },
        { id: "B1", type: "structure", label: "Plant 1", x: -4.2, z: -8.6, r: 2.0 },
        { id: "V1", type: "vehicle", label: "Vehicle 1", x: 1.4, z: 8.8, r: 1.2 },
        { id: "S1", type: "survivor", label: "Worker 1", x: -10.6, z: -2.8, r: 1.1 }
      ]
    },
    urban: {
      id: "urban",
      label: "Urban",
      place: "Downtown grid · Block survey",
      hint: "Dense blocks, roads and vehicles. Watch cover between buildings.",
      palette: {
        ground: "rgba(30, 41, 59, 0.2)",
        edge: "rgba(103, 232, 249, 0.3)",
        line: "rgba(103, 232, 249, 0.12)"
      },
      decor: [
        { kind: "rect", x1: -15, z1: -15, x2: 15, z2: -15.5, color: "rgba(148, 163, 184, 0.08)" },
        { kind: "rect", x1: -15, z1: 15, x2: 15, z2: 15.5, color: "rgba(148, 163, 184, 0.08)" }
      ],
      features: [
        { id: "S1", type: "survivor", label: "Survivor 1", x: -8.2, z: -8.4, r: 1.1 },
        { id: "S2", type: "survivor", label: "Survivor 2", x: 9.2, z: 7.4, r: 1.1 },
        { id: "V1", type: "vehicle", label: "Vehicle 1", x: 3.2, z: -9.4, r: 1.3 },
        { id: "H1", type: "hazard", label: "Collapse 1", x: 7.2, z: -3.2, r: 2.4 },
        { id: "B1", type: "structure", label: "Office 1", x: -11.2, z: 9.2, r: 2.2 },
        { id: "F1", type: "fire", label: "Fire 1", x: 11.4, z: -9.8, r: 2.2 }
      ]
    },
    mountain: {
      id: "mountain",
      label: "Mountain",
      place: "High ridge · Summit trails",
      hint: "High ground and thin trails. Survivors above the treeline.",
      palette: {
        ground: "rgba(100, 116, 139, 0.15)",
        edge: "rgba(148, 163, 184, 0.3)",
        line: "rgba(148, 163, 184, 0.12)"
      },
      decor: [
        { kind: "ellipse", x: 5, z: 8, rx: 12, rz: 9, color: "rgba(148, 163, 184, 0.07)" },
        { kind: "ellipse", x: -8, z: -8, rx: 10, rz: 8, color: "rgba(148, 163, 184, 0.06)" }
      ],
      features: [
        { id: "S1", type: "survivor", label: "Survivor 1", x: -6.0, z: 8.2, r: 1.1 },
        { id: "S2", type: "survivor", label: "Survivor 2", x: 10.2, z: -11.4, r: 1.1 },
        { id: "F1", type: "fire", label: "Fire 1", x: 7.4, z: 6.2, r: 2.4 },
        { id: "H1", type: "hotspot", label: "Hotspot 1", x: -11.4, z: 2.2, r: 1.9 },
        { id: "B1", type: "structure", label: "Hut 1", x: -9.4, z: -8.4, r: 2.0 },
        { id: "V1", type: "vehicle", label: "Vehicle 1", x: 2.2, z: -13.2, r: 1.3 }
      ]
    },
    coast: {
      id: "coast",
      label: "Coast",
      place: "Harbor mouth · Beach line",
      hint: "Shoreline, boats and stranded people. Watch the waterline.",
      palette: {
        ground: "rgba(8, 47, 73, 0.2)",
        edge: "rgba(56, 189, 248, 0.32)",
        line: "rgba(56, 189, 248, 0.13)"
      },
      decor: [
        {
          kind: "poly",
          points: [[-20, 2], [-8, 4], [4, 3], [14, 5], [20, 3], [20, 20], [-20, 20]],
          color: "rgba(14, 116, 144, 0.18)"
        },
        { kind: "rect", x1: -19, z1: -3, x2: 19, z2: -1.2, color: "rgba(217, 196, 147, 0.1)" }
      ],
      features: [
        { id: "W1", type: "flood", label: "Tide 1", x: 0.4, z: 6.4, r: 4.2 },
        { id: "S1", type: "survivor", label: "Survivor 1", x: -8.4, z: -2.2, r: 1.1 },
        { id: "S2", type: "survivor", label: "Survivor 2", x: 9.4, z: -3.4, r: 1.1 },
        { id: "V1", type: "vehicle", label: "Boat 1", x: 5.2, z: 8.6, r: 1.4 },
        { id: "B1", type: "structure", label: "Harbor 1", x: -11.2, z: 7.4, r: 2.2 },
        { id: "H1", type: "hazard", label: "Rocks 1", x: 2.4, z: -9.4, r: 1.9 }
      ]
    },
    battlefield: {
      id: "battlefield",
      label: "Battlefield",
      place: "Training field · Cratered plain",
      hint: "Craters, trenches and cover in a full battlefield scene. Watch the open ground.",
      palette: {
        ground: "rgba(120, 53, 15, 0.16)",
        edge: "rgba(251, 163, 74, 0.3)",
        line: "rgba(251, 163, 74, 0.12)"
      },
      decor: [
        { kind: "ellipse", x: -7, z: 5, rx: 7, rz: 6, color: "rgba(120, 53, 15, 0.12)" },
        { kind: "ellipse", x: 6, z: -6, rx: 7, rz: 6, color: "rgba(120, 53, 15, 0.12)" },
        { kind: "ellipse", x: 9, z: 7, rx: 6, rz: 5, color: "rgba(251, 113, 133, 0.08)" }
      ],
      features: [
        { id: "H1", type: "hazard", label: "Crater 1", x: -7.2, z: 5.2, r: 3.0 },
        { id: "H2", type: "hazard", label: "Trench 1", x: 6.2, z: -6.4, r: 2.4 },
        { id: "F1", type: "fire", label: "Fire 1", x: 9.2, z: 7.4, r: 2.4 },
        { id: "S1", type: "survivor", label: "Survivor 1", x: -3.2, z: -9.2, r: 1.1 },
        { id: "V1", type: "vehicle", label: "Vehicle 1", x: 2.4, z: 10.2, r: 1.3 },
        { id: "B1", type: "structure", label: "Bunker 1", x: -11.2, z: -4.2, r: 2.2 }
      ]
    }
  };

  const SITUATIONS = {
    routine: {
      id: "routine",
      label: "Routine watch",
      hint: "Normal patrol. Features refresh whenever a drone has them in range.",
      sensor: 1,
      liveFor: 8,
      staleFor: 18,
      sync: 1
    },
    spread: {
      id: "spread",
      label: "Rapid spread",
      hint: "Hazards expand continuously; unobserved ones spread much faster.",
      sensor: 1,
      liveFor: 8,
      staleFor: 18,
      sync: 1,
      spread: 0.055
    },
    night: {
      id: "night",
      label: "Night search",
      hint: "Shorter sensor range in the dark. Unobserved records age faster.",
      sensor: 0.64,
      liveFor: 6,
      staleFor: 14,
      sync: 0.8,
      drift: true,
      night: true
    },
    blackout: {
      id: "blackout",
      label: "Comms blackout",
      hint: "Degraded uplink. The shared map syncs slowly and freshness decays.",
      sensor: 0.78,
      liveFor: 5,
      staleFor: 12,
      sync: 0.32
    },
    wind: {
      id: "wind",
      label: "Wind",
      hint: "Crosswind pushes fire and smoke downwind. Hazards drift east.",
      sensor: 0.9,
      liveFor: 7,
      staleFor: 15,
      sync: 0.9,
      spread: 0.03,
      wind: { x: 0.55, z: 0.25 }
    },
    rain: {
      id: "rain",
      label: "Rain",
      hint: "Rain cuts visibility and swells flood water.",
      sensor: 0.8,
      liveFor: 7,
      staleFor: 16,
      sync: 0.75,
      spread: 0.04,
      rain: true,
      fog: true
    }
  };

  const currentMap = () => MAPS[state.mapId] || MAPS.wildfire;
  const currentSituation = () => SITUATIONS[state.situation] || SITUATIONS.routine;

  /* ---------------- battlefield terrain (arena-inspired) ----------------
     Each map gets a full battlefield look: heightfield hills, water,
     forest cones, rocks, buildings and roads. The height function mirrors
     the reference's smoothed noise hillfield, scaled from 240x240 arena
     units into the 78x78 simulator world. Layout is deterministic per map
     so every run shows the same battlefield. */

  const MAP_TERRAIN = {
    wildfire: {
      heightScale: 0.115, heightBase: 0.15, waterLevel: 0.25,
      low: [0.09, 0.07, 0.04], mid: [0.08, 0.16, 0.10], high: [0.22, 0.30, 0.20],
      water: [0.10, 0.45, 0.75],
      treeCount: 150, treeHue: [0.24, 0.31], rockCount: 28,
      forestZones: [
        { x: -10, z: 8, rx: 12, rz: 9 }, { x: 10, z: -10, rx: 11, rz: 8 }, { x: -4, z: -12, rx: 10, rz: 7 }
      ],
      sparse: 0.15,
      roads: [[[-19, 10], [-8, 4], [4, -2], [19, -8]]],
      buildings: [
        { x: -12.5, z: 11.5, w: 2.0, d: 1.6, h: 0.8, type: "cabin" },
        { x: 11.0, z: 11.0, w: 2.4, d: 1.8, h: 1.1, type: "cabin" },
        { x: 0.0, z: -13.5, w: 1.6, d: 1.6, h: 2.2, type: "tower" }
      ]
    },
    flood: {
      heightScale: 0.075, heightBase: 0.05, waterLevel: 0.85,
      low: [0.03, 0.10, 0.18], mid: [0.05, 0.20, 0.26], high: [0.16, 0.32, 0.36],
      water: [0.09, 0.38, 0.68],
      treeCount: 70, treeHue: [0.32, 0.42], rockCount: 18,
      forestZones: [
        { x: -12, z: -10, rx: 10, rz: 8 }, { x: 12, z: 10, rx: 9, rz: 8 }
      ],
      sparse: 0.08,
      roads: [[[-19, -12], [0, -8], [19, -4]]],
      buildings: [
        { x: -13.5, z: -12.0, w: 2.2, d: 1.8, h: 0.9, type: "house" },
        { x: 13.5, z: -12.5, w: 2.4, d: 1.8, h: 1.0, type: "house" },
        { x: -11.0, z: -4.5, w: 5.5, d: 1.2, h: 0.5, type: "bridge" },
        { x: 0.0, z: -6.0, w: 2.0, d: 1.6, h: 0.9, type: "house" }
      ]
    },
    sar: {
      heightScale: 0.105, heightBase: 0.10, waterLevel: 0.30,
      low: [0.03, 0.12, 0.10], mid: [0.05, 0.24, 0.17], high: [0.18, 0.38, 0.30],
      water: [0.10, 0.45, 0.75],
      treeCount: 230, treeHue: [0.33, 0.44], rockCount: 36,
      forestZones: [
        { x: -10, z: 6, rx: 13, rz: 10 }, { x: 9, z: -8, rx: 12, rz: 9 }, { x: 0, z: 0, rx: 14, rz: 12 }
      ],
      sparse: 0.35,
      roads: [[[-19, 0], [19, 0]], [[0, -19], [0, 19]]],
      buildings: [
        { x: -10.4, z: -4.2, w: 2.6, d: 2.0, h: 0.8, type: "cabin" },
        { x: 6.0, z: 12.5, w: 2.0, d: 1.6, h: 0.7, type: "cabin" }
      ]
    },
    industrial: {
      heightScale: 0.055, heightBase: 0.18, waterLevel: 0.20,
      low: [0.06, 0.06, 0.07], mid: [0.12, 0.12, 0.13], high: [0.26, 0.26, 0.27],
      water: [0.08, 0.30, 0.42],
      treeCount: 28, treeHue: [0.25, 0.35], rockCount: 22,
      forestZones: [
        { x: -14, z: 14, rx: 8, rz: 6 }, { x: 14, z: -14, rx: 8, rz: 6 }
      ],
      sparse: 0.03,
      roads: [[[-19, -6], [19, -6]], [[-6, 19], [-6, -19]]],
      buildings: [
        { x: -10, z: -7, w: 3.2, d: 2.4, h: 1.5, type: "warehouse" },
        { x: 7, z: -9.5, w: 3.6, d: 2.6, h: 1.8, type: "warehouse" },
        { x: -7, z: 7.5, w: 3.0, d: 2.2, h: 1.3, type: "warehouse" },
        { x: 9.5, z: 9.0, w: 3.4, d: 2.4, h: 1.6, type: "warehouse" },
        { x: 0.0, z: 0.0, w: 1.2, d: 1.2, h: 2.4, type: "tower" },
        { x: -14.5, z: 0.0, w: 2.0, d: 1.6, h: 1.1, type: "tank" },
        { x: 14.5, z: 0.0, w: 2.0, d: 1.6, h: 1.1, type: "tank" }
      ]
    },
    urban: {
      heightScale: 0.03, heightBase: 0.18, waterLevel: 0.15,
      low: [0.08, 0.10, 0.13], mid: [0.14, 0.17, 0.21], high: [0.30, 0.34, 0.40],
      water: [0.15, 0.35, 0.55],
      treeCount: 15, treeHue: [0.28, 0.36], rockCount: 8,
      forestZones: [
        { x: -15, z: -15, rx: 5, rz: 5 }, { x: 15, z: 15, rx: 5, rz: 5 }
      ],
      sparse: 0.02,
      roads: [[[-19, -6], [19, -6]], [[-19, 6], [19, 6]], [[-6, -19], [-6, 19]], [[6, -19], [6, 19]]],
      buildings: [
        { x: -12, z: -12, w: 3.4, d: 3.2, h: 2.4, type: "apartment" },
        { x: -12, z: 0, w: 3.4, d: 3.2, h: 3.0, type: "apartment" },
        { x: -12, z: 12, w: 3.4, d: 3.2, h: 2.6, type: "apartment" },
        { x: 0, z: -12, w: 3.4, d: 3.2, h: 2.2, type: "apartment" },
        { x: 0, z: 12, w: 3.4, d: 3.2, h: 2.8, type: "apartment" },
        { x: 12, z: -12, w: 3.4, d: 3.2, h: 3.0, type: "apartment" },
        { x: 12, z: 0, w: 3.4, d: 3.2, h: 2.4, type: "apartment" },
        { x: 12, z: 12, w: 3.4, d: 3.2, h: 2.6, type: "apartment" },
        { x: -11.2, z: 9.2, w: 2.8, d: 2.6, h: 1.6, type: "apartment" }
      ]
    },
    mountain: {
      heightScale: 0.16, heightBase: 0.3, waterLevel: 0.2,
      low: [0.05, 0.08, 0.10], mid: [0.10, 0.16, 0.18], high: [0.28, 0.32, 0.34],
      water: [0.10, 0.35, 0.55],
      treeCount: 180, treeHue: [0.28, 0.36], rockCount: 50,
      forestZones: [
        { x: -10, z: 8, rx: 12, rz: 10 }, { x: 5, z: -4, rx: 12, rz: 10 }
      ],
      sparse: 0.2,
      roads: [[[-15, -15], [-5, -5], [5, 0], [15, 8]]],
      buildings: [
        { x: -9, z: -8, w: 2.4, d: 2.0, h: 0.8, type: "cabin" },
        { x: 0, z: 14, w: 1.6, d: 1.6, h: 2.2, type: "tower" },
        { x: 12, z: -6, w: 2.0, d: 1.6, h: 0.7, type: "house" }
      ]
    },
    coast: {
      heightScale: 0.09, heightBase: 0.0, waterLevel: 1.15,
      low: [0.04, 0.10, 0.18], mid: [0.32, 0.28, 0.16], high: [0.14, 0.24, 0.18],
      water: [0.12, 0.45, 0.75],
      treeCount: 60, treeHue: [0.30, 0.40], rockCount: 24,
      forestZones: [
        { x: -10, z: -10, rx: 10, rz: 8 }, { x: 10, z: -12, rx: 10, rz: 8 }
      ],
      sparse: 0.1,
      roads: [[[-19, -2], [19, -2]]],
      buildings: [
        { x: -12, z: 8, w: 2.4, d: 2.0, h: 0.9, type: "house" },
        { x: 12, z: 8, w: 2.4, d: 2.0, h: 0.9, type: "house" },
        { x: -11.2, z: 7.4, w: 2.6, d: 2.2, h: 0.8, type: "cabin" }
      ]
    },
    battlefield: {
      heightScale: 0.14, heightBase: 0.12, waterLevel: 0.3,
      low: [0.11, 0.08, 0.05], mid: [0.16, 0.12, 0.07], high: [0.24, 0.20, 0.12],
      water: [0.12, 0.25, 0.30],
      treeCount: 90, treeHue: [0.22, 0.30], rockCount: 60,
      forestZones: [
        { x: -12, z: -12, rx: 9, rz: 8 }, { x: 12, z: 12, rx: 9, rz: 8 }
      ],
      sparse: 0.12,
      roads: [[[-19, 0], [19, 0]], [[0, -19], [0, 19]]],
      buildings: [
        { x: -11.2, z: -4.2, w: 2.6, d: 2.2, h: 0.7, type: "plant" },
        { x: 8, z: -8, w: 2.4, d: 2.0, h: 0.6, type: "plant" },
        { x: -10, z: 9, w: 2.4, d: 2.0, h: 0.6, type: "plant" },
        { x: 0, z: -13.5, w: 1.6, d: 1.6, h: 2.2, type: "tower" }
      ]
    }
  };

  function scaleWorldData() {
    const s = WORLD.scale;
    const sx = (v) => v * s;
    const scalePoint = (p) => [sx(p[0]), sx(p[1])];
    const scaleDecor = (d) => {
      if (typeof d.x === "number") d.x = sx(d.x);
      if (typeof d.z === "number") d.z = sx(d.z);
      if (typeof d.x1 === "number") d.x1 = sx(d.x1);
      if (typeof d.z1 === "number") d.z1 = sx(d.z1);
      if (typeof d.x2 === "number") d.x2 = sx(d.x2);
      if (typeof d.z2 === "number") d.z2 = sx(d.z2);
      if (typeof d.rx === "number") d.rx = sx(d.rx);
      if (typeof d.rz === "number") d.rz = sx(d.rz);
      if (d.points) d.points = d.points.map(scalePoint);
      return d;
    };
    for (const map of Object.values(MAPS)) {
      for (const f of map.features) {
        f.x = sx(f.x);
        f.z = sx(f.z);
        f.r = f.r * WORLD.featureRadiusScale;
      }
      (map.decor || []).forEach(scaleDecor);
    }
    for (const terr of Object.values(MAP_TERRAIN)) {
      terr.treeCount = Math.round(terr.treeCount * WORLD.vegetationDensity);
      terr.rockCount = Math.round(terr.rockCount * WORLD.vegetationDensity);
      terr.forestZones = terr.forestZones.map((z) => ({
        x: sx(z.x), z: sx(z.z), rx: sx(z.rx), rz: sx(z.rz)
      }));
      terr.roads = terr.roads.map((road) => road.map(scalePoint));
      terr.buildings = terr.buildings.map((b) => ({
        x: sx(b.x), z: sx(b.z),
        w: b.w * WORLD.buildingFootprintScale,
        d: b.d * WORLD.buildingFootprintScale,
        h: b.h * WORLD.buildingHeightScale,
        type: b.type
      }));
    }
  }
  scaleWorldData();

  function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function sstep(a, b, x) {
    const t = clamp((x - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function terrainHeightFor(mapId, x, z) {
    const terr = MAP_TERRAIN[mapId] || MAP_TERRAIN.wildfire;
    const X = x * 6, Z = z * 6;
    const s = WORLD.scale, s2 = s * s;
    let n = 12
      + 9 * Math.sin(X * 0.035 + 1.3) * Math.cos(Z * 0.03)
      + 5 * Math.sin(X * 0.07 + Z * 0.05)
      + 2.5 * Math.sin(X * 0.15 - Z * 0.11)
      + 3 * Math.cos(Z * 0.09 + X * 0.02);
    n -= 17 * Math.exp(-((X - 52 * s) * (X - 52 * s) + (Z - 58 * s) * (Z - 58 * s)) / (650 * s2));
    // Flatten pads under the two fixed operator outposts so their consoles sit
    // level on every map, including the enlarged arena.
    const flats = [
      { x: MAIN_POS.x * 6, z: MAIN_POS.z * 6 },
      { x: BKUP_POS.x * 6, z: BKUP_POS.z * 6 }
    ];
    for (const f of flats) {
      const l = Math.hypot(X - f.x, Z - f.z);
      const c = 1 - sstep(14 * s, 32 * s, l);
      n = n * (1 - c) + 12 * c;
    }
    let h = (n - 3) * terr.heightScale + terr.heightBase;
    if (mapId === "industrial") h += 0.12 * Math.sin(x * 1.7 / s) * Math.cos(z * 1.5 / s);
    if (mapId === "flood") h += 0.15 * Math.sin((x * 0.6 + z * 0.4) / s);
    if (mapId === "urban") h += 0.06 * Math.sin(x * 1.9 / s) * Math.cos(z * 1.7 / s);
    if (mapId === "coast") h -= z * 0.035;
    if (mapId === "battlefield") {
      h -= 0.55 * Math.exp(-((x + 7 * s) * (x + 7 * s) + (z - 5 * s) * (z - 5 * s)) / (18 * s2));
      h -= 0.5 * Math.exp(-((x - 6 * s) * (x - 6 * s) + (z + 6 * s) * (z + 6 * s)) / (16 * s2));
      h -= 0.4 * Math.exp(-((x - 9 * s) * (x - 9 * s) + (z - 7 * s) * (z - 7 * s)) / (14 * s2));
    }
    return clamp(h, -0.7, 3.9);
  }

  function heightAt(x, z) {
    const cache = state.terrain;
    if (!cache || cache.mapId !== state.mapId) return terrainHeightFor(state.mapId, x, z);
    const N = cache.gridN, extent = cache.extent, step = cache.step;
    const gx = clamp((x + extent) / step, 0, N - 0.001);
    const gz = clamp((z + extent) / step, 0, N - 0.001);
    const i = Math.floor(gx), j = Math.floor(gz);
    const fx = gx - i, fz = gz - j;
    const W = N + 1;
    const h00 = cache.heights[j * W + i];
    const h10 = cache.heights[j * W + i + 1];
    const h01 = cache.heights[(j + 1) * W + i];
    const h11 = cache.heights[(j + 1) * W + i + 1];
    return h00 + (h10 - h00) * fx + (h01 - h00) * fz + (h00 - h10 - h01 + h11) * fx * fz;
  }

  function buildTerrain(mapId) {
    const terr = MAP_TERRAIN[mapId] || MAP_TERRAIN.wildfire;
    const map = MAPS[mapId] || MAPS.wildfire;
    const N = WORLD.gridN, extent = WORLD.halfExtent, step = (extent * 2) / N;
    const heights = new Float32Array((N + 1) * (N + 1));
    for (let j = 0; j <= N; j++) {
      for (let i = 0; i <= N; i++) {
        const x = -extent + i * step, z = -extent + j * step;
        heights[j * (N + 1) + i] = terrainHeightFor(mapId, x, z);
      }
    }
    const hazardTypes = { fire: true, hotspot: true, hazard: true, flood: true };
    const scorch = new Float32Array((N + 1) * (N + 1));
    for (let j = 0; j <= N; j++) {
      for (let i = 0; i <= N; i++) {
        const x = -extent + i * step, z = -extent + j * step;
        let s = 0;
        for (const f of map.features) {
          if (!hazardTypes[f.type]) continue;
          const s2 = clamp(1 - Math.hypot(x - f.x, z - f.z) / (f.r * 2.4), 0, 1);
          if (s2 > s) s = s2;
        }
        scorch[j * (N + 1) + i] = s;
      }
    }
    const rng = mulberry32(hashString("nexus-" + mapId + "-terrain"));
    const features = map.features;
    const trees = [];
    let attempts = 0;
    while (trees.length < terr.treeCount && attempts < 16000) {
      attempts++;
      const x = (rng() * 2 - 1) * (WORLD.halfExtent - 0.5);
      const z = (rng() * 2 - 1) * (WORLD.halfExtent - 0.5);
      const h = terrainHeightFor(mapId, x, z);
      if (h < terr.waterLevel + 0.28 || h > 3.4) continue;
      if (Math.hypot(x - MAIN_POS.x, z - MAIN_POS.z) < 3.4 * WORLD.scale ||
          Math.hypot(x - BKUP_POS.x, z - BKUP_POS.z) < 3.4 * WORLD.scale) continue;
      let bad = false;
      for (const f of features) {
        if (Math.hypot(x - f.x, z - f.z) < f.r + 0.7 * WORLD.scale) { bad = true; break; }
      }
      if (bad) continue;
      let inside = false;
      for (const zone of terr.forestZones) {
        const dx = (x - zone.x) / zone.rx, dz = (z - zone.z) / zone.rz;
        if (dx * dx + dz * dz < 1) { inside = true; break; }
      }
      if (rng() > (inside ? 1 : terr.sparse)) continue;
      trees.push({
        x, z,
        scale: 0.88 + rng() * 1.05,
        hue: terr.treeHue[0] + rng() * (terr.treeHue[1] - terr.treeHue[0]),
        sat: 0.45 + rng() * 0.2,
        light: 0.14 + rng() * 0.12
      });
    }
    const rocks = [];
    let rockAttempts = 0;
    while (rocks.length < terr.rockCount && rockAttempts < 6000) {
      rockAttempts++;
      const x = (rng() * 2 - 1) * (WORLD.halfExtent - 0.5);
      const z = (rng() * 2 - 1) * (WORLD.halfExtent - 0.5);
      const h = terrainHeightFor(mapId, x, z);
      if (h < terr.waterLevel + 0.05 || h > 3.6) continue;
      if (Math.hypot(x - MAIN_POS.x, z - MAIN_POS.z) < 3 * WORLD.scale ||
          Math.hypot(x - BKUP_POS.x, z - BKUP_POS.z) < 3 * WORLD.scale) continue;
      rocks.push({ x, z, scale: 0.3 + rng() * 0.55, shade: 0.3 + rng() * 0.4 });
    }
    const buildings = terr.buildings.map((b) => ({
      x: b.x + (rng() - 0.5) * 0.4 * WORLD.scale,
      z: b.z + (rng() - 0.5) * 0.4 * WORLD.scale,
      w: b.w, d: b.d, h: b.h, type: b.type
    }));
    state.terrain = {
      mapId, gridN: N, extent, step, heights, scorch, trees, rocks, buildings,
      roads: terr.roads, waterLevel: terr.waterLevel
    };
    // command posts sit on the ground, with link endpoints just above the pad
    MAIN_POS.y = heightAt(MAIN_POS.x, MAIN_POS.z) + 0.45;
    BKUP_POS.y = heightAt(BKUP_POS.x, BKUP_POS.z) + 0.45;
    state.terrainSignature = mapId;
    if (state.three && state.three.ready) buildThreeMap(mapId);
  }

  function mixRGB(a, b, t) {
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  }



  /* ---------------- state ---------------- */

  const state = {
    time: 0,
    paused: false,
    speed: 1,
    seed: 0,
    scenario: null,
    mapId: "wildfire",
    situation: "routine",
    features: [],
    featureSignature: "",
    mapSyncAcc: 0,
    highlightFeature: null,
    highlightUntil: 0,
    drillActive: false,
    drillTimers: [],
    log: [],
    audit: [],
    observations: [],
    pendingObservations: [],
    obsSeq: 0,
    auditSeq: 0,
    stats: { packets: 0, failovers: 0, reconciliations: 0, observations: 0, expiredObservations: 0, staleRejected: 0, deliveredObservations: 0, deliveryDelaySum: 0, firstDetectionAt: null },
    coordination: {
      term: 1,
      epoch: 1,
      heartbeats: { MAIN: 0, BKUP: 0 },
      lease: CFG.leaseSeconds,
      quorum: 0,
      rejected: 0,
      commandSeq: 0,
      splitBrainRisk: false,
      guardNotified: false,
      lastTransition: 0
    },
    channels: {
      safety: { label: "Safety / control", load: 0, delivered: 0, latency: 0.02 },
      telemetry: { label: "Telemetry / coordination", load: 0, delivered: 0, latency: 0.08 },
      bulk: { label: "Bulk data", load: 0, delivered: 0, latency: 0.24 }
    },
    safety: {
      geofence: true,
      reserve: CFG.batteryReserve,
      emergencyLandings: 0,
      rtlEvents: 0,
      manualOverrides: 0,
      isolated: []
    },
    privacy: {
      onboardProcessing: true,
      minimalPayload: true,
      retentionSeconds: 300
    },
    history: [],
    historyAcc: 0,
    historyPackets: 0,
    selfHealing: true,
    compare: null,
    metrics: {
      connectedDroneSeconds: 0,
      deliveredObs: 0,
      deliveryDelaySum: 0,
      deliveryDelayCount: 0,
      firstDetectionAt: null
    },
    focus: false,
    advanced: false,
    lowPower: false,
    canvasUnlocked: false,
    stageOnScreen: true,
    uiClock: 0,
    step: 0,
    horizon: 0,
    tape: [],
    tapeCursor: 0,
    replaying: false,
    seeking: false,
    applyingTape: false,
    scrubbing: false,
    scrubTimer: 0,
    startAt: 0,
    scenarioResult: null,
    orderRun: null,
    aiKey: "",
    aiProvider: "local",
    aiModel: "gpt-4o-mini",
    aiEndpoint: "https://api.openai.com/v1/chat/completions",
    aiBusy: false,
    aiChat: [],
    view: "command",
    layers: {
      links: true,
      packets: true,
      coverage: true,
      observations: true,
      features: true,
      labels: true,
      grid: true
    },
    selected: null,
    taskMode: null,
    hover: null,
    main: { active: true },
    backup: { active: true },
    acting: "MAIN",
    handoverTimer: 0,
    handoverTotal: CFG.handover,
    replicaAge: 0.2,
    storm: false,
    interference: false,
    severed: [],
    failedDrones: [],
    groups: [],
    groupSince: new Map(),
    edges: [],
    nodes: [],
    hops: new Map(),
    parent: new Map(),
    treeKeys: new Set(),
    activeDrones: [],
    records: 179,
    buffered: 0,
    recordAcc: 0,
    packets: [],
    packetAcc: 0,
    recall: false,
    recallStart: 0,
    recallUntil: 0,
    connectedCount: 12,
    avgHops: 1.5,
    freshest: 1,
    groupMembers: 0,
    drones: [],
    terrain: null,
    terrainSignature: "",
    three: null,
    canvas3d: null,
    camera: Object.assign({}, CAM_PRESETS.overview),
    camGoal: Object.assign({}, CAM_PRESETS.overview),
    dragging: false,
    dragMoved: 0,
    pinch: null,
    screenNodes: [],
    canvas: null,
    ctx: null,
    W: 0,
    H: 0,
    DPR: 1,
    toastTimer: null,
    uiSignature: "",
    inspectorSignature: ""
  };

  /* The reusable drone system owns mission queues, navigation, autonomy,
     sensing and observation routing. The command center supplies world
     callbacks and keeps rendering/network logic local. */
  const DroneSystemApi = (typeof window !== "undefined" && window.NexusDroneSystem) ||
    globalThis.NexusDroneSystem;
  const droneSystem = new DroneSystemApi.DroneSystem({
    config: CFG,
    world: WORLD,
    posts: { main: MAIN_POS, backup: BKUP_POS },
    random: nextRandom,
    heightAt: (x, z) => heightAt(x, z),
    buildings: () => (state.terrain ? state.terrain.buildings : []),
    waterLevel: () => (state.terrain ? state.terrain.waterLevel : 0),
    situation: () => currentSituation(),
    dataTypeFor,
    log: (message, tone) => logEvent(message, tone),
    audit: (actor, action, result) => auditEvent(actor, action, result),
    state
  });

  /* ---------------- drone setup ---------------- */

  function clampToArena(v) {
    return droneSystem.clampToArena(v);
  }

  // Relay patrol phase offsets come from the shared drone system so every
  // consumer sees the same staggered post-to-post coverage pattern.
  const RELAY_PHASES = DroneSystemApi.RELAY_PHASES;

  function missionPlanFor(i) {
    const features = (MAPS[state.mapId] || MAPS.wildfire).features;
    return droneSystem.missionPlanFor(i, features, CFG.count);
  }

  function resetMissionState() {
    droneSystem.resetMissionState(state.drones, state.features, state);
  }

  function assignMissions() {
    droneSystem.assignMissions(state.drones, state.features, state);
  }

  function setAutonomyMode(d, mode) {
    droneSystem.setAutonomyMode(d, mode);
  }

  function nearestPost(d) {
    return droneSystem.nearestPost(d);
  }

  function steerAroundObstacles(d, dx, dz) {
    return droneSystem.steerAroundObstacles(d, dx, dz);
  }

  function updateAutonomy(dt) {
    droneSystem.updateAutonomy(dt, state);
  }

  function makeDrones() {
    state.drones = droneSystem.createDrones(CFG.count, state.features, state);
  }

  /* ---------------- shared environmental map model ---------------- */

  function makeFeatures() {
    const map = currentMap();
    state.features = map.features.map((def, index) => ({
      id: def.id,
      type: def.type,
      label: def.label,
      homeX: def.x,
      homeZ: def.z,
      x: def.x,
      z: def.z,
      baseR: def.r,
      r: def.r,
      phase: index * 1.73,
      observedAt: 0,
      age: 0,
      confidence: 96,
      observers: 0,
      liveState: "live",
      sourceDrone: null,
      dataType: dataTypeFor(def.type),
      fused: false,
      expiresAt: CFG.observationTtl,
      observationId: null
    }));
    state.featureSignature = "";
    // Build terrain AFTER features so the 3D feature markers match this map.
    buildTerrain(state.mapId);
    renderOrderChips();
  }

  function angleBetween(a, b) {
    return DroneSystemApi.angleBetween(a, b);
  }

  function lineOfSightBlocked(d, f) {
    return droneSystem.lineOfSightBlocked(d, f, state);
  }

  function canObserve(d, f, range, fov) {
    return droneSystem.canObserve(d, f, range, fov, state);
  }

  function observationChannel(d) {
    return droneSystem.observationChannel(d);
  }

  function queueObservation(record, source) {
    return droneSystem.queueObservation(record, source, state);
  }

  function applyObservation(record) {
    return droneSystem.applyObservation(record, state);
  }

  function updateMapFeatures(dt) {
    droneSystem.updateMapFeatures(dt, state);
  }

  /* ---------------- network model ---------------- */

  // Radio links are not magic: raised terrain and structures absorb the
  // signal. Post antennas sit above their pads; aircraft radios sit above the
  // airframe. Launch and landing use the short-range control link instead.
  function radioLineBlocked(a, b, idA, idB) {
    return droneSystem.radioLineBlocked(a, b, idA, idB, state);
  }

  function isBlocked(a, b, idA, idB) {
    if (state.storm) {
      const sa = a.x - STORM_X;
      const sb = b.x - STORM_X;
      if (sa * sb < 0) return "storm";
    }
    if (state.interference) {
      const inA = Math.hypot(a.x - ZONE_POS.x, a.z - ZONE_POS.z) < ZONE_R;
      const inB = Math.hypot(b.x - ZONE_POS.x, b.z - ZONE_POS.z) < ZONE_R;
      if (inA !== inB) return "interference";
    }
    if (state.severed.length) {
      const key = pairKey(idA, idB);
      for (const s of state.severed) {
        if (pairKey(s.a, s.b) === key) return "severed";
      }
    }
    if (radioLineBlocked(a, b, idA, idB)) return "terrain";
    return null;
  }

  function computeNetwork() {
    const pos = new Map();
    pos.set("MAIN", MAIN_POS);
    pos.set("BKUP", BKUP_POS);

    const activeDrones = state.drones.filter((d) => !d.failed);
    const trustedDrones = activeDrones.filter((d) => d.trusted);
    activeDrones.forEach((d) => pos.set(d.id, d.pos));

    const nodes = [];
    if (state.main.active) nodes.push({ id: "MAIN", kind: "main", pos: MAIN_POS });
    if (state.backup.active) nodes.push({ id: "BKUP", kind: "backup", pos: BKUP_POS });
    activeDrones.forEach((d) => nodes.push({ id: d.id, kind: "drone", drone: d, pos: d.pos }));

    const edges = [];
    const pushEdge = (a, b, kind) => {
      if (isBlocked(pos.get(a), pos.get(b), a, b)) return;
      edges.push({ a, b, kind });
    };

    const meshEnabled = state.selfHealing !== false;
    if (meshEnabled) {
      for (let i = 0; i < trustedDrones.length; i++) {
        for (let j = i + 1; j < trustedDrones.length; j++) {
          const a = trustedDrones[i];
          const b = trustedDrones[j];
          if (dist3(a.pos, b.pos) <= CFG.droneRange) pushEdge(a.id, b.id, "mesh");
        }
      }
    }

    if (state.main.active) {
      for (const d of trustedDrones) {
        if (dist3(MAIN_POS, d.pos) <= CFG.mainRange) pushEdge("MAIN", d.id, "main");
      }
    }
    if (state.backup.active) {
      for (const d of trustedDrones) {
        if (dist3(BKUP_POS, d.pos) <= CFG.backupRange) pushEdge("BKUP", d.id, "backup");
      }
    }

    const adj = new Map();
    nodes.forEach((n) => adj.set(n.id, []));
    for (const e of edges) {
      adj.get(e.a).push(e.b);
      adj.get(e.b).push(e.a);
    }

    const hops = new Map();
    const parent = new Map();
    const actingValid =
      state.acting === "MAIN"
        ? state.main.active
        : state.acting === "BKUP"
          ? state.backup.active
          : false;

    if (actingValid) {
      const start = state.acting;
      hops.set(start, 0);
      const queue = [start];
      for (let qi = 0; qi < queue.length; qi++) {
        const cur = queue[qi];
        for (const nb of adj.get(cur) || []) {
          if (!hops.has(nb)) {
            hops.set(nb, hops.get(cur) + 1);
            parent.set(nb, cur);
            queue.push(nb);
          }
        }
      }
    }

    state.drones.forEach((d) => {
      d.hops = hops.has(d.id) ? hops.get(d.id) : null;
      d.connected = hops.has(d.id);
      d.group = null;
      d.leader = false;
    });

    // Connected components among drones, using drone-to-drone links only.
    const seen = new Set();
    const components = [];
    for (const d of activeDrones) {
      if (seen.has(d.id)) continue;
      const stack = [d.id];
      seen.add(d.id);
      const members = [];
      while (stack.length) {
        const id = stack.pop();
        members.push(id);
        for (const nb of adj.get(id) || []) {
          if (nb === "MAIN" || nb === "BKUP") continue;
          if (seen.has(nb)) continue;
          seen.add(nb);
          stack.push(nb);
        }
      }
      components.push(members);
    }

    const groups = [];
    const liveKeys = new Set();
    if (meshEnabled) {
      for (const members of components) {
        if (members.every((id) => hops.has(id))) continue;
        const key = members.slice().sort().join(",");
        liveKeys.add(key);
        if (!state.groupSince.has(key)) state.groupSince.set(key, state.time);
        const sorted = members
          .map((id) => state.drones.find((d) => d.id === id))
          .sort((a, b) => b.battery - a.battery || a.idx - b.idx);
        groups.push({
          id: groups.length + 1,
          members: members.slice().sort(),
          leader: sorted[0].id,
          since: state.groupSince.get(key)
        });
      }
    }
    for (const key of Array.from(state.groupSince.keys())) {
      if (!liveKeys.has(key)) state.groupSince.delete(key);
    }

    groups.forEach((g, gi) => {
      for (const id of g.members) {
        const d = state.drones.find((x) => x.id === id);
        if (!d) continue;
        d.group = gi + 1;
        d.leader = id === g.leader;
      }
    });

    const treeKeys = new Set();
    for (const [child, p] of parent.entries()) treeKeys.add(pairKey(child, p));

    for (const e of edges) {
      const da = state.drones.find((d) => d.id === e.a);
      const db = state.drones.find((d) => d.id === e.b);
      e.tree = treeKeys.has(pairKey(e.a, e.b));
      e.local = !!(da && db && da.group && da.group === db.group);
      e.channel = e.kind === "main" || e.kind === "backup" ? "safety" : "telemetry";
      e.hops = Math.max(
        hops.has(e.a) ? hops.get(e.a) : 0,
        hops.has(e.b) ? hops.get(e.b) : 0
      );
    }

    // Quorum is the number of trusted drones that can reach the backup post by
    // any valid route, not just a direct link. Promotion is blocked until enough
    // witnesses agree. Interference in the main post's vicinity makes its loss
    // ambiguous: drones may still hold a valid residual path, so the guard
    // refuses to create two leaders.
    const coord = state.coordination;
    const witnesses = new Set();
    if (state.backup.active) {
      const seen = new Set(["BKUP"]);
      const queue = ["BKUP"];
      for (let qi = 0; qi < queue.length; qi++) {
        const cur = queue[qi];
        for (const nb of adj.get(cur) || []) {
          if (seen.has(nb)) continue;
          seen.add(nb);
          if (nb !== "MAIN" && nb !== "BKUP") witnesses.add(nb);
          queue.push(nb);
        }
      }
    }
    coord.quorum = witnesses.size;
    const residualMainWitnesses = trustedDrones.filter(
      (d) => Math.hypot(MAIN_POS.x - d.pos.x, MAIN_POS.z - d.pos.z) <= CFG.mainRange
    ).length;
    coord.splitBrainRisk =
      !state.main.active &&
      state.handoverTimer > 0 &&
      state.interference &&
      residualMainWitnesses > 0;
    const meshCount = state.edges.filter((e) => e.kind === "mesh").length;
    const safetyCount = state.edges.length - meshCount;
    const bulkCount = Math.round(state.buffered / 40);
    state.channels.safety.load = safetyCount;
    state.channels.telemetry.load = meshCount;
    state.channels.bulk.load = bulkCount;
    state.channels.safety.latency = 0.02 + (state.interference ? 0.06 : 0);
    state.channels.telemetry.latency = 0.08 + (state.storm ? 0.14 : 0);
    state.channels.bulk.latency = 0.24 + (state.interference ? 0.3 : 0);

    let connectedCount = 0;
    let hopSum = 0;
    let freshest = Infinity;
    let groupMembers = 0;

    for (const d of state.drones) {
      const g = d.group ? groups[d.group - 1] : null;
      if (d.failed) {
        d.status = "failed";
        d.obsAge = Math.max(0, state.time - d.failedAt);
      } else if (d.connected) {
        connectedCount++;
        hopSum += d.hops;
        d.status = "connected";
        const mine = state.observations.filter((o) => o.source === d.id);
        const pending = state.pendingObservations.filter((o) => o.source === d.id);
        d.deliveryDelay = pending.length
          ? pending.reduce((sum, o) => sum + Math.max(0, o.deliverAt - o.at), 0) / pending.length
          : 0;
        d.bufferedObservations = d.localQueue.length;
        const lastAt = mine.length ? mine[mine.length - 1].at : state.time - 1.2;
        d.obsAge = Math.max(0.2, state.time - lastAt);
        freshest = Math.min(freshest, d.obsAge);
      } else if (g) {
        d.status = "delayed";
        d.bufferedObservations = d.localQueue.length;
        const mine = state.observations.filter((o) => o.source === d.id);
        const lastAt = mine.length ? mine[mine.length - 1].at : state.time - 5;
        d.obsAge = Math.max(1.2, state.time - lastAt);
        groupMembers++;
        freshest = Math.min(freshest, d.obsAge);
      } else {
        d.status = "isolated";
        d.bufferedObservations = d.localQueue.length;
        const mine = state.observations.filter((o) => o.source === d.id);
        const lastAt = mine.length ? mine[mine.length - 1].at : state.time - 8;
        d.obsAge = Math.max(3, state.time - lastAt);
        freshest = Math.min(freshest, d.obsAge);
      }
    }

    // Independent safety posture: each drone keeps a local failsafe even when
    // coordination or trust is lost. These are simulation states, not firmware.
    for (const d of state.drones) {
      if (d.failed) {
        d.safetyMode = "emergency landing";
        state.safety.emergencyLandings = Math.max(state.safety.emergencyLandings, state.failedDrones.length);
      } else if (!d.trusted) {
        d.safetyMode = "isolated · local hold";
      } else if (d.battery <= state.safety.reserve) {
        d.safetyMode = "battery reserve · RTL";
      } else if (!d.connected && !d.group) {
        d.safetyMode = "lost link · RTL";
      } else {
        d.safetyMode = "nominal";
      }
    }
    state.safety.isolated = state.drones.filter((d) => !d.trusted).map((d) => d.id);
    state.safety.rtlEvents = state.drones.filter((d) => d.safetyMode.indexOf("RTL") >= 0).length;

    state.edges = edges;
    state.nodes = nodes;
    state.hops = hops;
    state.parent = parent;
    state.treeKeys = treeKeys;
    state.activeDrones = activeDrones;
    state.groups = groups;
    state.groupMembers = groupMembers;
    state.connectedCount = connectedCount;
    state.avgHops = connectedCount ? hopSum / connectedCount : 0;
    state.freshest = isFinite(freshest) ? freshest : 0;
  }

  function nodeById(id) {
    if (id === "MAIN") return { id, kind: "main", pos: MAIN_POS, active: state.main.active };
    if (id === "BKUP") return { id, kind: "backup", pos: BKUP_POS, active: state.backup.active };
    return state.drones.find((d) => d.id === id) || null;
  }

  // Expose state lookup used by renderer / UI later in this file.
  const UI = {};


  /* ============================================================
     UI references, fleet list, inspector, event log
     ============================================================ */

  const el = {
    simClock: $("#sim-clock"),
    simState: $("#sim-state"),
    simPause: $("#sim-pause"),
    simStep: $("#sim-step"),
    simReset: $("#sim-reset"),
    simFocus: $("#sim-focus"),
    simFullscreen: $("#sim-fullscreen"),
    metricsChart: $("#metrics-chart"),
    runSnapshot: $("#run-snapshot"),
    fleetList: $("#fleet-list"),
    fleetCount: $("#fleet-count"),
    coordStatus: $("#coord-status"),
    mainCoord: $("#main-coord"),
    mainCoordSub: $("#main-coord-sub"),
    mainCoordDot: $("#main-coord-dot"),
    backupCoord: $("#backup-coord"),
    backupCoordSub: $("#backup-coord-sub"),
    backupCoordDot: $("#backup-coord-dot"),
    mConnected: $("#m-connected"),
    mHops: $("#m-hops"),
    mGroups: $("#m-groups"),
    mFailed: $("#m-failed"),
    mShared: $("#m-shared"),
    mFresh: $("#m-fresh"),
    outcomeVerdict: $("#outcome-verdict"),
    outcomeLive: $("#outcome-live"),
    outcomeAge: $("#outcome-age"),
    outcomeGaps: $("#outcome-gaps"),
    outcomeObserved: $("#outcome-observed"),
    outcomeExpired: $("#outcome-expired"),
    outcomeStale: $("#outcome-stale"),
    outcomeConflicts: $("#outcome-conflicts"),
    outcomeRtl: $("#outcome-rtl"),
    outcomeNote: $("#outcome-note"),
    scenarioCheck: $("#scenario-check"),
    scenarioCheckScore: $("#scenario-check-score"),
    scenarioCheckList: $("#scenario-check-list"),
    scenarioCheckNote: $("#scenario-check-note"),
    compareBlock: $("#compare-block"),
    compareMeta: $("#compare-meta"),
    compareBody: $("#compare-body"),
    compareNote: $("#compare-note"),
    compareReport: $("#compare-report"),
    runCompare: $("#run-compare"),
    runSeed: $("#run-seed"),
    runScenario: $("#run-scenario"),
    runClear: $("#run-clear"),
    runClock: $("#run-clock"),
    runScrub: $("#run-scrub"),
    runScrubTime: $("#run-scrub-time"),
    aiOrderForm: $("#ai-order-form"),
    aiOrderInput: $("#ai-order"),
    aiOrderChips: $("#ai-order-chips"),
    aiOrderReply: $("#ai-order-reply"),
    aiChat: $("#ai-chat"),
    aiChatNew: $("#ai-chat-new"),
    aiConsoleTag: $("#ai-console-tag"),
    aiSettings: $("#ai-settings"),
    aiProviderSelect: $("#ai-provider"),
    aiKeyInput: $("#ai-key"),
    aiModelInput: $("#ai-model"),
    aiEndpointInput: $("#ai-endpoint"),
    aiSave: $("#ai-save"),
    aiTest: $("#ai-test"),
    aiClear: $("#ai-clear"),
    aiSettingsStatus: $("#ai-settings-status"),
    runCopy: $("#run-copy"),
    runParam: $("#run-param"),
    opsAdvanced: $("#ops-advanced"),
    opsLowPower: $("#ops-lowpower"),
    canvasLock: $("#canvas-lock"),
    canvasUnlock: $("#canvas-unlock"),
    simLiveSummary: $("#sim-live-summary"),
    runExport: $("#run-export"),
    runCsv: $("#run-csv"),
    mapOptions: $("#map-options"),
    situationOptions: $("#situation-options"),
    featureChips: $("#feature-chips"),
    featureSummary: $("#feature-summary"),
    runDrill: $("#run-drill"),
    archStatus: $("#arch-status"),
    archLevels: $("#arch-levels"),
    archAuthority: $("#arch-authority"),
    archHeartbeats: $("#arch-heartbeats"),
    archLease: $("#arch-lease"),
    archGuard: $("#arch-guard"),
    archChannels: $("#arch-channels"),
    archSafety: $("#arch-safety"),
    archTrust: $("#arch-trust"),
    archAudit: $("#arch-audit"),
    inspector: $("#inspector"),
    inspectorMode: $("#inspector-mode"),
    eventLog: $("#event-log"),
    stageToast: $("#stage-toast"),
    canvasHint: $("#canvas-hint"),
    camCompass: $("#cam-compass"),
    compassYaw: $("#compass-yaw"),
    compassPitch: $("#compass-pitch"),
    compassNeedle: $("#compass-needle"),
    camPresets: $("#camera-presets"),
    stage: $("#ops")
  };

  const fleetRows = new Map();

  function buildFleet() {
    el.fleetList.innerHTML = "";
    fleetRows.clear();
    for (const d of state.drones) {
      const row = document.createElement("button");
      row.type = "button";
      row.className = "fleet-row";
      row.dataset.node = d.id;
      row.title = "Inspect drone " + d.id;
      row.innerHTML =
        '<span class="fleet-dot ok"></span>' +
        '<span class="fleet-id">' + d.id + "</span>" +
        '<span class="fleet-bat"><i style="width:80%"></i></span>' +
        '<span class="fleet-state">linked</span>';
      row.addEventListener("click", () => selectNode(d.id, false));
      el.fleetList.appendChild(row);
      fleetRows.set(d.id, {
        row,
        dot: row.querySelector(".fleet-dot"),
        bat: row.querySelector(".fleet-bat i"),
        state: row.querySelector(".fleet-state")
      });
    }
  }

  function updateFleet() {
    let active = 0;
    for (const d of state.drones) {
      const refs = fleetRows.get(d.id);
      if (!refs) continue;
      if (!d.failed) active++;
      const dotClass =
        d.status === "failed"
          ? "bad"
          : d.status === "delayed" || d.status === "isolated"
            ? "warn"
            : "ok";
      refs.dot.className = "fleet-dot " + dotClass;
      refs.row.classList.toggle("is-failed", d.failed);
      refs.row.classList.toggle("is-leader", d.leader);
      refs.row.classList.toggle("is-selected", state.selected === d.id);
      refs.bat.style.width = Math.max(2, Math.round(d.battery)) + "%";
      refs.bat.classList.toggle("low", d.battery < 32);
      let label;
      let stateClass = "fleet-state";
      if (d.failed) {
        label = "offline";
        stateClass += " failed";
      } else if (d.operatorTask) {
        label = "tasked";
        stateClass += " tasked";
      } else if (d.leader) {
        label = "leader · G" + d.group;
        stateClass += " leader";
      } else if (d.group) {
        label = "G" + d.group + " · delayed";
      } else if (d.connected) {
        label = d.hops + (d.hops === 1 ? " hop" : " hops");
      } else {
        label = "no route";
      }
      refs.state.className = stateClass;
      refs.state.textContent = label;
      refs.row.title =
        d.id + " · " + (d.mission || "unassigned") +
        " · " + (d.autonomyMode || "idle") +
        " · " + Math.round(d.battery) + "% battery" +
        (d.obstacleState && d.obstacleState !== "clear" ? " · " + d.obstacleState : "");
    }
    el.fleetCount.textContent = active + " units";
  }

  /* ---------------- map & situation controls ---------------- */

  function buildEnvControls() {
    if (el.mapOptions) {
      el.mapOptions.innerHTML = "";
      for (const map of Object.values(MAPS)) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "env-button";
        btn.dataset.map = map.id;
        btn.textContent = map.label;
        btn.title = map.place + " — " + map.hint;
        btn.addEventListener("click", () => setMap(map.id));
        el.mapOptions.appendChild(btn);
      }
    }
    if (el.situationOptions) {
      el.situationOptions.innerHTML = "";
      for (const sit of Object.values(SITUATIONS)) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "env-button";
        btn.dataset.situation = sit.id;
        btn.textContent = sit.label;
        btn.title = sit.hint;
        btn.addEventListener("click", () => setSituation(sit.id));
        el.situationOptions.appendChild(btn);
      }
    }
    updateEnvControls();
    updateDrillButton();
  }

  function updateEnvControls() {
    $$("#map-options [data-map]").forEach((btn) => {
      const active = btn.dataset.map === state.mapId;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
    $$("#situation-options [data-situation]").forEach((btn) => {
      const active = btn.dataset.situation === state.situation;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
  }

  function highlightFeature(id) {
    const f = state.features.find((x) => x.id === id);
    if (!f) return;
    state.highlightFeature = id;
    state.highlightUntil = performance.now() / 1000 + 3.2;
    const type = FEATURE_TYPES[f.type] || FEATURE_TYPES.hotspot;
    toast(
      f.label + " · " + type.label + " · " + f.liveState + " · " + Math.round(f.age) + "s old",
      f.liveState === "live" ? "ok" : "warn"
    );
  }

  function updateFeatureRail(force) {
    if (!el.featureChips) return;
    const sig =
      state.mapId +
      "|" +
      state.situation +
      "|" +
      state.features.map((f) => f.id + f.liveState + Math.round(f.age)).join(",");
    if (!force && sig === state.featureSignature) return;
    state.featureSignature = sig;

    const counts = { live: 0, stale: 0, lost: 0 };
    const frag = document.createDocumentFragment();
    for (const f of state.features) {
      if (counts[f.liveState] !== undefined) counts[f.liveState]++;
      const type = FEATURE_TYPES[f.type] || FEATURE_TYPES.hotspot;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "feature-chip " + f.liveState;
      btn.dataset.feature = f.id;
      btn.title = type.label + " — " + f.liveState + ", " + Math.round(f.age) + "s old";
      btn.innerHTML =
        '<span class="chip-dot" style="--dot:' + type.color + '"></span>' +
        '<span class="chip-name">' + f.label + "</span>" +
        '<span class="chip-state">' +
        (f.liveState === "live" ? "live " + Math.max(0, Math.round(f.age)) + "s" : Math.round(f.age) + "s ago") +
        "</span>";
      btn.addEventListener("click", () => highlightFeature(f.id));
      frag.appendChild(btn);
    }
    el.featureChips.innerHTML = "";
    el.featureChips.appendChild(frag);
    if (el.featureSummary) {
      el.featureSummary.textContent =
        counts.live +
        " live" +
        (counts.stale ? " · " + counts.stale + " stale" : "") +
        (counts.lost ? " · " + counts.lost + " lost" : "");
      el.featureSummary.className = "rail-note" + (counts.lost ? " bad" : counts.stale ? " warn" : "");
    }
  }

  function selectNode(id, focusCanvas = false) {
    state.selected = id;
    updateUI(true);
    if (focusCanvas) {
      const wrap = $(".canvas-wrap");
      if (wrap && state.view === "command") {
        // Keep the point of interaction inside the viewport without jarring jumps.
        const rect = wrap.getBoundingClientRect();
        if (rect.top < 70 || rect.bottom > window.innerHeight) {
          wrap.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center" });
        }
      }
    }
  }

  function updateInspector(force) {
    if (!el.inspector) return;
    const sig = [
      state.selected || "fleet",
      state.acting,
      state.connectedCount,
      state.groups.length,
      state.buffered | 0,
      state.records | 0,
      state.coordination.epoch,
      state.coordination.quorum,
      state.coordination.rejected,
      state.audit.length,
      state.selected ? inspectorNodeSignature(state.selected) : ""
    ].join("~");
    if (!force && sig === state.inspectorSignature) return;
    state.inspectorSignature = sig;

    el.inspectorMode.textContent = state.selected
      ? state.selected === "MAIN"
        ? "main coordinator"
        : state.selected === "BKUP"
          ? "backup coordinator"
          : "drone " + state.selected
      : "fleet overview";

    if (!state.selected) {
      el.inspector.innerHTML =
        '<div class="inspector-empty">' +
        "<p>Select any drone, the Main AI or the Backup AI to inspect route, freshness and link health. Click empty space to return here.</p>" +
        '<p class="hint">' +
        state.connectedCount +
        " CONNECTED · " +
        state.groups.length +
        " LOCAL GROUPS · " +
        Math.round(state.buffered) +
        " BUFFERED</p>" +
        "</div>";
      return;
    }

    if (state.selected === "MAIN" || state.selected === "BKUP") {
      const isMain = state.selected === "MAIN";
      const active = isMain ? state.main.active : state.backup.active;
      const acting = state.acting === state.selected;
      const dot = active ? (acting ? "ok" : "") : "bad";
      const tag = !active ? "OFFLINE" : acting ? "ACTING PRIMARY" : "STANDBY";
      el.inspector.innerHTML =
        '<div class="inspector-ident">' +
        '<span class="status-dot ' + dot + '"></span>' +
        "<div><strong>" + (isMain ? "Main post" : "Backup post") + "</strong>" +
        "<small>" + (isMain ? "fixed ground station · map start" : "fixed ground station · map end") + "</small></div>" +
        '<span class="inspector-tag ' + (!active ? "failed" : "") + '">' + tag + "</span>" +
        "</div>" +
        '<dl class="inspector-rows">' +
        row("Authority", active ? (acting ? "primary" : "standby") : "unavailable", active ? (acting ? "ok" : "") : "bad") +
        row("Station", isMain ? "ground post · start of map" : "ground post · end of map", "") +
        row("Post links", state.edges.filter((e) => e.kind === "main" || e.kind === "backup").length + " drone uplinks", "") +
        row("Term / epoch", state.coordination.term + " / " + state.coordination.epoch, "") +
        row("Quorum", state.coordination.quorum + " / " + CFG.quorumNeeded + " witnesses", state.coordination.quorum < CFG.quorumNeeded ? "warn" : "ok") +
        row("Split-brain guard", state.coordination.splitBrainRisk ? "BLOCKED" : "armed", state.coordination.splitBrainRisk ? "bad" : "ok") +
        row("Replica age", state.replicaAge.toFixed(1) + "s", state.replicaAge > 4 ? "warn" : "ok") +
        row("Connected drones", state.connectedCount + " / " + CFG.count, state.connectedCount < CFG.count ? "warn" : "ok") +
        row("Local groups", String(state.groups.length), state.groups.length ? "warn" : "") +
        row("Shared records", fmtNum(state.records), "") +
        row("Buffered records", fmtNum(state.buffered), state.buffered > 0 ? "warn" : "") +
        "</dl>" +
        '<div class="inspector-neighbors"><span class="mono">COORDINATION</span>' +
        '<div class="neighbor-chips">' +
        chip(isMain ? "backup replica" : "health mirror", "route") +
        chip(state.groups.length ? "local coordinators active" : "no local groups", state.groups.length ? "route" : "none") +
        "</div></div>";
      return;
    }

    const d = state.drones.find((x) => x.id === state.selected);
    if (!d) {
      state.selected = null;
      updateInspector(true);
      return;
    }

    const g = d.group ? state.groups[d.group - 1] : null;
    const neighbors = d.failed && d.lastNeighbors
      ? d.lastNeighbors
      : state.edges
          .filter((e) => e.a === d.id || e.b === d.id)
          .map((e) => (e.a === d.id ? e.b : e.a))
          .filter((id) => id !== "MAIN" && id !== "BKUP");
    const hasCoordLink = d.failed && typeof d.lastCoordLink === "boolean"
      ? d.lastCoordLink
      : state.edges.some(
          (e) =>
            (e.a === d.id && (e.b === "MAIN" || e.b === "BKUP")) ||
            (e.b === d.id && (e.a === "MAIN" || e.a === "BKUP"))
        );
    const parent = state.parent.get(d.id);
    const lastObs = state.observations.slice().reverse().find((o) => o.source === d.id);
    const obsTone = d.failed ? "bad" : d.connected ? "ok" : "warn";
    const obsLabel = d.failed ? "stale" : d.connected ? "live" : "delayed";

    el.inspector.innerHTML =
      '<div class="inspector-ident">' +
      '<span class="status-dot ' + (d.failed ? "bad" : d.connected ? "ok" : "warn") + '"></span>' +
      "<div><strong>" + d.id + "</strong><small>" +
      (d.failed ? "lost node" : d.leader ? "local coordinator" : "edge node") +
      (g ? " · group " + g.id : "") +
      "</small></div>" +
      '<span class="inspector-tag ' +
      (d.failed ? "failed" : d.operatorTask ? "tasked" : d.leader ? "leader" : "") + '">' +
      (d.failed ? "OFFLINE" : d.operatorTask ? "TASKED" : d.leader ? "LEADER" : d.connected ? "MESHED" : "DELAYED") +
      "</span></div>" +
      '<dl class="inspector-rows">' +
      row("Identity", d.identity + (d.trusted ? " · verified" : " · revoked"), d.trusted ? "ok" : "bad") +
      row("AI level", d.leader ? "drone + group coordinator" : "drone AI · local safety", "") +
      row("Mission", d.mission || "unassigned", d.operatorTask ? "warn" : "") +
      (d.operatorTask ? row("Lane", "off route · tasked by operator", "warn") : "") +
      row("Flight mode", AUTONOMY_MODES.find((m) => m.id === d.autonomyMode)?.label || d.autonomyMode || "unknown", "") +
      row("Waypoint", d.waypoints && d.waypoints.length ? (d.wpIndex % d.waypoints.length) + 1 + " / " + d.waypoints.length : "none", "") +
      row("Heading", Math.round((d.heading * 180 / Math.PI + 360) % 360) + "° · FOV " + CFG.sensorFov + "°", "") +
      row(
        "Airframe",
        (d.airspeed || 0).toFixed(1) + " m/s · bank " + Math.round((d.bank || 0) * 180 / Math.PI) + "°" +
          (d.trafficConflicts ? " · " + d.trafficConflicts + " traffic avoid" + (d.trafficConflicts === 1 ? "" : "s") : ""),
        d.evading ? "warn" : ""
      ) +
      row("Obstacle", d.obstacleState || "clear", d.obstacleState && d.obstacleState !== "clear" ? "warn" : "ok") +
      row("Safety", d.safetyMode, d.safetyMode === "nominal" ? "ok" : "warn") +
      row("Status", d.failed ? "unresponsive" : d.connected ? "connected" : "local group", d.failed ? "bad" : d.connected ? "ok" : "warn") +
      row("Hops", d.hops != null ? String(d.hops) : "no route", d.hops != null && d.hops > 3 ? "warn" : "") +
      row("Uplink", parent || (d.connected ? state.acting : d.leader ? "local lead" : "buffered"), "") +
      row("Observation", d.failed || !d.connected ? obsLabel : "live", obsTone) +
      row("Freshness", Math.round(d.obsAge) + "s", d.obsAge > 20 ? "bad" : d.obsAge > 6 ? "warn" : "ok") +
      row("Delivery delay", d.deliveryDelay ? d.deliveryDelay.toFixed(1) + "s" : "none queued", d.deliveryDelay > 3 ? "warn" : "") +
      row("Onboard buffer", d.bufferedObservations + " observations", d.bufferedObservations ? "warn" : "ok") +
      row("Last sync", d.failed ? "before loss" : d.connected ? "continuous" : "when linked", "") +
      row(
        "Last record",
        lastObs
          ? lastObs.id + " · " + lastObs.dataType + " · " + lastObs.confidence + "% · exp " + lastObs.expiresAt.toFixed(1) + "s"
          : "none buffered",
        lastObs ? "" : "warn"
      ) +
      "</dl>" +
      '<div class="inspector-actions">' +
      '<button type="button" class="inspector-action' + (state.taskMode === d.id ? " is-armed" : "") + '" data-inspect="task" data-drone="' + d.id + '"' +
      (d.failed ? " disabled" : "") + ' title="Send this aircraft to a hazard or point you click (T)">' +
      '<svg class="icon"><use href="#i-target" /></svg><span>Task…</span></button>' +
      '<button type="button" class="inspector-action" data-inspect="resume" data-drone="' + d.id + '"' +
      (d.failed ? " disabled" : "") + ' title="Put this aircraft back on its planned lane">' +
      '<svg class="icon"><use href="#i-reset" /></svg><span>Resume route</span></button>' +
      "</div>" +
      '<div class="inspector-battery"><span>Battery <b>' + (d.failed ? "0%" : Math.round(d.battery) + "%") + "</b></span>" +
      '<i><b class="' + (d.battery < 32 ? "low" : "") + '" style="width:' + (d.failed ? 0 : Math.round(d.battery)) + '%"></b></i></div>' +
      '<div class="inspector-neighbors"><span class="mono">' +
      (d.failed ? "LAST KNOWN LINKS" : "ACTIVE LINKS") +
      "</span><div class=\"neighbor-chips\">";
    let chipsHtml = "";
    if (neighbors.length) {
      neighbors.slice(0, 10).forEach((id) => {
        const nb = state.drones.find((x) => x.id === id);
        const route = nb && nb.connected === d.connected && nb.group === d.group;
        chipsHtml += chip(id, route ? "route" : "");
      });
    } else {
      chipsHtml += chip("no active mesh links", "none");
    }
    if (hasCoordLink) chipsHtml += chip("command link", "route");
    el.inspector.innerHTML += chipsHtml + "</div></div>";
  }

  function inspectorNodeSignature(id) {
    if (id === "MAIN" || id === "BKUP") {
      return [state.main.active, state.backup.active, state.acting, state.replicaAge.toFixed(0), state.records | 0, state.buffered | 0, state.coordination.epoch, state.coordination.quorum, state.edges.length].join(",");
    }
    const d = state.drones.find((x) => x.id === id);
    if (!d) return "missing";
    const lastObs = state.observations.slice().reverse().find((o) => o.source === id);
    return [d.failed, d.connected, d.hops, d.group, d.leader, Math.round(d.battery), Math.round(d.obsAge), d.trusted, d.safetyMode, lastObs ? lastObs.id : "", d.mission, d.autonomyMode, d.wpIndex, d.obstacleState, d.operatorTask ? d.operatorTask.mission : "", d.bufferedObservations].join(",");
  }

  function row(label, value, tone) {
    return (
      "<div><dt>" + label + "</dt><dd" + (tone ? ' class="' + tone + '"' : "") + ">" + value + "</dd></div>"
    );
  }

  function chip(text, tone) {
    return '<span class="neighbor-chip' + (tone ? " " + tone : "") + '">' + text + "</span>";
  }

  /* ---------------- event log & toast ---------------- */

  function logEvent(message, tone) {
    if (state.silentSim) return;
    state.log.push({
      at: Math.round(state.time * 10) / 10,
      clock: fmtClock(state.time),
      tone: tone || "",
      text: message
    });
    if (state.log.length > 500) state.log.shift();
    if (!el.eventLog) return;
    const li = document.createElement("li");
    if (tone) li.className = tone;
    const time = document.createElement("span");
    time.className = "ev-time";
    time.textContent = fmtClock(state.time);
    const text = document.createElement("span");
    text.className = "ev-text";
    text.textContent = message;
    li.append(time, text);
    el.eventLog.prepend(li);
    while (el.eventLog.children.length > CFG.maxLog) {
      el.eventLog.lastElementChild.remove();
    }
  }

  function auditEvent(actor, action, result) {
    if (state.silentSim) return;
    state.audit.push({
      id: "A" + String(++state.auditSeq).padStart(4, "0"),
      at: Math.round(state.time * 10) / 10,
      clock: fmtClock(state.time),
      actor,
      action,
      result
    });
    if (state.audit.length > 120) state.audit.shift();
  }

  function toast(message, tone) {
    if (state.silentSim || state.seeking) return;
    if (!el.stageToast) return;
    el.stageToast.textContent = message;
    el.stageToast.className = "stage-toast is-visible" + (tone ? " " + tone : "");
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      el.stageToast.classList.remove("is-visible");
    }, 3800);
  }

  function initLogs() {
    state.log.length = 0;
    if (state.silentSim) return;
    if (!el.eventLog) return;
    el.eventLog.innerHTML = "";
    logEvent("Simulation online — 12 drones authenticated", "ok");
    logEvent("Zero-trust identities verified · encrypted channels active", "");
    logEvent("Backup AI replica in sync with Main AI", "");
    logEvent("Shared map loaded — 179 validated records", "");
    logEvent("Privacy guard · onboard processing, minimal payloads", "");
    auditEvent("SYSTEM", "boot", "12 identities verified · encrypted channels · epoch " + state.coordination.epoch);
  }

  /* ============================================================
     Faults, scenarios, restore
     ============================================================ */

  function markFailedDroneList() {
    state.failedDrones = state.drones.filter((d) => d.failed).map((d) => d.id);
  }

  function failMain(quiet) {
    if (!state.main.active) return;
    state.main.active = false;
    state.acting = null;
    state.handoverTimer = CFG.handover;
    state.handoverTotal = CFG.handover;
    state.coordination.lastTransition = state.time;
    logEvent("Main AI unresponsive — health check started (2.5s)", "bad");
    auditEvent("MAIN", "heartbeat", "lost · lease " + state.coordination.lease.toFixed(1) + "s");
    if (!quiet) {
      toast("Main AI lost. The Backup AI is running a health check before taking authority.", "warn");
    }
    computeNetwork();
    updateUI(true);
  }

  function restoreMain(quiet) {
    state.main.active = true;
    state.handoverTimer = 0;
    state.acting = "MAIN";
    state.replicaAge = 0.2;
    state.coordination.term++;
    state.coordination.epoch++;
    state.coordination.splitBrainRisk = false;
    state.coordination.lastTransition = state.time;
    auditEvent("MAIN", "reclaim", "accepted · term " + state.coordination.term + " epoch " + state.coordination.epoch);
    if (!quiet) {
      logEvent("Main AI restored — primary authority resumed", "ok");
      toast("Main AI is back. Backup returned to standby.", "ok");
    }
    computeNetwork();
    updateUI(true);
  }

  function failBackup() {
    if (!state.backup.active) return;
    state.backup.active = false;
    if (state.acting === "BKUP") state.acting = null;
    logEvent("Backup AI offline — central redundancy lost", "warn");
    toast("Backup AI is offline. Redundancy is reduced.", "warn");
    computeNetwork();
    updateUI(true);
  }

  function restoreBackup() {
    if (state.backup.active) return;
    state.backup.active = true;
    logEvent("Backup AI restored — replica resynchronising", "ok");
    if (!state.main.active && !state.acting && state.handoverTimer === 0) {
      state.handoverTimer = CFG.handover;
      state.handoverTotal = CFG.handover;
      logEvent("Backup AI online — health check before taking authority (2.5s)", "warn");
    }
    toast("Backup AI restored and resynchronising.", "ok");
    computeNetwork();
    updateUI(true);
  }

  function toggleMain() {
    if (state.main.active) failMain();
    else restoreMain(false);
  }

  function toggleBackup() {
    if (state.backup.active) failBackup();
    else restoreBackup();
  }

  function failDrone(preferredId, quiet) {
    const candidates = state.drones.filter((d) => !d.failed);
    if (!candidates.length) {
      if (!quiet) toast("Every drone is already offline. Restore the fleet first.", "warn");
      return;
    }
    let d = null;
    if (preferredId) d = candidates.find((x) => x.id === preferredId);
    if (!d && state.selected && state.selected.startsWith("D")) {
      d = candidates.find((x) => x.id === state.selected);
    }
    if (!d) d = pick(candidates);
    // Preserve the last healthy topology so the inspector can explain the loss.
    d.lastNeighbors = state.edges
      .filter((e) => e.a === d.id || e.b === d.id)
      .map((e) => (e.a === d.id ? e.b : e.a))
      .filter((id) => id !== "MAIN" && id !== "BKUP");
    d.lastCoordLink = state.edges.some(
      (e) =>
        (e.a === d.id && (e.b === "MAIN" || e.b === "BKUP")) ||
        (e.b === d.id && (e.a === "MAIN" || e.a === "BKUP"))
    );
    d.failed = true;
    d.failedAt = state.time;
    d.battery = 0;
    d.status = "failed";
    d.connected = false;
    d.hops = null;
    markFailedDroneList();
    state.selected = d.id;
    logEvent("Drone " + d.id + " lost — last known position retained as stale", "bad");
    if (!quiet) {
      toast(d.id + " lost. Its last observation is clearly marked stale.", "warn");
    }
    computeNetwork();
    updateUI(true);
  }

  function isolateDrone(preferredId) {
    const candidates = state.drones.filter((d) => !d.failed);
    if (!candidates.length) {
      toast("No active drone to isolate.", "warn");
      return;
    }
    let d = state.selected && state.selected.startsWith("D")
      ? candidates.find((x) => x.id === (preferredId || state.selected))
      : null;
    if (!d) d = candidates.find((x) => !x.trusted) || pick(candidates);
    d.trusted = !d.trusted;
    const decision = d.trusted ? "retrusted" : "isolated";
    logEvent(
      d.trusted
        ? "Drone " + d.id + " re-authorised — identity re-verified, links restored"
        : "Drone " + d.id + " isolated — credentials revoked, local hold engaged",
      d.trusted ? "ok" : "warn"
    );
    auditEvent("ADMIN", d.trusted ? "retrust" : "isolate", d.id + " · " + decision + " · epoch " + state.coordination.epoch);
    toast(d.id + " " + decision + ". " + (d.trusted ? "Rejoining the trusted mesh." : "Links revoked; safety hold active."), d.trusted ? "ok" : "warn");
    computeNetwork();
    updateUI(true);
  }

  function severLink() {
    computeNetwork();
    if (!state.edges.length) {
      toast("No active mesh links to sever.", "warn");
      return;
    }
    let candidates = state.edges.filter((e) => e.kind === "mesh");
    if (state.selected && state.selected.startsWith("D")) {
      const local = candidates.filter((e) => e.a === state.selected || e.b === state.selected);
      if (local.length) candidates = local;
    }
    if (!candidates.length) {
      toast("Every remaining path is a coordinator link.", "warn");
      return;
    }
    const e = pick(candidates);
            state.severed.push({ a: e.a, b: e.b, born: state.time });
        recordInput("severLink", { a: e.a, b: e.b });
    if (state.severed.length > CFG.maxSevered) state.severed.shift();
    logEvent("Link " + e.a + " ↔ " + e.b + " severed — searching for an alternate route", "warn");
    toast("Link " + e.a + " ↔ " + e.b + " cut. The mesh is rerouting.", "warn");
    computeNetwork();
    updateUI(true);
  }

  function toggleInterference() {
    state.interference = !state.interference;
    if (state.interference) {
      logEvent("Interference zone active — south-west links delayed", "warn");
      toast("Interference zone raised. Affected observations become delayed.", "warn");
    } else {
      logEvent("Interference cleared — delayed links recovering", "ok");
      toast("Interference cleared. Buffered records are reconciling.", "ok");
    }
    computeNetwork();
    updateUI(true);
  }

  function toggleStorm() {
    state.storm = !state.storm;
    if (state.storm) {
      logEvent("Storm partition raised — eastern corridor separated", "warn");
      toast("Eastern group cut off. Watch its local coordinator take over.", "warn");
    } else {
      logEvent("Storm cleared — separated group rejoining the core mesh", "ok");
      toast("Partition closed. The separated group is rejoining.", "ok");
    }
    computeNetwork();
    updateUI(true);
  }

  function runRecall() {
    if (state.recall) {
      toast("Fleet is already returning to base.", "warn");
      return;
    }
    state.recall = true;
    state.recallStart = state.time;
    state.recallUntil = state.time + 6;
    state.safety.manualOverrides++;
    logEvent("Safe recall ordered — fleet returning to base holding pattern", "warn");
    auditEvent("ADMIN", "recall", "manual override · independent safety retained");
    toast("Safe recall ordered. All drones returning to base.", "");
    computeNetwork();
    updateUI(true);
  }

  function clearFaults() {
    state.main.active = true;
    state.backup.active = true;
    state.acting = "MAIN";
    state.handoverTimer = 0;
    state.storm = false;
    state.interference = false;
    state.severed = [];
    state.recall = false;
    state.coordination.heartbeats = { MAIN: 0, BKUP: 0 };
    state.coordination.lease = CFG.leaseSeconds;
    state.coordination.quorum = 0;
    state.coordination.rejected = 0;
    state.coordination.splitBrainRisk = false;
    state.coordination.guardNotified = false;
    state.safety.isolated = [];
    state.safety.rtlEvents = 0;
    for (const d of state.drones) {
      d.trusted = true;
      d.safetyMode = "nominal";
      if (d.failed) {
        d.failed = false;
        d.battery = Math.max(86, d.battery);
      }
      d.failedAt = 0;
      d.rtlNotified = false;
      d.localQueue = [];
    }
    state.pendingObservations = [];
    assignMissions();
    markFailedDroneList();
  }

  function restoreAll() {
    const hadBuffer = state.buffered > 0;
    clearFaults();
    for (const f of state.features) f.observedAt = state.time;
    state.mapSyncAcc = 0;
    computeNetwork();
    state.selected = null;
    logEvent("Restore accepted — links re-established, records reconciling", "ok");
    auditEvent("ADMIN", "restore", "faults cleared · epoch " + state.coordination.epoch);
    toast(
      hadBuffer
        ? "Network restored. Watch buffered records reconcile into the shared map."
        : "Network restored. All links and coordinators are nominal.",
      "ok"
    );
    updateUI(true);
  }

  /* Pass/fail criteria for the guided scenarios. They read the same state the
     panels do, so the verdict a visitor sees is the one the suite asserts. */
  const SCENARIO_CHECKPOINT = 45;
  const SCENARIO_CHECKS = {
    mesh: [
      { id: "partition", label: "Eastern corridor is partitioned", test: (m) => m.groups.length >= 1 },
      { id: "fleet", label: "The fleet keeps flying", test: (m) => m.failedDrones.length === 0 && m.drones.every((d) => d.trusted) },
      { id: "authority", label: "No split-brain promotion", test: (m) => m.acting === "MAIN" && m.epoch === 1 }
    ],
    main: [
      { id: "handover", label: "Backup took authority", test: (m) => m.acting === "BKUP" && !m.mainActive && m.backupActive },
      { id: "epoch", label: "New term and epoch issued", test: (m) => m.epoch > 1 && m.term > 1 && m.failovers >= 1 },
      { id: "trust", label: "No aircraft lost in the handover", test: (m) => m.failedDrones.length === 0 && m.drones.every((d) => d.trusted) }
    ],
    drone: [
      {
        id: "lost",
        label: "D07 is down and has landed",
        test: (m) => m.failedDrones.indexOf("D07") >= 0 && m.drones.some((d) => d.id === "D07" && d.landed)
      },
      {
        id: "fleet",
        label: "The other eleven keep flying",
        test: (m) => m.failedDrones.length === 1 && m.drones.filter((d) => !d.failed).length === 11
      },
      { id: "coverage", label: "The shared map still has fresh cover", test: (m) => m.outcomes.live + m.outcomes.stale > 0 }
    ],
    blackout: [
      {
        id: "lost",
        label: "Only the injected aircraft is lost",
        test: (m) => m.failedDrones.length === 1 && m.failedDrones.indexOf("D05") >= 0
      },
      {
        id: "partition",
        label: "Interference and partition are visible",
        test: (m) => m.storm && m.interference && m.severed.length >= 1 && (m.groups.length >= 1 || !m.acting)
      },
      { id: "buffer", label: "Records buffer instead of being lost", test: (m) => m.buffered > 0 }
    ]
  };

  function scenarioMetrics() {
    return {
      time: state.time,
      drones: state.drones,
      groups: state.groups,
      acting: state.acting,
      epoch: state.coordination.epoch,
      term: state.coordination.term,
      failovers: state.stats.failovers,
      failedDrones: state.failedDrones,
      mainActive: state.main.active,
      backupActive: state.backup.active,
      storm: state.storm,
      interference: state.interference,
      severed: state.severed,
      buffered: state.buffered,
      outcomes: droneSystem.outcomes(state)
    };
  }

  // Pending until the checkpoint, then a frozen result captured from the run so
  // a later restore or rewind does not rewrite the verdict a run earned.
  function scenarioStatus() {
    const checks = state.scenario ? SCENARIO_CHECKS[state.scenario] : null;
    if (!checks) return null;
    if (state.time < SCENARIO_CHECKPOINT) {
      return {
        scenario: state.scenario, pending: true, at: SCENARIO_CHECKPOINT,
        passed: 0, total: checks.length, results: []
      };
    }
    const m = scenarioMetrics();
    const results = checks.map((check) => ({ id: check.id, label: check.label, pass: !!check.test(m) }));
    return {
      scenario: state.scenario, pending: false, at: SCENARIO_CHECKPOINT,
      passed: results.filter((r) => r.pass).length, total: results.length, results: results
    };
  }

  function applyScenarioFaults(name) {
    if (name === "mesh") {
      state.storm = true;
      logEvent("Scenario · storm partition raised over the eastern corridor", "warn");
    } else if (name === "main") {
      computeNetwork();
      failMain(true);
    } else if (name === "drone") {
      computeNetwork();
      failDrone("D07", true);
      setView("command", true);
    } else if (name === "blackout") {
      computeNetwork();
      toggleInterference();
      toggleStorm();
      severLink();
      failDrone("D05", true);
      setView("command", true);
      logEvent("Scenario · comms blackout — interference, partition and D05 lost", "bad");
    }
  }

  function runScenario(name, silent) {
    if (!name || !SCENARIOS[name]) return;
    state.scenario = name;
    resetSim({ scenario: name, silent: true });
    if (!silent) toast(SCENARIOS[name].toast, "warn");
    updateRunMeta();
    syncURL();
  }

  function setMap(id) {
    if (!MAPS[id] || id === state.mapId) return;
    resetSim({ map: id, silent: true });
    const map = currentMap();
    logEvent("Map loaded · " + map.label + " — " + map.place, "ok");
    toast("Map: " + map.label + ". " + map.hint, "");
    updateRunMeta();
    syncURL();
  }

  function setSituation(id) {
    if (!SITUATIONS[id] || id === state.situation) return;
    resetSim({ situation: id, silent: true });
    const sit = currentSituation();
    logEvent("Situation set · " + sit.label, sit.id === "routine" ? "ok" : "warn");
    toast("Situation: " + sit.label + ". " + sit.hint, sit.id === "routine" ? "ok" : "warn");
    updateRunMeta();
    syncURL();
  }

  function resetSim(options) {
    const opts = options || {};
    clearDrill();
    if (opts.seed !== undefined) {
      const next = normalizeSeed(opts.seed);
      if (next !== null) state.seed = next;
    }
    if (opts.scenario !== undefined) {
      state.scenario = opts.scenario && SCENARIOS[opts.scenario] ? opts.scenario : null;
    }
    if (opts.map !== undefined) {
      state.mapId = MAPS[opts.map] ? opts.map : state.mapId;
    }
    if (opts.situation !== undefined) {
      state.situation = SITUATIONS[opts.situation] ? opts.situation : state.situation;
    }
    if (opts.selfHealing !== undefined) {
      state.selfHealing = !!opts.selfHealing;
    } else if (!opts.keepTape) {
      state.selfHealing = true;
    }
    setSeed(state.seed);
    state.time = 0;
    state.step = 0;
    state.tapeCursor = 0;
    state.uiClock = 0;
    if (!opts.keepTape) {
      state.tape.length = 0;
      state.horizon = 0;
      state.compare = null;
      if (typeof renderCompare === "function") renderCompare();
    }
    state.paused = false;
    state.speed = 1;
    state.records = 179;
    state.buffered = 0;
    state.recordAcc = 0;
    state.netAcc = 0;
    state.mapSyncAcc = 0;
    state.packets = [];
    state.packetAcc = 0;
    state.replicaAge = 0.2;
    state.groupSince.clear();
    state.selected = null;
    state.view = "command";
    state.recall = false;
    state.stats = { packets: 0, failovers: 0, reconciliations: 0, observations: 0, expiredObservations: 0, staleRejected: 0, deliveredObservations: 0, deliveryDelaySum: 0, firstDetectionAt: null };
    state.metrics = {
      connectedDroneSeconds: 0,
      deliveredObs: 0,
      deliveryDelaySum: 0,
      deliveryDelayCount: 0,
      firstDetectionAt: null
    };
    state.scenarioResult = null;
    state.orderRun = null;
    state.audit = [];
    state.auditSeq = 0;
    state.observations = [];
    state.pendingObservations = [];
    state.obsSeq = 0;
    state.coordination.term = 1;
    state.coordination.epoch = 1;
    state.coordination.commandSeq = 0;
    state.coordination.lastTransition = 0;
    state.channels = {
      safety: { label: "Safety / control", load: 0, delivered: 0, latency: 0.02 },
      telemetry: { label: "Telemetry / coordination", load: 0, delivered: 0, latency: 0.08 },
      bulk: { label: "Bulk data", load: 0, delivered: 0, latency: 0.24 }
    };
    state.safety.emergencyLandings = 0;
    state.safety.manualOverrides = 0;
    state.history = [];
    state.historyAcc = 0;
    state.historyPackets = 0;
    state.highlightFeature = null;
    state.highlightUntil = 0;
    resetCoverage();
    clearFaults();
    makeStars();
    for (const d of state.drones) {
      d.hops = null;
      d.connected = true;
      d.group = null;
      d.leader = false;
      d.obsAge = 1;
      d.battery = Math.round(rand(72, 97));
      d.phase = rand(0, TAU);
    }
    makeFeatures();
    setCamera("overview");
    setView("command", true);
    updatePauseButton();
    updateSpeedButtons();
    computeNetwork();
    updateMapFeatures(0);
    initLogs();
    if (state.scenario) applyScenarioFaults(state.scenario);
    logEvent("Simulation reset — 12 drones re-registered · seed " + state.seed, "ok");
    logEvent(
      "Shared map · " + currentMap().label + " — " +
        state.features.length + " monitored features · " + currentSituation().label,
      "ok"
    );
    updateUI(true);
    drawTelemetryChart();
    updateRunMeta();
    syncURL();
    if (!opts.silent) {
      toast(
        state.scenario
          ? "Replaying “" + SCENARIOS[state.scenario].label + "” from seed " + state.seed + "."
          : "Simulation reset to T+00:00 · seed " + state.seed + ".",
        state.scenario ? "warn" : "ok"
      );
    }
  }

  function updateDrillButton() {
    if (!el.runDrill) return;
    el.runDrill.classList.toggle("is-active", state.drillActive);
    el.runDrill.setAttribute("aria-pressed", String(state.drillActive));
    const label = el.runDrill.querySelector("span");
    if (label) label.textContent = state.drillActive ? "Drill running" : "Run drill";
  }

  function clearDrill() {
    if (state.drillTimers && state.drillTimers.length) {
      for (const id of state.drillTimers) clearTimeout(id);
      state.drillTimers = [];
    }
    state.drillActive = false;
    updateDrillButton();
  }

  function scheduleDrill(fn, ms) {
    const id = setTimeout(() => {
      if (!state.drillActive) return;
      fn();
    }, ms);
    state.drillTimers.push(id);
  }

  function runDrill() {
    clearDrill();
    state.drillActive = true;
    updateDrillButton();
    setView("command", true);
    logEvent("Automated failure drill started — link partition, then drone loss, then recovery", "warn");
    toast("Automated drill started. Watch the shared map age, then recover.", "warn");

    scheduleDrill(() => {
      state.storm = true;
      computeNetwork();
      logEvent("Drill · eastern corridor partitioned by storm", "warn");
      toast("Drill: mesh partitioned. Local coordination engaged.", "warn");
      updateUI(true);
    }, 900);

    scheduleDrill(() => {
      computeNetwork();
      failDrone(null, true);
      setView("command", true);
      logEvent("Drill · drone lost — its coverage area will go stale", "bad");
      toast("Drill: a drone is down. Its map coverage is now aging.", "warn");
    }, 2800);

    scheduleDrill(() => {
      restoreAll();
      clearDrill();
      logEvent("Automated failure drill complete — all records reconciled", "ok");
      toast("Drill complete. Links restored and the shared map reconciled.", "ok");
      updateUI(true);
    }, 7000);
  }

  function runAction(action) {
    if (state.drillActive) clearDrill();
    if (action !== "restore") {
      state.coordination.commandSeq++;
      auditEvent("ADMIN", action, "authorised · epoch " + state.coordination.epoch + " · seq " + state.coordination.commandSeq);
    }
    switch (action) {
      case "severLink": {
        const before = state.severed.length;
        severLink();
        const cut = state.severed.length > before ? state.severed[state.severed.length - 1] : null;
        recordInput("severLink", cut ? { a: cut.a, b: cut.b } : null);
        break;
      }
      case "interference":
        toggleInterference();
        recordInput("interference", true);
        break;
      case "storm":
        toggleStorm();
        recordInput("storm", true);
        break;
      case "main":
        toggleMain();
        recordInput("main", true);
        break;
      case "backup":
        toggleBackup();
        recordInput("backup", true);
        break;
      case "failDrone": {
        const before = state.failedDrones.slice();
        failDrone();
        const lost = state.failedDrones.filter((id) => before.indexOf(id) < 0)[0] || null;
        recordInput("failDrone", lost);
        break;
      }
      case "isolate": {
        const before = state.drones.map((d) => d.trusted);
        isolateDrone();
        const changed = state.drones.findIndex((d, i) => d.trusted !== before[i]);
        recordInput("isolate", changed >= 0 ? state.drones[changed].id : null);
        break;
      }
      case "recall":
        runRecall();
        recordInput("recall", true);
        break;
      case "restore":
        restoreAll();
        recordInput("restore", true);
        break;
      default:
        break;
    }
  }

  /* ============================================================
     UI refresh
     ============================================================ */

  function opsState() {
    if (state.handoverTimer > 0) return { label: "handover", tone: "warn" };
    if (!state.acting) return { label: "partitioned", tone: "bad" };
    if (state.groups.length) return { label: "degraded", tone: "warn" };
    if (!state.main.active || !state.backup.active) return { label: "degraded", tone: "warn" };
    if (state.storm || state.interference || state.severed.length || state.failedDrones.length || state.recall) {
      return { label: "degraded", tone: "warn" };
    }
    return { label: "nominal", tone: "" };
  }

  function setTag(node, text, tone) {
    node.textContent = text;
    node.className = "status-tag" + (tone ? " " + tone : "");
  }

  function setArchText(node, text, tone) {
    if (!node) return;
    if (node.textContent !== text) node.textContent = text;
    node.className = tone || "";
  }

  function updateArchitecturePanel() {
    const c = state.coordination;
    const trusted = state.drones.filter((d) => d.trusted).length;
    const guard =
      c.splitBrainRisk
        ? { text: "SPLIT-BRAIN GUARD", tone: "bad" }
        : !state.acting
          ? { text: "NO PRIMARY", tone: "bad" }
          : state.handoverTimer > 0
            ? { text: "HANDOVER", tone: "warn" }
            : state.safety.isolated.length
              ? { text: "RESTRICTED", tone: "warn" }
              : state.groups.length
                ? { text: "DEGRADED", tone: "warn" }
                : { text: "GUARDED", tone: "ok" };

    setTag(el.archStatus, guard.text, guard.tone);
    setArchText(
      el.archLevels,
      AI_LEVELS.map((level) => level.label.split(" ")[0].toLowerCase()).join(" · "),
      ""
    );
    setArchText(
      el.archAuthority,
      state.acting
        ? state.acting + " · term " + c.term + " · epoch " + c.epoch + " · seq " + c.commandSeq
        : "none · term " + c.term + " · epoch " + c.epoch,
      state.acting ? "" : "bad"
    );
    setArchText(
      el.archHeartbeats,
      "MAIN " + c.heartbeats.MAIN.toFixed(1) + "s · BKUP " + c.heartbeats.BKUP.toFixed(1) + "s",
      c.heartbeats.MAIN > CFG.leaseSeconds ? "warn" : ""
    );
    setArchText(
      el.archLease,
      c.lease.toFixed(1) + "s left · " + c.quorum + "/" + CFG.quorumNeeded + " witnesses · " + c.rejected + " rejected",
      c.lease <= 0 || c.quorum < CFG.quorumNeeded ? "warn" : "ok"
    );
    setArchText(
      el.archGuard,
      c.splitBrainRisk ? "blocked · ambiguous heartbeat" : "armed · epochs enforced",
      c.splitBrainRisk ? "bad" : "ok"
    );
    setArchText(
      el.archChannels,
      COMM_CHANNELS.map((ch) => {
        const live = state.channels[ch.id];
        return ch.id.charAt(0).toUpperCase() + " " + Math.round(live.load) + "/" + Math.round(live.latency * 1000) + "ms";
      }).join(" · "),
      ""
    );
    const safetyParts = ["geofence", "reserve " + state.safety.reserve + "%"];
    if (state.safety.rtlEvents) safetyParts.push(state.safety.rtlEvents + " RTL");
    if (state.safety.emergencyLandings) safetyParts.push(state.safety.emergencyLandings + " landing");
    setArchText(el.archSafety, safetyParts.join(" · "), state.safety.rtlEvents ? "warn" : "ok");
    setArchText(
      el.archTrust,
      trusted + "/" + CFG.count + " verified · " + (state.privacy.onboardProcessing ? "onboard" : "raw") + " · " + state.safety.isolated.length + " isolated",
      trusted < CFG.count ? "warn" : "ok"
    );
    const last = state.audit[state.audit.length - 1];
    setArchText(
      el.archAudit,
      last ? last.clock + " · " + last.actor + " " + last.action + " → " + last.result : "no signed events yet",
      ""
    );
  }

  // The run's verdict: what is held under live observation, how stale the rest
  // is, and what the fleet spent getting it. Numbers come from the sim.
  function updateOutcomes() {
    if (!el.outcomeLive) return;
    const o = droneSystem.outcomes(state);
    const coverageTone = o.gaps === 0 ? "" : o.coverage >= 0.75 ? "warn" : "bad";
    el.outcomeLive.textContent = o.live + "/" + o.hazards;
    el.outcomeLive.className = coverageTone;
    el.outcomeAge.textContent = o.hazards ? o.meanAge.toFixed(1) + "s" : "no hazards";
    el.outcomeAge.className = o.meanAge > 8 ? "warn" : "";
    el.outcomeGaps.textContent = String(o.gaps);
    el.outcomeGaps.className = coverageTone;
    el.outcomeObserved.textContent = String(o.detected);
    el.outcomeExpired.textContent = String(o.expired);
    el.outcomeExpired.className = o.expired ? "warn" : "";
    el.outcomeStale.textContent = String(o.staleRejected);
    el.outcomeStale.className = o.staleRejected ? "warn" : "";
    el.outcomeConflicts.textContent = String(o.conflicts);
    el.outcomeConflicts.className = o.conflicts ? "warn" : "";
    el.outcomeRtl.textContent = String(o.rtlEvents);
    el.outcomeRtl.className = o.rtlEvents ? "warn" : "";
    const verdict = !o.hazards
      ? "no hazards"
      : o.gaps === 0
        ? "full coverage"
        : o.coverage >= 0.75
          ? "holding"
          : o.live
            ? "degraded"
            : "blind";
    const tone = verdict === "full coverage"
      ? "ok"
      : verdict === "holding"
        ? "warn"
        : verdict === "no hazards"
          ? ""
          : "bad";
    el.outcomeVerdict.textContent = verdict;
    el.outcomeVerdict.className = "mono subtle" + (tone ? " " + tone : "");
    if (el.outcomeNote) {
      el.outcomeNote.textContent = o.hazards
        ? o.live + " live · " + o.stale + " stale · " + o.lost + " lost · " + o.gaps +
          " gap" + (o.gaps === 1 ? "" : "s") + " to re-observe"
        : "Run a scenario to populate this panel — no hazards on this map yet.";
    }
  }

  let liveSummaryText = "";
  let liveSummaryAt = 0;
  // One spoken sentence for assistive tech. Only meaningful changes are
  // announced, and never faster than every four seconds.
  function updateLiveSummary() {
    if (!el.simLiveSummary) return;
    const parts = [];
    if (!state.main.active) {
      parts.push(state.acting === "BKUP"
        ? "Main AI failed, Backup took over"
        : state.handoverTimer > 0
          ? "Main AI failed, health check before Backup takes over"
          : "Main AI failed, no coordinator");
    } else if (state.handoverTimer > 0) {
      parts.push("Coordinator handover in progress");
    }
    if (!state.backup.active) parts.push("Backup AI offline");
    if (state.groups.length) {
      parts.push(state.groups.length + " local group" + (state.groups.length === 1 ? "" : "s") + " running without the Main AI");
    }
    parts.push(state.connectedCount + "/" + CFG.count + " drones connected");
    if (state.failedDrones.length) {
      parts.push(state.failedDrones.length + " drone" + (state.failedDrones.length === 1 ? "" : "s") + " down");
    }
    if (state.interference) parts.push("interference zone active");
    if (state.storm) parts.push("storm partition active");
    const text = parts.join(", ") + ".";
    const now = performance.now();
    if (text === liveSummaryText) return;
    if (liveSummaryText && now - liveSummaryAt < 4000) return;
    liveSummaryText = text;
    liveSummaryAt = now;
    el.simLiveSummary.textContent = text;
  }

  function updateUI(force) {
    if (!el.simClock) return;
    // A seek replays thousands of steps; the panel is refreshed once at the end.
    if (state.seeking) return;

    el.simClock.textContent = fmtClock(state.time);
    if (el.runClock) el.runClock.textContent = fmtClock(state.time);
    updateScrubber();
    const ops = opsState();
    el.simState.textContent = ops.label;
    el.simState.className = "ops-state" + (ops.tone ? " " + ops.tone : "");

    el.mConnected.textContent = state.connectedCount + "/" + CFG.count;
    el.mConnected.className = state.connectedCount < CFG.count ? "warn" : "";
    el.mHops.textContent = state.connectedCount ? state.avgHops.toFixed(1) : "—";
    el.mHops.className = state.avgHops > 2.6 ? "warn" : "";
    el.mGroups.textContent = String(state.groups.length);
    el.mGroups.className = state.groups.length ? "warn" : "";
    const down =
      state.failedDrones.length + (state.main.active ? 0 : 1) + (state.backup.active ? 0 : 1);
    el.mFailed.textContent = String(down);
    el.mFailed.className = down ? "bad" : "";
    el.mShared.textContent = fmtNum(state.records);
    el.mFresh.textContent = state.freshest ? Math.round(state.freshest) + "s" : "—";
    el.mFresh.className = state.freshest > 20 ? "bad" : state.freshest > 6 ? "warn" : "";
    updateOutcomes();
    updateScenarioCheck();

    const coordLabel =
      state.handoverTimer > 0
        ? "Handover"
        : !state.acting
          ? "Partitioned"
          : state.groups.length
            ? "Degraded"
            : ops.label === "nominal"
              ? "Nominal"
              : "Degraded";
    const coordTone =
      coordLabel === "Nominal" ? "ok" : coordLabel === "Partitioned" ? "bad" : "warn";
    setTag(el.coordStatus, coordLabel, coordTone);
    updateArchitecturePanel();
    updateLiveSummary();

    el.mainCoord.classList.toggle("is-failing", !state.main.active);
    el.mainCoord.classList.toggle("is-acting", state.acting === "MAIN");
    el.mainCoordDot.className = "status-dot " + (state.main.active ? "ok" : "bad");
    el.mainCoordSub.textContent = state.main.active
      ? state.acting === "MAIN"
        ? "Shared state · primary"
        : "Online · standby"
      : state.handoverTimer > 0
        ? "Unresponsive · health check " + state.handoverTimer.toFixed(1) + "s"
        : "Unresponsive · offline";

    el.backupCoord.classList.toggle("is-failing", !state.backup.active);
    el.backupCoord.classList.toggle("is-acting", state.acting === "BKUP");
    el.backupCoordDot.className =
      "status-dot " + (!state.backup.active ? "bad" : state.acting === "BKUP" ? "ok" : "");
    el.backupCoordSub.textContent = !state.backup.active
      ? "Unresponsive · offline"
      : state.handoverTimer > 0
        ? "Health check · " + state.handoverTimer.toFixed(1) + "s"
        : state.acting === "BKUP"
          ? "Acting primary · replica " + state.replicaAge.toFixed(1) + "s"
          : "Replica age " + state.replicaAge.toFixed(1) + "s · standby";

    $$(".fault-button[data-action]").forEach((btn) => {
      const a = btn.dataset.action;
      const active =
        (a === "storm" && state.storm) ||
        (a === "interference" && state.interference) ||
        (a === "main" && !state.main.active) ||
        (a === "backup" && !state.backup.active);
      btn.classList.toggle("is-active", active);
      if (a === "storm" || a === "interference" || a === "main" || a === "backup") {
        btn.setAttribute("aria-pressed", String(active));
      }
    });

    $$("[data-scenario]").forEach((chip) => {
      const s = chip.dataset.scenario;
      const running =
        (s === "mesh" && state.storm) ||
        (s === "main" && !state.main.active) ||
        (s === "drone" && state.failedDrones.length > 0) ||
        (s === "blackout" && state.interference && state.storm);
      chip.classList.toggle("is-running", running);
    });

    $$("[data-view]").forEach((btn) => {
      const active = btn.dataset.view === state.view;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });

    updateFleet();
    updateEnvControls();
    updateFeatureRail(force);
    updateInspector(force);
    if (state.view === "topology") {
      $$("[data-camera]").forEach((b) => {
        b.disabled = true;
        b.classList.remove("is-active");
      });
    } else {
      $$("[data-camera]").forEach((b) => {
        b.disabled = false;
      });
    }
    drawTelemetryChart();
  }

  let scenarioCheckKey = "";
  function updateScenarioCheck() {
    const node = el.scenarioCheck;
    if (!node) return;
    const status = state.scenarioResult || scenarioStatus();
    if (!status) {
      node.hidden = true;
      scenarioCheckKey = "";
      return;
    }
    node.hidden = false;
    const key = [
      status.scenario,
      status.pending ? "pending" : "done",
      status.passed,
      status.total,
      (status.results || []).map((r) => (r.pass ? "1" : "0")).join("")
    ].join("|");
    if (key === scenarioCheckKey) return;
    scenarioCheckKey = key;
    if (el.scenarioCheckScore) {
      el.scenarioCheckScore.textContent = status.pending
        ? "checks at " + fmtClock(status.at)
        : status.passed + "/" + status.total + " passed";
      el.scenarioCheckScore.className =
        "mono subtle" + (status.pending ? "" : status.passed === status.total ? " ok" : " bad");
    }
    if (el.scenarioCheckList) {
      el.scenarioCheckList.innerHTML = "";
      for (const check of status.results) {
        const li = document.createElement("li");
        li.className = "scenario-check-item " + (check.pass ? "ok" : "bad");
        li.textContent = (check.pass ? "✓ " : "✗ ") + check.label;
        el.scenarioCheckList.appendChild(li);
      }
    }
    if (el.scenarioCheckNote) {
      el.scenarioCheckNote.textContent = status.pending
        ? "This scenario is checked against its criteria after " + status.at + " simulated seconds."
        : status.passed === status.total
          ? "All criteria held at " + fmtClock(status.at) + "."
          : "One or more criteria failed at " + fmtClock(status.at) + ".";
    }
  }

  function updatePauseButton() {
    if (!el.simPause) return;
    el.simPause.setAttribute("aria-pressed", String(state.paused));
    const label = el.simPause.querySelector("span");
    if (label) label.textContent = state.paused ? "Resume" : "Pause";
    el.simPause.title = (state.paused ? "Resume" : "Pause") + " simulation (Space)";
  }

  function updateSpeedButtons() {
    $$("[data-speed]").forEach((btn) => {
      const on = Number(btn.dataset.speed) === state.speed;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", String(on));
    });
  }

  /* ============================================================
     Reproducible runs, share links & export
     ============================================================ */

  function scenarioLabel() {
    return state.scenario && SCENARIOS[state.scenario] ? SCENARIOS[state.scenario].label : "Free run";
  }

  function updateRunMeta() {
    if (state.silentSim) return;
    if (el.runSeed) el.runSeed.textContent = String(state.seed);
    if (el.runScenario) el.runScenario.textContent = scenarioLabel();
    if (el.runClock) el.runClock.textContent = fmtClock(state.time);
    if (el.runClear) el.runClear.hidden = !state.scenario;
    updateScrubber();
  }

  function clearScenario() {
    state.scenario = null;
    resetSim({ scenario: null, silent: true });
    toast("Free run — scenario cleared · seed " + state.seed + ".", "ok");
    updateRunMeta();
    syncURL();
  }

  /* ---------------- run tape: deterministic rewind --------------
     The sim is a pure function of (seed, map, situation, scenario) plus the
     operator's inputs, and every input lands on a fixed-step boundary. Keeping
     those inputs by step is enough to rebuild any moment of a run: replay the
     scenario from T+00:00 and re-apply each input at the step it was made.
     Nothing but the tape is stored, so a shared moment stays small and exact. */

  const SEEK_MAX_SECONDS = 900;
  const TAPE_CODES = {
    severLink: "L", interference: "I", storm: "S", main: "M", backup: "B",
    failDrone: "D", isolate: "X", recall: "R", restore: "F", task: "T", resume: "P"
  };
  const TAPE_KINDS = {
    L: "severLink", I: "interference", S: "storm", M: "main", B: "backup",
    D: "failDrone", X: "isolate", R: "recall", F: "restore", T: "task", P: "resume"
  };

  function recordInput(kind, arg) {
    if (state.replaying || state.seeking || state.applyingTape) return;
    // A new input at this step replaces whatever the old timeline had later, so
    // rewinding and acting again forks the run instead of double-applying it.
    while (state.tape.length && state.tape[state.tape.length - 1].step > state.step) {
      state.tape.pop();
    }
    state.tape.push({
      step: state.step,
      kind: kind,
      arg: arg === undefined ? null : arg,
      applied: true
    });
    state.tapeCursor = Math.min(state.tapeCursor, state.tape.length);
    state.horizon = Math.max(state.horizon, state.step);
  }

  function drainTape(step) {
    const tape = state.tape;
    while (state.tapeCursor < tape.length && tape[state.tapeCursor].step <= step) {
      const entry = tape[state.tapeCursor++];
      if (entry.applied) continue;
      entry.applied = true;
      applyTapeEntry(entry);
    }
  }

  function applyTapeEntry(entry) {
    state.applyingTape = true;
    try {
      if (entry.kind === "severLink" && entry.arg) {
        state.severed.push({ a: entry.arg.a, b: entry.arg.b, born: state.time });
        if (state.severed.length > CFG.maxSevered) state.severed.shift();
        logEvent("Link " + entry.arg.a + " ↔ " + entry.arg.b + " severed — searching for an alternate route", "warn");
        computeNetwork();
        updateUI(true);
      } else if (entry.kind === "failDrone") {
        failDrone(entry.arg, true);
      } else if (entry.kind === "isolate") {
        isolateDrone(entry.arg);
      } else if (entry.kind === "task" && entry.arg) {
        sendDroneTo(entry.arg.id, { x: entry.arg.x, z: entry.arg.z });
      } else if (entry.kind === "resume") {
        resumeRoute(entry.arg);
      } else {
        runAction(entry.kind);
      }
    } finally {
      state.applyingTape = false;
    }
  }

  function encodeTape(limitStep) {
    const parts = [];
    const coord = (v) => Math.round(Number(v) * 100) / 100;
    for (const entry of state.tape) {
      if (entry.step > limitStep) continue;
      const code = TAPE_CODES[entry.kind];
      if (!code) continue;
      const fields = [entry.step.toString(36), code];
      if (entry.kind === "severLink" && entry.arg) {
        fields.push(entry.arg.a, entry.arg.b);
      } else if (entry.kind === "task" && entry.arg) {
        fields.push(entry.arg.id, coord(entry.arg.x), coord(entry.arg.z));
      } else if (entry.arg) {
        fields.push(entry.arg);
      }
      parts.push(fields.join(","));
    }
    return parts.join(";");
  }

  function decodeTape(raw) {
    const entries = [];
    if (raw) {
      for (const part of String(raw).split(";")) {
        const fields = part.split(",");
        if (fields.length < 2) continue;
        const step = parseInt(fields[0], 36);
        const kind = TAPE_KINDS[fields[1]];
        if (!kind || !isFinite(step) || step < 0) continue;
        let arg = null;
        if (kind === "severLink") {
          if (fields.length < 4) continue;
          arg = { a: fields[2], b: fields[3] };
        } else if (kind === "task") {
          if (fields.length < 5) continue;
          const x = Number(fields[3]);
          const z = Number(fields[4]);
          if (!isFinite(x) || !isFinite(z)) continue;
          arg = { id: fields[2], x: x, z: z };
        } else if (fields[2]) {
          arg = fields[2];
        }
        entries.push({ step: step, kind: kind, arg: arg, applied: false });
      }
    }
    entries.sort((a, b) => a.step - b.step);
    return entries;
  }

  function updateScrubber() {
    if (!el.runScrub) return;
    const stepSize = droneSystem.config.simStep;
    const max = Math.max(state.horizon, 1);
    if (el.runScrub.max !== String(max)) el.runScrub.max = String(max);
    if (!state.scrubbing) el.runScrub.value = String(Math.min(state.step, max));
    el.runScrub.disabled = state.horizon < 1;
    if (el.runScrubTime) {
      const shown = state.scrubbing ? Number(el.runScrub.value) : state.step;
      el.runScrubTime.textContent = fmtClock(shown * stepSize);
    }
    // Name the URL parameter this timeline writes, so a shared link makes sense.
    if (el.runParam) {
      const seconds = Math.round(state.step * stepSize * 10) / 10;
      el.runParam.textContent = "?t=" + seconds.toFixed(1) + "s";
    }
  }

  // Rebuild the run at `target` fixed steps from T+00:00. Replay rather than
  // snapshot: the tape is tiny, and re-running the same steps keeps a rewind
  // bit-identical to the live run instead of accumulating saved state.
  function seekToStep(target, opts) {
    const options = opts || {};
    if (state.seeking) return;
    const stepSize = droneSystem.config.simStep;
    const maxSteps = Math.round(SEEK_MAX_SECONDS / stepSize);
    const goal = clamp(Math.round(Number(target) || 0), 0, maxSteps);
    if (goal === state.step && !options.force) return;
    const cam = {
      yaw: state.camGoal.yaw,
      pitch: state.camGoal.pitch,
      dist: state.camGoal.dist,
      target: state.camGoal.target.slice(),
      auto: state.camGoal.auto
    };
    const view = state.view;
    state.seeking = true;
    state.replaying = true;
    resetSim({ keepTape: true, silent: true });
    state.tapeCursor = 0;
    for (const entry of state.tape) entry.applied = false;
    while (state.step < goal) updateSim(stepSize);
    drainTape(state.step);
    state.replaying = false;
    state.seeking = false;
    state.paused = true;
    state.camGoal.yaw = cam.yaw;
    state.camGoal.pitch = cam.pitch;
    state.camGoal.dist = cam.dist;
    state.camGoal.target = cam.target;
    state.camGoal.auto = cam.auto;
    state.camera.yaw = cam.yaw;
    state.camera.pitch = cam.pitch;
    state.camera.dist = cam.dist;
    state.camera.target = cam.target.slice();
    if (view !== state.view) setView(view, true);
    updatePauseButton();
    updateUI(true);
    updateRunMeta();
    render(performance.now() / 1000);
    syncURL();
    if (!options.silent) {
      toast("Rewound to " + fmtClock(state.time) + " — the run is paused here.", "");
    }
  }

  function buildShareURL(anchor) {
    const url = new URL(window.location.href);
    url.searchParams.set("seed", String(state.seed));
    if (state.scenario) url.searchParams.set("scenario", state.scenario);
    else url.searchParams.delete("scenario");
    url.searchParams.set("map", state.mapId);
    url.searchParams.set("situation", state.situation);
    // `t` is the moment, `ops` the operator inputs that led to it. Together they
    // reopen the same instant, not just the same initial conditions.
    const seconds = Math.round(state.step * droneSystem.config.simStep * 10) / 10;
    if (seconds > 0) url.searchParams.set("t", seconds.toFixed(1));
    else url.searchParams.delete("t");
    const ops = encodeTape(state.step);
    if (ops) url.searchParams.set("ops", ops);
    else url.searchParams.delete("ops");
    if (anchor && !url.hash) url.hash = "simulator";
    return url.toString();
  }

  // Rapid map/situation/scenario changes should not flood the browser history
  // API; only the final state of a burst needs to be shareable.
  let syncURLTimer = 0;
  function syncURL() {
    if (state.silentSim) return;
    if (syncURLTimer) clearTimeout(syncURLTimer);
    syncURLTimer = setTimeout(() => {
      syncURLTimer = 0;
      try {
        window.history.replaceState(null, "", buildShareURL(false));
      } catch (e) {
        /* file:// or older browsers may reject history updates */
      }
    }, 120);
  }

  function readRunURL() {
    const params = new URLSearchParams(window.location.search);
    const seedParam = params.get("seed");
    const parsed = seedParam !== null ? normalizeSeed(seedParam) : null;
    state.seed = parsed !== null ? parsed : makeSeed();
    const scenarioParam = (params.get("scenario") || "").toLowerCase();
    state.scenario = SCENARIOS[scenarioParam] ? scenarioParam : null;
    const mapParam = (params.get("map") || "").toLowerCase();
    state.mapId = MAPS[mapParam] ? mapParam : "wildfire";
    const situationParam = (params.get("situation") || "").toLowerCase();
    state.situation = SITUATIONS[situationParam] ? situationParam : "routine";
    const tParam = Number(params.get("t"));
    state.startAt = isFinite(tParam) && tParam > 0 ? Math.min(tParam, SEEK_MAX_SECONDS) : 0;
    state.tape = decodeTape(params.get("ops"));
    state.tapeCursor = 0;
    state.horizon = state.tape.length ? state.tape[state.tape.length - 1].step : 0;
  }

  async function copyRunLink() {
    const link = buildShareURL(true);
    let copied = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(link);
        copied = true;
      }
    } catch (e) {
      copied = false;
    }
    if (!copied) {
      try {
        const ta = document.createElement("textarea");
        ta.value = link;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.top = "-1000px";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand("copy");
        ta.remove();
      } catch (e) {
        copied = false;
      }
    }
    toast(
      copied
        ? "Run link copied — seed " + state.seed + " · " + scenarioLabel() + " · opens at " + fmtClock(state.time) + "."
        : "Copy blocked by the browser. The run URL is in the address bar.",
      copied ? "ok" : "warn"
    );
  }

  function buildRunSummary() {
    const ops = opsState();
    return {
      app: "NEXUS AI",
      kind: "simulation-run",
      version: "6.0.0",
      generatedAt: new Date().toISOString(),
      world: {
        halfExtent: WORLD.halfExtent,
        width: WORLD.halfExtent * 2,
        scale: WORLD.scale,
        gridN: WORLD.gridN,
        posts: {
          main: { x: MAIN_POS.x, z: MAIN_POS.z },
          backup: { x: BKUP_POS.x, z: BKUP_POS.z }
        }
      },
      seed: state.seed,
      scenario: state.scenario
        ? { id: state.scenario, label: scenarioLabel() }
        : null,
      clock: {
        seconds: Math.round(state.time * 10) / 10,
        label: fmtClock(state.time)
      },
      state: ops.label,
      notes:
        "Same seed + scenario reproduce the same random sequence. Real time and frame rate may differ.",
      nodes: {
        drones: CFG.count,
        coordinators: 2,
        connected: state.connectedCount,
        failedDrones: state.failedDrones.slice(),
        localGroups: state.groups.length,
        avgHops: Number(state.avgHops.toFixed(2))
      },
      fleet: state.drones.map((d) => ({
        id: d.id,
        mission: d.mission,
        flightMode: d.autonomyMode,
        waypointIndex: d.wpIndex,
        waypointCount: d.waypoints.length,
        waypoints: d.waypoints.map((wp) => ({ x: wp.x, z: wp.z, type: wp.type })),
        headingDegrees: Math.round((d.heading * 180 / Math.PI + 360) % 360),
        sensorFovDegrees: CFG.sensorFov,
        position: { x: Math.round(d.pos.x * 10) / 10, y: Math.round(d.pos.y * 10) / 10, z: Math.round(d.pos.z * 10) / 10 },
        obstacleState: d.obstacleState,
        onboardObservations: d.bufferedObservations,
        deliveryDelaySeconds: Number(d.deliveryDelay.toFixed(2)),
        windOffset: { x: Number(d.windOffset.x.toFixed(2)), z: Number(d.windOffset.z.toFixed(2)) }
      })),
      coordinators: {
        mainActive: state.main.active,
        backupActive: state.backup.active,
        acting: state.acting || null,
        handoverSeconds: Number(state.handoverTimer.toFixed(2)),
        replicaAgeSeconds: Number(state.replicaAge.toFixed(2))
      },
      architecture: {
        aiLevels: AI_LEVELS.map((level) => ({ id: level.id, label: level.label, role: level.role })),
        autonomy: {
          modes: AUTONOMY_MODES.map((m) => ({ id: m.id, label: m.label })),
          cruiseSpeed: CFG.cruiseSpeed,
          sensorFovDegrees: CFG.sensorFov,
          obstacleMargin: CFG.obstacleMargin,
          pendingObservations: state.pendingObservations.length,
          maxPending: CFG.maxPending
        },
        coordination: {
          term: state.coordination.term,
          epoch: state.coordination.epoch,
          leaseSeconds: Number(state.coordination.lease.toFixed(2)),
          heartbeats: {
            main: Number(state.coordination.heartbeats.MAIN.toFixed(2)),
            backup: Number(state.coordination.heartbeats.BKUP.toFixed(2))
          },
          quorum: state.coordination.quorum,
          quorumNeeded: CFG.quorumNeeded,
          commandSequence: state.coordination.commandSeq,
          staleCommandsRejected: state.coordination.rejected,
          splitBrainRisk: state.coordination.splitBrainRisk
        },
        channels: COMM_CHANNELS.map((ch) => {
          const live = state.channels[ch.id];
          return {
            id: ch.id,
            label: ch.label,
            priority: ch.priority,
            activeLinks: Math.round(live.load),
            delivered: Math.round(live.delivered),
            latencyMs: Math.round(live.latency * 1000)
          };
        }),
        safety: {
          geofence: state.safety.geofence,
          batteryReserve: state.safety.reserve,
          emergencyLandings: state.safety.emergencyLandings,
          rtlEvents: state.safety.rtlEvents,
          manualOverrides: state.safety.manualOverrides,
          isolatedDrones: state.safety.isolated.slice()
        },
        privacy: {
          onboardProcessing: state.privacy.onboardProcessing,
          minimalPayload: state.privacy.minimalPayload,
          retentionSeconds: state.privacy.retentionSeconds
        },
        performanceTargets: PERF_TARGETS
      },
      map: {
        id: state.mapId,
        label: currentMap().label,
        place: currentMap().place,
        situation: {
          id: state.situation,
          label: currentSituation().label
        },
        features: state.features.map((f) => ({
          id: f.id,
          type: f.type,
          label: f.label,
          state: f.liveState,
          ageSeconds: Math.round(f.age * 10) / 10,
          confidence: f.confidence,
          observers: f.observers,
          sourceDrone: f.sourceDrone,
          observationId: f.observationId,
          dataType: f.dataType,
          fused: f.fused,
          expiresAtSeconds: Math.round(f.expiresAt * 10) / 10,
          radius: Math.round(f.r * 10) / 10
        })),
        observations: state.observations.map((o) => ({
          id: o.id,
          featureId: o.featureId,
          source: o.source,
          observers: o.observers.slice(),
          atSeconds: o.at,
          position: { x: o.x, z: o.z },
          confidence: o.confidence,
          dataType: o.dataType,
          status: o.status,
          channel: o.channel,
          epoch: o.epoch,
          expiresAtSeconds: o.expiresAt
        })),
        records: Math.round(state.records),
        buffered: Math.round(state.buffered),
        freshestSeconds: state.freshest ? Math.round(state.freshest) : null
      },
      links: {
        total: state.edges.length,
        mesh: state.edges.filter((e) => e.kind === "mesh").length,
        tree: state.edges.filter((e) => e.tree).length
      },
      faults: {
        storm: state.storm,
        interference: state.interference,
        recall: state.recall,
        severedLinks: state.severed.map((s) => ({
          a: s.a,
          b: s.b,
          atSeconds: Math.round(s.born * 10) / 10
        })),
        failedDrones: state.failedDrones.slice()
      },
      counters: {
        packetsSpawned: state.stats.packets,
        failovers: state.stats.failovers,
        reconciliations: state.stats.reconciliations,
        observationsQueued: state.stats.observations,
        observationsExpired: state.stats.expiredObservations,
        observationsRejectedEpoch: state.stats.staleRejected
      },
      telemetry: {
        intervalSeconds: 0.5,
        samples: state.history.map((s) => ({
          atSeconds: Math.round(s.t * 10) / 10,
          connected: s.connected,
          buffered: s.buffered,
          packetsPerSecond: s.packetRate,
          localGroups: s.groups
        }))
      },
      events: state.log.slice(-200).map((e) => ({
        atSeconds: e.at,
        clock: e.clock,
        tone: e.tone,
        text: e.text
      })),
      audit: state.audit.slice(-200).map((e) => ({
        id: e.id,
        atSeconds: e.at,
        clock: e.clock,
        actor: e.actor,
        action: e.action,
        result: e.result
      }))
    };
  }

  function csvCell(value) {
    const text = value === null || value === undefined ? "" : String(value);
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }

  function downloadText(name, mime, text) {
    const blob = new Blob([text], { type: mime + ";charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function runFileName(extension) {
    return (
      "nexus-run-" +
      state.seed +
      "-" +
      (state.scenario || "free") +
      "." +
      extension
    );
  }

  function exportRunJSON() {
    downloadText(runFileName("json"), "application/json", JSON.stringify(buildRunSummary(), null, 2));
    toast("Run exported as JSON — seed " + state.seed + " · " + scenarioLabel() + ".", "ok");
  }

  function exportRunCSV() {
    const s = buildRunSummary();
    const rows = [
      ["metric", "value"],
      ["app", s.app],
      ["generated_at", s.generatedAt],
      ["seed", s.seed],
      ["scenario", s.scenario ? s.scenario.id : "free"],
      ["scenario_label", s.scenario ? s.scenario.label : "Free run"],
      ["map_id", s.map.id],
      ["map_label", s.map.label],
      ["world_extent", s.world.width],
      ["main_post", s.world.posts.main.x + "," + s.world.posts.main.z],
      ["backup_post", s.world.posts.backup.x + "," + s.world.posts.backup.z],
      ["situation_id", s.map.situation.id],
      ["situation_label", s.map.situation.label],
      ["features_live", s.map.features.filter((f) => f.state === "live").length],
      ["features_stale", s.map.features.filter((f) => f.state === "stale").length],
      ["features_lost", s.map.features.filter((f) => f.state === "lost").length],
      ["clock_seconds", s.clock.seconds],
      ["clock_label", s.clock.label],
      ["state", s.state],
      ["drones_total", s.nodes.drones],
      ["drones_connected", s.nodes.connected],
      ["drones_failed", s.nodes.failedDrones.join(" ")],
      ["drone_flight_modes", s.fleet.map((d) => d.id + ":" + d.flightMode).join(" ")],
      ["drone_missions", s.fleet.map((d) => d.id + ":" + d.mission).join(" ")],
      ["local_groups", s.nodes.localGroups],
      ["avg_hops", s.nodes.avgHops],
      ["main_active", s.coordinators.mainActive],
      ["backup_active", s.coordinators.backupActive],
      ["acting_coordinator", s.coordinators.acting || "none"],
      ["handover_seconds", s.coordinators.handoverSeconds],
      ["replica_age_seconds", s.coordinators.replicaAgeSeconds],
      ["coordination_term", s.architecture.coordination.term],
      ["coordination_epoch", s.architecture.coordination.epoch],
      ["lease_seconds", s.architecture.coordination.leaseSeconds],
      ["quorum", s.architecture.coordination.quorum + "/" + s.architecture.coordination.quorumNeeded],
      ["command_sequence", s.architecture.coordination.commandSequence],
      ["stale_commands_rejected", s.architecture.coordination.staleCommandsRejected],
      ["split_brain_risk", s.architecture.coordination.splitBrainRisk],
      ["channel_safety", s.architecture.channels[0].activeLinks + " links · " + s.architecture.channels[0].latencyMs + "ms"],
      ["channel_telemetry", s.architecture.channels[1].activeLinks + " links · " + s.architecture.channels[1].latencyMs + "ms"],
      ["channel_bulk", s.architecture.channels[2].activeLinks + " links · " + s.architecture.channels[2].latencyMs + "ms"],
      ["safety_posture", s.architecture.safety.geofence ? "geofenced" : "open"],
      ["battery_reserve", s.architecture.safety.batteryReserve],
      ["isolated_drones", s.architecture.safety.isolatedDrones.join(" ")],
      ["privacy", s.architecture.privacy.onboardProcessing ? "onboard-minimal" : "raw"],
      ["records", s.map.records],
      ["buffered", s.map.buffered],
      ["freshest_seconds", s.map.freshestSeconds],
      ["links_total", s.links.total],
      ["links_mesh", s.links.mesh],
      ["links_tree", s.links.tree],
      ["packets_spawned", s.counters.packetsSpawned],
      ["failovers", s.counters.failovers],
      ["reconciliations", s.counters.reconciliations],
      ["observations_queued", s.counters.observationsQueued],
      ["observations_expired", s.counters.observationsExpired],
      ["observations_epoch_rejected", s.counters.observationsRejectedEpoch],
      ["pending_observations", s.architecture.autonomy.pendingObservations],
      ["storm", s.faults.storm],
      ["interference", s.faults.interference],
      ["recall", s.faults.recall],
      ["severed_links", s.faults.severedLinks.map((l) => l.a + "-" + l.b).join(" ")]
    ];
    const csv = rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
    downloadText(runFileName("csv"), "text/csv", csv);
    toast("Run exported as CSV — seed " + state.seed + ".", "ok");
  }

  /* ---------------- Compare mode (self-healing ON vs baseline) ---------------- */

  function cloneTape(entries) {
    return (entries || []).map((e) => ({
      step: e.step,
      kind: e.kind,
      arg: e.arg && typeof e.arg === "object" ? { ...e.arg } : e.arg,
      applied: !!e.applied
    }));
  }

  function coveragePercent() {
    const cover = ensureCoverage();
    let swept = 0;
    for (let i = 0; i < cover.length; i++) if (cover[i] > -1e5) swept++;
    return cover.length ? (swept / cover.length) * 100 : 0;
  }

  function captureCompareMetrics() {
    const elapsed = state.time;
    const totalDroneSeconds = CFG.count * Math.max(elapsed, 0);
    const delivered = state.stats.deliveredObservations || 0;
    const delaySum = state.stats.deliveryDelaySum || 0;
    const undeliveredPending = state.pendingObservations.length;
    const undeliveredOnboard = state.drones.reduce((sum, d) => {
      const q = Array.isArray(d.localQueue) ? d.localQueue.length : 0;
      return sum + q;
    }, 0);
    return {
      elapsedSeconds: elapsed,
      connectedPct: totalDroneSeconds > 0 ? (state.metrics.connectedDroneSeconds / totalDroneSeconds) * 100 : 100,
      deliveredObservations: delivered,
      lostObservations: (state.stats.expiredObservations || 0) + (state.stats.staleRejected || 0),
      notYetDelivered: undeliveredPending + undeliveredOnboard,
      avgDeliveryDelaySeconds: delivered > 0 ? delaySum / delivered : null,
      firstDetectionSeconds: state.stats.firstDetectionAt == null ? null : state.stats.firstDetectionAt,
      areaCoveredPct: coveragePercent()
    };
  }

  function replayRunTo(targetStep, selfHealing) {
    const stepSize = droneSystem.config.simStep;
    const maxSteps = Math.round(SEEK_MAX_SECONDS / stepSize);
    const goal = clamp(Math.round(Number(targetStep) || 0), 0, maxSteps);
    resetSim({ keepTape: true, silent: true, selfHealing: selfHealing });
    state.tapeCursor = 0;
    for (const entry of state.tape) entry.applied = false;
    state.replaying = true;
    while (state.step < goal) updateSim(stepSize);
    drainTape(state.step);
    state.replaying = false;
    return captureCompareMetrics();
  }

  function compareTargetStep() {
    const minSteps = Math.round(120 / droneSystem.config.simStep);
    return Math.max(state.step || 0, state.horizon || 0, minSteps);
  }

  function runComparison() {
    if (state.drillActive) {
      toast("Finish or reset the drill before comparing runs.", "warn");
      return null;
    }
    const snap = {
      seed: state.seed,
      mapId: state.mapId,
      situation: state.situation,
      scenario: state.scenario,
      selfHealing: state.selfHealing !== false,
      tape: cloneTape(state.tape),
      step: state.step,
      horizon: state.horizon,
      paused: state.paused,
      speed: state.speed,
      view: state.view,
      selected: state.selected,
      camGoal: {
        yaw: state.camGoal.yaw,
        pitch: state.camGoal.pitch,
        dist: state.camGoal.dist,
        target: state.camGoal.target.slice(),
        auto: state.camGoal.auto
      },
      camera: {
        yaw: state.camera.yaw,
        pitch: state.camera.pitch,
        dist: state.camera.dist,
        target: state.camera.target.slice()
      }
    };

    const targetStep = compareTargetStep();
    const config = {
      seed: snap.seed,
      mapId: snap.mapId,
      situation: snap.situation,
      scenario: snap.scenario || "free",
      inputs: snap.tape.length,
      targetStep,
      durationSeconds: Math.round(targetStep * droneSystem.config.simStep * 10) / 10
    };

    const prevSilent = state.silentSim;
    const prevSeeking = state.seeking;
    const prevReplaying = state.replaying;
    state.seeking = true;
    state.silentSim = true;
    try {
      state.tape = cloneTape(snap.tape);
      const healing = replayRunTo(targetStep, true);

      state.tape = cloneTape(snap.tape);
      const baseline = replayRunTo(targetStep, false);

      state.compare = { config, healing, baseline };
    } finally {
      // Restore live run exactly as before (full replay, including logs/audit).
      state.silentSim = false;
      state.replaying = false;
      try {
        state.selfHealing = snap.selfHealing;
        state.tape = cloneTape(snap.tape);
        replayRunTo(snap.step, snap.selfHealing);
        state.horizon = snap.horizon;
        state.paused = snap.paused;
        state.speed = snap.speed;
        state.selected = snap.selected;
        state.camGoal.yaw = snap.camGoal.yaw;
        state.camGoal.pitch = snap.camGoal.pitch;
        state.camGoal.dist = snap.camGoal.dist;
        state.camGoal.target = snap.camGoal.target.slice();
        state.camGoal.auto = snap.camGoal.auto;
        state.camera.yaw = snap.camera.yaw;
        state.camera.pitch = snap.camera.pitch;
        state.camera.dist = snap.camera.dist;
        state.camera.target = snap.camera.target.slice();
        if (state.view !== snap.view) setView(snap.view, true);
      } finally {
        state.silentSim = prevSilent;
        state.seeking = prevSeeking;
        state.replaying = prevReplaying;
      }
    }

    updatePauseButton();
    updateSpeedButtons();
    updateUI(true);
    updateRunMeta();
    syncURL();
    renderCompare();
    render(performance.now() / 1000);
    return state.compare;
  }

  function fmtMetricPct(v) {
    return (Math.round(v * 10) / 10).toFixed(1) + "%";
  }
  function fmtMetricSec(v) {
    if (v === null || v === undefined || !isFinite(v)) return "—";
    return (Math.round(v * 10) / 10).toFixed(1) + "s";
  }
  function fmtMetricCount(v) {
    return String(Math.round(Number(v) || 0));
  }

  function compareRows(result) {
    const h = result.healing;
    const b = result.baseline;
    return [
      {
        label: "% of time drones stayed connected",
        healing: fmtMetricPct(h.connectedPct),
        baseline: fmtMetricPct(b.connectedPct),
        better: h.connectedPct > b.connectedPct ? "healing" : b.connectedPct > h.connectedPct ? "baseline" : "tie"
      },
      {
        label: "Observations delivered to shared map",
        healing: fmtMetricCount(h.deliveredObservations) + " obs",
        baseline: fmtMetricCount(b.deliveredObservations) + " obs",
        better: h.deliveredObservations > b.deliveredObservations ? "healing" : b.deliveredObservations > h.deliveredObservations ? "baseline" : "tie"
      },
      {
        label: "Observations lost (expired / stale-rejected)",
        healing: fmtMetricCount(h.lostObservations) + " obs",
        baseline: fmtMetricCount(b.lostObservations) + " obs",
        better: h.lostObservations < b.lostObservations ? "healing" : b.lostObservations < h.lostObservations ? "baseline" : "tie"
      },
      {
        label: "Observations not yet delivered at end (pending / buffered)",
        healing: fmtMetricCount(h.notYetDelivered) + " obs",
        baseline: fmtMetricCount(b.notYetDelivered) + " obs",
        better: h.notYetDelivered < b.notYetDelivered ? "healing" : b.notYetDelivered < h.notYetDelivered ? "baseline" : "tie"
      },
      {
        label: "Average delivery delay (delivered observations)",
        healing: fmtMetricSec(h.avgDeliveryDelaySeconds) + " (n=" + fmtMetricCount(h.deliveredObservations) + ")",
        baseline: fmtMetricSec(b.avgDeliveryDelaySeconds) + " (n=" + fmtMetricCount(b.deliveredObservations) + ")",
        better: (h.avgDeliveryDelaySeconds == null ? Infinity : h.avgDeliveryDelaySeconds) < (b.avgDeliveryDelaySeconds == null ? Infinity : b.avgDeliveryDelaySeconds)
          ? "healing"
          : (b.avgDeliveryDelaySeconds == null ? Infinity : b.avgDeliveryDelaySeconds) < (h.avgDeliveryDelaySeconds == null ? Infinity : h.avgDeliveryDelaySeconds)
            ? "baseline"
            : "tie"
      },
      {
        label: "Time to first detection (applied to shared map)",
        healing: fmtMetricSec(h.firstDetectionSeconds),
        baseline: fmtMetricSec(b.firstDetectionSeconds),
        better: (h.firstDetectionSeconds == null ? Infinity : h.firstDetectionSeconds) < (b.firstDetectionSeconds == null ? Infinity : b.firstDetectionSeconds)
          ? "healing"
          : (b.firstDetectionSeconds == null ? Infinity : b.firstDetectionSeconds) < (h.firstDetectionSeconds == null ? Infinity : h.firstDetectionSeconds)
            ? "baseline"
            : "tie"
      },
      {
        label: "Area covered (swept ground cells)",
        healing: fmtMetricPct(h.areaCoveredPct),
        baseline: fmtMetricPct(b.areaCoveredPct),
        better: h.areaCoveredPct > b.areaCoveredPct ? "healing" : b.areaCoveredPct > h.areaCoveredPct ? "baseline" : "tie"
      }
    ];
  }

  function renderCompare() {
    if (!el.compareBlock) return;
    const result = state.compare;
    if (!result) {
      el.compareBlock.hidden = true;
      return;
    }
    el.compareBlock.hidden = false;
    const cfg = result.config;
    if (el.compareMeta) {
      el.compareMeta.textContent = "seed " + cfg.seed + " · " + fmtClock(cfg.durationSeconds);
    }
    if (el.compareNote) {
      el.compareNote.textContent =
        "Same run replayed twice (seed " + cfg.seed + ", " + cfg.scenario + ", " + cfg.mapId + "/" + cfg.situation +
        ", " + cfg.inputs + " operator input" + (cfg.inputs === 1 ? "" : "s") + ", " +
        (Math.round(cfg.durationSeconds * 10) / 10).toFixed(1) + "s simulated). " +
        "Baseline disables mesh rerouting and coordinator failover. All record rows use observation units.";
    }
    if (!el.compareBody) return;
    const rows = compareRows(result);
    el.compareBody.innerHTML = rows.map((row) => {
      const healClass = row.better === "healing" ? "compare-better" : row.better === "baseline" ? "compare-worse" : "compare-neutral";
      const baseClass = row.better === "baseline" ? "compare-better" : row.better === "healing" ? "compare-worse" : "compare-neutral";
      return "<tr>" +
        '<td class="compare-metric">' + row.label + "</td>" +
        '<td class="' + healClass + '">' + row.healing + "</td>" +
        '<td class="' + baseClass + '">' + row.baseline + "</td>" +
        "</tr>";
    }).join("");
  }

  function exportCompareReport() {
    const result = state.compare;
    if (!result) {
      toast("Run Compare first to generate a report.", "warn");
      return;
    }
    const cfg = result.config;
    const rows = compareRows(result);
    const now = new Date().toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
    const scenarioLabel = cfg.scenario === "free" ? "Free run" : (SCENARIOS[cfg.scenario] ? SCENARIOS[cfg.scenario].label : cfg.scenario);
    const mapLabel = (MAPS[cfg.mapId] && MAPS[cfg.mapId].label) || cfg.mapId;
    const situationLabel = (SITUATIONS[cfg.situation] && SITUATIONS[cfg.situation].label) || cfg.situation;
    const rowHtml = rows.map((row) => (
      "<tr><th scope=\"row\">" + row.label + "</th><td>" + row.healing + "</td><td>" + row.baseline + "</td></tr>"
    )).join("");
    const html = "<!doctype html>" +
"<html lang=\"en\">" +
"<head>" +
"<meta charset=\"utf-8\">" +
"<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">" +
"<title>NEXUS AI Compare Report</title>" +
"<style>" +
"  :root { color-scheme: light; }" +
"  * { box-sizing: border-box; }" +
"  body { margin: 0; font-family: \"Segoe UI\", Arial, sans-serif; color: #14212b; background: #fff; line-height: 1.4; }" +
"  main { max-width: 980px; margin: 0 auto; padding: 28px 28px 20px; }" +
"  .eyebrow { margin: 0 0 6px; font-size: 12px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #0b7285; }" +
"  h1 { margin: 0; font-size: 28px; line-height: 1.15; }" +
"  .sub { margin: 8px 0 0; color: #415766; font-size: 13px; max-width: 78ch; }" +
"  .meta { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin: 18px 0; }" +
"  .meta div { padding: 10px 12px; border: 1px solid #d7e4ea; border-radius: 10px; background: #f7fbfd; }" +
"  .meta dt { font-size: 10px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #5a7282; margin-bottom: 4px; }" +
"  .meta dd { margin: 0; font-size: 14px; font-weight: 600; color: #14212b; }" +
"  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 13px; }" +
"  th, td { padding: 10px 10px; border: 1px solid #d7e4ea; vertical-align: top; }" +
"  thead th { background: #eef6f9; color: #18313f; font-size: 11px; letter-spacing: 0.04em; text-transform: uppercase; text-align: left; }" +
"  tbody th { text-align: left; font-weight: 600; color: #18313f; width: 44%; }" +
"  td { text-align: right; font-variant-numeric: tabular-nums; }" +
"  .note { margin-top: 14px; padding: 10px 12px; border-left: 4px solid #0b7285; background: #f7fbfd; color: #415766; font-size: 12px; }" +
"  .foot { margin-top: 16px; display: flex; justify-content: space-between; gap: 12px; color: #5a7282; font-size: 11px; }" +
"  @media print {" +
"    body { background: #fff; }" +
"    main { max-width: none; padding: 0; }" +
"    .meta { grid-template-columns: repeat(4, minmax(0, 1fr)); }" +
"    .note, .meta div, thead th { -webkit-print-color-adjust: exact; print-color-adjust: exact; }" +
"    @page { size: A4 portrait; margin: 14mm; }" +
"  }" +
"</style>" +
"</head>" +
"<body>" +
"<main>" +
"  <p class=\"eyebrow\">NEXUS AI / Command Center</p>" +
"  <h1>Self-healing comparison report</h1>" +
"  <p class=\"sub\">The same run was replayed twice with the same seed, map, situation, scenario and operator inputs: once with self-healing ON, and once as a baseline with no mesh rerouting and no coordinator failover.</p>" +
"  <dl class=\"meta\">" +
"    <div><dt>Seed</dt><dd>" + cfg.seed + "</dd></div>" +
"    <div><dt>Duration</dt><dd>" + (Math.round(cfg.durationSeconds * 10) / 10).toFixed(1) + "s (" + fmtClock(cfg.durationSeconds) + ")</dd></div>" +
"    <div><dt>Scenario</dt><dd>" + scenarioLabel + "</dd></div>" +
"    <div><dt>Map / situation</dt><dd>" + mapLabel + " / " + situationLabel + "</dd></div>" +
"  </dl>" +
"  <table>" +
"    <thead>" +
"      <tr><th scope=\"col\">Metric</th><th scope=\"col\">Self-healing ON</th><th scope=\"col\">Baseline (no mesh reroute / no failover)</th></tr>" +
"    </thead>" +
"    <tbody>" + rowHtml + "</tbody>" +
"  </table>" +
"  <p class=\"note\"><strong>Definitions.</strong> \"Delivered\" counts observations applied to the shared map (not raw radio packet counts). \"Lost\" counts observations expired or stale-rejected. \"Not yet delivered\" counts observations still pending or buffered at the end of the replay window. Average delivery delay is shown with the delivered observation count (n). Area covered is the share of ground sweep cells visited at least once.</p>" +
"  <div class=\"foot\"><span>Generated " + now + "</span><span>Operator inputs replayed: " + cfg.inputs + "</span></div>" +
"</main>" +
"<script>window.addEventListener('load', function () { window.print(); });<" + "/script>" +
"</body>" +
"</html>";
    const report = window.open("", "_blank");
    if (!report) {
      downloadText(runFileName("compare-report.html"), "text/html", html);
      toast("Popup blocked. Comparison report downloaded as HTML instead.", "warn");
      return;
    }
    report.document.open();
    report.document.write(html);
    report.document.close();
  }

  /* ---------------- PNG snapshot & view controls ---------------- */

  function downloadBlob(name, blob) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportSnapshot() {
    const use3d = state.view === "command" && threeAvailable();
    const base = use3d ? state.canvas3d : state.canvas;
    if (!base || !base.width || !base.height) return;
    try {
      // Draw first so paused or throttled canvases are captured in sync.
      render(performance.now() / 1000);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const header = Math.round(72 * dpr);
      const out = document.createElement("canvas");
      out.width = base.width;
      out.height = base.height + header;
      const ctx = out.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#050b13";
      ctx.fillRect(0, 0, out.width, out.height);
      ctx.drawImage(base, 0, header, base.width, base.height);
      // In 3D mode the HUD is a transparent 2D canvas layered on top.
      if (use3d && state.canvas && state.canvas !== base) {
        ctx.drawImage(state.canvas, 0, header, state.canvas.width, state.canvas.height);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = base.width / dpr;
      ctx.fillStyle = "#22d3ee";
      ctx.font = "700 14px 'Space Grotesk', sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("NEXUS AI", 18, 28);
      ctx.fillStyle = "#7c98ac";
      ctx.font = "500 11px 'JetBrains Mono', monospace";
      ctx.fillText("LIVE OPS · " + currentMap().label.toUpperCase(), 18, 48);
      ctx.textAlign = "right";
      ctx.fillStyle = "#e8f3fa";
      ctx.fillText("seed " + state.seed + " · " + fmtClock(state.time), w - 18, 28);
      ctx.fillStyle = "#7c98ac";
      ctx.fillText(scenarioLabel() + " · " + opsState().label, w - 18, 48);
      ctx.strokeStyle = "rgba(34, 211, 238, 0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, header - 0.5);
      ctx.lineTo(w, header - 0.5);
      ctx.stroke();
      out.toBlob((blob) => {
        if (!blob) return;
        downloadBlob(runFileName("png"), blob);
        toast("Snapshot saved as PNG — " + fmtClock(state.time) + ".", "ok");
      }, "image/png");
    } catch (e) {
      toast("Snapshot could not be created in this browser.", "warn");
    }
  }

  function stepSimulation() {
    if (!state.paused) {
      state.paused = true;
      updatePauseButton();
    }
    // One step of the pause control is one fixed integration step.
    updateSim(droneSystem.config.simStep);
    render(performance.now() / 1000);
    updateUI(true);
  }

  function toggleFocus() {
    state.focus = !state.focus;
    document.body.classList.toggle("focus-mode", state.focus);
    if (el.simFocus) {
      el.simFocus.setAttribute("aria-pressed", String(state.focus));
      const label = el.simFocus.querySelector("span");
      if (label) label.textContent = state.focus ? "Exit focus" : "Focus";
      el.simFocus.title = state.focus ? "Exit focus mode (F)" : "Focus mode — hide the proposal and expand the simulator (F)";
    }
    if (state.focus) scrollToSim();
    const reflow = () => {
      resizeCanvas();
      resizeThree();
      drawTelemetryChart();
    };
    requestAnimationFrame(reflow);
    setTimeout(reflow, 320);
  }

  let simPseudoFullscreen = false;

  function simFullscreenElement() {
    return document.fullscreenElement || document.webkitFullscreenElement || null;
  }

  function syncSimFullscreen() {
    const native = !!el.stage && simFullscreenElement() === el.stage;
    const on = native || simPseudoFullscreen;
    document.body.classList.toggle("sim-fullscreen", on);
    if (el.simFullscreen) {
      el.simFullscreen.setAttribute("aria-pressed", String(on));
      const label = el.simFullscreen.querySelector("span");
      if (label) label.textContent = on ? "Exit full screen" : "Full screen";
      el.simFullscreen.title = on
        ? "Exit full screen (Esc or Shift+F)"
        : "Full screen — fill your whole screen with the simulator (Shift+F)";
    }
    const reflow = () => {
      resizeCanvas();
      resizeThree();
      drawTelemetryChart();
    };
    requestAnimationFrame(reflow);
    setTimeout(reflow, 140);
    setTimeout(reflow, 420);
  }

  function enterSimWindowFullscreen() {
    if (simPseudoFullscreen) return;
    simPseudoFullscreen = true;
    syncSimFullscreen();
    toast("Full screen filled the browser window. Press F11 for the whole monitor.", "warn");
  }

  function toggleSimFullscreen() {
    if (!el.stage) return;
    if (simFullscreenElement() === el.stage) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      if (exit) exit.call(document);
      return;
    }
    if (simPseudoFullscreen) {
      simPseudoFullscreen = false;
      syncSimFullscreen();
      return;
    }
    const request = el.stage.requestFullscreen || el.stage.webkitRequestFullscreen;
    if (!request) {
      enterSimWindowFullscreen();
      return;
    }
    try {
      const result = request.call(el.stage);
      if (result && typeof result.catch === "function") result.catch(enterSimWindowFullscreen);
    } catch (err) {
      enterSimWindowFullscreen();
    }
  }

  function rerollSeed() {
    resetSim({ seed: makeSeed() });
    syncURL();
  }

  function setView(view, silent) {
    state.view = view === "topology" ? "topology" : "command";
    updateCanvasMode();
    updateUI(true);
    if (el.canvasHint) {
      el.canvasHint.textContent =
        state.view === "topology"
          ? "Click a node to inspect it · drag the map to pan"
          : "Drag up for top-down · drag to orbit · scroll to zoom · right-drag to pan";
      el.canvasHint.classList.remove("is-hidden");
    }
    if (!silent) {
      toast(
        state.view === "topology"
          ? "Network topology — rings show distance in hops from the active coordinator."
          : "Command center — drag to orbit, scroll to zoom, click a node.",
        ""
      );
    }
  }

  function setCamera(name) {
    const preset = CAM_PRESETS[name] || CAM_PRESETS.overview;
    if (state.view !== "command") setView("command", true);
    state.camGoal.yaw = preset.yaw;
    state.camGoal.pitch = preset.pitch;
    state.camGoal.dist = preset.dist;
    state.camGoal.target = preset.target.slice();
    // Auto-orbit is decorative motion: keep it still for reduced-motion users.
    const auto = !!preset.auto && !reducedMotion;
    state.camGoal.auto = auto;
    state.camera.auto = auto;
    $$("[data-camera]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.camera === name);
    });
    if (name === "orbit") {
      toast(
        state.camGoal.auto
          ? "Orbit camera engaged — drag or pick a preset to stop."
          : "Orbit view set — auto-rotation is off because your system prefers reduced motion.",
        ""
      );
    }
  }

  /* ============================================================
     Simulation step
     ============================================================ */

  function updateSim(dt) {
    // Operator inputs recorded at step N are applied at the boundary before
    // step N+1, so replaying the same steps reproduces the same run.
    drainTape(state.step);
    state.time += dt;
    state.step++;
    if (state.step > state.horizon) state.horizon = state.step;
    updateAutonomy(dt);
    updateMapFeatures(dt);
    advanceOrder();
    stampCoverage(dt);
    state.metrics.connectedDroneSeconds += state.connectedCount * dt;

    const coord = state.coordination;
    coord.heartbeats.MAIN = state.main.active ? 0 : coord.heartbeats.MAIN + dt;
    coord.heartbeats.BKUP = state.backup.active ? 0 : coord.heartbeats.BKUP + dt;
    coord.lease = state.main.active
      ? CFG.leaseSeconds
      : Math.max(0, CFG.leaseSeconds - coord.heartbeats.MAIN);

    if (coord.splitBrainRisk && !coord.guardNotified) {
      coord.guardNotified = true;
      logEvent("Split-brain guard armed — coordinator loss is ambiguous while interference persists", "warn");
      auditEvent("NETWORK", "guard", "armed · ambiguous main path");
    } else if (!coord.splitBrainRisk) {
      coord.guardNotified = false;
    }

    if (state.handoverTimer > 0) {
      state.handoverTimer = Math.max(0, state.handoverTimer - dt);
      if (state.handoverTimer === 0) {
        const quorumOk = coord.quorum >= CFG.quorumNeeded;
        if (!state.selfHealing) {
          coord.rejected++;
          state.acting = null;
          logEvent("Baseline mode: coordinator failover disabled, waiting for Main AI restore", "warn");
          auditEvent("BKUP", "promote", "rejected - baseline mode (failover disabled)");
          toast("Baseline mode: no coordinator failover. Waiting for Main AI restore.", "warn");
        } else if (coord.splitBrainRisk || !quorumOk) {
          coord.rejected++;
          state.acting = null;
          logEvent(
            coord.splitBrainRisk
              ? "Split-brain guard blocked promotion — coordinator heartbeat path still ambiguous"
              : "Quorum not reached (" + coord.quorum + "/" + CFG.quorumNeeded + ") — promotion blocked",
            "bad"
          );
          auditEvent("BKUP", "promote", "rejected · " + (coord.splitBrainRisk ? "split-brain risk" : "no quorum"));
          toast("Backup promotion held back. Drones remain on independent local safety.", "warn");
        } else if (state.backup.active) {
          state.acting = "BKUP";
          coord.epoch++;
          coord.term++;
          coord.lastTransition = state.time;
          state.stats.failovers++;
          logEvent("Backup AI promoted — term " + coord.term + ", epoch " + coord.epoch + ", quorum " + coord.quorum, "ok");
          auditEvent("BKUP", "promote", "accepted · term " + coord.term + " epoch " + coord.epoch);
          toast("Backup AI is now primary. Shared state was preserved.", "ok");
        } else {
          state.acting = null;
          logEvent("No backup available — local coordinators keeping the network alive", "bad");
          auditEvent("NETWORK", "handover", "no standby coordinator");
          toast("No central coordinator. Local groups are buffering safely.", "warn");
        }
      }
    }

    if (state.main.active && state.backup.active) {
      state.replicaAge = 0.2 + (state.time * 0.7) % 0.5;
    } else {
      state.replicaAge = Math.min(99, state.replicaAge + dt);
    }

    for (const key of Object.keys(state.channels)) {
      const ch = state.channels[key];
      ch.delivered += ch.load * dt * 0.6;
      if (ch.delivered > 9999) ch.delivered = 0;
    }

    if (state.recall && state.time >= state.recallUntil) {
      state.recall = false;
      logEvent("Recall complete — fleet resumed assigned missions", "ok");
      toast("Fleet resumed its mission routes. All holding records were kept.", "ok");
    }

    state.netAcc = (state.netAcc || 0) + dt;
    if (state.netAcc >= CFG.networkStep) {
      state.netAcc = 0;
      computeNetwork();
    }

    state.recordAcc += dt;
    if (state.recordAcc >= CFG.recordStep) {
      state.recordAcc -= CFG.recordStep;
      const syncRate = currentSituation().sync || 1;
      if (state.acting) state.records += state.connectedCount * syncRate;
      state.buffered += state.groupMembers;
      if (state.groupMembers > 0) {
        // Keep the buffered figure readable during long partitions.
        state.buffered = Math.min(state.buffered, 9999);
      }
    }

    if (state.buffered > 0 && state.groups.length === 0 && state.acting) {
      const drain = Math.min(state.buffered, dt * 24);
      state.buffered -= drain;
      state.records += drain;
      if (state.buffered < 0.4) {
        state.buffered = 0;
        state.stats.reconciliations++;
        logEvent("Reconciliation complete — buffered records merged into the shared map", "ok");
        toast("Buffered records reconciled. The shared map is consistent again.", "ok");
      }
    }

    state.packetAcc += dt;
    if (state.packetAcc >= 0.3) {
      state.packetAcc -= 0.3;
      spawnPacket();
    }

    for (let i = state.packets.length - 1; i >= 0; i--) {
      const p = state.packets[i];
      if (p.stale && state.time - p.born > 0.18) {
        // Epoch check happens at the receiver: old-epoch commands are dropped.
        state.coordination.rejected++;
        state.packets.splice(i, 1);
      } else if (state.time - p.born > p.dur) {
        state.packets.splice(i, 1);
      }
    }

    sampleTelemetry(dt);
    if (state.scenario && !state.scenarioResult && state.time >= SCENARIO_CHECKPOINT) {
      state.scenarioResult = scenarioStatus();
    }

    state.uiClock += dt;
    if (state.uiClock >= 0.16) {
      state.uiClock = 0;
      updateUI(false);
    }
  }

  /* ---------------- telemetry history ----------------
     A small ring buffer powers the sparkline panel. It records one
     sample every 0.5 simulated seconds and keeps the last 120 samples
     (60 simulated seconds at 1x), independent of frame rate. */
  function sampleTelemetry(dt) {
    state.historyAcc += dt;
    if (state.historyAcc < 0.5) return;
    const elapsed = state.historyAcc;
    state.historyAcc = 0;
    const sent = state.stats.packets - state.historyPackets;
    state.historyPackets = state.stats.packets;
    state.history.push({
      t: state.time,
      connected: state.connectedCount,
      buffered: Math.round(state.buffered),
      packetRate: Math.round((sent / elapsed) * 10) / 10,
      groups: state.groups.length
    });
    if (state.history.length > 120) state.history.shift();
  }

  function smoothSeries(samples, key, radius) {
    const out = new Array(samples.length);
    for (let i = 0; i < samples.length; i++) {
      let sum = 0;
      let n = 0;
      for (let k = i - radius; k <= i + radius; k++) {
        if (k < 0 || k >= samples.length) continue;
        sum += samples[k][key];
        n++;
      }
      out[i] = sum / n;
    }
    return out;
  }

  function drawTelemetryChart() {
    if (state.silentSim) return;
    const canvas = el.metricsChart;
    if (!canvas) return;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const pad = { l: 4, r: 4, t: 8, b: 12 };
    const iw = w - pad.l - pad.r;
    const ih = h - pad.t - pad.b;
    ctx.strokeStyle = "rgba(120, 190, 220, 0.12)";
    ctx.lineWidth = 1;
    for (let i = 0; i <= 3; i++) {
      const y = Math.round(pad.t + (ih / 3) * i) + 0.5;
      ctx.beginPath();
      ctx.moveTo(pad.l, y);
      ctx.lineTo(pad.l + iw, y);
      ctx.stroke();
    }

    const samples = state.history;
    if (samples.length < 2) {
      ctx.fillStyle = C.faint;
      ctx.font = "500 10px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.fillText("collecting telemetry…", w / 2, h / 2 + 3);
      return;
    }

    const maxBuffered = Math.max(12, ...samples.map((s) => s.buffered));
    const maxRate = Math.max(4, ...samples.map((s) => s.packetRate));
    // Buffered records and the packet rate are bursty by nature; one sample
    // per half second drawn raw reads as noise in a 280px panel, so those
    // two lines are drawn through a short moving average.
    const series = [
      { color: C.cyan, max: CFG.count, values: samples.map((s) => s.connected) },
      { color: C.amber, max: maxBuffered, values: smoothSeries(samples, "buffered", 2) },
      { color: C.violet, max: maxRate, values: smoothSeries(samples, "packetRate", 3) }
    ];
    const xAt = (i) => pad.l + (i / (samples.length - 1)) * iw;
    const yAt = (v, max) => pad.t + ih - clamp(v / max, 0, 1) * ih;
    const trace = (s) => {
      ctx.beginPath();
      s.values.forEach((v, i) => {
        const x = xAt(i);
        const y = yAt(v, s.max);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
    };

    // Soft area under the headline series ties the panel to the legend.
    const area = ctx.createLinearGradient(0, pad.t, 0, pad.t + ih);
    area.addColorStop(0, "rgba(34, 211, 238, 0.20)");
    area.addColorStop(0.65, "rgba(34, 211, 238, 0.04)");
    area.addColorStop(1, "rgba(34, 211, 238, 0)");
    trace(series[0]);
    ctx.lineTo(pad.l + iw, pad.t + ih);
    ctx.lineTo(pad.l, pad.t + ih);
    ctx.closePath();
    ctx.fillStyle = area;
    ctx.fill();

    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.lineWidth = 1.6;
    for (const s of series) {
      ctx.strokeStyle = s.color;
      trace(s);
      ctx.stroke();
      const last = s.values[s.values.length - 1];
      ctx.fillStyle = s.color;
      ctx.beginPath();
      ctx.arc(pad.l + iw, yAt(last, s.max), 2.3, 0, TAU);
      ctx.fill();
    }

    ctx.fillStyle = C.faint;
    ctx.font = "500 9px 'JetBrains Mono', monospace";
    ctx.textAlign = "left";
    ctx.fillText("−60s", pad.l, h - 2);
    ctx.textAlign = "right";
    ctx.fillText("now", pad.l + iw, h - 2);
  }

  function spawnPacket() {
    if (!state.layers.packets) return;
    const pool = state.edges.filter((e) => e.tree && e.kind === "mesh");
    const fallback = state.edges.filter((e) => e.kind === "mesh");
    const list = pool.length ? pool : fallback;
    if (!list.length) return;
    const e = pick(list);
    const roll = nextRandom();
    const channel = roll < 0.16 ? "safety" : roll < 0.82 ? "telemetry" : "bulk";
    // A short burst of in-flight messages from the previous epoch is expected
    // during a transition. Drones reject them; they never reach the map.
    const stale =
      state.coordination.epoch > 1 &&
      state.time - state.coordination.lastTransition < 1.2 &&
      nextRandom() < 0.18;
    state.stats.packets++;
    state.channels[channel].delivered++;
    state.packets.push({
      a: e.a,
      b: e.b,
      dir: nextRandom() > 0.5,
      born: state.time,
      dur: rand(1.2, 2.4),
      size: channel === "bulk" ? rand(2.6, 4.2) : rand(1.6, 2.8),
      channel,
      epoch: stale ? state.coordination.epoch - 1 : state.coordination.epoch,
      stale
    });
    if (state.packets.length > 90) state.packets.shift();
  }

  function packetColor(p) {
    if (p.channel === "safety") return C.amber;
    if (p.channel === "bulk") return "#a78bfa";
    return C.cyan2;
  }


  /* ============================================================
     Canvas setup & projection
     ============================================================ */

  let stars = [];

  function makeStars() {
    stars = Array.from({ length: 80 }, () => ({
      x: nextRandom(),
      y: nextRandom(),
      r: rand(0.3, 1.2),
      a: rand(0.08, 0.4)
    }));
  }

  function setupCanvas() {
    state.canvas = $("#ops-canvas");
    if (!state.canvas) return;
    state.ctx = state.canvas.getContext("2d");
    state.canvas3d = $("#ops-canvas-3d");
    resizeCanvas();
    initThree();
    updateCanvasMode();
    if ("ResizeObserver" in window) {
      const ro = new ResizeObserver(() => resizeCanvas());
      ro.observe(state.canvas.parentElement);
    } else {
      window.addEventListener("resize", resizeCanvas);
    }
  }

  function resizeCanvas() {
    const c = state.canvas;
    if (!c) return;
    const rect = c.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    state.DPR = dpr;
    state.W = rect.width;
    state.H = rect.height;
    const pw = Math.round(rect.width * dpr);
    const ph = Math.round(rect.height * dpr);
    if (c.width !== pw || c.height !== ph) {
      c.width = pw;
      c.height = ph;
    }
    resizeThree();
  }

  function updateCanvasMode() {
    const use3d = state.view === "command" && !!(state.three && state.three.ready);
    if (state.canvas3d) state.canvas3d.style.display = use3d ? "block" : "none";
    if (state.canvas) {
      state.canvas.style.pointerEvents = use3d ? "none" : "auto";
      state.canvas.style.cursor = use3d ? "" : "";
    }
    if (el.camCompass) el.camCompass.style.display = state.view === "command" ? "inline-flex" : "none";
  }

  function updateCompass() {
    if (!el.camCompass || state.view !== "command") return;
    const cam = state.camera;
    const yawDeg = Math.round((((cam.yaw * 180) / Math.PI) % 360 + 360) % 360);
    const cardinals = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
    const cardinal = cardinals[Math.round(yawDeg / 45) % 8];
    const pitchDeg = Math.round((cam.pitch * 180) / Math.PI);
    // Cache the formatted string to avoid DOM churn every frame.
    const label = yawDeg + "° " + cardinal;
    const pitchLabel = "PITCH " + pitchDeg + "° · DIST " + Math.round(cam.dist);
    if (el.compassYaw && el.compassYaw.textContent !== label) el.compassYaw.textContent = label;
    if (el.compassPitch && el.compassPitch.textContent !== pitchLabel) el.compassPitch.textContent = pitchLabel;
    if (el.compassNeedle) el.compassNeedle.style.transform = "rotate(" + yawDeg + "deg)";
  }

  function projectPoint(p) {
    const cam = state.camera;
    const dx = p.x - cam.target[0];
    const dy = p.y - cam.target[1];
    const dz = p.z - cam.target[2];
    const cy = Math.cos(cam.yaw);
    const sy = Math.sin(cam.yaw);
    const x1 = dx * cy + dz * sy;
    const z1 = -dx * sy + dz * cy;
    const cp = Math.cos(cam.pitch);
    const sp = Math.sin(cam.pitch);
    const y2 = dy * cp - z1 * sp;
    const z2 = dy * sp + z1 * cp;
    const zc = z2 + cam.dist;
    if (zc < 2) return null;
    const focal = Math.min(state.W, state.H) * 1.05;
    const scale = focal / zc;
    return {
      x: state.W / 2 + x1 * scale,
      y: state.H / 2 - y2 * scale,
      z: zc,
      scale
    };
  }

  function polyline(points, close) {
    let started = false;
    for (const pt of points) {
      const p = projectPoint(pt);
      if (!p) {
        started = false;
        continue;
      }
      if (!started) {
        state.ctx.moveTo(p.x, p.y);
        started = true;
      } else {
        state.ctx.lineTo(p.x, p.y);
      }
    }
    if (close) state.ctx.closePath();
  }

  /* ============================================================
     Shared pieces
     ============================================================ */

  function drawBackdrop(t) {
    const ctx = state.ctx;
    const W = state.W;
    const H = state.H;
    const bg = ctx.createRadialGradient(W * 0.5, H * 0.34, 0, W * 0.5, H * 0.34, Math.max(W, H) * 0.82);
    bg.addColorStop(0, "#0a2233");
    bg.addColorStop(0.45, "#071520");
    bg.addColorStop(1, "#040b12");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    for (const s of stars) {
      ctx.globalAlpha = s.a;
      ctx.fillStyle = "#9fe8ff";
      ctx.beginPath();
      ctx.arc(s.x * W, s.y * H, s.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.max(W, H) * 0.78);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(0,0,0,0.5)");
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);

    const sit = currentSituation();
    if (sit.night) {
      ctx.fillStyle = "rgba(3, 7, 18, 0.32)";
      ctx.fillRect(0, 0, W, H);
    } else if (sit.id === "blackout") {
      ctx.fillStyle = "rgba(8, 4, 20, 0.16)";
      ctx.fillRect(0, 0, W, H);
    }
  }

  /* ---------------- environmental map rendering ---------------- */

  function drawGroundShape(points, y, fill, stroke) {
    const ctx = state.ctx;
    const projected = points.map((p) => projectPoint({ x: p[0], y: y, z: p[1] }));
    if (!projected.every(Boolean)) return;
    ctx.beginPath();
    ctx.moveTo(projected[0].x, projected[0].y);
    for (let i = 1; i < projected.length; i++) ctx.lineTo(projected[i].x, projected[i].y);
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  function ellipsePoints(cx, cz, rx, rz, segments) {
    const pts = [];
    const n = segments || 48;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      pts.push([cx + Math.cos(a) * rx, cz + Math.sin(a) * rz]);
    }
    return pts;
  }

  function terrainColorFor(h, shade, scorchVal, terr, sx, sz) {
    const t = clamp((h + 0.3) / 3.6, 0, 1);
    let c = t < 0.5 ? mixRGB(terr.low, terr.mid, t * 2) : mixRGB(terr.mid, terr.high, (t - 0.5) * 2);
    const k = 0.45 + 0.8 * shade;
    c = [c[0] * k, c[1] * k, c[2] * k];
    if (scorchVal > 0.01) c = mixRGB(c, [0.07, 0.05, 0.03], scorchVal * 0.6);
    const r = Math.max(Math.abs(sx), Math.abs(sz));
    const fade = sstep(WORLD.halfExtent * 0.79, WORLD.halfExtent, r);
    if (fade > 0) c = mixRGB(c, [0.012, 0.04, 0.07], fade * 0.6);
    return "rgb(" + Math.round(c[0] * 255) + "," + Math.round(c[1] * 255) + "," + Math.round(c[2] * 255) + ")";
  }

  function drawTerrainMesh(t) {
    const terr = MAP_TERRAIN[state.mapId] || MAP_TERRAIN.wildfire;
    const cache = state.terrain;
    if (!cache || cache.mapId !== state.mapId) buildTerrain(state.mapId);
    if (!state.terrain) return;
    const c = state.terrain;
    const ctx = state.ctx;
    const N = c.gridN, step = c.step, extent = c.extent, W = N + 1;
    const pts = new Array(W * W);
    for (let j = 0; j <= N; j++) {
      for (let i = 0; i <= N; i++) {
        const x = -extent + i * step, z = -extent + j * step;
        const h = c.heights[j * W + i];
        pts[j * W + i] = projectPoint({ x, y: h + 0.02, z });
      }
    }
    const cells = [];
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const a = pts[j * W + i], b = pts[j * W + i + 1];
        const d = pts[(j + 1) * W + i], e = pts[(j + 1) * W + i + 1];
        if (!a || !b || !d || !e) continue;
        cells.push({ i, j, a, b, d, e, z: (a.z + b.z + d.z + e.z) / 4 });
      }
    }
    cells.sort((p, q) => q.z - p.z);
    const water = terr.water;
    const wl = c.waterLevel;
    for (const cell of cells) {
      const { i, j } = cell;
      const hAvg = (c.heights[j * W + i] + c.heights[j * W + i + 1] + c.heights[(j + 1) * W + i] + c.heights[(j + 1) * W + i + 1]) / 4;
      // hillshade from grid gradient
      const hL = c.heights[j * W + Math.max(0, i - 1)], hR = c.heights[j * W + Math.min(N, i + 1)];
      const hT = c.heights[Math.max(0, j - 1) * W + i], hB = c.heights[Math.min(N, j + 1) * W + i];
      const dhdx = (hR - hL) / (2 * step), dhdz = (hB - hT) / (2 * step);
      const inv = 1 / Math.sqrt(dhdx * dhdx + 1 + dhdz * dhdz);
      const nx = -dhdx * inv, ny = inv, nz = -dhdz * inv;
      const diff = clamp(nx * 0.45 + ny * 0.8 + nz * 0.35, 0, 1);
      const sc = (c.scorch[j * W + i] + c.scorch[j * W + i + 1] + c.scorch[(j + 1) * W + i] + c.scorch[(j + 1) * W + i + 1]) / 4;
      const sx = -extent + (i + 0.5) * step, sz = -extent + (j + 0.5) * step;
      ctx.beginPath();
      ctx.moveTo(cell.a.x, cell.a.y);
      ctx.lineTo(cell.b.x, cell.b.y);
      ctx.lineTo(cell.e.x, cell.e.y);
      ctx.lineTo(cell.d.x, cell.d.y);
      ctx.closePath();
      ctx.fillStyle = terrainColorFor(hAvg, diff, sc, terr, sx, sz);
      ctx.fill();
      if (hAvg < wl) {
        // water ripple quad pinned to the water level
        const x0 = -extent + i * step, x1 = x0 + step;
        const z0 = -extent + j * step, z1 = z0 + step;
        const w0 = projectPoint({ x: x0, y: wl + 0.05, z: z0 });
        const w1 = projectPoint({ x: x1, y: wl + 0.05, z: z0 });
        const w2 = projectPoint({ x: x1, y: wl + 0.05, z: z1 });
        const w3 = projectPoint({ x: x0, y: wl + 0.05, z: z1 });
        if (w0 && w1 && w2 && w3) {
          const ripple = 0.5 + 0.5 * Math.sin(sx * 1.4 + t * 1.6) * Math.sin(sz * 1.2 - t * 1.1);
          const alpha = 0.50 + ripple * 0.16;
          ctx.beginPath();
          ctx.moveTo(w0.x, w0.y);
          ctx.lineTo(w1.x, w1.y);
          ctx.lineTo(w2.x, w2.y);
          ctx.lineTo(w3.x, w3.y);
          ctx.closePath();
          ctx.fillStyle = "rgba(" + Math.round(water[0] * 255) + "," + Math.round(water[1] * 255) + "," + Math.round(water[2] * 255) + "," + alpha.toFixed(3) + ")";
          ctx.fill();
        }
      }
    }
  }

  function drawRoads() {
    const cache = state.terrain;
    if (!cache) return;
    const ctx = state.ctx;
    for (const road of cache.roads) {
      // sample each segment so the road follows the terrain
      const sampled = [];
      for (let s = 0; s < road.length - 1; s++) {
        const a = road[s], b = road[s + 1];
        const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const steps = Math.max(1, Math.ceil(dist / 0.8));
        for (let k = 0; k < steps; k++) {
          const f = k / steps;
          const x = lerp(a[0], b[0], f), z = lerp(a[1], b[1], f);
          sampled.push({ x, y: heightAt(x, z) + 0.06, z });
        }
      }
      sampled.push({ x: road[road.length - 1][0], y: heightAt(road[road.length - 1][0], road[road.length - 1][1]) + 0.06, z: road[road.length - 1][1] });
      const projected = sampled.map((p) => projectPoint(p));
      if (projected.length < 2) continue;
      for (const pass of [0, 1]) {
        ctx.beginPath();
        let started = false;
        for (const p of projected) {
          if (!p) { started = false; continue; }
          if (!started) { ctx.moveTo(p.x, p.y); started = true; }
          else ctx.lineTo(p.x, p.y);
        }
        if (pass === 0) {
          ctx.strokeStyle = "rgba(8, 16, 24, 0.55)";
          ctx.lineWidth = 3.2;
        } else {
          ctx.strokeStyle = "rgba(190, 220, 235, 0.28)";
          ctx.lineWidth = 1;
          ctx.setLineDash([5, 7]);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  function drawBuildingBox(b) {
    const ctx = state.ctx;
    const gh = heightAt(b.x, b.z);
    const hw = b.w / 2, hd = b.d / 2;
    const corners = [
      [-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]
    ];
    const ground = corners.map(([ox, oz]) => projectPoint({ x: b.x + ox, y: heightAt(b.x + ox, b.z + oz) + 0.05, z: b.z + oz }));
    const top = corners.map(([ox, oz]) => projectPoint({ x: b.x + ox, y: heightAt(b.x + ox, b.z + oz) + b.h, z: b.z + oz }));
    if (ground.some((p) => !p) || top.some((p) => !p)) return;
    const style = styleFor(b.type);
    const sideCol = b.type === "tower" ? "rgba(103,232,249,0.35)" : style.wall2;
    const topCol = b.type === "tower" ? "rgba(103,232,249,0.22)" : style.roof2;
    // sides 0-1 (back), 1-2 (right), 2-3 (front), 3-0 (left) sorted far-first by depth
    const sides = [
      [ground[0], ground[1], top[1], top[0]],
      [ground[1], ground[2], top[2], top[1]],
      [ground[2], ground[3], top[3], top[2]],
      [ground[3], ground[0], top[0], top[3]]
    ];
    const sideDepths = sides.map((s) => (s[0].z + s[1].z + s[2].z + s[3].z) / 4);
    const order = [0, 1, 2, 3].sort((p, q) => sideDepths[q] - sideDepths[p]);
    for (const idx of order) {
      const s = sides[idx];
      ctx.beginPath();
      ctx.moveTo(s[0].x, s[0].y);
      ctx.lineTo(s[1].x, s[1].y);
      ctx.lineTo(s[2].x, s[2].y);
      ctx.lineTo(s[3].x, s[3].y);
      ctx.closePath();
      ctx.fillStyle = idx === 2 || idx === 3 ? sideCol : "rgba(60,80,100,0.5)";
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(top[0].x, top[0].y);
    for (let k = 1; k < 4; k++) ctx.lineTo(top[k].x, top[k].y);
    ctx.closePath();
    ctx.fillStyle = topCol;
    ctx.fill();
    ctx.strokeStyle = "rgba(200,230,240,0.35)";
    ctx.lineWidth = 0.8;
    ctx.stroke();
    if (b.type === "tower") {
      const apex = projectPoint({ x: b.x, y: gh + b.h + 0.9, z: b.z });
      const mid = projectPoint({ x: b.x, y: gh + b.h, z: b.z });
      if (apex && mid) {
        ctx.strokeStyle = "rgba(103,232,249,0.8)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(mid.x, mid.y);
        ctx.lineTo(apex.x, apex.y);
        ctx.stroke();
      }
    }
  }

  function drawBattleProps(t) {
    const cache = state.terrain;
    if (!cache) return;
    const ctx = state.ctx;
    const items = [];
    for (const tree of cache.trees) {
      const p = projectPoint({ x: tree.x, y: heightAt(tree.x, tree.z) + 0.02, z: tree.z });
      if (p) items.push({ kind: "tree", z: p.z, ref: tree, p });
    }
    for (const rock of cache.rocks) {
      const p = projectPoint({ x: rock.x, y: heightAt(rock.x, rock.z) + 0.02, z: rock.z });
      if (p) items.push({ kind: "rock", z: p.z, ref: rock, p });
    }
    for (const b of cache.buildings) {
      const p = projectPoint({ x: b.x, y: heightAt(b.x, b.z) + 0.02, z: b.z });
      if (p) items.push({ kind: "bld", z: p.z, ref: b, p });
    }
    items.sort((a, b2) => b2.z - a.z);
    for (const item of items) {
      const p = item.p;
      if (item.kind === "tree") {
        const tree = item.ref;
        const topH = tree.scale * 1.5;
        const top = projectPoint({ x: tree.x, y: heightAt(tree.x, tree.z) + topH, z: tree.z });
        if (!top) continue;
        const halfW = clamp(p.scale * 0.34 * tree.scale, 1.2, 12);
        // ground shadow
        ctx.fillStyle = "rgba(0,0,0,0.25)";
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, halfW * 1.15, halfW * 0.4, 0, 0, TAU);
        ctx.fill();
        // trunk
        ctx.strokeStyle = "rgba(80,55,30,0.85)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(p.x, p.y - (p.y - top.y) * 0.28);
        ctx.stroke();
        // canopy: two-tone cone
        const light = "hsl(" + (tree.hue * 360).toFixed(0) + "," + (tree.sat * 100).toFixed(0) + "%," + (tree.light * 100).toFixed(0) + "%)";
        const dark = "hsl(" + (tree.hue * 360).toFixed(0) + "," + (tree.sat * 100).toFixed(0) + "%," + (tree.light * 55).toFixed(0) + "%)";
        ctx.beginPath();
        ctx.moveTo(top.x, top.y);
        ctx.lineTo(p.x - halfW, p.y);
        ctx.lineTo(p.x + halfW, p.y);
        ctx.closePath();
        ctx.fillStyle = light;
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(top.x, top.y);
        ctx.lineTo(p.x, p.y);
        ctx.lineTo(p.x + halfW, p.y);
        ctx.closePath();
        ctx.fillStyle = dark;
        ctx.globalAlpha = 0.55;
        ctx.fill();
        ctx.globalAlpha = 1;
      } else if (item.kind === "rock") {
        const rock = item.ref;
        const w = clamp(p.scale * 0.22 * rock.scale, 1, 7);
        const h = w * 0.62;
        const g = Math.round(120 + rock.shade * 110);
        ctx.fillStyle = "rgb(" + g + "," + g + "," + (g + 6) + ")";
        ctx.beginPath();
        ctx.moveTo(p.x - w, p.y);
        ctx.lineTo(p.x, p.y - h);
        ctx.lineTo(p.x + w, p.y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.14)";
        ctx.beginPath();
        ctx.moveTo(p.x - w * 0.3, p.y - h * 0.25);
        ctx.lineTo(p.x, p.y - h);
        ctx.lineTo(p.x + w * 0.35, p.y - h * 0.2);
        ctx.closePath();
        ctx.fill();
      } else {
        drawBuildingBox(item.ref);
      }
    }
    // coordinator bases: hex pads + towers + cores (arena buildBases)
    const bases = [
      { x: 0, z: 0, r: 2.2, main: true },
      { x: -6.2, z: -6.2, r: 1.6, main: false }
    ];
    for (const base of bases) {
      const gh = heightAt(base.x, base.z);
      const pts = [];
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * TAU + Math.PI / 6;
        pts.push({ x: base.x + Math.cos(a) * base.r, y: gh + 0.06, z: base.z + Math.sin(a) * base.r });
      }
      ctx.beginPath();
      polyline(pts, true);
      ctx.fillStyle = "rgba(120,150,170,0.35)";
      ctx.fill();
      ctx.strokeStyle = base.main ? "rgba(34,211,238,0.6)" : "rgba(167,139,250,0.6)";
      ctx.lineWidth = 1.1;
      ctx.stroke();
      const coreBase = projectPoint({ x: base.x, y: gh + 0.1, z: base.z });
      const coreTop = projectPoint({ x: base.x, y: gh + 2.6, z: base.z });
      if (coreBase && coreTop) {
        ctx.strokeStyle = base.main ? "rgba(103,232,249,0.55)" : "rgba(196,181,253,0.55)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(coreBase.x, coreBase.y);
        ctx.lineTo(coreTop.x, coreTop.y);
        ctx.stroke();
        const pulse = 0.5 + 0.5 * Math.sin(t * 1.8 + (base.main ? 0 : 2));
        const R = clamp(coreBase.scale * 0.42, 4, 14) * (1 + pulse * 0.12);
        ctx.save();
        ctx.translate(coreTop.x, coreTop.y);
        ctx.rotate(t * 0.8 + (base.main ? 0 : 1.2));
        ctx.strokeStyle = base.main ? "rgba(103,232,249,0.95)" : "rgba(196,181,253,0.95)";
        ctx.fillStyle = base.main ? "rgba(34,211,238,0.22)" : "rgba(167,139,250,0.22)";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(0, -R);
        ctx.lineTo(R * 0.7, 0);
        ctx.lineTo(0, R);
        ctx.lineTo(-R * 0.7, 0);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(-R * 0.7, 0);
        ctx.lineTo(R * 0.7, 0);
        ctx.stroke();
        ctx.restore();
      }
    }
  }

  function drawMapGround(t) {
    if (!state.terrain || state.terrain.mapId !== state.mapId) buildTerrain(state.mapId);
    drawTerrainMesh(t);
    drawRoads();
    drawBattleProps(t);
    // Night / blackout ambience over the opaque terrain (markers and drones
    // draw later and stay bright, like the reference command view).
    const sit = currentSituation();
    if (sit.night) {
      state.ctx.fillStyle = "rgba(3, 7, 18, 0.38)";
      state.ctx.fillRect(0, 0, state.W, state.H);
    } else if (sit.id === "blackout") {
      state.ctx.fillStyle = "rgba(8, 4, 20, 0.22)";
      state.ctx.fillRect(0, 0, state.W, state.H);
    }
    const map = currentMap();
    const e = -WORLD.halfExtent;
    const corner = projectPoint({ x: e, y: heightAt(e, e) + 0.02, z: e });
    if (corner && state.layers.labels) {
      const ctx = state.ctx;
      ctx.fillStyle = map.palette.edge;
      ctx.font = "8px 'JetBrains Mono', monospace";
      ctx.textAlign = "left";
      ctx.fillText(map.place.toUpperCase(), corner.x + 6, corner.y - 6);
    }
  }

  /* ============================================================
     Three.js battlefield map (Arena-style true 3D)
     Reuses the same sim state, terrain cache and camera goal as the
     2D fallback, but renders real WebGL geometry: hillfield terrain,
     water, instanced forests/rocks, buildings, roads, bases, drones,
     links, packets, feature truth + shared-map markers. Falls back
     to the 2D canvas automatically if THREE/WebGL is unavailable.
     ============================================================ */

  function threeAvailable() {
    return typeof THREE !== "undefined" && !!(state.canvas3d && state.three && state.three.ready);
  }

  function disposeGroup(group) {
    if (!group) return;
    const T = state.three;
    const shared = new Set();
    if (T && T.glowTex) shared.add(T.glowTex);
    if (T && T.skyTex) shared.add(T.skyTex);
    if (T && T.sunGlow) shared.add(T.sunGlow);
    if (T && T.envCube) shared.add(T.envCube);
    if (T && T.tex) for (const t of Object.values(T.tex)) shared.add(t);
    // Cloned drone models share geometry with the cached GLB template, so a
    // map rebuild must not dispose buffers the template still hands out.
    const sharedGeo = new Set();
    if (T && T.droneTemplate) {
      T.droneTemplate.traverse((obj) => { if (obj.geometry) sharedGeo.add(obj.geometry); });
    }
    group.traverse((obj) => {
      if (obj.geometry && !sharedGeo.has(obj.geometry)) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m.map && !shared.has(m.map)) m.map.dispose();
          m.dispose();
        }
      }
    });
  }

  function makeLabelTexture(text, color) {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 96;
    const ctx = canvas.getContext("2d");
    drawLabelCanvas(ctx, text, color);
    const tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearFilter;
    return { canvas, ctx, tex, text, color };
  }

  function drawLabelCanvas(ctx, text, color) {
    const W = ctx.canvas.width, H = ctx.canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.font = "600 38px 'JetBrains Mono', monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const padX = 22, padY = 14;
    const tw = ctx.measureText(text).width;
    const bw = Math.min(W - 8, tw + padX * 2);
    const bh = 58;
    const bx = (W - bw) / 2, by = (H - bh) / 2;
    ctx.fillStyle = "rgba(4, 12, 20, 0.78)";
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    const r = 12;
    ctx.moveTo(bx + r, by);
    ctx.lineTo(bx + bw - r, by);
    ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + r);
    ctx.lineTo(bx + bw, by + bh - r);
    ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw - r, by + bh);
    ctx.lineTo(bx + r, by + bh);
    ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - r);
    ctx.lineTo(bx, by + r);
    ctx.quadraticCurveTo(bx, by, bx + r, by);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = color;
    ctx.fillText(text, W / 2, H / 2 + 1);
  }

  function makeLabelSprite() {
    const canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 96;
    const ctx = canvas.getContext("2d");
    drawLabelCanvas(ctx, "…", "#67e8f9");
    const tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearFilter;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(7.5, 1.4, 1);
    sprite.renderOrder = 999;
    return { sprite, canvas, ctx, tex, text: "…", color: "#67e8f9" };
  }

  function setLabelSprite(label, text, color) {
    if (label.text === text && label.color === color) return;
    label.text = text;
    label.color = color;
    drawLabelCanvas(label.ctx, text, color);
    label.tex.needsUpdate = true;
  }

  function makeGlowTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, "rgba(255,255,255,1)");
    grad.addColorStop(0.25, "rgba(255,255,255,0.55)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearFilter;
    return tex;
  }

  function makeSkyTexture() {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 256;
    const ctx = canvas.getContext("2d");
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "#01030a");
    g.addColorStop(0.36, "#041322");
    g.addColorStop(0.6, "#0a283a");
    g.addColorStop(0.73, "#164457");
    g.addColorStop(0.8, "#2e4a55");
    g.addColorStop(0.85, "#4a3a2c");
    g.addColorStop(0.9, "#1c2a30");
    g.addColorStop(1, "#050b13");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 16, 256);
    const tex = new THREE.CanvasTexture(canvas);
    tex.minFilter = THREE.LinearFilter;
    return tex;
  }

  /* ---------------- procedural surface textures ----------------
     Everything is generated into canvases at startup: no image requests,
     no external assets. Colour maps are tagged sRGB; data maps are not. */

  function hashNoise(x, y, seed) {
    const n = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
    return n - Math.floor(n);
  }

  function valueNoise(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    return lerp(
      lerp(hashNoise(xi, yi, seed), hashNoise(xi + 1, yi, seed), u),
      lerp(hashNoise(xi, yi + 1, seed), hashNoise(xi + 1, yi + 1, seed), u),
      v
    );
  }

  function tileNoise(x, y, seed, period) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const wrap = (n) => ((n % period) + period) % period;
    return lerp(
      lerp(hashNoise(wrap(xi), wrap(yi), seed), hashNoise(wrap(xi + 1), wrap(yi), seed), u),
      lerp(hashNoise(wrap(xi), wrap(yi + 1), seed), hashNoise(wrap(xi + 1), wrap(yi + 1), seed), u),
      v
    );
  }

  function fbm(x, y, seed, octaves) {
    let sum = 0, amp = 0.5, f = 1, total = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * valueNoise(x * f, y * f, seed + o * 17);
      total += amp; f *= 2; amp *= 0.5;
    }
    return sum / total;
  }

  function fbmTile(x, y, seed, octaves, period) {
    let sum = 0, amp = 0.5, f = 1, total = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * tileNoise(x * f, y * f, seed + o * 17, period * f);
      total += amp; f *= 2; amp *= 0.5;
    }
    return sum / total;
  }

  function canvasTexture(size, draw, repeat, srgb) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    draw(c.getContext("2d"), size);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (repeat) t.repeat.set(repeat, repeat);
    if (srgb && THREE.sRGBEncoding !== undefined) t.encoding = THREE.sRGBEncoding;
    return t;
  }

  function putGrayscale(img, x, y, S, v, mul) {
    const i = (y * S + x) * 4;
    img.data[i] = clamp(v * (mul ? mul[0] : 1), 0, 255);
    img.data[i + 1] = clamp(v * (mul ? mul[1] : 1), 0, 255);
    img.data[i + 2] = clamp(v * (mul ? mul[2] : 1), 0, 255);
    img.data[i + 3] = 255;
  }

  function makeGroundDetailTexture() {
    return canvasTexture(256, (ctx, S) => {
      const img = ctx.createImageData(S, S);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const n = fbmTile(x / S * 8, y / S * 8, 3, 4, 8);
        const grit = hashNoise(x, y, 19) > 0.94 ? -26 : 0;
        putGrayscale(img, x, y, S, 198 + n * 56 + grit);
      }
      ctx.putImageData(img, 0, 0);
    }, 12, true);
  }

  function makeGroundNormalTexture() {
    return canvasTexture(256, (ctx, S) => {
      const img = ctx.createImageData(S, S);
      const h = (x, y) => fbmTile(x / S * 8, y / S * 8, 7, 4, 8);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const dx = h((x + 1) % S, y) - h((x - 1 + S) % S, y);
        const dy = h(x, (y + 1) % S) - h(x, (y - 1 + S) % S);
        let nx = -dx * 3.2, ny = -dy * 3.2, nz = 1;
        const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
        const i = (y * S + x) * 4;
        img.data[i] = (nx * 0.5 + 0.5) * 255;
        img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
        img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
        img.data[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    }, 12, false);
  }

  function makeWaterNormalTexture() {
    return canvasTexture(256, (ctx, S) => {
      const img = ctx.createImageData(S, S);
      const h = (x, y) => {
        const u = x / S * TAU, v = y / S * TAU;
        return Math.sin(u * 3 + Math.cos(v * 2)) * 0.34 +
          Math.sin(v * 5 - u * 2) * 0.22 +
          fbmTile(x / S * 6, y / S * 6, 23, 3, 6) * 0.44;
      };
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const dx = h((x + 1) % S, y) - h((x - 1 + S) % S, y);
        const dy = h(x, (y + 1) % S) - h(x, (y - 1 + S) % S);
        let nx = -dx * 2.6, ny = -dy * 2.6, nz = 1;
        const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
        const i = (y * S + x) * 4;
        img.data[i] = (nx * 0.5 + 0.5) * 255;
        img.data[i + 1] = (ny * 0.5 + 0.5) * 255;
        img.data[i + 2] = (nz * 0.5 + 0.5) * 255;
        img.data[i + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
    }, 4, false);
  }

  function makeBarkTexture() {
    return canvasTexture(128, (ctx, S) => {
      const img = ctx.createImageData(S, S);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const n = fbm(x / S * 22, y / S * 6, 41, 4);
        const crack = hashNoise(Math.floor(x * 1.7), Math.floor(y / 6), 9) > 0.76 ? -48 : 0;
        putGrayscale(img, x, y, S, 104 + n * 78 + crack, [1.06, 0.8, 0.58]);
      }
      ctx.putImageData(img, 0, 0);
    }, 1, true);
  }

  function makeConiferTexture() {
    return canvasTexture(256, (ctx, S) => {
      const rng = mulberry32(9137);
      const cx = S / 2;
      ctx.fillStyle = "rgba(58,44,32,0.96)";
      ctx.fillRect(cx - 5, 196, 10, 56);
      for (let i = 0; i < 4600; i++) {
        const t = rng();
        const y = 12 + t * 190;
        const w = (0.05 + t * 0.95) * (S * 0.43);
        const x = cx + (rng() * 2 - 1) * w;
        const shade = 0.32 + 0.5 * (1 - t) + rng() * 0.3;
        const r = Math.round(20 + shade * 48);
        const g = Math.round(44 + shade * 82);
        const b = Math.round(22 + shade * 38);
        ctx.strokeStyle = `rgba(${r},${g},${b},${0.5 + rng() * 0.4})`;
        ctx.lineWidth = 0.7 + rng() * 1.1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + (x - cx) * 0.1 + (rng() - 0.5) * 5, y - 3 - rng() * 6);
        ctx.stroke();
      }
    }, 1, true);
  }

  function makeBroadleafTexture() {
    return canvasTexture(256, (ctx, S) => {
      const rng = mulberry32(4421);
      ctx.fillStyle = "rgba(64,50,36,0.96)";
      ctx.fillRect(S / 2 - 5, 168, 10, 84);
      for (let i = 0; i < 280; i++) {
        const a = rng() * TAU, rad = Math.sqrt(rng()) * 90;
        const x = S / 2 + Math.cos(a) * rad;
        const y = 116 + Math.sin(a) * rad * 0.86;
        const rr = 8 + rng() * 17;
        const shade = rng();
        const g = ctx.createRadialGradient(x - rr * 0.3, y - rr * 0.3, 1, x, y, rr);
        g.addColorStop(0, `rgba(${Math.round(92 + shade * 70)},${Math.round(132 + shade * 78)},${Math.round(50 + shade * 42)},0.96)`);
        g.addColorStop(1, `rgba(${Math.round(26 + shade * 30)},${Math.round(60 + shade * 42)},${Math.round(22 + shade * 22)},0.96)`);
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, rr, 0, TAU); ctx.fill();
      }
    }, 1, true);
  }

  function makeGrassTexture() {
    return canvasTexture(128, (ctx, S) => {
      const rng = mulberry32(771);
      for (let i = 0; i < 200; i++) {
        const x = rng() * S, h = 16 + rng() * 44, shade = rng();
        ctx.strokeStyle = `rgba(${Math.round(38 + shade * 62)},${Math.round(82 + shade * 82)},${Math.round(30 + shade * 38)},0.9)`;
        ctx.lineWidth = 0.8 + rng() * 1.5;
        ctx.beginPath();
        ctx.moveTo(x, S);
        ctx.quadraticCurveTo(x + (rng() - 0.5) * 12, S - h * 0.5, x + (rng() - 0.5) * 18, S - h);
        ctx.stroke();
      }
    }, 1, true);
  }

  function makeRotorTexture() {
    return canvasTexture(128, (ctx, S) => {
      const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.07, S / 2, S / 2, S * 0.5);
      g.addColorStop(0, "rgba(210,232,244,0)");
      g.addColorStop(0.35, "rgba(198,222,238,0.28)");
      g.addColorStop(0.72, "rgba(176,204,222,0.2)");
      g.addColorStop(1, "rgba(150,180,200,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
      ctx.strokeStyle = "rgba(226,242,252,0.13)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * TAU;
        ctx.beginPath();
        ctx.moveTo(S / 2 + Math.cos(a) * S * 0.12, S / 2 + Math.sin(a) * S * 0.12);
        ctx.lineTo(S / 2 + Math.cos(a) * S * 0.47, S / 2 + Math.sin(a) * S * 0.47);
        ctx.stroke();
      }
    }, 1, false);
  }

  function makeWallTexture(kind) {
    return canvasTexture(128, (ctx, S) => {
      const img = ctx.createImageData(S, S);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const n = fbm(x / S * 12, y / S * 12, 57 + kind.length, 4);
        let v, mul;
        if (kind === "wood") {
          const grain = Math.sin(y * 0.5 + fbm(x / S * 4, y / S * 4, 12, 2) * 8) * 11;
          v = 148 + n * 58 + grain; mul = [1.06, 0.8, 0.58];
        } else if (kind === "concrete") {
          v = 138 + n * 58; mul = [0.97, 1, 1.04];
        } else if (kind === "brick") {
          const row = Math.floor(y / 18), col = Math.floor((x + (row % 2) * 16) / 32);
          const brick = hashNoise(col, row, 71) * 26 - 13;
          v = 128 + n * 38 + brick; mul = [1.16, 0.72, 0.6];
        } else {
          v = 188 + n * 48; mul = [1, 0.99, 0.94];
        }
        putGrayscale(img, x, y, S, v, mul);
      }
      ctx.putImageData(img, 0, 0);
      if (kind === "brick") {
        ctx.strokeStyle = "rgba(72,68,64,0.4)";
        ctx.lineWidth = 2;
        for (let y = 0; y <= S; y += 18) {
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(S, y); ctx.stroke();
          for (let x = ((y / 18) % 2) * 16; x <= S; x += 32) {
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + 18); ctx.stroke();
          }
        }
      } else if (kind === "wood") {
        ctx.strokeStyle = "rgba(56,38,24,0.28)";
        ctx.lineWidth = 1;
        for (let x = 0; x <= S; x += 16) {
          ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, S); ctx.stroke();
        }
      }
    }, 1, true);
  }

  function makeRoofTexture(kind) {
    return canvasTexture(128, (ctx, S) => {
      if (kind === "metal") {
        for (let x = 0; x < S; x += 8) {
          const g = ctx.createLinearGradient(x, 0, x + 8, 0);
          g.addColorStop(0, "#6d7c86"); g.addColorStop(0.5, "#a8b8c2"); g.addColorStop(1, "#5d6b75");
          ctx.fillStyle = g; ctx.fillRect(x, 0, 8, S);
        }
      } else {
        ctx.fillStyle = "#3e4a55"; ctx.fillRect(0, 0, S, S);
        for (let row = 0; row < S; row += 14) {
          const off = ((row / 14) % 2) * 14;
          for (let x = -off; x < S; x += 28) {
            const v = 74 + hashNoise(x, row, 31) * 34;
            ctx.fillStyle = `rgb(${v},${v * 1.08},${v * 1.16})`;
            ctx.fillRect(x + 1, row + 1, 26, 12);
            ctx.strokeStyle = "rgba(0,0,0,0.3)";
            ctx.lineWidth = 1;
            ctx.strokeRect(x + 1, row + 1, 26, 12);
          }
        }
      }
      const img = ctx.getImageData(0, 0, S, S);
      for (let i = 0; i < img.data.length; i += 4) {
        const n = (hashNoise(i, i >> 8, 5) - 0.5) * 16;
        img.data[i] = clamp(img.data[i] + n, 0, 255);
        img.data[i + 1] = clamp(img.data[i + 1] + n, 0, 255);
        img.data[i + 2] = clamp(img.data[i + 2] + n, 0, 255);
      }
      ctx.putImageData(img, 0, 0);
    }, 1, true);
  }

  function makeAsphaltTexture() {
    return canvasTexture(128, (ctx, S) => {
      const img = ctx.createImageData(S, S);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const n = fbm(x / S * 14, y / S * 14, 83, 4);
        const speck = hashNoise(x, y, 27) > 0.9 ? 26 : 0;
        putGrayscale(img, x, y, S, 48 + n * 42 + speck, [0.94, 0.99, 1.05]);
      }
      ctx.putImageData(img, 0, 0);
    }, 1, true);
  }

  function makeEnvCube() {
    const faces = [];
    for (let i = 0; i < 6; i++) {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const ctx = c.getContext("2d");
      const g = ctx.createLinearGradient(0, 0, 0, 64);
      if (i === 2) {
        g.addColorStop(0, "#dbefff"); g.addColorStop(1, "#9fc4dc");
      } else if (i === 3) {
        g.addColorStop(0, "#22302a"); g.addColorStop(1, "#111a16");
      } else {
        g.addColorStop(0, "#9dbfd8"); g.addColorStop(0.46, "#6c93ad"); g.addColorStop(1, "#26332e");
      }
      ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
      faces.push(c);
    }
    const t = new THREE.CubeTexture(faces);
    t.needsUpdate = true;
    if (THREE.sRGBEncoding !== undefined) t.encoding = THREE.sRGBEncoding;
    return t;
  }

  /* ---------------- procedural detail helpers ---------------- */

  // Radial falloff used as a contact-shadow / ambient-occlusion decal.
  function makeAOTexture() {
    return canvasTexture(128, (ctx, S) => {
      const g = ctx.createRadialGradient(S / 2, S / 2, S * 0.1, S / 2, S / 2, S * 0.5);
      g.addColorStop(0, "rgba(0,0,0,0.88)");
      g.addColorStop(0.55, "rgba(0,0,0,0.4)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, S, S);
    }, 1, false);
  }

  // Merge primitive parts into one buffer so a whole tree is a single instanced
  // draw call instead of a stack of separate meshes.
  function mergeGeometryParts(parts) {
    const geos = parts.map((p) => {
      const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
      if (p.matrix) g.applyMatrix4(p.matrix);
      if (!g.attributes.normal) g.computeVertexNormals();
      return g;
    });
    let total = 0;
    for (const g of geos) total += g.attributes.position.count;
    const position = new Float32Array(total * 3);
    const normal = new Float32Array(total * 3);
    const color = new Float32Array(total * 3);
    let offset = 0;
    geos.forEach((g, gi) => {
      const p = g.attributes.position;
      position.set(p.array, offset * 3);
      normal.set(g.attributes.normal.array, offset * 3);
      const c = g.attributes.color;
      if (c) color.set(c.array, offset * 3);
      else color.fill(1, offset * 3, (offset + p.count) * 3);
      if (g !== parts[gi].geo) g.dispose();
      offset += p.count;
    });
    const merged = new THREE.BufferGeometry();
    merged.setAttribute("position", new THREE.BufferAttribute(position, 3));
    merged.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
    merged.setAttribute("color", new THREE.BufferAttribute(color, 3));
    for (const p of parts) p.geo.dispose();
    return merged;
  }

  // Bake a soft vertical light gradient into vertex colours so flat-shaded
  // foliage reads as layered canopy rather than one solid block.
  function tintGeometry(geo, base, minY, maxY, jitter) {
    const p = geo.attributes.position;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const t = clamp((p.getY(i) - minY) / Math.max(0.001, maxY - minY), 0, 1);
      const n = jitter ? (hashNoise(i * 7.1, 3.3, 41) - 0.5) * jitter : 0;
      const k = 0.74 + t * 0.4 + n;
      col[i * 3] = base[0] * k;
      col[i * 3 + 1] = base[1] * k;
      col[i * 3 + 2] = base[2] * k;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return geo;
  }

  // Real 3D conifer: tapered trunk plus four overlapping cone tiers. Built once
  // and instanced, so hundreds of trees stay cheap.
  function makeConiferGeometry() {
    const parts = [];
    const trunk = new THREE.CylinderGeometry(0.05, 0.11, 0.64, 6);
    trunk.translate(0, 0.32, 0);
    parts.push({ geo: tintGeometry(trunk, [0.3, 0.22, 0.16], 0, 0.64, 0.12) });
    for (let i = 0; i < 4; i++) {
      const t = i / 3;
      const h = 0.86 - t * 0.3;
      const cone = new THREE.ConeGeometry(0.52 - t * 0.33, h, 9);
      cone.rotateY(i * 0.72);
      cone.translate(0, 0.44 + i * 0.34 + h / 2, 0);
      parts.push({
        geo: tintGeometry(cone, [0.11 + t * 0.07, 0.31 + t * 0.1, 0.13 + t * 0.04], 0.35, 2.0, 0.24)
      });
    }
    return mergeGeometryParts(parts);
  }

  // Broadleaf: trunk with a cluster of faceted crowns for a rounded canopy.
  function makeBroadleafGeometry() {
    const parts = [];
    const trunk = new THREE.CylinderGeometry(0.06, 0.14, 0.8, 6);
    trunk.translate(0, 0.4, 0);
    parts.push({ geo: tintGeometry(trunk, [0.32, 0.23, 0.17], 0, 0.8, 0.1) });
    const blobs = [
      [0, 1.02, 0, 0.42], [0.3, 0.9, 0.12, 0.32], [-0.26, 0.94, -0.15, 0.34],
      [0.1, 1.22, -0.2, 0.3], [-0.13, 1.16, 0.22, 0.3], [0.02, 1.4, 0.02, 0.24]
    ];
    blobs.forEach(([x, y, z, r], i) => {
      const blob = new THREE.IcosahedronGeometry(r, 1);
      blob.scale(1.06, 0.84, 1.02);
      blob.rotateY(i * 0.9);
      blob.translate(x, y, z);
      const shade = 0.88 + i * 0.045;
      parts.push({
        geo: tintGeometry(blob, [0.16 * shade, 0.39 * shade, 0.15 * shade], y - r, y + r, 0.22)
      });
    });
    return mergeGeometryParts(parts);
  }

  // Low understory shrubs scattered through the treeline.
  function makeBushGeometry() {
    const parts = [];
    for (let i = 0; i < 3; i++) {
      const blob = new THREE.IcosahedronGeometry(0.27 - i * 0.04, 0);
      blob.scale(1.24, 0.82, 1.1);
      blob.translate((i - 1) * 0.21, 0.19 + i * 0.03, (i % 2) * 0.15);
      parts.push({ geo: tintGeometry(blob, [0.14, 0.3, 0.13], 0, 0.52, 0.24) });
    }
    return mergeGeometryParts(parts);
  }

  function makeRain() {
    const COUNT = WORLD.rainCount;
    const pos = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i++) {
      pos[i * 3] = (Math.random() * 2 - 1) * WORLD.rainSpread;
      pos[i * 3 + 1] = Math.random() * WORLD.rainHeight;
      pos[i * 3 + 2] = (Math.random() * 2 - 1) * WORLD.rainSpread;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0x9fd8f0, size: 0.1, transparent: true, opacity: 0.46,
      depthWrite: false, blending: THREE.AdditiveBlending
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.visible = false;
    return { pts, pos };
  }

  function initThree() {
    state.three = { ready: false, mapId: "" };
    const canvas = state.canvas3d;
    if (!canvas || typeof THREE === "undefined") return;
    try {
      const renderer = new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        powerPreference: "high-performance",
        // Required so PNG snapshots can read the WebGL drawing buffer.
        preserveDrawingBuffer: true
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      if (THREE.sRGBEncoding !== undefined) renderer.outputEncoding = THREE.sRGBEncoding;
      if (THREE.ACESFilmicToneMapping !== undefined) {
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.16;
      }
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x060d16);
      scene.fog = new THREE.FogExp2(0x0b1b28, 0.0052);
      const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 520);
      // Cinematic three-point rig: warm low key sun, cool sky fill and a hard
      // cyan rim from behind the map so hulls and treetops read in silhouette.
      const ambient = new THREE.AmbientLight(0x86aad0, 0.24);
      const hemi = new THREE.HemisphereLight(0xd2e8ff, 0x26332d, 0.56);
      const sun = new THREE.DirectionalLight(0xffe0b6, 1.74);
      sun.position.set(44, 62, 30);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.camera.left = -WORLD.shadowExtent;
      sun.shadow.camera.right = WORLD.shadowExtent;
      sun.shadow.camera.top = WORLD.shadowExtent;
      sun.shadow.camera.bottom = -WORLD.shadowExtent;
      sun.shadow.camera.near = 1;
      sun.shadow.camera.far = 140;
      sun.shadow.bias = -0.0007;
      sun.shadow.normalBias = 0.02;
      const fill = new THREE.DirectionalLight(0x5fa8ff, 0.42);
      fill.position.set(-30, 18, -22);
      const rim = new THREE.DirectionalLight(0x5ce1ff, 0.62);
      rim.position.set(-38, 30, -46);
      // Storm lightning: stays dark until the rain situation fires a bolt.
      const lightning = new THREE.DirectionalLight(0xd6ecff, 0);
      lightning.position.set(18, 90, -26);
      scene.add(ambient, hemi, sun, fill, rim, lightning);
      const tex = {
        ground: makeGroundDetailTexture(),
        groundNormal: makeGroundNormalTexture(),
        waterNormal: makeWaterNormalTexture(),
        bark: makeBarkTexture(),
        conifer: makeConiferTexture(),
        broadleaf: makeBroadleafTexture(),
        grass: makeGrassTexture(),
        rotor: makeRotorTexture(),
        wood: makeWallTexture("wood"),
        brick: makeWallTexture("brick"),
        concrete: makeWallTexture("concrete"),
        stucco: makeWallTexture("stucco"),
        shingle: makeRoofTexture("shingle"),
        metal: makeRoofTexture("metal"),
        asphalt: makeAsphaltTexture(),
        shadowBlob: makeAOTexture()
      };
      tex.ground.repeat.set(14, 14);
      tex.waterNormal.repeat.set(22, 22);
      tex.groundTerrainNormal = tex.groundNormal.clone();
      tex.groundTerrainNormal.wrapS = tex.groundTerrainNormal.wrapT = THREE.RepeatWrapping;
      tex.groundTerrainNormal.repeat.set(14, 14);
      tex.groundTerrainNormal.needsUpdate = true;
      const envCube = makeEnvCube();
      const skyTex = makeSkyTexture();
      const sky = new THREE.Mesh(
        new THREE.SphereGeometry(WORLD.skyRadius, 32, 20),
        new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false })
      );
      scene.add(sky);
      const sunGlow = makeGlowTexture();
      const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: sunGlow, color: 0xffd9a0, transparent: true, opacity: 0.72,
        depthWrite: false, fog: false, blending: THREE.AdditiveBlending
      }));
      sunSprite.scale.set(26, 26, 1);
      sunSprite.position.set(128, 76, -128);
      scene.add(sunSprite);
      const rain = makeRain();
      scene.add(rain.pts);
      // Storm bolt: a zig-zag line high in the sky that redraws on every strike.
      const boltLine = new THREE.Line(
        new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(60), 3)),
        new THREE.LineBasicMaterial({
          color: 0xe6f5ff, transparent: true, opacity: 0, fog: false,
          depthWrite: false, blending: THREE.AdditiveBlending
        })
      );
      boltLine.visible = false;
      boltLine.frustumCulled = false;
      scene.add(boltLine);
      const env = new THREE.Group();
      scene.add(env);
      const T = {
        ready: true, renderer, scene, camera, ambient, hemi, sun, fill, rim, lightning,
        bolt: -99, nextBolt: 0, flashColor: new THREE.Color(0x9fc4e4), boltLine,
        tex, envCube, sky, rain, skyTex, sunGlow, sunSprite, env
      };
      scene.userData.three = T;
      state.three = T;
      buildThreeMap(state.mapId);
      loadDroneTemplate(T);
      initHeroDrone();
      resizeThree();
    } catch (e) {
      state.three = { ready: false, mapId: "" };
    }
  }

  // A new jagged sky-to-ground path for each storm strike. Positions are
  // regenerated in place so no geometry is allocated per flash.
  function shapeLightningBolt(T) {
    const line = T && T.boltLine;
    if (!line) return;
    const pos = line.geometry.attributes.position.array;
    const segs = pos.length / 3 - 1;
    const side = Math.random() < 0.5 ? -1 : 1;
    const baseX = side * (14 + Math.random() * 12);
    const baseZ = -14 - Math.random() * 14;
    const top = 62, bottom = 12;
    for (let i = 0; i <= segs; i++) {
      const k = i / segs;
      const jitter = i === 0 || i === segs ? 0 : (Math.random() - 0.5) * 9 * (0.35 + k * 0.8);
      pos[i * 3] = baseX + side * k * 5 + jitter;
      pos[i * 3 + 1] = top - k * (top - bottom);
      pos[i * 3 + 2] = baseZ + (Math.random() - 0.5) * 2;
    }
    line.geometry.attributes.position.needsUpdate = true;
    line.geometry.computeBoundingSphere();
  }

  function resizeThree() {
    const T = state.three;
    if (!T || !T.ready || !state.W || !state.H) return;
    T.renderer.setSize(state.W, state.H, false);
    T.camera.aspect = state.W / state.H;
    T.camera.updateProjectionMatrix();
  }

  /* ---------------- realistic drone model (v6.24) ----------------
     The fleet and the hero showcase both fly the same locally bundled,
     CC BY 4.0 folding camera drone (assets/models/folding-camera-drone.glb).
     MeshStandard materials are dressed for the scene: PBR hull with clearcoat-like
     env reflections, emissive navigation lamps and AI status LEDs on the arms. */
  const DRONE_MODEL_URL = "assets/models/folding-camera-drone.glb";
  const DRONE_MODEL_SCALE = 2.85;
  const DRONE_MODEL_CENTER_Y = 0.045;
  const DRONE_ROTOR_SPECS = [
    { name: "Rotor_FL", dir: 1 },
    { name: "Rotor_FR", dir: -1 },
    { name: "Rotor_RL", dir: -1 },
    { name: "Rotor_RR", dir: 1 }
  ];

  function dressDroneMaterials(root, envMap) {
    const cache = new Map();
    const out = { hullMats: [], lampRed: [], lampGreen: [], lens: null };
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      const fix = (src) => {
        if (!src) return src;
        if (cache.has(src.uuid)) return cache.get(src.uuid);
        const m = src.clone();
        const n = (m.name || "").toLowerCase();
        m.envMap = envMap || null;
        m.envMapIntensity = 1.05;
        if (n.includes("plastic_grey")) {
          m.color.setHex(0xa9bcc8);
          m.metalness = 0.62; m.roughness = 0.34;
          m.emissive = new THREE.Color(0x0a3b4a); m.emissiveIntensity = 0.32;
          out.hullMats.push(m);
        } else if (n.includes("plastic_dark")) {
          m.color.setHex(0x1a242d); m.metalness = 0.42; m.roughness = 0.48;
        } else if (n.includes("prop")) {
          m.color.setHex(0x222b33); m.metalness = 0.18; m.roughness = 0.42;
        } else if (n.includes("motor")) {
          m.color.setHex(0x141a20); m.metalness = 0.88; m.roughness = 0.26;
        } else if (n.includes("lens_ring")) {
          m.color.setHex(0x6b7d89); m.metalness = 0.92; m.roughness = 0.24;
        } else if (n.includes("lens")) {
          m.color.setHex(0x061720); m.metalness = 0.9; m.roughness = 0.05;
          out.lens = m;
        } else if (n.includes("rubber")) {
          m.color.setHex(0x0b0e11); m.roughness = 0.92;
        } else if (n.includes("lamp_red")) {
          m.color.setHex(0xff334d);
          m.emissive = new THREE.Color(0xff2740); m.emissiveIntensity = 2.6; m.toneMapped = false;
          out.lampRed.push(m);
        } else if (n.includes("lamp_green")) {
          m.color.setHex(0x3dff8c);
          m.emissive = new THREE.Color(0x2dff82); m.emissiveIntensity = 2.6; m.toneMapped = false;
          out.lampGreen.push(m);
        }
        m.needsUpdate = true;
        cache.set(src.uuid, m);
        return m;
      };
      o.material = Array.isArray(o.material) ? o.material.map(fix) : fix(o.material);
    });
    return out;
  }

  function buildDroneAsset(template, T, accent) {
    const asset = new THREE.Group();
    const model = template.clone(true);
    model.position.y = -DRONE_MODEL_CENTER_Y;
    asset.add(model);
    const mats = dressDroneMaterials(model, T.envCube);
    asset.scale.setScalar(DRONE_MODEL_SCALE);

    // rotors stay separate nodes so they spin with thrust; soft blur discs fade in
    const rotors = [], blurs = [];
    const blurMat = new THREE.MeshBasicMaterial({
      map: T.tex.rotor, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false
    });
    for (const spec of DRONE_ROTOR_SPECS) {
      const node = model.getObjectByName(spec.name);
      if (!node) continue;
      rotors.push({ mesh: node, dir: spec.dir });
      const blur = new THREE.Mesh(new THREE.PlaneGeometry(0.27, 0.27), blurMat);
      blur.rotation.x = -Math.PI / 2;
      blur.position.set(node.position.x, node.position.y + 0.008, node.position.z);
      asset.add(blur);
      blurs.push({ mesh: blur, dir: spec.dir });
    }

    // AI status LEDs along the arms (cyan / amber / red with fleet state)
    const statusMat = new THREE.MeshBasicMaterial({ color: accent || 0x22d3ee, toneMapped: false });
    const ledGeo = new THREE.BoxGeometry(0.012, 0.009, 0.06);
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const led = new THREE.Mesh(ledGeo, statusMat);
      led.position.set(sx * 0.115, 0.04, sz * 0.055);
      asset.add(led);
    }

    // navigational glow: red to port (+x), green to starboard (-x), white tail strobe
    const navMat = (color) => new THREE.SpriteMaterial({
      map: T.glowTex, color, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending
    });
    const navGlows = {};
    const port = new THREE.Sprite(navMat(0xff3350));
    port.position.set(0.172, 0.035, 0.03);
    port.scale.set(0.09, 0.09, 1);
    asset.add(port);
    navGlows.port = port;
    const star = new THREE.Sprite(navMat(0x39ff88));
    star.position.set(-0.172, 0.035, 0.03);
    star.scale.set(0.09, 0.09, 1);
    asset.add(star);
    navGlows.star = star;
    const strobeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.009, 6, 5), strobeMat);
    strobe.position.set(0, 0.052, -0.142);
    asset.add(strobe);
    const tail = new THREE.Sprite(navMat(0xffffff));
    tail.position.set(0, 0.052, -0.148);
    tail.scale.set(0.07, 0.07, 1);
    asset.add(tail);
    navGlows.tail = tail;

    asset.userData.rotors = rotors;
    asset.userData.blurs = blurs;
    asset.userData.hullMat = mats.hullMats[0] || null;
    asset.userData.statusMat = statusMat;
    asset.userData.strobeMat = strobeMat;
    asset.userData.navGlows = navGlows;
    return asset;
  }

  function attachDroneModel(view, template, T) {
    if (!view || !template || view.model) return;
    const asset = buildDroneAsset(template, T, 0x22d3ee);
    view.grp.add(asset);
    view.model = asset;
    view.rotors = asset.userData.rotors || [];
    view.blurs = asset.userData.blurs || [];
    view.navGlows = asset.userData.navGlows || null;
    if (asset.userData.hullMat) view.bodyMat = asset.userData.hullMat;
    if (asset.userData.statusMat) view.statusMat = asset.userData.statusMat;
    if (asset.userData.strobeMat) view.strobeMat = asset.userData.strobeMat;
    view.accent = 0x22d3ee;
  }

  function loadDroneTemplate(T) {
    if (!T || T.droneLoading || T.droneTemplate) return;
    if (typeof THREE === "undefined" || !THREE.GLTFLoader) {
      if (T.attachFallback) T.attachFallback();
      return;
    }
    T.droneLoading = true;
    const loader = new THREE.GLTFLoader();
    loader.load(DRONE_MODEL_URL, (gltf) => {
      T.droneLoading = false;
      T.droneTemplate = gltf.scene;
      T.droneModelReady = true;
      for (const view of (T.droneViews || [])) attachDroneModel(view, T.droneTemplate, T);
    }, undefined, () => {
      T.droneLoading = false;
      if (T.attachFallback) T.attachFallback();
    });
  }

  /* ---------------- hero showcase: live 3D drone ---------------- */
  function initHeroDrone() {
    const canvas = document.getElementById("hero-drone-canvas");
    const host = document.getElementById("hero-visual");
    if (!canvas || !host || typeof THREE === "undefined") return;
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    } catch (e) { return; }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    if (THREE.sRGBEncoding !== undefined) renderer.outputEncoding = THREE.sRGBEncoding;
    if (THREE.ACESFilmicToneMapping !== undefined) {
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.24;
    }
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(33, 1, 0.1, 30);
    camera.position.set(0, 0.28, 4.9);
    camera.lookAt(0, -0.06, 0);
    const key = new THREE.DirectionalLight(0xffe2bd, 2.35);
    key.position.set(3.2, 4.2, 3.4);
    const rim = new THREE.DirectionalLight(0x4fe3ff, 2.5);
    rim.position.set(-4, 2.4, -3.2);
    const low = new THREE.DirectionalLight(0x3b7bff, 1.15);
    low.position.set(0.5, -3.2, 2.2);
    const hemi = new THREE.HemisphereLight(0xcfe8ff, 0x0a1a22, 0.55);
    const glowLight = new THREE.PointLight(0x22d3ee, 0.9, 6);
    glowLight.position.set(0, -0.5, 0.6);
    scene.add(key, rim, low, hemi, glowLight);

    // holographic range rings under the craft
    const ringGroup = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x67e8f9, transparent: true, opacity: 0.34, side: THREE.DoubleSide,
      depthWrite: false, blending: THREE.AdditiveBlending
    });
    for (const [r0, r1] of [[0.94, 0.954], [1.18, 1.192]]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 96), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.62;
      ringGroup.add(ring);
    }
    const tickPts = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * TAU;
      const r0 = i % 4 === 0 ? 1.0 : 1.05, r1 = 1.13;
      tickPts.push(Math.cos(a) * r0, 0, Math.sin(a) * r0, Math.cos(a) * r1, 0, Math.sin(a) * r1);
    }
    const tickGeo = new THREE.BufferGeometry();
    tickGeo.setAttribute("position", new THREE.Float32BufferAttribute(tickPts, 3));
    const ticks = new THREE.LineSegments(tickGeo, new THREE.LineBasicMaterial({
      color: 0x67e8f9, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    ticks.position.y = -0.62;
    ringGroup.add(ticks);
    scene.add(ringGroup);

    const floorGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeGlowTexture(), color: 0x22d3ee, transparent: true, opacity: 0.32,
      depthWrite: false, blending: THREE.AdditiveBlending
    }));
    floorGlow.position.set(0, -0.62, 0);
    floorGlow.scale.set(2.8, 2.8, 1);
    scene.add(floorGlow);

    const drone = new THREE.Group();
    drone.rotation.order = "YXZ";
    scene.add(drone);

    const H = {
      ready: false, renderer, scene, camera, drone, ringGroup, ringMat, ticks, glowLight,
      rotors: [], yaw: -0.55, pointer: { x: 0, y: 0 }, visible: true, canvas, host, w: 0, h: 0, dpr: 0
    };
    state.heroDrone = H;
    resizeHeroDrone();
    window.addEventListener("resize", resizeHeroDrone, { passive: true });

    const attach = (template) => {
      if (state.heroDrone !== H) return;
      const envCube = makeEnvCube();
      const asset = buildDroneAsset(template, {
        envCube,
        tex: { rotor: makeRotorTexture() },
        glowTex: makeGlowTexture()
      }, 0x22d3ee);
      asset.scale.setScalar(3.7);
      asset.position.y = -0.02;
      drone.add(asset);
      H.rotors = asset.userData.rotors || [];
      H.ready = true;
      host.classList.add("has-live-drone");
      renderHeroDrone(0.016, 0, true);
    };
    if (typeof THREE.GLTFLoader !== "undefined") {
      new THREE.GLTFLoader().load(DRONE_MODEL_URL, (gltf) => attach(gltf.scene), undefined, () => {});
    }
    if (!reducedMotion) {
      host.addEventListener("pointermove", (e) => {
        const r = host.getBoundingClientRect();
        if (!r.width || !r.height) return;
        H.pointer.x = clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1);
        H.pointer.y = clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1, 1);
      }, { passive: true });
      host.addEventListener("pointerleave", () => { H.pointer.x = 0; H.pointer.y = 0; }, { passive: true });
    }
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver((entries) => {
        for (const entry of entries) H.visible = entry.isIntersecting;
      }, { rootMargin: "80px 0px" });
      io.observe(host);
    }
  }

  function resizeHeroDrone() {
    const H = state.heroDrone;
    if (!H) return;
    const rect = H.host.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    const w = Math.round(rect.width), h = Math.round(rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, state.lowPower ? 1 : 1.75);
    if (H.w === w && H.h === h && H.dpr === dpr) return;
    H.w = w; H.h = h; H.dpr = dpr;
    H.renderer.setPixelRatio(dpr);
    H.renderer.setSize(w, h, false);
    H.camera.aspect = w / h;
    H.camera.position.z = 4.9 + Math.max(0, 1 - w / h) * 1.9;
    H.camera.updateProjectionMatrix();
    if (H.ready && (reducedMotion || state.lowPower)) renderHeroDrone(0.016, 0, true);
  }

  function renderHeroDrone(dt, t, force) {
    const H = state.heroDrone;
    if (!H || !H.ready || (!H.visible && !force)) return;
    const time = t || 0;
    const targetYaw = reducedMotion ? -0.5 : H.pointer.x * 0.55 + Math.sin(time * 0.22) * 0.32;
    H.yaw = lerp(H.yaw, targetYaw, reducedMotion ? 1 : 0.06);
    H.drone.rotation.y = H.yaw;
    H.drone.rotation.x = reducedMotion ? 0.07 : 0.05 - H.pointer.y * 0.2;
    H.drone.rotation.z = reducedMotion ? 0 : Math.sin(time * 0.6) * 0.035;
    H.drone.position.y = reducedMotion ? 0 : Math.sin(time * 1.1) * 0.055;
    if (!reducedMotion) {
      for (const r of H.rotors) r.mesh.rotation.y += 0.95 * dt * 60 * r.dir;
    }
    H.ringGroup.rotation.y = reducedMotion ? 0.4 : time * 0.35;
    H.ticks.rotation.y = reducedMotion ? 0 : -time * 0.18;
    H.ringMat.opacity = 0.26 + 0.1 * Math.sin(time * 1.6);
    H.glowLight.intensity = 0.75 + 0.25 * Math.sin(time * 1.3);
    H.renderer.render(H.scene, H.camera);
  }

  /* ---------------- swept coverage ----------------
     Each aircraft stamps the ground its sensor can see into a coarse grid, and
     every cell keeps the time it was last swept. The layer therefore decays
     with the same observation TTL the shared map uses: cyan is fresh, amber is
     stale, and the empty cells are the geography of the coverage gaps. */
  const COVER_N = 48;
  const COVER_STAMP = 0.25;
  const COVER_FRESH = 7;
  const COVER_TTL = CFG.observationTtl;

  function ensureCoverage() {
    if (!state.cover) {
      state.cover = new Float32Array(COVER_N * COVER_N);
      state.cover.fill(-1e6);
    }
    return state.cover;
  }

  function resetCoverage() {
    ensureCoverage().fill(-1e6);
    state.coverAcc = 0;
    state.coverVersion = (state.coverVersion || 0) + 1;
  }

  function stampCoverage(dt) {
    ensureCoverage();
    state.coverAcc = (state.coverAcc || 0) + dt;
    if (state.coverAcc < COVER_STAMP) return;
    // Fixed cadence keeps the sweep deterministic at any frame rate.
    state.coverAcc = 0;
    const half = WORLD.halfExtent;
    const cell = (half * 2) / COVER_N;
    const range = CFG.sensorRange;
    const cone = Math.cos((CFG.sensorFov * Math.PI) / 360);
    const now = state.time;
    const grid = state.cover;
    for (const d of state.drones) {
      if (d.failed || !d.trusted) continue;
      if (d.pos.y - heightAt(d.pos.x, d.pos.z) < 1.2) continue;
      const hx = Math.cos(d.heading);
      const hz = Math.sin(d.heading);
      const i0 = Math.max(0, Math.floor((d.pos.x - range + half) / cell));
      const i1 = Math.min(COVER_N - 1, Math.floor((d.pos.x + range + half) / cell));
      const j0 = Math.max(0, Math.floor((d.pos.z - range + half) / cell));
      const j1 = Math.min(COVER_N - 1, Math.floor((d.pos.z + range + half) / cell));
      for (let j = j0; j <= j1; j++) {
        const cz = -half + (j + 0.5) * cell;
        for (let i = i0; i <= i1; i++) {
          const cx = -half + (i + 0.5) * cell;
          const dx = cx - d.pos.x;
          const dz = cz - d.pos.z;
          const dist2 = dx * dx + dz * dz;
          if (dist2 > range * range) continue;
          const dist = Math.sqrt(dist2);
          // Sensor cone: outline the ground the forward FOV actually covers.
          if (dist > 0.6 && (dx * hx + dz * hz) / dist < cone) continue;
          grid[j * COVER_N + i] = now;
        }
      }
    }
    state.coverVersion = (state.coverVersion || 0) + 1;
  }

  function ensureCoverCanvas() {
    if (state.coverCanvas) return state.coverCanvas;
    const canvas = document.createElement("canvas");
    canvas.width = COVER_N;
    canvas.height = COVER_N;
    state.coverCanvas = canvas;
    state.coverCtx = canvas.getContext("2d");
    return canvas;
  }

  function paintCoverage() {
    if (!state.cover) return;
    if ((state.coverPainted || 0) === (state.coverVersion || 0)) return;
    const canvas = ensureCoverCanvas();
    const ctx = state.coverCtx || canvas.getContext("2d");
    if (!ctx) return;
    state.coverPainted = state.coverVersion || 0;
    ctx.clearRect(0, 0, COVER_N, COVER_N);
    const now = state.time;
    const staleAt = COVER_FRESH / COVER_TTL;
    for (let j = 0; j < COVER_N; j++) {
      for (let i = 0; i < COVER_N; i++) {
        const age = now - state.cover[j * COVER_N + i];
        if (!(age >= 0) || age > COVER_TTL) continue;
        const t = clamp(age / COVER_TTL, 0, 1);
        const k = clamp((t - staleAt) / (1 - staleAt), 0, 1);
        const r = Math.round(lerp(34, 251, k));
        const g = Math.round(lerp(211, 191, k));
        const b = Math.round(lerp(238, 36, k));
        ctx.fillStyle = "rgba(" + r + "," + g + "," + b + "," + (0.62 * (1 - t) + 0.05).toFixed(3) + ")";
        ctx.fillRect(i, j, 1, 1);
      }
    }
    if (state.coverTex) state.coverTex.needsUpdate = true;
  }

  // A geographic inset so the topology view shows where the sweep is thin.
  function drawCoverageMap() {
    if (!state.layers.coverage || !state.cover) return;
    paintCoverage();
    const canvas = ensureCoverCanvas();
    const ctx = state.ctx;
    const W = state.W;
    const size = Math.max(96, Math.min(150, Math.min(W, state.H) * 0.3));
    const x = W - size - 16;
    const y = 16;
    const half = WORLD.halfExtent;
    const span = half * 2;
    ctx.save();
    ctx.fillStyle = "rgba(4, 12, 20, 0.82)";
    ctx.strokeStyle = "rgba(103, 232, 249, 0.24)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.rect(x, y, size, size);
    ctx.fill();
    ctx.stroke();
    ctx.drawImage(canvas, x, y, size, size);
    const px = (v) => x + ((v + half) / span) * size;
    const py = (v) => y + ((v + half) / span) * size;
    ctx.fillStyle = "#fbbf24";
    ctx.beginPath();
    ctx.arc(px(MAIN_POS.x), py(MAIN_POS.z), 2.1, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "#22d3ee";
    ctx.beginPath();
    ctx.arc(px(BKUP_POS.x), py(BKUP_POS.z), 2.1, 0, TAU);
    ctx.fill();
    ctx.fillStyle = "rgba(103, 232, 249, 0.72)";
    ctx.font = "7px 'JetBrains Mono', monospace";
    ctx.textAlign = "left";
    ctx.fillText("SWEPT COVERAGE", x + 4, y - 5);
    ctx.fillStyle = "rgba(251, 191, 36, 0.75)";
    ctx.fillText("CYAN FRESH · AMBER STALE", x + 4, y + size + 10);
    ctx.restore();
  }

  function buildThreeMap(mapId) {
    const T = state.three;
    if (!T || !T.ready) return state.three ? true : false;
    if (!state.terrain || state.terrain.mapId !== mapId) buildTerrain(mapId);
    if (!state.terrain) return false;
    if (T.mapId === mapId && T.env && T.env.children.length) return true;
    // Clear previous map
    if (T.env) {
      disposeGroup(T.env);
      T.scene.remove(T.env);
    }
    const env = new THREE.Group();
    T.scene.add(env);
    T.env = env;
    T.mapId = mapId;
    const terr = MAP_TERRAIN[mapId] || MAP_TERRAIN.wildfire;
    const cache = state.terrain;
    const map = MAPS[mapId] || MAPS.wildfire;
    const wl = cache.waterLevel;
    // --- terrain: textured hillfield with surface detail and a solid skirt ---
    const SEG = WORLD.terrainSegments;
    const tGeo = new THREE.PlaneGeometry(WORLD.halfExtent * 2, WORLD.halfExtent * 2, SEG, SEG);
    tGeo.rotateX(-Math.PI / 2);
    const tPos = tGeo.attributes.position;
    const tCol = new Float32Array(tPos.count * 3);
    const tColor = new THREE.Color();
    for (let i = 0; i < tPos.count; i++) {
      const x = tPos.getX(i), z = tPos.getZ(i);
      const h = terrainHeightFor(mapId, x, z);
      tPos.setY(i, h);
      const hL = terrainHeightFor(mapId, x - 1.3, z), hR = terrainHeightFor(mapId, x + 1.3, z);
      const hT = terrainHeightFor(mapId, x, z - 1.3), hB = terrainHeightFor(mapId, x, z + 1.3);
      const dhdx = (hR - hL) / 2.6, dhdz = (hB - hT) / 2.6;
      const inv = 1 / Math.sqrt(dhdx * dhdx + 1 + dhdz * dhdz);
      const diff = clamp((-dhdx * inv) * 0.45 + inv * 0.8 + (-dhdz * inv) * 0.35, 0, 1);
      let sc = 0;
      for (const f of map.features) {
        if (!{ fire: true, hotspot: true, hazard: true, flood: true }[f.type]) continue;
        const s2 = clamp(1 - Math.hypot(x - f.x, z - f.z) / (f.r * 2.4), 0, 1);
        if (s2 > sc) sc = s2;
      }
      const tt = clamp((h + 0.3) / 3.6, 0, 1);
      let cArr = tt < 0.5 ? mixRGB(terr.low, terr.mid, tt * 2) : mixRGB(terr.mid, terr.high, (tt - 0.5) * 2);
      const k = 0.58 + 0.62 * diff;
      cArr = [cArr[0] * k, cArr[1] * k, cArr[2] * k];
      if (sc > 0.01) cArr = mixRGB(cArr, [0.07, 0.05, 0.03], sc * 0.6);
      const r = Math.max(Math.abs(x), Math.abs(z));
      const fade = sstep(WORLD.halfExtent * 0.79, WORLD.halfExtent, r);
      if (fade > 0) cArr = mixRGB(cArr, [0.012, 0.04, 0.07], fade * 0.6);
      tColor.setRGB(cArr[0], cArr[1], cArr[2]);
      tCol[i * 3] = tColor.r; tCol[i * 3 + 1] = tColor.g; tCol[i * 3 + 2] = tColor.b;
    }
    tGeo.setAttribute("color", new THREE.BufferAttribute(tCol, 3));
    tGeo.computeVertexNormals();
    const terrainMesh = new THREE.Mesh(tGeo, new THREE.MeshStandardMaterial({
      color: 0xb7c4ca,
      vertexColors: true,
      map: T.tex.ground,
      normalMap: T.tex.groundTerrainNormal,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.93,
      metalness: 0
    }));
    terrainMesh.receiveShadow = true;
    env.add(terrainMesh);
    // Kept so an operator click can be resolved to a point on the ground.
    T.terrainMesh = terrainMesh;
    const skirt = new THREE.Mesh(
      new THREE.BoxGeometry(WORLD.halfExtent * 2 + 0.2, 1.8, WORLD.halfExtent * 2 + 0.2),
      new THREE.MeshStandardMaterial({ map: T.tex.concrete, color: 0x2b3840, roughness: 0.95 })
    );
    skirt.position.y = -0.92;
    env.add(skirt);
    // --- water: reflective surface with animated ripple normals ---
    const waterGeo = new THREE.PlaneGeometry(WORLD.halfExtent * 2, WORLD.halfExtent * 2, 72, 72);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshPhongMaterial({
      color: new THREE.Color(terr.water[0], terr.water[1], terr.water[2]),
      specular: 0xf2fbff, shininess: 130,
      normalMap: T.tex.waterNormal,
      normalScale: new THREE.Vector2(0.55, 0.55),
      envMap: T.envCube, reflectivity: 0.55,
      transparent: true, opacity: 0.78, depthWrite: false, side: THREE.DoubleSide
    });
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.y = wl + 0.03;
    env.add(waterMesh);
    // --- vegetation: bark trunks, photographic-style foliage cards, ground cover ---
    const treeGroup = new THREE.Group();
    env.add(treeGroup);
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const eul = new THREE.Euler();
    const sv = new THREE.Vector3();
    const pv = new THREE.Vector3();
    const cc = new THREE.Color();
    if (cache.trees.length) {
      const conifers = [], broadleaf = [];
      cache.trees.forEach((tree, i) => (i % 5 === 0 ? broadleaf : conifers).push({ tree, i }));

      // Every tree is one instanced mesh with baked vertex shading, so a dense
      // forest costs two draw calls instead of hundreds of billboard planes.
      const plant = (list, geo) => {
        const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({
          vertexColors: true, flatShading: true, roughness: 0.96, metalness: 0
        }), list.length);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        list.forEach(({ tree, i }, k) => {
          const h = heightAt(tree.x, tree.z);
          const seed = Math.sin(i * 12.9898 + 78.233) * 43758.5453;
          const r = seed - Math.floor(seed);
          const s = tree.scale * (0.9 + r * 0.22);
          pv.set(tree.x, h + 0.01, tree.z);
          eul.set((r - 0.5) * 0.05, r * TAU * 2, Math.sin(i * 4.1) * 0.035);
          q.setFromEuler(eul);
          sv.set(s, s * (0.92 + r * 0.24), s);
          m4.compose(pv, q, sv);
          mesh.setMatrixAt(k, m4);
          cc.setHSL(tree.hue, 0.16 + tree.sat * 0.14, 0.32 + r * 0.14);
          mesh.setColorAt(k, cc);
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.frustumCulled = false;
        return mesh;
      };

      const shadowGeo = new THREE.CircleGeometry(0.72, 14);
      shadowGeo.rotateX(-Math.PI / 2);
      const shadows = new THREE.InstancedMesh(shadowGeo, new THREE.MeshBasicMaterial({
        color: 0x0a0f0a, transparent: true, opacity: 0.16, depthWrite: false
      }), cache.trees.length);
      cache.trees.forEach((tree, i) => {
        const h = heightAt(tree.x, tree.z);
        pv.set(tree.x, h + 0.012, tree.z);
        eul.set(0, i * 1.7, 0);
        q.setFromEuler(eul);
        sv.set(tree.scale * 1.15, 1, tree.scale * 1.15);
        m4.compose(pv, q, sv);
        shadows.setMatrixAt(i, m4);
      });
      shadows.instanceMatrix.needsUpdate = true;
      shadows.frustumCulled = false;

      const treeMeshes = [shadows];
      if (conifers.length) treeMeshes.push(plant(conifers, makeConiferGeometry()));
      if (broadleaf.length) treeMeshes.push(plant(broadleaf, makeBroadleafGeometry()));

      // understory scrub fills the gaps between trunks
      const bushCount = Math.min(90, Math.round(cache.trees.length * 0.4));
      if (bushCount > 8) {
        const bushes = new THREE.InstancedMesh(makeBushGeometry(), new THREE.MeshStandardMaterial({
          vertexColors: true, flatShading: true, roughness: 1, metalness: 0
        }), bushCount);
        bushes.castShadow = true;
        const rngBush = mulberry32(hashString("nexus-" + mapId + "-bush"));
        for (let i = 0; i < bushCount; i++) {
          const anchor = cache.trees[Math.floor(rngBush() * cache.trees.length)];
          const bx = clamp(anchor.x + (rngBush() * 2 - 1) * 3.4, -18.6, 18.6);
          const bz = clamp(anchor.z + (rngBush() * 2 - 1) * 3.4, -18.6, 18.6);
          const s = 0.7 + rngBush() * 0.9;
          pv.set(bx, heightAt(bx, bz), bz);
          eul.set(0, rngBush() * TAU, 0);
          q.setFromEuler(eul);
          sv.set(s, s * (0.8 + rngBush() * 0.45), s);
          m4.compose(pv, q, sv);
          bushes.setMatrixAt(i, m4);
          cc.setHSL(0.24 + rngBush() * 0.06, 0.2, 0.3 + rngBush() * 0.12);
          bushes.setColorAt(i, cc);
        }
        bushes.instanceMatrix.needsUpdate = true;
        if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
        bushes.frustumCulled = false;
        treeMeshes.push(bushes);
      }
      for (const mesh of treeMeshes) treeGroup.add(mesh);
    }
    // --- rocks: irregular stone with a rough mineral surface ---
    if (cache.rocks.length) {
      const rockGeo = new THREE.IcosahedronGeometry(0.32, 1);
      const rockMat = new THREE.MeshStandardMaterial({
        map: T.tex.concrete, normalMap: T.tex.groundNormal,
        normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.95, metalness: 0
      });
      const instR = new THREE.InstancedMesh(rockGeo, rockMat, cache.rocks.length);
      instR.castShadow = true;
      cache.rocks.forEach((rock, i) => {
        const seed = Math.sin(i * 31.7 + 11.3) * 43758.5453;
        const r = seed - Math.floor(seed);
        eul.set(r * 0.5, r * TAU, (1 - r) * 0.35);
        q.setFromEuler(eul);
        pv.set(rock.x, heightAt(rock.x, rock.z) + 0.09, rock.z);
        sv.set(rock.scale, rock.scale * (0.6 + r * 0.3), rock.scale);
        m4.compose(pv, q, sv);
        instR.setMatrixAt(i, m4);
        const g = 0.62 + rock.shade * 0.3;
        cc.setRGB(g, g * 0.99, g * 0.96);
        instR.setColorAt(i, cc);
      });
      instR.instanceMatrix.needsUpdate = true;
      if (instR.instanceColor) instR.instanceColor.needsUpdate = true;
      treeGroup.add(instR);
    }
    // --- ground cover: crossed grass tufts clustered around the treeline ---
    if (cache.trees.length) {
      const rngGrass = mulberry32(hashString("nexus-" + mapId + "-grass"));
      const count = Math.min(320, 120 + cache.trees.length * 2);
      const grassGeo = new THREE.PlaneGeometry(0.38, 0.52);
      grassGeo.translate(0, 0.25, 0);
      const grass = new THREE.InstancedMesh(grassGeo, new THREE.MeshStandardMaterial({
        map: T.tex.grass, alphaTest: 0.35, side: THREE.DoubleSide,
        transparent: false, depthWrite: true, roughness: 1
      }), count * 2);
      let k = 0;
      for (let i = 0; i < count; i++) {
        const anchor = cache.trees[Math.floor(rngGrass() * cache.trees.length)];
        const x = clamp(anchor.x + (rngGrass() * 2 - 1) * 2.1, -18.8, 18.8);
        const z = clamp(anchor.z + (rngGrass() * 2 - 1) * 2.1, -18.8, 18.8);
        const gy = heightAt(x, z);
        if (gy < wl + 0.08) continue;
        const r = rngGrass() * TAU;
        const s = 0.7 + rngGrass() * 0.75;
        for (let c = 0; c < 2; c++) {
          eul.set(0, r + c * Math.PI / 2, 0);
          q.setFromEuler(eul);
          pv.set(x, gy + 0.01, z);
          sv.set(s, s * (0.8 + rngGrass() * 0.5), s);
          m4.compose(pv, q, sv);
          grass.setMatrixAt(k, m4);
          cc.setHSL(0.25 + rngGrass() * 0.05, 0.16, 0.8 + rngGrass() * 0.16);
          grass.setColorAt(k, cc);
          k++;
        }
      }
      grass.count = k;
      grass.instanceMatrix.needsUpdate = true;
      if (grass.instanceColor) grass.instanceColor.needsUpdate = true;
      treeGroup.add(grass);
    }
    // --- buildings: PBR surfaces with architectural detail, no wireframe look ---
    const bGroup = new THREE.Group();
    env.add(bGroup);
    const std = (opts) => new THREE.MeshStandardMaterial(opts);
    const walls = {
      cabin: std({ map: T.tex.wood, color: 0xb49370, roughness: 0.92 }),
      house: std({ map: T.tex.stucco, color: 0xcfd6d8, roughness: 0.9 }),
      plant: std({ map: T.tex.concrete, color: 0xa9b4bb, roughness: 0.88 }),
      tower: std({ map: T.tex.metal, color: 0x8fa6b3, roughness: 0.58, metalness: 0.3 }),
      tank: std({ map: T.tex.metal, color: 0xbcc8cf, roughness: 0.48, metalness: 0.42 }),
      bridge: std({ map: T.tex.concrete, color: 0xa4b0b7, roughness: 0.9 })
    };
    const roofMat = std({ map: T.tex.shingle, color: 0x9aa7b2, roughness: 0.84 });
    const metalMat = std({ map: T.tex.metal, color: 0xa6b7c2, roughness: 0.5, metalness: 0.4 });
    const brickMat = std({ map: T.tex.brick, color: 0xb9a49c, roughness: 0.9 });
    const concreteMat = std({ map: T.tex.concrete, color: 0x4a565e, roughness: 0.92 });
    const darkMat = std({ map: T.tex.concrete, color: 0x333e46, roughness: 0.9 });
    const warehouseMat = std({ map: T.tex.concrete, color: 0xb8b0a6, roughness: 0.92 });
    const warehouseBaseMat = std({ map: T.tex.brick, color: 0x7c7069, roughness: 0.94 });
    const apartmentMat = std({ map: T.tex.stucco, color: 0xd8dee2, roughness: 0.9 });
    const sidewalkMat = std({ map: T.tex.concrete, color: 0x9aa2a6, roughness: 0.97 });
    const curbMat = std({ map: T.tex.concrete, color: 0x6f777c, roughness: 0.96 });
    const lotMat = std({ map: T.tex.asphalt, color: 0x555d62, roughness: 0.98 });
    const parkingLineMat = std({ color: 0xd8d2b4, roughness: 0.9 });
    const fenceMat = std({ map: T.tex.metal, color: 0x66767e, roughness: 0.58, metalness: 0.42 });
    const rustMat = std({ map: T.tex.metal, color: 0x9d6244, roughness: 0.78, metalness: 0.24 });
    const containerMats = [
      std({ map: T.tex.metal, color: 0x2f6f86, roughness: 0.68, metalness: 0.3 }),
      std({ map: T.tex.metal, color: 0x8a4d37, roughness: 0.74, metalness: 0.24 }),
      std({ map: T.tex.metal, color: 0x4d6b4f, roughness: 0.7, metalness: 0.28 }),
      std({ map: T.tex.metal, color: 0x9a8b55, roughness: 0.72, metalness: 0.26 })
    ];
    const carMats = [
      std({ color: 0x3c4b57, roughness: 0.42, metalness: 0.35 }),
      std({ color: 0x8e3f3a, roughness: 0.46, metalness: 0.3 }),
      std({ color: 0xc8c3b8, roughness: 0.5, metalness: 0.22 }),
      std({ color: 0x335f73, roughness: 0.44, metalness: 0.34 })
    ];
    const foliageMat = std({ color: 0x3f5f3a, roughness: 0.98 });
    const glassMat = new THREE.MeshPhongMaterial({
      color: 0x8fc6dc, specular: 0xffffff, shininess: 140,
      envMap: T.envCube, reflectivity: 0.7,
      transparent: true, opacity: 0.62, depthWrite: false
    });
    const glowCache = new Map();
    const glowFor = (hex) => {
      if (!glowCache.has(hex)) glowCache.set(hex, std({
        color: hex, emissive: hex, emissiveIntensity: 1.6, roughness: 0.4
      }));
      return glowCache.get(hex);
    };
    const addPart = (parent, geo, mat, x, y, z) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = !mat.transparent && !(mat.emissive && mat.emissiveIntensity > 0);
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    // Facade glazing is collected first, then drawn as three instanced batches
    // (frame, glass, lit pane) so every building gets all-round windows for a
    // few draw calls instead of hundreds of little boxes.
    const frameMat = std({ color: 0x202a31, roughness: 0.72, metalness: 0.2 });
    const winPaneMat = new THREE.MeshPhongMaterial({
      color: 0x9fd0e4, specular: 0xffffff, shininess: 160,
      envMap: T.envCube, reflectivity: 0.8,
      transparent: true, opacity: 0.5, depthWrite: false
    });
    const litWinMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    const facadeSpecs = [];
    const aoMat = new THREE.MeshBasicMaterial({
      map: T.tex.shadowBlob, transparent: true, opacity: 0.5, depthWrite: false
    });

    // Box UVs are 0..1 per face, so rescale them to keep brick, siding and
    // stucco at a constant real-world size across differently sized buildings.
    const wallBox = (w, h, d, tile) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      const uv = geo.attributes.uv;
      const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
      for (let f = 0; f < 6; f++) {
        for (let v = 0; v < 4; v++) {
          const i = f * 4 + v;
          uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile);
        }
      }
      uv.needsUpdate = true;
      return geo;
    };

    const collectWindows = (b, gh, opts) => {
      const floors = opts.floors;
      const floorH = (b.h - 0.2) / floors;
      const sides = [
        { ry: 0, half: b.d / 2, len: b.w, axis: "x" },
        { ry: Math.PI, half: b.d / 2, len: b.w, axis: "x" },
        { ry: Math.PI / 2, half: b.w / 2, len: b.d, axis: "z" },
        { ry: -Math.PI / 2, half: b.w / 2, len: b.d, axis: "z" }
      ];
      for (const side of sides) {
        const cols = Math.max(1, Math.round(side.len / (opts.spacing || 0.95)));
        const w = Math.min(opts.maxW || 0.44, (side.len / cols) * 0.6);
        const h = Math.min(opts.maxH || 0.3, floorH * 0.52);
        const nx = Math.sin(side.ry), nz = Math.cos(side.ry);
        for (let f = 0; f < floors; f++) {
          const y = gh + 0.24 + floorH * (f + 0.6);
          for (let c = 0; c < cols; c++) {
            const lateral = ((c + 0.5) / cols - 0.5) * side.len * 0.9;
            const seed = hashNoise(f * 13.7 + c * 4.3 + b.x, b.z - f * 2.1, Math.round(b.h * 37));
            facadeSpecs.push({
              x: b.x + nx * (side.half + 0.02) + (side.axis === "x" ? lateral : 0),
              y,
              z: b.z + nz * (side.half + 0.02) + (side.axis === "z" ? lateral : 0),
              ry: side.ry, w, h,
              lit: seed > 1 - (opts.litRatio || 0.34),
              warm: seed > 0.86
            });
          }
        }
      }
    };

    // Street furniture, yards and rooftop clutter are gathered into instanced
    // batches keyed by material. A fully dressed industrial block therefore
    // costs a handful of draw calls instead of several hundred small meshes.
    const propBoxBatches = new Map();
    const propCylBatches = new Map();
    const propBatch = (map, mat, spec) => {
      let list = map.get(mat);
      if (!list) map.set(mat, (list = []));
      list.push(spec);
    };
    const addBox = (parent, mat, x, y, z, sx, sy, sz, ry = 0) => {
      propBatch(propBoxBatches, mat, {
        x: parent.position.x + x, y: parent.position.y + y, z: parent.position.z + z,
        sx, sy, sz, ry
      });
    };

    const addCyl = (parent, mat, rTop, rBottom, h, x, y, z) => {
      propBatch(propCylBatches, mat, {
        x: parent.position.x + x, y: parent.position.y + y, z: parent.position.z + z,
        r: (rTop + rBottom) / 2, h
      });
    };

    const addLamp = (parent, x, y, z) => addBox(parent, glowFor(0xffd9a0), x, y, z, 0.12, 0.035, 0.08);

    const addStreetLight = (parent, x, z, ry = 0) => {
      addBox(parent, concreteMat, x, 0.12, z, 0.2, 0.24, 0.2);
      addCyl(parent, metalMat, 0.035, 0.05, 1.55, x, 0.92, z, 6);
      addBox(parent, metalMat, x + Math.cos(ry) * 0.18, 1.68, z + Math.sin(ry) * 0.18,
        0.36, 0.035, 0.035, ry);
      addLamp(parent, x + Math.cos(ry) * 0.34, 1.65, z + Math.sin(ry) * 0.34);
    };

    const addCar = (parent, x, z, ry, mat) => {
      const c = Math.cos(ry), s = Math.sin(ry);
      addBox(parent, mat, x, 0.16, z, 0.32, 0.16, 0.62, ry);
      addBox(parent, glassMat, x, 0.27, z - 0.02, 0.26, 0.11, 0.3, ry);
      for (const [wx, wz] of [[-0.16, -0.2], [0.16, -0.2], [-0.16, 0.2], [0.16, 0.2]]) {
        addBox(parent, darkMat, x + wx * c - wz * s, 0.07, z + wx * s + wz * c,
          0.07, 0.08, 0.12, ry);
      }
      addLamp(parent, x + Math.sin(ry) * 0.31, 0.18, z + Math.cos(ry) * 0.31);
    };

    const addTruck = (parent, x, z, ry, mat) => {
      const c = Math.cos(ry), s = Math.sin(ry);
      addBox(parent, mat, x - c * 0.32, 0.28, z - s * 0.32, 0.55, 0.4, 0.5, ry);
      addBox(parent, darkMat, x + c * 0.28, 0.34, z + s * 0.28, 1.05, 0.52, 0.72, ry);
      addBox(parent, glassMat, x - c * 0.56, 0.38, z - s * 0.56, 0.04, 0.22, 0.38, ry);
      for (const [wx, wz] of [[-0.42, -0.24], [0.42, -0.24], [-0.42, 0.24], [0.42, 0.24]]) {
        addBox(parent, darkMat, x + wx * c - wz * s, 0.12, z + wx * s + wz * c,
          0.12, 0.14, 0.16, ry);
      }
    };

    const addContainer = (parent, x, z, ry, mat) => {
      const len = 1.45, wid = 0.72, h = 0.52;
      const c = Math.cos(ry), s = Math.sin(ry);
      addBox(parent, mat, x, h / 2 + 0.06, z, wid, h, len, ry);
      for (let i = -2; i <= 2; i++) {
        addBox(parent, darkMat, x + c * (i * len / 6) + s * (wid / 2 + 0.01), h / 2 + 0.06,
          z + s * (i * len / 6) - c * (wid / 2 + 0.01), 0.025, h * 0.82, 0.025, ry);
      }
      addBox(parent, darkMat, x + s * (len / 2 + 0.01), h / 2 + 0.06,
        z + c * (len / 2 + 0.01), wid * 0.9, h * 0.8, 0.035, ry);
    };

    const addFence = (parent, x, z, length, ry) => {
      const c = Math.cos(ry), s = Math.sin(ry);
      const posts = Math.max(2, Math.round(length / 0.55));
      for (let i = 0; i <= posts; i++) {
        const t = -length / 2 + (i / posts) * length;
        addBox(parent, fenceMat, x + c * t, 0.48, z + s * t, 0.035, 0.96, 0.035, ry);
      }
      for (const y of [0.32, 0.72]) {
        addBox(parent, fenceMat, x, y, z, length, 0.025, 0.025, ry);
      }
    };

    const addSidewalk = (parent, b, extra = 1.1, lift = 0) => {
      const w = b.w + extra, d = b.d + extra;
      addBox(parent, sidewalkMat, 0, 0.035 + lift, 0, w, 0.07, d);
      addBox(parent, curbMat, 0, 0.09 + lift, d / 2, w, 0.12, 0.08);
      addBox(parent, curbMat, 0, 0.09 + lift, -d / 2, w, 0.12, 0.08);
      addBox(parent, curbMat, w / 2, 0.09 + lift, 0, 0.08, 0.12, d);
      addBox(parent, curbMat, -w / 2, 0.09 + lift, 0, 0.08, 0.12, d);
      for (let x = -w / 2 + 0.45; x < w / 2 - 0.2; x += 0.85) {
        addBox(parent, curbMat, x, 0.073 + lift, 0, 0.014, 0.004, d - 0.1);
      }
      for (let z = -d / 2 + 0.45; z < d / 2 - 0.2; z += 0.85) {
        addBox(parent, curbMat, 0, 0.073 + lift, z, w - 0.1, 0.004, 0.014);
      }
    };

    // Clearance tests keep street furniture and parking off roads and out of
    // neighbouring footprints. The map layouts are hand-placed, so a cheap
    // sampled rectangle check is enough and stays deterministic.
    const nearRoad = (x, z, pad = 0.55) => {
      for (const road of cache.roads) {
        for (let i = 0; i < road.length - 1; i++) {
          const ax = road[i][0], az = road[i][1];
          const bx = road[i + 1][0], bz = road[i + 1][1];
          const vx = bx - ax, vz = bz - az;
          const len2 = vx * vx + vz * vz || 1;
          const t = clamp(((x - ax) * vx + (z - az) * vz) / len2, 0, 1);
          if (Math.hypot(x - (ax + vx * t), z - (az + vz * t)) < pad) return true;
        }
      }
      return false;
    };
    const nearBuilding = (self, x, z, pad = 0.3) => cache.buildings.some((o) => {
      if (o === self) return false;
      return Math.abs(x - o.x) < o.w / 2 + pad && Math.abs(z - o.z) < o.d / 2 + pad;
    });
    const areaClear = (self, cx, cz, hw, hd, padRoad = 0.55, padBld = 0.3) => {
      for (let ix = -1; ix <= 1; ix++) {
        for (let iz = -1; iz <= 1; iz++) {
          const x = cx + ix * hw, z = cz + iz * hd;
          if (nearRoad(x, z, padRoad) || nearBuilding(self, x, z, padBld)) return false;
        }
      }
      for (let k = 1; k < 5; k++) {
        const f = -1 + (k / 5) * 2;
        if (nearRoad(cx + f * hw, cz, padRoad) || nearRoad(cx, cz + f * hd, padRoad)) return false;
        if (nearBuilding(self, cx + f * hw, cz, padBld) || nearBuilding(self, cx, cz + f * hd, padBld)) return false;
      }
      return true;
    };

    const addParkingLot = (parent, b, rng, side = 1) => {
      const pw = Math.min(3.0, b.w * 0.92);
      const pd = 1.45;
      const pz = side * (b.d / 2 + 0.92 + pd / 2);
      if (!areaClear(b, b.x, b.z + pz, pw / 2, pd / 2)) return false;
      addBox(parent, lotMat, 0, 0.025, pz, pw, 0.05, pd);
      addBox(parent, curbMat, 0, 0.07, pz + side * pd / 2, pw, 0.1, 0.07);
      for (let i = 0; i < 5; i++) {
        const px = -pw / 2 + 0.2 + i * (pw - 0.4) / 4;
        addBox(parent, parkingLineMat, px, 0.055, pz, 0.018, 0.006, pd * 0.72);
      }
      for (let i = 0; i < 4; i++) {
        if (rng() < 0.38) continue;
        const px = -pw / 2 + 0.42 + i * (pw - 0.84) / 3;
        if (nearRoad(b.x + px, b.z + pz, 0.45)) continue;
        addCar(parent, px, pz + (rng() - 0.5) * 0.15,
          rng() > 0.5 ? 0 : Math.PI, carMats[i % carMats.length]);
      }
      return true;
    };

    const addPlanter = (parent, x, z) => {
      addBox(parent, concreteMat, x, 0.16, z, 0.48, 0.3, 0.48);
      addCyl(parent, foliageMat, 0.22, 0.28, 0.32, x, 0.42, z, 8);
    };

    const addWarehouseRoof = (parent, b) => {
      for (let i = 0; i < 3; i++) {
        const x = -b.w * 0.28 + i * b.w * 0.28;
        addBox(parent, glassMat, x, b.h + 0.25, b.d * 0.12, b.w * 0.16, 0.03, b.d * 0.2);
      }
      addBox(parent, metalMat, -b.w * 0.18, b.h + 0.36, -b.d * 0.18,
        b.w * 0.22, 0.24, b.d * 0.2);
      for (let i = 0; i < 3; i++) {
        addCyl(parent, metalMat, 0.07, 0.09, 0.28, b.w * 0.22, b.h + 0.36,
          -b.d * 0.22 + i * b.d * 0.16, 8);
      }
    };

    const addApartmentRoof = (parent, b) => {
      addCyl(parent, metalMat, 0.2, 0.2, 0.58, b.w * 0.3, b.h + 0.52, -b.d * 0.22, 12);
      addCyl(parent, darkMat, 0.22, 0.22, 0.05, b.w * 0.3, b.h + 0.83, -b.d * 0.22, 12);
      addCyl(parent, metalMat, 0.012, 0.02, 0.82, -b.w * 0.32, b.h + 0.58, b.d * 0.24, 6);
      addLamp(parent, -b.w * 0.32, b.h + 1.0, b.d * 0.24);
      addBox(parent, darkMat, b.w * 0.2, b.h + 0.31, b.d * 0.2, 0.34, 0.12, 0.34);
    };

    const addIndustrialYard = (parent, b, rng, lift = 0) => {
      addSidewalk(parent, b, 1.0, lift);
      const yardX = b.w / 2 + 0.95;
      if (areaClear(b, b.x + yardX, b.z, 0.72, b.d * 0.46, 0.45, 0.2)) {
        addBox(parent, lotMat, yardX, 0.03, 0, 1.4, 0.05, b.d * 0.9);
        addContainer(parent, yardX, -b.d * 0.18, 0,
          containerMats[Math.floor(rng() * containerMats.length)]);
        if (rng() > 0.35) {
          addContainer(parent, yardX, b.d * 0.2, 0,
            containerMats[Math.floor(rng() * containerMats.length)]);
        }
        for (let i = 0; i < 2; i++) {
          addBox(parent, rustMat, yardX - 0.22, 0.08, b.d * 0.34 + i * 0.32,
            0.34, 0.06, 0.26);
        }
        if (rng() > 0.45) {
          addTruck(parent, yardX, b.d * 0.34, 0, carMats[Math.floor(rng() * carMats.length)]);
        }
      }
      const fenceX = -b.w / 2 - 0.9;
      if (areaClear(b, b.x + fenceX, b.z, 0.06, b.d * 0.55, 0.35, 0.15)) {
        addFence(parent, fenceX, 0, b.d + 0.4, Math.PI / 2);
      }
      if (areaClear(b, b.x - b.w / 2 - 0.45, b.z - b.d * 0.28, 0.18, 0.42, 0.35, 0.15)) {
        for (let i = 0; i < 3; i++) {
          addCyl(parent, rustMat, 0.11, 0.11, 0.32,
            -b.w / 2 - 0.45, 0.16, -b.d * 0.28 + i * 0.36);
        }
      }
      const lampX = b.w / 2 + 1.4, lampZ = b.d / 2 + 0.4;
      if (areaClear(b, b.x + lampX, b.z + lampZ, 0.2, 0.2, 0.35, 0.15)) {
        addStreetLight(parent, lampX, lampZ, Math.PI);
      }
      if (!addParkingLot(parent, b, rng, -1)) addParkingLot(parent, b, rng, 1);
    };

    const addUrbanFrontage = (parent, b, rng, lift = 0) => {
      addSidewalk(parent, b, 1.15, lift);
      const lampX = b.w / 2 + 0.8, lampZ = b.d / 2 + 0.8;
      if (areaClear(b, b.x + lampX, b.z + lampZ, 0.2, 0.2, 0.35, 0.15)) {
        addStreetLight(parent, lampX, lampZ, Math.PI);
      }
      const shelterX = -b.w * 0.28, shelterZ = b.d / 2 + 0.78;
      if (areaClear(b, b.x + shelterX, b.z + shelterZ, 0.42, 0.2, 0.35, 0.15)) {
        addBox(parent, metalMat, shelterX, 0.1, shelterZ, 0.62, 0.06, 0.28);
        for (const sx of [-0.22, 0.22]) {
          addBox(parent, metalMat, shelterX + sx, 0.24, shelterZ, 0.03, 0.28, 0.03);
        }
      }
      const planterX = b.w * 0.28, planterZ = b.d / 2 + 0.76;
      if (areaClear(b, b.x + planterX, b.z + planterZ, 0.28, 0.28, 0.35, 0.15)) {
        addPlanter(parent, planterX, planterZ);
      }
      const hydX = b.w / 2 + 0.45, hydZ = b.d / 2 + 0.5;
      if (areaClear(b, b.x + hydX, b.z + hydZ, 0.16, 0.16, 0.35, 0.15)) {
        addCyl(parent, rustMat, 0.055, 0.075, 0.22, hydX, 0.13, hydZ);
        addBox(parent, rustMat, hydX, 0.22, hydZ, 0.18, 0.035, 0.035);
      }
      const carA = [-b.w / 2 - 0.9, b.d / 2 + 0.92];
      if (areaClear(b, b.x + carA[0], b.z + carA[1], 0.28, 0.4, 0.35, 0.15)) {
        addCar(parent, carA[0], carA[1], 0, carMats[Math.floor(rng() * carMats.length)]);
      }
      const carB = [b.w / 2 + 0.9, -b.d / 2 - 0.92];
      if (rng() > 0.5 && areaClear(b, b.x + carB[0], b.z + carB[1], 0.28, 0.4, 0.35, 0.15)) {
        addCar(parent, carB[0], carB[1], Math.PI, carMats[Math.floor(rng() * carMats.length)]);
      }
      if (!addParkingLot(parent, b, rng, -1)) addParkingLot(parent, b, rng, 1);
    };

    const flushProps = () => {
      const unitCyl = new THREE.CylinderGeometry(1, 1, 1, 10);
      const place = (mesh, list, isCyl) => {
        list.forEach((s, i) => {
          pv.set(s.x, s.y, s.z);
          eul.set(0, isCyl ? 0 : s.ry, 0);
          q.setFromEuler(eul);
          if (isCyl) sv.set(s.r, s.h, s.r);
          else sv.set(s.sx, s.sy, s.sz);
          m4.compose(pv, q, sv);
          mesh.setMatrixAt(i, m4);
        });
        mesh.instanceMatrix.needsUpdate = true;
        mesh.frustumCulled = false;
        bGroup.add(mesh);
      };
      for (const [mat, list] of propBoxBatches) {
        const mesh = new THREE.InstancedMesh(unitBox, mat, list.length);
        mesh.castShadow = !mat.transparent && !(mat.emissive && mat.emissiveIntensity > 0);
        mesh.receiveShadow = true;
        place(mesh, list, false);
      }
      for (const [mat, list] of propCylBatches) {
        const mesh = new THREE.InstancedMesh(unitCyl, mat, list.length);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        place(mesh, list, true);
      }
    };

    const rngBuilding = mulberry32(hashString("nexus-" + mapId + "-building"));
    for (const [bi, b] of cache.buildings.entries()) {
      const gh = heightAt(b.x, b.z);
      const p = styleFor(b.type);
      const g = new THREE.Group();
      g.position.set(b.x, gh, b.z);
      bGroup.add(g);
      const lift = (bi % 6) * 0.0012;

      // soft contact shadow so the structure is seated in the terrain
      const aoSize = Math.max(b.w, b.d) * 2.15;
      const ao = addPart(g, new THREE.PlaneGeometry(aoSize, aoSize), aoMat, 0, 0.02, 0);
      ao.rotation.x = -Math.PI / 2;

      addPart(g, wallBox(b.w + 0.34, 0.16, b.d + 0.34, 1.6), concreteMat, 0, 0.08, 0);

      if (b.type === "tower") {
        addPart(g, new THREE.CylinderGeometry(0.44, 0.64, b.h, 16), walls.tower, 0, b.h / 2 + 0.15, 0);
        for (const yy of [b.h * 0.28, b.h * 0.62]) {
          const band = addPart(g, new THREE.TorusGeometry(0.55 - yy * 0.06, 0.032, 5, 20), metalMat, 0, yy + 0.15, 0);
          band.rotation.x = Math.PI / 2;
        }
        addPart(g, new THREE.BoxGeometry(0.26, 0.42, 0.06), darkMat, 0, 0.32, 0.6);
        addPart(g, new THREE.BoxGeometry(0.1, 0.05, 0.05), glowFor(0xffd9a0), 0, 0.62, 0.63);
        addPart(g, new THREE.CylinderGeometry(0.95, 0.95, 0.16, 16), metalMat, 0, b.h + 0.23, 0);
        const rail = addPart(g, new THREE.TorusGeometry(0.99, 0.018, 5, 26), metalMat, 0, b.h + 0.6, 0);
        rail.rotation.x = Math.PI / 2;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * TAU;
          addPart(g, new THREE.BoxGeometry(0.025, 0.36, 0.025), metalMat,
            Math.cos(a) * 0.99, b.h + 0.42, Math.sin(a) * 0.99);
        }
        addPart(g, new THREE.CylinderGeometry(0.82, 0.82, 0.34, 14, 1, true), glassMat, 0, b.h + 0.48, 0);
        const cap = addPart(g, new THREE.CylinderGeometry(0.92, 0.92, 0.07, 14), darkMat, 0, b.h + 0.69, 0);
        cap.castShadow = true;
        addPart(g, new THREE.CylinderGeometry(0.03, 0.06, 0.85, 6), metalMat, 0, b.h + 1.15, 0);
        addPart(g, new THREE.SphereGeometry(0.12, 10, 8), glowFor(p.win), 0, b.h + 1.62, 0);
        const dish = addPart(g, new THREE.SphereGeometry(0.26, 12, 8, 0, TAU, 0, Math.PI / 2.6), metalMat,
          0.34, b.h + 1.02, 0.3);
        dish.rotation.set(-0.8, 0.5, 0.2);
        addPart(g, new THREE.CylinderGeometry(0.018, 0.024, 0.52, 5), metalMat, -0.42, b.h + 0.94, -0.22);
      } else if (b.type === "tank") {
        const r = Math.min(b.w, b.d) / 2;
        addPart(g, new THREE.CylinderGeometry(r, r, b.h, 22), walls.tank, 0, b.h / 2 + 0.15, 0);
        addPart(g, new THREE.SphereGeometry(r, 22, 12, 0, TAU, 0, Math.PI / 2), metalMat, 0, b.h + 0.15, 0);
        for (const yy of [b.h * 0.32, b.h * 0.74]) {
          const band = addPart(g, new THREE.TorusGeometry(r + 0.012, 0.045, 5, 26), metalMat, 0, yy + 0.15, 0);
          band.rotation.x = Math.PI / 2;
        }
        const walk = addPart(g, new THREE.TorusGeometry(r + 0.09, 0.018, 4, 30), metalMat, 0, b.h * 0.74 + 0.15, 0);
        walk.rotation.x = Math.PI / 2;
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * TAU;
          addPart(g, new THREE.BoxGeometry(0.02, 0.24, 0.02), metalMat,
            Math.cos(a) * (r + 0.09), b.h * 0.74 + 0.27, Math.sin(a) * (r + 0.09));
        }
        for (let k = 0; k < 6; k++) {
          addPart(g, new THREE.BoxGeometry(0.34, 0.03, 0.03), metalMat, 0, 0.42 + k * b.h * 0.13, r + 0.06);
        }
        addPart(g, new THREE.CylinderGeometry(0.05, 0.05, b.h * 0.7, 8), metalMat, r + 0.06, b.h * 0.35, 0);
        addPart(g, new THREE.CylinderGeometry(0.08, 0.08, 0.12, 10), darkMat, 0, b.h + r + 0.2, 0);
      } else if (b.type === "bridge") {
        addPart(g, wallBox(b.w, 0.26, b.d, 1.4), walls.bridge, 0, b.h + 0.15, 0);
        addPart(g, new THREE.BoxGeometry(b.w - 0.1, 0.03, b.d - 0.1),
          std({ map: T.tex.asphalt, roughness: 0.95 }), 0, b.h + 0.3, 0);
        for (const zz of [-b.d / 2 + 0.09, b.d / 2 - 0.09]) {
          addPart(g, new THREE.BoxGeometry(b.w, 0.2, 0.07), concreteMat, 0, b.h + 0.47, zz);
          addPart(g, new THREE.BoxGeometry(b.w - 0.25, 0.025, 0.025), metalMat, 0, b.h + 0.98, zz);
          for (let k = 0; k < 5; k++) {
            addPart(g, new THREE.BoxGeometry(0.025, 0.4, 0.025), metalMat,
              -b.w / 2 + 0.4 + k * (b.w - 0.8) / 4, b.h + 0.72, zz);
          }
        }
        for (const xx of [-b.w / 2 + 0.3, b.w / 2 - 0.3]) {
          addPart(g, new THREE.BoxGeometry(0.34, b.h, 0.34), concreteMat, xx, b.h / 2, 0);
        }
        for (const xx of [-b.w / 2 + 0.2, b.w / 2 - 0.2]) {
          addPart(g, new THREE.CylinderGeometry(0.03, 0.04, 0.7, 6), metalMat, xx, b.h + 0.65, 0);
          addPart(g, new THREE.SphereGeometry(0.06, 8, 6), glowFor(0xffd9a0), xx, b.h + 1.02, 0);
        }
      } else if (b.type === "warehouse") {
        addPart(g, wallBox(b.w, b.h, b.d, 1.2), warehouseMat, 0, b.h / 2 + 0.15, 0);
        addPart(g, wallBox(b.w + 0.05, 0.55, b.d + 0.05, 1.2), warehouseBaseMat, 0, 0.42, 0);
        addPart(g, new THREE.BoxGeometry(b.w + 0.2, 0.14, b.d + 0.2), metalMat, 0, b.h + 0.17, 0);
        for (const [px, pz, pw, pd] of [
          [0, b.d / 2 + 0.08, b.w + 0.2, 0.1], [0, -b.d / 2 - 0.08, b.w + 0.2, 0.1],
          [b.w / 2 + 0.08, 0, 0.1, b.d + 0.2], [-b.w / 2 - 0.08, 0, 0.1, b.d + 0.2]
        ]) {
          addPart(g, new THREE.BoxGeometry(pw, 0.26, pd), concreteMat, px, b.h + 0.33, pz);
        }
        // roller door with ribs, hazard trim and dock bumpers
        addPart(g, new THREE.BoxGeometry(b.w * 0.4, b.h * 0.62, 0.05), darkMat, 0, b.h * 0.31, b.d / 2 + 0.03);
        for (let k = 0; k < 6; k++) {
          addPart(g, new THREE.BoxGeometry(b.w * 0.38, 0.02, 0.02), metalMat, 0, b.h * 0.06 + k * b.h * 0.1, b.d / 2 + 0.06);
        }
        addPart(g, new THREE.BoxGeometry(b.w * 0.46, 0.06, 0.08), glowFor(0xfbbf24), 0, b.h * 0.64, b.d / 2 + 0.05);
        for (const sx of [-b.w * 0.21, b.w * 0.21]) {
          addPart(g, new THREE.BoxGeometry(0.09, 0.18, 0.1), darkMat, sx, 0.26, b.d / 2 + 0.07);
        }
        for (const sx of [-b.w * 0.34, b.w * 0.34]) {
          addPart(g, new THREE.BoxGeometry(0.14, 0.09, 0.1), darkMat, sx, b.h * 0.72, b.d / 2 + 0.07);
          addPart(g, new THREE.BoxGeometry(0.1, 0.035, 0.03), glowFor(0xffd9a0), sx, b.h * 0.705, b.d / 2 + 0.12);
        }
        // loading canopy over the roller door
        addPart(g, new THREE.BoxGeometry(b.w * 0.52, 0.05, 0.46), metalMat, 0, b.h * 0.7, b.d / 2 + 0.27);
        for (const sx of [-b.w * 0.24, b.w * 0.24]) {
          addPart(g, new THREE.BoxGeometry(0.035, b.h * 0.68, 0.035), metalMat, sx, b.h * 0.36, b.d / 2 + 0.47);
        }
        // personnel door and lamp on the yard side
        addPart(g, new THREE.BoxGeometry(0.04, 0.56, 0.34), darkMat, b.w / 2 + 0.03, 0.43, b.d * 0.06);
        addPart(g, new THREE.BoxGeometry(0.03, 0.06, 0.1), glowFor(0xffd9a0), b.w / 2 + 0.06, 0.72, b.d * 0.06);
        addWarehouseRoof(g, b);
        addIndustrialYard(g, b, rngBuilding, lift);
        collectWindows(b, gh, { floors: 1, spacing: 1.4, maxW: 0.5, maxH: 0.22, litRatio: 0.22 });
      } else if (b.type === "apartment") {
        addPart(g, wallBox(b.w, b.h, b.d, 1.25), apartmentMat, 0, b.h / 2 + 0.15, 0);
        addPart(g, new THREE.BoxGeometry(b.w + 0.2, 0.14, b.d + 0.2), concreteMat, 0, b.h + 0.17, 0);
        for (const [px, pz, pw, pd] of [
          [0, b.d / 2 + 0.08, b.w + 0.2, 0.1], [0, -b.d / 2 - 0.08, b.w + 0.2, 0.1],
          [b.w / 2 + 0.08, 0, 0.1, b.d + 0.2], [-b.w / 2 - 0.08, 0, 0.1, b.d + 0.2]
        ]) {
          addPart(g, new THREE.BoxGeometry(pw, 0.3, pd), concreteMat, px, b.h + 0.36, pz);
        }
        // balconies with railing on the street facade
        for (let f = 0; f < 2; f++) {
          const by = 0.3 + ((b.h - 0.2) / 3) * (f + 0.62) - 0.2;
          addPart(g, new THREE.BoxGeometry(b.w * 0.44, 0.06, 0.32), concreteMat, 0, by, b.d / 2 + 0.14);
          addPart(g, new THREE.BoxGeometry(b.w * 0.44, 0.22, 0.03), metalMat, 0, by + 0.15, b.d / 2 + 0.29);
          for (const sx of [-b.w * 0.2, b.w * 0.2]) {
            addPart(g, new THREE.BoxGeometry(0.03, 0.22, 0.3), metalMat, sx, by + 0.15, b.d / 2 + 0.14);
          }
        }
        addPart(g, new THREE.BoxGeometry(0.9, 0.06, 0.5), metalMat, 0, b.h * 0.22, b.d / 2 + 0.3);
        addPart(g, new THREE.BoxGeometry(0.9, 0.1, 0.18), concreteMat, 0, 0.05, b.d / 2 + 0.5);
        // rooftop water tank, antenna and stair bulkhead
        addApartmentRoof(g, b);
        addUrbanFrontage(g, b, rngBuilding, lift);
        collectWindows(b, gh, { floors: 3, spacing: 0.92, maxW: 0.44, maxH: 0.26, litRatio: 0.42 });
      } else if (b.type === "plant") {
        addPart(g, wallBox(b.w, b.h, b.d, 1.25), walls.plant, 0, b.h / 2 + 0.15, 0);
        addPart(g, new THREE.BoxGeometry(b.w + 0.2, 0.16, b.d + 0.2), metalMat, 0, b.h + 0.23, 0);
        // external pipe run with valves and risers
        const pipeY = b.h * 0.36;
        const pipe = addPart(g, new THREE.CylinderGeometry(0.07, 0.07, b.w * 0.78, 10), metalMat, 0, pipeY, b.d / 2 + 0.17);
        pipe.rotation.z = Math.PI / 2;
        for (const sx of [-b.w * 0.3, -b.w * 0.08]) {
          const valve = addPart(g, new THREE.TorusGeometry(0.1, 0.022, 4, 14), metalMat, sx, pipeY, b.d / 2 + 0.17);
          valve.rotation.y = Math.PI / 2;
        }
        for (const sx of [-b.w * 0.4, b.w * 0.4]) {
          addPart(g, new THREE.CylinderGeometry(0.04, 0.04, b.h * 0.5, 8), metalMat, sx, b.h * 0.25, b.d / 2 + 0.12);
        }
        // rooftop chillers, vent stacks and a flue with warning band
        for (let k = 0; k < 3; k++) {
          const vx = -b.w / 2 + 0.55 + k * (b.w - 1.1) / 2;
          addPart(g, new THREE.CylinderGeometry(0.17, 0.21, 0.36, 10), metalMat, vx, b.h + 0.49, -b.d / 4);
          addPart(g, new THREE.CylinderGeometry(0.21, 0.21, 0.05, 10), darkMat, vx, b.h + 0.69, -b.d / 4);
        }
        addPart(g, new THREE.BoxGeometry(b.w * 0.34, 0.26, b.d * 0.3), metalMat, b.w * 0.16, b.h + 0.35, b.d * 0.2);
        addPart(g, new THREE.CylinderGeometry(0.16, 0.2, 1.5, 12), walls.tank, -b.w * 0.32, b.h + 0.9, -b.d * 0.28);
        addPart(g, new THREE.CylinderGeometry(0.17, 0.17, 0.1, 12), glowFor(0xfb7185), -b.w * 0.32, b.h + 1.6, -b.d * 0.28);
        addPart(g, new THREE.CylinderGeometry(0.09, 0.09, 1.3, 8), metalMat, -b.w * 0.3, b.h + 0.85, -b.d * 0.28);
        collectWindows(b, gh, { floors: 2, spacing: 1.1, maxW: 0.44, maxH: 0.24, litRatio: 0.42 });
      } else {
        const wallMat = b.type === "cabin" ? walls.cabin : walls.house;
        addPart(g, wallBox(b.w, b.h, b.d, b.type === "cabin" ? 0.7 : 1.15), wallMat, 0, b.h / 2 + 0.15, 0);
        const roofH = Math.min(0.62, b.w * 0.26);
        const half = b.w / 2 + 0.14;
        const slope = Math.hypot(half, roofH);
        const angle = Math.atan2(roofH, half);
        for (const sign of [-1, 1]) {
          const panel = addPart(g, new THREE.BoxGeometry(slope, 0.11, b.d + 0.34), roofMat,
            sign * half / 2, b.h + 0.15 + roofH / 2, 0);
          panel.rotation.z = -sign * angle;
        }
        addPart(g, new THREE.BoxGeometry(0.13, 0.13, b.d + 0.38), metalMat, 0, b.h + 0.15 + roofH, 0);
        // eaves gutters and downspouts
        for (const sign of [-1, 1]) {
          const gutter = addPart(g, new THREE.CylinderGeometry(0.032, 0.032, b.d + 0.4, 6), metalMat,
            sign * (half + 0.02), b.h + 0.16, 0);
          gutter.rotation.x = Math.PI / 2;
        }
        for (const sx of [-half + 0.06, half - 0.06]) {
          addPart(g, new THREE.CylinderGeometry(0.026, 0.026, b.h + 0.14, 6), metalMat,
            sx, (b.h + 0.14) / 2, b.d / 2 + 0.16);
        }
        // door, porch canopy and lamp
        addPart(g, new THREE.BoxGeometry(0.32, 0.5, 0.05), darkMat, 0, b.h * 0.28, b.d / 2 + 0.045);
        addPart(g, new THREE.SphereGeometry(0.032, 6, 5), glowFor(p.win), 0.12, b.h * 0.28, b.d / 2 + 0.08);
        addPart(g, new THREE.BoxGeometry(0.8, 0.06, 0.5), roofMat, 0, b.h * 0.42, b.d / 2 + 0.28);
        addPart(g, new THREE.BoxGeometry(0.8, 0.1, 0.22), concreteMat, 0, 0.05, b.d / 2 + 0.34);
        for (const sx of [-0.32, 0.32]) {
          addPart(g, new THREE.CylinderGeometry(0.028, 0.028, b.h * 0.36, 6), metalMat,
            sx, b.h * 0.2, b.d / 2 + 0.46);
        }
        if (b.type === "house") {
          addPart(g, new THREE.BoxGeometry(0.22, 0.5, 0.22), brickMat, b.w * 0.26, b.h + roofH * 0.9, -b.d * 0.2);
          addPart(g, new THREE.BoxGeometry(0.3, 0.06, 0.3), darkMat, b.w * 0.26, b.h + roofH * 0.9 + 0.28, -b.d * 0.2);
        }
        collectWindows(b, gh, { floors: 1, spacing: 0.78, maxW: 0.32, maxH: 0.22, litRatio: 0.28 });
      }

      const ring = addPart(g, new THREE.RingGeometry(Math.max(b.w, b.d) * 0.62, Math.max(b.w, b.d) * 0.68, 20),
        new THREE.MeshBasicMaterial({ color: p.win, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }),
        0, 0.02, 0);
      ring.rotation.x = -Math.PI / 2;
    }
    flushProps();

    // one instanced pass for every window on every building
    if (facadeSpecs.length) {
      const frames = new THREE.InstancedMesh(unitBox, frameMat, facadeSpecs.length);
      const panes = new THREE.InstancedMesh(unitBox, winPaneMat, facadeSpecs.length);
      const litSpecs = facadeSpecs.filter((s) => s.lit);
      let glows = null;
      if (litSpecs.length) glows = new THREE.InstancedMesh(unitBox, litWinMat, litSpecs.length);
      facadeSpecs.forEach((s, i) => {
        eul.set(0, s.ry, 0);
        q.setFromEuler(eul);
        const nx = Math.sin(s.ry), nz = Math.cos(s.ry);
        pv.set(s.x, s.y, s.z);
        sv.set(s.w + 0.075, s.h + 0.075, 0.07);
        m4.compose(pv, q, sv);
        frames.setMatrixAt(i, m4);
        pv.set(s.x + nx * 0.022, s.y, s.z + nz * 0.022);
        sv.set(s.w, s.h, 0.045);
        m4.compose(pv, q, sv);
        panes.setMatrixAt(i, m4);
      });
      frames.instanceMatrix.needsUpdate = true;
      panes.instanceMatrix.needsUpdate = true;
      frames.frustumCulled = false;
      panes.frustumCulled = false;
      bGroup.add(frames, panes);
      if (glows) {
        litSpecs.forEach((s, i) => {
          eul.set(0, s.ry, 0);
          q.setFromEuler(eul);
          const nx = Math.sin(s.ry), nz = Math.cos(s.ry);
          pv.set(s.x + nx * 0.048, s.y, s.z + nz * 0.048);
          sv.set(s.w * 0.86, s.h * 0.82, 0.02);
          m4.compose(pv, q, sv);
          glows.setMatrixAt(i, m4);
          cc.setHex(s.warm ? 0xffcf8a : 0xc7ecff);
          glows.setColorAt(i, cc);
        });
        glows.instanceMatrix.needsUpdate = true;
        if (glows.instanceColor) glows.instanceColor.needsUpdate = true;
        glows.frustumCulled = false;
        bGroup.add(glows);
      }
    }

    // --- roads: textured asphalt ribbons with soft shoulders and worn centre line ---
    const roadGroup = new THREE.Group();
    env.add(roadGroup);
    const roadMat = std({ map: T.tex.asphalt, color: 0x8e989e, roughness: 0.94, side: THREE.DoubleSide });
    for (const road of cache.roads) {
      const sampled = [];
      for (let s = 0; s < road.length - 1; s++) {
        const a = road[s], b = road[s + 1];
        const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const steps = Math.max(1, Math.ceil(dist / 0.8));
        for (let k2 = 0; k2 <= steps; k2++) {
          const f = k2 / steps;
          sampled.push({ x: lerp(a[0], b[0], f), z: lerp(a[1], b[1], f) });
        }
      }
      if (sampled.length < 2) continue;
      const verts = [], uvs = [], idx = [], edges = [], dashes = [];
      const half = 0.29;
      let travelled = 0;
      for (let i = 0; i < sampled.length; i++) {
        const prev = sampled[Math.max(0, i - 1)], next = sampled[Math.min(sampled.length - 1, i + 1)];
        if (i > 0) travelled += Math.hypot(sampled[i].x - prev.x, sampled[i].z - prev.z);
        let tx = next.x - prev.x, tz = next.z - prev.z;
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl; tz /= tl;
        const nx = -tz, nz = tx;
        const p = sampled[i];
        const lx = p.x + nx * half, lz = p.z + nz * half;
        const rx = p.x - nx * half, rz = p.z - nz * half;
        verts.push(lx, heightAt(lx, lz) + 0.06, lz, rx, heightAt(rx, rz) + 0.06, rz);
        uvs.push(travelled / 2.4, 0, travelled / 2.4, 1);
        if (i > 0) {
          const a = (i - 1) * 2, b = i * 2;
          idx.push(a, a + 1, b, a + 1, b + 1, b);
        }
        edges.push(lx, heightAt(lx, lz) + 0.075, lz, rx, heightAt(rx, rz) + 0.075, rz);
        if (i > 0 && i % 3 !== 0) {
          dashes.push(p.x, heightAt(p.x, p.z) + 0.085, p.z,
            next.x, heightAt(next.x, next.z) + 0.085, next.z);
        }
      }
      const rg = new THREE.BufferGeometry();
      rg.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
      rg.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
      rg.setIndex(idx);
      rg.computeVertexNormals();
      const ribbon = new THREE.Mesh(rg, roadMat);
      ribbon.receiveShadow = true;
      roadGroup.add(ribbon);
      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute("position", new THREE.Float32BufferAttribute(edges, 3));
      roadGroup.add(new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({
        color: 0x9a9c96, transparent: true, opacity: 0.3, depthWrite: false
      })));
      if (dashes.length) {
        const dg = new THREE.BufferGeometry();
        dg.setAttribute("position", new THREE.Float32BufferAttribute(dashes, 3));
        roadGroup.add(new THREE.LineSegments(dg, new THREE.LineBasicMaterial({
          color: 0xd8cfae, transparent: true, opacity: 0.5, depthWrite: false
        })));
      }
    }
    // --- grid overlay ---
    const gridGroup = new THREE.Group();
    env.add(gridGroup);
    {
      const pts = [];
      const span = WORLD.halfExtent, stepG = (span * 2) / 12, detail = 1.5 * WORLD.scale;
      for (let v = -span; v <= span + 0.001; v += stepG) {
        for (let z = -span; z < span - 0.001; z += detail) pts.push(v, heightAt(v, z) + 0.04, z, v, heightAt(v, z + detail) + 0.04, z + detail);
        for (let x = -span; x < span - 0.001; x += detail) pts.push(x, heightAt(x, v) + 0.04, v, x + detail, heightAt(x + detail, v) + 0.04, v);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      const lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x58a0be, transparent: true, opacity: 0.12 }));
      gridGroup.add(lines);
      for (const radius of [6, 12, 18].map((r) => r * WORLD.scale)) {
        const rp = [];
        for (let i = 0; i <= 72; i++) {
          const a = (i / 72) * TAU;
          const px = Math.cos(a) * radius, pz = Math.sin(a) * radius;
          rp.push(px, heightAt(px, pz) + 0.04, pz);
        }
        const rg = new THREE.BufferGeometry();
        rg.setAttribute("position", new THREE.Float32BufferAttribute(rp, 3));
        gridGroup.add(new THREE.Line(rg, new THREE.LineBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.14 })));
      }
    }
    // Ground operator posts are added as fixed installations below, separate
    // from the airborne fleet and its distinct post-to-drone link type.
    // --- feature truth + markers ---
    const featureGroup = new THREE.Group();
    env.add(featureGroup);
    const featureViews = [];
    T.glowTex = T.glowTex || makeGlowTexture();
    for (const f of state.features) {
      const type = FEATURE_TYPES[f.type] || FEATURE_TYPES.hotspot;
      const hex = parseInt(type.color.slice(1), 16);
      const gh0 = Math.max(heightAt(f.x, f.z), wl * 0.9);
      const truth = new THREE.Group();
      truth.position.set(f.x, gh0 + 0.05, f.z);
      // truth body by type
      if (f.type === "fire" || f.type === "hotspot") {
        const disc = new THREE.Mesh(new THREE.CircleGeometry(Math.max(0.8, f.r * 0.7), 28), new THREE.MeshBasicMaterial({ color: 0xff5a3c, transparent: true, opacity: 0.45, depthWrite: false }));
        disc.rotation.x = -Math.PI / 2;
        disc.position.y = 0.06;
        truth.add(disc);
        const COUNT = 70;
        const posArr = new Float32Array(COUNT * 3);
        const colArr = new Float32Array(COUNT * 3);
        const parts = [];
        for (let i = 0; i < COUNT; i++) parts.push({ a: Math.random() * TAU, r0: Math.random(), o: i / COUNT });
        const pg = new THREE.BufferGeometry();
        pg.setAttribute("position", new THREE.BufferAttribute(posArr, 3));
        pg.setAttribute("color", new THREE.BufferAttribute(colArr, 3));
        const points = new THREE.Points(pg, new THREE.PointsMaterial({ size: 0.35, map: T.glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
        points.frustumCulled = false;
        truth.add(points);
        truth.userData.fire = { points, posArr, colArr, parts, COUNT };
      } else if (f.type === "survivor") {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.1, 8), new THREE.MeshLambertMaterial({ color: 0x34d399, emissive: 0x0d5c3f }));
        cone.position.y = 0.55;
        truth.add(cone);
        const ringM = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.5, 28), new THREE.MeshBasicMaterial({ color: 0x34d399, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }));
        ringM.rotation.x = -Math.PI / 2;
        ringM.position.y = 0.08;
        truth.add(ringM);
        truth.userData.ring = ringM;
      } else if (f.type === "vehicle") {
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.4, 0.55), new THREE.MeshLambertMaterial({ color: 0x2b6ea8 }));
        box.position.y = 0.2;
        truth.add(box);
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.glowTex, color: 0x38bdf8, transparent: true, opacity: 0.7, depthWrite: false }));
        glow.scale.set(2.2, 2.2, 1);
        glow.position.y = 0.5;
        truth.add(glow);
      } else if (f.type === "flood") {
        const disc = new THREE.Mesh(new THREE.CircleGeometry(Math.max(1.2, f.r), 32), new THREE.MeshBasicMaterial({ color: 0x3a86d8, transparent: true, opacity: 0.5, depthWrite: false }));
        disc.rotation.x = -Math.PI / 2;
        disc.position.y = 0.1;
        truth.add(disc);
      } else if (f.type === "structure") {
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.7, 0.8), new THREE.MeshLambertMaterial({ color: 0x8b7ab8 }));
        box.position.y = 0.35;
        truth.add(box);
      } else if (f.type === "smoke") {
        const s = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.5, f.r * 0.4), 12, 10), new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.35, depthWrite: false }));
        s.position.y = 0.8;
        truth.add(s);
      } else {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.9, 6), new THREE.MeshLambertMaterial({ color: hex }));
        cone.position.y = 0.45;
        truth.add(cone);
      }
      featureGroup.add(truth);
      // marker
      const marker = new THREE.Group();
      marker.position.set(f.x, gh0 + 0.07, f.z);
      const ringMat = new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false });
      const ring = new THREE.Mesh(new THREE.RingGeometry(Math.max(0.4, f.r * 0.85), Math.max(0.5, f.r * 1.0), 36), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.02;
      marker.add(ring);
      const beamMat = new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.35, depthWrite: false });
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 5, 6), beamMat);
      beam.position.y = 2.5;
      marker.add(beam);
      const diaMat = new THREE.MeshBasicMaterial({ color: hex, wireframe: true, transparent: true, opacity: 0.95 });
      const dia = new THREE.Mesh(new THREE.OctahedronGeometry(0.5), diaMat);
      dia.position.y = 5.0;
      marker.add(dia);
      const label = makeLabelSprite();
      label.sprite.position.y = 5.9;
      marker.add(label.sprite);
      featureGroup.add(marker);
      // Fire features cast a warm flickering point light onto the ground and
      // nearby hulls, so live fires glow against the dusk palette.
      let fireLight = null;
      if (f.type === "fire" || f.type === "hotspot") {
        fireLight = new THREE.PointLight(0xff7a33, 0, 24, 2);
        fireLight.position.set(f.x, gh0 + 1.7, f.z);
        env.add(fireLight);
      }
      featureViews.push({ f, truth, marker, ringMat, ring, beamMat, diaMat, dia, label, hex, type, light: fireLight });
    }
    // --- aircraft: the sensor fleet (commanders are ground outposts now) ---
    const droneViews = [];
    const coordViews = [];
    const droneGroup = new THREE.Group();
    const scanGroup = new THREE.Group();
    env.add(droneGroup, scanGroup);
    const hitList = [];
    const carbonMat = std({ map: T.tex.metal, color: 0x27323a, roughness: 0.58, metalness: 0.45 });
    const motorMat = std({ map: T.tex.metal, color: 0x8397a4, roughness: 0.45, metalness: 0.6 });
    const bladeMat = std({ color: 0x1b2329, roughness: 0.7, metalness: 0.2, side: THREE.DoubleSide });
    const canopyMat = new THREE.MeshPhongMaterial({
      color: 0x16232d, specular: 0xffffff, shininess: 120,
      envMap: T.envCube, reflectivity: 0.85, transparent: true, opacity: 0.92
    });
    const lensMat = new THREE.MeshPhongMaterial({
      color: 0x08121c, specular: 0xbfe4ff, shininess: 150, envMap: T.envCube, reflectivity: 0.9
    });
    const blurMat = new THREE.MeshBasicMaterial({
      map: T.tex.rotor, transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false
    });
    const skidMat = std({ map: T.tex.metal, color: 0x556670, roughness: 0.6, metalness: 0.5 });

    // v6.24: the visible airframe is the bundled GLB model (attachDroneModel).
    // makeAirframe only builds the shared rig (selection ring, accent halo,
    // pick sphere) and keeps a procedural fallback for browsers where the
    // loader or WebGL model fetch is unavailable.
    function makeAirframe(scale, armCount, accent, heavy) {
      const grp = new THREE.Group();
      const bodyMat = std({
        color: 0xa9bcc8, roughness: 0.36, metalness: 0.55,
        emissive: 0x0a3b4a, emissiveIntensity: 0.32
      });
      const statusMat = new THREE.MeshBasicMaterial({ color: accent, toneMapped: false });
      const strobeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: T.glowTex, color: accent, transparent: true, opacity: 0.45, depthWrite: false,
        blending: THREE.AdditiveBlending
      }));
      glow.scale.set(heavy ? 1.4 : 1.2, heavy ? 1.4 : 1.2, 1);
      grp.add(glow);
      const ring = new THREE.Mesh(new THREE.RingGeometry(heavy ? 0.86 : 0.8, heavy ? 0.97 : 0.92, 48),
        new THREE.MeshBasicMaterial({ color: 0x67e8f9, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.3;
      grp.add(ring);
      const hit = new THREE.Mesh(new THREE.SphereGeometry(heavy ? 1.45 : 1.2, 8, 6),
        new THREE.MeshBasicMaterial({ visible: false }));
      hit.userData.pickable = true;
      grp.add(hit);
      grp.scale.setScalar(scale);
      grp.rotation.order = "YXZ";
      return { grp, bodyMat, statusMat, glow, ring, hit, rotors: [], blurs: [], strobeMat, model: null, navGlows: null };
    }

    function makeFallbackAirframe(scale, armCount, accent, heavy) {
      const grp = new THREE.Group();
      const bodyMat = std({
        color: heavy ? 0x9aabb5 : 0xb8c9d2, roughness: 0.42, metalness: 0.35,
        emissive: 0x0a4a5a, emissiveIntensity: heavy ? 0.32 : 0.55
      });
      const statusMat = new THREE.MeshBasicMaterial({ color: accent });
      // Static detail is baked into one mesh per material, so a fully detailed
      // airframe still costs about a dozen draw calls instead of sixty.
      const carbonParts = [], metalParts = [], skidParts = [], statusParts = [];
      const pose = (arr, geo, pos, rot, scl) => {
        const m = new THREE.Matrix4();
        m.compose(
          new THREE.Vector3(pos[0], pos[1] || 0, pos[2] || 0),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(
            rot ? rot[0] || 0 : 0, rot ? rot[1] || 0 : 0, rot ? rot[2] || 0 : 0
          )),
          new THREE.Vector3(scl ? scl[0] : 1, scl ? scl[1] : 1, scl ? scl[2] : 1)
        );
        arr.push({ geo, matrix: m });
      };
      const bake = (arr, mat, cast) => {
        const mesh = new THREE.Mesh(mergeGeometryParts(arr), mat);
        mesh.castShadow = !!cast;
        mesh.receiveShadow = true;
        grp.add(mesh);
        return mesh;
      };
      const paint = (geo, rgb) => {
        const count = geo.attributes.position.count;
        const col = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
          col[i * 3] = rgb[0]; col[i * 3 + 1] = rgb[1]; col[i * 3 + 2] = rgb[2];
        }
        geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
        return geo;
      };

      const shell = new THREE.Mesh(new THREE.SphereGeometry(heavy ? 0.4 : 0.34, heavy ? 22 : 18, heavy ? 16 : 14), bodyMat);
      shell.scale.set(heavy ? 1.14 : 1.12, heavy ? 0.42 : 0.46, heavy ? 1.1 : 0.92);
      shell.castShadow = true;
      grp.add(shell);
      // moulded hull seam so the body reads as an assembled airframe
      pose(carbonParts, new THREE.TorusGeometry(heavy ? 0.4 : 0.34, 0.011, 4, 30),
        [0, -0.012, 0], [Math.PI / 2, 0, 0], [heavy ? 1.14 : 1.1, heavy ? 0.93 : 0.91, 1]);
      const canopy = new THREE.Mesh(new THREE.SphereGeometry(heavy ? 0.3 : 0.27, 16, 12), canopyMat);
      canopy.scale.set(heavy ? 1.06 : 1.02, heavy ? 0.5 : 0.54, heavy ? 1.02 : 0.86);
      canopy.position.set(0, heavy ? 0.09 : 0.08, heavy ? -0.08 : -0.02);
      grp.add(canopy);
      // gimballed camera: housing, lens, bezel ring and side IR sensor
      const gimbalY = heavy ? -0.21 : -0.16;
      const gimbalZ = heavy ? 0.38 : 0.26;
      pose(carbonParts, new THREE.SphereGeometry(heavy ? 0.17 : 0.115, 12, 10), [0, gimbalY, gimbalZ]);
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(heavy ? 0.11 : 0.072, heavy ? 0.11 : 0.072, heavy ? 0.08 : 0.055, 14), lensMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.set(0, gimbalY, gimbalZ + (heavy ? 0.15 : 0.09));
      grp.add(lens);
      pose(metalParts, new THREE.TorusGeometry(heavy ? 0.108 : 0.07, 0.012, 4, 16),
        [0, gimbalY, gimbalZ + (heavy ? 0.19 : 0.118)]);
      pose(metalParts, new THREE.SphereGeometry(heavy ? 0.042 : 0.03, 8, 6),
        [heavy ? 0.095 : 0.06, gimbalY - 0.03, gimbalZ + (heavy ? 0.11 : 0.07)]);
      pose(carbonParts, new THREE.CylinderGeometry(0.012, 0.018, heavy ? 0.44 : 0.3, 6),
        [0, heavy ? 0.26 : 0.2, heavy ? -0.28 : -0.2], [-0.24, 0, 0]);
      pose(metalParts, new THREE.CylinderGeometry(0.055, 0.055, 0.022, 12), [0, heavy ? 0.28 : 0.235, -0.06]);

      // underslung battery tray with heatsink fins
      pose(carbonParts, new THREE.BoxGeometry(heavy ? 0.46 : 0.32, 0.1, heavy ? 0.52 : 0.38),
        [0, heavy ? -0.19 : -0.15, -0.02]);
      for (let k = 0; k < 3; k++) {
        pose(metalParts, new THREE.BoxGeometry(heavy ? 0.4 : 0.28, 0.02, 0.05),
          [0, heavy ? -0.245 : -0.205, -0.14 + k * 0.1]);
      }
      // landing skids with splayed struts
      const skidX = heavy ? 0.42 : 0.22;
      for (const sx of [-skidX, skidX]) {
        pose(skidParts, new THREE.BoxGeometry(heavy ? 0.07 : 0.045, 0.04, heavy ? 0.82 : 0.56),
          [sx, heavy ? -0.3 : -0.24, 0]);
        for (const sz of heavy ? [-0.26, 0.26] : [-0.17, 0.17]) {
          pose(skidParts, new THREE.BoxGeometry(0.035, heavy ? 0.24 : 0.18, 0.035),
            [sx, heavy ? -0.19 : -0.15, sz], [0, 0, sx > 0 ? 0.2 : -0.2]);
        }
      }
      if (heavy) {
        // larger command quadcopters carry a flat avionics deck and tool pods
        pose(metalParts, new THREE.BoxGeometry(0.56, 0.1, 0.66), [0, 0.19, 0]);
        for (const sx of [-0.46, 0.46]) {
          pose(carbonParts, new THREE.BoxGeometry(0.22, 0.18, 0.48), [sx, -0.04, -0.08]);
          pose(statusParts, new THREE.BoxGeometry(0.04, 0.03, 0.36), [sx + Math.sign(sx) * 0.12, 0.04, -0.08]);
        }
        pose(carbonParts, new THREE.CylinderGeometry(0.008, 0.012, 0.32, 5), [0, 0.29, -0.32]);
      }

      const armReach = heavy ? 0.85 : 0.7;
      const rotors = [], blurs = [];
      for (let k = 0; k < armCount; k++) {
        const angle = (k / armCount) * TAU + (armCount === 4 ? Math.PI / 4 : Math.PI / armCount);
        const ca = Math.cos(angle), sa = Math.sin(angle);
        const at = (len) => [len * ca, -len * sa];
        const sparAt = at(armReach * 0.54);
        pose(carbonParts, new THREE.BoxGeometry(armReach * 0.94, heavy ? 0.075 : 0.055, heavy ? 0.11 : 0.085),
          [sparAt[0], 0, sparAt[1]], [0, angle, 0]);
        const fairAt = at(armReach * 0.15);
        pose(metalParts, new THREE.BoxGeometry(0.16, 0.07, 0.12), [fairAt[0], 0.004, fairAt[1]], [0, angle, 0]);
        const motorAt = at(armReach);
        pose(metalParts, new THREE.CylinderGeometry(heavy ? 0.12 : 0.085, heavy ? 0.13 : 0.095, heavy ? 0.18 : 0.13, 12),
          [motorAt[0], heavy ? 0.06 : 0.045, motorAt[1]]);
        pose(carbonParts, new THREE.TorusGeometry(heavy ? 0.098 : 0.074, 0.011, 4, 14),
          [motorAt[0], heavy ? 0.0 : -0.002, motorAt[1]], [Math.PI / 2, 0, 0]);
        pose(carbonParts, new THREE.CylinderGeometry(0.045, 0.045, 0.05, 10),
          [motorAt[0], heavy ? 0.17 : 0.13, motorAt[1]]);
        // propeller guard ring, like a real inspection airframe
        pose(carbonParts, new THREE.TorusGeometry(heavy ? 0.41 : 0.36, 0.01, 4, 22),
          [motorAt[0], heavy ? 0.2 : 0.16, motorAt[1]], [-Math.PI / 2, 0, 0]);
        pose(statusParts, new THREE.SphereGeometry(heavy ? 0.045 : 0.038, 8, 6),
          [motorAt[0] + (heavy ? 0.13 : 0.12) * ca, 0.02, motorAt[1] - (heavy ? 0.13 : 0.12) * sa]);

        const dir = k % 2 ? -1 : 1;
        const bladeSize = heavy ? 0.78 : 0.68;
        const blade = new THREE.Mesh(mergeGeometryParts([
          { geo: new THREE.BoxGeometry(bladeSize, 0.012, heavy ? 0.07 : 0.06) },
          {
            geo: new THREE.BoxGeometry(bladeSize, 0.012, heavy ? 0.07 : 0.06),
            matrix: new THREE.Matrix4().makeRotationY(Math.PI / 2)
          }
        ]), bladeMat);
        blade.position.set(motorAt[0], heavy ? 0.195 : 0.155, motorAt[1]);
        blade.rotation.set(0.06, angle, 0);
        grp.add(blade);
        rotors.push({ mesh: blade, dir });
        const blur = new THREE.Mesh(new THREE.PlaneGeometry(heavy ? 1.04 : 0.78, heavy ? 1.04 : 0.78), blurMat);
        blur.rotation.set(-Math.PI / 2, 0, angle);
        blur.position.set(motorAt[0], heavy ? 0.21 : 0.17, motorAt[1]);
        grp.add(blur);
        blurs.push({ mesh: blur, dir });
      }

      bake(carbonParts, carbonMat, true);
      bake(metalParts, motorMat, true);
      bake(skidParts, skidMat, false);
      bake(statusParts, statusMat, false);

      // navigation lights: red to port, green to starboard, white tail strobe.
      // The nose is +z, so with +y up port is +x and starboard is -x.
      const navMesh = new THREE.Mesh(mergeGeometryParts([
        {
          geo: paint(new THREE.SphereGeometry(0.027, 6, 5), [1, 0.3, 0.37]),
          matrix: new THREE.Matrix4().makeTranslation(0.3, 0.03, 0.24)
        },
        {
          geo: paint(new THREE.SphereGeometry(0.027, 6, 5), [0.33, 1, 0.65]),
          matrix: new THREE.Matrix4().makeTranslation(-0.3, 0.03, 0.24)
        }
      ]), new THREE.MeshBasicMaterial({ vertexColors: true }));
      grp.add(navMesh);
      const strobeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 5), strobeMat);
      strobe.position.set(0, 0.06, -0.34);
      grp.add(strobe);

      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: T.glowTex, color: accent, transparent: true, opacity: 0.5, depthWrite: false
      }));
      glow.scale.set(heavy ? 1.3 : 1.1, heavy ? 1.3 : 1.1, 1);
      grp.add(glow);
      const ring = new THREE.Mesh(new THREE.RingGeometry(heavy ? 0.75 : 0.62, heavy ? 0.86 : 0.7, 32),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = heavy ? -0.35 : -0.32;
      grp.add(ring);
      const hit = new THREE.Mesh(new THREE.SphereGeometry(heavy ? 1.45 : 1.15, 8, 6),
        new THREE.MeshBasicMaterial({ visible: false }));
      hit.userData.pickable = true;
      grp.add(hit);
      grp.scale.setScalar(scale);
      // yaw then pitch then roll, so the flight model's heading/attitude map
      // straight onto rotation.y/x/z without gimbal-lock surprises
      grp.rotation.order = "YXZ";
      return { grp, bodyMat, statusMat, glow, ring, hit, rotors, blurs, strobeMat };
    }



    // --- sensor sweep: each small drone projects a rotating scan cone to the ground ---
    const scanConeGeo = new THREE.ConeGeometry(1, 1, 24, 1, true);
    scanConeGeo.translate(0, -0.5, 0);
    const scanFootGeo = new THREE.RingGeometry(0.9, 1, 32);
    const scanLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.9, -1, 0)
    ]);
    for (const d of state.drones) {
      const air = makeAirframe(1, 4, 0x22d3ee, false);
      air.hit.userData.droneId = d.id;
      droneGroup.add(air.grp);
      hitList.push(air.hit);
      const cone = new THREE.Mesh(scanConeGeo, new THREE.MeshBasicMaterial({
        color: 0x67e8f9, transparent: true, opacity: 0.055, side: THREE.DoubleSide, depthWrite: false
      }));
      cone.frustumCulled = false;
      const foot = new THREE.Mesh(scanFootGeo, new THREE.MeshBasicMaterial({
        color: 0x67e8f9, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false
      }));
      foot.rotation.x = -Math.PI / 2;
      const sweep = new THREE.Line(scanLineGeo, new THREE.LineBasicMaterial({
        color: 0xa5f3fc, transparent: true, opacity: 0.5, depthWrite: false
      }));
      // rotor downwash: a soft wash of dust kicked off the pad on landing
      const dust = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
        map: T.glowTex, color: 0xcfc0a4, transparent: true, opacity: 0,
        depthWrite: false, blending: THREE.AdditiveBlending
      }));
      dust.rotation.x = -Math.PI / 2;
      dust.visible = false;
      scanGroup.add(cone, foot, sweep, dust);
      droneViews.push({
        d, grp: air.grp, bodyMat: air.bodyMat, statusMat: air.statusMat, glow: air.glow,
        ring: air.ring, hit: air.hit, rotors: air.rotors, blurs: air.blurs, strobeMat: air.strobeMat,
        model: null, navGlows: null,
        cone, foot, sweep, dust, spin: 1, scanPhase: d.idx * 1.3
      });
    }
    // Used only when the GLB cannot load: borrow the old procedural airframe visuals.
    T.attachFallback = () => {
      for (const view of droneViews) {
        if (view.model || view.fallbackOn) continue;
        view.fallbackOn = true;
        const fb = makeFallbackAirframe(1, 4, 0x22d3ee, false);
        for (const child of fb.grp.children.slice()) {
          if (child === fb.hit || child === fb.ring || child === fb.glow) continue;
          view.grp.add(child);
        }
        view.bodyMat = fb.bodyMat;
        view.statusMat = fb.statusMat;
        view.rotors = fb.rotors;
        view.blurs = fb.blurs;
        view.strobeMat = fb.strobeMat;
      }
    };

    // --- coordinator outposts: fixed operator stations at opposite map ends ---
    for (const spec of [
      { id: "MAIN", pos: MAIN_POS, col: 0x22d3ee, css: "#67e8f9", name: "MAIN · START POST" },
      { id: "BKUP", pos: BKUP_POS, col: 0xa78bfa, css: "#c4b5fd", name: "BACKUP · END POST" }
    ]) {
      const g = new THREE.Group();
      g.position.set(spec.pos.x, heightAt(spec.pos.x, spec.pos.z), spec.pos.z);
      env.add(g);

      const pad = new THREE.Mesh(new THREE.CylinderGeometry(2.05, 2.2, 0.18, 24), concreteMat);
      pad.position.y = 0.09;
      pad.receiveShadow = true;
      g.add(pad);
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.55, 1.72, 40),
        new THREE.MeshBasicMaterial({ color: spec.col, transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.19;
      g.add(ring);

      // operator console and the spot a user would stand
      const consoleBody = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.55, 0.62), darkMat);
      consoleBody.position.set(0, 0.48, 0.25);
      consoleBody.castShadow = true;
      g.add(consoleBody);
      const screenMat = std({ color: spec.col, emissive: spec.col, emissiveIntensity: 0.8, roughness: 0.35 });
      const screen = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.48, 0.04), screenMat);
      screen.position.set(0, 0.93, 0.08);
      screen.rotation.x = -0.22;
      g.add(screen);
      const suitMat = std({ color: 0xd2dade, roughness: 0.85 });
      const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.58, 10), suitMat);
      torso.position.set(0, 0.72, -0.58);
      torso.castShadow = true;
      g.add(torso);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 10), suitMat);
      head.position.set(0, 1.13, -0.58);
      g.add(head);
      const chair = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.1, 0.5), darkMat);
      chair.position.set(0, 0.46, -0.6);
      g.add(chair);
      const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.5, 0.08), darkMat);
      chairBack.position.set(0, 0.72, -0.84);
      g.add(chairBack);

      // comms mast with a slowly sweeping dish and a status beacon; it stands
      // just off the deck so the parking ring keeps a clear approach
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.08, 1.8, 8), metalMat);
      mast.position.set(-1.275, 0.9, -2.21);
      mast.castShadow = true;
      g.add(mast);
      const dish = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.16, 14, 1, true), metalMat);
      dish.position.set(-1.275, 1.86, -2.21);
      dish.rotation.x = -0.6;
      g.add(dish);
      const beaconMat = new THREE.MeshBasicMaterial({ color: spec.col });
      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), beaconMat);
      beacon.position.set(-1.275, 1.96, -2.21);
      g.add(beacon);

      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: T.glowTex, color: spec.col, transparent: true, opacity: 0.32, depthWrite: false
      }));
      glow.scale.set(2.6, 2.6, 1);
      glow.position.set(0, 1.1, 0);
      g.add(glow);
      const label = makeLabelSprite();
      setLabelSprite(label, spec.name, spec.css);
      label.sprite.scale.set(6, 1.12, 1);
      label.sprite.position.set(0, 2.6, 0);
      g.add(label.sprite);
      const hit = new THREE.Mesh(new THREE.SphereGeometry(1.9, 10, 8), new THREE.MeshBasicMaterial({ visible: false }));
      hit.position.y = 0.9;
      hit.userData.droneId = spec.id;
      g.add(hit);
      hitList.push(hit);
      coordViews.push({
        id: spec.id, grp: g, glow, ring, screenMat, beaconMat, dish, label, hit,
        accent: spec.col, base: spec.pos, phase: spec.id === "MAIN" ? 0 : 1.7
      });
    }
    // --- dynamic overlays: links, packets, zones, coverage ---
    const MAX_LINKS = 120;
    const linkPos = new Float32Array(MAX_LINKS * 2 * 3);
    const linkCol = new Float32Array(MAX_LINKS * 2 * 3);
    const linkGeo = new THREE.BufferGeometry();
    linkGeo.setAttribute("position", new THREE.BufferAttribute(linkPos, 3));
    linkGeo.setAttribute("color", new THREE.BufferAttribute(linkCol, 3));
    const linkLines = new THREE.LineSegments(linkGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false }));
    linkLines.frustumCulled = false;
    env.add(linkLines);
    // command links are a separate dashed, amber channel from the posts to drones
    const MAX_CMD = 40;
    const cmdPos = new Float32Array(MAX_CMD * 2 * 3);
    const cmdGeo = new THREE.BufferGeometry();
    cmdGeo.setAttribute("position", new THREE.BufferAttribute(cmdPos, 3));
    const cmdLines = new THREE.LineSegments(cmdGeo, new THREE.LineDashedMaterial({
      color: 0xffd166, dashSize: 0.5, gapSize: 0.32, transparent: true, opacity: 0.92, depthWrite: false
    }));
    cmdLines.frustumCulled = false;
    env.add(cmdLines);
    const MAX_PKT = 90;
    const pktPos = new Float32Array(MAX_PKT * 3);
    const pktCol = new Float32Array(MAX_PKT * 3);
    const pktGeo = new THREE.BufferGeometry();
    pktGeo.setAttribute("position", new THREE.BufferAttribute(pktPos, 3));
    pktGeo.setAttribute("color", new THREE.BufferAttribute(pktCol, 3));
    const pktPts = new THREE.Points(pktGeo, new THREE.PointsMaterial({ size: 0.4, map: T.glowTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    pktPts.frustumCulled = false;
    env.add(pktPts);
    // storm + interference
    const stormMesh = new THREE.Mesh(new THREE.BoxGeometry(WORLD.halfExtent - STORM_X, 18, WORLD.halfExtent * 2), new THREE.MeshBasicMaterial({ color: 0xfb7185, transparent: true, opacity: 0.09, depthWrite: false }));
    stormMesh.position.set((STORM_X + WORLD.halfExtent) / 2, 9, 0);
    stormMesh.visible = false;
    env.add(stormMesh);
    const stormEdge = new THREE.LineSegments(new THREE.EdgesGeometry(stormMesh.geometry), new THREE.LineBasicMaterial({ color: 0xfb7185, transparent: true, opacity: 0.3 }));
    stormEdge.position.copy(stormMesh.position);
    stormEdge.visible = false;
    env.add(stormEdge);
    const interMesh = new THREE.Mesh(new THREE.CylinderGeometry(ZONE_R, ZONE_R, 2.6, 32, 1, true), new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false }));
    interMesh.position.set(ZONE_POS.x, heightAt(ZONE_POS.x, ZONE_POS.z) + 1.3, ZONE_POS.z);
    interMesh.visible = false;
    env.add(interMesh);
    const coverageGroup = new THREE.Group();
    for (const d of state.drones) {
      const c = new THREE.Mesh(new THREE.CircleGeometry(3.4, 28), new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.06, depthWrite: false }));
      c.rotation.x = -Math.PI / 2;
      coverageGroup.add(c);
    }
    coverageGroup.visible = false;
    // Swept-coverage field: one terrain-following plane textured with the
    // decaying grid, so gaps read as holes in the sweep instead of a count.
    const coverGeo = new THREE.PlaneGeometry(WORLD.halfExtent * 2, WORLD.halfExtent * 2, 72, 72);
    coverGeo.rotateX(-Math.PI / 2);
    const coverPos = coverGeo.attributes.position;
    const coverUv = coverGeo.attributes.uv;
    const coverHalf = WORLD.halfExtent;
    const coverSpan = coverHalf * 2;
    for (let v = 0; v < coverPos.count; v++) {
      const vx = coverPos.getX(v);
      const vz = coverPos.getZ(v);
      coverPos.setY(v, heightAt(vx, vz) + 0.22);
      coverUv.setXY(v, (vx + coverHalf) / coverSpan, (vz + coverHalf) / coverSpan);
    }
    coverPos.needsUpdate = true;
    coverUv.needsUpdate = true;
    const coverTex = new THREE.CanvasTexture(ensureCoverCanvas());
    coverTex.flipY = false;
    coverTex.minFilter = THREE.LinearFilter;
    coverTex.magFilter = THREE.LinearFilter;
    const coverMesh = new THREE.Mesh(
      coverGeo,
      new THREE.MeshBasicMaterial({ map: coverTex, transparent: true, opacity: 0.92, depthWrite: false })
    );
    coverMesh.visible = false;
    coverMesh.renderOrder = 3;
    env.add(coverMesh);
    state.coverTex = coverTex;
    env.add(coverageGroup);
    T.mapGroup = env;
    T.waterMat = waterMat;
    T.waterMesh = waterMesh;
    T.waterWave = (() => {
      const a = waterGeo.attributes.position;
      const xz = new Float32Array(a.count * 2);
      for (let i = 0; i < a.count; i++) { xz[i * 2] = a.getX(i); xz[i * 2 + 1] = a.getZ(i); }
      return { attr: a, xz };
    })();
    T.featureViews = featureViews;
    T.droneViews = droneViews;
    // If the GLB template is already cached, dress the new fleet immediately;
    // otherwise loadDroneTemplate() will do it when the fetch resolves.
    if (T.droneTemplate) for (const view of droneViews) attachDroneModel(view, T.droneTemplate, T);
    T.coordViews = coordViews;
    T.hitList = hitList;
    T.linkLines = linkLines; T.linkPos = linkPos; T.linkCol = linkCol;
    T.cmdLines = cmdLines; T.cmdPos = cmdPos;
    T.pktPts = pktPts; T.pktPos = pktPos; T.pktCol = pktCol;
    T.stormMesh = stormMesh; T.stormEdge = stormEdge; T.interMesh = interMesh;
    T.gridGroup = gridGroup; T.coverageGroup = coverageGroup; T.treeGroup = treeGroup;
    T.coverMesh = coverMesh;
    T.roadGroup = roadGroup;
    T.raycaster = T.raycaster || new THREE.Raycaster();
  }

  function syncThreeDynamic(t) {
    const T = state.three;
    if (!T || !T.ready) return;
    const cam = state.camera;
    // camera from spherical goal
    const yaw = cam.yaw, pitch = cam.pitch, dist = cam.dist;
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    T.camera.position.set(
      cam.target[0] + dist * Math.sin(yaw) * cp,
      cam.target[1] + dist * sp,
      cam.target[2] + dist * Math.cos(yaw) * cp
    );
    T.camera.lookAt(cam.target[0], cam.target[1], cam.target[2]);
    // ambience by situation — exponential haze, light temperature and sky tint
    const sit = currentSituation();
    const fog = T.scene.fog;
    // Light rig per situation: exposure, sun / sky / fill / rim balance and fog.
    let exp = 1.14, bgHex = 0x07101a, fogHex = 0x0d2130, fogDen = 0.0052;
    let ambI = 0.24, sunI = 1.74, hemiI = 0.56, fillI = 0.42, rimI = 0.62, skyHex = 0xffffff, sunVis = true;
    if (sit.id === "rain") {
      bgHex = 0x0d1a22; fogHex = 0x101f28; fogDen = 0.0125;
      ambI = 0.36; sunI = 0.42; hemiI = 0.66; fillI = 0.3; rimI = 0.5; skyHex = 0x8aa6b8; sunVis = false; exp = 1.2;
    } else if (sit.night) {
      bgHex = 0x03060f; fogHex = 0x060f1a; fogDen = 0.009;
      ambI = 0.17; sunI = 0.3; hemiI = 0.28; fillI = 0.32; rimI = 0.55; skyHex = 0x6a62a8; sunVis = false; exp = 1.3;
    } else if (sit.id === "blackout") {
      bgHex = 0x07041a; fogHex = 0x0b081d; fogDen = 0.011;
      ambI = 0.26; sunI = 0.42; hemiI = 0.34; fillI = 0.26; rimI = 0.52; skyHex = 0x8b7ad0; sunVis = false; exp = 1.26;
    } else if (sit.wind) {
      bgHex = 0x061019; fogHex = 0x0f2230; fogDen = 0.0085;
    }
    // Storm lightning: a double-flicker bolt briefly electrifies the sky.
    let flash = 0;
    if (sit.id === "rain" && !reducedMotion && !state.lowPower) {
      if (!T.nextBolt || t > T.nextBolt) {
        T.bolt = t;
        T.nextBolt = t + 2.4 + Math.random() * 4.8;
        shapeLightningBolt(T);
      }
      const db = t - (T.bolt || -99);
      if (db >= 0 && db < 0.62) {
        const env = Math.pow(1 - db / 0.62, 2);
        const strobe = Math.sin(db * 52) > -0.1 ? 1 : 0.16;
        flash = env * strobe;
      }
    }
    T.scene.background.setHex(bgHex);
    fog.color.setHex(fogHex);
    if (flash > 0.01) {
      T.scene.background.lerp(T.flashColor, Math.min(0.6, flash));
      fog.color.lerp(T.flashColor, Math.min(0.4, flash));
    }
    if (T.boltLine) {
      T.boltLine.visible = flash > 0.02;
      if (T.boltLine.visible) T.boltLine.material.opacity = Math.min(1, flash * 1.1);
    }
    fog.density = fogDen;
    T.ambient.intensity = ambI + flash * 0.55;
    T.sun.intensity = sunI;
    if (T.hemi) T.hemi.intensity = hemiI + flash * 1.3;
    if (T.fill) T.fill.intensity = fillI;
    if (T.rim) T.rim.intensity = rimI + flash * 0.4;
    if (T.lightning) T.lightning.intensity = flash * 3.2;
    if (T.renderer) T.renderer.toneMappingExposure = exp;
    if (T.sky) T.sky.material.color.setHex(skyHex);
    if (T.sunSprite) { T.sunSprite.visible = sunVis; T.sunSprite.material.opacity = 0.72; }
    // rain: falling streaks that follow the wind scenario
    if (T.rain) {
      const rainOn = !!sit.rain;
      T.rain.pts.visible = rainOn;
      if (rainOn) {
        const p = T.rain.pos;
        const drift = sit.wind ? sit.wind.x * 0.12 : 0.025;
        for (let i = 0; i < p.length; i += 3) {
          p[i + 1] -= 0.26 + (i % 9) * 0.02;
          if (p[i + 1] < 0) p[i + 1] = WORLD.rainHeight;
          p[i] += drift;
          if (p[i] > 30) p[i] = -30;
        }
        T.rain.pts.geometry.attributes.position.needsUpdate = true;
      }
    }
    // water: scrolling ripple normals + gentle vertex swell
    if (T.waterMat) T.waterMat.opacity = 0.72 + 0.05 * Math.sin(t * 1.4);
    if (T.tex && T.tex.waterNormal) {
      T.tex.waterNormal.offset.x = (t * 0.014) % 1;
      T.tex.waterNormal.offset.y = (t * 0.009) % 1;
    }
    if (T.waterMesh) {
      const baseWl = state.terrain ? state.terrain.waterLevel : 0.3;
      T.waterMesh.position.y = baseWl + 0.03 + (sit.id === "rain" ? 0.25 : 0);
    }
    if (T.waterWave) {
      const w = T.waterWave, a = w.attr, amp = sit.id === "rain" ? 2.2 : 1;
      for (let i = 0; i < a.count; i++) {
        const x = w.xz[i * 2], z = w.xz[i * 2 + 1];
        a.setY(i, (Math.sin(x * 0.55 + t * 1.1) * 0.045 + Math.cos(z * 0.7 - t * 0.9) * 0.035) * amp);
      }
      a.needsUpdate = true;
    }
    // features
    const now = performance.now() / 1000;
    for (const view of (T.featureViews || [])) {
      const f = view.f;
      const gh = Math.max(heightAt(f.x, f.z), (state.terrain ? state.terrain.waterLevel : 0) * 0.9);
      view.truth.position.set(f.x, gh + 0.05, f.z);
      view.marker.position.set(f.x, gh + 0.07, f.z);
      if (view.truth.userData.fire) {
        const fire = view.truth.userData.fire;
        const baseR = Math.max(0.8, f.r * 0.7);
        for (let i = 0; i < fire.COUNT; i++) {
          const p = fire.parts[i];
          const k = (t * 0.55 + p.o) % 1;
          const rr = baseR * 0.9 * p.r0 * (1 - k * 0.5);
          fire.posArr[i * 3] = Math.cos(p.a + t * 0.3) * rr;
          fire.posArr[i * 3 + 1] = 0.12 + k * baseR * 1.15;
          fire.posArr[i * 3 + 2] = Math.sin(p.a + t * 0.3) * rr;
          const heat = 1 - k;
          fire.colArr[i * 3] = heat;
          fire.colArr[i * 3 + 1] = heat * 0.35;
          fire.colArr[i * 3 + 2] = 0.1;
        }
        fire.points.geometry.attributes.position.needsUpdate = true;
        fire.points.geometry.attributes.color.needsUpdate = true;
      }
      if (view.truth.userData.ring) {
        const k = (t * 0.7) % 1;
        view.truth.userData.ring.scale.setScalar(1 + k * 3);
        view.truth.userData.ring.material.opacity = 0.6 * (1 - k);
      }
      const live = f.liveState === "live";
      const stale = f.liveState === "stale";
      const highlighted = state.highlightFeature === f.id && now < state.highlightUntil;
      const pulse = 0.5 + 0.5 * Math.sin(t * 1.6 + f.phase);
      const scale = 1 + (live ? pulse * 0.08 : 0) + (highlighted ? 0.15 : 0);
      view.ring.scale.setScalar(scale);
      view.ringMat.opacity = live ? 0.95 : stale ? 0.6 : 0.35;
      view.beamMat.opacity = live ? 0.35 : stale ? 0.15 : 0.07;
      view.dia.rotation.y = t * 1.5 + f.phase;
      view.dia.scale.setScalar(1 + (live ? pulse * 0.15 : 0));
      if (!live) view.diaMat.opacity = 0.5; else view.diaMat.opacity = 0.95;
      view.marker.visible = state.layers.features;
      if (view.light) {
        const flicker = 0.8 + 0.2 * Math.sin(t * 11 + f.phase * 3) * Math.sin(t * 4.3 + f.phase);
        const dark = sit.night || sit.id === "rain" || sit.id === "blackout";
        view.light.intensity = live ? (dark ? 2.8 : 1.7) * flicker : 0;
        view.light.position.set(f.x, gh + 1.6 + 0.15 * Math.sin(t * 6 + f.phase), f.z);
      }
      // label
      const stateLabel = live ? "LIVE" : stale ? "STALE" : "LOST";
      const labelText = f.label.toUpperCase() + " · " + stateLabel + " · " + f.confidence + "%";
      const labelColor = live ? view.type.color : stale ? "#fbbf24" : "#fb7185";
      setLabelSprite(view.label, labelText, labelColor);
      view.label.sprite.visible = state.layers.labels && state.layers.features;
    }
    // drones + their ground-scanning sensor sweeps
    for (const view of (T.droneViews || [])) {
      const d = view.d;
      // a touchdown dips the skids into the pad for a moment before it settles
      view.grp.position.set(d.pos.x, d.pos.y - 0.07 * (d.touchdown || 0), d.pos.z);
      // attitude straight from the flight model: the nose (+z in model space)
      // follows heading, pitch tilts it into the acceleration, bank leans it into
      // the turn. Heading is measured from +x toward +z, hence the quarter turn.
      view.grp.rotation.y = Math.PI / 2 - (d.heading || 0);
      view.grp.rotation.x = -(d.pitch || 0);
      view.grp.rotation.z = d.bank || 0;
      if (d.failed) {
        view.bodyMat.color.setHex(0x8e6a70);
        view.bodyMat.emissive.setHex(0x26080c);
        view.statusMat.color.setHex(0xfb7185);
        view.glow.material.color.setHex(0xfb7185);
        view.glow.material.opacity = 0.25;
      } else if (d.leader) {
        view.bodyMat.color.setHex(0xd9b26a);
        view.bodyMat.emissive.setHex(0x4a3200);
        view.statusMat.color.setHex(0xfbbf24);
        view.glow.material.color.setHex(0xfbbf24);
        view.glow.material.opacity = 0.7;
      } else if (d.connected) {
        view.bodyMat.color.setHex(0xb8c9d2);
        view.bodyMat.emissive.setHex(0x0a4a5a);
        view.statusMat.color.setHex(0x22d3ee);
        view.glow.material.color.setHex(0x22d3ee);
        view.glow.material.opacity = 0.5;
      } else {
        view.bodyMat.color.setHex(0xbfa477);
        view.bodyMat.emissive.setHex(0x3a2600);
        view.statusMat.color.setHex(0xf59e0b);
        view.glow.material.color.setHex(0xfbbf24);
        view.glow.material.opacity = 0.38;
      }
      // props spin while the aircraft holds thrust and unwind once it is parked
      view.spin = lerp(view.spin, d.failed || d.landed ? 0 : 1, 0.055);
      for (const r of view.rotors) r.mesh.rotation.y += 0.48 * r.dir * view.spin;
      for (const b of view.blurs) {
        b.mesh.rotation.z += 0.012 * b.dir * view.spin;
        b.mesh.visible = view.spin > 0.03;
      }
      if (view.strobeMat) {
        const strobe = d.failed ? 0.12 : (Math.sin(t * 5.4 + d.idx * 1.7) > 0.55 ? 1 : 0.16);
        view.strobeMat.color.setRGB(strobe, strobe, strobe);
        if (view.navGlows && view.navGlows.tail) view.navGlows.tail.material.opacity = 0.25 + strobe * 0.75;
      }
      if (view.navGlows) {
        const navLevel = d.failed ? 0.2 : 0.7 + 0.3 * Math.sin(t * 3 + d.idx);
        if (view.navGlows.port) view.navGlows.port.material.opacity = navLevel;
        if (view.navGlows.star) view.navGlows.star.material.opacity = navLevel;
      }
      // the sensor cone stays vertical while the airframe banks
      const apexY = d.pos.y - 0.28;
      const groundY = Math.max(heightAt(d.pos.x, d.pos.z), (state.terrain ? state.terrain.waterLevel : 0) * 0.9);
      const scanH = Math.max(0.55, apexY - groundY - 0.04);
      const scanR = 0.95 + scanH * 0.15;
      view.scanPhase += 0.018;
      view.cone.visible = !d.failed;
      view.cone.position.set(d.pos.x, apexY, d.pos.z);
      view.cone.scale.set(scanR, scanH, scanR);
      view.cone.material.opacity = 0.045 + 0.018 * Math.sin(t * 2.6 + d.idx);
      view.foot.visible = !d.failed;
      view.foot.position.set(d.pos.x, groundY + 0.06, d.pos.z);
      view.foot.scale.set(scanR, scanR, 1);
      view.foot.material.opacity = 0.2 + 0.08 * Math.sin(t * 3 + d.idx);
      view.sweep.visible = !d.failed;
      view.sweep.position.set(d.pos.x, apexY, d.pos.z);
      view.sweep.scale.set(scanR, scanH, scanR);
      view.sweep.rotation.y = view.scanPhase;
      // rotor wash: dust kicks out from the pad as the aircraft settles
      const wash = d.downwash || 0;
      view.dust.visible = wash > 0.02;
      if (view.dust.visible) {
        const spread = 1.1 + (1 - wash) * 2.4;
        view.dust.position.set(d.pos.x,
          Math.max(droneSystem.landingSurface(d.pos.x, d.pos.z), groundY) + 0.04, d.pos.z);
        view.dust.rotation.z = d.idx * 1.1 + t * 0.5;
        view.dust.scale.setScalar(spread * (1 + 0.04 * Math.sin(t * 6 + d.idx)));
        view.dust.material.opacity = Math.min(0.5, wash * 0.6) * (0.85 + 0.15 * Math.sin(t * 8 + d.idx));
      }
      const selected = state.selected === d.id;
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.2 + d.idx);
      view.ring.material.opacity = selected ? 0.7 : 0;
      view.ring.scale.setScalar(1 + (selected ? pulse * 0.16 : 0));
      view.glow.visible = !d.failed;
    }
    // coordinator outposts: beacon, console screen and dish activity
    for (const view of (T.coordViews || [])) {
      const active = view.id === "MAIN" ? state.main.active : state.backup.active;
      const blink = 0.55 + 0.45 * Math.sin(t * 2.4 + view.phase);
      const col = active ? view.accent : 0xfb7185;
      view.beaconMat.color.setHex(col).multiplyScalar(active ? 0.4 + blink * 0.6 : 0.55);
      view.glow.material.color.setHex(col);
      view.glow.material.opacity = active ? 0.24 + blink * 0.12 : 0.1;
      view.ring.material.opacity = active ? 0.28 + blink * 0.16 : 0.12;
      view.screenMat.emissiveIntensity = active ? 0.55 + blink * 0.4 : 0.08;
      view.dish.rotation.y = Math.sin(t * 0.5 + view.phase) * 0.6;
      view.label.sprite.visible = state.layers.labels;
    }
    // links: mesh traffic stays solid; coordinator commands use a dashed amber channel
    if (T.linkLines) {
      let idx = 0, cmd = 0;
      const cTree = [0.4, 0.91, 0.98], cLocal = [0.98, 0.75, 0.14], cBase = [0.27, 0.59, 0.72];
      for (const e of state.edges) {
        const na = nodeById(e.a), nb = nodeById(e.b);
        if (!na || !nb) continue;
        const pa = na.pos, pb = nb.pos;
        if ((e.kind === "main" || e.kind === "backup") && T.cmdLines) {
          if (cmd >= 40) continue;
          T.cmdPos[cmd * 6] = pa.x; T.cmdPos[cmd * 6 + 1] = pa.y; T.cmdPos[cmd * 6 + 2] = pa.z;
          T.cmdPos[cmd * 6 + 3] = pb.x; T.cmdPos[cmd * 6 + 4] = pb.y; T.cmdPos[cmd * 6 + 5] = pb.z;
          cmd++;
          continue;
        }
        if (idx >= 120) continue;
        T.linkPos[idx * 6] = pa.x; T.linkPos[idx * 6 + 1] = pa.y; T.linkPos[idx * 6 + 2] = pa.z;
        T.linkPos[idx * 6 + 3] = pb.x; T.linkPos[idx * 6 + 4] = pb.y; T.linkPos[idx * 6 + 5] = pb.z;
        const col = e.tree ? cTree : e.local ? cLocal : cBase;
        T.linkCol[idx * 6] = col[0]; T.linkCol[idx * 6 + 1] = col[1]; T.linkCol[idx * 6 + 2] = col[2];
        T.linkCol[idx * 6 + 3] = col[0]; T.linkCol[idx * 6 + 4] = col[1]; T.linkCol[idx * 6 + 5] = col[2];
        idx++;
      }
      T.linkLines.geometry.setDrawRange(0, idx * 2);
      T.linkLines.geometry.attributes.position.needsUpdate = true;
      T.linkLines.geometry.attributes.color.needsUpdate = true;
      T.linkLines.visible = state.layers.links;
      if (T.cmdLines) {
        T.cmdLines.geometry.setDrawRange(0, cmd * 2);
        T.cmdLines.geometry.attributes.position.needsUpdate = true;
        T.cmdLines.computeLineDistances();
        T.cmdLines.visible = state.layers.links;
      }
    }
    // packets
    if (T.pktPts) {
      let n = 0;
      const cSafety = [0.98, 0.75, 0.14], cTelemetry = [0.4, 0.91, 0.98], cBulk = [0.65, 0.55, 0.98];
      for (const p of state.packets) {
        if (n >= 90) break;
        const na = nodeById(p.a), nb = nodeById(p.b);
        if (!na || !nb) continue;
        let k = clamp((state.time - p.born) / p.dur, 0, 1);
        k = k * k * (3 - 2 * k);
        if (p.dir) k = 1 - k;
        T.pktPos[n * 3] = lerp(na.pos.x, nb.pos.x, k);
        T.pktPos[n * 3 + 1] = lerp(na.pos.y, nb.pos.y, k);
        T.pktPos[n * 3 + 2] = lerp(na.pos.z, nb.pos.z, k);
        const col = p.channel === "safety" ? cSafety : p.channel === "bulk" ? cBulk : cTelemetry;
        T.pktCol[n * 3] = col[0]; T.pktCol[n * 3 + 1] = col[1]; T.pktCol[n * 3 + 2] = col[2];
        n++;
      }
      T.pktPts.geometry.setDrawRange(0, n);
      T.pktPts.geometry.attributes.position.needsUpdate = true;
      T.pktPts.geometry.attributes.color.needsUpdate = true;
      T.pktPts.visible = state.layers.packets;
    }
    // zones / grid / coverage
    if (T.stormMesh) {
      T.stormMesh.visible = state.storm;
      T.stormEdge.visible = state.storm;
      T.interMesh.visible = state.interference;
      T.interMesh.position.y = heightAt(ZONE_POS.x, ZONE_POS.z) + 1.3;
      if (T.coverMesh) {
        T.coverMesh.visible = state.layers.coverage;
        if (T.coverMesh.visible) paintCoverage();
      }
      T.gridGroup.visible = state.layers.grid;
      T.coverageGroup.visible = state.layers.coverage;
      if (T.coverageGroup.visible) {
        T.coverageGroup.children.forEach((cMesh, i) => {
          const d = state.drones[i];
          if (!d || d.failed) { cMesh.visible = false; return; }
          cMesh.visible = true;
          cMesh.position.set(d.pos.x, heightAt(d.pos.x, d.pos.z) + 0.05, d.pos.z);
          cMesh.material.color.setHex(d.group ? 0xfbbf24 : 0x22d3ee);
        });
      }
    }
  }

  function renderCommand3D(t) {
    syncThreeDynamic(t);
    if (state.three && state.three.ready) state.three.renderer.render(state.three.scene, state.three.camera);
    // HUD-only 2D overlay (corners + map name) on transparent canvas
    const ctx = state.ctx;
    if (ctx) {
      ctx.save();
      drawStageHud(t);
      ctx.restore();
    }
  }

  function pickAtThree(clientX, clientY) {
    const T = state.three;
    if (!T || !T.ready || !state.canvas3d) return null;
    const rect = state.canvas3d.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    T.raycaster.setFromCamera({ x: nx, y: ny }, T.camera);
    const hits = T.raycaster.intersectObjects(T.hitList || [], false);
    if (hits.length) return hits[0].object.userData.droneId || null;
    return null;
  }

  // ---- operator dispatch: pick a target, task the selected aircraft ----

  function groundPointAt(clientX, clientY) {
    const T = state.three;
    if (!T || !T.ready || !T.terrainMesh || !state.canvas3d) return null;
    const rect = state.canvas3d.getBoundingClientRect();
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    T.raycaster.setFromCamera({ x: nx, y: ny }, T.camera);
    const hits = T.raycaster.intersectObject(T.terrainMesh, false);
    if (!hits.length) return null;
    return { x: hits[0].point.x, z: hits[0].point.z };
  }

  // A click near a hazard is a click on that hazard, not on the ground beside it.
  function featureAt(point) {
    let best = null;
    let bestDist = Infinity;
    for (const f of state.features) {
      const reach = Math.max(2.6, f.r || 2.6);
      const dist = Math.hypot(f.x - point.x, f.z - point.z);
      if (dist <= reach && dist < bestDist) {
        best = f;
        bestDist = dist;
      }
    }
    return best;
  }

  function armTask(droneId) {
    const d = state.drones.find((x) => x.id === droneId);
    if (!d) return;
    if (!threeAvailable() || state.view !== "command") {
      toast("Switch to the 3D command view to task an aircraft.", "warn");
      return;
    }
    if (d.failed) {
      toast(d.id + " has failed — restore it before tasking.", "warn");
      return;
    }
    state.taskMode = d.id;
    // Both canvases are stacked (the 2D one receives the pointer), so the
    // crosshair has to be set on each of them to show at all.
    for (const c of [state.canvas, state.canvas3d]) {
      if (c) c.classList.add("is-tasking");
    }
    hideCanvasHint();
    updateUI(true);
    toast("Tasking " + d.id + " — click a hazard or the ground. Esc cancels.", "");
  }

  function disarmTask() {
    if (!state.taskMode) return;
    state.taskMode = null;
    for (const c of [state.canvas, state.canvas3d]) {
      if (c) c.classList.remove("is-tasking");
    }
    updateUI(true);
  }

  function sendDroneTo(droneId, point) {
    const d = state.drones.find((x) => x.id === droneId);
    if (!d) return;
    const feature = featureAt(point);
    const target = feature ? { x: feature.x, z: feature.z } : point;
    const result = droneSystem.dispatchTo(d, target, feature);
    if (!result) return;
    state.selected = d.id;
    recordInput("task", { id: d.id, x: point.x, z: point.z });
    const what = feature
      ? feature.label || feature.id
      : Math.round(target.x) + ", " + Math.round(target.z);
    logEvent("Operator task · " + d.id + " → " + what, "ok");
    auditEvent("OPERATOR", "task", d.id + " · " + result.mission);
    toast(feature
      ? d.id + " tasked: " + result.mission + " · " + what + "."
      : d.id + " tasked to " + what + ".", "ok");
    updateUI(true);
  }

  function resumeRoute(droneId) {
    const d = state.drones.find((x) => x.id === droneId);
    if (!d) return;
    if (d.failed) {
      toast(d.id + " has failed — restore it before resuming.", "warn");
      return;
    }
    const plan = droneSystem.resumeMission(d);
    if (!plan) return;
    recordInput("resume", d.id);
    logEvent("Operator task · " + d.id + " resumed " + plan.mission, "ok");
    auditEvent("OPERATOR", "resume", d.id + " · " + plan.mission);
    toast(d.id + " resumed its " + plan.mission + " route.", "ok");
    updateUI(true);
  }

  /* ---------------- AI assistant console ----------------
     The order parser is rule-based and runs inside this page, so an order is
     as reproducible as a click: each dispatched aircraft is recorded on the
     run tape at the step the order was issued, and replay rebuilds it. */

  // Ring offsets keep a multi-aircraft order from stacking every aircraft on
  // one waypoint. The first aircraft takes the centre, the rest spread around
  // it inside sensor range so their sweeps overlap instead of duplicating.
  const ORDER_OFFSETS = [
    [0, 0], [1, 0], [0.5, 0.87], [-0.5, 0.87],
    [-1, 0], [-0.5, -0.87], [0.5, -0.87], [0, 1]
  ];
  const ORDER_HELP =
    "I can chat about the fleet and give real orders to the drones. Try “scan the fire with two drones”, " +
    "“send D04 to inspect survivor 1”, “find the survivors”, “scan the north-east sector”, “fleet status”, " +
    "“recall the fleet” or “resume routes”. Chain steps with “then”. With a connected model I can also answer " +
    "free-form questions about the live simulation.";

  // Every preset exposes the same OpenAI-compatible chat-completions shape, so
  // one request path covers hosted providers and a local Ollama server.
  const AI_PRESETS = {
    local: { label: "Local assistant", endpoint: "", model: "", keyless: true },
    openai: { label: "OpenAI", endpoint: "https://api.openai.com/v1/chat/completions", model: "gpt-4o-mini" },
    openrouter: { label: "OpenRouter", endpoint: "https://openrouter.ai/api/v1/chat/completions", model: "openai/gpt-4o-mini" },
    groq: { label: "Groq", endpoint: "https://api.groq.com/openai/v1/chat/completions", model: "llama-3.3-70b-versatile" },
    gemini: { label: "Google Gemini", endpoint: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", model: "gemini-2.0-flash" },
    ollama: { label: "Ollama", endpoint: "http://localhost:11434/v1/chat/completions", model: "llama3.2", keyless: true },
    custom: { label: "Custom", endpoint: "", model: "" }
  };
  function aiPreset(provider) {
    return AI_PRESETS[provider] || AI_PRESETS.custom;
  }
  function aiProviderLabel() {
    return aiPreset(state.aiProvider).label;
  }
  function aiConfigured() {
    const preset = aiPreset(state.aiProvider);
    if (state.aiProvider === "local" || !state.aiEndpoint) return false;
    return !!(state.aiKey || preset.keyless || state.aiProvider === "custom");
  }
  function aiMissingReason() {
    if (state.aiProvider === "local") return "Local assistant";
    if (!state.aiEndpoint) return "Add an endpoint URL";
    if (!state.aiKey && !aiPreset(state.aiProvider).keyless && state.aiProvider !== "custom") return "Add an API key";
    return "";
  }
  // A chained step waits this long for its aircraft to report completion before
  // moving on anyway, so one stuck aircraft cannot stall the rest of the order.
  const ORDER_STEP_TIMEOUT = 75;

  function setOrderReply(text, tone) {
    if (!el.aiOrderReply) return;
    el.aiOrderReply.textContent = text;
    el.aiOrderReply.className = "ai-order-reply" + (tone ? " " + tone : "");
  }

  // Conversation is kept in memory for the session. Messages are rendered with
  // textContent, so model output can never inject markup into the page.
  function renderChat() {
    if (!el.aiChat) return;
    el.aiChat.innerHTML = "";
    for (const msg of state.aiChat) {
      const bubble = document.createElement("div");
      bubble.className = "ai-msg " + msg.role + (msg.pending ? " pending" : "");
      if (msg.tag) {
        const tag = document.createElement("span");
        tag.className = "ai-msg-tag";
        tag.textContent = msg.tag;
        bubble.append(tag);
      }
      const body = document.createElement("span");
      body.textContent = msg.text;
      bubble.append(body);
      el.aiChat.append(bubble);
    }
    el.aiChat.scrollTop = el.aiChat.scrollHeight;
    if (el.aiChat.getAttribute("data-count") !== String(state.aiChat.length)) {
      el.aiChat.setAttribute("data-count", String(state.aiChat.length));
    }
  }

  function addChat(role, text, options) {
    const msg = {
      role: role || "assistant",
      text: String(text == null ? "" : text),
      tag: options && options.tag ? options.tag : "",
      pending: !!(options && options.pending)
    };
    state.aiChat.push(msg);
    if (state.aiChat.length > 60) state.aiChat.splice(0, state.aiChat.length - 60);
    renderChat();
    return msg;
  }

  function dropChat(msg) {
    const index = state.aiChat.indexOf(msg);
    if (index >= 0) state.aiChat.splice(index, 1);
    renderChat();
  }

  function resetChat() {
    state.aiChat = [];
    if (aiConfigured()) {
      addChat("assistant", "Connected to " + aiProviderLabel() + " · " + state.aiModel +
        ". Ask me anything about the live simulation, or give me an order and I will task the drones.", { tag: "AI assistant" });
    } else {
      addChat("assistant", "Hi — I am the NEXUS AI assistant. I can chat about the fleet and give real orders to the 12 drones. " +
        "Try “find the survivors”, “send D04 to the fire” or “what is happening”.", { tag: "AI assistant" });
      addChat("note", "Local mode · open Assistant settings to connect a real model");
    }
  }

  function aiHistory(limit) {
    return state.aiChat
      .filter((m) => !m.pending && (m.role === "user" || m.role === "assistant") && m.text)
      .slice(-limit)
      .map((m) => ({ role: m.role, content: m.text }));
  }


  function renderOrderChips() {
    if (!el.aiOrderChips) return;
    const first = state.features[0];
    const chips = state.features.slice(0, 2).map((f) => ({
      label: "Scan " + f.label,
      order: "send two drones to scan " + f.label
    }));
    chips.push({ label: "Find survivors", order: "find the survivors" });
    if (first) chips.push({ label: "D04 → " + first.label, order: "send drone 4 to inspect " + first.label });
    chips.push({ label: "Fleet status", order: "fleet status" });
    if (first) chips.push({ label: "Scan → resume", order: "scan " + first.label + " then resume routes" });
    chips.push({ label: "Recall fleet", order: "recall the fleet" });
    el.aiOrderChips.innerHTML = chips.map((c) =>
      '<button type="button" class="ai-order-chip" data-order="' +
      c.order.replace(/"/g, "&quot;") + '">' + c.label + "</button>"
    ).join("");
  }

  function stepLabel(step) {
    if (step.intent === "scan") return step.label;
    if (step.intent === "status") return "fleet status";
    if (step.intent === "resume") return "resume routes";
    if (step.intent === "recall") return "recall the fleet";
    return step.intent;
  }

  // Runs one parsed step and returns the aircraft it assigned (none for
  // fleet-wide actions) plus the sentence the console echoes for it.
  function executeOrderStep(step, index, total) {
    const tag = total > 1 ? "step " + (index + 1) + "/" + total + " · " : "";

    if (step.intent === "status") {
      const active = state.drones.filter((d) => !d.failed);
      const tasked = active.filter((d) => d.operatorTask && !d.operatorTask.done).length;
      const low = active.filter((d) => d.battery <= state.safety.reserve).length;
      const map = currentMap();
      const situation = SITUATIONS[state.situation];
      const reply =
        state.connectedCount + "/" + CFG.count + " drones linked · " +
        tasked + " tasked · " + low + " low battery · " +
        map.label + " / " + (situation ? situation.label : state.situation);
      logEvent("AI assistant · " + tag + "fleet status — " + state.connectedCount + "/" + CFG.count + " linked", "");
      return { ids: [], reply };
    }

    if (step.intent === "recall") {
      runAction("recall");
      logEvent("AI assistant · " + tag + "recall — fleet returning to the outposts", "warn");
      return { ids: [], reply: "The fleet is returning to the outposts." };
    }

    if (step.intent === "resume") {
      const tasked = state.drones.filter((d) => d.operatorTask && !d.failed);
      if (!tasked.length) {
        return {
          ids: [],
          reply: "No aircraft are off route — every lane is already flying its planned sweep.",
          warn: true
        };
      }
      for (const d of tasked) resumeRoute(d.id);
      logEvent("AI assistant · " + tag + "resume — " + tasked.length + " aircraft back on their lanes", "ok");
      return { ids: [], reply: tasked.length + " aircraft are back on their lanes." };
    }

    const target = step.target;
    const healthy = state.drones.filter((d) => !d.failed && d.trusted);
    if (!healthy.length) {
      return { ids: [], reply: "No healthy aircraft are available for that order.", warn: true };
    }
    // Prefer un-tasked aircraft nearest the target; the selected aircraft leads.
    const selected = healthy.find((d) => d.id === state.selected) || null;
    const wantedIds = Array.isArray(step.droneIds) ? step.droneIds : [];
    let picks;
    if (wantedIds.length) {
      picks = wantedIds
        .map((id) => healthy.find((d) => d.id === id))
        .filter(Boolean);
      if (!picks.length) {
        return {
          ids: [],
          reply: "Those aircraft are not available — name an aircraft that is still flying, or ask for fleet status.",
          warn: true
        };
      }
    } else {
      const pool = healthy.slice().sort((a, b) => {
        const tasked = (a.operatorTask ? 1 : 0) - (b.operatorTask ? 1 : 0);
        if (tasked) return tasked;
        return Math.hypot(a.pos.x - target.x, a.pos.z - target.z) -
          Math.hypot(b.pos.x - target.x, b.pos.z - target.z);
      });
      picks = selected ? [selected].concat(pool.filter((d) => d !== selected)) : pool;
    }
    const count = Math.min(step.count || picks.length, picks.length);
    const feature = step.featureId ? state.features.find((f) => f.id === step.featureId) || null : null;
    const span = step.wide ? 7.5 : 2.4;
    const assigned = [];

    for (let i = 0; i < count; i++) {
      const ring = ORDER_OFFSETS[i];
      const point = { x: target.x + ring[0] * span, z: target.z + ring[1] * span };
      droneSystem.dispatchTo(picks[i], point, feature || featureAt(point));
      recordInput("task", { id: picks[i].id, x: point.x, z: point.z });
      assigned.push(picks[i].id);
    }
    state.selected = assigned[0];
    logEvent("AI assistant · " + tag + step.summary + " → " + assigned.join(", "), "ok");
    toast("AI assistant → " + assigned.join(", ") + " tasked to " + step.label + ".", "ok");
    return {
      ids: assigned,
      reply: "Dispatched " + assigned.join(", ") + " to " + step.label +
        "; they will hold and sweep the target."
    };
  }

  // A chained order releases one step at a time: the next step starts when the
  // aircraft from the previous one have finished their survey, or after a
  // safety timeout. Fleet-wide steps have no aircraft to wait for.
  function advanceOrder() {
    const run = state.orderRun;
    if (!run || state.replaying || state.seeking || state.applyingTape) return;
    const settled = run.awaiting.every((id) => {
      const d = state.drones.find((dr) => dr.id === id);
      return !d || d.failed || !d.trusted || !d.operatorTask || d.operatorTask.done;
    });
    if (!settled && state.time - run.since < ORDER_STEP_TIMEOUT) return;

    run.index++;
    if (run.index >= run.steps.length) {
      state.orderRun = null;
      logEvent("AI assistant · chain complete — " + run.steps.length + " steps", "ok");
      setOrderReply("Chain complete · " + run.steps.length + "/" + run.steps.length + " steps. “" + run.raw + "”", "ok");
      if (state.aiChat.length) addChat("note", "chain complete · " + run.steps.length + " steps");
      return;
    }

    const step = run.steps[run.index];
    const result = executeOrderStep(step, run.index, run.steps.length);
    run.awaiting = result.ids;
    run.since = state.time;
    setOrderReply("Step " + (run.index + 1) + "/" + run.steps.length + " · " + stepLabel(step) + ". " + result.reply, "ok");
    if (state.aiChat.length) {
      addChat("note", "step " + (run.index + 1) + "/" + run.steps.length + " · " + stepLabel(step) + " — " + result.reply);
    }
  }

  function dispatchParsedOrder(order, raw, sourceLabel, tone) {
    const label = sourceLabel || "AI assistant";
    if (order.steps.some((step) => step.intent === "help")) {
      setOrderReply(ORDER_HELP, "");
      return order;
    }
    if (!order.ok) {
      setOrderReply(label + " could not use “" + raw + "” → " + (order.note || "no usable target."), tone || "warn");
      return order;
    }

    // A new order replaces any chain still in progress.
    state.orderRun = null;
    auditEvent("ASSISTANT", "order", raw.slice(0, 90) + " → " + order.summary);
    const steps = order.steps.length ? order.steps : [order];
    const first = executeOrderStep(steps[0], 0, steps.length);
    order.firstReply = first.reply;
    order.warn = !!first.warn;

    if (steps.length === 1) {
      setOrderReply(label + " “" + raw + "” → " + order.summary + ". " + first.reply, tone || (first.warn ? "warn" : "ok"));
      updateUI(true);
      return order;
    }

    state.orderRun = { raw, steps, index: 0, awaiting: first.ids, since: state.time };
    order.firstReply = first.reply;
    setOrderReply(
      label + " order “" + raw + "” → " + steps.length + " steps: " + steps.map(stepLabel).join(" → ") +
      ". Step 1/" + steps.length + ": " + first.reply,
      tone || (first.warn ? "warn" : "ok")
    );
    updateUI(true);
    return order;
  }

  function aiFleetSnapshot() {
    const situation = SITUATIONS[state.situation];
    return {
      map: currentMap().label,
      situation: situation ? situation.label : state.situation,
      simSeconds: Math.round(state.time),
      linked: state.connectedCount + "/" + CFG.count,
      halfExtent: WORLD.halfExtent,
      features: state.features.map((f) => ({
        id: f.id,
        label: f.label,
        type: f.type,
        x: Math.round(f.x * 10) / 10,
        z: Math.round(f.z * 10) / 10
      })),
      drones: state.drones.map((d) => ({
        id: d.id,
        battery: Math.round(d.battery),
        status: d.failed ? "failed" : d.connected ? "linked" : "delayed",
        mission: d.mission,
        tasked: !!(d.operatorTask && !d.operatorTask.done),
        x: Math.round(d.pos.x * 10) / 10,
        z: Math.round(d.pos.z * 10) / 10
      }))
    };
  }

  function buildAiSystemPrompt() {
    const snapshot = aiFleetSnapshot();
    const half = WORLD.halfExtent;
    const spread = Math.round(half * 0.58 * 10) / 10;
    return (
      "You are NEXUS AI, the assistant embedded in a live 3D drone-network simulation. You talk with the operator " +
      "and you can command the 12 simulated drones. Orders you emit are executed immediately on the real simulation.\n" +
      "Reply ONLY with one JSON object and no prose outside it:\n" +
      "{\"reply\":\"short conversational answer\",\"actions\":[ ... ]}\n" +
      "Action objects:\n" +
      "- {\"intent\":\"scan\",\"featureId\":\"F1\",\"count\":2} or {\"intent\":\"scan\",\"target\":{\"x\":0,\"z\":0},\"label\":\"north-east sector\",\"count\":3,\"wide\":false,\"droneIds\":[\"D04\"]}\n" +
      "- {\"intent\":\"recall\"} whole fleet returns to the outposts\n" +
      "- {\"intent\":\"resume\"} tasked aircraft rejoin their planned lanes\n" +
      "- {\"intent\":\"status\"} report the live fleet without tasking anything\n" +
      "Rules:\n" +
      "- Put conversation and questions in \"reply\". Use \"actions\": [] when the operator only asks a question.\n" +
      "- Use an action only when the operator asks you to do something with the drones.\n" +
      "- Answer from the live snapshot below; never invent drone ids, feature ids, batteries or positions.\n" +
      "- featureId must exactly match one of the listed feature ids. Use target only for a compass sector or point.\n" +
      "- North is -Z, east is +X, north-east is {x:" + spread + ",z:-" + spread + "}. halfExtent is " + half + ".\n" +
      "- count is 1-8 aircraft. Default 2 for a feature, 3 for a sector, 4 for a whole-area sweep. wide=true only for a sweep of the whole arena.\n" +
      "- droneIds is optional; use exact ids such as [\"D04\"] when the operator names aircraft.\n" +
      "- Chain several actions in execution order when the operator asks for a sequence.\n" +
      "- Keep \"reply\" to at most three short sentences. If a request is ambiguous, ask one clarifying question and return no actions.\n" +
      "Live simulation snapshot:\n" + JSON.stringify(snapshot)
    );
  }

  function normalizeAiStep(s, features, halfExtent) {
    const rawIntent = String(s && s.intent || "unknown").toLowerCase();
    const aliases = {
      inspect: "scan", survey: "scan", search: "scan", look: "scan", recon: "scan",
      rtl: "recall", return: "recall", rtb: "recall", home: "recall",
      continue: "resume", carry: "resume", report: "status", sitrep: "status"
    };
    const intent = aliases[rawIntent] || rawIntent;
    const ids = Array.isArray(s && s.droneIds)
      ? s.droneIds.map((id) => String(id).toUpperCase()).filter((id) => /^D\d{1,2}$/.test(id))
      : [];
    const step = {
      ok: true, intent, count: 0,
      target: null, wide: !!(s && s.wide), featureId: (s && s.featureId) || null,
      droneIds: ids.map((id) => id.length === 2 ? "D0" + id.slice(1) : id),
      label: (s && s.label) || "", summary: (s && s.summary) || "", note: (s && s.note) || ""
    };
    if (step.intent === "help" || step.intent === "status" || step.intent === "recall" || step.intent === "resume") {
      step.ok = true;
      if (step.intent === "recall") step.summary = "Recall · whole fleet";
      else if (step.intent === "resume") step.summary = "Resume routes · tasked aircraft";
      else if (step.intent === "status") step.summary = "Fleet status · live simulation";
      return step;
    }
    if (step.intent !== "scan") {
      step.ok = false;
      step.note = step.note || "No order recognised. Name a hazard, a compass sector, or ask for help.";
      return step;
    }
    // Resolve feature by id or label.
    let feature = null;
    if (step.featureId) feature = features.find((f) => f.id === step.featureId) || null;
    if (!feature && step.label) feature = features.find((f) => String(f.label).toLowerCase() === step.label.toLowerCase()) || null;
    if (feature) {
      step.featureId = feature.id || null;
      step.label = feature.label || feature.id || step.label || "feature";
      step.target = { x: Number(feature.x) || 0, z: Number(feature.z) || 0 };
    } else if (s && s.target && typeof s.target.x === "number" && typeof s.target.z === "number") {
      step.target = { x: s.target.x, z: s.target.z };
      if (!step.label) step.label = "target";
    }
    if (!step.target) {
      step.label = step.label || "centre sector";
      step.target = { x: 0, z: 0 };
    }
    const requested = Number(s && s.count) || 0;
    step.count = clamp(Math.round(step.droneIds.length || requested || (step.wide ? 4 : step.featureId ? 2 : 3)), 1, 8);
    step.summary = "Scan · " + step.label + " · " + step.count + " aircraft";
    step.ok = true;
    return step;
  }

  function extractJson(text) {
    const t = String(text || "").trim();
    const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) return fenced[1].trim();
    const start = t.indexOf("{");
    const end = t.lastIndexOf("}");
    if (start >= 0 && end > start) return t.slice(start, end + 1);
    return t;
  }

  // The model is asked for JSON, but chat models occasionally answer in prose.
  // Prose still becomes a chat reply, just without drone actions.
  function parseAssistantPayload(content) {
    const text = String(content || "").trim();
    if (!text) return { reply: "", actions: [] };
    try {
      const parsed = JSON.parse(extractJson(text));
      if (parsed && typeof parsed === "object") {
        const reply = typeof parsed.reply === "string" ? parsed.reply
          : typeof parsed.message === "string" ? parsed.message
            : typeof parsed.content === "string" ? parsed.content : "";
        const actions = Array.isArray(parsed.actions) ? parsed.actions
          : Array.isArray(parsed.steps) ? parsed.steps
            : parsed.intent ? [parsed] : [];
        return { reply: reply.trim(), actions };
      }
    } catch (e) { /* fall through to prose */ }
    return { reply: text, actions: [] };
  }


  function aiRequestHeaders() {
    const headers = { "Content-Type": "application/json" };
    if (state.aiKey) headers.Authorization = "Bearer " + state.aiKey;
    if (state.aiProvider === "openrouter") {
      headers["X-Title"] = "NEXUS AI";
      try { headers["HTTP-Referer"] = window.location.href; } catch (e) { /* ignore */ }
    }
    return headers;
  }

  async function aiChatCompletion(messages, maxTokens) {
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 45000) : 0;
    try {
      const response = await fetch(state.aiEndpoint, {
        method: "POST",
        headers: aiRequestHeaders(),
        body: JSON.stringify({
          model: state.aiModel,
          temperature: 0.2,
          max_tokens: maxTokens || 700,
          messages
        }),
        signal: controller ? controller.signal : undefined
      });
      if (!response.ok) {
        let detail = "";
        try { detail = await response.text(); } catch (e) { /* ignore */ }
        throw new Error("HTTP " + response.status + (detail ? " · " + detail.replace(/\s+/g, " ").slice(0, 160) : ""));
      }
      const data = await response.json();
      const message = data && data.choices && data.choices[0] && data.choices[0].message;
      let content = message && message.content;
      if (Array.isArray(content)) {
        content = content.map((part) => typeof part === "string" ? part : part && part.text || "").join("");
      }
      if (!content) throw new Error("empty response");
      return String(content);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function orderFromAiActions(actions, features) {
    const steps = actions.map((action) => normalizeAiStep(action, features, WORLD.halfExtent));
    const first = steps[0];
    const order = {
      ok: steps.every((s) => s.ok),
      intent: first.intent,
      count: first.count,
      target: first.target,
      wide: first.wide,
      featureId: first.featureId,
      droneIds: first.droneIds,
      label: first.label,
      summary: "",
      note: "",
      steps,
      chain: steps.length > 1
    };
    if (!order.ok) {
      const failed = steps.findIndex((s) => !s.ok);
      order.intent = "unknown";
      order.note = (order.chain ? "Step " + (failed + 1) + " — " : "") + (steps[failed].note || "no usable target.");
      return order;
    }
    order.summary = order.chain
      ? "Chain · " + steps.length + " steps · " + steps.map(stepLabel).join(" → ")
      : first.summary;
    return order;
  }

  // Hosted model turn: one request carries the system prompt, the recent chat
  // and the live simulation snapshot. Actions in the reply are executed on the
  // real drone system; the conversational text is shown in the transcript.
  async function runAssistantTurn(raw) {
    state.aiBusy = true;
    setOrderReply("AI assistant is thinking…", "");
    const pending = addChat("assistant", "Thinking…", { tag: aiProviderLabel(), pending: true });
    try {
      const content = await aiChatCompletion([
        { role: "system", content: buildAiSystemPrompt() },
        ...aiHistory(14)
      ], 700);
      dropChat(pending);
      const payload = parseAssistantPayload(content);
      if (!payload.reply && !payload.actions.length) throw new Error("empty reply");
      if (payload.reply) addChat("assistant", payload.reply, { tag: aiProviderLabel() });
      if (payload.actions.length) {
        const order = orderFromAiActions(payload.actions, state.features);
        if (!order.ok) {
          addChat("assistant", "I could not use that as a drone order: " + (order.note || "no usable target."), { tag: "AI assistant" });
          setOrderReply("Assistant could not execute the order · " + (order.note || "no usable target."), "warn");
        } else {
          dispatchParsedOrder(order, raw, "AI assistant");
          if (order.firstReply) addChat("note", order.firstReply);
          setOrderReply("AI assistant · " + order.summary, order.warn ? "warn" : "ok");
        }
      } else {
        setOrderReply("AI assistant replied · no drone task in that message", "");
      }
      state.aiBusy = false;
      return payload;
    } catch (e) {
      dropChat(pending);
      state.aiBusy = false;
      const detail = e && e.message ? e.message : String(e);
      logEvent("AI assistant · " + aiProviderLabel() + " unavailable (" + detail + ") — local assistant handled the message", "warn");
      addChat("assistant", "I could not reach " + aiProviderLabel() + " (" + detail + "). I have switched this message to the local assistant.", { tag: "AI assistant" });
      setOrderReply("Model unavailable — the local assistant is handling the message.", "warn");
      return respondLocally(raw, { fallback: true });
    }
  }

  // Local mode still chats: greetings and help get a direct answer, orders run
  // through the deterministic parser and are dispatched to the fleet.
  function respondLocally(raw, options) {
    const text = String(raw || "").toLowerCase().trim();
    const fallback = options && options.fallback;
    if (!text) return null;

    if (/^(hi|hello|hey|yo|good (morning|afternoon|evening))\b/.test(text)) {
      addChat("assistant", "Hello. I am the NEXUS AI assistant. I can report on the live fleet and give real orders to the drones. " +
        "Try “what is happening”, “find the survivors”, “send D04 to the fire” or “recall the fleet”.", { tag: "AI assistant" });
      setOrderReply("Local assistant · ask about the fleet or give an order", "");
      return null;
    }
    if (/^(thanks|thank you|cheers|nice)\b/.test(text)) {
      addChat("assistant", "Anytime. The drones are listening for the next order.", { tag: "AI assistant" });
      return null;
    }
    if (/\b(who|what)\s+are\s+you\b|\byour name\b|\bwhat can you do\b/.test(text)) {
      addChat("assistant", ORDER_HELP, { tag: "AI assistant" });
      setOrderReply("Local assistant · help", "");
      return null;
    }

    const order = runOrder(raw);
    if (!order) return null;
    if (order.steps && order.steps.some((step) => step.intent === "help")) {
      addChat("assistant", ORDER_HELP, { tag: "AI assistant" });
      setOrderReply("Local assistant · help", "");
      return order;
    }
    if (!order.ok) {
      addChat("assistant", "I could not turn that into a drone order. " + (order.note || "Name a hazard, a sector, or ask for help.") +
        " You can say “fleet status”, “scan the fire”, “send D04 to the fire” or “recall the fleet”.", { tag: "AI assistant" });
      return order;
    }

    const steps = order.steps.length ? order.steps : [order];
    if (steps.length === 1 && steps[0].intent === "status") {
      addChat("assistant", "Right now: " + (order.firstReply || order.summary) + "." +
        (fallback ? " (Local fallback — the connected model did not answer.)" : ""), { tag: "AI assistant · local" });
      return order;
    }
    const lead = steps.length > 1
      ? "Order received — " + steps.map(stepLabel).join(" → ") + "."
      : "Order received.";
    addChat("assistant", lead + " " + (order.firstReply || order.summary) +
      (fallback ? " (Local fallback — the connected model did not answer.)" : ""), { tag: "AI assistant · local" });
    return order;
  }

  async function testAiConnection() {
    const missing = aiMissingReason();
    if (missing || !aiConfigured()) {
      if (el.aiSettingsStatus) el.aiSettingsStatus.textContent = missing || "Choose a provider and save the settings first.";
      setOrderReply(missing || "Choose a provider and save the settings first.", "warn");
      return;
    }
    if (el.aiTest) el.aiTest.disabled = true;
    const started = typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
    if (el.aiSettingsStatus) el.aiSettingsStatus.textContent = "Testing " + aiProviderLabel() + " · " + state.aiModel + "…";
    try {
      const content = await aiChatCompletion([
        { role: "system", content: "You are a connection test. Reply with the single word READY." },
        { role: "user", content: "ping" }
      ], 20);
      const ms = Math.round((typeof performance !== "undefined" && performance.now ? performance.now() : Date.now()) - started);
      if (el.aiSettingsStatus) {
        el.aiSettingsStatus.textContent = "Connection OK · " + aiProviderLabel() + " · " + state.aiModel + " · " + ms + " ms · answered “" + content.trim().slice(0, 40) + "”";
      }
      setOrderReply("Model connection OK — free-form chat and drone orders are live.", "ok");
    } catch (e) {
      const detail = e && e.message ? e.message : String(e);
      if (el.aiSettingsStatus) el.aiSettingsStatus.textContent = "Connection failed · " + detail;
      setOrderReply("Model connection failed — the local assistant still works.", "warn");
    } finally {
      if (el.aiTest) el.aiTest.disabled = false;
    }
  }

  function sendAssistantMessage(text) {
    const raw = String(text == null ? "" : text).trim();
    if (!raw) {
      setOrderReply("Type a message or an order first.", "warn");
      return null;
    }
    if (state.aiBusy) {
      setOrderReply("The assistant is still working on the last message — wait for it to answer.", "warn");
      return null;
    }
    addChat("user", raw, { tag: "You" });
    if (el.aiOrderInput) {
      el.aiOrderInput.value = "";
      el.aiOrderInput.focus();
    }
    if (aiConfigured()) {
      return runAssistantTurn(raw);
    }
    return respondLocally(raw);
  }

  // Deterministic local order path. Kept separate from the chat turn so the
  // same parser can always be tested and used without any network access.
  function runOrder(text) {
    const raw = String(text == null ? "" : text).trim();
    if (!raw) {
      setOrderReply("Give the assistant an order first — for example “scan the fire with two drones”.", "warn");
      return null;
    }
    if (state.aiBusy) {
      setOrderReply("The assistant is still working on the last message — wait for it to answer.", "warn");
      return null;
    }
    const order = DroneSystemApi.parseOrder(raw, { features: state.features, halfExtent: WORLD.halfExtent });
    return dispatchParsedOrder(order, raw, "AI assistant");
  }

  function drawFeatureGlyph(x, y, size, type, liveState, t, phase) {
    const ctx = state.ctx;
    const glyph = type.glyph;
    const alpha = liveState === "live" ? 1 : liveState === "stale" ? 0.72 : 0.46;
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = type.color;
    ctx.fillStyle = type.color;
    ctx.lineWidth = 1.5;
    ctx.shadowColor = type.color;
    ctx.shadowBlur = liveState === "live" ? 10 : 3;

    if (glyph === "flame") {
      ctx.beginPath();
      ctx.moveTo(0, -size);
      ctx.quadraticCurveTo(size * 0.85, -size * 0.2, size * 0.4, size * 0.75);
      ctx.quadraticCurveTo(0, size * 0.3, -size * 0.4, size * 0.75);
      ctx.quadraticCurveTo(-size * 0.85, -size * 0.2, 0, -size);
      ctx.fill();
    } else if (glyph === "plus") {
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-size * 0.75, 0);
      ctx.lineTo(size * 0.75, 0);
      ctx.moveTo(0, -size * 0.75);
      ctx.lineTo(0, size * 0.75);
      ctx.stroke();
    } else if (glyph === "square") {
      ctx.beginPath();
      ctx.rect(-size * 0.65, -size * 0.65, size * 1.3, size * 1.3);
      ctx.fill();
    } else if (glyph === "wave") {
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.72, 0, TAU);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(-size * 0.25, 0, size * 0.36, -Math.PI / 2, Math.PI / 2);
      ctx.arc(size * 0.25, 0, size * 0.36, Math.PI / 2, -Math.PI / 2);
      ctx.stroke();
    } else if (glyph === "circle") {
      ctx.beginPath();
      ctx.arc(0, 0, size * 0.68, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = alpha * 0.4;
      ctx.beginPath();
      ctx.arc(0, 0, size * (1.1 + 0.15 * Math.sin(t * 1.4 + phase)), 0, TAU);
      ctx.stroke();
    } else if (glyph === "hex") {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = -Math.PI / 2 + (i / 6) * TAU;
        const px = Math.cos(a) * size * 0.8;
        const py = Math.sin(a) * size * 0.8;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    } else if (glyph === "alert") {
      ctx.beginPath();
      ctx.moveTo(0, -size);
      ctx.lineTo(size * 0.9, size * 0.75);
      ctx.lineTo(-size * 0.9, size * 0.75);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#08131f";
      ctx.shadowBlur = 0;
      ctx.font = "bold " + Math.max(8, size * 1.25) + "px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("!", 0, size * 0.1);
    } else {
      ctx.beginPath();
      ctx.moveTo(0, -size * 0.85);
      ctx.lineTo(size * 0.85, 0);
      ctx.lineTo(0, size * 0.85);
      ctx.lineTo(-size * 0.85, 0);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawFeatures(t) {
    if (!state.layers.features) return;
    const ctx = state.ctx;
    const now = performance.now() / 1000;
    const items = [];
    for (const f of state.features) {
      const gh = Math.max(heightAt(f.x, f.z), (state.terrain ? state.terrain.waterLevel : 0) * 0.9);
      const ground = projectPoint({ x: f.x, y: gh + 0.05, z: f.z });
      if (!ground) continue;
      items.push({ f, ground, z: ground.z, gh });
    }
    items.sort((a, b) => b.z - a.z);

    for (const { f, ground, gh } of items) {
      const type = FEATURE_TYPES[f.type] || FEATURE_TYPES.hotspot;
      const live = f.liveState === "live";
      const stale = f.liveState === "stale";
      const highlighted = state.highlightFeature === f.id && now < state.highlightUntil;
      const pulse = 0.5 + 0.5 * Math.sin(t * 1.6 + f.phase);

      const ring = f.r * (1 + (live ? pulse * 0.025 : 0));
      const ptsForRing = ellipsePoints(f.x, f.z, ring, ring, 44);
      const projected = ptsForRing.map((p) => projectPoint({ x: p[0], y: heightAt(p[0], p[1]) + 0.05, z: p[1] }));
      if (projected.every(Boolean)) {
        ctx.beginPath();
        ctx.moveTo(projected[0].x, projected[0].y);
        for (let i = 1; i < projected.length; i++) ctx.lineTo(projected[i].x, projected[i].y);
        ctx.closePath();
        ctx.fillStyle = "rgba(" + type.rgba + ", " + (live ? 0.09 : stale ? 0.045 : 0.025) + ")";
        ctx.fill();
        ctx.strokeStyle = "rgba(" + type.rgba + ", " + (live ? 0.5 : stale ? 0.28 : 0.14) + ")";
        ctx.lineWidth = live ? 1.2 : 1;
        if (!live) ctx.setLineDash([4, 5]);
        ctx.stroke();
        ctx.setLineDash([]);
        if (live) {
          ctx.strokeStyle = "rgba(" + type.rgba + ", " + (0.12 + pulse * 0.16) + ")";
          ctx.beginPath();
          ctx.arc(ground.x, ground.y, f.r * ground.scale * 0.72 + pulse * 14, 0, TAU);
          ctx.stroke();
        }
      }

      const top = projectPoint({ x: f.x, y: gh + 5.0 + (live ? pulse * 0.3 : 0), z: f.z });
      if (!top) continue;
      const beacon = ctx.createLinearGradient(ground.x, ground.y, top.x, top.y);
      beacon.addColorStop(0, "rgba(" + type.rgba + ", " + (live ? 0.32 : 0.1) + ")");
      beacon.addColorStop(1, "rgba(" + type.rgba + ", " + (live ? 0.05 : 0.02) + ")");
      ctx.strokeStyle = beacon;
      ctx.lineWidth = 1;
      ctx.setLineDash(stale || !live ? [3, 4] : []);
      ctx.beginPath();
      ctx.moveTo(ground.x, ground.y);
      ctx.lineTo(top.x, top.y);
      ctx.stroke();
      ctx.setLineDash([]);

      if (highlighted) {
        ctx.strokeStyle = "rgba(" + type.rgba + ", 0.85)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(top.x, top.y, 16 + pulse * 6, 0, TAU);
        ctx.stroke();
      }

      const size = clamp(top.scale * 0.11, 4.4, 9);
      drawFeatureGlyph(top.x, top.y, size, type, f.liveState, t, f.phase);

      if (state.layers.labels) {
        const stateLabel = live ? "LIVE" : stale ? "STALE" : "LOST";
        const label = f.label.toUpperCase() + " · " + stateLabel + " · " + f.confidence + "%";
        ctx.font = "8px 'JetBrains Mono', monospace";
        ctx.textAlign = "center";
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = "rgba(4, 12, 20, 0.62)";
        ctx.fillRect(top.x - tw / 2 - 4, top.y - 22, tw + 8, 12);
        ctx.fillStyle = live
          ? "rgba(" + type.rgba + ", 0.95)"
          : stale
            ? "rgba(251, 191, 36, 0.85)"
            : "rgba(251, 113, 133, 0.8)";
        ctx.fillText(label, top.x, top.y - 13);
      }
    }
  }


  function drawGrid() {
    if (!state.layers.grid) return;
    const ctx = state.ctx;
    const span = WORLD.halfExtent;
    const step = (span * 2) / 12;
    const detail = 1.5 * WORLD.scale;
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(88, 160, 190, 0.12)";
    for (let v = -span; v <= span + 0.001; v += step) {
      // terrain-following grid lines (arena battlefield look)
      let line = [];
      for (let z = -span; z <= span + 0.001; z += detail) line.push({ x: v, y: heightAt(v, z) + 0.04, z });
      ctx.beginPath();
      polyline(line, false);
      ctx.stroke();
      line = [];
      for (let x = -span; x <= span + 0.001; x += detail) line.push({ x, y: heightAt(x, v) + 0.04, z: v });
      ctx.beginPath();
      polyline(line, false);
      ctx.stroke();
    }

    ctx.strokeStyle = "rgba(34, 211, 238, 0.14)";
    ctx.lineWidth = 1;
    for (const radius of [6, 12, 18].map((r) => r * WORLD.scale)) {
      const pts = [];
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * TAU;
        const px = Math.cos(a) * radius, pz = Math.sin(a) * radius;
        pts.push({ x: px, y: heightAt(px, pz) + 0.04, z: pz });
      }
      ctx.beginPath();
      polyline(pts, false);
      ctx.stroke();
    }

    const origin = projectPoint({ x: 0, y: heightAt(0, 0) + 0.04, z: 0 });
    if (origin && state.layers.labels) {
      ctx.fillStyle = "rgba(85, 112, 132, 0.8)";
      ctx.font = "9px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.fillText("SECTOR 04 · BASE GRID", origin.x, origin.y + 26);
    }
  }

  function drawZones(t) {
    const ctx = state.ctx;

    if (state.storm) {
      const x = STORM_X;
      const corners = [
        projectPoint({ x, y: 0, z: -17 }),
        projectPoint({ x, y: 11.5, z: -17 }),
        projectPoint({ x, y: 11.5, z: 17 }),
        projectPoint({ x, y: 0, z: 17 })
      ];
      if (corners.every(Boolean)) {
        ctx.beginPath();
        ctx.moveTo(corners[0].x, corners[0].y);
        for (let i = 1; i < corners.length; i++) ctx.lineTo(corners[i].x, corners[i].y);
        ctx.closePath();
        ctx.fillStyle = "rgba(251, 113, 133, 0.035)";
        ctx.fill();
        ctx.strokeStyle = "rgba(251, 113, 133, 0.28)";
        ctx.lineWidth = 1;
        ctx.setLineDash([5, 7]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = "rgba(251, 113, 133, 0.12)";
        for (let y = 2.5; y < 11; y += 2.6) {
          ctx.beginPath();
          const a = projectPoint({ x, y, z: -17 });
          const b = projectPoint({ x, y, z: 17 });
          if (a && b) {
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
          }
          ctx.stroke();
        }
        const lp = projectPoint({ x, y: 12.4, z: 0 });
        if (lp && state.layers.labels) {
          ctx.fillStyle = "rgba(251, 113, 133, 0.8)";
          ctx.font = "10px 'JetBrains Mono', monospace";
          ctx.textAlign = "center";
          ctx.fillText("STORM PARTITION", lp.x, lp.y);
        }
      }
    }

    if (state.interference) {
      const pts = [];
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * TAU;
        const px = ZONE_POS.x + Math.cos(a) * ZONE_R, pz = ZONE_POS.z + Math.sin(a) * ZONE_R;
        pts.push({ x: px, y: heightAt(px, pz) + 0.08, z: pz });
      }
      ctx.beginPath();
      polyline(pts, true);
      ctx.fillStyle = "rgba(251, 191, 36, 0.055)";
      ctx.fill();
      ctx.strokeStyle = "rgba(251, 191, 36, 0.4)";
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
      const zgh = heightAt(ZONE_POS.x, ZONE_POS.z);
      const c = projectPoint({ x: ZONE_POS.x, y: zgh + 0.1, z: ZONE_POS.z });
      const top = projectPoint({ x: ZONE_POS.x, y: zgh + 2.6, z: ZONE_POS.z });
      if (c && top) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
        ctx.strokeStyle = "rgba(251, 191, 36, " + (0.15 + pulse * 0.2) + ")";
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(top.x, top.y);
        ctx.stroke();
        ctx.fillStyle = "rgba(251, 191, 36, 0.12)";
        ctx.beginPath();
        ctx.arc(top.x, top.y, 6 + pulse * 4, 0, TAU);
        ctx.fill();
        if (state.layers.labels) {
          ctx.fillStyle = "rgba(251, 191, 36, 0.85)";
          ctx.font = "9px 'JetBrains Mono', monospace";
          ctx.textAlign = "center";
          ctx.fillText("INTERFERENCE", c.x, c.y + 16);
        }
      }
    }
  }

  function drawBeam() {
    if (!state.main.active) return;
    const ctx = state.ctx;
    const a = projectPoint({ x: MAIN_POS.x, y: MAIN_POS.y + 0.1, z: MAIN_POS.z });
    const b = projectPoint({ x: BKUP_POS.x, y: BKUP_POS.y + 0.1, z: BKUP_POS.z });
    if (!a || !b) return;
    const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    g.addColorStop(0, "rgba(34, 211, 238, 0.36)");
    g.addColorStop(0.5, "rgba(34, 211, 238, 0.08)");
    g.addColorStop(1, "rgba(167, 139, 250, 0.3)");
    ctx.strokeStyle = g;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const post of [MAIN_POS, BKUP_POS]) {
      const pts = [];
      for (let i = 0; i <= 40; i++) {
        const ang = (i / 40) * TAU;
        const px = post.x + Math.cos(ang) * 2.7 * WORLD.scale;
        const pz = post.z + Math.sin(ang) * 2.7 * WORLD.scale;
        pts.push({ x: px, y: heightAt(px, pz) + 0.06, z: pz });
      }
      ctx.beginPath();
      polyline(pts, true);
      ctx.strokeStyle = "rgba(103, 232, 249, 0.18)";
      ctx.setLineDash([3, 6]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  function drawCoverage() {
    if (!state.layers.coverage) return;
    const ctx = state.ctx;
    for (const d of state.activeDrones) {
      const pts = [];
      for (let i = 0; i <= 28; i++) {
        const a = (i / 28) * TAU;
        const px = d.pos.x + Math.cos(a) * 3.4, pz = d.pos.z + Math.sin(a) * 3.4;
        pts.push({ x: px, y: heightAt(px, pz) + 0.05, z: pz });
      }
      ctx.beginPath();
      polyline(pts, true);
      ctx.fillStyle = d.group ? "rgba(251, 191, 36, 0.025)" : "rgba(34, 211, 238, 0.025)";
      ctx.fill();
      ctx.strokeStyle = d.group ? "rgba(251, 191, 36, 0.13)" : "rgba(34, 211, 238, 0.13)";
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  function drawLinks() {
    if (!state.layers.links) return;
    const ctx = state.ctx;
    const base = [];
    const local = [];
    const tree = [];
    const command = [];

    for (const e of state.edges) {
      const a = projectPoint(nodeById(e.a).pos);
      const b = projectPoint(nodeById(e.b).pos);
      if (!a || !b) continue;
      if (e.kind === "main" || e.kind === "backup") {
        command.push([a, b, e]);
      } else if (e.tree) {
        tree.push([a, b, e]);
      } else if (e.local) {
        local.push([a, b, e]);
      } else {
        base.push([a, b, e]);
      }
    }

    ctx.lineCap = "round";
    ctx.strokeStyle = "rgba(70, 150, 183, 0.16)";
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    for (const [a, b] of base) {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();

    ctx.strokeStyle = "rgba(251, 191, 36, 0.26)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const [a, b] of local) {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();

    ctx.save();
    ctx.shadowColor = "rgba(34, 211, 238, 0.65)";
    ctx.shadowBlur = 5;
    ctx.strokeStyle = "rgba(103, 232, 249, 0.48)";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (const [a, b] of tree) {
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    ctx.restore();

    // Coordinator commands use a distinct dashed amber channel.
    if (command.length) {
      ctx.save();
      ctx.setLineDash([7, 4]);
      ctx.lineDashOffset = -((state.time * 8) % 11);
      ctx.strokeStyle = "rgba(255, 209, 102, 0.72)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (const [a, b] of command) {
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Severed links remain visible as broken, dashed red traces.
    ctx.save();
    ctx.setLineDash([6, 5]);
    ctx.strokeStyle = "rgba(251, 113, 133, 0.32)";
    ctx.lineWidth = 1.1;
    for (const s of state.severed) {
      const na = nodeById(s.a);
      const nb = nodeById(s.b);
      if (!na || !nb) continue;
      const a = projectPoint(na.pos);
      const b = projectPoint(nb.pos);
      if (!a || !b) continue;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      ctx.setLineDash([]);
      ctx.strokeStyle = "rgba(251, 113, 133, 0.75)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(mx - 3, my - 3);
      ctx.lineTo(mx + 3, my + 3);
      ctx.moveTo(mx + 3, my - 3);
      ctx.lineTo(mx - 3, my + 3);
      ctx.stroke();
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = "rgba(251, 113, 133, 0.32)";
      ctx.lineWidth = 1.1;
    }
    ctx.restore();
  }

  function drawGroupHalos() {
    if (!state.groups.length) return;
    const ctx = state.ctx;
    for (const g of state.groups) {
      const pts = g.members
        .map((id) => projectPoint(state.drones.find((d) => d.id === id).pos))
        .filter(Boolean);
      if (pts.length < 2) continue;
      let cx = 0;
      let cy = 0;
      for (const p of pts) {
        cx += p.x;
        cy += p.y;
      }
      cx /= pts.length;
      cy /= pts.length;
      let maxR = 0;
      for (const p of pts) maxR = Math.max(maxR, Math.hypot(p.x - cx, p.y - cy));
      const pulse = 0.5 + 0.5 * Math.sin(state.time * 1.6 + g.id);
      ctx.save();
      ctx.strokeStyle = "rgba(251, 191, 36, " + (0.1 + pulse * 0.1) + ")";
      ctx.setLineDash([4, 8]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, maxR + 18, 0, TAU);
      ctx.stroke();
      ctx.restore();
      if (state.layers.labels) {
        ctx.fillStyle = "rgba(251, 191, 36, 0.65)";
        ctx.font = "8px 'JetBrains Mono', monospace";
        ctx.textAlign = "center";
        ctx.fillText("LOCAL GROUP " + g.id, cx, cy - maxR - 24);
      }
    }
  }

  function drawPacket(p, t) {
    const na = nodeById(p.a);
    const nb = nodeById(p.b);
    if (!na || !nb) return;
    const pa = projectPoint(na.pos);
    const pb = projectPoint(nb.pos);
    if (!pa || !pb) return;
    let k = clamp((state.time - p.born) / p.dur, 0, 1);
    k = k * k * (3 - 2 * k);
    if (p.dir) k = 1 - k;
    const x = lerp(pa.x, pb.x, k);
    const y = lerp(pa.y, pb.y, k);
    const ctx = state.ctx;
    const color = packetColor(p);
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const back = clamp(k - 0.06, 0, 1);
    ctx.lineTo(lerp(pa.x, pb.x, p.dir ? 1 - back : back), lerp(pa.y, pb.y, p.dir ? 1 - back : back));
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 9;
    ctx.beginPath();
    ctx.arc(x, y, p.size, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  function drawObservations(t) {
    if (!state.layers.observations) return;
    const ctx = state.ctx;
    for (const d of state.activeDrones) {
      const p = projectPoint({ x: d.pos.x, y: d.pos.y + 0.95, z: d.pos.z });
      if (!p) continue;
      const color = d.status === "connected" ? C.green : d.status === "delayed" ? C.amber : C.red;
      const pulse = (t * 0.55 + d.idx * 0.37) % 1;
      ctx.save();
      ctx.globalAlpha = (1 - pulse) * 0.4;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4 + pulse * 12, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - 3.4);
      ctx.lineTo(p.x + 3.4, p.y);
      ctx.lineTo(p.x, p.y + 3.4);
      ctx.lineTo(p.x - 3.4, p.y);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  /* ============================================================
     Node rendering
     ============================================================ */

  function drawDrone(d, t) {
    const ctx = state.ctx;
    const p = projectPoint(d.pos);
    if (!p) return;
    const halo = clamp(p.scale * 0.9, 7, 30);
    state.screenNodes.push({ id: d.id, x: p.x, y: p.y, r: Math.max(11, halo), kind: "drone" });

    if (d.failed) {
      ctx.save();
      ctx.strokeStyle = "rgba(251, 113, 133, 0.25)";
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, halo, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = "rgba(251, 113, 133, 0.85)";
      ctx.lineWidth = 1.6;
      const s = Math.max(4, halo * 0.32);
      ctx.beginPath();
      ctx.moveTo(p.x - s, p.y - s);
      ctx.lineTo(p.x + s, p.y + s);
      ctx.moveTo(p.x + s, p.y - s);
      ctx.lineTo(p.x - s, p.y + s);
      ctx.stroke();
      if (state.layers.labels) {
        ctx.fillStyle = "rgba(251, 113, 133, 0.75)";
        ctx.font = "9px 'JetBrains Mono', monospace";
        ctx.textAlign = "center";
        ctx.fillText(d.id + " · LOST", p.x, p.y + halo + 13);
      }
      ctx.restore();
      return;
    }

    const color = d.leader ? C.amber : d.connected ? C.cyan2 : C.amber;
    const selected = state.selected === d.id;
    const hovered = state.hover === d.id;

    ctx.save();
    const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, halo * 1.2);
    glow.addColorStop(0, d.leader ? "rgba(251,191,36,0.3)" : "rgba(34,211,238,0.24)");
    glow.addColorStop(0.55, d.leader ? "rgba(251,191,36,0.06)" : "rgba(34,211,238,0.05)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(p.x, p.y, halo * 1.2, 0, TAU);
    ctx.fill();

    if (selected || hovered) {
      ctx.strokeStyle = selected ? "rgba(103, 232, 249, 0.9)" : "rgba(103, 232, 249, 0.35)";
      ctx.lineWidth = 1.2;
      ctx.setLineDash(selected ? [4, 4] : []);
      ctx.lineDashOffset = selected ? -t * 12 : 0;
      ctx.beginPath();
      ctx.arc(p.x, p.y, halo + 4, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      if (selected) {
        const tick = halo + 10;
        ctx.strokeStyle = "rgba(103, 232, 249, 0.65)";
        ctx.beginPath();
        for (let k = 0; k < 4; k++) {
          const ang = (k / 4) * TAU + Math.PI / 4;
          const sx = p.x + Math.cos(ang) * tick;
          const sy = p.y + Math.sin(ang) * tick;
          ctx.moveTo(sx, sy);
          ctx.lineTo(p.x + Math.cos(ang) * (tick + 4), p.y + Math.sin(ang) * (tick + 4));
        }
        ctx.stroke();
      }
    }

    const rot = t * 0.35 + d.idx * 0.7;
    const arm = halo * 0.72;
    ctx.strokeStyle = d.leader ? "rgba(253, 230, 138, 0.75)" : "rgba(165, 243, 252, 0.65)";
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    for (let k = 0; k < 4; k++) {
      const a = rot + (k / 4) * TAU + Math.PI / 4;
      const ex = p.x + Math.cos(a) * arm;
      const ey = p.y + Math.sin(a) * arm;
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(ex, ey);
    }
    ctx.stroke();

    ctx.fillStyle = "rgba(103, 232, 249, 0.16)";
    for (let k = 0; k < 4; k++) {
      const a = rot + (k / 4) * TAU + Math.PI / 4;
      ctx.beginPath();
      ctx.arc(p.x + Math.cos(a) * arm, p.y + Math.sin(a) * arm, Math.max(1.6, halo * 0.16), 0, TAU);
      ctx.fill();
    }

    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 12;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(2.6, halo * 0.3), 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;

    if (d.leader) {
      ctx.strokeStyle = "rgba(251, 191, 36, 0.75)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, halo + 9, 0, TAU);
      ctx.stroke();
    }

    if (state.layers.labels) {
      ctx.textAlign = "center";
      ctx.font = "9px 'JetBrains Mono', monospace";
      ctx.fillStyle = d.leader ? "rgba(253, 230, 138, 0.95)" : d.connected ? "rgba(200, 240, 250, 0.82)" : "rgba(251, 191, 36, 0.85)";
      ctx.fillText(d.id, p.x, p.y + halo + 14);
      if (d.leader) {
        ctx.font = "7px 'JetBrains Mono', monospace";
        ctx.fillStyle = "rgba(251, 191, 36, 0.7)";
        ctx.fillText("LOCAL LEAD", p.x, p.y - halo - 9);
      }
    }
    ctx.restore();
  }

  function drawCoordinator(id, t) {
    const ctx = state.ctx;
    const isMain = id === "MAIN";
    const active = isMain ? state.main.active : state.backup.active;
    const pos = isMain ? MAIN_POS : BKUP_POS;
    const p = projectPoint(pos);
    if (!p) return;
    const R = clamp(p.scale * (isMain ? 1.05 : 0.8), 9, 46);
    state.screenNodes.push({ id, x: p.x, y: p.y, r: Math.max(14, R * 1.1), kind: "coordinator" });

    ctx.save();
    if (!active) {
      ctx.strokeStyle = "rgba(251, 113, 133, 0.5)";
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      polygonPath(p.x, p.y, R * 0.8, 6, Math.PI / 6);
      ctx.stroke();
      ctx.setLineDash([]);
      const s = Math.max(5, R * 0.35);
      ctx.strokeStyle = "rgba(251, 113, 133, 0.9)";
      ctx.beginPath();
      ctx.moveTo(p.x - s, p.y - s);
      ctx.lineTo(p.x + s, p.y + s);
      ctx.moveTo(p.x + s, p.y - s);
      ctx.lineTo(p.x - s, p.y + s);
      ctx.stroke();
      if (state.layers.labels) {
        ctx.fillStyle = "rgba(251, 113, 133, 0.85)";
        ctx.font = "9px 'JetBrains Mono', monospace";
        ctx.textAlign = "center";
        ctx.fillText(isMain ? "MAIN POST · OFFLINE" : "BACKUP POST · OFFLINE", p.x, p.y + R + 15);
      }
      if (isMain && state.handoverTimer > 0) {
        ctx.fillStyle = "rgba(251, 191, 36, 0.9)";
        ctx.font = "8px 'JetBrains Mono', monospace";
        ctx.fillText("FAILOVER IN " + state.handoverTimer.toFixed(1) + "s", p.x, p.y + R + 28);
      }
      ctx.restore();
      return;
    }

    const color = isMain ? C.cyan : C.violet;
    const rgba = isMain ? "34, 211, 238" : "167, 139, 250";
    const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, R * 2.4);
    glow.addColorStop(0, "rgba(" + rgba + ", 0.32)");
    glow.addColorStop(0.5, "rgba(" + rgba + ", 0.07)");
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(p.x, p.y, R * 2.4, 0, TAU);
    ctx.fill();

    ctx.strokeStyle = "rgba(" + rgba + ", 0.28)";
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 6]);
    ctx.lineDashOffset = t * 8;
    ctx.beginPath();
    ctx.arc(p.x, p.y, R * 1.55, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = "rgba(" + rgba + ", 0.55)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    polygonPath(p.x, p.y, R * 0.92, 6, Math.PI / 6);
    ctx.stroke();
    ctx.fillStyle = isMain ? "rgba(7, 30, 44, 0.92)" : "rgba(20, 17, 38, 0.92)";
    ctx.fill();

    ctx.fillStyle = "rgba(" + rgba + ", 0.16)";
    ctx.beginPath();
    polygonPath(p.x, p.y, R * 0.62, 6, Math.PI / 6);
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    polygonPath(p.x, p.y, R * 0.62, 6, Math.PI / 6);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(2, R * 0.13), 0, TAU);
    ctx.fill();
    ctx.shadowBlur = 0;

    for (let k = 0; k < 3; k++) {
      const a = t * 0.8 + (k / 3) * TAU;
      const ox = p.x + Math.cos(a) * R * 1.55;
      const oy = p.y + Math.sin(a) * R * 1.55;
      ctx.fillStyle = "rgba(" + rgba + ", 0.7)";
      ctx.beginPath();
      ctx.arc(ox, oy, Math.max(1.2, R * 0.07), 0, TAU);
      ctx.fill();
    }

    if (state.layers.labels) {
      ctx.textAlign = "center";
      ctx.font = "9px 'JetBrains Mono', monospace";
      ctx.fillStyle = isMain ? "rgba(165, 243, 252, 0.9)" : "rgba(196, 181, 253, 0.9)";
      ctx.fillText(isMain ? "MAIN · START" : "BACKUP · END", p.x, p.y + R + 17);
      if (state.acting === id) {
        ctx.font = "7px 'JetBrains Mono', monospace";
        ctx.fillStyle = isMain ? "rgba(52, 211, 153, 0.9)" : "rgba(52, 211, 153, 0.9)";
        ctx.fillText("ACTING COORDINATOR", p.x, p.y - R - 14);
      }
    }
    ctx.restore();
  }

  function polygonPath(cx, cy, radius, sides, rotation) {
    for (let i = 0; i < sides; i++) {
      const a = rotation + (i / sides) * TAU;
      const x = cx + Math.cos(a) * radius;
      const y = cy + Math.sin(a) * radius;
      if (i === 0) state.ctx.moveTo(x, y);
      else state.ctx.lineTo(x, y);
    }
    state.ctx.closePath();
  }

  /* ============================================================
     Command view
     ============================================================ */

  function renderCommand(t) {
    drawBackdrop(t);
    drawMapGround(t);
    drawGrid();
    drawBeam();
    drawCoverage();
    drawZones(t);
    if (state.layers.links) drawLinks();

    if (state.layers.packets) {
      for (const packet of state.packets) drawPacket(packet, t);
    }

    drawFeatures(t);
    drawGroupHalos();
    drawObservations(t);

    state.screenNodes = [];
    const drawable = [];
    const pm = projectPoint(MAIN_POS);
    if (pm) drawable.push({ kind: "main", z: pm.z });
    const pb = projectPoint(BKUP_POS);
    if (pb) drawable.push({ kind: "backup", z: pb.z });
    for (const d of state.drones) {
      const p = projectPoint(d.pos);
      if (p) drawable.push({ kind: "drone", d, z: p.z });
    }
    drawable.sort((a, b) => b.z - a.z);
    for (const item of drawable) {
      if (item.kind === "drone") drawDrone(item.d, t);
      else drawCoordinator(item.kind === "main" ? "MAIN" : "BKUP", t);
    }

    drawStageHud(t);
  }

  function drawStageHud(t) {
    const ctx = state.ctx;
    const W = state.W;
    const H = state.H;
    ctx.save();
    ctx.strokeStyle = "rgba(103, 232, 249, 0.16)";
    ctx.lineWidth = 1;
    const m = 12;
    const len = 16;
    ctx.beginPath();
    ctx.moveTo(m, m + len);
    ctx.lineTo(m, m);
    ctx.lineTo(m + len, m);
    ctx.moveTo(W - m - len, m);
    ctx.lineTo(W - m, m);
    ctx.lineTo(W - m, m + len);
    ctx.moveTo(m, H - m - len);
    ctx.lineTo(m, H - m);
    ctx.lineTo(m + len, H - m);
    ctx.moveTo(W - m - len, H - m);
    ctx.lineTo(W - m, H - m);
    ctx.lineTo(W - m, H - m - len);
    ctx.stroke();

    const map = currentMap();
    const sit = currentSituation();
    ctx.textAlign = "right";
    ctx.font = "8px 'JetBrains Mono', monospace";
    ctx.fillStyle = map.palette.edge;
    ctx.fillText(map.label.toUpperCase() + " · " + sit.label.toUpperCase(), W - 18, 21);

    if (state.layers.grid) {
      ctx.fillStyle = "rgba(85, 112, 132, 0.65)";
      ctx.font = "8px 'JetBrains Mono', monospace";
      ctx.textAlign = "right";
      ctx.fillText(map.place.toUpperCase(), W - 18, H - 20);
      ctx.textAlign = "left";
      ctx.fillText("SIMULATED / SOFTWARE ONLY", 18, H - 20);
    }
    ctx.restore();
  }


  /* ============================================================
     Network topology view
     ============================================================ */

  function renderTopology(t) {
    const ctx = state.ctx;
    const W = state.W;
    const H = state.H;
    drawBackdrop(t);

    // subtle background dot grid
    ctx.fillStyle = "rgba(103, 232, 249, 0.06)";
    for (let x = 20; x < W; x += 26) {
      for (let y = 20; y < H; y += 26) {
        ctx.fillRect(x, y, 1, 1);
      }
    }

    const cx = W / 2;
    const cy = H / 2;
    const layout = new Map();
    const activeId = state.acting;
    const centerId = activeId || (state.backup.active ? "BKUP" : state.main.active ? "MAIN" : null);

    if (centerId) layout.set(centerId, { x: cx, y: cy });
    const other = centerId === "MAIN" ? "BKUP" : centerId === "BKUP" ? "MAIN" : null;
    if (other && (other === "MAIN" ? state.main.active : state.backup.active)) {
      layout.set(other, {
        x: cx - Math.min(88, W * 0.13),
        y: cy - Math.min(92, H * 0.2)
      });
    }

    const active = state.activeDrones;
    const buckets = new Map();
    for (const d of active) {
      if (d.connected && d.hops != null && d.hops > 0) {
        if (!buckets.has(d.hops)) buckets.set(d.hops, []);
        buckets.get(d.hops).push(d);
      }
    }
    const hopLevels = Array.from(buckets.keys()).sort((a, b) => a - b);
    const maxR = Math.min(W * 0.43, H * 0.38);
    const baseR = Math.min(94, maxR * 0.42);
    const span = Math.max(1, hopLevels.length);
    hopLevels.forEach((hop, hi) => {
      const radius = Math.min(maxR, baseR + (hi + 1) * Math.max(50, (maxR - baseR) / span));
      const list = buckets.get(hop).slice().sort((a, b) => a.idx - b.idx);
      list.forEach((d, i) => {
        const angle = -Math.PI / 2 + ((i + 0.5) / list.length) * TAU + hop * 0.33;
        layout.set(d.id, {
          x: cx + Math.cos(angle) * radius,
          y: cy + Math.sin(angle) * radius
        });
      });
    });

    const outer = Math.min(Math.max(maxR + 34, 150), Math.min(W, H) / 2 - 24);
    if (state.groups.length) {
      state.groups.forEach((g, gi) => {
        const base = -Math.PI / 2 + ((gi + 0.5) / state.groups.length) * TAU;
        const arc = TAU * 0.78;
        const step = Math.min(0.45, arc / Math.max(3, g.members.length));
        g.members.forEach((id, mi) => {
          const angle = base + (mi - (g.members.length - 1) / 2) * step;
          layout.set(id, {
            x: cx + Math.cos(angle) * outer,
            y: cy + Math.sin(angle) * outer
          });
        });
      });
    }

    const failed = state.drones.filter((d) => d.failed);
    failed.forEach((d, i) => {
      const angle = Math.PI * 0.62 + (i - (failed.length - 1) / 2) * 0.22;
      layout.set(d.id, {
        x: cx + Math.cos(angle) * (outer - 4),
        y: cy + Math.sin(angle) * (outer - 4)
      });
    });

    // Ensure every active drone has a visible coordinate.
    for (const d of active) {
      if (!layout.has(d.id)) {
        const angle = (d.idx / CFG.count) * TAU - Math.PI / 2;
        layout.set(d.id, {
          x: cx + Math.cos(angle) * outer,
          y: cy + Math.sin(angle) * outer
        });
      }
    }

    // Hop rings
    ctx.save();
    hopLevels.forEach((hop, hi) => {
      const radius = Math.min(maxR, baseR + (hi + 1) * Math.max(50, (maxR - baseR) / span));
      ctx.strokeStyle = "rgba(103, 232, 249, 0.11)";
      ctx.setLineDash([3, 6]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      const a = -Math.PI / 2 + 0.55 + hi * 0.2;
      ctx.fillStyle = "rgba(85, 112, 132, 0.8)";
      ctx.font = "8px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.fillText("HOP " + hop, cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
    });

    // Coordinator centre marker
    if (!centerId) {
      ctx.fillStyle = "rgba(251, 113, 133, 0.14)";
      ctx.strokeStyle = "rgba(251, 113, 133, 0.6)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, 28, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "rgba(251, 113, 133, 0.85)";
      ctx.font = "8px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.fillText("NO CENTRAL", cx, cy - 2);
      ctx.fillText("COORDINATOR", cx, cy + 8);
    }
    ctx.restore();

    // Links
    const drawTopoEdge = (a, b, color, width, dash, glow) => {
      ctx.save();
      if (dash) ctx.setLineDash(dash);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      if (glow) {
        ctx.shadowColor = color;
        ctx.shadowBlur = glow;
      }
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    };

    if (state.layers.links) {
      for (const e of state.edges) {
        const a = layout.get(e.a);
        const b = layout.get(e.b);
        if (!a || !b) continue;
        if (e.kind === "main" || e.kind === "backup") drawTopoEdge(a, b, "rgba(255, 209, 102, 0.7)", 1.5, [6, 4], 0);
        else if (e.tree) drawTopoEdge(a, b, "rgba(103, 232, 249, 0.55)", 1.4, null, 5);
        else if (e.local) drawTopoEdge(a, b, "rgba(251, 191, 36, 0.3)", 1.1, null, 0);
        else drawTopoEdge(a, b, "rgba(70, 150, 183, 0.18)", 1, null, 0);
      }
      for (const s of state.severed) {
        const a = layout.get(s.a);
        const b = layout.get(s.b);
        if (a && b) drawTopoEdge(a, b, "rgba(251, 113, 133, 0.45)", 1.1, [5, 5], 0);
      }
    }

    // Packets
    if (state.layers.packets) {
      for (const p of state.packets) {
        const a = layout.get(p.a);
        const b = layout.get(p.b);
        if (!a || !b) continue;
        let k = clamp((state.time - p.born) / p.dur, 0, 1);
        k = k * k * (3 - 2 * k);
        if (p.dir) k = 1 - k;
        const x = lerp(a.x, b.x, k);
        const y = lerp(a.y, b.y, k);
        const color = packetColor(p);
        ctx.save();
        ctx.fillStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(x, y, 2.2, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }

    // Nodes
    state.screenNodes = [];
    const dronePositions = [];
    for (const d of active) {
      const p = layout.get(d.id);
      if (!p) continue;
      dronePositions.push({ d, p });
    }
    // Failed drones first so live nodes sit on top.
    for (const d of failed) {
      const p = layout.get(d.id);
      if (!p) continue;
      ctx.save();
      ctx.strokeStyle = "rgba(251, 113, 133, 0.45)";
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 13, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = "rgba(251, 113, 133, 0.9)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(p.x - 5, p.y - 5);
      ctx.lineTo(p.x + 5, p.y + 5);
      ctx.moveTo(p.x + 5, p.y - 5);
      ctx.lineTo(p.x - 5, p.y + 5);
      ctx.stroke();
      ctx.fillStyle = "rgba(251, 113, 133, 0.8)";
      ctx.font = "8px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.fillText(d.id + " · LOST", p.x, p.y + 27);
      ctx.restore();
      state.screenNodes.push({ id: d.id, x: p.x, y: p.y, r: 16, kind: "drone" });
    }

    for (const { d, p } of dronePositions) {
      const selected = state.selected === d.id;
      const hovered = state.hover === d.id;
      const color = d.connected ? C.cyan2 : C.amber;
      ctx.save();
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 27);
      glow.addColorStop(0, (d.leader ? "rgba(251,191,36,0.25)" : "rgba(34,211,238,0.2)"));
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 27, 0, TAU);
      ctx.fill();

      ctx.fillStyle = "#071a26";
      ctx.strokeStyle = d.leader ? C.amber : color;
      ctx.lineWidth = selected ? 2 : 1.3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 14, 0, TAU);
      ctx.fill();
      ctx.stroke();

      // battery arc
      const battery = clamp(d.battery / 100, 0, 1);
      ctx.strokeStyle = battery < 0.32 ? C.amber : "rgba(45, 212, 191, 0.7)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 18, -Math.PI / 2, -Math.PI / 2 + TAU * battery);
      ctx.stroke();

      ctx.fillStyle = d.connected ? "#d9fbff" : "#fde68a";
      ctx.font = "600 8px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(d.id, p.x, p.y + 0.5);

      ctx.textBaseline = "alphabetic";
      ctx.font = "7px 'JetBrains Mono', monospace";
      ctx.fillStyle = d.leader ? "rgba(253, 230, 138, 0.9)" : "rgba(124, 152, 172, 0.85)";
      ctx.fillText(
        d.leader ? "LOCAL LEAD" : d.connected ? d.hops + " HOP" + (d.hops === 1 ? "" : "S") : "DELAYED",
        p.x,
        p.y + 31
      );

      if (selected || hovered) {
        ctx.strokeStyle = selected ? "rgba(103, 232, 249, 0.9)" : "rgba(103, 232, 249, 0.35)";
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.lineDashOffset = selected ? -t * 10 : 0;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 23, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
      state.screenNodes.push({ id: d.id, x: p.x, y: p.y, r: 18, kind: "drone" });
    }

    for (const id of ["MAIN", "BKUP"]) {
      const p = layout.get(id);
      if (!p) continue;
      const isMain = id === "MAIN";
      const active = isMain ? state.main.active : state.backup.active;
      if (!active) continue;
      const acting = state.acting === id;
      const color = isMain ? C.cyan : C.violet;
      const rgba = isMain ? "34, 211, 238" : "167, 139, 250";
      ctx.save();
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, 50);
      glow.addColorStop(0, "rgba(" + rgba + ", 0.28)");
      glow.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 50, 0, TAU);
      ctx.fill();

      ctx.fillStyle = "#06141f";
      ctx.strokeStyle = "rgba(" + rgba + ", 0.9)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 24, 0, TAU);
      ctx.fill();
      ctx.stroke();

      ctx.strokeStyle = "rgba(" + rgba + ", 0.45)";
      ctx.setLineDash([2, 5]);
      ctx.lineDashOffset = t * 6;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 31, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = color;
      ctx.font = "600 7px 'JetBrains Mono', monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(isMain ? "MAIN" : "BKUP", p.x, p.y);
      ctx.textBaseline = "alphabetic";
      ctx.font = "7px 'JetBrains Mono', monospace";
      ctx.fillStyle = "rgba(" + rgba + ", 0.9)";
      ctx.fillText(acting ? "ACTING COORDINATOR" : "STANDBY REPLICA", p.x, p.y + 44);
      if (selectedFor(state.selected, id)) {
        ctx.strokeStyle = "rgba(103, 232, 249, 0.9)";
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 37, 0, TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
      state.screenNodes.push({ id, x: p.x, y: p.y, r: 28, kind: "coordinator" });
    }

    // HUD
    ctx.save();
    ctx.fillStyle = "rgba(85, 112, 132, 0.75)";
    ctx.font = "8px 'JetBrains Mono', monospace";
    ctx.textAlign = "left";
    drawCoverageMap();
    ctx.fillText("RINGS = DISTANCE IN HOPS FROM ACTIVE COORDINATOR", 18, H - 20);
    ctx.textAlign = "right";
    ctx.fillText(
      active.length + " ACTIVE NODES · " + state.edges.length + " LINKS",
      W - 18,
      H - 20
    );
    ctx.restore();
  }

  function selectedFor(selected, id) {
    return selected === id;
  }


  /* ============================================================
     Camera, pointer interaction, input
     ============================================================ */

  function angleLerp(a, b, t) {
    const d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
    return a + d * t;
  }

  function updateCamera(dt) {
    const cam = state.camera;
    const goal = state.camGoal;
    if (goal.auto && !state.dragging) goal.yaw += dt * 0.45;
    // Self-heal sessions parked at the old flat horizon: never stay below 0.22.
    goal.pitch = clamp(goal.pitch, 0.22, 1.52);
    const k = Math.min(1, dt * 8);
    cam.yaw = angleLerp(cam.yaw, goal.yaw, k);
    cam.pitch = lerp(cam.pitch, goal.pitch, k);
    cam.dist = lerp(cam.dist, goal.dist, k);
    for (let i = 0; i < 3; i++) cam.target[i] = lerp(cam.target[i], goal.target[i], k);
  }

  function cancelAuto() {
    state.camGoal.auto = false;
    state.camera.auto = false;
    $$("[data-camera]").forEach((b) => b.classList.remove("is-active"));
  }

  function orbitCamera(dx, dy) {
    // Grab-the-world: the scene follows the cursor, so dragging right turns
    // the view right and dragging left turns it left. Horizontal drags orbit,
    // vertical drags tilt, and both axes respond on every drag — a diagonal
    // drag never silently loses one of them.
    //
    // ~0.011 rad/px: a single drag across the canvas (~570 px) covers a
    // full 360° orbit without re-grabbing. The low pitch end is clamped at
    // 0.22 rad so the camera never drops to the flat horizon where the
    // battlefield disappears edge-on.
    state.camGoal.yaw += dx * 0.011;
    state.camGoal.pitch = clamp(state.camGoal.pitch - dy * 0.004, 0.22, 1.52);
    state.camera.yaw = state.camGoal.yaw;
    state.camera.pitch = state.camGoal.pitch;
  }

  function panCamera(dx, dy) {
    const cam3 = state.three && state.three.camera;
    // Metres per pixel at the distance the target is actually viewed from. The
    // rig's `dist` is not that distance (the camera sits further back than the
    // goal radius), and a tuned constant got the scale wrong at every zoom, so it
    // is taken from the live camera and the same vertical FOV the renderer uses.
    const t = state.camGoal.target;
    const depth = cam3 && cam3.position
      ? Math.max(1, Math.hypot(cam3.position.x - t[0], cam3.position.y - t[1], cam3.position.z - t[2]))
      : state.camGoal.dist;
    const fovRad = ((cam3 ? cam3.fov : 42) * Math.PI) / 180;
    const k = (2 * depth * Math.tan(fovRad / 2)) / (state.H || 380);
    // Screen-plane pan: take the camera's own right and up axes straight from its
    // world matrix so the drag follows the view at any yaw and pitch, and move the
    // rig by the world size of the drag at the target's depth. Hand-rolled trig
    // here had the yaw sign reflected, so the scene sheared sideways instead of
    // following the cursor (only ~27% of the drag landed at the default angle).
    let rx, rz, ux, uy, uz;
    const m = cam3 && cam3.matrixWorld && cam3.matrixWorld.elements;
    if (m) {
      rx = m[0]; rz = m[2];
      ux = m[4]; uy = m[5]; uz = m[6];
    } else {
      const cy = Math.cos(state.camGoal.yaw);
      const sy = Math.sin(state.camGoal.yaw);
      const cp = Math.cos(state.camGoal.pitch);
      const sp = Math.sin(state.camGoal.pitch);
      rx = cy; rz = -sy;
      ux = sp * sy; uy = cp; uz = -sp * cy;
    }
    const limit = (WORLD.halfExtent || 39) * 1.2;
    state.camGoal.target[0] = clamp(t[0] - dx * k * rx + dy * k * ux, -limit, limit);
    state.camGoal.target[1] = clamp(t[1] + dy * k * uy, 0, 60);
    state.camGoal.target[2] = clamp(t[2] - dx * k * rz + dy * k * uz, -limit, limit);
    state.camera.target[0] = state.camGoal.target[0];
    state.camera.target[1] = state.camGoal.target[1];
    state.camera.target[2] = state.camGoal.target[2];
  }

  function pickAt(clientX, clientY) {
    if (state.view === "command" && threeAvailable()) {
      const hit = pickAtThree(clientX, clientY);
      if (hit) return hit;
    }
    const canvas = state.canvas;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let best = null;
    for (const n of state.screenNodes) {
      const d = Math.hypot(n.x - x, n.y - y);
      if (d <= n.r + 6 && (!best || d < best.d)) best = { id: n.id, d };
    }
    return best ? best.id : null;
  }

  function updateHover(e) {
    if (state.dragging) return;
    const id = pickAt(e.clientX, e.clientY);
    if (state.hover !== id) state.hover = id;
    const active = state.view === "command" && threeAvailable() ? state.canvas3d : state.canvas;
    if (active) active.style.cursor = id ? "pointer" : "";
    else if (state.canvas) state.canvas.style.cursor = id ? "pointer" : "";
  }

  function hideCanvasHint() {
    if (el.canvasHint) el.canvasHint.classList.add("is-hidden");
  }

  function bindCanvasInput() {
    for (const c of [state.canvas, state.canvas3d]) {
      if (c) attachCanvasInput(c);
    }
  }

  function attachCanvasInput(canvas) {
    if (!canvas) return;
    // pointerId -> last position. The gesture belongs to the pointer that went
    // down first: a second finger must not reclassify a pan as an orbit, and a
    // stale button from an earlier gesture must not leak into the next one.
    const pointers = new Map();
    let gestureButton = 0;

    canvas.addEventListener("pointerdown", (e) => {
      // Left drag orbits, right drag pans. Anything else is left to the browser.
      if (e.pointerType === "mouse" && e.button !== 0 && e.button !== 2) return;
      e.preventDefault();
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (_) {
        // A pointer that is already gone cannot be captured; the move events
        // below still drive the drag, so this is not fatal.
      }
      if (pointers.size === 0) {
        gestureButton = e.button;
        state.dragMoved = 0;
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      state.dragging = true;
      cancelAuto();
      hideCanvasHint();
      canvas.classList.add("is-dragging");
      if (pointers.size === 2) {
        const arr = Array.from(pointers.values());
        state.pinch = {
          dist: Math.max(1, Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y)),
          start: state.camGoal.dist
        };
      }
    });

    canvas.addEventListener("pointermove", (e) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) {
        updateHover(e);
        return;
      }
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (pointers.size >= 2 && state.pinch) {
        const arr = Array.from(pointers.values());
        const d = Math.max(1, Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y));
        state.camGoal.dist = clamp((state.pinch.start * state.pinch.dist) / d, WORLD.minCameraDist, WORLD.maxCameraDist);
        state.dragMoved += Math.abs(dx) + Math.abs(dy);
        return;
      }

      if (!state.dragging) return;
      state.dragMoved += Math.abs(dx) + Math.abs(dy);
      const pan = gestureButton === 2 || e.shiftKey;
      if (pan) panCamera(dx, dy);
      else orbitCamera(dx, dy);
    });

    const endPointer = (e) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) state.pinch = null;
      if (pointers.size > 0) return;
      canvas.classList.remove("is-dragging");
      const wasDrag = state.dragMoved > 6;
      const button = gestureButton;
      gestureButton = 0;
      state.dragging = false;
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch (_) {
        // Capture may already be gone; nothing to release.
      }
      // A right click is the cancel gesture: drop a pending task, then the
      // selection. It never dispatches or selects, drag or no drag.
      if (button === 2) {
        if (wasDrag) return;
        if (state.taskMode) {
          disarmTask();
          toast("Task cancelled.", "");
        } else if (state.selected) {
          state.selected = null;
          updateUI(true);
        }
        return;
      }
      if (!wasDrag && button === 0) {
        // A click made while tasking is a target, not a selection.
        if (state.taskMode) {
          const droneId = state.taskMode;
          const point = groundPointAt(e.clientX, e.clientY);
          disarmTask();
          if (point) sendDroneTo(droneId, point);
          else toast("No ground under that click — task cancelled.", "warn");
          return;
        }
        const id = pickAt(e.clientX, e.clientY);
        if (id) {
          selectNode(id);
        } else if (state.selected) {
          state.selected = null;
          updateUI(true);
        }
      }
    };

    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", endPointer);
    canvas.addEventListener("pointerleave", () => {
      if (!state.dragging) state.hover = null;
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      hideCanvasHint();
      cancelAuto();
      const factor = Math.exp(e.deltaY * 0.0011);
      state.camGoal.dist = clamp(state.camGoal.dist * factor, WORLD.minCameraDist, WORLD.maxCameraDist);
    }, { passive: false });
    canvas.addEventListener("dblclick", () => setCamera("overview"));
  }

  /* ============================================================
     Page interactions
     ============================================================ */

  // Simple view is the default; the deeper readouts stay one click away.
  function setAdvanced(on) {
    state.advanced = !!on;
    document.body.classList.toggle("is-advanced", state.advanced);
    if (el.opsAdvanced) el.opsAdvanced.setAttribute("aria-pressed", String(state.advanced));
    if (state.advanced) requestAnimationFrame(drawTelemetryChart);
  }

  function syncLayerInputs() {
    $$('.layer-toggle input[data-layer]').forEach((input) => {
      input.checked = !!state.layers[input.dataset.layer];
    });
  }

  let layerSnapshot = null;
  // Low power trims decoration, not the simulation: decorative layers go dark
  // and the renderer drops to one device pixel per CSS pixel.
  function setLowPower(on) {
    state.lowPower = !!on;
    document.body.classList.toggle("is-low-power", state.lowPower);
    if (el.opsLowPower) el.opsLowPower.setAttribute("aria-pressed", String(state.lowPower));
    if (state.lowPower) {
      layerSnapshot = Object.assign({}, state.layers);
      state.layers.packets = false;
      state.layers.coverage = false;
      state.layers.observations = false;
    } else if (layerSnapshot) {
      Object.assign(state.layers, layerSnapshot);
      layerSnapshot = null;
    }
    syncLayerInputs();
    const renderer = state.three && state.three.renderer;
    if (renderer && renderer.setPixelRatio) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, state.lowPower ? 1 : 2));
    }
    // The hero showcase drops to 1x and renders a single static frame in low power.
    resizeHeroDrone();
    toast(
      state.lowPower ? "Low-power mode — fewer effects, lower resolution." : "Full detail restored.",
      ""
    );
  }

  function bindDisplayModes() {
    if (el.opsAdvanced) el.opsAdvanced.addEventListener("click", () => setAdvanced(!state.advanced));
    if (el.opsLowPower) el.opsLowPower.addEventListener("click", () => setLowPower(!state.lowPower));
  }

  // Touch screens get a one-tap lock: the page scrolls normally over the stage
  // until the visitor asks the canvas to take gestures.
  function setupCanvasLock() {
    if (!el.canvasLock || !el.canvasUnlock) return;
    const coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    if (!coarse) {
      el.canvasLock.hidden = true;
      state.canvasUnlocked = true;
      return;
    }
    el.canvasLock.hidden = false;
    state.canvasUnlocked = false;
    el.canvasUnlock.addEventListener("click", () => {
      el.canvasLock.hidden = true;
      state.canvasUnlocked = true;
      toast("3D view unlocked — drag to orbit, pinch to zoom.", "");
    });
  }

  function simulatorInView() {
    const sim = $("#simulator");
    if (!sim) return false;
    const r = sim.getBoundingClientRect();
    return r.top < window.innerHeight && r.bottom > 0;
  }

  function scrollToSim() {
    const sim = $("#simulator");
    if (sim) sim.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
  }

  function togglePause() {
    state.paused = !state.paused;
    updatePauseButton();
    toast(state.paused ? "Simulation paused. Camera still moves." : "Simulation resumed.", "");
  }

  function setupLayerTabs() {
    const tabs = $$(".layer-stack .layer-item");
    const panels = $$(".layer-panel");
    if (!tabs.length) return;
    const activate = (n, focus) => {
      tabs.forEach((tab, i) => {
        const on = i === n;
        tab.classList.toggle("is-active", on);
        tab.setAttribute("aria-selected", String(on));
        tab.tabIndex = on ? 0 : -1;
        if (on && focus) tab.focus();
      });
      panels.forEach((panel, i) => {
        const on = i === n;
        panel.hidden = !on;
        panel.classList.toggle("is-active", on);
      });
    };
    tabs.forEach((tab, i) => {
      tab.addEventListener("click", () => activate(i, false));
      tab.addEventListener("keydown", (e) => {
        let next = i;
        if (e.key === "ArrowDown" || e.key === "ArrowRight") next = (i + 1) % tabs.length;
        else if (e.key === "ArrowUp" || e.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
        else if (e.key === "Home") next = 0;
        else if (e.key === "End") next = tabs.length - 1;
        else return;
        e.preventDefault();
        activate(next, true);
      });
    });
  }

  function setupNav() {
    const header = $("#site-header");
    const menuToggle = $("#menu-toggle");
    const mobile = $("#mobile-nav");
    const navLinks = $$(".primary-nav a, .mobile-nav a");
    const sections = $$("main section[id]");
    const primaryNav = $(".primary-nav");
    const navIndicator = primaryNav ? primaryNav.querySelector(".nav-indicator") : null;
    const primaryLinks = primaryNav ? $$("a", primaryNav) : [];
    let currentLink = null;
    let hoverLink = null;

    const placeIndicator = (link) => {
      if (!navIndicator) return;
      if (!link || !link.offsetWidth) {
        navIndicator.style.setProperty("--nav-o", "0");
        return;
      }
      navIndicator.style.setProperty("--nav-x", (link.offsetLeft + 12) + "px");
      navIndicator.style.setProperty("--nav-w", Math.max(0, link.offsetWidth - 24) + "px");
      navIndicator.style.setProperty("--nav-o", "1");
    };

    primaryLinks.forEach((a) => {
      a.addEventListener("mouseenter", () => {
        hoverLink = a;
        placeIndicator(a);
      });
      a.addEventListener("mouseleave", () => {
        if (hoverLink === a) hoverLink = null;
        placeIndicator(currentLink);
      });
      a.addEventListener("focus", () => {
        hoverLink = a;
        placeIndicator(a);
      });
      a.addEventListener("blur", () => {
        if (hoverLink === a) hoverLink = null;
        placeIndicator(currentLink);
      });
    });

    const closeMenu = () => {
      if (!menuToggle || !mobile) return;
      menuToggle.setAttribute("aria-expanded", "false");
      menuToggle.setAttribute("aria-label", "Open menu");
      mobile.classList.remove("is-open");
    };

    if (menuToggle && mobile) {
      menuToggle.addEventListener("click", () => {
        const open = menuToggle.getAttribute("aria-expanded") !== "true";
        menuToggle.setAttribute("aria-expanded", String(open));
        menuToggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
        mobile.classList.toggle("is-open", open);
      });
      $$("#mobile-nav a").forEach((a) => a.addEventListener("click", closeMenu));
    }

    let ticking = false;
    const onScroll = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        if (header) header.classList.toggle("is-scrolled", window.scrollY > 10);
        const scrollable = document.documentElement.scrollHeight - window.innerHeight;
        const readProgress = scrollable > 0 ? Math.min(1, Math.max(0, window.scrollY / scrollable)) : 0;
        if (header) header.style.setProperty("--read-progress", readProgress.toFixed(4));
        const y = window.scrollY + 150;
        let current = "";
        for (const section of sections) {
          if (section.offsetTop <= y) current = "#" + section.id;
        }
        navLinks.forEach((a) => {
          a.classList.toggle("is-current", a.getAttribute("href") === current);
        });
        currentLink = primaryLinks.find((a) => a.getAttribute("href") === current) || null;
        placeIndicator(hoverLink || currentLink);
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    window.addEventListener("load", onScroll, { once: true });
    onScroll();
    window.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const target = e.target;
      const typing = target && (target.isContentEditable ||
        (target.closest && target.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']")));
      if (!typing) closeMenu();
    });
  }

  function setupReveal() {
    document.documentElement.classList.add("js-anim");
    // SMIL packets are decorative motion; a reduced-motion visitor gets the static frame.
    // Remove the whole packet marker, not just its motion, so it cannot rest at (0, 0).
    if (reducedMotion && document.querySelectorAll) {
      document.querySelectorAll(".map-art .packet").forEach((node) => node.remove());
      document.querySelectorAll("animateMotion").forEach((node) => node.remove());
    }
    const nodes = $$(".reveal");
    if (!nodes.length) return;
    if (!("IntersectionObserver" in window) || reducedMotion) {
      nodes.forEach((n) => n.classList.add("is-visible"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            io.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.06, rootMargin: "0px 0px -28px 0px" }
    );
    nodes.forEach((node) => {
      const siblings = Array.from(node.parentElement.children).filter((c) => c.classList.contains("reveal"));
      const index = siblings.indexOf(node);
      node.style.setProperty("--reveal-delay", Math.min(index, 5) * 45 + "ms");
      io.observe(node);
    });
  }

  function setupCounters() {
    const nodes = $$("[data-count]");
    if (!nodes.length || reducedMotion) return;
    nodes.forEach((node) => {
      const target = parseInt(node.dataset.count, 10) || 0;
      node.textContent = "0";
      let started = null;
      const step = (ts) => {
        if (started === null) started = ts;
        const p = clamp((ts - started) / 1100, 0, 1);
        const eased = 1 - Math.pow(1 - p, 3);
        node.textContent = String(Math.round(target * eased));
        if (p < 1) requestAnimationFrame(step);
        else node.textContent = String(target);
      };
      setTimeout(() => requestAnimationFrame(step), 420);
    });
  }

  /* The simulator draws a WebGL scene every frame. While the stage is
     scrolled out of view those draws are wasted work, so an observer
     switches rendering off and catches the view up on return. */
  function setupStageVisibility() {
    const stage = $(".canvas-wrap");
    if (!stage || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting === state.stageOnScreen) continue;
          state.stageOnScreen = entry.isIntersecting;
          lastFrame = performance.now();
          if (entry.isIntersecting) {
            resizeCanvas();
            resizeThree();
            updateUI(true);
          }
        }
      },
      { rootMargin: "140px 0px" }
    );
    io.observe(stage);
  }

  function bindUI() {
    if (el.simPause) el.simPause.addEventListener("click", togglePause);
    if (el.runScrub) {
      const previewTime = () => {
        if (el.runScrubTime) {
          el.runScrubTime.textContent = fmtClock(Number(el.runScrub.value) * droneSystem.config.simStep);
        }
      };
      el.runScrub.addEventListener("input", () => {
        state.scrubbing = true;
        previewTime();
        clearTimeout(state.scrubTimer);
        state.scrubTimer = setTimeout(() => {
          if (!state.scrubbing) return;
          seekToStep(Number(el.runScrub.value), { silent: true });
        }, 180);
      });
      el.runScrub.addEventListener("change", () => {
        state.scrubbing = false;
        clearTimeout(state.scrubTimer);
        seekToStep(Number(el.runScrub.value));
        updateScrubber();
      });
    }
    if (el.simReset) el.simReset.addEventListener("click", () => resetSim());
    if (el.runSeed) el.runSeed.addEventListener("click", rerollSeed);
    if (el.runClear) el.runClear.addEventListener("click", clearScenario);
    if (el.runCopy) el.runCopy.addEventListener("click", copyRunLink);
    if (el.runExport) el.runExport.addEventListener("click", exportRunJSON);
    if (el.runCsv) el.runCsv.addEventListener("click", exportRunCSV);
    if (el.runSnapshot) el.runSnapshot.addEventListener("click", exportSnapshot);
    if (el.runCompare) el.runCompare.addEventListener("click", () => {
      if (el.runCompare) el.runCompare.disabled = true;
      try {
        const result = runComparison();
        if (result) toast("Comparison ready: self-healing ON vs baseline.", "ok");
      } finally {
        if (el.runCompare) el.runCompare.disabled = false;
      }
    });
    if (el.compareReport) el.compareReport.addEventListener("click", exportCompareReport);
    if (el.simStep) el.simStep.addEventListener("click", stepSimulation);
    if (el.simFocus) el.simFocus.addEventListener("click", toggleFocus);
    if (el.simFullscreen) el.simFullscreen.addEventListener("click", toggleSimFullscreen);
    document.addEventListener("fullscreenchange", syncSimFullscreen);
    document.addEventListener("webkitfullscreenchange", syncSimFullscreen);
    if (el.runDrill) el.runDrill.addEventListener("click", runDrill);
    if (el.aiOrderForm) {
      el.aiOrderForm.addEventListener("submit", (e) => {
        e.preventDefault();
        sendAssistantMessage(el.aiOrderInput ? el.aiOrderInput.value : "");
      });
    }
    if (el.aiOrderChips) {
      el.aiOrderChips.addEventListener("click", (e) => {
        const chip = e.target.closest("[data-order]");
        if (!chip) return;
        const order = chip.getAttribute("data-order") || "";
        if (el.aiOrderInput) el.aiOrderInput.value = order;
        sendAssistantMessage(order);
      });
    }
    if (el.aiChatNew) {
      el.aiChatNew.addEventListener("click", () => {
        resetChat();
        setOrderReply("New chat started.", "");
      });
    }

    // Assistant settings: stored in this browser only. Local mode makes no
    // network request; a configured provider is used only when you press Send.
    function fillProviderFields(provider, force) {
      state.aiProvider = provider;
      const preset = aiPreset(provider);
      const local = provider === "local";
      if (el.aiProviderSelect) el.aiProviderSelect.value = provider;
      if (el.aiModelInput) {
        el.aiModelInput.disabled = local;
        if (force) el.aiModelInput.value = preset.model;
      }
      if (el.aiEndpointInput) {
        el.aiEndpointInput.disabled = local;
        if (force) el.aiEndpointInput.value = preset.endpoint;
      }
      if (el.aiKeyInput) el.aiKeyInput.disabled = local;
      if (el.aiTest) el.aiTest.disabled = local;
      if (force) {
        state.aiModel = preset.model || "";
        state.aiEndpoint = preset.endpoint || "";
      } else {
        state.aiModel = (el.aiModelInput && el.aiModelInput.value) || preset.model || "";
        state.aiEndpoint = (el.aiEndpointInput && el.aiEndpointInput.value) || preset.endpoint || "";
      }
    }

    function loadAiSettings() {
      let provider = "";
      try {
        provider = sessionStorage.getItem("nexus.ai.provider") || "";
        state.aiKey = sessionStorage.getItem("nexus.ai.key") || "";
        state.aiModel = sessionStorage.getItem("nexus.ai.model") || "";
        state.aiEndpoint = sessionStorage.getItem("nexus.ai.endpoint") || "";
      } catch (e) { /* storage may be unavailable */ }
      if (!provider) {
        if (!state.aiKey) provider = "local";
        else if (/openrouter/.test(state.aiEndpoint)) provider = "openrouter";
        else if (/groq/.test(state.aiEndpoint)) provider = "groq";
        else if (/googleapis/.test(state.aiEndpoint)) provider = "gemini";
        else if (/localhost|127\.0\.0\.1/.test(state.aiEndpoint)) provider = "ollama";
        else if (/api\.openai\.com/.test(state.aiEndpoint)) provider = "openai";
        else provider = "custom";
      }
      state.aiProvider = provider;
      const preset = aiPreset(provider);
      if (provider === "local") {
        state.aiModel = "";
        state.aiEndpoint = "";
      } else {
        if (!state.aiModel) state.aiModel = preset.model;
        if (!state.aiEndpoint) state.aiEndpoint = preset.endpoint;
      }
      if (el.aiProviderSelect) el.aiProviderSelect.value = provider;
      if (el.aiKeyInput) el.aiKeyInput.value = state.aiKey;
      if (el.aiModelInput) el.aiModelInput.value = state.aiModel;
      if (el.aiEndpointInput) el.aiEndpointInput.value = state.aiEndpoint;
      fillProviderFields(provider, false);
      updateAiStatus();
      resetChat();
      setOrderReply(
        aiConfigured()
          ? "Connected: " + aiProviderLabel() + " · " + state.aiModel + ". Chat freely or give the drones an order."
          : "Local assistant ready — connect a model below for free-form chat.",
        aiConfigured() ? "ok" : ""
      );
    }

    function saveAiSettings() {
      const provider = el.aiProviderSelect ? el.aiProviderSelect.value : "custom";
      const preset = aiPreset(provider);
      state.aiProvider = provider;
      state.aiKey = ((el.aiKeyInput && el.aiKeyInput.value) || "").trim();
      state.aiModel = ((el.aiModelInput && el.aiModelInput.value) || "").trim() || preset.model || "";
      state.aiEndpoint = ((el.aiEndpointInput && el.aiEndpointInput.value) || "").trim() || preset.endpoint || "";
      if (provider === "local") {
        state.aiModel = "";
        state.aiEndpoint = "";
      }
      try {
        sessionStorage.setItem("nexus.ai.provider", state.aiProvider);
        sessionStorage.setItem("nexus.ai.key", state.aiKey);
        sessionStorage.setItem("nexus.ai.model", state.aiModel);
        sessionStorage.setItem("nexus.ai.endpoint", state.aiEndpoint);
      } catch (e) { /* ignore */ }
      updateAiStatus();
      if (aiConfigured()) {
        addChat("note", "settings saved · " + aiProviderLabel() + " · " + state.aiModel);
        setOrderReply("Connected: " + aiProviderLabel() + " · " + state.aiModel + ". Chat and drone orders are live.", "ok");
      } else if (provider === "local") {
        addChat("note", "local mode · no network requests");
        setOrderReply("Local assistant — no API key and no network request.", "ok");
      } else {
        setOrderReply("Saved, but " + (aiMissingReason() || "the settings are incomplete") + ".", "warn");
      }
    }

    function clearAiSettings() {
      state.aiProvider = "local";
      state.aiKey = "";
      state.aiModel = "";
      state.aiEndpoint = "";
      try {
        sessionStorage.removeItem("nexus.ai.provider");
        sessionStorage.removeItem("nexus.ai.key");
        sessionStorage.removeItem("nexus.ai.model");
        sessionStorage.removeItem("nexus.ai.endpoint");
      } catch (e) { /* ignore */ }
      if (el.aiProviderSelect) el.aiProviderSelect.value = "local";
      if (el.aiKeyInput) el.aiKeyInput.value = "";
      fillProviderFields("local", true);
      updateAiStatus();
      addChat("note", "disconnected · local mode");
      setOrderReply("Disconnected — the local assistant is handling orders again.", "ok");
    }

    function updateAiStatus() {
      const configured = aiConfigured();
      if (el.aiSettingsStatus) {
        if (state.aiProvider === "local") {
          el.aiSettingsStatus.textContent = "Local assistant · no API key and no network request.";
        } else if (configured) {
          el.aiSettingsStatus.textContent = "Ready · " + aiProviderLabel() + " · " + state.aiModel + " · " + state.aiEndpoint;
        } else {
          el.aiSettingsStatus.textContent = aiProviderLabel() + " · " + (aiMissingReason() || "save the settings to connect") + ".";
        }
      }
      if (el.aiConsoleTag) {
        if (state.aiProvider === "local") el.aiConsoleTag.textContent = "local assistant · offline";
        else if (configured) el.aiConsoleTag.textContent = aiProviderLabel().toLowerCase() + " · " + String(state.aiModel).slice(0, 22);
        else el.aiConsoleTag.textContent = "setup needed · " + aiProviderLabel().toLowerCase();
      }
    }

    if (el.aiProviderSelect) {
      el.aiProviderSelect.addEventListener("change", () => {
        const provider = el.aiProviderSelect.value;
        fillProviderFields(provider, true);
        updateAiStatus();
        setOrderReply(provider === "local"
          ? "Local mode selected — press Save to apply it."
          : aiProviderLabel() + " selected — add an API key if needed, then press Save.", "");
      });
    }
    if (el.aiSave) el.aiSave.addEventListener("click", saveAiSettings);
    if (el.aiTest) el.aiTest.addEventListener("click", () => { saveAiSettings(); testAiConnection(); });
    if (el.aiClear) el.aiClear.addEventListener("click", clearAiSettings);
    loadAiSettings();
    if (el.inspector) {
      el.inspector.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-inspect]");
        if (!btn || btn.disabled) return;
        const id = btn.getAttribute("data-drone");
        if (btn.getAttribute("data-inspect") === "task") armTask(id);
        else if (btn.getAttribute("data-inspect") === "resume") resumeRoute(id);
      });
    }
    updatePauseButton();
    updateSpeedButtons();

    $$("[data-speed]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.speed = Number(btn.dataset.speed) || 1;
        updateSpeedButtons();
      });
    });

    $$("[data-view]").forEach((btn) => {
      btn.addEventListener("click", () => setView(btn.dataset.view));
    });

    $$("[data-camera]").forEach((btn) => {
      btn.addEventListener("click", () => setCamera(btn.dataset.camera));
    });

    $$("[data-scenario]").forEach((btn) => {
      btn.addEventListener("click", () => runScenario(btn.dataset.scenario));
    });

    $$(".layer-toggle input[data-layer]").forEach((input) => {
      input.addEventListener("change", () => {
        state.layers[input.dataset.layer] = input.checked;
      });
    });

    $$("[data-print]").forEach((btn) => {
      btn.addEventListener("click", () => window.print());
    });

    const inspectCoordinator = (card, id) => {
      if (!card) return;
      card.addEventListener("click", () => selectNode(id));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " " || e.code === "Space") {
          e.preventDefault();
          selectNode(id);
        }
      });
    };
    inspectCoordinator(el.mainCoord, "MAIN");
    inspectCoordinator(el.backupCoord, "BKUP");

    document.addEventListener("click", (e) => {
      const actionBtn = e.target.closest("[data-action]");
      if (actionBtn) {
        const action = actionBtn.dataset.action;
        runAction(action);
        if (!actionBtn.closest("#ops")) scrollToSim();
        return;
      }
      const commandBtn = e.target.closest("[data-open-command]");
      if (commandBtn) {
        setView("command", true);
        scrollToSim();
        toast("Command center opened. Try cutting a link or failing the Main AI.", "");
      }
    });

    // Global shortcuts stay off while the visitor is typing, using a modifier,
    // or when a widget already handled the key.
    const isTypingTarget = (target) => !!(target && (target.isContentEditable ||
      (target.closest && target.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']"))));
    document.addEventListener("keydown", (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      // Let focused buttons and links handle Space themselves.
      if (e.code === "Space" && e.target.closest && e.target.closest("button, a, [role='button']")) return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePause();
      } else if (e.key === "r" || e.key === "R") {
        resetSim();
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        if (e.shiftKey) toggleSimFullscreen();
        else toggleFocus();
      } else if (e.key === "." || e.key === ">") {
        e.preventDefault();
        stepSimulation();
      } else if (e.key === "1" || e.key === "2" || e.key === "3" || e.key === "4") {
        const names = ["overview", "top", "front", "orbit"];
        setCamera(names[Number(e.key) - 1]);
      } else if (e.key === "t" || e.key === "T") {
        if (!simulatorInView()) return;
        e.preventDefault();
        if (state.selected && state.selected.charAt(0) === "D") armTask(state.selected);
        else toast("Select an aircraft first, then press T to task it.", "warn");
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "+" || e.key === "=" || e.key === "-" || e.key === "_" || e.key === "0") {
        // Keyboard camera: only steer while the simulator is on screen so
        // proposal scrolling keeps working elsewhere on the page.
        if (!simulatorInView() || state.view !== "command") return;
        e.preventDefault();
        cancelAuto();
        if (e.key === "ArrowLeft") orbitCamera(-14, 0);
        else if (e.key === "ArrowRight") orbitCamera(14, 0);
        else if (e.key === "ArrowUp") orbitCamera(0, -30);
        else if (e.key === "ArrowDown") orbitCamera(0, 30);
        else if (e.key === "+" || e.key === "=") state.camGoal.dist = clamp(state.camGoal.dist * 0.85, WORLD.minCameraDist, WORLD.maxCameraDist);
        else if (e.key === "-" || e.key === "_") state.camGoal.dist = clamp(state.camGoal.dist * 1.18, WORLD.minCameraDist, WORLD.maxCameraDist);
        else if (e.key === "0") setCamera("overview");
      } else if (e.key === "Escape") {
        if (simPseudoFullscreen) {
          simPseudoFullscreen = false;
          syncSimFullscreen();
        } else if (state.taskMode) {
          disarmTask();
          toast("Task cancelled.", "");
        } else if (state.selected) {
          state.selected = null;
          updateUI(true);
        }
      }
    });

    bindDisplayModes();
    setupCanvasLock();
    bindCanvasInput();
    setupLayerTabs();
    setupNav();
    setupReveal();
    setupCounters();
  }

  /* ============================================================
     Render loop & boot
     ============================================================ */

  function render(t) {
    if (!state.ctx) return;
    if (!state.W || !state.H) resizeCanvas();
    if (state.W < 20 || state.H < 20) return;
    const ctx = state.ctx;
    ctx.setTransform(state.DPR, 0, 0, state.DPR, 0, 0);
    ctx.clearRect(0, 0, state.W, state.H);
    if (state.view === "topology") renderTopology(t);
    else if (threeAvailable()) renderCommand3D(t);
    else renderCommand(t);
    updateCompass();
  }

  let lastFrame = performance.now();

  function frame(now) {
    // A shared link opens at its moment, paused, once the stage starts running.
    if (state.startAt > 0) {
      const target = Math.round(state.startAt / droneSystem.config.simStep);
      state.startAt = 0;
      seekToStep(target, { silent: true, force: true });
      logEvent("Shared moment opened · " + fmtClock(state.time) + " — paused here", "ok");
      toast("Opened the shared run at " + fmtClock(state.time) + " — paused.", "ok");
    }
    const dt = Math.min(0.05, (now - lastFrame) / 1000);
    lastFrame = now;
    if (document.hidden) {
      requestAnimationFrame(frame);
      return;
    }
    // The speed preset buys more simulated seconds per real second, not bigger
    // integration steps: droneSystem.advance() accumulates and runs whole steps.
    if (!state.paused) droneSystem.advance(dt, state.speed, updateSim, state);
    if (state.heroDrone && state.heroDrone.ready && !reducedMotion && !state.lowPower) renderHeroDrone(dt, now / 1000);
    if (state.stageOnScreen) {
      updateCamera(dt);
      render(now / 1000);
    }
    requestAnimationFrame(frame);
  }

  function boot() {
    readRunURL();
    setSeed(state.seed);
    makeStars();
    makeDrones();
    makeFeatures();
    setupCanvas();
    setupStageVisibility();
    buildFleet();
    buildEnvControls();
    bindUI();
    initLogs();
    computeNetwork();
    updateMapFeatures(0);
    if (state.scenario) applyScenarioFaults(state.scenario);
    setCamera("overview");
    updatePauseButton();
    updateSpeedButtons();
    updateUI(true);
    drawTelemetryChart();
    updateRunMeta();
    syncURL();
    logEvent(
      "Shared map online · " + currentMap().label + " — " +
        state.features.length + " monitored features · " + currentSituation().label,
      "ok"
    );
    if (state.scenario) {
      logEvent("Run loaded from link · seed " + state.seed + " · " + SCENARIOS[state.scenario].label, "ok");
      toast(SCENARIOS[state.scenario].toast, "warn");
    }
    requestAnimationFrame(frame);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();

