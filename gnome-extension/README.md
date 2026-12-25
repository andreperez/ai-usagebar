# AI Usage Bar — GNOME Shell extension

A native GNOME top-panel indicator for [`ai-usagebar`](../README.md). It puts
each chosen provider's **5-hour session** and **weekly** usage next to the
clock/network. Its native click menu lists every provider enabled in
`config.toml`, with always-visible summaries and expandable provider submenus.

This is the GNOME counterpart to the project's Waybar widget: Waybar is
Wayland-only (Sway/Hyprland) and can't dock into the GNOME top bar, so this
extension bridges the gap by shelling out to the same `ai-usagebar` binary and
drawing the bars with native `St` widgets. The panel is rendered by GNOME; no
GNOME screenshot is currently bundled.

## Vendor scope

The **top bar** selector supports **Claude, Codex, OpenCode Go, Z.AI, OpenRouter,
DeepSeek, and Google Antigravity**. The **click menu** does not use that list. It draws every
entry `ai-usagebar usage --json` returns, which is every provider enabled in
`config.toml` — including Cursor and the others the bar selector does not offer.

DeepSeek is balance-only, so a DeepSeek block shows its balance and suppresses
the 5h/weekly quota rows when the report has no percentage window. An entry
that carries an error shows that error instead of a 0% bar. A window the
report omits is left out rather than drawn as empty.

