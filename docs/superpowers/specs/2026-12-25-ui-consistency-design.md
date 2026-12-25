# UI consistency pass: design

Follow-up to `2026-12-12-ui-overhaul-design.md`, which built the design system. Screens added since then, and parts left pending, do not all use it.

## Intent

Every component should look as if it was built from the same design pattern. Today the app feels "a bit random", and that is the main complaint to fix before leaving beta (week of 2026-12-28).

## Goals

- One set of shared components and size rules, used by every screen.
- New screens match by default because they compose those components.

## Non-goals

- No visual rebrand. Themes, fonts, colours and the floating-card shell stay as DESIGN.md records them.
- No React and no Astryx packages. Only its discipline is borrowed: components before raw HTML, tokens only, frame before content, long lists as rows.
- No new features, no layout or navigation changes.
- The mini player follows its own plan (`docs/superpowers/plans/2026-12-24-mini-player-redesign.md`).

## Anti-goals

- A shared component that needs many one-off props to fit its callers.
- A regression in keyboard use, reduced motion, or English and Japanese layout.

## Approaches

- **A. Shared components first (chosen).** Define the rules, update `components/ui/`, move screens onto them. Touches most screens, but removes duplicate markup.
- **B. Restyle only.** Faster and safer, but duplicates stay and the screens drift again.
- **Rebuild screens.** Rejected as too risky in the last week of beta.

## The pattern

| Part | Rule | Component |
|---|---|---|
| Control height | sm 28px, md 36px, lg 44px, as `--control-sm/md/lg` | used by all below |
| Text button | pill, `primary` / `secondary` / `ghost` / `danger` | `ui/BaseButton` |
| Icon button | round, same three heights | `ui/IconButton` (gains `size`) |
| Choice | chip, tabs or select, all on the control heights | `ui/Chip`, `ui/Tabs`, `ui/Select` |
| List page header | serif title, mono meta line, actions | `ui/PageHeader` |
| Detail header (album, playlist, artist, source detail) | art, small label, serif title, mono meta, actions | new `ui/DetailHeader` |
| Section header | one title size below the page title, optional description and actions | new `ui/SectionHeader` |
| Track row | same row height, hover and menu button in every source | shared row styles for `TrackList`, `AppleTrackList`, `YouTubeTrackList` |
| Card | art or icon, title, meta | `ui/EntityCard` |
| Dialog | one overlay, panel, title, action row and focus handling | new `ui/Dialog`, taken from `PromptDialog` |
| Menu | one panel and item style | `ui/Popover` + `ui/OptionList` |
| Empty and loading | one of each | `ui/EmptyState`, `ui/Skeleton` |
| Type, spacing, radius | tokens only; literal values only for hairlines and art sizes | `styles/tokens.css` |

Settings keeps its flat groups (`SettingCard`, `SettingsSection`) and takes the shared section title size and tokens.

## Order of work

Each step leaves the app shippable, so work can stop after any of them.

1. Control-height tokens, button and choice components, then replace hand-styled buttons.
2. Page, detail and section headers.
3. Track rows and cards.
4. Dialogs and menus.
5. Sweep of the remaining literal spacing and font sizes.
6. Player bar and immersive mode. These are the most custom and are cut first if time runs out.

Raw `<button>` elements that are really rows, cards or seek controls stay as they are.

## Checking

- `npm test` (frontend project) passes after each step.
- Each changed screen is looked at in the running app, in one dark and one light theme, in English and Japanese.
- `#/dev/ui` shows every shared component in every size and variant.
- CLAUDE.md gains a short note naming the shared components, so later work uses them.

## Left to the builder

Token names beyond the control heights, component props, and the split into commits.
