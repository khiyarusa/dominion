# UI / UX SPECIFICATION — WORLD WAR III: DOMINION

The interface must read as a **cinematic command environment**, not an admin dashboard with a dark
theme. Mobile portrait is the primary canvas (360 px), desktop is an expanded instrument panel.

---

## 1. Design research log

Reference pool (live URLs, verified reachable during discovery; visual teardown screenshots will be
captured into `docs/design/refs/` in Stage 1 before any screen is built):

| Source | What we take |
| --- | --- |
| https://www.awwwards.com/ | Editorial composition, restrained motion, typographic hierarchy |
| https://www.behance.net/ | Game key-art grading, poster-like density, negative space |
| https://dribbble.com/ | Component polish, icon weighting, micro-interaction timing |
| https://www.mobbin.com/ | Real mobile flows, bottom sheets, nav patterns across apps |
| https://m3.material.io/foundations/designing/structure | Touch target sizing, elevation logic |
| https://www.w3.org/WAI/WCAG21/Understanding/target-size.html | 44×44 CSS px minimum target (2.5.5) |
| https://web.dev/articles/accessible-tap-targets | ~48 dp practical target, 16 px base text |
| https://digital.gov/guides/mobile-principles/tap-targets | Standard font family, relative sizing |
| https://usertack.com/blog/strategy-game-ui-design | Strategy hierarchy: *status up top, actions at the thumb, only what changes the next decision* |
| https://gamedesign.gg/articles/game-ui-design-patterns | Navigation must answer "where am I / where is it / which way" |
| https://coloripop.github.io/mobile-design-patterns | Bottom nav = 3–5 persistent top-level destinations |
| Games studied for *patterns only* (no asset copying): Conflict of Nations, Call of War, Supremacy 1914, Hearts of Iron IV, Twilight Struggle, Radio Commander | Dense-but-legible status strips, operation timelines, order-of-battle lists, treaty ledgers, map-as-drill-down |

Synthesis (the five rules that drive every screen):

1. **One screen, one decision.** Each view has a single primary action at thumb height; everything
   else is secondary or hidden behind progressive disclosure.
2. **Status above, action below.** The top third answers "am I okay?"; the bottom third is reachable
   by one thumb.
3. **Numbers need context.** Never show a bare figure; pair it with a delta, a cap, or a consequence
   ("Steel 12.4k t · −8%/day · construction stalls in 2 days").
4. **Density by disclosure, not by shrinking.** Minimum body 14 px (16 px for prose), 44 px targets,
   and sheets/lists instead of micro-tables on phones.
5. **Motion explains change.** Animate the thing that changed (a bar filling, a border flashing once),
   never the whole page.

Explicitly rejected: glassmorphism stacks, neon gradients, 12 KPI tiles on one screen, animated
particles, decorative 3D globe on the dashboard, purple-on-dark "AI SaaS" palette.

---

## 2. Visual identity

### 2.1 Palette (OKLCH-derived hex, contrast-checked)

| Token | Hex | Use |
| --- | --- | --- |
| `--bg-abyss` | `#080B10` | app background |
| `--bg-surface` | `#0E141C` | cards, sheets |
| `--bg-raised` | `#141C26` | raised rows, inputs |
| `--bg-overlay` | `#1A2430` | hover/selected, menus |
| `--line-hairline` | `#223041` | 1 px separators (never full borders everywhere) |
| `--line-strong` | `#33465C` | focus ring base, table headers |
| `--ink-primary` | `#E9EFF7` | headings, key figures |
| `--ink-secondary` | `#A9B8C9` | labels, secondary values |
| `--ink-muted` | `#71839A` | metadata, timestamps |
| `--brass` | `#C9A25C` | national/command accent, primary CTA edge |
| `--brass-dim` | `#8E7440` | inactive brass |
| `--steel` | `#7FA8CC` | informational, links, chart series 1 |
| `--teal` | `#3FA98C` | positive delta, supply OK |
| `--amber` | `#D8A23F` | warning, low stock |
| `--crimson` | `#D1495B` | danger, deficit, war |
| `--crimson-deep` | `#7E2230` | danger background tint |
| `--violet` | `#8C7BD8` | diplomacy/alliance series |