Antigravity is the first vendor with **two independent quota pools** (Gemini,
and Third-party models), each carrying its own 5-hour and weekly window. The menu
shows the report's `Session` and `Weekly` headings with one row per pool, and
the **top bar** draws one segment per pool per window — see [Two-pool vendors](#two-pool-vendors).
Quota comes from whichever Antigravity product is running locally (the app, the
IDE, or an interactive `agy` session). When no local server is found, or a
running `agy` cannot be queried, the binary can use the saved sign-in and
the installed CLI's [quota command](../docs/configuration.md#antigravity-cli-quota).
If the CLI fails, a usable previous reading appears as stale.
Direct Cloud Code requests are disabled by default. A product that
is running but signed out reports its own sign-in error
instead. For other failures, the extension can show the last cached figures
until they age out.

The click menu can also list one Antigravity entry per account, from the
[`agy` status-line integration](../README.md#multiple-antigravity-cli-accounts-macos-and-linux).
Each of those entries is refreshed only by a local product or by `agy` signed
in as that account; that path never contacts Cloud Code, and the status-line snapshot
stands when neither answers.

## Requirements

- GNOME Shell **45–51** (ESM extensions). For GNOME Shell 42–44 use the
  [legacy frontend](../gnome-extension-legacy/README.md).
- The `ai-usagebar` binary on `PATH` (or `~/.cargo/bin`, or set an explicit
  path in preferences). Install it with `cargo install ai-usagebar` or from
  the AUR — see the [main README](../README.md).
- The top bar uses a monospace font to align its text bars. The menu uses
  native widgets and does not require a Nerd Font.

## HOW-TO: verify and adjust the overview

From the repository root in Bash, with Node.js 18+ and Make installed, run:

```bash
node --test gnome-extension/layout.test.mjs
make desktop-test
```

The focused tests use simulated Shell objects to check menu construction,
startup monitor fallback, standalone actions, submenu restoration, focus and
scroll retention, the two-row and expanded summaries, and the shared provider
details. They do not load GNOME widgets or validate rendering.
The full contributor checks are documented in [CONTRIBUTING.md](../CONTRIBUTING.md).

To adjust the presentation, edit `_overview()` and `_providerMenu()` in
`extension.js`, and the `.aiub-providers` and `.aiub-overview` rules in
`stylesheet.css`. The `summarize()` helper in `report-model.js` selects the
preview rows: two per provider, or every row when **Expand all providers** is on.
Expanded details reuse `entryBody()` from `entry-view.js`, which the desktop
widget also uses, so a change there reaches both. The backend report and provider
registration are unchanged. This view replaces provider tabs; it does not add a
layout selector. The selected-provider header and report-age footer are no
longer displayed.

## TODO

- Refresh the before/after screenshots against the current tabbed menu with
  matching data, theme and scale before proposing the visual change upstream.
  Earlier captures predate the merged desktop widget and **Expand all providers**.
- Validate the native menu on the declared Shell versions, including keyboard
  navigation, refresh with an open submenu, long provider lists, large text and
  light/dark themes. Source contracts and metadata are not runtime evidence.
  Use a disposable session rather than replacing the active extension for tests.

## Install (dev)

From this folder:

```bash
./install.sh          # symlink: for development
# or
./install.sh --copy   # independent copy
# then reload the shell:
#   X11      → Alt+F2, type 'r', Enter
#   Wayland  → log out / in
gnome-extensions enable ai-usagebar@akitaonrails.github.io
```

Use `--copy` if the checkout is on a volume that is not mounted yet when you log
in, such as an encrypted dataset unlocked afterwards. GNOME Shell looks for
extensions when it starts, so a symlink into that volume is still broken then
and the extension does not appear until you log out and in again.

A copy does not follow the checkout: after editing or updating it, run
`./install.sh --copy` again and reload the shell. Running `./install.sh` without
the option switches back to the symlink.

A symlink picks up most edits on the next reload, but schema changes
(`schemas/*.xml`) are the exception: the compiled `gschemas.compiled` is
regenerated only by this script, so run `./install.sh` again after a pull that
touches it, or the new keys stay missing until you do.

Manual equivalent:

```bash
UUID=ai-usagebar@akitaonrails.github.io
DEST=~/.local/share/gnome-shell/extensions/$UUID
glib-compile-schemas schemas/
mkdir -p "$DEST" && cp -r * "$DEST"/      # or: ln -s "$PWD" "$DEST"
```

## Preferences

`gnome-extensions prefs ai-usagebar@akitaonrails.github.io`

| Setting | Default | Notes |
|---|---|---|
| Show 5h / weekly bar | on / on | toggle either window; with nothing left to draw, the top bar shows the vendor's icon |
| Show percentage | on | numeric `%` next to each bar |
| Pace arrows | off | with bars off, colors each value by pace (usage minus elapsed) and adds `↓` under, `→` on, `↑` ahead; off keeps plain numbers |
| Bar width | 8 | cells per bar (4–20) |
| Refresh interval | 30 s | 5–3600 |
| Top bar vendors | `anthropic` | Top bar only. One switch per provider (Claude, Codex, OpenCode Go, Z.AI, OpenRouter, DeepSeek, Antigravity, SuperGrok); each one on gets its own indicator, marked by its brand icon. Stored as a comma-separated list in `vendor`. The click menu lists every enabled provider from `usage --json`. |
| Panel pools | `both` | two-pool vendors only: `both`, first pool, second pool, or `auto` |
| Auto threshold | 95 % | `auto` switches pools once the shown one reaches this usage |
| Binary path | auto | empty = `PATH` then `~/.cargo/bin` |
| Panel area | `right` | `right` = next to network/clock; also `center`/`left` |
| Panel index | 0 | order within the area (0 = leftmost) |
| Show desktop widget | off | usage card on the desktop; see [Desktop widget](#desktop-widget) |
| Providers (widget) | all | comma-separated report ids, e.g. `anthropic,openai`; drawn in this order |
| Show details (widget) | off | credits and other non-quota rows |
| Layout | tabs | `tabs` shows one provider at a time; `list` stacks every chosen provider, in the order of the providers setting |
| Monitor | 0 | `0` = primary monitor; `1`, `2`… = that monitor, falling back to the primary one when it is not connected |
| Corner | top right | corner of the chosen monitor's work area |
| Horizontal / vertical margin | 32 | distance from that corner, bounded by the monitor's work area |
| Provider summary | bars and values | Menu and widget. In the menu, choose values only to hide the summary bars; expanded metric bars remain visible. |
| Show provider icons | on | Menu and widget. In the menu, controls icons beside provider summaries, with a generic fallback for providers without an asset. |
| Compact spacing | off | Menu and widget. In the menu, reduces provider-row and summary spacing without hiding data. |
| Expand all providers | off | Menu only. Shows every usage row of each provider instead of two, so no provider needs to be opened. |

## Desktop widget

Optional and off by default: switch on **Show desktop widget** in preferences.
It draws a card on the desktop of the chosen monitor (**Monitor**, primary by
default) with provider tabs, a header with refresh and settings buttons and the
provider's metric rows, in a denser layout. **Layout → List** drops the
tabs and stacks every chosen provider, each with its own header; when they
do not fit, the list scrolls under the first header. On short work areas the
card reduces the vertical margin if necessary to leave room for the list.
It works with or without top-bar indicators.

- It sits above the wallpaper and desktop-icon windows and below every other
  window. Icons under the card cannot be clicked; move it to another corner.
- Credits and other rows that are not quotas are hidden unless **Show details**
  is on. Quota rows keep their window and group labels. Providers without
  quota metrics still show their rows.
- It runs `ai-usagebar usage --json` at the refresh interval, including while
  windows cover it. It does not request `--trend`, so it adds no samples.
- The card has its own dark background. Bar colours, icons, summary style
  and compact spacing follow the menu settings.

## How it renders

The **top bar** runs:

```
ai-usagebar --vendor <vendor> --format '{plan};;{session_pct};;{session_reset};;{weekly_pct};;{weekly_reset};;{sonnet_pct};;{sonnet_reset};;{extra_pct};;{extra_spent};;{extra_limit};;{scoped_model};;{scoped_pct};;{scoped_reset};;{session_elapsed};;{weekly_elapsed};;{scoped_elapsed};;{vendor_short};;{extra_model};;{extra_reset};;{extra_elapsed};;{session_model};;{weekly_model};;{oai_spend_pct};;__aiub_end__'
```

parses the Waybar JSON (`{text, tooltip, class}`), extracts the formatted
fields from `text`, and draws that one provider's session and weekly values
with native `St` widgets. Colors mirror the
binary's default One Dark theme and `severity_for()` thresholds (≥90 red · ≥75
orange · ≥50 yellow · else green), so it matches the Waybar widget.

The **click menu** runs `ai-usagebar usage --json` when opened and at the
configured interval while it is open. It lists every enabled provider in report
order, including named accounts and custom providers without frontend
registration. Up to two summary rows stay visible per provider, with a `+N more`
hint when additional rows are available. Metrics take precedence over text-value
rows in the summary. Switch on **Expand all providers** to show every usage row
of each provider in the list, so no provider has to be opened; text blocks and
other details still live in the expandable submenus. The list scrolls vertically
when needed and is limited to 60% of the monitor height, also when expanded. The
first render uses the primary monitor rather than measuring the indicator before
it is attached to the Shell's scene, which would emit a `St-CRITICAL` warning.

Each submenu shows the provider's plan, metric labels and values, bars,
reset countdowns, text and blocks. The report supplies bar severity. Absent
metrics stay absent; a balance keeps its formatted value, including a negative
sign. Errors remain messages rather than becoming zero usage. **Refresh now**,
**Open TUI** and **Settings** remain standalone actions below the provider list,
including when the report is empty or unavailable.

**Menu appearance** controls summary bars, provider icons, spacing and whether
all usage rows are shown, independently of the top bar. Changes apply
immediately and preserve the
open submenu, provider focus and scroll position. Bar fills reuse the existing severity colours;
backgrounds, text and selection follow the Shell theme. Provider artwork is
reused from the Omarchy integration; see [sources and licences](icons/README.md).
Assets are optional: a new provider works without adding an icon or editing a
frontend registry.

Pace markers need a real reset and the elapsed share of the window. The top
bar uses the `{*_reset}` / `{*_elapsed}` fields and its existing point-delta
colors. The menu computes marker positions from `reset_at` and `window_secs`,
which Rust supplies for windows of an exact length. Without both, it draws no
marker. With bars off and **Pace arrows** on, the top bar moves the pace into
the value instead: the percentage is colored by usage minus elapsed, with the same point-delta bands,
and followed by `↓` (more than 10 points under), `→` (within 10 under), or
`↑` (ahead). Menu fills use the report's severity; countdowns use the absolute
reset time. The panel's final `__aiub_end__` literal receives any stale suffix
so that the preceding elapsed field remains numeric.

For a fresh, active quota with an exact window length, expanded details can show
`on pace for X%`. The trend line appears after three recent samples.
The extension requests `usage --json --trend` only when refreshing an open
menu; it does not poll for history while closed. Older binaries still show
the normal report menu.

Both subprocesses are spawned **asynchronously** (`Gio.Subprocess` +
`communicate_utf8_async`) so it never blocks the shell, and all timers /
signal handlers are torn down in `disable()`.

### Model-scoped weekly window

When Anthropic reports a model-scoped weekly limit (for example, `Fable`), the
menu shows it as one more metric row of the Claude block, straight from the
report. The top bar draws only the session and weekly windows.

### Two-pool vendors

A vendor whose windows come in two independent pools names its primary rows via
`{session_model}` / `{weekly_model}`; that name is the presence signal for the
top bar's grouped layout. Antigravity is the first such vendor. When present,
the panel prefixes each segment with the pool's initial (`G 5h`, `C 7d`). The
menu needs no such signal: the report itself lists one row per pool under
`Session` and `Weekly`.

The slot mapping is unchanged: the primary pool still fills the generic
`session`/`weekly` fields, so the panel toggles and the pace markers keep
working exactly as they do for single-pool vendors. Binaries that predate these
placeholders echo them back literally, the extension discards them, and the
panel draws single-pool segments — so an older binary keeps working.

Each pool keeps **its own countdown**. The two 5-hour windows can look
synchronised while both are untouched — an unused bucket's reset slides with the
clock and only anchors on first use — but they diverge as soon as either pool is
used, so they are never merged into one row.

`Panel pools` selects which pools the panel draws: `both` (default, four
segments), either pool alone, or `auto`, which shows the preferred pool and
falls back to the other once **either** of its windows reaches `Auto threshold`.
An unavailable pool is omitted; selecting it explicitly falls back to the pool
that has data instead of leaving the panel blank.
It composes with the 5h/weekly toggles — turning the weekly bar off leaves two
segments, one per pool, at the same width as a single-pool vendor.
