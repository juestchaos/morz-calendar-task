**English** | [简体中文](README.zh-CN.md)

<p align="center"><img src="icon.svg" width="96" alt="Calendar & Tasks"></p>

# Calendar & Tasks

A native calendar and task plugin for Morz. Plan, edit and review tasks without leaving the calendar.

- Plugin id: `morz-calendar-tasks`
- Repository: `juestchaos/morz-calendar-task`
- Author: PKMer
- Version: 5.13.5

## Highlights

- **Seven views**: month, week, day / 3-day, board, list, agenda, Gantt
- **Five modes**: Calendar | Board | List | Agenda | Gantt
- **Tasks syntax**: dates, priority, recurrence, subtasks, colours
- **Drag to plan**: move, resize and create on the timeline
- **Periodic notes**: week, month, quarter and year
- **Today Workbench**: a sidebar panel for today's tasks
- **Bilingual UI**: English and 简体中文

## Installation

| Method | How |
| --- | --- |
| Plugin marketplace | Search "Calendar & Tasks" and install |
| Manual | Copy `manifest.json` and `main.js` into `<vault>/.morz/plugins/morz-calendar-tasks/`, then enable it |
| From repository | Settings → Third-party plugins → Install from repository → `juestchaos/morz-calendar-task` |

## Views

| View | Shows | Notes |
| --- | --- | --- |
| Month | Whole month grid | Lunar dates, festivals, task bars, week numbers |
| Week | 7-day timeline | Busy days widen and scroll horizontally |
| Day / 3-day | One or three days | Drag across empty slots to create |
| Agenda | Tasks grouped by day | Lunar dates, festivals, empty-day hints |
| List | Flat task list | Date as inline prefix |
| Gantt | Multi-day bars | Bar length equals duration |
| Board | Cards in columns | Grouped by status or a rule column |

## Modes and toolbar

- The leftmost switch has five segments: `Calendar | Board | List | Agenda | Gantt`.
- In Calendar mode the view dropdown offers month, week, day and 3 days.
- List, Agenda and Gantt are top-level modes, not dropdown items.
- View preset tabs switch the whole display setup: view, sort, properties, filter, board.
- Board, Agenda and Gantt hide the result count and the view preset group.
- Board keeps its own board tabs; Agenda and Gantt keep only the split toggle, aligned right.
- List and Agenda show a week strip: click a day to filter, click Today to return to today.
- Toolbar `+ New` is the single create entry in every view.
- `◧` (or `Shift+S` / `Alt+S`) toggles the split view.

| Mode | Controls |
| --- | --- |
| Calendar | Filter, Search |
| List | Sort, Properties, Filter, Search |
| Agenda | Properties, Filter, Search |
| Gantt | Filter, Search |
| Board | Card fields, Filter, Search |

## Timeline

- Overlapping tasks split into side-by-side lanes.
- A day with many concurrent tasks widens so every lane stays readable.
- When the grid is wider than the panel, it scrolls horizontally; the time gutter stays pinned.
- An all-day row sits above the timeline.
- Today's current-time line is drawn in red.
- Drag across empty slots to create a task.

## Task syntax

| Syntax | Meaning | Example |
| --- | --- | --- |
| `- [ ]` / `- [x]` | Open / done | `- [ ] 写周报` |
| `HH:MM - HH:MM` | Time slot | `- [ ] 09:30 - 11:00 评审 ⏳ 2026-12-29` |
| `⏳` / `🛫` / `📅` | Target / start / due date | `⏳ 2026-12-29` |
| `➕` | Created date | `➕ 2026-12-20` |
| `[priority:: A]` | Priority | `[priority:: A]` |
| `SCHEDULED: <date>` | Native metadata | `SCHEDULED: <2026-12-29>` |
| `#tag` | Tag and colour key | `#work` |
| Indented `- [ ]` | Subtask | `  - [ ] 子任务` |

## Editing

- **Create**: drag on empty slots, or click blank space in month / week / day views.
- **Move**: drag a block to another time or day.
- **Resize**: drag the top or bottom edge of a block.
- **Complete**: tick the checkbox on a block, bar or card. Clicking the body does not toggle.
- **Colour**: automatic by `#tag` or source; right-click to change.
- **Delete**: right-click → Delete task; the second step reads "Confirm?".
- **Open source**: click the title to jump to the note.

## Filters

- **Status**: open, in progress, done, cancelled.
- **Target date** (⏳ / 🛫 / 📅): any, today, this week, this month, overdue, not set, custom range.
- **Created date** (➕): any, today, this week, this month, not set, custom range.
- Filters apply to every view.

## Board

- Every task in scope becomes a card; columns group by status or a rule (date, tag, priority).
- Drag the 6-dot grip on a card header to move it between columns.
- Reorder cards within a column, reorder columns, set WIP limits.
- Right-click a card: status, priority, colour, Source, Dates, Delete.
- **Dates**: set or clear target date (⏳) and created date (➕).
- Each board has its own scope: folders, tags, tag match, task level, default sort.

