# POM Vault — LLM Architecture

## Two-Lane LLM Architecture

### Primary: Runpod Serverless (Qwen2.5-VL-32B-Instruct-AWQ)
- Endpoint: https://api.runpod.ai/v2/e9tzice1b0dqwt/openai/v1
- Format: OpenAI-compatible
- Supports: text + vision (image_url)
- Cold start: 30-90 seconds (FlashBoot) when no worker is warm
- Warm: sub-second response
- Idle timeout: 5 seconds after last request

### Fallback: Claude API (Anthropic)
- Triggered automatically when:
  - Runpod returns 5xx error
  - Runpod request exceeds 120 second timeout
  - Network error reaching Runpod
- Claude model: claude-sonnet-4-20250514

### Why Local Qwen2.5-VL-7B Was Removed
Local inference on 8-core/16GB RAM was crashing on heavy tasks.
The 7B model in 4-bit quantization needed ~6GB, leaving insufficient
headroom for Node.js, PostgreSQL, and the Next.js build simultaneously.
Runpod serverless solves this: 32B parameter model, no local resource
contention, pay-per-use.

## Required Environment Variables

```
RUNPOD_API_KEY=          # from runpod.io > Settings > API Keys
RUNPOD_ENDPOINT_URL=     # https://api.runpod.ai/v2/YOUR_ID/openai/v1
RUNPOD_MODEL_NAME=       # Qwen/Qwen2.5-VL-32B-Instruct-AWQ
ANTHROPIC_API_KEY=       # from console.anthropic.com (fallback only)
```

## Cold Start User Experience
First request after the worker has been idle for 5+ seconds will take
30-90 seconds. Vault surfaces a warning message to the user:
"Runpod worker is warming up — first request may take 30-90 seconds."
Subsequent requests in the same session are fast (<2s).

## Code Location
- LLM client: server/src/services/llm.js
- callAI() — main entry point, handles routing and fallback
- callRunpod() — direct Runpod call
- callClaude() — direct Claude call
- checkRunpod() — health check

## Integration Tests (Rule 26)
Run: cd server && npm test
Must pass 3 consecutive green runs before marking complete.
Tests cover: env vars, Runpod success, Claude success, fallback chain, no local LLM references.
