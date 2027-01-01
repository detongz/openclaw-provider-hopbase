import { setTimeout as wait } from "node:timers/promises";
import { apiRoot } from "./models.js";

const kling = "kling-v4-5-preview";
const seedance = "dreamina-seedance-2-5-260628";
const minimax = "MiniMax-H3-SelfHosted";
const ratios = ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"];

// Published text-to-video list rates. Seedance bills tokens, even for a
// fixed duration. Never use its rate as a per-second estimate.
export const videoCatalog = {
  [kling]: {
    min: 3, max: 45, unit: "USD/second",
    rates: { "480P": 0.05882, "1080P": 0.2206 },
  },
  [seedance]: {
    min: 4, max: 30, unit: "USD/1M video tokens",
    rates: { "480P": 10.7, "720P": 10.7, "1080P": 11.7, "4K": 4.7 },
  },
  [minimax]: {
    min: 4, max: 15, unit: "USD/second",
    rates: { "480P": 0.04367647, "768P": 0.05514706, "1080P": 0.07352941,
      "2K": 0.09191176, "4K": 0.11029412 },
  },
};

function capabilities(model) {
  if (!Object.hasOwn(videoCatalog, model)) return;
  const { min, max, rates } = videoCatalog[model];
  return {
    maxVideos: 1, supportsDuration: true, maxDurationSeconds: max,
    supportedDurationSeconds: Array.from({ length: max - min + 1 }, (_, i) => min + i),
    supportsAspectRatio: true, aspectRatios: ratios,
    supportsResolution: true, resolutions: Object.keys(rates),
    imageToVideo: { enabled: false }, videoToVideo: { enabled: false },
  };
}

export function videoPayload(req) {
  const { model = kling, durationSeconds: duration = 5, aspectRatio = "16:9" } = req;
  const spec = capabilities(model);
  if (!spec) throw new Error("Unknown HopBase video model.");
  if ([req.inputImages, req.inputVideos, req.inputAudios].some(items => items?.length)
      || req.audio != null || req.size != null || req.watermark != null) {
    throw new Error("Only text, duration, resolution and aspect ratio are supported.");
  }
  const prompt = req.prompt?.trim();
  if (!prompt || (model === kling && [...prompt].length > 2500)
      || (model === minimax && [...prompt].length > 7000)) throw new Error("Invalid video prompt.");
  const resolution = (req.resolution ?? "480P").toUpperCase();
  if (!spec.resolutions.includes(resolution)) throw new Error("Unsupported resolution.");
  if (!spec.supportedDurationSeconds.includes(duration)) throw new Error("Invalid duration.");
  if (!ratios.includes(aspectRatio)) throw new Error("Unsupported aspect ratio.");
  const common = { model, duration, resolution: model === minimax ? resolution : resolution.toLowerCase() };
  if (model === kling) return { ...common, prompt, aspect_ratio: aspectRatio };
  return { ...common, content: [{ type: "text", text: prompt }], ratio: aspectRatio };
}

async function send(path, { key, request, signal }, payload) {
  let response;
  try {
    signal.throwIfAborted();
    response = await request(apiRoot + "/video/" + path, {
      method: payload ? "POST" : "GET",
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: payload ? JSON.stringify(payload) : undefined,
      redirect: "error",
      signal,
    });
    if (response.ok) return await response.json();
  } catch {
    throw new Error("Video request interrupted or invalid reply.");
  }
  throw new Error("Video HTTP " + response.status);
}

export async function generateVideo(req, {
  key = process.env.HOPBASE_API_KEY?.trim(), request = fetch, sleep = wait,
} = {}) {
  if (!key) throw new Error("Set HOPBASE_API_KEY in the gateway environment.");
  const payload = videoPayload(req);
  const timer = AbortSignal.timeout(req.timeoutMs ?? 900000);
  const signal = req.signal ? AbortSignal.any([timer, req.signal]) : timer;
  const options = { key, request, signal };
  let id;
  try {
    const submitted = await send("generate", options, payload);
    const value = submitted?.task?.id ?? submitted?.id;
    if (typeof value !== "string" || !/^[a-zA-Z0-9_-]{1,256}$/.test(value) || value.includes(key)) {
      throw new Error("Missing or invalid task ID.");
    }
    id = value;
    for (;;) {
      await sleep(5000, undefined, { signal });
      const result = await send("tasks/" + id, options);
      const task = result?.task ?? result;
      if (["pending", "queued", "processing"].includes(task?.status)) continue;
      if (task?.status === "failed") throw new Error("Video generation failed.");
      if (task?.status !== "completed") throw new Error("Unknown video status.");
      const url = task.outputs?.[0];
      if (typeof url !== "string" || !url.startsWith("https://api.hop-base.com/") || url.includes(key)) {
        throw new Error("Missing or untrusted video URL.");
      }
      const metadata = { taskId: id };
      if (typeof result.usage?.cost_usd === "number") metadata.cost_usd = result.usage.cost_usd;
      return { model: payload.model, videos: [{ url, mimeType: "video/mp4" }], metadata };
    }
  } catch (error) {
    const message = signal.aborted ? "Video wait interrupted." : error.message;
    const check = id ? "Check GET /v1/video/tasks/" + id : "Check GET /v1/video/tasks";
    throw new Error(message + " " + check + " before submitting again.");
  }
}

export const videoProvider = {
  id: "hopbase",
  label: "HopBase",
  defaultModel: kling,
  defaultTimeoutMs: 900000,
  models: Object.keys(videoCatalog),
  capabilities: capabilities(kling),
  resolveModelCapabilities: ({ model = kling }) => capabilities(model),
  isConfiguredAsync: async () => Boolean(process.env.HOPBASE_API_KEY?.trim()),
  generateVideo,
};
