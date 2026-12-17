# Styles

The frontend has a stylesheet of its own, with no CSS framework. This page
says how it is built, how to add to it and why it looks as it does.

## Files and layers

`src/frontend/src/assets/styles.css` loads the rest in two cascade layers,
lowest first:

| Layer | File | What it holds |
|---|---|---|
| base | `base.css` | Element defaults for the page around the app: the body, thin scrollbars, the browser's controls in fields |
| app | `tokens.css` | Colours (light and dark), spacing, corners, type scale, the system font, status colours |
| app | `components.css` | The components: layout, connected cards, buttons, fields, switches, segmented control, tabs, tags, tooltips, dialogs, menus, status icons, notifications, the icon font |
| app | `log.css`, `charts.css` | Colours of task logs and of the analytics charts, loaded by the pages that use them |

A component's own `<style>` is in no layer, so it wins over both without
`!important`. CodeMirror (the job editor and the log viewer) adds its own
styles in no layer too, so style its parts with `EditorView.theme`, not with
layered CSS. So does the notifications' package: the toasts' styles are in
`App.vue`, or its white background would win.

## The `.ui` scope

The classes of `components.css` work only inside an element with the class
`ui`, and every page, the header and the notifications have it on their
root. Inside it, every element except SVG starts from the browser's styles
(`all: revert`), so a component sets everything it needs and nothing leaks
in from elsewhere. SVG keeps its own styles, since rolling it back would also
drop the fill and stroke attributes that draw the charts.

The scope began as the way to move pages off BeerCSS one at a time, which
the app used until November 2026. It stayed because it keeps components
predictable.

- The `.ui` element is positioned, so what a page places absolutely stays
  inside it.
- The layout classes (`stack`, `cluster`, `cols`, `gap-*`) also work on the
  `.ui` element itself, which is where pages put them.
- Spacing comes from `gap`, not from margins.
- A field is a `.form-field` with a `<label for>` above its control and an
  optional `.hint` under it, outside the label, so the label names only its
  field.

The Vue components built on these classes are in `src/components/ui/`
(`UiDialog` on the native `<dialog>`, `AskDialog`, `UiMenu`, `SearchField`,
`SaveBar`) and next to them (`StatusIcon`, `ParamTag`, `TimeAgo`, `JobTabs`,
`RunDialog`, `LogViewer`).

## The same on every page

What a user learned on one page holds on the others. Use these instead of
writing the same thing again; the tests are in `back`, `unsaved`, `header`,
`rows`, `search`, `consistency` and `copy.spec.js`.

| What | Rule | Where |
|---|---|---|
| Back | Returns to the same builds or rows, at the same place on the page. A new address for each thing opened, none for each step through a list | `places.js` |
| The address | Holds the search, filters, tabs and open tasks, so a reload or a link shows the same | `queryState.js`, `BuildView.vue` |
| Title | The header shows "Section › page". The browser's tab says what is open first, "website #12 · wakeci", since tabs are cut at their ends. A page's route names its section (`meta.section`) | `App.vue`, `router.js` |
| A form | Save stays on the page and says what it saved. The bar at the bottom says if there are changes and can undo them, Ctrl+S saves, and leaving with changes asks first. A form that creates something has Cancel and Create, and opens what it made | `form.js`, `SaveBar.vue` |
| What can't be undone | Is red and asks first, in wakeci's own dialog. Its button names the action ("Abort build"), never "OK" | `ask.js` |
| A row of a list | One main action and a "⋯" menu with the rest, what can't be undone last and in red. A click anywhere else on the row opens it, also in a new tab | `rows.js`, `UiMenu.vue` |
| A search | The same field, with a button that clears it. `/` goes to the page's main one | `SearchField.vue` |
| A time | "5 minutes ago", with the exact time under the pointer | `TimeAgo.vue` |
| A title inside a page | `.section-title`, or `.rows-title` over a group of rows. Sentence case, one size | `components.css` |

## Words

- Say what to do or what happens: "Leave empty to keep the current password."
- Don't say what the page already shows, and say a thing once.
- An empty page says why it is empty and what to do next.
- A message names the thing it is about: "website #12 is queued", not "Done".
- One word per thing: Builds (the page was called Feed; code, the API and
  `data-cy` still say feed), Run and then queued, scheduled only for a job's
  `interval`, Sign in and Sign out, SSO, New, p95, Everyone else.

## Lists

A list of things, such as builds, jobs, tasks or keys, is one or more groups
of connected cards: a `.rows-title` (the day, the job group) over a `.rows`
with a `.card-row` for each thing. `.rows` rounds the group's outer corners
and leaves 3 px between its rows, so a group reads as one block. A row that
opens, such as a task with its log, is an element around both, without
`.card-row`, so only its own line changes colour under the pointer. Tables of
numbers stay tables, on a `.panel`.

