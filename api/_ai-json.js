// Shared AI-completion helper for the stock AI features.
// Provider-agnostic: AI_PROVIDER = deepseek (default) | anthropic.
//   deepseek  → DEEPSEEK_API_KEY,  model AI_MODEL || deepseek-chat   (OpenAI-compatible, JSON mode, auto cache)
//   anthropic → ANTHROPIC_API_KEY, model AI_MODEL || claude-sonnet-5   (messages API, prompt caching; adaptive thinking on by default)
// Both return a parsed JSON object (first {...} block in the model output).

export function aiConfig() {
  const provider = (process.env.AI_PROVIDER || 'deepseek').toLowerCase();
  if (provider === 'anthropic') {
    return { provider, key: process.env.ANTHROPIC_API_KEY, keyName: 'ANTHROPIC_API_KEY', model: process.env.AI_MODEL || 'claude-sonnet-5' };
  }
  return { provider: 'deepseek', key: process.env.DEEPSEEK_API_KEY, keyName: 'DEEPSEEK_API_KEY', model: process.env.AI_MODEL || 'deepseek-chat' };
}

// Throws Error with .code='NO_KEY' (+ .keyName) when the configured provider's key is missing.
// `system` must instruct JSON output (DeepSeek JSON mode requires the word "json" in the prompt).
export async function aiCompleteJson({ system, user, maxTokens = 1024, timeoutMs }) {
  const cfg = aiConfig();
  if (!cfg.key) { const e = new Error(`${cfg.keyName} not configured`); e.code = 'NO_KEY'; e.keyName = cfg.keyName; e.provider = cfg.provider; throw e; }

  let text;
  if (cfg.provider === 'anthropic') {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': cfg.key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        // Sonnet 5+ thinks by default and thinking tokens count toward max_tokens → keep a floor so JSON isn't cut off.
        model: cfg.model, max_tokens: Math.max(maxTokens, 4096),
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: user }],
      }),
      signal: AbortSignal.timeout(timeoutMs || 35000),
    });
    if (!r.ok) throw new Error(`Anthropic HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const d = await r.json();
    text = (d?.content || []).filter(c => c.type === 'text').map(c => c.text).join('').trim();
  } else {
    const r = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: cfg.model, max_tokens: maxTokens, temperature: 0.3,
        response_format: { type: 'json_object' },
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      }),
      signal: AbortSignal.timeout(timeoutMs || 60000),
    });
    if (!r.ok) throw new Error(`DeepSeek HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const d = await r.json();
    text = (d?.choices?.[0]?.message?.content || '').trim();
  }

  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('model returned no JSON');
  return { json: JSON.parse(m[0]), provider: cfg.provider, model: cfg.model };
}
