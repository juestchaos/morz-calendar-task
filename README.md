**English** | [简体中文](README.zh-CN.md)

<p align="center"><img src="icon.svg" width="96" alt="Calendar & Tasks"></p>

# Calendar & Tasks

A native Morz plugin: enlarges the calendar view to a usable size, with lunar dates and festivals, coloured task blocks, lane splitting for overlapping tasks, a Day Planner day view, and Tasks-syntax task read/write, while consuming Morz host TaskEntry structured fields (scheduled / deadline / priority / state / indent) and recognising native SCHEDULED: / DEADLINE: / priority:: and multi-line metadata; host state takes precedence over checked, and in-progress tasks land in the "In progress" column. It also provides weekly / monthly / quarterly / yearly periodic notes whose undated tasks land on a day of that period.

- Plugin id: `morz-calendar-tasks`
- Repository: `juestchaos/morz-calendar-task`
- Author: PKMer
- Version: 5.13.3

## Installation

**Plugin marketplace**: search for "Calendar & Tasks" and install.

**Manual**: copy `manifest.json` and `main.js` into `<vault>/.morz/plugins/morz-calendar-tasks/`, then enable it in Settings → Third-party plugins.

**From repository**: Settings → Third-party plugins → Install from repository, enter `juestchaos/morz-calendar-task`.

## Views

| View | Description |
| --- | --- |
| Month | Full-month grid with lunar dates, festivals and task bars; normal / compact density; the left column can show week numbers and weekly-note icons |
| Week | 7-column timeline laying out task blocks by time slot |
| Day / 3-day | Single-day and 3-day timelines; drag across empty slots to create tasks |
| Agenda | Grouped by day, keeping lunar dates, festivals and empty-day hints |
| List | Flat continuous list with the date as an inline prefix, without per-day spacing |
| Gantt | Horizontal bars sized by duration, convenient for multi-day and long tasks |
| Board | Board is one of the five top-level modes in the leftmost segmented switch `Calendar | Board | List | Agenda | Gantt` in the toolbar (the active mode is highlighted, the view dropdown lists the four calendar views only, and switching back returns to the last calendar view); every task in the vault as a card; each board view has its own filter and grouping dimension, rule columns classify automatically; cards change status only by dragging the 6-dot grip handle (the whole card is not draggable) and can be reordered within a column; the card context menu offers status / priority / colour, `Source` (jump to the source note) and "Delete task", and shows "Move to column" only when the board has non-status columns (date / tag / priority columns only, no longer duplicated with the status section); column and card colours use host semantic variables and follow light/dark themes, with WIP limits and column reordering; the Settings → Board tab configures multiple included / excluded folders and #tags, tag match (any / all), task levels and default sorting per board, with multi-select chip pickers for folders and #tags (search + folder tree checkboxes + #tag suggestions); deleting the last board is allowed and leaves an empty state; the card context menu also carries a "Dates" block with native date inputs to set or clear the target date (⏳) and the created date (➕), written back to the source line on save |

All views share a single-row toolbar segmented by scope: the left status segment is reduced to the result count "N items / N results" (`is-compact`), shown only here, no longer "✓ preset ⇅ N items"; when search / tag / status filters are active, the active state and the `.mc-tn-filterbadge` badge attach to the Filter button (highlighted with `is-on`, keyword truncated to 8 chars, hover shows the full condition). The navigation segment is the configuration layer: a "Views" group label followed by view preset tabs and `+` (new preset); in board mode a separator starts a "Boards" group holding board tabs and `+`; preset and board tabs open a management popover on right-click or double-click: rename / duplicate / delete — at least one view preset is always kept, while board views can all be deleted (the board area then shows an empty state with a "+ New board" entry), and deleting a board view unlinks the `boardId` of presets that reference it. The board creation and management popovers both offer six scope settings: included / excluded folder prefixes, included / excluded #tags, tag match (any / all) and task levels (folder and #tag use multi-select chip pickers: search and tick the folder tree directly, and #tag input shows suggestions; empty falls back to the global setting); the Settings → Board tab provides per-board visual management; scope filtering is still executed by boardScopeOf / boardFilter. At the end of the navigation segment is the `◧` split toggle; clicking `◧` or pressing `Shift+S` / `Alt+S` in board / Gantt views switches to list and enables the split, and switching back to board / Gantt clears the split state. The right tool segment is trimmed per mode: calendar views (month / week / day / 3 days) keep only Filter and Search, with source chips in the view header; list adds Sort and Properties; agenda keeps Properties / Filter / Search; Gantt keeps Filter / Search; board shows `☰ Card fields` (the Properties control renamed for boards) / Filter / Search. The toolbar `+ New` (Chinese UI `+ 新建`) is the single primary create entry — kept in board mode and defaulting to today, while the column `＋` still creates in its own column — and the content-bar `+ New` is hidden in every view. In non-calendar modes the source chips move from the view header into the filter popover. Structure-layer `+ Column` and board scope filtering live in the "Columns" group at the end of the column area; the cell-layer add-card stays in the column header. Sort / Filter / Properties / Search only affect display and never write back to notes. View preset tabs switch whole named display configurations (view, sort, properties, filter and board `boardId`).

