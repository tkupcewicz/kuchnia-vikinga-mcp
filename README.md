# kuchnia-vikinga-mcp

> **WIP** — wczesny prototyp, brak testów, API może się zmienić bez zapowiedzi.

Nieoficjalny serwer [Model Context Protocol](https://modelcontextprotocol.io/)
do panelu klienta cateringu [Kuchnia Vikinga](https://kuchniavikinga.pl).
Pozwala asystentowi LLM przeglądać aktywne zamówienie i wymieniać posiłki w
poszczególne dni — np. zaplanować dietę na cały miesiąc zgodnie z preferencjami.

Projekt nie jest afiliowany z Kuchnią Vikinga. Używasz na własną odpowiedzialność.

## Narzędzia

| Tool | Opis |
| --- | --- |
| `get_profile` | Profil konta (imię, email, adres, preferencje) |
| `get_client` | Dane klienta cateringu |
| `get_active_orders` | ID aktywnych zamówień |
| `get_order` | Pełne info o zamówieniu (dieta, daty, lista dostaw z `deliveryMealId`) |
| `get_delivery_menu` | Co jest aktualnie wybrane na dany dzień + makro |
| `get_meal_options` | Alternatywy dla konkretnego slotu (śniadanie / obiad / …) |
| `switch_meal` | Wymiana posiłku na inny wariant |

## Setup

```bash
npm install
npm run build
```

Wymagane zmienne środowiskowe — patrz `.env.example`:

```
KV_EMAIL=...
KV_PASSWORD=...
```

Rejestracja w Claude Code (`~/.claude.json`, sekcja `mcpServers`):

```json
"kuchnia-vikinga": {
  "type": "stdio",
  "command": "node",
  "args": ["/abs/path/to/kuchnia-vikinga-mcp/dist/index.js"],
  "env": { "KV_EMAIL": "...", "KV_PASSWORD": "..." }
}
```

Sesja (cookie jar) zapisywana jest w `~/.cache/kuchnia-vikinga-mcp/session.cookie`,
auto-relogin przy 401.
