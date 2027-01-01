import { defineSingleProviderPluginEntry } from "openclaw/plugin-sdk/provider-entry";
import manifest from "./openclaw.plugin.json" with { type: "json" };
import { projectModels, wrapClaude } from "./models.js";
import { videoProvider } from "./video.js";

const { id, name, description, homepage, providerNames } = manifest;

function providerEntry(providerId) {
  const claude = providerId === "hopbase-claude";
  const { defaultModel } = manifest.modelCatalog.providers[providerId];
  return defineSingleProviderPluginEntry({
    id,
    name,
    description,
    manifest,
    provider: {
      id: providerId,
      label: providerNames[providerId],
      docsPath: homepage + "#configuration",
      manifestAuth: { defaultModel: providerId + "/" + defaultModel },
      // The Anthropic SDK appends /v1/messages. Keep its catalog on the root URL.
      catalog: claude ? {} : { liveModelDiscovery: { projectRows: projectModels } },
      ...(claude ? { wrapStreamFn: wrapClaude } : {}),
    },
  });
}

const entries = manifest.providers.map(providerEntry);

export default {
  id,
  name,
  description,
  register(api) {
    for (const entry of entries) entry.register(api);
    api.registerVideoGenerationProvider(videoProvider);
  },
};
