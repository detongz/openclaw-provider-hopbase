# HopBase for OpenClaw

[![Offline tests](https://github.com/detongz/openclaw-provider-hopbase/actions/workflows/test.yml/badge.svg)](https://github.com/detongz/openclaw-provider-hopbase/actions/workflows/test.yml)

Use seven chat models and three text-to-video models through [HopBase](https://hop-base.com/en/docs). This community plugin registers two chat providers and a separate `video_generate` provider. You can list the models your key can access before paying for a prompt.

## Install from GitHub

Use OpenClaw 2026.12.26 or later with a compatible Node runtime (Node 24.16+ on the 24.x line, or 26.1+). Review the checkout before installing. OpenClaw provides the plugin SDK. No build step or npm package download is needed to run the tests.

```bash
git clone https://github.com/detongz/openclaw-provider-hopbase.git
cd openclaw-provider-hopbase
node --test
openclaw plugins install "$PWD"
openclaw plugins inspect hopbase
```

## Configuration

Supply keys through the gateway’s environment or a local secret manager. Keep keys out of source control, command arguments and chat. Restart the gateway after changing its environment. A background service may have a different environment from your shell.

| OpenClaw provider | Environment variable | Protocol and base URL |
| --- | --- | --- |
| `hopbase` | `HOPBASE_API_KEY` | OpenAI Chat Completions at `https://api.hop-base.com/v1` and video tasks |
| `hopbase-claude` | `HOPBASE_CLAUDE_API_KEY` | Anthropic Messages at `https://api.hop-base.com` |

If one key covers both, set both variables from the same secret. Claude’s SDK adds `/v1/messages` itself. A trailing `/v1` in its base URL causes a duplicated path. Use a Claude group that supports direct SDK access. The video adapter reads `HOPBASE_API_KEY` directly from the gateway environment.

### Check access before spending

From the checkout, run the helper for each key you use. Each command makes one read-only `GET https://api.hop-base.com/v1/models` request ($0). It prints exact IDs, including models outside this plugin’s catalog.

```bash
node scripts/discover.js
node scripts/discover.js --claude
```

Choose an ID returned for that key. The OpenAI provider filters live discovery to its five chat models. Claude uses a static catalog. A built-in catalog entry alone does not confirm access.

```bash
openclaw gateway restart
openclaw models list --provider hopbase --refresh
openclaw models list --provider hopbase-claude
openclaw models set hopbase/deepseek-v4.1-flash-1214
```

For Claude, select e.g. `openclaw models set hopbase-claude/claude-sonnet-5-6`. Sending messages and generating videos can incur charges. Your prompts and any context OpenClaw includes go to HopBase. Review tool access before enabling generation.

## Chat catalog

Official USD list prices per **1 million tokens**, checked 2027-01-01. Model IDs link to their HopBase specifications.

| Provider | Model ID | Input | Cached input | Output |
| --- | --- | ---: | ---: | ---: |
| hopbase | [gpt-6.3-astra](https://hop-base.com/en/docs/models/gpt-6.3-astra) | $8 | $0.40 | $40 |
| hopbase | [gpt-6.2-sol](https://hop-base.com/en/docs/models/gpt-6.2-sol) | $2 | $0.10 | $10 |
| hopbase-claude | [claude-opus-5-6](https://hop-base.com/en/docs/models/claude-opus-5-6) | $4 | $0.20 | $20 |
| hopbase-claude | [claude-sonnet-5-6](https://hop-base.com/en/docs/models/claude-sonnet-5-6) | $2 | $0.10 | $10 |
| hopbase | [gemini-3.8-flash](https://hop-base.com/en/docs/models/gemini-3.8-flash) | $0.75 | $0.075 | $3.75 |
| hopbase | [deepseek-v4.1-flash-1214](https://hop-base.com/en/docs/models/deepseek-v4.1-flash-1214) | $0.2941 | $0.005882 | $1.176 |
| hopbase | [glm-5.3-us](https://hop-base.com/en/docs/models/glm-5.3-us) | $1.131 | $0.283 | $3.957 |

The plugin advertises text input and caps generation at 32,768 tokens. GPT prices above are for contexts up to 272K tokens. Longer contexts use twice the input and cached rates and 1.5 times the output rates. DeepSeek shows peak pricing. Off-peak rates are half the listed values. Claude 5.6 uses adaptive thinking, so the plugin removes incompatible sampling and thinking overrides. Use automatic or no tool choice with Claude.

## Video generation

In OpenClaw, use `video_generate action=list` to inspect available video providers. For a paid generation, specify a model such as `hopbase/kling-v4-5-preview`, a prompt, duration, aspect ratio and resolution. This adapter supports **text-to-video only** and defaults to a 5-second 480p clip in 16:9. The following list prices cover text prompts without reference media.

| Model ID | Seconds | Resolution and official USD list rates |
| --- | --- | --- |
| [kling-v4-5-preview](https://hop-base.com/en/docs/models/kling-v4-5-preview) | 3–45 | Per second · 480p $0.05882 · 1080p $0.2206 |
| [dreamina-seedance-2-5-260628](https://hop-base.com/en/docs/models/dreamina-seedance-2-5-260628) | 4–30 | Per **1M video tokens** · 480p/720p $10.70 · 1080p $11.70 · 4K $4.70 |
| [MiniMax-H3-SelfHosted](https://hop-base.com/en/docs/models/MiniMax-H3-SelfHosted) | 4–15 | Per second · 480p $0.04368 · 768p $0.05515 · 1080p $0.07353 · 2K $0.09191 · 4K $0.11029 |

Kling always includes sound at no extra charge. Its API defaults to 1080p if resolution is omitted, so this plugin explicitly sends the draft resolution. For first and last frames or a cost preview, use the [offline-first Kling runner](https://github.com/detongz/hopbase-api-skill/blob/main/docs/kling45-anime-director.md). Seedance 1080p and 4K depend on key access. Higher resolutions can consume more tokens per second.

The plugin submits one `POST /v1/video/generate` and polls `GET /v1/video/tasks/{task_id}` every five seconds. The default timeout is 15 minutes. A timeout can leave the job running. Use the reported task ID or check `GET /v1/video/tasks` with the same key before retrying to avoid a duplicate charge. Keep result links private and download within 24 hours. [Video task lifecycle](https://hop-base.com/en/docs/media/video) · [OpenClaw video tool](https://docs.openclaw.ai/tools/video-generation)

## Billing and affiliation

**Actual charge = official price × group multiplier**. Display rates are rounded. The catalog estimates spend using static rates. Check terminal `usage.cost_usd` or Console Usage for actual charges, especially for streaming, long contexts and time-based rates. [Public pricing](https://hop-base.com/pricing) · [Pricing feed](https://api.hop-base.com/api/v1/models/pricing) · [Enterprise inquiry](https://hop-base.com/#contact)

[Create a HopBase account](https://api.hop-base.com/login?tab=register&inv=d8cb8ays&utm_source=github&utm_medium=openclaw_plugin&utm_campaign=openclaw_provider_hopbase). I’m a HopBase partner. This is a partner referral link and I may earn a commission at no extra cost to you. This project is independently maintained by [DetongZ](https://github.com/detongz).

## Development

`node --test` runs offline with a stubbed SDK boundary and mocked HTTP responses. No API key is required. With the OpenClaw peer installed locally, run `node scripts/check-sdk.js` to check registration and static catalogs against the actual SDK offline. The [manifest](openclaw.plugin.json) contains the chat catalog. [video.js](video.js) keeps video billing units and capabilities separate. Integration references include [Sidehop](https://github.com/SidehopAI/openclaw-provider), [Scaleway](https://github.com/scaleway/openclaw-provider) and [BeatAPI](https://github.com/BeatAPI/openclaw-provider-beatapi).

[MIT license](LICENSE)