Rules: brass is used **sparingly** (one primary action per view, one emblem per screen). Crimson is
never decorative. Charts use steel/teal/amber/violet; red only for loss.

Contrast targets: body text ≥ 7:1 on `--bg-abyss`, secondary ≥ 4.5:1, disabled ≥ 3:1 but visually
marked. Every color pair is validated in CI with a contrast unit test.

### 2.2 Typography

| Role | Font | Size / line-height / weight |
| --- | --- | --- |
| Display (country name, operation codename) | **Vazirmatn** 700 (Persian) + **Archivo** 700 (Latin) | 28/36 mobile, 36/44 desktop |
| H1 | same | 22/30 |
| H2 | same 600 | 18/26 |
| Body | Vazirmatn 400 / Archivo 400 | 15/26 mobile (Persian needs the extra leading), 15/24 desktop |
| Body small | 13/22 | dense lists, secondary |
| Label / overline | Vazirmatn 500, letter-spacing 0.02em | 11/16, uppercase for Latin only |
| Numeric / tabular | **Archivo** with `font-variant-numeric: tabular-nums` | 14–32, LTR inside RTL via `<bdi>` |
| Micro | 11/16 | timestamps, legal, badge counts |

Fonts: self-hosted, subset (Arabic + Latin + digits), `woff2`, `font-display: swap`, preload only
the body weight. Total budget ≤ 120 KB. No icon font — inline SVG sprite (≤ 18 KB) only.

Persian numerals: display locale numerals (`۰۱۲۳`) in prose and dates, tabular Latin numerals in
tables and prices to keep columns aligned. Both are configurable per user (`locale` preference).

### 2.3 Space, radius, elevation

- 4 px base grid; component padding 8/12/16; section gap 20/24; page gutter 16 (360 px) → 24 (768) →
  32 (desktop).
- Radii: 4 (chips), 8 (inputs), 12 (cards), 16 (sheets, top corners only), 999 (pills).
- Elevation is **hairline + tint**, not shadow spam: `border: 1px solid var(--line-hairline)` +
  `box-shadow: 0 8px 24px rgba(0,0,0,.35)` only for sheets/menus.
- Texture: one 2% opacity noise overlay on hero surfaces only; no gradient behind text.

### 2.4 Iconography and imagery

- Icons: 1.5 px stroke, 20/24 px, geometric, government/military neutral (no cartoon).
- Flags: SVG, 4:3 and 1:1 crops, lazy-loaded, `width`/`height` set to prevent CLS.
- Hero art (8 originals to be generated in Stage 1, reviewed by the owner):
  1. Cabinet war room, teal dusk, brass lamp (command centre).
  2. Refinery at night, amber flare, mist (economy).
  3. Container port cranes, cold dawn (market/trade).
  4. Armour column in dust, desaturated (military).
  5. Radar/operations room, blue screens (operations).
  6. Parliament chamber, low light (politics).
  7. Border checkpoint at dawn (territory).
  8. Alliance summit table, flags blurred (diplomacy).
  Grading: deep teal shadows, single warm accent, 35 mm feel, no text, no logos, no recognizable
  real persons, no gore. Optimised to AVIF/WebP at 3 widths (480/960/1440), ≤ 90 KB each.

---

## 3. Layout system

### 3.1 Mobile (360–430 px, portrait)

```
┌──────────────────────────────┐
│ status strip (safe-area) 52px│  country flag · name · treasury · alert bell
├──────────────────────────────┤
│                              │
│  content (scroll)            │  16px gutters, 12px card gaps
│  · primary status block      │
│  · "since you left" digest   │
│  · primary action            │
│  · secondary cards           │
│                              │
├──────────────────────────────┤
│ bottom nav 60px + inset      │  5 destinations, 44px targets, label 11px
└──────────────────────────────┘
```

- Safe areas: `env(safe-area-inset-*)`; bottom nav includes the inset.
- Primary CTA: sticky above nav (56 px) when a decision is pending; otherwise inline.
- Sheets: bottom sheet, 90dvh max, drag handle, backdrop `rgba(4,7,10,.6)`, escape/back closes.
- Never a horizontal scroll on the page; horizontal carousels only for KPI rails with visible peek.