A row with several facts, as on the jobs and API keys pages, gives every
column but the name a fixed width, so the facts line up in all groups, and
names the columns once, on the first group's title line. Each cell holds one
kind of fact. Columns as wide as their text start at another place in every
row.

The jobs page groups its jobs unless the user turns that off: by the `group`
of the job's file, or by the start of its name if other jobs share it, with
the rest under "Other". The headings come from all jobs, not from those a
search leaves. By recent failure, the group of the last failure is first.

The header names the open page once: the highlighted link does on the pages
the menu lists, and the title where links are only icons or in the phone's
menu. A page inside a section, such as a build, has "Builds › #12" there, and
the section's name leads back to it.

## Only the page scrolls

Nothing inside a page scrolls up and down on its own. A box that does takes the
wheel when the pointer is over it and stops at its ends, so the page seems
stuck. Long content is shortened, with a button for the rest, and then is as
long as it needs to be in the page, with its bar stuck under the header
(`LogViewer.vue`, [logs.md](logs.md)). The key and group forms list
the picked jobs and ten more, then "Show all" (`AccessPicker.vue`). The
exceptions lie over the page: menus, dialogs and the lists of suggestions.

From 1440 px a click in the feed opens the build beside it. The page scrolls
the build, and the list stays in the window with as many builds as fit
(`fitList` in `FeedView.vue`), "Newer" and "Older" for the others, and the arrow
keys to go through them.

## A build in the feed

A row answers three questions, in this order: which job, what it built, and
how it went.

- The job's name comes first, in bold, and the build's number after it.
- What it built shows as tags with their names (`branch` `T-4821`), because a
  value alone, such as `16`, says nothing. `rowValues` in `feed.js` picks
  them: the job's labels first, filled, then the other parameters that differ
  from the job's defaults, outlined. The first label shows also at its
  default, so a build of main says so, unless that is the placeholder
  `unknown`.
- Three tags show, two on a tablet and one on a phone or beside an open
  build; "+2" opens the rest. They stay on one line, and a long name or value
  is cut only where the line is full. On a phone that line is as wide as the
  row, because branches often differ only at their ends.
- The build's page shows every parameter, with its whole value: those of the
  row first, then the ones at the job's default, plain (`allValues`).
- "Run again" opens the run form with the build's values, as on the build's
  page, so a misclick starts nothing.
- A click on a tag searches for it. Its copy button shows under the pointer,
  over what is next to it, so nothing moves.
- Builds go under the day they were created, the order they are in
  (`groupByDay`).

## Icons

Icons are Material Symbols Outlined by ligature name:
`<i class="icon">search</i>`. The font in `src/assets/fonts/` has only the
icons the app uses, about 10 kB instead of the 464 kB of the whole font.
After adding or removing an icon, run:

```bash
cd src/frontend && npm run icons
```

`scripts/icons.mjs` finds the names in the source and has Google Fonts cut
the font to them, keeping the FILL axis that a pinned job's pin uses. It finds
a name written in one of these ways:

- the text of `<i class="icon">name</i>`, or what a `{{ }}` there results
  in, such as `{{ open ? "expand_less" : "expand_more" }}`
- `icon: "name"`, `icon="name"`, or `default: "name"` of an `icon` prop
- the values of an object named `ICONS` or `..._ICONS`

A name built in another way is missed and shows as text.
`e2e/icons.spec.js` fails while the font lacks a name the script finds.

## Checking a change

`make screens` takes screenshots of every page at 390, 1024 and 1440 px, in
light and dark, and compares them with master's, or with another commit's
(`BASE=<commit>`). The differences show in `make testreport`, at every width
of a page that changed. E2E tests find elements by test ID (`data-cy`), not
by markup, so markup can change freely.

## The look

The look wakeci had with BeerCSS, with its faults repaired: tinted cards, a
lavender header, filled status circles, tags and switches.

- **Colour.** Material's tonal palette from wakeci's purple, so hover,
  selection, light and dark all follow from the same roles. Dark follows the
  system unless the user picks one. Other colours mean a status, always with a
  shape: an icon on a filled circle, dashed and empty for a task that didn't
  run. `e2e/status-colours.spec.js` keeps each icon's contrast at 5:1 or more;
  white on BeerCSS's yellow had 1.4:1. `e2e/contrast.spec.js` measures every
  text on every page, also menus, dialogs, tips and toasts, in both themes:
  4.5:1 or more, 3:1 for large text and icons.
- **Shape and density.** 20 px corners on cards, pills for buttons, filters
  and navigation, 8 px on fields. A feed row is about 60 px high: 10 builds or
  more fit on a 1440 × 900 screen, and 7 did with BeerCSS.
- **Type.** The system font: no download, and familiar on every platform.
- Tried and not chosen: separate cards (they fit one more build, but a day's
  builds or a group's jobs look unrelated), and plain rows with thin lines,
  which fit 12 builds but lost the wakeci look.
- Not Tailwind, which rewrites every class use and adds a build plugin, nor
  a component kit, which is another lock-in with larger chunks.
