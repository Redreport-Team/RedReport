interface Env {
  OPENROUTER_API_KEY?: string;
  FRONTEND_ORIGIN?: string;
}

const jsonHeaders = { "Content-Type": "application/json; charset=utf-8" };

function response(body: unknown, status: number, origin: string | null, allowedOrigin: string) {
  const headers = new Headers(jsonHeaders);
  headers.set("Vary", "Origin");
  if (origin === allowedOrigin || origin === "http://localhost:5173") {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
    headers.set("Access-Control-Max-Age", "86400");
  }
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const origin = request.headers.get("Origin");
    const allowedOrigin = env.FRONTEND_ORIGIN ?? "https://redreport.app";

    if (request.method === "OPTIONS") {
      if (origin !== allowedOrigin && origin !== "http://localhost:5173") {
        return response({ error: "This origin is not allowed." }, 403, origin, allowedOrigin);
      }
      return response({}, 204, origin, allowedOrigin);
    }

    const url = new URL(request.url);
    if (url.pathname !== "/api/draft-support-message") {
      return response({ error: "Not found." }, 404, origin, allowedOrigin);
    }
    if (origin !== allowedOrigin && origin !== "http://localhost:5173") {
      return response({ error: "This origin is not allowed." }, 403, origin, allowedOrigin);
    }
    if (request.method !== "POST") {
      return response({ error: "Method not allowed." }, 405, origin, allowedOrigin);
    }

    let notes: unknown;
    try {
      const body = await request.json() as { notes?: unknown };
      notes = body.notes;
    } catch {
      return response({ error: "Please send a valid request." }, 400, origin, allowedOrigin);
    }
    if (typeof notes !== "string" || notes.trim().length < 10) {
      return response({ error: "Please add at least 10 characters so the draft can reflect what you want to say." }, 400, origin, allowedOrigin);
    }
    if (notes.length > 3000) {
      return response({ error: "Please keep your notes under 3,000 characters." }, 400, origin, allowedOrigin);
    }
    if (!env.OPENROUTER_API_KEY) {
      return response({ error: "The writing helper is not configured yet." }, 503, origin, allowedOrigin);
    }

    try {
      const upstream = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.OPENROUTER_API_KEY}`,
          "Content-Type": "application/json",
          "HTTP-Referer": allowedOrigin,
          "X-OpenRouter-Title": "RedReport",
        },
        body: JSON.stringify({
          model: "openai/gpt-6.2-sol",
          max_tokens: 500,
          temperature: 0.2,
          messages: [
            {
              role: "system",
              content: "Help someone turn their notes into a short, clear, factual first-person message asking a support group or trusted contact for help. Preserve their facts, meaning, and uncertainty. Do not invent details, diagnose, investigate, or give legal advice. Use placeholders for missing details. Keep a calm, respectful tone. If they describe immediate danger, advise them to contact local emergency services or a trusted person now.",
            },
            {
              role: "user",
              content: `Help me put this experience into a short message asking for support. I will review and decide whether to share it.\n\nMy notes:\n${notes.trim()}`,
            },
          ],
        }),
      });
      const data = await upstream.json() as {
        error?: { message?: string };
        choices?: Array<{ message?: { content?: string | null } }>;
      };
      if (!upstream.ok) {
        console.error("OpenRouter request failed with status", upstream.status);
        return response({ error: "The writing helper is unavailable right now. Your notes are still here; please try again." }, 502, origin, allowedOrigin);
      }
      const draft = data.choices?.[0]?.message?.content?.trim();
      if (!draft) {
        return response({ error: "The writing helper returned an empty draft. Please try again." }, 502, origin, allowedOrigin);
      }
      return response({ draft }, 200, origin, allowedOrigin);
    } catch (error) {
      console.error("OpenRouter request error:", error instanceof Error ? error.message : "Unknown error");
      return response({ error: "The writing helper is unavailable right now. Your notes are still here; please try again." }, 502, origin, allowedOrigin);
    }
  },
};
