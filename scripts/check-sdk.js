// Optional integration check when the host SDK is installed locally.
import assert from "node:assert/strict";
import manifest from "../openclaw.plugin.json" with { type: "json" };

const { default: plugin } = await import("../index.js");
const providers = [], video = [];
plugin.register({
  registerProvider: value => providers.push(value),
  registerVideoGenerationProvider: value => video.push(value),
});
assert.deepEqual(providers.map(p => p.id), manifest.providers);
assert.deepEqual(video.map(p => p.id), manifest.contracts.videoGenerationProviders);
for (const p of providers) {
  assert.ok(p.auth.some(method => method.id === "api-key"));
  const expected = manifest.modelCatalog.providers[p.id];
  const { provider } = await p.staticCatalog.run({});
  assert.equal(provider.baseUrl, expected.baseUrl);
  assert.equal(provider.api, expected.api);
  assert.deepEqual(provider.models.map(m => m.id), expected.models.map(m => m.id));
  console.log(p.id, provider.api, provider.models.length, "models");
}
console.log(video[0].id, "video", video[0].models.length, "models");