### 3.2 Breakpoints

| Width | Layout |
| --- | --- |
| 360–599 | single column, bottom nav, sheets |
| 600–899 | 2-column cards, bottom nav retained |
| 900–1199 | left rail (72 px icons) replaces bottom nav, 2-column |
| ≥ 1200 | 240 px labeled sidebar + 12-col grid, max content 1440, right context panel 320 |

Desktop is a re-composition, not a stretch: the command centre becomes three columns (status /
digest+actions / world context).
Admin: desktop-first, 1440 target, tables with sticky headers, 900 px minimum supported.

---

## 4. Navigation and information architecture

Bottom nav (5 destinations, Persian labels + icon):

1. **فرماندهی** / Command — dashboard, alerts, active operations.
2. **اقتصاد** / Economy — overview, industry, construction, research, market.
3. **ارتش** / Military — order of battle, recruitment, operations, territory.
4. **دیپلماسی** / Diplomacy — relations, treaties, alliances, messages.
5. **جهان** / World — news, rankings, country profiles, map drill-down.

Header: flag + country name (tap → national overview), treasury compact, bell (notifications),
avatar (profile/settings). No hamburger on mobile.

All 22 required pages are reachable within ≤ 2 taps:

| Page | Entry |
| --- | --- |
| Auth | `/` when anonymous |
| Country selection | post-signup, or `/select` |
| Command centre | tab 1 root |
| National overview | header flag, or tab 1 → "کشور من" |
| Economy | tab 2 root |
| Industry | tab 2 → industry card |
| Construction | tab 2 → build CTA |
| Research | tab 2 → research card |
| Military | tab 3 root |
| Active operations | tab 1 alert card, tab 3 → operations |
| Territory | tab 3 → territory |
| Diplomacy | tab 4 root |
| Alliances | tab 4 → alliances |
| Market | tab 2 → market |
| Global world | tab 5 → world / map |
| Intelligence | tab 5 → intel |
| News | tab 5 root |
| Notifications | bell |
| Messaging | tab 4 → messages |
| Player profile | avatar → profile |
| Country profile | flag/name from lists |
| Settings | avatar → settings |

---

## 5. Screen specifications

### 5.1 Auth
Split hero on desktop (art left, form right); on mobile a 40vh art band over the form. Email +
password, "remember me" is implicit (30-day session), forgot-password via e-mail token, Turnstile
invisible. Error text under the field, never a toast only.

### 5.2 Country selection
Search field with continent/resource filters in a sticky sub-bar; result cards (flag, name, 3 chips:
population band, energy, industry; owner badge). Tap → full-height sheet with a 5-axis radar,
neighbours list, "why it is hard" note, and a single `ادعای حاکمیت` CTA with a confirmation sheet.
Unowned is default; owned cards are visibly dimmed with the owner handle. Empty state: "no country
matches these filters" + reset.

### 5.3 Command centre
- Header: country, government type, day counter (`روز ۱۲۷ از بحران`).
- **Status block** (hero card): treasury + delta, stability ring (no fake animation), energy balance
  bar (supply vs demand), readiness band, one-line verdict ("پایداری: شکننده").
- **Since you left**: max 5 ranked items (critical → info), each one line + "رسیدگی" link.
- **Decision card**: at most one pending decision (operation gate, treaty offer, crisis) with a
  countdown and two actions.
- **Action rail**: 4 thumb buttons (ساخت، تحقیق، بازار، دیپلماسی) 48 px.
- **World pulse**: 3 world headlines.
- No charts on the first screen. No map.

### 5.4 National overview
Identity card, government/policy summary, 6 key stats in a 2×3 grid with deltas, national history
timeline (last 10 events), prestige/reputation.

