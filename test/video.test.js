import { test } from "node:test";
import assert from "node:assert/strict";
import { generateVideo, videoCatalog, videoPayload, videoProvider } from "../video.js";

const key = "offline-placeholder";
const kling = "kling-v4-5-preview", seedance = "dreamina-seedance-2-5-260628", mini = "MiniMax-H3-SelfHosted";
const shot = { prompt: "Paper boats at dawn" };
const output = "https://api.hop-base.com/signed.mp4";
globalThis.fetch = () => assert.fail("Unexpected network request");

function mock(...replies) {
  const calls = [];
  return {
    key, calls, sleep: async () => {},
    request: async (url, options) => {
      calls.push({ url, ...options });
      const reply = replies.shift();
      if (reply instanceof Error) throw reply;
      return reply instanceof Response ? reply : Response.json(reply);
    },
  };
}

test("per-model capabilities match validated duration and price units", () => {
  assert.deepEqual(videoProvider.models, [kling, seedance, mini]);
  assert.deepEqual(videoCatalog[kling].rates, { "480P": 0.05882, "1080P": 0.2206 });
  assert.equal(videoCatalog[seedance].unit, "USD/1M video tokens");
  assert.equal(videoCatalog[seedance].rates["720P"], 10.7);
  assert.equal(videoCatalog[mini].rates["4K"], 0.11029412);
  for (const [model, min, max] of [[kling, 3, 45], [seedance, 4, 30], [mini, 4, 15]]) {
    const spec = videoProvider.resolveModelCapabilities({ model });
    assert.equal(spec.supportedDurationSeconds[0], min);
    assert.equal(spec.maxDurationSeconds, max);
    for (const resolution of spec.resolutions) {
      assert.equal(videoPayload({ ...shot, model, resolution, durationSeconds: max }).duration, max);
    }
    for (const durationSeconds of [min - 1, 5.5, max + 1]) {
      assert.throws(() => videoPayload({ ...shot, model, durationSeconds }), /duration/);
    }
  }
});

test("Kling uses prompt and aspect_ratio, Seedance and MiniMax use content and ratio", () => {
  assert.deepEqual(videoPayload(shot), {
    model: kling, ...shot, aspect_ratio: "16:9", duration: 5, resolution: "480p",
  });
  for (const model of [mini, seedance]) {
    assert.deepEqual(videoPayload({ ...shot, model, resolution: "1080P" }), {
      model, duration: 5, resolution: model === mini ? "1080P" : "1080p",
      content: [{ type: "text", text: shot.prompt }], ratio: "16:9",
    });
  }
});

test("invalid or unsupported inputs spend nothing", async () => {
  const http = mock();
  for (const invalid of [{ model: "unknown" }, { model: "constructor" }, { resolution: "720p" },
    { inputImages: [{}] }, { inputVideos: [{}] }, { inputAudios: [{}] }, { audio: false },
    { prompt: " " }, { prompt: "a".repeat(2501) }, { aspectRatio: "5:2" }]) {
    await assert.rejects(generateVideo({ ...shot, ...invalid }, http));
  }
  await assert.rejects(generateVideo(shot, { ...http, key: "" }), /HOPBASE_API_KEY/);
  assert.equal(http.calls.length, 0);
});

for (const model of [kling, mini, seedance]) {
  test(model + " submits once, polls and returns the signed URL and settled USD cost", async () => {
    const wrap = task => model === seedance ? { task } : task;
    const http = mock(wrap({ id: "job_1" }), wrap({ status: "processing" }),
      { ...wrap({ status: "completed", outputs: [output] }), usage: { cost_usd: 0.5 } });
    const result = await generateVideo({ model, ...shot }, http);
    assert.deepEqual(http.calls.map(c => c.method), ["POST", "GET", "GET"]);
    assert.equal(http.calls[0].url, "https://api.hop-base.com/v1/video/generate");
    assert.equal(JSON.parse(http.calls[0].body).model, model);
    assert.equal(http.calls[1].url, "https://api.hop-base.com/v1/video/tasks/job_1");
    assert.ok(http.calls.every(c => c.redirect === "error" && c.headers.Authorization === "Bearer " + key));
    assert.equal(result.videos[0].url, output);
    assert.deepEqual(result.metadata, { taskId: "job_1", cost_usd: 0.5 });
  });
}

test("submission errors do not leak the key or retry POST", async () => {
  for (const reply of [new Error(key), new Response(key, { status: 402 }), { id: "../unexpected" }]) {
    const http = mock(reply);
    await assert.rejects(generateVideo(shot, http), e => !e.message.includes(key) && e.message.includes("Check GET"));
    assert.equal(http.calls.length, 1);
  }
});

test("failed tasks and untrusted outputs preserve the ID for recovery", async () => {
  for (const reply of [{ status: "failed", error: { message: key } }, { status: "bogus" },
    { status: "completed", outputs: ["https://example.invalid/clip"] }, new Error(key)]) {
    const http = mock({ id: "kt12" }, reply);
    await assert.rejects(generateVideo(shot, http), e => e.message.includes("tasks/kt12") && !e.message.includes(key));
    assert.equal(http.calls.length, 2);
  }
});

test("an aborted request never submits", async () => {
  const http = mock();
  await assert.rejects(generateVideo({ ...shot, signal: AbortSignal.abort() }, http), /interrupted/);
  assert.equal(http.calls.length, 0);
});