## Features

| Category | Capability |
| --- | --- |
| Calendar | Lunar dates (including leap months, via the host's `Intl` Chinese calendar), common country/region festival packs, jump to today, font scaling |
| Festival region | Mainland China / Hong Kong, China / Taiwan, China / International / Off |
| Task blocks | Automatic colouring by `#tag` or source, manual colour and opacity, blocks rendered whole without splitting lines, click the text to open the source note; completion is toggled only by the checkbox — clicking or double-clicking the block body no longer changes it |
| Overlap | Automatic side-by-side lanes (with a boundary gutter), adjustable width and gap |
| Drag editing | Drag a block to change time, drag its top/bottom edge to change duration; changes apply on release (optimistic in memory + async write) |
| Sidebar workbench | "Today Workbench" in the right sidebar: quick-entry row, today / overdue / unscheduled counters and groups, inline complete and reschedule, click a card to jump to its source note; nested subtasks follow the parent's group without rewriting source dates; checking fires on capture-phase mouseup (works even when the host does not dispatch click), counters and rendered rows share one source and are de-duplicated, and an independent Completed group is provided in All mode (unaffected by global showCompleted); task text uses a 34px `--mc-wb-strip` track, and each check circle is centred on the vertical guide of its level; multi-level tasks indent 16px per level with drawn parent–child connectors (a vertical runs through when a later sibling follows and closes at the elbow for the last child; the L-shaped elbow is rounded at 6px), and hovering or focusing a row highlights only the path from the root to that row (its rows and connectors) in the accent colour, leaving siblings and descendants unhighlighted; completion is toggled only by the checkbox — clicking or double-clicking the row body no longer changes it; the Today filter adds a Completed group for today's completed tasks, while the Today counter counts only unfinished ones; untagged, unfinished task blocks are coloured by a stable hash of path + core title over a 7-colour palette (same task keeps its colour across restarts, different tasks are no longer all one colour; completed tasks stay slate and single-colour mode is unaffected) |
| Mode switch | A segmented `Calendar | Board | List | Agenda | Gantt` switch sits at the far left of the toolbar: the active segment is highlighted (`is-on` + `aria-pressed`); List / Agenda / Gantt are top-level modes alongside Calendar and Board, so the view dropdown now lists the four calendar views only (month / week / day / 3 days) and is hidden outside Calendar mode (it keeps showing the last calendar view instead of an empty value); in board mode the prev / today / next buttons and the dropdown are hidden while the switch, `+ New` and settings stay; clicking Calendar returns to the last calendar view (a preset or mode switch re-syncs the dropdown, the segment highlight and the per-mode control matrix); toolbar buttons lock their padding and box model (CSS `!important` plus inline `!important`) so host styles can no longer squeeze the labels against the rounded border; tabs, the add-tab, board column titles, source chips, the filter badge, the mode segment, toolbar buttons and the view dropdown share a uniform 6px radius |
| Per-mode controls | Controls are trimmed per mode: calendars (month / week / day / 3 days) keep Filter + Search with source chips in the view header; list keeps Sort + Properties + Filter + Search; agenda keeps Properties + Filter + Search; Gantt keeps Filter + Search; board keeps Card fields + Filter + Search; the content-bar "+ New" is hidden in every view and the toolbar "+ New" is the single create entry (kept in board mode, defaults to today, column ＋ still targets its column); in non-calendar modes source chips move into the filter popover |
| Date filters | The filter popover adds target-date and created-date filters: target date matches any of ⏳ / 🛫 / 📅 (any / today / this week / this month / overdue / not set / custom range; overdue excludes completed and cancelled tasks); created date reads the ➕ marker (any / today / this week / this month / not set / custom range; no ➕ counts as "Not set" and never falls back to file mtime); both filters apply to every view (calendar views, list, agenda, Gantt and board) |
| Card dates | The board card context menu has a Dates block with native date inputs to set or clear the target date (⏳) and created date (➕) of a task; saving writes ⏳ date / ➕ date back to the source line (clearing removes the marker); read-only cards do not show the block |
| Board daily tasks | The board data source also includes task lines parsed from daily notes, so cards stay consistent with calendar / list / workbench even when the host task index lags behind or misses a line; duplicates are removed by file:line, and source / status / time filters apply to these cards too |
| Nested indented tasks | Indented timed task lines (following a parent task) are also emitted as independent events from daily notes: when the host index misses them, board / calendar / list / workbench no longer drop them; indentation is preserved for tree indent / level filter / board columns and deduplicated against the host index by file:line |
| Vault-wide fallback scan | When the host task index misses task lines that start with a time range (e.g. `- [ ] 12:45 - 17:15 123 ⏳ 2026-12-28`, top-level or indented), the plugin scans every markdown file in the vault from the host snapshot (`ctx.vault.snapshot()`) and parses the missing checkbox lines with the same parser, so calendar / board / list / agenda / workbench stay consistent; lines are de-duplicated against the host index by 1-based `path:line`, such task lines count as the `Tasks` source, and daily-note reading no longer requires `vault.exists` (it falls back to a path map for nested daily folders such as `Daily/2026/12/YYYY-MM-DD.md`); the toolbar search input node is reused across redraws, so typing is not interrupted and the value is never cleared |
| Multi-syntax | Compatible with Tasks date fields, priorities, recurrence markers, done markers and indented subtasks |
| Data sources | Task lines / daily-note time blocks / note-property tasks / local ICS / lunar festivals, each toggleable; which ICS files to read is listed in settings; source chips sit in the view header in calendar mode and inside the filter popover in the other modes |
| Creation | Create by dragging on empty slots or clicking blank space in month / week / day views; clicking a blank day column in the split view's right pane also creates on that date; the floating create bar uses icon buttons (✓ create / ✕ cancel), creates a task by default and writes time fields without navigating away (optional in settings); the bar survives redraws (e.g. container resize) keeping typed text, focus and selection; success and failure both show a notice, and when the host provides no daily path it falls back to the inbox note or the daily folder; timed task lines (e.g. `17:45 - 18:00 Title ⏳ date`) are parsed directly from the daily note and merged with the host task index by 1-based path:line, so time blocks still render and the workbench shows them once even when the index lags or drops the time; after creating a task it is immediately injected into the current view and workbench as a local optimistic event, without waiting for the host task index or a read-back from disk (de-duplicated automatically once the real event arrives), so no Morz restart is needed to see it |
| Closing | Close the view via ✕ at the top-right of the view header or `Esc`; opening a note from the sidebar yields the area back to the editor (can be disabled) |
| Completion | Checkboxes on blocks and month bars write back to the note's `- [ ]` / `- [x]`, keeping both sides in sync; completion is toggled only by the checkbox (or Space / x on the keyboard) — clicking or double-clicking the card body no longer changes it |
| Deletion | Right-click a task block → Delete task (the second-step confirm button reads "Confirm?" and subtasks are removed too); the board card context menu also offers "Delete task" (its second-step confirm button also reads "Confirm?"); when the last board is deleted the board area shows an empty state with "+ New board" |
| Height adaptation | Six month rows share the container height evenly, timeline row height is computed from available space (20–72px), and day / 3-day / week views fit without scrollbars; recalculated on resize |
| Overflow | Month cells show as many items as measured height allows and fold the rest into `+N`; hover or click `+N` to pop up all tasks for that day and click an item to open the source note |
| Go to day view | Double-click within the same cell in the month view (within 320ms) to open that day's day view; a single click still creates a task |
| Interface language | Follows Morz's Chinese / English setting for all UI strings, weekday names and festival names; can also be locked to either language in settings |
| Week-number column | The leftmost month column shows the ISO week number per row (not repeated per cell), wrapping from 53 to 1 across years |
| Periodic notes | Weekly / monthly / quarterly / yearly notes each have their own location, template, title format and badge colour; the header breadcrumb `2026 ▸ Q4 ▸ December ▸ W50` opens or creates the note in one click; undated tasks in a periodic note land on the period's last day (default) or first day as an anchor, carrying a `W50` / `M12` / `Q4` / `Y26` badge; dragging one to another date moves it out to that day's daily note |
| Dual hotspots | Month left column: clicking the cell opens the week view, clicking the document icon opens or creates that week's note; the two never trigger each other |
| Board dragging | Changing status by dragging only works from the 6-dot grip handle in the card header (`.mc-bd-grip`, pure CSS, no external icons): the whole card no longer initiates dragging; holding the grip captures the pointer via `setPointerCapture` and an independent state machine tracks the target column, calling `boardDrop` on release; card `dragstart` is intercepted at the window capture phase (column-header dragging still allowed), so column reordering, clicking, checking and jumping to the source row are unaffected; right-click "Move to column" is the equivalent path; right-click status / priority / colour write-backs use `vault.read` / `vault.write`, with clear notices when the source line is unchanged or missing, and read-only cards show a lock hint; derived rule columns (e.g. "Overdue") back-solve and write the dimension — status / date / tag / priority; the `__none` ungrouped column still rejects drops |
| Unified toolbar | All views share one single-row toolbar segmented by scope: the status segment is reduced to the result count "N items / N results" (`is-compact`, shown once), no longer "✓ preset ⇅ N items"; active filter state and the `.mc-tn-filterbadge` badge attach to the Filter button (highlighted with `is-on`); the navigation segment is the configuration layer with a "Views" group label followed by view preset tabs and `+` (new full display configuration: view type, sort, properties, filter and board view, stored in the `viewPresets` setting); in board mode a separator and a "Boards" group label start a group with board tabs and `+`, clicking switches the board and points the preset's `boardId` at it; preset and board tabs open a management popover on right-click or double-click: rename / duplicate / delete — at least one view preset is kept, board views can all be deleted (the board area then shows an empty state with "+ New board"), and deleting a board view unlinks presets' `boardId`; board creation and management popovers (the creation popover widened to 400–460px) all provide included / excluded folder prefixes, included / excluded #tags, tag match (any / all) and task levels as multi-select chip pickers (search + folder tree checkboxes + #tag suggestions; empty falls back to global); the Settings → Board tab manages each board visually; scope filtering is still executed by boardScopeOf / boardFilter; at the end is the `◧` split toggle; clicking `◧` or pressing `Shift+S` / `Alt+S` in board / Gantt views switches to list and enables the split, and switching back clears it; the "Display" group of the tool segment is Sort / Filter / Properties / Search (labels follow the UI language and buttons carry stable `data-tn-act` markers), the controls shown follow the per-mode matrix (calendar = Filter + Search, list = Sort + Properties + Filter + Search, agenda = Properties + Filter + Search, Gantt = Filter + Search, board = Card fields + Filter + Search); the toolbar `+ New` / `+ 新建` is the single create entry (the content-bar "+ New" is hidden in every view; kept in board mode and defaults to today); structure-layer `+ Column` and board scope filtering live in the "Columns" group at the end of the column area, while the cell-layer add-card stays in the column header |
| Split view | Toggle with `◧` in the toolbar or `Shift+S` / `Alt+S`; triggering it in board / Gantt views switches to list and enables the split: the left pane is a task list where each row has a clickable completion dot, a clickable title that jumps to the source row, and four compact property columns (date / priority / tag / file); the status rows in both panes are reduced to "N items / N results" (`is-compact`); the right pane is a 7-day calendar with an all-day row, task blocks (up to 4 per day, the rest folded into `+N`), a red current-time marker for today, and `‹` / `›` week switching plus "Today" to return to this week; a draggable divider between panes adjusts the ratio (30%–70%); below 900px width the panes stack vertically, and below 620px property columns are hidden |
| Compact property row | In agenda / list views each row ends with a property strip controlled by the `Properties` toggle, aligned in nine fixed columns: date / priority / tag / file / status / subtasks / project / priority dot / completion count (disabled properties leave an empty column so the rest stay aligned); agenda / list views add a week strip on top showing 1–3 density dots per day by task count (yellow / orange / red), with `‹` / `›` week switching and "Today" to return to this week, and clicking a day filters by that day (click again to clear); agenda day headers carry an accent date badge, and rows with descriptions show a trailing ⓘ |
| Timeline | Week / day / 3-day timelines keep a permanent all-day row on top (tasks without time land in their date column); when today is in range, a red current-time line with a dot is drawn |
| Task shortcuts | `?` shortcut help; `J` / `K` (or `↓` / `↑`) move to the next / previous task; `X` toggles done (syncs the note); `S` cycles status (todo → in progress → done → cancelled); `Shift+S` / `Alt+S` toggles the split view (handled at window capture, does not trigger status cycling); `P` cycles priority (none → high → medium → low); `D` reschedules (today / tomorrow / +1 day / next week); `Enter` opens the source note; `Escape` closes the popover / clears focus; focus is restored by source row after a write-back rebuild |

## Commands

| Command | Effect |
| --- | --- |
| Open Calendar & Tasks | Open the main calendar view |
| Calendar: Open settings | Open the plugin's full settings page (horizontal tabs) |
| Open Today Workbench | Open the Today Workbench panel in the right sidebar |
| Calendar: Quick add task | Open the panel and focus the quick-entry row |
| Calendar: Open task board | Open the calendar view and switch to the board mode |
| Calendar: Go to today | Jump back to today |
| Calendar: Open today's daily note | Open today's daily note |
| Calendar: Create periodic-note folders from the host daily folder | Create folders and the current note for every enabled period |
| Calendar: Toggle lunar dates | Toggle lunar display |

## Interface language

The plugin does not receive a language field from the host; it resolves the language in this order and uses the first match:

1. The plugin's "Interface language" setting (when `auto`, continue below)
2. `localStorage['morz.language']` (the key Morz's own dialogs read)
3. Host UI sampling: the titles 设置 / 搜索 / 文件 / 标签 / 大纲 / 插件 rendered by the host in the current language
4. `navigator.language`; English if nothing matches

Switching the Morz language reloads the page, and the plugin picks up the new language after the reload. Weekday headers are 周一…周日 in Chinese and `Mon…Sun` in English. Lunar dates are always shown as month + day in the Chinese lunar calendar (e.g. 十一月廿九) in both Chinese and English UI — no `L11/29` / `Lunar 11/29` abbreviations any more. Toolbar button labels follow the language (Chinese `↕ 排序` / `▽ 筛选` / `☰ 属性` / `+ 新建`, English `↕ Sort` / `▽ Filter` / `☰ Properties` / `+ New`) and carry stable `data-tn-act` attributes (sort / filter / props / new). In board mode the Properties control reads `☰ 卡片字段` / `☰ Card fields`, and which controls are shown follows the per-mode matrix.

## Write-back formats

After a drag or creation, the time is written into the original task line in the format chosen in month / day view settings:

| Mode | Output |
| --- | --- |
| Day Planner slot (default) | `- [ ] 9:00 - 11:00 Weekly report ⏳ 2026-11-26` |
| Bracketed slot | `- [ ] Weekly report (9:00 - 11:00) ⏳ 2026-11-26` |
| Compact slot | `- [ ] 9:00 - 11:00 Weekly report` |

Only the Day Planner slot preserves the end time losslessly; use it when exact durations matter.

## Periodic notes (week / month / quarter / year)

Each of the four note types has its own location, template, title format and badge colour. **Only weekly notes are enabled by default**; enable month / quarter / year in settings. No file is pre-created on first use — notes are created when you open a node.

| Period | Default location (vault-relative) | Default title |
| --- | --- | --- |
| Weekly | `{DAILY}/周记/{YYYY}/W{WW}.md` | `# {YYYY} 年第 {WW} 周` |
| Monthly | `{DAILY}/月记/{YYYY}/{MM}.md` | `# {YYYY} 年 {MM} 月` |
| Quarterly | `{DAILY}/季记/{YYYY}/Q{Q}.md` | `# {YYYY} 年 Q{Q}` |
| Yearly | `{DAILY}/年记/{YYYY}.md` | `# {YYYY} 年` |

`{DAILY}` comes from Morz's daily-note setting (vault-relative folder such as `日记` or `Daily/Journal`, also compatible with `YYYY/MM` sub-folders); if reading fails it falls back to `日记`. When daily notes sit at the vault root `{DAILY}` is empty and the leading `/` is dropped.

Paths and titles support `{DAILY}` `{YYYY}` `{YY}` `{MM}` `{M}` `{DD}` `{D}` `{WW}` `{Q}`. The weekly `{YYYY}` uses the **ISO week-year**: 2026/12/28–2027/1/3 all belong to 2026 W53 and are not written into a 2027 folder. Drive letters and `..` are rejected, so nothing is written outside the vault.

Old `日记/...` defaults saved by earlier versions are migrated once to the new `{DAILY}/...` defaults (marker `periodDailyMigrated`); user-customised paths are untouched.

At the top of the Settings → Periodic notes tab you can see the host daily folder, a preview of the current path for each enabled period, and a button "create folders and current periodic notes from this daily folder": it creates the folders together with the current note for each enabled type. The command "Calendar: Create periodic-note folders from the host daily folder" does the same.

**Undated task landing**: task lines in periodic notes with no date and no time land on one day of the period as an anchor, appearing on the calendar like that day's tasks with an extra badge:

| Period | Last day (default) | First day |
| --- | --- | --- |
| Weekly | Last day of the week (follows "First day of week") | First day of the week |
| Monthly | Last day of the month | 1st |
| Quarterly | Last day of the quarter's last month | 1st of the quarter's first month |
| Yearly | 12/31 | 1/1 |

**Entry points**

| Where | Behaviour |
| --- | --- |
| Header breadcrumb `2026 ▸ Q4 ▸ December ▸ W50` | Click a segment to open or create the corresponding note; disabled segments are greyed out |
| Month left column | Click the cell to open the week view; click the document icon to open or create the weekly note |
| "Weekly" / "Monthly" at the right of week / day views | Open or create directly |

**Write-back**

- Checking, renaming and deleting write back to the original line of the periodic note (deleting removes indented subtasks too).
- Dragging a badged task to another date: the whole line (including subtasks) is first written to that day's daily note, and only after success removed from the periodic note; any failure rolls back, leaving no half state.
- Tasks in periodic notes with an explicit date (`⏳` / `🛫` / `📅`) are treated as normal tasks and carry no badge.

The daily-note path is not managed by the plugin — it still comes from the host's daily-note setting, so the two settings never overwrite each other; periodic notes follow it via `{DAILY}`.

## ICS subscription (local files)

Settings → Plugins → Advanced settings → **ICS files (one per line)**: list vault-relative paths line by line; empty by default (nothing is loaded).

```text
# lines starting with # are comments; blank lines are ignored
Calendar/Workdays.ics
Calendar/Holidays.ics
Calendar/*.ics      # supports * and ? wildcards
```

| Item | Notes |
| --- | --- |
| Scope | Reads vault files only; no network access, no URL subscription |
| Wildcards | `*` matches any characters (no newlines), `?` matches one character; case-insensitive |
| Fallback | Full literal paths do not depend on the attachment index and are read directly |
| Missing files | A one-time notice (`ICS: xxx missing or empty`), re-armed after settings change |
| Vault scan | Ticking "ICS: scan all .ics in the vault" ignores the list above; slower on the first refresh with many files |
| Read-only | ICS events cannot be dragged, checked or deleted — only opened for viewing |
| Known gaps | No `RRULE` expansion, no `EXDATE` / `CANCEL`, no `TZID` / `Z` timezone conversion (local time is taken as-is) |

## Permissions

| Permission | Purpose |
| --- | --- |
| `vault:read` | Read task lines, daily notes and ICS files |
| `vault:write` | Write back task times and create tasks |
| `workspace` | Register views and panels |
| `views` | Calendar view and toolbar |
| `settings` | Plugin settings |
| `editor:insert` | Insert a task at the cursor |

No network access, no files outside the vault, no `eval` / `new Function` / remote scripts.

## Settings

Settings live in two places, reading and writing the same data:

| Entry | Contents |
| --- | --- |
| Settings → Plugins → Calendar & Tasks | Only three items: interface language, default view, first day of week |
| The slider icon at the far right of the calendar toolbar / command "Calendar: Open settings" | The full settings page with 7 horizontal tabs |

Tabs and contents of the full settings page:

| Tab | Contents |
| --- | --- |
| Basic | Interface language, default view, first day of week, month view density, font mode (custom shows a numeric field) |
| Appearance | Colour mode (single colour shows the picker), lunar dates, festivals and region pack, block opacity, overlap gap |
| View | Month left column, timeline start/end, drag snap, default duration, show completed, hidden status characters, date field, strict mode, write-back format, preview recurring, scroll after create, close the view when a note opens |
| Periodic notes | Host daily-folder info and one-click creation of current periodic notes; week / month / quarter / year toggles + location / template / title format / badge colour, plus periodic task landing |
| Sources | Five data-source toggles; the ICS file list and vault scan appear only when local ICS is on |
| Sidebar | Quick-entry toggle and target (host daily folder or a section in a given note), counters, show today only on open, fold overdue into today, show in right sidebar by default on new installs |
| Board | Per-board visual management block (`.mc-set-boards550`): name, grouping dimension, multiple included / excluded folders, multiple included / excluded #tags, tag match (any / all, default any), task levels and default sorting; new / activate / duplicate / delete (two-step delete, can delete down to an empty state and unlink presets' boardId); two-way sync with `boardJson`, debounced saving that keeps focus; column rules remain edited in the board view; also board & column definitions (JSON, advanced), view presets (JSON, advanced), included / excluded paths, required / excluded #tags, task levels (fallback when a view has no own scope); view presets and board views are created from the toolbar navigation group ("Views" / "Boards", `+`) and managed by right-click / double-click on a tab; column creation and board scope filtering live in the "Columns" group at the end of the column area |

Changes save immediately; text controls commit on blur or Enter instead of re-rendering on every keystroke, so focus is never lost.

> The host's `defineSchema` has no grouping / tab support (only `label / type / help / advanced`), so the full settings page is rendered by the plugin itself and the host inline form keeps only the three basic items to avoid duplication.

**Dependent items appear on demand**: when a parent switch is off, its rows are not rendered; values stay in settings and return when switched on again.

| Dependency | Trigger | Hidden items |
| --- | --- | --- |
| Periodic notes | That period is off | Location, template, title format, badge colour |
| Periodic task landing | All four periods off | `periodAnchor` |
| Festival region pack | "Show festivals" off | `holidayPack` |
| Single colour | Colour mode is not single colour | `accentColor` |
| Custom font size | Font mode is not custom | `customFontSize` |
| ICS file list / vault scan | "Source: local ICS" off | `icsSources`, `icsAutoScan` |

## Known limitations

- Whole-row dragging in the month view only changes the time within the same day; use week / day views for cross-day moves.
- The local optimistic overlay window is about 12 seconds, after which the index re-read wins.
- Recurring tasks are previewed only and are not expanded into multiple editable instances.
- Periodic notes do not support Templater syntax; templates only substitute tokens such as `{YYYY}`; the daily-note path is fixed by the host.
- The all-day row in week / day views shows at most 3 untimed tasks without folding; Gantt only draws multi-day tasks and excludes periodic tasks.

## Licence

MIT © 2026 PKMer