### 5.5 Economy
Tabs: نمای کل (overview) · صنعت · ساخت · تحقیق · بازار.
Overview: treasury card, revenue/cost waterfall (compact bars, not a pie), resource grid with
`amount · net/day · days of cover`, debt gauge, inflation/FX.
Industry: facility list grouped by region, efficiency bar with the binding constraint named
("محدودکننده: انرژی").
Construction: active orders with real completion time, queue, catalogue by category with cost/
duration/inputs, disabled state explains *why* ("فولاد کافی نیست: ۲۳٪").
Research: branch columns (mobile: accordion), tech card with effect, prerequisites, ETA, "شروع".
Market: resource selector, order book (5 levels each side, LTR price column), buy/sell sheet with
escrow preview and fee, my orders, price sparkline (SVG, no chart lib), honest empty state.

### 5.6 Military
Readiness summary, branch cards (personnel, equipment, readiness, supply days), recruitment sheet
with cost/upkeep preview, operations list (phase chips + next tick), operation detail = timeline,
force composition, decision buttons with consequences, battle report (banded outcome + factors).
Territory: list of regions with control %, occupier, production status; compact map toggle.

### 5.7 Diplomacy
Relations list sorted by tension, country detail with treaty history, offer composer (type → terms
form → review → send), inbox/outbox, active treaties with expiry countdown.
Alliances: my alliance dashboard (members, projects, treasury, chat), discover list, application flow.

### 5.8 World
News feed with category filters and severity ticks; rankings tabs (power, economy, military,
research, reputation); country profiles; "world map" as a drill-down (SVG regions, tap → sheet),
never the landing view. Intelligence: reports list with confidence bands and expiry.

### 5.9 Social
Notifications grouped by day, swipe-free (explicit mark-read), mute per category in settings.
Messages: conversation list + thread, composer with send cooldown, report action in the overflow.
Global chat: read-first, 30 s cooldown, slow mode banner, moderation notices.

### 5.10 Settings
Locale (fa/en), numerals, reduced motion, notification categories, sessions, security (password,
MFA), account deletion request (30-day grace), legal/attribution.

---

## 6. Component inventory (design-system)

`AppShell`, `TopBar`, `BottomNav`, `SideRail`, `PageHeader`, `Card`, `HairlineList`, `StatTile`,
`DeltaValue`, `ResourceMeter` (amount/cap/net/days), `StabilityDial` (SVG, no library), `Tabs`,
`SegmentedControl`, `Accordion`, `BottomSheet`, `Dialog`, `ConfirmSheet` (typed confirmation for
destructive), `Toast`, `Banner` (severity), `Timeline`, `ProgressTrack` (deterministic ETA),
`CountryCard`, `Flag`, `OwnerBadge`, `TreatyCard`, `OrderBook`, `Sparkline`, `RadarProfile`,
`BattleFactorBar`, `EmptyState`, `ErrorState`, `Skeleton`, `Countdown`, `NumberInput` (with unit and
guardrails), `ResourcePicker`, `RegionRow`, `PermissionHint`.

Every component: RTL-safe, keyboard reachable, 44 px minimum interactive area, `aria-*` where
semantic HTML is insufficient, no layout shift on load, dark-only (v1).

---

## 7. Motion

| Token | Duration | Use |
| --- | --- | --- |
| `motion.instant` | 90 ms | press feedback |
| `motion.fast` | 140 ms | tab/segment switch, chip select |
| `motion.base` | 200 ms | sheet enter, card reveal |
| `motion.slow` | 320 ms | page transition, battle result reveal |

Easing: `cubic-bezier(.2,.8,.2,1)` for enter, `(.4,0,1,1)` for exit. Only `transform` and `opacity`
animate. Progress bars animate width only when the underlying value changes (not continuously).
Battle/alert pulses: one 600 ms glow, then stop. `prefers-reduced-motion: reduce` → durations 0,
no transforms, no pulses. No parallax, no autoplay video, no confetti.

---

## 8. RTL and bilingual rules

- `dir="rtl"` on `<html>`, CSS **logical properties only** (`margin-inline`, `inset-inline`,
  `padding-block`). No `left/right` in component CSS (lint rule).
- Icons with direction (arrows, back) mirror; clocks, media controls, and the map do not.
- Numbers, prices, percentages, countdowns, and coordinates are wrapped in `<bdi dir="ltr">` so they
  render correctly inside RTL sentences.
