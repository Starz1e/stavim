# stavím.cz

AI poradce na stavební otázky všeho druhu. Je to jedna statická stránka (`index.html`) a jedna serverová funkce (`api/chat.js`), která volá Claude přes Anthropic API. Klíč zůstává na serveru.

## Nasazení (Vercel + GitHub)

1. Na [vercel.com/new](https://vercel.com/new) se přihlas přes GitHub a naimportuj repozitář `stavim.cz`. Framework nech na **Other** a nic dalšího neměň.
2. Před kliknutím na **Deploy** otevři **Environment Variables** a přidej:
   - `ANTHROPIC_API_KEY` = tvůj klíč z console.anthropic.com
3. Klikni na **Deploy**.
4. V projektu otevři **Settings → Domains**, přidej `stavim.cz` a `www.stavim.cz` a u registrátora domény nastav DNS záznamy, které ti Vercel ukáže. Obvykle to je:
   - `A` záznam pro `@` → `76.76.21.21`
   - `CNAME` pro `www` → `cname.vercel-dns.com`

## Volitelné proměnné

| Proměnná | Výchozí hodnota | K čemu je |
|---|---|---|
| `ANTHROPIC_MODEL` | `claude-sonnet-5-5` | `claude-haiku-5-5` je levnější a rychlejší |
| `MAX_TOKENS` | `1500` | maximální délka jedné odpovědi |
| `ENABLE_WEB_SEARCH` | vypnuto | `1` zapne vyhledávání na webu (aktuální ceny, předpisy) |
| `ALLOWED_ORIGINS` | `https://stavim.cz,https://www.stavim.cz` | domény, ze kterých smí chodit dotazy |

**Tip:** v console.anthropic.com si nastav měsíční limit útraty. Web je veřejný.
