export const apiRoot = "https://api.hop-base.com/v1";

// Intersect the key's model list with the curated chat catalog. Never route a
// newly listed image/video or Anthropic-only model to Chat Completions.
export function projectModels(rows, catalog = []) {
  const ids = new Set(rows.map(row => row?.id));
  return catalog.filter(model => ids.has(model.id));
}

export async function discoverModels(key, request = fetch) {
  if (!key?.trim()) throw new Error("Provide a HopBase key in the environment.");
  let body, status;
  try {
    const response = await request(apiRoot + "/models", {
      method: "GET",
      headers: { Authorization: "Bearer " + key.trim() },
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    if (response.ok) body = await response.json();
    else status = response.status;
  } catch {
    throw new Error("Discovery failed. Check network and response format.");
  }
  if (status != null) throw new Error("Discovery HTTP " + status);
  if (!Array.isArray(body?.data)) throw new Error("Expected a models data array.");
  const ids = body.data.map(row => row?.id).filter(id =>
    typeof id === "string" && /^[a-zA-Z0-9_.:/-]+$/.test(id) && !id.includes(key.trim()));
  return [...new Set(ids)].sort();
}

// Claude 5.6 always uses adaptive thinking and rejects sampling parameters.
export function wrapClaude({ streamFn }) {
  if (!streamFn) return;
  const wrapped = (model, context, options = {}) => streamFn(model, context, {
    ...options,
    async onPayload(payload, currentModel) {
      const data = await options.onPayload?.(payload, currentModel) ?? payload;
      const { temperature, top_p, top_k, thinking, ...rest } = data;
      return rest;
    },
  });
  return Object.assign(wrapped, { preservesGenericCompatibility: true });
}