- Charts/order books keep a mathematical LTR axis but labels in Persian; the book's price column is
  right-aligned inside its own LTR block.
- Mixed strings (operation codenames, alliance tags) use `unicode-bidi: isolate`.
- Persian typography: no letter-spacing on Arabic script (breaks joining); line-height ≥ 1.7;
  avoid all-caps; use ZWNJ correctly in copy review.
- English locale is supported by the same components; copy lives in `packages/design-system/i18n`
  with `fa` as the source of truth and `en` as a translation (both reviewed).

---

## 9. Accessibility

- WCAG 2.2 AA target: contrast, focus visible (2 px brass ring + 2 px offset), keyboard order,
  labels, error identification, target size 44 px.
- Font scaling: all type in `rem`; layout survives 200% zoom without horizontal scroll; the dense
  tables switch to cards under 200% zoom or < 480 px.
- Semantic landmarks (`header/nav/main`), one `h1` per page, skip link.
- Color is never the only signal: delta arrows + sign, severity icon + text.
- Reduced motion honored at the OS level; no flashing above 3 Hz.
- Screen reader: live region for new critical alerts only (not every market tick).
- Touch: 44×44 minimum, 8 px spacing between adjacent targets.

---

## 10. Performance budget (mobile-first)

| Budget | Target | Enforcement |
| --- | --- | --- |
| Initial JS (gzip) | ≤ 180 KB | CI size-limit on `player-web` entry |
| Per-route chunk | ≤ 60 KB | route-level `React.lazy` |
| CSS | ≤ 40 KB gzip | no utility framework bloat; design-system only |
| Fonts | ≤ 120 KB total | subset + preload body only |
| LCP (Moto G4 / Fast 3G profile) | ≤ 2.5 s | Lighthouse CI |
| INP | ≤ 200 ms | Playwright + CPU throttling 4× |
| CLS | < 0.05 | reserved media dimensions, skeletons |
| Images | AVIF/WebP, ≤ 90 KB hero, `srcset` | build check |
| Dashboard network | ≤ 6 requests, ≤ 250 KB | waterfall test |
| Map | only on territory/world route, lazy chunk | route split |

No chart library on the critical path (SVG primitives). No virtualized list unless > 80 rows. No
canvas/WebGL on the dashboard. React `memo` only where the profiler proves a win.

---

## 11. Visual QA process

Cycle: **Measure → Build → Render → Compare → Fix → Repeat**, with Playwright screenshots stored in
`docs/design/evidence/<date>/`.

Matrix per stage: 360×740, 390×844, 768×1024, 1440×900; fa and en; light/dark not applicable (dark
only); states = default, loading, empty, error, permission-denied, long content, 200% zoom, reduced
motion.

Checks: typography (no orphan headlines), spacing rhythm, 44 px targets, contrast, RTL mirroring,
number bidi, flag aspect ratios, image compression artefacts, overflow, safe-area on notch devices,
skeleton-to-content shift, focus rings, animation smoothness on 4× CPU throttle.

A screen is not "done" from source review alone; it needs a screenshot in the evidence folder and a
passing axe-core scan with zero critical issues.

---

## 12. Acceptance criteria

1. At 360 px, the command centre shows status + digest + one action without horizontal scroll and
   with all text ≥ 13 px (body 15 px).
2. Every interactive element is ≥ 44×44 CSS px and reachable one-handed in the bottom 60% zone.
3. Every screen has designed loading, empty, and error states (screenshot evidence).
4. RTL: no mirrored numbers, no clipped Persian descenders, no `left/right` CSS in components.
5. The market order book is readable at 360 px without zoom.
6. Lighthouse mobile: performance ≥ 85, accessibility ≥ 95, on the dashboard.
7. `prefers-reduced-motion` removes all non-essential animation.
8. No screen exceeds the JS/CSS budgets in §10.
9. Screens do not read as generic dashboards: one hero, one primary action, hairline density,
   restrained brass, original imagery.
10. Full keyboard navigation of auth, dashboard, build, market, and treaty flows.
