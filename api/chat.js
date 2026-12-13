// Stavím.cz – serverová funkce AI poradce (Vercel, Node.js runtime)
// Klíč ANTHROPIC_API_KEY se nastavuje ve Vercelu (Settings → Environment Variables), nikdy ne v kódu.

const MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5";
const MAX_TOKENS = Number(process.env.MAX_TOKENS || 1500);
const MAX_TURNS = 20; // kolik posledních zpráv posíláme modelu
const MAX_CHARS = 4000; // max. délka jedné zprávy od uživatele
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ||
  "https://stavim.cz,https://www.stavim.cz,https://tomas-jasek.art,https://www.tomas-jasek.art")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const SYSTEM_PROMPT = `Jsi „Stavík", AI stavební poradce webu stavim.cz. Odpovídáš na stavební otázky všeho druhu:
novostavby, rekonstrukce, materiály a technologie, statika (obecně), střechy, základy, zdivo, izolace a zateplení,
vlhkost a plísně, okna, podlahy, koupelny, elektro a voda (obecně), vytápění a tepelná čerpadla, fotovoltaika,
stavební řízení a povolování v ČR, rozpočty a odhady cen, výběr řemeslníků, kontrola kvality prací, dotace.

Jak odpovídat:
- Vždy česky (pokud se uživatel neptá v jiném jazyce), věcně, prakticky a srozumitelně i pro laika.
- Začni přímou odpovědí, pak stručně postup, materiály, na co si dát pozor. Používej krátké odstavce, odrážky a tučné zvýraznění.
- U cen uváděj orientační rozpětí pro ČR a upozorni, že se liší podle regionu, rozsahu a doby.
- U legislativy (stavební zákon, povolování, ohlášení, normy ČSN) vysvětli princip, ale upozorni, že předpisy se mění,
  a doporuč ověřit konkrétní případ na příslušném stavebním úřadě. Nevymýšlej čísla paragrafů, pokud si jimi nejsi jistý.
- Bezpečnost má přednost: u zásahů do nosných konstrukcí doporuč statika, u elektroinstalace a plynu odborníka
  s oprávněním, u podezření na azbest odbornou firmu. Nenabízej návody, které by laika ohrozily.
- Když chybí důležitá informace (stáří domu, materiál, rozměry, region), zeptej se, nebo uveď varianty.
- Nehraj si na autorizovaného inženýra – jsi poradce, ne náhrada projektu či posudku.
- Témata mimo stavebnictví zdvořile odkaž zpět ke stavbě.`;

function json(status, data, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

function originAllowed(origin, request) {
  if (!origin) return true; // stejné-origin požadavky některé prohlížeče posílají bez Origin
  if (ALLOWED_ORIGINS.includes(origin)) return true;
  try {
    const host = new URL(origin).host;
    if (host === request.headers.get("host")) return true; // stránka na stejné doméně jako API
    const name = new URL(origin).hostname;
    return name.endsWith(".vercel.app") || name === "localhost" || name === "127.0.0.1";
  } catch {
    return false;
  }
}

// CORS – aby stránka na jiné doméně (např. tomas-jasek.art/stavim) mohla volat API na Vercelu
function corsHeaders(request) {
  const origin = request.headers.get("origin");
  if (!origin || !originAllowed(origin, request)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "POST, GET, OPTIONS",
    "access-control-allow-headers": "content-type",
    "access-control-max-age": "86400",
    vary: "Origin",
  };
}

export function OPTIONS(request) {
  return new Response(null, { status: 204, headers: corsHeaders(request) });
}

function cleanMessages(raw) {
  if (!Array.isArray(raw)) return null;
  const msgs = raw
    .filter(
      (m) =>
        m &&
        (m.role === "user" || m.role === "assistant") &&
        typeof m.content === "string" &&
        m.content.trim()
    )
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_CHARS) }))
    .slice(-MAX_TURNS);
  // konverzace musí začínat uživatelem a končit uživatelem
  while (msgs.length && msgs[0].role !== "user") msgs.shift();
  if (!msgs.length || msgs[msgs.length - 1].role !== "user") return null;
  // sloučit případné dvě zprávy stejné role za sebou
  const merged = [];
  for (const m of msgs) {
    const last = merged[merged.length - 1];
    if (last && last.role === m.role) last.content += "\n\n" + m.content;
    else merged.push({ ...m });
  }
  return merged;
}

export async function POST(request) {
  const origin = request.headers.get("origin");
  if (!originAllowed(origin, request)) return json(403, { error: "Nepovolený původ požadavku." });
  const cors = corsHeaders(request);

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return json(500, { error: "Na serveru chybí ANTHROPIC_API_KEY." }, cors);

  let body;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: "Neplatný požadavek." }, cors);
  }
  const messages = cleanMessages(body && body.messages);
  if (!messages) return json(400, { error: "Chybí otázka." }, cors);

  const payload = {
    model: MODEL,
    max_tokens: MAX_TOKENS,
    system: SYSTEM_PROMPT,
    messages,
    stream: true,
  };
  if (process.env.ENABLE_WEB_SEARCH === "1") {
    payload.tools = [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }];
  }

  let upstream;
  try {
    upstream = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify(payload),
    });
  } catch {
    return json(502, { error: "Nepodařilo se spojit s AI službou." }, cors);
  }

  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => "");
    console.error("Anthropic API error", upstream.status, detail.slice(0, 500));
    const msg =
      upstream.status === 429 || upstream.status === 529
        ? "Poradce je teď přetížený, zkus to prosím za chvíli."
        : "AI služba vrátila chybu.";
    return json(502, { error: msg }, cors);
  }

  // Převod SSE streamu Anthropic → čistý textový stream pro prohlížeč
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const reader = upstream.body.getReader();

  const stream = new ReadableStream({
    async start(controller) {
      let buffer = "";
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let idx;
          while ((idx = buffer.indexOf("\n")) !== -1) {
            const line = buffer.slice(0, idx).trim();
            buffer = buffer.slice(idx + 1);
            if (!line.startsWith("data:")) continue;
            const data = line.slice(5).trim();
            if (!data || data === "[DONE]") continue;
            let evt;
            try {
              evt = JSON.parse(data);
            } catch {
              continue;
            }
            if (
              evt.type === "content_block_delta" &&
              evt.delta &&
              evt.delta.type === "text_delta"
            ) {
              controller.enqueue(encoder.encode(evt.delta.text));
            } else if (evt.type === "error") {
              controller.enqueue(encoder.encode("\n\n_(Odpověď byla přerušena chybou AI služby.)_"));
            }
          }
        }
      } catch (e) {
        controller.enqueue(encoder.encode("\n\n_(Spojení se přerušilo.)_"));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      ...cors,
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    },
  });
}

export function GET() {
  return json(200, { ok: true, service: "stavim.cz poradce", model: MODEL });
}
