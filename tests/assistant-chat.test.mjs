import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import vm from "node:vm";

const root = fileURLToPath(new URL("..", import.meta.url));
let source = readFileSync(join(root, "assets/app.js"), "utf8");
const droneSystemSource = readFileSync(join(root, "assets/drone-system.js"), "utf8");

/* Export the assistant entry points, then boot the app with a controllable
   fetch stub so hosted-model turns can be tested without a network. */
const exportLine = `
  globalThis.__NEXUS_TEST__ = {
    state, WORLD, setSeed, makeDrones, makeFeatures, computeNetwork, updateSim,
    runOrder, sendAssistantMessage, respondLocally, runAssistantTurn,
    parseAssistantPayload, orderFromAiActions, normalizeAiStep, aiConfigured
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
    fetch: (...args) => {
      if (!sandbox.__fetchImpl) return Promise.reject(new Error("fetch disabled in this test"));
      return sandbox.__fetchImpl(...args);
    },
    document: {
      readyState: "loading",
      addEventListener: noop,
      querySelector: () => null,
      querySelectorAll: () => [],
      createElement: () => ({
        style: {},
        setAttribute: noop,
        appendChild: noop,
        append: noop,
        click: noop,
        remove: noop,
        getAttribute: () => null,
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
  const api = sandbox.__NEXUS_TEST__;
  api.__setFetch = (fn) => { sandbox.__fetchImpl = fn; };
  return api;
}

function boot() {
  const app = loadApp();
  app.state.mapId = "wildfire";
  app.state.situation = "routine";
  app.setSeed(42);
  app.makeDrones();
  app.makeFeatures();
  app.computeNetwork();
  app.state.aiProvider = "local";
  app.state.aiKey = "";
  app.state.aiEndpoint = "";
  app.state.aiModel = "";
  app.state.aiChat = [];
  return app;
}

function completion(content) {
  return {
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { role: "assistant", content } }] }),
    text: async () => content
  };
}

test("local chat answers a greeting without tasking drones", () => {
  const app = boot();
  app.sendAssistantMessage("hello");
  assert.equal(app.state.aiChat[0].role, "user");
  assert.equal(app.state.drones.filter((d) => d.operatorTask).length, 0);
  assert.ok(app.state.aiChat.some((m) => m.role === "assistant" && /NEXUS AI assistant/.test(m.text)));
});

test("local chat turns a message into a real drone task", () => {
  const app = boot();
  const order = app.sendAssistantMessage("send drone 4 to inspect the fire");
  assert.equal(order.ok, true);
  const tasked = app.state.drones.filter((d) => d.operatorTask);
  assert.equal(tasked.length, 1);
  assert.equal(tasked[0].id, "D04");
  assert.match(tasked[0].operatorTask.mission, /Fire 1/);
  assert.ok(app.state.aiChat.some((m) => m.role === "user" && /drone 4/.test(m.text)));
  assert.ok(app.state.aiChat.some((m) => m.role === "assistant" && /Order received/.test(m.text)));
});

test("local chat answers a fleet question without tasking drones", () => {
  const app = boot();
  app.sendAssistantMessage("how many drones do we have");
  const answer = app.state.aiChat.filter((m) => m.role === "assistant").pop();
  assert.match(answer.text, /^Right now: 12\/12 drones linked/);
  assert.match(answer.text, /Wildfire/);
  assert.equal(app.state.drones.filter((d) => d.operatorTask).length, 0);
});

test("hosted model chat dispatches its actions and keeps the conversation", async () => {
  const app = boot();
  app.state.aiProvider = "openai";
  app.state.aiKey = "test-key";
  app.state.aiEndpoint = "https://example.test/v1/chat/completions";
  app.state.aiModel = "test-model";

  let captured = null;
  app.__setFetch(async (url, init) => {
    captured = { url, init };
    return completion(JSON.stringify({
      reply: "Sending two drones to Survivor 1 now.",
      actions: [{ intent: "inspect", featureId: "S1", count: 2 }]
    }));
  });

  await app.sendAssistantMessage("send two drones to survivor 1");

  assert.ok(captured, "the assistant should call the configured endpoint");
  assert.equal(captured.url, "https://example.test/v1/chat/completions");
  assert.equal(captured.init.headers.Authorization, "Bearer test-key");
  const body = JSON.parse(captured.init.body);
  assert.equal(body.model, "test-model");
  assert.match(body.messages[0].content, /NEXUS AI/);
  assert.match(body.messages[0].content, /Live simulation snapshot/);
  assert.equal(body.messages[body.messages.length - 1].role, "user");
  assert.match(body.messages[body.messages.length - 1].content, /survivor 1/);

  const tasked = app.state.drones.filter((d) => d.operatorTask);
  assert.equal(tasked.length, 2);
  assert.ok(tasked.every((d) => /Survivor 1/.test(d.operatorTask.mission)));
  assert.ok(app.state.aiChat.some((m) => m.role === "assistant" && m.text === "Sending two drones to Survivor 1 now."));
  assert.ok(app.state.aiChat.some((m) => m.role === "note" && /Survivor 1/.test(m.text)));
});

test("a failed hosted request falls back to the local assistant", async () => {
  const app = boot();
  app.state.aiProvider = "openai";
  app.state.aiKey = "bad-key";
  app.state.aiEndpoint = "https://example.test/v1/chat/completions";
  app.state.aiModel = "test-model";
  app.__setFetch(async () => { throw new Error("network down"); });

  await app.sendAssistantMessage("fleet status");

  assert.ok(app.state.aiChat.some((m) => m.role === "assistant" && /could not reach OpenAI/i.test(m.text)));
  assert.ok(app.state.aiChat.some((m) => m.role === "assistant" && /drones linked/.test(m.text)));
  assert.equal(app.state.drones.filter((d) => d.operatorTask).length, 0);
});

test("assistant payload parsing accepts JSON, fenced JSON and prose", () => {
  const app = boot();
  const json = app.parseAssistantPayload('{"reply":"On it","actions":[{"intent":"recall"}]}');
  assert.equal(json.reply, "On it");
  assert.equal(json.actions.length, 1);

  const fenced = app.parseAssistantPayload('```json\n{"reply":"Ready","actions":[]}\n```');
  assert.equal(fenced.reply, "Ready");
  assert.equal(fenced.actions.length, 0);

  const prose = app.parseAssistantPayload("I can only see six features right now.");
  assert.equal(prose.reply, "I can only see six features right now.");
  assert.equal(prose.actions.length, 0);
});

test("hosted action aliases normalise into executable orders", () => {
  const app = boot();
  const inspect = app.normalizeAiStep({ intent: "inspect", featureId: "F1", count: 3 }, app.state.features, app.WORLD.halfExtent);
  assert.equal(inspect.intent, "scan");
  assert.equal(inspect.count, 3);
  assert.equal(inspect.featureId, "F1");

  const order = app.orderFromAiActions([
    { intent: "RTL" },
    { intent: "scan", featureId: "S1", droneIds: ["d4"], count: 2 }
  ], app.state.features);
  assert.equal(order.ok, true);
  assert.equal(order.chain, true);
  assert.equal(order.steps[0].intent, "recall");
  assert.equal(order.steps[1].intent, "scan");
  assert.deepEqual(order.steps[1].droneIds, ["D04"]);
  assert.equal(order.steps[1].count, 1, "a named aircraft overrides a larger count");
});
