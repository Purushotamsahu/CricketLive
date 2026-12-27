import { env } from '../config/env.js';

const ABUSIVE_PATTERNS = [
  /\b(idiot|stupid|moron|loser|dumbass|scumbag|bastard|asshole|bitch|fuck|fucker|fucking|shit|shithead|dick|cunt|retard|slur)\b/i,
  /\b(kill\s+yourself|kys|go\s+die|beat\s+you\s+up|i\s+will\s+hurt|shut\s+the\s+hell\s+up|trash\s+human)\b/i,
  /\b(hate\s+you|you\s+suck|worthless\s+piece|disgusting\s+pig)\b/i
];

export interface ModerationResult {
  allowed: boolean;
  reason: string;
  source: 'heuristic' | 'llm';
}

export function heuristicModerate(text: string): ModerationResult {
  const cleaned = text.trim();
  if (!cleaned) {
    return { allowed: false, reason: 'Message cannot be empty.', source: 'heuristic' };
  }
  const normalized = cleaned.replace(/[@$!*_.0-9]/g, (ch) => {
    const map: Record<string, string> = { '@': 'a', '$': 's', '!': 'i', '0': 'o', '1': 'i', '3': 'e' };
    return map[ch] ?? ch;
  });

  for (const pat of ABUSIVE_PATTERNS) {
    if (pat.test(cleaned) || pat.test(normalized)) {
      return {
        allowed: false,
        reason: 'Abusive or hateful language detected. Please keep the fan room respectful.',
        source: 'heuristic'
      };
    }
  }
  return { allowed: true, reason: '', source: 'heuristic' };
}

export async function moderateChatMessage(text: string): Promise<ModerationResult> {
  const fast = heuristicModerate(text);
  if (!fast.allowed) return fast;

  // Optional LLM moderation pass when key is configured
  const hasKey = Boolean(env.geminiApiKey || env.groqApiKey || env.openRouterApiKey);
  if (!hasKey) return fast;

  try {
    const prompt = `Classify if the following live cricket fan chat message contains abuse, harassment, hate speech, threats, or severe profanity. Reply ONLY valid JSON: {"allowed":true} or {"allowed":false,"reason":"short reason"}. Mild sports banter like "what a bad shot" or "come on India!" is allowed.\nMessage: ${JSON.stringify(text)}`;
    const raw = await quickLlmCall(prompt, 60);
    if (raw) {
      const match = raw.match(/\{[\s\S]*\}/);
      if (match) {
        const parsed = JSON.parse(match[0]) as { allowed?: boolean; reason?: string };
        if (parsed.allowed === false) {
          return {
            allowed: false,
            reason: parsed.reason || 'Message flagged by AI moderator.',
            source: 'llm'
          };
        }
      }
    }
  } catch {
    // Fail open only after fast heuristic passed so chat never breaks on provider timeout
  }
  return fast;
}

async function quickLlmCall(prompt: string, maxTokens: number): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    if (env.geminiApiKey) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${env.geminiModel}:generateContent?key=${env.geminiApiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { maxOutputTokens: maxTokens, temperature: 0 }
        })
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
      return data.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
    }

    const endpoint = env.groqApiKey
      ? 'https://api.groq.com/openai/v1/chat/completions'
      : 'https://openrouter.ai/api/v1/chat/completions';
    const apiKey = env.groqApiKey || env.openRouterApiKey;
    const model = env.groqApiKey ? env.groqModel : env.openRouterModel;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      signal: controller.signal,
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: prompt }],
        max_tokens: maxTokens,
        temperature: 0
      })
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return data.choices?.[0]?.message?.content ?? null;
  } finally {
    clearTimeout(timer);
  }
}
