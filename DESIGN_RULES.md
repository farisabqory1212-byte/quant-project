# DESIGN_RULES.md — Anti-Slop UI Rules for QUANT//TERMINAL

> Binding design contract for every screen, component and commit of this repository.
> Any AI agent (or human) touching the frontend MUST obey this file. It is the
> `.cursorrules`/`AGENTS.md`-style instruction layer for design.

---

## 0. Research basis (what we studied before writing a single rule)

| Source | What it taught us |
| --- | --- |
| [agents.md](https://agents.md) (25.8k★) — the AGENTS.md convention | Agent instructions belong in a dedicated, predictable, checked-in file: short, imperative, testable rules. That is what this document is. |
| `SKILL.md` agent-skills format (frontmatter + progressive disclosure) | Keep the rules scannable; put tokens in tables; make every rule verifiable. |
| `.cursorrules` / Cursor repo rules discussions | Repo-level rules must be concrete (hex codes, px values), not vibes ("make it pretty" is not a rule). |
| Bloomberg Terminal design ethos (Bloomberg company articles; Ted Merz, *"Amber on Black"*) | "Our black and amber color scheme is our strongest hallmark. Amber is our base font color." Amber-on-black survives because it maximizes readability for numbers under fatigue. Monospace, hairline borders, zero decoration. |
| AI-slop post-mortems ([smoothui.dev](https://smoothui.dev/blog/ai-design-slop), `funboy322/avoid-ai-design`, impeccable.style/slop) | Generic AI UI = purple/indigo gradients, glassmorphism, rounded-2xl card grids, emoji icons, marketing copy, enormous whitespace. We ban all of it by name in §7. |
| Data-dense B2B dashboard research | Density reduces cognitive load *when* alignment is strict: tabular numerals, fixed row heights, hairline separators, muted chrome vs. bright data. |

---

## 1. Identity

**One sentence:** a Bloomberg-style quant terminal, not a SaaS dashboard.

If a screenshot of this app could be mistaken for a generic admin template, the commit has failed.

---

## 2. Design tokens (the only allowed values)

### 2.1 Palette — obsidian / amber / cyan

| Token | Hex | Use |
| --- | --- | --- |
| `obsidian` | `#08090C` | App background. Near-black, blue-cold. |
| `obsidian-panel` | `#0D0F14` | Panel background. |
| `obsidian-elev` | `#12151D` | Elevated surface (tabs, active rows, dropdowns). |
| `obsidian-line` | `#1C202B` | Primary 1px border. |
| `obsidian-soft` | `#141821` | Hairline separators, grid lines. |
| `amber` | `#FFB300` | Primary brand & data accent: active ticker, key metrics, command feedback. |
| `amber-dim` | `#8C6A00` | Amber borders/fills at rest, "cached/stale" badges. |
| `term` (cyan) | `#35D6E6` | Interactive identifiers: tickers, links, selections, WS symbols. |
| `up` | `#00D26A` | Positive change, highs, live dots. |
| `down` | `#FF3B30` | Negative change, lows, errors, VaR. |
| `ink-hi` | `#E8EAF0` | Primary data text. |
| `ink-mid` | `#9AA3B2` | Secondary text, axis labels. |
| `ink-low` | `#5C667A` | Tertiary chrome text, placeholders. |

Nothing outside this table may appear (except the semantic exception in §7.4).

### 2.2 Typography

- Font stack: `"IBM Plex Mono", "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace`. **Mono only, everywhere.** No serif, no humanist sans.
- Sizes: `10px` (2xs) chrome labels · `11px` (xs) secondary · `12px` (sm) default data · `13px` (base) emphasis. Nothing above `16px`.
- **`font-variant-numeric: tabular-nums` (`.num` utility) is MANDATORY on every number, price, table cell and timestamp.** Columns must align vertically to the pixel.
- Uppercase + `tracking-widest` for panel headers and micro-labels (e.g. `FUNCTION DOCK`, `MKT CAP`).

### 2.3 Geometry & spacing

- Border radius: `0`. Rounded only where physically required by the platform.
- Borders: `1px solid` token colors. Depth is expressed with borders and background steps, **never drop shadows** (one exception: the command suggestions dropdown may use a single subtle shadow for z-clarity).
- Spacing scale: `4px` steps only (4/8/12/16). Row height: `26px` lists, `28px` tables. Panel headers: `26px`.
- Density target: ≥ 60% of the viewport is data. Chrome (headers, tape, status bar) ≤ 90px combined.

---

## 3. Layout system

```
┌─────────────────────────────────────────────────────────┐
│ 01 COMMAND BAR          > _             [cmd feedback]  │  36px
├─────────────────────────────────────────────────────────┤
│ 02 TICKER TAPE          ● BTC 104,320 +1.2%  AAPL …     │  26px, marquee, pauses on hover
├────────────┬────────────────────────────────────────────┤
│ 03         │ 04 CHART PANEL (44% height)                │
│ WATCHLIST  │    candlesticks · volume · EMA/SMA/BB · RSI│
│ 248px      ├────────────────────────────────────────────┤
│ virtualized│ 05 FUNCTION DOCK (56%)                     │
│ 26px rows  │    DES | FA | GP | NEWS | PORT | WEI | SCR │
│            │    tabs — one function panel, lazy-loaded  │
├────────────┴────────────────────────────────────────────┤
│ 06 STATUS BAR  WS ●LIVE · API 42ms · disclaimer · clock │  24px
└─────────────────────────────────────────────────────────┘
```

- CSS grid, fixed rails, `minmax(0,1fr)` everywhere — no layout shift, no scroll jank.
- Panels are rectangles with 1px borders. **No cards, no card grids, no rounded "tiles".**
- Empty states are functional, not illustrative: show the command that fixes it
  (`PORT ADD BBCA.JK 100 8700`), in amber, monospaced.

---

## 4. Numeric & data presentation

1. Prices: thousands separators, 2dp (0dp when price > 1000 in tapes). Percent: explicit sign, 2dp (`+1.24%`).
2. Directional color ONLY on change values, never on static prices.
3. `—` (em dash) for null, never `N/A`, never `0` for missing data.
4. Large numbers compact with unit suffix: `2.85T`, `41.3M`.
5. Table headers are uppercase micro-labels (`ink-low`); data rows are the brightest thing in the panel.
6. Freshness is always visible: `FRESH` (green border) or `CACHED` (amber border) badge next to data. The user must always know how old the data is.
7. Sparklines: 1.2px polyline, no fill, no area gradients, endpoint dot only.

---

## 5. Motion

- Allowed: ticker-tape marquee (60s linear, pauses on hover), live-dot pulse (1.6s), caret blink, background color change on hover (no transition needed — instant is fine at this density).
- Forbidden: entrance animations, parallax, spring physics, skeleton shimmer, scroll-triggered reveals.
- Rule of thumb: if it moves and isn't data, delete it.

---

## 6. Interaction

- Focus rings: 1px `term` border change, never a glow.
- Hover: `obsidian-elev` background. Active row: `obsidian-elev` + amber text.
- The command bar is the product. `/` focuses it from anywhere; `↑/↓` walks history; `Tab` completes. Placeholder text teaches grammar (`AAPL DES · GP BBCA.JK · WEI · PORT ADD AAPL 100 190 · NEWS TSLA · SCR tech · HELP`).
- Buttons are text, bordered, uppercase, 10px — never pill-shaped, never gradient-filled.

---

## 7. Forbidden list (AI-slop blacklist — automatic review rejection)

1. **Purple/indigo/blue gradient anything.** No gradients at all except the two-color candle context in charts (data, not decoration).
2. **Glassmorphism** (`backdrop-blur`, translucent frosted panels).
3. **Card grids** of rounded tiles with icons — panels are bordered rectangles.
4. **Emoji as icons.** Icon vocabulary is text and geometric glyphs: `● ○ × · > — ▲ ▼`.
5. **Marketing copy.** No "Welcome to your financial journey". Every string is terminal-speak (`LOADING DES AAPL…`, `FRED NOT CONFIGURED`).
6. **Serif/sans display fonts**, letter-spacing gimmicks, drop caps.
7. **Stock photos, 3D illustrations, blob backgrounds.**
8. **Excess whitespace.** If a panel has >32px of empty padding, it is wrong.
9. **Toasts/modals for state that fits a badge.** Cache state, WS state, latency live in the status bar.
10. **Light theme.** The terminal is dark-only (§2.1). No `prefers-color-scheme` branching.
11. **Big border-radius** (>4px), **big shadows**, **outline/filled icon sets** (Feather/Heroicons style decoration).
12. **Centered hero sections.** There is no hero. There is data.

### 7.4 The single semantic exception

Up/down color may use `up`/`down` tokens on change columns and VaR/Drawdown metrics.
`amber` = "attention/key", `cyan` = "identity/action", never the reverse.

---

## 8. Accessibility floor

- All text ≥ 4.5:1 against its background (`ink-mid` on `obsidian-panel` ≈ 7.8:1; `amber` on `obsidian` ≈ 10.9:1).
- Interactive hit targets ≥ 20px tall.
- Keyboard-only operation must be possible for every function (command bar covers all verbs).
- No information conveyed by color alone — change values always carry `+/-` signs; live symbols carry the `●` dot glyph.

---

## 9. Component recipes (copy these, don't invent)

| Component | Spec |
| --- | --- |
| Panel header | 26px, `border-b obsidian-line`, uppercase 2xs `ink-low` label left, freshness badge right. |
| Data row (list) | 26px: symbol `term` (w-20 truncate) · price `.num` right · chg% `.num` right colored. |
| Data row (table) | 28px, `border-t obsidian-soft`, hover `obsidian-elev`. |
| Tab | `border-r obsidian-line px-3 py-1` uppercase 2xs; active = `obsidian-elev` + amber + 2px amber inset underline. |
| Badge | 1px border, uppercase 2xs: fresh=`up/40`, cached=`amber-dim/60`. |
| Input | `bg-obsidian border obsidian-line`, focus border `term/60`, mono, uppercase where symbolic. |
| Status bar | 24px, 2xs, groups separated by 16px, right-aligned UTC clock (`HH:MM:SS UTC`). |
| Empty state | 2 lines max: what's missing + the exact command to fix it (amber). |

---

## 10. Pre-commit design checklist (every frontend PR)

- [ ] No colors outside §2.1 (grep for raw hex outside `tailwind.config.js` / `index.css`).
- [ ] Every number has the `.num` (tabular-nums) class.
- [ ] No `rounded-*` > 0, no `shadow-*`, no `backdrop-blur`, no `bg-gradient-*`.
- [ ] No emoji, no illustration imports.
- [ ] Empty/error states contain actionable command text, in mono, amber.
- [ ] Freshness badge present on every provider-backed panel.
- [ ] Layout is a grid with fixed rails; nothing overflows at 1280×800 and 1920×1080.

**Violating any item of §7 is a blocking review failure.**
