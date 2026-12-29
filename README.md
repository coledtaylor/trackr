# Trackr

Work tracking for [Floti](https://github.com/floti-dev/floti), the desktop
shell for Claude Code: portfolios, projects, initiatives, epics and tasks,
kept in one SQLite file on your computer, with tools that let the Claude
Code sessions Floti starts read and update the work. It keeps and organises
work, and the order it will be done in; it does not enforce a workflow.

Sessions get a task's spec, acceptance criteria and where the last session
stopped from `get`, and leave the next one a handoff with `update`. You see
and edit the same work in Floti's sidebar and tabs.

## Requirements

- Floti 3.0 or later. The plugin uses the names Floti gives plugins: the
  `floti-plugin.json` manifest, the `floti-` primitives and `--floti-` theme
  variables, and the `FLOTI_SERVICE_PORT` and `FLOTI_SERVICE_TOKEN` its
  service is started with.
- Floti 3.5.0 or later to open Trackr in Floti's phone app.
- Windows is where it is built and tested.
- Nothing else: the service runs on the Node inside Floti and uses its built-in
  SQLite. There are no runtime dependencies.

## Install

```
git clone https://github.com/coledtaylor/trackr.git
```

Then in Floti open Settings > Plugins, press **Add folder** and pick the
`trackr` folder. Its icon appears on the rail. To update, `git pull`: Floti
reloads the plugin when its files change.

Settings marks the plugin as one that runs a program. That program is
`service/main.mjs`: it opens the one database file and answers the plugin's
own pages on `127.0.0.1`, and only requests carrying the token Floti gives it
for that run. It reaches nothing else.

## Getting started

1. Open the **Trackr** panel from the rail and press **New portfolio**. Give it a
   name and a key (the key starts every ID: `TC` gives `TC-1`).
2. Its workflow opens. Add a project for each codebase, with the folder it
   lives in, so a session started there lands in it. Change the statuses and
   priorities here if the defaults do not fit.
3. Allow `create` and `update` in `~/.claude/settings.json` (see
   [Tools for sessions](#tools-for-sessions)), so sessions do not ask before
   each write.
4. Make initiatives, epics and tasks from the panel's **+**, a portfolio's
   **New**, or by asking a session to plan the work; the session's `create`
   puts a whole plan in one call, with the sequence it is done in.

A session can do steps 1 and 2 as well: `create` makes a portfolio (key, name,
description) and its projects (portfolio, name, colour, folders) in the same
call as the epics and tasks that go in them. A key already taken or a folder
another project has refuses the whole call, saying why.

There is no import: bringing work over from another tracker is done by hand,
or by a session with `create`.

## What is here

```
floti-plugin.json    the manifest
service/main.mjs     the service Floti runs: owns the database, answers the pages over loopback
service/store.mjs    the store: every read and write of the model
service/schema.mjs   the schema, as migrations
service/model.mjs    status groups, colours, icons, link and reference kinds, defaults
service/folders.mjs  how a working directory picks its project
service/rpc.mjs      the store methods the pages may call, and the tool route
service/tools.mjs    find, get, create and update: what a session calls
service/overview.mjs what the portfolio and project pages show: stats, epics per project, an epic's order
service/plan.mjs     a sequence worked out: its stages, how far along each is, what is in none, what is out of order
service/changes.mjs  how a change reads in the log, for sessions and the pages alike
pages/background.js  the background module: relays each session tool call to the service; keeps the rail badge
                     and the links in sessions
pages/panel.*        the sidebar panel
pages/view.*         the tab: loads the view for a portfolio, its workflow, a project or an item
pages/views/         one module per view
pages/shared/        what the pages share: the service call, the page channel, icons, styles,
                     the new task form, the in-page dialog, drag to reorder, the Markdown reader
test/                node:test suites for all of the above
```

## The model

```
Portfolio  key (TC), name, description, next number,
           statuses   [{name, group: not-started | active | done | closed, colour, icon}],
           priorities [{name}], in rank order
Project    portfolio, name, colour, folders []
Item       TC-123, kind initiative | epic | task, project, epic (tasks only),
           initiative (epics only), title, description, status, priority,
           position, waitsOn [ids], links [{kind, value, label}],
           criteria [{text, done}], handoff {done, left, next, by, at},
           log [{at, by, text, ref}], session {id, name, activeAt}
Stage      owner (an initiative, or an epic in no initiative), number,
           title, goal, items [ids] in order
Reference  owner (a portfolio, project or item),
           kind artifact | doc | file | url, target, title, use, key
```

- Initiatives, epics and tasks share one number sequence per portfolio. The
  ID is the portfolio key plus the number, so it stays the same when a task
  moves between projects, and renaming the key renames every ID.
- An epic has a home project; its tasks can be in any project of the
  portfolio. Dependencies work across projects, never across portfolios, and
  cycles are refused.
- An initiative groups connected epics: the effort they add up to, like a
  product rebuilt and shipped under a new name. It has a home project, as an
  epic does, and its epics can be in any project of its portfolio. An epic is
  in one initiative at most; a task is in its epic's.
- A sequence is the order work will be done in: stages, first to last, each
  with a title, a goal (what is true when it is done) and the items done in
  it. It belongs to the top of the work it plans: an initiative, or an epic
  in no initiative. An initiative's stages hold its epics and their tasks; an
  epic's hold its tasks. An item is in one stage at most. An epic in a stage
  stands for its tasks that are in no stage of their own, so a far-off epic
  can sit in a late stage whole while one of its tasks is pulled earlier.
- Dependencies stay what they are. A stage that puts an item before
  something it waits on, still open, is shown as out of order, never refused.
  A stage is done when every task it covers is done; the first stage that is
  not is the one under way.
- An epic that joins an initiative brings its stages to the end of the
  initiative's. An item that leaves the work a sequence plans (a task moved
  to an epic of another initiative, an epic taken out of its initiative)
  leaves its stage. Deleting an initiative leaves its epics, without one.
- A status's group is what it means. Floti and agents read the group, so a
  custom status like "Awaiting launch" in the done group counts as done.
- A project lists its folders. The deepest folder that holds a session's
  working directory decides the project. A folder belongs to one project.
- Claiming a task for a session never refuses: it returns the session that
  had it.
- Marking a task done with criteria unchecked is allowed.
- Links are what the work produced: a branch, a PR, a commit, a file.
  References are what it follows: designs, mockups, specs and docs. A
  reference is where something is and a `use` line saying when to read it;
  Trackr never keeps its content. A key reference shows on everything under
  its owner: a portfolio's on its projects, initiatives, epics and tasks, an
  initiative's on its epics and their tasks, an epic's on its tasks. A file inside one of its project's folders is stored relative to
  that folder, so it still resolves when the folders change or the item moves
  to another project.

## In Floti

The rail icon opens the **Trackr** panel. Its badge is the number of tasks in an
active status, across every portfolio, leaving out blocked ones: those in a
status with the Blocked icon, whatever its name.

A portfolio, its workflow, a project or an item opens as a page in one Trackr
tab, with its own strip of pages, so they do not crowd the sessions' tabs.

A click opens a page as the preview, in italic, as a click on a file does: the
next page clicked takes its place, so clicking down a list leaves one page, not
one per item. A double click on the link, or on the page in the strip, keeps it;
so does typing into it or changing anything on it. The page a link is followed
from stays, so a board is not replaced by the task clicked on it. A new task or
project, and a project's settings, open to stay.

- **In Flight** lists the tasks the badge counts, with the session on each, dimmed once that
  session is no longer running. Its heading folds the list and keeps the count; the fold is
  remembered.
- **Portfolios** lists each portfolio with its open initiatives and its
  projects with their open task counts. The chevron folds a portfolio; the fold is remembered. **+** beside
  the heading makes a new portfolio: a name, a key (suggested from the name)
  and a description. It starts with the default statuses and priorities, and
  its workflow opens so its projects can be added. Hovering a portfolio shows
  a **+** in place of its count that adds a project to it: its workflow opens
  with a new project's editor open.
- **Find** searches titles and descriptions across every portfolio, and an ID
  like `TC-12` puts that item first. Enter opens the first result.
- **+** in the header opens a new task form. The project starts as the one on
  screen; Ctrl Enter creates the task and opens it. A toggle makes it an epic
  instead, with a home project and the initiative it is in, or an initiative.

Rows open a page:

- **A portfolio** shows a card per project, four stat cards (open tasks over 14
  days, in progress, waiting on another task, done this week), a card per
  initiative with a strip of its stages and the one under way, every epic with
  its tasks counted in each project, and the tasks in progress and waiting.
  **Workflow** opens its settings; **New** opens the new task form in a dialog;
  the **Add a project** card after the projects opens the workflow with a new
  project's editor open.
- **A portfolio's workflow** is its settings, edited in place: statuses in
  their four groups (icon, colour, group, which one new tasks start in),
  priorities, projects (name, colour, folders) and the portfolio's name, key
  and description. Rows are put in order by dragging their handle, or with Up
  and Down on it. Deleting a status or priority that items use asks where they
  move; a project with items cannot be deleted; deleting the portfolio asks for
  its key to be typed. Changing the key asks first, since every ID changes.
- **A project** lists its tasks grouped by status, a box per status, or shows
  them as a board. Filters by epic, priority and whether a session is on a
  task. Each not-started group, and each board column, has a quick add: type a
  title, Enter saves. The sliders button opens the project's editor on the
  workflow page.
- **An initiative** shows its sequence the width of the page: stages across,
  each with its goal and how far along it is, the one under way marked
  **Now** and tinted down its column, and its epics down, each a lane with its
  work in the stages it is done in. An epic in a stage is one block for the
  rest of it. Under the grid, **Not in a stage** holds the open work no stage
  has yet, and **Out of order** lists each wait the order puts the wrong way
  round, also marked on its chip. Chips are dragged between stages, to a place
  in a stage, and out to **Not in a stage**. Pressing a stage's title edits its
  title and goal, moves it earlier or later, or deletes it (its items stay, in
  no stage); **+** at the end adds stages, one after another. Under the
  sequence are its description, its epics with their progress and the stages
  that hold their work (a new one, or one in no initiative, is added there),
  its acceptance criteria and where it stands, with its fields, references and
  links beside them.
- **An epic** shows its progress in each project, its tasks in a box per
  project, the order they can be done in (each task hangs from the task it
  waits on), and its references and links. "Add a task" puts one in any project.
  In an initiative, it shows its own lane of the initiative's sequence, where
  its work is dragged between stages, and its initiative and stage beside its
  title. Outside one, **Sequence** beside it starts a sequence of its own,
  drawn as the initiative's is, a lane per project.
- **A task** shows its description, acceptance criteria, where it stands and
  the log, with its fields, dependencies, references and links beside them.
  The stage it is done in shows beside its title and is picked with its other
  fields; a task in no stage of its own goes with its epic's.
  **Start a session** asks Floti to open Claude Code in the project's first
  folder with `work on TC-123`; Floti shows what it will run and you start it
  or not. A project with no folder has nowhere to start one. The session chip says what
  the session is doing (working, idle, waiting for you) or that it is not
  running. An `https` link opens in Floti's Browser tab when pressed, with a
  button to copy it; a branch, commit or file is copied.
- **References** have their own card, with an icon for each kind. A task
  also shows the key references of its epic, initiative, project and
  portfolio, marked with where they come from. A file that is no longer there is marked missing.
  Pressing one opens an `https` address in the Browser tab and a file in the
  program the computer opens it with (Explorer, `open` or `xdg-open`, the
  plugin's only programs). A program or script is shown in its folder instead,
  never run; a missing file or a plain `http` address is copied.

Everything on an epic or task page is edited in place: the title and
description, status, priority, project and epic, criteria, where it stands,
dependencies (both ways), references and links, and the session can be let go.
An edit is logged as "You", the way a session's update is logged with its
name; checking off criteria is not logged. Moving a task out of an active status lets go of
its session, as it does for a session's update.

Descriptions, where it stands, criteria and log lines are Markdown, drawn by
`pages/shared/markdown.js`: headings, lists (nested, numbered, `[ ]` and
`[x]`), fenced code, quotes, rules and pipe tables; bold, emphasis,
strikethrough, code and links. It is drawn as elements, never as HTML, so
markup in the text shows as text. It follows what agents write rather than
CommonMark where the two differ:

- A single line break stays a line break, as in a GitHub comment.
- `*` opens emphasis only after a space or an opening bracket, so a glob like
  `part-*.patch` keeps its star, and `_` is never emphasis.
- A backslash escapes only markup characters, so `C:\Users\me\.config` keeps
  every backslash.
- An `https` link opens in Floti's Browser tab; any other address shows as its
  text, with the address in the tooltip. Links in a criterion are text: the
  criterion is a button.

**Delete**, under the column, asks first and says what goes with it: an
epic's tasks stay, without an epic. The tab then says it was deleted; a plugin
cannot close it.

The 14-day and this-week numbers come from `status_history`, which triggers
fill whenever an item changes status group. A database from before it was
added is backfilled from what each item is now.

Tabs tell the panel what they show, so the row for what is on screen is
marked. Every page reads again when another one changes the data,
and the background module does that after each `create` or `update` a session
makes.

Project colours are names (`blue`, `orange`, `green`, `amber`, `pink`), drawn
in a shade per light and dark theme by `pages/shared/work.css`; Floti has no
categorical palette yet.

A plugin cannot open a folder picker, so a project's folders are typed or
pasted as full paths; the quotes Explorer's "Copy as path" adds are dropped.
Floti draws every select as `base-select`, which ignores `overflow` on the
select, so the plugin's selects carry a face of their own
(`selectFace` in `pages/shared/dom.js`) that cuts a long option to one line.

## Tools for sessions

Sessions Floti starts get four tools, as `mcp__floti-plugin-trackr__<name>`:

```
find    one line per item, next up first; no arguments = open items in this folder's project
get     everything about one or more IDs, portfolio keys or project names; an epic lists its tasks by project,
        an initiative its epics and its sequence
create  portfolios, projects, initiatives, epics and tasks, and sequences, in one call; items name each
        other by temporary refs
update  several items in one call: fields, a stage, a whole sequence; says what became ready and what is
        out of order
```

`find` and `get` only read, and are marked `readOnly` in the manifest. Replies
are plain text, written to be cheap for an agent to read. `pages/background.js`
registers the handlers and hands each call to the service (`POST /tool`), where
`service/tools.mjs` does the work next to the database. Every agent write is
logged with the session's name; setting an item to an active status records the
session on it, and a second session is told who had it. There is no delete tool:
agents set an item to Cancelled.

A `create` or `update` leaves a link to the item beside the session's chat,
with its status, and the item's ID in the chat opens it. A call on many items
links the initiative or epic they are in, or else each, five at most; reading
leaves none. The links follow an item whoever changes it. A Floti without
links for plugins shows none.

Sequences are written by agents as much as by people. `create` makes an
initiative (kind `initiative`), puts an epic in one with `initiative`, and
gives an initiative, or an epic in no initiative, its sequence with `stages`:
a list of `{title, goal, items}`, first to last, items named by ID or by a ref
of the same call. `stage` puts one epic or task in a stage, by number or
title. `update` takes the same `stage` (null takes it out of its stage),
`stages` to rewrite a whole sequence, and `initiative` to move an epic.
Replies say what a sequence leaves out and which waits it puts out of order.
`get` on an initiative lists its epics and its sequence stage by stage, a
finished stage as one line; on an epic or task it says which stage of which
sequence it is in. `find` takes `initiative`, and its next up first is work
under way, then the more urgent, then the earlier stage.

`create` and `update` take references on all four levels, each a `target`, a
`use` line and a `title`. The kind comes from the target: a claude.ai artifact
is `artifact`; Notion, Google Docs and the like are `doc`; other web addresses
`url`; anything else a `file`, given absolute, as `~/...` or relative to the
session's folder. A reference without a use line, or with a kind its target
does not fit, is refused, and so is a claude.ai artifact given as a link.
`update` adds, edits (`set`, found by target) and removes them; on a portfolio
or project it takes only references.

`get` lists them under References: the item's own, then the key references of
its epic, project and portfolio, nearest first, each saying where it comes
from. A target shows once, at the nearest level. Past ten inherited lines the
rest collapse into one line per level, like `+4 more on project Desktop (get
Desktop)`. A file that is gone is marked `missing`; one that cannot be checked
is not marked. A last line names the tool for each kind shown: the Artifact
tool, the doc's connector, Read or WebFetch. Content is never inlined, so a
reference costs one line.

The tools load into every session Floti starts, whatever its folder; a project
needs nothing. Claude Code runs `find` and `get` without asking, and asks
before each `create` and `update` unless it is allowed. The plugin sits above
the projects, so the rule goes in the user settings, `~/.claude/settings.json`,
where it covers every session:

```json
{
  "permissions": {
    "allow": [
      "mcp__floti-plugin-trackr__create",
      "mcp__floti-plugin-trackr__update"
    ]
  }
}
```

Claude Code loads MCP tools on demand, so a session's first work call is
preceded by one tool search. A plugin cannot change that.

## Plugin API version 2

Trackr is a version 2 plugin (`apiVersion` 2 in the manifest). Its pages
reach Floti through `window.floti`, and its background is a module,
`pages/background.js`, that the host runs in an isolate of its own with `floti`
and BroadcastChannel and no window. The module imports only Trackr's own
files, by relative path, and what it and `pages/shared/work.js` run as they
load uses neither tabs, the surface nor localStorage. The service and the
database are the same as at version 1.

## What Floti does not give a plugin yet

A folder cannot be picked, a tab cannot close itself, and the theme has no
categorical colours. What the plugin does instead is described above, next to
each feature.

## Where the data lives

`~/.config/floti/data/trackr/trackr.db`, outside the plugin's folder, so it
survives a reinstall of the plugin, and Floti's watch on the plugin's files
never sees it change. `TRACKR_DB` moves it. The file is opened in WAL mode and
writes take the lock up front, so the installed Floti and a dev build can have
it open at once.

The service runs on the Node inside Floti and uses `node:sqlite`; there are no
runtime dependencies.

## Developing

Floti reloads the plugin when the manifest, `pages/` or `service/` change.
To try a change without touching your own data, point a Floti dev build at a
copy with `TRACKR_DB`.

The same pages are laid out for a phone when `<html>` has `data-touch`, which
Floti's phone app sets: one column, every control a finger's size and always
shown, and a tap for what a drag, a hover or a key does on the desktop. Styles
for it are under `:root[data-touch]` at the end of each sheet, and scripts ask
`isTouch()` (`pages/shared/touch.js`). To see it on the desktop, add the
attribute to `pages/panel.html` and `pages/view.html` in that copy and make the
pane narrow. Without it the pages are the desktop's, at any width.

```
npm install
npm run check        # typecheck, tests, floti-plugin validate
npm test             # tests only
```

The tests need Node 22.13 or later for `node:sqlite`. To run them on the Node
Floti gives the service:

```
"$LOCALAPPDATA/Programs/Floti/bin/node/node.exe" --test "test/**/*.test.mjs"
```

## Licence

MIT. See [LICENSE](LICENSE).