## Today Workbench

- Sidebar panel: quick entry, counters, task groups.
- Counters: Today, Overdue, Unscheduled, All.
- Multi-level tasks show indentation and parent–child connectors.
- Hover a row to highlight its path from the root.
- Complete a task by its checkbox.

## Periodic notes

| Period | Default path | Default title |
| --- | --- | --- |
| Weekly | `{DAILY}/周记/{YYYY}/W{WW}.md` | `# {YYYY} 年第 {WW} 周` |
| Monthly | `{DAILY}/月记/{YYYY}/{MM}.md` | `# {YYYY} 年 {MM} 月` |
| Quarterly | `{DAILY}/季记/{YYYY}/Q{Q}.md` | `# {YYYY} 年 Q{Q}` |
| Yearly | `{DAILY}/年记/{YYYY}.md` | `# {YYYY} 年` |

- Only weekly notes are enabled by default.
- Undated tasks land on the last day (default) or first day of the period, with a badge.
- Dragging a badged task to another date moves it to that day's daily note.
- Path tokens: `{DAILY}` `{YYYY}` `{YY}` `{MM}` `{M}` `{DD}` `{D}` `{WW}` `{Q}`.
- The breadcrumb `2026 ▸ Q4 ▸ December ▸ W50` opens or creates each note.

## Data sources

| Source | Adds |
| --- | --- |
| Tasks | Checkbox lines from the vault |
| Daily notes | Timed lines and time blocks |
| Note properties | Tasks stored in frontmatter |
| Local ICS | Read-only events from `.ics` files |
| Festivals | Lunar festivals and holidays |

- Each source can be toggled on or off.
- Source chips sit in the view header in calendar modes, in the filter popover elsewhere.

## Commands

| Command | Effect |
| --- | --- |
| Open Calendar & Tasks | Open the calendar view |
| Calendar: Open settings | Open the full settings page |
| Open Today Workbench | Open the sidebar workbench |
| Calendar: Quick add task | Focus the quick-entry row |
| Calendar: Open task board | Open the calendar in board mode |
| Calendar: Go to today | Jump back to today |
| Calendar: Open today's daily note | Open today's daily note |
| Calendar: Create periodic-note folders from the host daily folder | Create folders and current notes |
| Calendar: Toggle lunar dates | Toggle lunar dates |

## Shortcuts

| Key | Action |
| --- | --- |
| `?` | Shortcut help |
| `J` / `K` | Next / previous task |
| `X` | Toggle done |
| `S` | Cycle status |
| `Shift+S` / `Alt+S` | Toggle split view |
| `P` | Cycle priority |
| `D` | Reschedule |
| `Enter` | Open source note |
| `Esc` | Close popover |

## Write-back formats

| Mode | Output |
| --- | --- |
| Day Planner slot (default) | `- [ ] 9:00 - 11:00 Weekly report ⏳ 2026-11-26` |
| Bracketed slot | `- [ ] Weekly report (9:00 - 11:00) ⏳ 2026-11-26` |
| Compact slot | `- [ ] 9:00 - 11:00 Weekly report` |

## Settings

- The host settings page has three items: interface language, default view, first day of week.
- The full settings page opens from the slider icon or the command.
- Tabs: Basic, Appearance, View, Periodic notes, Sources, Sidebar, Board.
- Changes save immediately; dependent rows appear only when their switch is on.

## Interface language

- Follows Morz's Chinese / English setting; can be locked in settings.
- Order: plugin setting → `localStorage['morz.language']` → host UI text → `navigator.language`.
- Weekday and festival names follow the language.

## ICS

- Settings → Plugins → Advanced settings → ICS files, one vault-relative path per line.
- `*` and `?` wildcards are supported; `#` starts a comment.
- Optional: scan every `.ics` file in the vault.
- ICS events are read-only.
- No `RRULE` expansion, no `EXDATE` / `CANCEL`, no timezone conversion.

## Permissions

| Permission | Purpose |
| --- | --- |
| `vault:read` | Read task lines, daily notes and ICS files |
| `vault:write` | Write back task times and create tasks |
| `workspace` | Register views and panels |
| `views` | Calendar view and toolbar |
| `settings` | Plugin settings |
| `editor:insert` | Insert a task at the cursor |

No network access, no files outside the vault, no `eval` or remote scripts.

## Known limitations

- Month-view row drag only changes the time within the same day.
- Recurring tasks are previewed, not expanded into editable instances.
- Periodic note templates substitute tokens only; Templater syntax is not supported.
- The all-day row shows at most 3 untimed tasks without folding.
- Gantt draws multi-day tasks only.

## Licence

MIT © 2026 PKMer
