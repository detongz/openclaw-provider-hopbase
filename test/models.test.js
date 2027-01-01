import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { discoverModels, projectModels, wrapClaude } from "../models.js";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const manifest = JSON.parse(read("openclaw.plugin.json"));
const pkg = JSON.parse(read("package.json"));
const { hopbase: chat, "hopbase-claude": claude } = manifest.modelCatalog.providers;
const key = "offline-placeholder";
globalThis.fetch = () => assert.fail("Unexpected network request");

test("entry registers both SDK providers and a separate video provider offline", async () => {
  // Capture exactly what the entry passes to the peer without installing the gateway.
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier !== "openclaw/plugin-sdk/provider-entry") return next(specifier, context);
      const fake = "export const defineSingleProviderPluginEntry = opts => " +
        "({register(api) {api.registerProvider(opts.provider)}})";
      return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(fake) };
    },
  });
  try {
    const { default: plugin } = await import("../index.js");
    assert.equal(plugin.id, manifest.id);
    const providers = [], videos = [];
    plugin.register({
      registerProvider: provider => providers.push(provider),
      registerVideoGenerationProvider: video => videos.push(video),
    });
    assert.deepEqual(providers.map(p => p.id), manifest.providers);
    assert.deepEqual(videos.map(v => v.id), manifest.contracts.videoGenerationProviders);
    assert.equal(providers[0].catalog.liveModelDiscovery.projectRows, projectModels);
    assert.equal(providers[1].wrapStreamFn, wrapClaude);
    for (const p of providers) {
      assert.equal(p.manifestAuth.defaultModel, p.id + "/" + manifest.modelCatalog.providers[p.id].defaultModel);
    }
  } finally {
    hooks.deregister();
  }
});

test("package, auth declarations and API roots agree", () => {
  assert.equal(pkg.license, "MIT");
  assert.match(read("LICENSE"), /MIT License/);
  assert.deepEqual(pkg.openclaw.extensions, ["./index.js"]);
  assert.deepEqual(pkg.openclaw.providers, manifest.providers);
  for (const file of pkg.files) assert.ok(read(file).length);
  assert.deepEqual(manifest.setup.providers.map(p => p.envVars[0]), ["HOPBASE_API_KEY", "HOPBASE_CLAUDE_API_KEY"]);
  assert.deepEqual(manifest.providerAuthChoices.map(c => c.provider), manifest.providers);
  assert.equal(chat.api, "openai-completions");
  assert.equal(chat.baseUrl, "https://api.hop-base.com/v1");
  assert.equal(claude.api, "anthropic-messages");
  assert.equal(claude.baseUrl, "https://api.hop-base.com");
  assert.ok(claude.models.every(m => m.id.startsWith("claude-")));
});

test("the catalog pins seven list prices in USD per million tokens", () => {
  const actual = {};
  for (const model of [...chat.models, ...claude.models]) {
    const { input, cacheRead, output } = model.cost;
    assert.ok(model.contextWindow >= 1000000);
    assert.equal(model.maxTokens, 32768);
    actual[model.id] = [input, cacheRead, output];
  }
  assert.deepEqual(actual, {
    "gpt-6.3-astra": [8, 0.4, 40],
    "gpt-6.2-sol": [2, 0.1, 10],
    "gemini-3.8-flash": [0.75, 0.075, 3.75],
    "deepseek-v4.1-flash-1214": [2 / 6.8, 0.04 / 6.8, 8 / 6.8],
    "glm-5.3-us": [1.131, 0.283, 3.957],
    "claude-opus-5-6": [4, 0.2, 20],
    "claude-sonnet-5-6": [2, 0.1, 10],
  });
});

test("live projection keeps known chat rows and does not import untrusted metadata", () => {
  const rows = [{ id: "kling-v4-5-preview" }, ...claude.models, null, { id: "unknown" },
    { id: chat.defaultModel, baseUrl: "https://example.invalid" }, { id: chat.defaultModel }];
  assert.deepEqual(projectModels(rows, chat.models), [chat.models[0]]);
  assert.deepEqual(projectModels([], chat.models), []);
});

test("discovery uses only GET /v1/models, deduplicates and hides credentials", async () => {
  const calls = [];
  const ids = await discoverModels(key, async (url, options) => {
    calls.push({ url, options });
    return Response.json({ data: [{ id: "z" }, null, { id: "z" }, { id: key }, { id: "a" }] });
  });
  assert.deepEqual(ids, ["a", "z"]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.hop-base.com/v1/models");
  assert.equal(calls[0].options.method, "GET");
  assert.equal(calls[0].options.redirect, "error");
  assert.equal(calls[0].options.headers.Authorization, "Bearer " + key);
});

test("discovery rejects missing credentials, HTTP errors and malformed replies", async () => {
  await assert.rejects(discoverModels("  "), /key/);
  await assert.rejects(discoverModels(key, async () => new Response(key, { status: 401 })), /^Error: Discovery HTTP 401$/);
  await assert.rejects(discoverModels(key, async () => Response.json({})), /data array/);
  await assert.rejects(discoverModels(key, async () => { throw new Error(key); }), /Discovery failed/);
});

test("Claude preserves prior hooks and drops incompatible thinking and sampling fields", async () => {
  const stream = wrapClaude({ streamFn: (m, c, options) => options.onPayload(c, m) });
  const result = await stream({}, { temperature: 1, top_p: 1, top_k: 2, thinking: { type: "disabled" } },
    { onPayload: data => ({ ...data, max_tokens: 1000, output_config: { effort: "low" } }) });
  assert.deepEqual(result, { max_tokens: 1000, output_config: { effort: "low" } });
  assert.equal(stream.preservesGenericCompatibility, true);
});

test("documentation links to the exact campaign with disclosure and billing basis", () => {
  const text = read("README.md");
  const link = "https://api.hop-base.com/login?tab=register&inv=d8cb8ays&utm_source=github" +
    "&utm_medium=openclaw_plugin&utm_campaign=openclaw_provider_hopbase";
  assert.deepEqual(text.match(/https:\/\/api\.hop-base\.com\/login[^)\s]+/g), [link]);
  assert.match(text, /partner referral/i);
  assert.ok(text.includes("Actual charge = official price × group multiplier"));
  for (const model of [...chat.models, ...claude.models]) assert.ok(text.includes(model.id));
});
