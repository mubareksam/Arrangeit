# ArrangeIt

**A local-first file organizer for Windows.** Point it at a messy folder, preview the plan, then move, copy, dedupe, rename and re-style — fast, offline, and undoable.

Built with **Rust + Tauri 2** for the filesystem work and **React + TypeScript** for the UI. Nothing leaves your machine.

**Developed by [Qmer](https://github.com/mubareksam).**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/brand/lockup-dark.png" />
  <img src="./docs/brand/lockup-light.png" width="158" align="right" alt="ArrangeIt" />
</picture>

> ### ⬇ [Download ArrangeIt 2.10.2 for Windows (x64)](https://github.com/mubareksam/ArrangeIt/releases/download/v2.10.2/ArrangeIt_2.10.2_x64-setup.exe)
> Run `ArrangeIt_2.10.2_x64-setup.exe` — no Rust, Node or other tooling required.
> Already on an older version? Just run it: the installer upgrades in place (same app id +
> install folder), so you never end up with two copies.
> The build is unsigned, so SmartScreen may ask for **More info → Run anyway**.

```
 ┌───────────────┬────────────────────────────────────────────┬────────────────┐
 │  Files        │  Organise · Clean · Rename · Styles         │  Preview       │
 │  virtualised  │  Insights · History · Settings              │  on demand     │
 └───────────────┴────────────────────────────────────────────┴────────────────┘
    Ctrl+K opens the command palette from anywhere.
```

## What's fixed in 2.10.2 — the download link says the right version

The button at the top of this page advertised **2.8.0** for two releases while the
releases page had 2.9.0, 2.10.0 and 2.10.1 on it. Two things were wrong, and both are
fixed:

- **The block now points at the current release.** `2.10.2`, link, file name and the
  "Run …" line below it.
- **`npm run release` owns it.** The version string used to live in six places the
  script checked and one it did not — this README. It is now a seventh: the script
  rewrites the download block on every bump, and `--verify` fails if it disagrees
  with the code, so the same drift cannot happen again without the release refusing
  to cut.

## What's fixed in 2.10.1 — the navigation, done properly

2.10.0 folded nine screens into five tabs. Two things were wrong with that: the
groupings were too clever, and the sub-tab bar was a scrolling strip with text that
did not sit in its box. Both are fixed, along with a stray label in the file list.

**Seven tabs, and only related screens share one.** *Organise* holds **Arrange** and
**Rules** — both are "put files somewhere". *Clean* holds **Duplicates** and
**Compare** — both are "find what is there". **Styles** and **Insights** are their
own jobs again and have their own tabs, as do Rename, History and Settings. A tab
holds a second row only when its two screens really are the same job — and then the
row is a single segmented box, so nothing can overflow, scroll or drift apart.

**The sub-tab row no longer scrolls.** It is a two-segment control inside one
bordered pill, sitting directly above the panel it switches. The description that
used to ride along inside the pill moved out to a quiet line beside it, and the tab
row itself now shows icons only on narrow windows instead of turning into a
sideways scroller.

**The stray "Open →" on folder rows is gone.** It appeared on hover, outside the row
it belonged to. Folder rows open on click and say nothing they do not need to.

**Old remembered views are carried over.** If you last used the screen that 2.10.0
called "Activity", you land on **History** rather than back at the default.

## 2.10.0 — five tabs instead of nine, and rules you did not have to write

Nine tabs is a list to read, not a tool. Every screen that existed before is still
here — but it now sits under the job it belongs to, so the header says what you are
trying to do, not which panel you opened last time.

```
 Organise            Clean               Rename        History            Settings
 ├ Plan              ├ Duplicates        (files +      ├ Activity         (preferences,
 ├ Rules             └ Compare            folders,     └ Insights          backup, about)
 └ Styles                                  one screen)
```

**Nothing was removed.** *Arrange* is now **Plan**, *Styles* is a view of Organise,
*History* holds **Activity** (what happened, and undo) with **Insights** beside it,
Duplicate-finding and folder comparison share **Clean**, and Rename was always one
screen with two modes. Five tabs, nine views, and a sub-bar that only appears when
there is more than one view to choose from.

**Nothing takes longer to reach.** The command palette (Ctrl+K) still lists every
view by the name it always had — "Go to Duplicates" says it lives under Clean — and
the five tabs answer to `1`–`5`. Counts that used to sit on a tab now show on its
view *and* roll up to the parent.

**The app reopens where you left it.** The view is remembered across restarts, so
closing on Insights and reopening lands on Insights rather than back at the plan.

**Rules from your own hands.** The best part of consolidating: History already knows
every file you have moved and where it went. When the same kind of file has gone to
the same folder three times, the Rules tab now offers the rule you would have
written — *"5 files you moved into Papers — pdf. Make it a rule"* — with one click,
fully editable, and nothing created unless you press it. Suggestions skip anything a
rule already covers, skip runs you undid, ignore renames inside one folder, and stop
at three so they stay advice rather than noise.

**Under the hood.** The tab model is now data (`TABS`, `VIEWS`, `tabOf`,
`defaultView`) instead of nine booleans in the render tree, the panel boundary is
keyed by view so a failing screen names itself ("Duplicates failed to draw"), and
eight new tests hold the promise that consolidation did not lose a screen: five
tabs, nine views, every one reachable from the palette, and the remembered view.

## 2.9.0 — rules that rename, and a rule book you can shape

The rules arrived in 2.8.0. This is the pass that makes them behave like a tool you
would keep: they can rename a file as they file it, the list is something you can
edit quickly rather than rebuild, and the rule book travels with your backup.

**A rule can name the file too.** Hazel's best trick, adapted: give a rule a name
pattern and the file arrives called that — `{date} {name}`, `{year}-{month}
{kind}-{counter}`, or anything you can see on the file. Extension always stays the
file's own, so a rename cannot turn a PDF into a picture; characters Windows
refuses are removed rather than replaced.

**And the rename is part of the same undo.** Renaming happens in place first, then
the move, and both are recorded as **one** History entry: Ctrl+Z puts the file back
in its original folder *under its original name*. Not two undos to get one file
back — the thing the two-step approach in other tools makes you live with.

**Duplicates that would collide are numbered, not lost.** Two scans renamed with
`{date}` on the same day become `scan.pdf` and `scan (2).pdf`, and a name the disk
already holds makes that file keep its own name rather than fail. A rename the disk
refuses never blocks the move.

**A rule never files its own output.** Files already sitting in the folder a rule
files into are left alone — which also means `{name}` in a rename pattern cannot
rename a file a little further on every single run.

**Shape the rule book quickly.** Duplicate a rule to start from one that works,
move rules up and down (first match wins, so the order is part of the rule), and a
single **Pause all / Resume all** switch for when you want the app quiet but the
rules kept.

**Know that it is working.** Each rule shows how many files it has filed and when it
last ran — "12 filed · last 4 min ago" — so a rule that has quietly stopped
matching is visible instead of silent.

**Your rules travel with your backup.** Settings → Export now includes the rule
book; importing that file on another machine brings the rules with it, validated on
the way in.

**Under the hood, two bugs the demo caught.** The browser demo's rename never
touched its simulated disk, so a renamed file vanished from the next scan; and the
seed data wrote nested folders with `/` while every lookup spoke `\`. Both are
fixed, which is why the rename can be tested end to end — file it, check the disk,
press Ctrl+Z, check it again.

## 2.8.0 — rules, so the sorting happens before you notice

Hazel, File Juggler and File Arbor all solve the same problem in the same shape:
*when a file that looks like this appears, put it there*. That shape is right, and
ArrangeIt now has it — with the one thing those tools make you work around. A rule
here shows you the files it would touch **before** it touches them, every run is a
single entry in History, and every run is one Ctrl+Z away.

**A rule is a sentence.** *If extension is pdf → move it to Papers.* Press **New
rule** and build it from conditions that read like English: extension, kind, name
(contains, starts with, ends with, or a regex), path, size (`10MB`) and age
(`30d`). Conditions combine with **all** or **any**. The editor says what is wrong
before it will save — "Say where matching files should go", "30d" is not an age.

**Or start from a preset.** Seven one-click rules watch the folder you are in and
file images, documents, videos, audio, archives, installers or code. Every part of
one is editable afterwards; nothing is a black box.

**Nothing moves until you press File.** *Check now* reads every watched folder and
lists the exact source → destination for each match, in order, with how many files
are left alone. Press once and the whole thing happens as one action.

**Rules are ordered, and the order is visible.** The first matching rule wins — so
a rule called *Invoices to Finance* can sit above a general *All PDFs* rule, and
the list numbers them. Move one up or down with the arrows.

**Folders, subfolders, and where things land.** Each rule watches as many folders
as you like, with subfolders optional. A destination is relative to the watched
folder (`Papers`, `Photos/{year}/{month}`) or absolute (`D:\Archive`), and it can
fill in `{year}`, `{month}`, `{date}`, `{kind}`, `{ext}`, `{name}` and `{parent}`.
Two files with the same name: keep both (rename the new one) or skip — your choice,
checked against the disk at run time.

**Or send it to the Recycle Bin.** Same conditions, no destination: files matching
that rule go to the bin and Windows can put them back.

**Auto mode, on your terms.** Off by default. Switch it on and ArrangeIt checks the
watched folders every 30 seconds, minute, 5 or 15 minutes — **only while the
window is open** — and files what it finds. Every run lands in History labelled
with the rule that did it, and every one can be undone. Nothing here acts on a
schedule you cannot see, and nothing acts without the preview you can ask for at
any time.

**Rules stay put.** They live in the app's own storage, are validated on the way
back in (a broken entry costs you that rule, not the tab), and survive restarts.

## 2.7.0 — the folder can be one root, several, or none

**A structure you choose.** Folding a pile of folders used to have exactly one
answer: everything into `Organised/`, grouped by area. That is a good default, not
the only shape. The Arrange tab now offers three, and shows where each one puts
things before anything moves:

- **One root** — `Organised / Media / Footage`: one folder at the top, areas, then
  leaves. The default, unchanged.
- **Areas at the top** — `Media / Footage`: no wrapper at all. Good when the folder
  *is* the workspace and an extra level would only be a click.
- **One level** — `Organised / Footage`: one folder, and every category directly
  inside it. Nothing to open twice.

The same shape is used when files are arranged afterwards, so a run does not
quietly rebuild the layout you just chose. A move that would land on a name that is
already taken is not attempted — it is listed with the reason instead.

**Empty folders have their own section.** The thing arranging leaves behind is the
husk: files move out, the folder stays. That review used to live in Settings and an
insight, which is why people never found it. It now sits on the Arrange tab, under
the plan: which folders are empty, where each one sits, why, and three ways out —
remove one, **Remove all**, or open the full review. Removals go to the Recycle
Bin as one undoable action; folders you keep are never suggested again.

**Styles: more of them, and the right one offered.** The style list grew from 15
presets to 27 — footage, series, design, 3D, photos, fonts, delivery, work in
progress, scans, screenshots, templates — in colours chosen to sit legibly next to
each other rather than eight shades of blue. And the app now picks one for you: a
folder's **own name** is read first (`Backup 2023` is a backup, `Receipts` is
finance, `Renders` is finished work), then its contents. The Styles tab says *Best
fit · Code · its name says code* with the contents underneath, offers it in one
click, and marks the suggested chip in the row.

## What's fixed in 2.6.1 — Compare picks the folder you chose, and folder styles come off again

2.6.0 shipped Compare with a bug you could see in one click: choose a folder on
either side and the field could stay empty, or — worse — show a folder you never
chose. Both had the same cause. The dropdown was built only from the scanned
tree, and a `<select>` whose value matches none of its options quietly displays
the first one. So a folder that came from the Windows picker, from the recent
list, or written with a trailing slash or a different case had no matching
option: the app held the right path while the screen showed nothing (or the
wrong folder).

**Compare now says which folder it will read.**

- **Whatever is chosen is on the list.** The picker's folder, a recent folder and
  the currently selected path are all injected as options, so the field always
  displays the folder the app will compare.
- **The name comes first.** A dropdown clips its text at the end, which is where
  a folder's own name lives — options now read `Inbox — C:\…\Inbox`, and the
  chosen folder is repeated underneath in plain words with its full path.
- **One folder has one spelling.** `C:\Backup`, `C:\Backup\` and `c:/backup` are
  recognised as the same folder before matching, comparing and swapping.
- **The shell prefixes are dropped.** A long path returned as `\\?\C:\…` is
  displayed as the path you know.
- **Same folder on both sides is named, not attempted.** Compare is disabled and
  the bar says why, instead of scanning one folder twice and calling it identical.
- **The browser demo can pick a folder.** There is no native dialog there, so the
  folder button stands in with the demo tree and says so.

**Folder styles: read, then removed when you want them gone.**

- **The app reads what a folder is for.** A new pass over the folder's contents
  counts the disciplines inside it and weighs marker files — `package.json`,
  `Cargo.toml`, `*.prproj`, `*.blend` — so a repo full of screenshots is still
  Code, a photoshoot is Graphics, an edit is Video, a session is Audio, and a
  drawer of paperwork is Documents. An even split is reported as **Mixed** rather
  than guessed at. The Styles tab shows *Looks like Code · 24 .ts files ·
  package.json* and offers the matching preset in one click; Auto-style uses the
  same reading instead of only counting extensions.
- **Styles can be taken off.** *Remove style* is now a labelled button (it was an
  unlabelled undo icon) and *Remove all (n)* restores every styled folder in one
  action, with one undo entry and one line in History. Removing a style deletes
  the `desktop.ini` and icon it created and drops the draft from the panel, so
  what the screen shows and what is on disk agree.
- **"Styled" now means styled on disk.** Tiles carry a check mark only for
  folders that really have a `desktop.ini`, and the counter counts those.

## What's new in 2.6.0 — it cannot go blank any more, and it can compare two folders

2.5.0 made the app explain itself. 2.6.0 makes it stay on its feet, and adds the
question a duplicate checker cannot answer: *are these two folders the same
thing?*

**The blank panel is gone, in three different ways.** It was never a drawing bug.
`similarityBuckets` in the planner compared every file with every file already in
every name bucket: a 2 000-file folder spent nine seconds inside one synchronous
call, a 20 000-file folder never finished. That work ran during render, so the
first paint never happened and the window looked empty; switching tabs "fixed" it
because by then the maths was done.

- **The maths is no longer quadratic.** Files are blocked by evidence — a shared
  word or prefix, the same pixel frame, a length within a few seconds, the same
  size and name — and grouped with union-find. Name clustering and related-file
  detection got the same treatment. 20 000 files, whole analysis: **1.1 s**, of
  which the name clustering is 76 ms. A 2 000-file folder that used to freeze for
  9 085 ms now finishes in about 40 ms.
- **It is off the render path.** `useAnalysis` computes one frame after paint and
  keeps the previous result on screen while a new one is worked out, with a small
  *analysing…* chip. A panel can no longer be empty because the computer is busy.
- **And if a panel still fails, it says so.** Every tab renders inside a
  `PanelBoundary`: the failing panel shows the error message, *Try again*, *Copy
  details*, and writes a line to History. The file list, preview and everything
  else keep working. A blank window is no longer a possible failure mode.
- **A CI gate stops it coming back.** The installer job now depends on a quality
  job that runs the type check, the whole test suite, and `npm run perf` — a separate gate
  that measures tree building, project detection, naming, duplicate clustering and
  insights at 2 000 and 20 000 synthetic files, prints the table it judged, and
  fails the build if any step goes over budget.

**Compare two folders.** Pick any two: a backup against the original, a download
against a project, two drives that are supposed to be copies.

- **Folders, judged by content rather than by name:** *mirror* (the same files
  folder for folder), *same content, moved* (`Photos/2019` vs `Photos/Holiday`),
  *holds more* / *holds less*, and which folders exist on only one side.
- **Files, with the evidence:** *identical* (same content hash), *same content,
  different bytes* (same name and size — one was re-saved), *probable copy* with
  the reasons spelled out (names 94 % alike, lengths within 1 s, same frame), and
  **name clashes** — the same name on both sides holding *different* files. That is
  the case a sync silently gets wrong, so it is never in the plan and always at the
  top.
- **Keep left / keep right as one plan**, previewed, recycling only the losing
  side, undone with Ctrl+Z. Name clashes are counted and left alone.

**Durability.**

- **History survives a restart.** The last 50 actions are written to storage as
  they happen. On the next start each one is re-checked against the disk: an action
  whose files have moved stays in History as a record and explains why it cannot be
  undone, rather than offering an undo that half-works.
- **A journal around every run.** The plan is written down before it touches the
  disk and closed when it reports back. A journal entry found at startup means the
  app died mid-run — so the next start says so, offers a rescan, and does not
  pretend the list on screen matches the disk.
- **Long paths.** Windows refuses paths past 260 characters unless the app asks
  with the `\\?\` form. Every filesystem call — scan, move, copy, rename, prune,
  folder moves — now goes through a `paths` module that extends the path for the OS
  and strips the prefix again before anything reaches the UI. It also refuses
  targets that resolve outside the root, and refuses them before they enter an undo
  record.
- **Folders you have been in, folders to leave alone.** Recent folders are
  remembered (Compare can pick yesterday's in one click, Settings can forget one),
  and an exclude list keeps a folder out of every plan while its files stay visible
  — with a count in the Arrange footer, so nothing disappears quietly.
- **Honest about limits.** The 100 000-file scan cap used to truncate silently.
  Now it raises a banner that says what happened and offers *Scan a subfolder*.

**Craft.**

- **Keyboard.** Dialogs trap Tab and Shift+Tab, close on Escape, and give focus
  back to where it was. Toasts are announced with `aria-live`.
- **Contrast.** The Paper theme's secondary text, accent and success green were
  below 4.5:1 on their own background (3.29, 4.17, 4.43); they now measure 4.99,
  5.5 and 5.46. Dusk, Midnight and Amber already passed and were left alone.
- **Tests.** 72 frontend tests (`npm test`) — the planners, the comparison engine,
  durability, and the Compare screen driven through jsdom the way a person uses it
  — plus Rust tests for path safety and long paths, and the analysis performance
  gate (`npm run perf`).
- **One release command.** `npm run release` owns the version string. It
  writes `package.json`, `Cargo.toml`, `tauri.conf.json`, the About dialog *and* the
  workflow's `tag_name`, refuses to continue when they disagree, refuses to go
  backwards, then runs the type check, the tests and the bundle. The bug that put
  the 2.5.0 installer on the 2.4.0 release page cannot repeat.

## What's new in 2.5.0 — everything is customisable, and it can tell you why

2.4.0 gave every folder one home. 2.5 makes that home **yours**: it explains each
decision, remembers the ones you make, and never does anything it cannot justify
in a sentence.

- **Protected folders.** Say *never touch this* — a client's delivery, a photo
  library someone else curates, a folder you are mid-way through. Protection
  inherits into subfolders (or not, per folder), survives into every planner
  (file moves, folder grouping, the house, pruning), and the file plan reports
  the files it left alone **with your reason** attached. Shown with a shield in
  the folder list; managed in **Settings → Protection**.
- **Related files.** Five independent signals — the same word in the name, stems
  that differ only by version, kindred file types, close dates, and already
  sitting together — scored, and a group needs **two of them plus two file
  types** before it is called a project. `acme_brief.pdf` + `acme_logo.png` +
  `acme_pitch.mp4` in three different folders becomes one suggestion, not three
  silent moves. Shown in the Arrange panel and as an insight.
- **Empty folders, reviewed not swept.** `src`, `assets`, `docs`, `tests` and
  folders you press *Keep* on are structure and are never named junk. The rest
  get a **Review N folders** card: keep, remove to the Recycle Bin as one
  undoable action, or leave for now. Nothing is ever removed on its own.
- **Structure learning.** ArrangeIt reads the shape you actually build
  (`Clients/Acme/Contracts` → *Client → Role*), writes it down with a confidence
  and a sample count, and only *offers* it above your threshold (70 % by
  default). Preview shows every folder it would create and every folder it would
  skip — and a learned shape writes **inside** `Organised/`, never as a rival
  root.
- **Earned folders.** A folder is created because a file lands in it or below it,
  never because a template had a tidy idea. The preview says **“Will create: 8”**
  and **“Skipped (empty): 1”**, and **Settings → The house** lists folders you
  want anyway.
- **Insights that do something.** Every card now carries an id, a severity, the
  files and folders it is about, and **buttons that open a tool with a preview** —
  never a mutation. New cards: empty folders, scattered projects, naming
  inconsistencies (dates written three ways, two separators), protected folders
  worth a re-check, and a learned structure ready to use. Each type can be turned
  off; any card can be snoozed for two weeks.
- **One settings record.** `arrangeit.settings` (versioned) holds protection,
  learning, templates, insight thresholds, empty-folder rules and forced folders.
  Export everything to JSON, import it on another machine — habits included —
  or forget what was learned without losing your protections.

Every one of them is a **suggestion with a reason**, and every one of them is
undone the same way: Ctrl+Z.

## What's new in 2.4.0 — one folder, however many you had

Folder grouping answered *"these three belong together"*. It never answered the
thing that actually hurts: **a Downloads with 128 folders in it**. Grouping moves
two or three of them, needs the rest to already relate to something, and the pile
stays a pile — you still scroll 128 names to find one file.

So there is now **the house**. One button, one folder, at most six areas:

```
Downloads/
  Organised/                 ← the only folder left at the top
    Media/                   ← the six areas: never more
      Images/                ← a layer only where folders share one
        2022 Photos/
        Camera Roll/
      Footage/
      Sound Effects/
    Design/
    Documents/
      Business/
        Client briefs/
    Projects/
    Software/
    Other/
```

- **Every folder at the top goes in** — the whole pile, not the two that happened
  to share a word. 128 folders become **one folder with six areas**.
- **Nothing is dissolved.** Each folder keeps its name and its contents; it is
  simply moved to the place its name and contents point at (`sfx typo` → *Media /
  Sound Effects*; `invoice-march.pdf`'s folder → *Documents / Business*).
- **A layer has to earn itself.** A leaf folder is only created when two or more
  folders share it, when the folder already *is* that name, or when that folder
  already exists. One folder per layer is a click for nothing.
- **Folders named like an area become the area** — a `Documents` folder is not
  copied into a second `Documents`.
- **The card shows the tree before it moves**, with the count on both sides:
  *25 folders here today → 1*, six areas, five subfolders.
- **It stays folded.** Once the house stands, a file run writes *into* it
  (`02_Images` becomes `Organised/Media/Images`) instead of opening a new pile at
  the top, and new folders that do appear are offered one click back in.
- **Undo is whole.** One Ctrl+Z puts every folder back where it was and removes
  the empty house — including the folders that had been moved into folders the
  same action moved.

## What's new in 2.3.0 — every action is on the record, and every step can be taken back

Undo used to mean "the last run". A rename sweep, a style, a folder grouping, a
duplicate sweep — each one happened, wrote a line to the log, and left you with
nothing to grab. Now there is **one history**, and every line in it has its own
way back.

- **One timeline.** History lists what *happened* and what *was done* together,
  newest first: *Moved 40 files*, *Renamed 52 files*, *Recycled 14 duplicates*,
  *Grouped 9 folders*, *Styled 2023 Photos* — with the scans, dry runs and
  suggestions between them, so the list reads as a diary of the folder.
- **Undo on the row.** Every action carries its own **Undo**, not just the newest
  one. You can take back the third thing you did this morning and leave the rest.
- **Nothing disappears.** An undone action stays in the list, struck through and
  tagged *undone*. You can see what you did and what you took back, in order.
- **Some things can't be undone, and the row says why.** A delete on the real disk
  goes to the Recycle Bin; Windows restores it from there, and ArrangeIt does not
  pretend otherwise — that row is disabled with the reason written under it.
- **Styles step back too.** Undoing a style restores the look the folder had
  before, and an auto-style sweep is **one** action, not eighteen.
- **Ctrl+Z** still undoes the newest action; **Undo last** in the History header
  does the same without the keyboard. Both respect what was already undone.
- **Clear only forgets, never breaks.** Clearing the list drops the diary and the
  actions you already took back; steps you can still undo stay available.

## What's new in 2.2.2 — the panel explains itself, and nothing is deleted behind you

A run used to end in a void: the plan emptied, the panel went quiet, and the
button still said **Move 0 files**. Worse, 2.2 quietly sent every folder the run
had emptied to the Recycle Bin — the folder you arranged *from* disappeared, and
Ctrl+Z could not bring back a directory.

- **The panel leads with what happened.** After a real run the Arrange panel
  opens with *"Moved 40 files into 6 folders"*, an **Undo** button, and a note
  naming the folders that are now empty.
- **Source folders are kept.** Emptying a folder no longer deletes it. If you do
  want them gone, *The house → Remove empties* sends them to the Recycle Bin.
  Shipped **off**, because a folder you made is structure, not clutter.
- **The action bar tells the truth** — "Nothing to move" and "everything is
  filed" instead of `Move 0 files`, and a badge that says *nothing to move*.
- **Undo is whole again.** It puts files back, recreates the folders they came
  from, removes the buckets the run created, and rescans, so the list agrees with
  the disk.
- **Subfolders actually rescans.** It used to re-read the folder with the value
  it had *before* the click, so the switch looked dead until you pressed it twice.
- **The status bar stopped overflowing.** A class name (`mode`) collided with the
  Arrange mode tiles' 9px padding, blowing the 30px bar out to 49px and clipping
  the bottom of the window.
- **Toasts get out of the way** — bottom-right, above the status bar, never over
  the primary button.
- **The browser demo really moves files.** Press Move and the list re-files,
  folders appear, counts change; Undo puts it all back.

## What's new in 2.2.1 — you can see the folders

Two things were wrong with the file panel, and they were the same bug.

It only ever listed **files**. So the moment a folder was arranged — every file
filed into `Audio`, `Images`, `Documents` — the panel had nothing left to draw
and announced *"This folder is empty"* while a dozen folders sat right there.
Turning dry run off and pressing the button made the whole workspace look like
it had been wiped.

- **Folders are rows now**, above the files, with the file count, size and how
  many folders are nested inside. Click one to open it.
- **Breadcrumbs navigate** — every part of the path is a button, `…` jumps to
  the top of the drive, and the toolbar has a dedicated *Choose a folder* button
  instead of overloading the path (Ctrl+O still works).
- **Up one folder** sits at the head of the list.
- **An honest empty state.** "Empty" now means no files *and* no subfolders;
  otherwise the panel says *"7 folders · no loose files here — open one below"*.
- **Subfolders** is unchanged in behaviour but says what it does: it also *reads*
  the files inside those folders. The browser demo starts with it on, since the
  demo's files live in folders; the desktop app still scans flat first so a huge
  Downloads opens instantly.

## What's new in 2.2.0 — group folders, don't scatter them

2.1 could file folders into buckets, and that was the problem: a library like `SFX/{typo,fx,booms}`
was pulled apart into generic `Audio`, the thing the folders had in common disappeared, and what was
left looked like the big folder had exploded into empty husks.

**Nothing collects the wrong way round any more.**

- **Respect folders (on by default).** Files inside a folder that already holds subfolders stay with
  it. A collection is a decision you already made; arranging works on the loose files and leaves the
  collection whole. Turn the switch off to organise *inside* it.
- **Emptied husks go to the Recycle Bin.** A folder that this run emptied does not linger next to the
  bucket its files moved to — only truly empty directories, and always recoverable.

**And folders are grouped under one name you can read.** Four strategies, in the *Folders* card:

| strategy | container | example |
| --- | --- | --- |
| **Similar** | the name they share | `sfx booms` + `sfx fx` + `sfx typo` → **SFX/** |
| **Purpose** | what they are for | `foley` + `whooshes` + `ambience` → **Sound Effects/** |
| **Kind** | the files inside | `Renders` + `Captures` → **Videos/** |
| **Year** | when the contents are from | `2019 trip` + `old invoices` → **2019/** |

The panel shows the container, how many folders join it, and whether it is **new** or **existing** —
and an existing container keeps its own spelling (`sfx` stays `sfx`). A single folder is only given a
layer when a container already exists; otherwise it stays put with the reason printed
(*alone in "Videos" — a layer for one folder is clutter*).

## What's new in 2.1.0 — organise the folders too

2.0.0 fixed the files. The folder they live in was still sitting wherever it landed, so a
`Downloads` that had collected `2024 Photos`, `Renders`, `Screen recordings` and `Old renders`
was the same crowd one level up. **Folders can now be arranged as well.**

- **By content** — a folder joins the container it belongs in: `Renders` and `Screen recordings`
  go to `Videos/`, `2023 Photos` joins `Camera Roll/`. The dominant category is read from the
  files *inside* (60 % threshold), so a folder called `Blue folder` full of `.mov` still becomes
  video work.
- **By year** — the same idea for time: folders are grouped under the year their contents belong
  to (`2019/Trip north`), taken from the files, not from the name alone.
- **It reuses containers that already exist, whatever they are called.** If the images folder is
  `Camera Roll`, photos go there — not into a fresh `Images` beside it.
- **It refuses to build clutter.** A folder only gets a layer when a container already exists or
  when at least two folders would join the same one; everything else is listed with the reason it
  stays (`alone in "Videos" — a layer for one folder is clutter`, `too mixed to name`,
  `receives files from this plan`).
- **It never fights the file plan.** Folders the arrange plan writes into are off limits, and
  `.git`, `node_modules`, Windows and friends are invisible here exactly as they are for files.
- **Ctrl+Z moves them back.** Folder moves use the same undo record as file moves; Rust renames the
  directory back (`move_folders`).

**Folder names are read more strictly, too.** `02_Photos` and `Source Code` are containers;
`2024 Photos`, `Summer Campaign` and `Client Work` are groups, not containers — which stops fresh
images being filed into a year bucket just because the word "photos" is in the name.

## What's new in 2.0.0 — one house, not a new folder every time

The old behaviour was the obvious one and the wrong one: work out a folder per file, create it,
move. Run it twice and `Code` became `Code`, `03_Code`, `Code (2)` — three folders, one idea,
and a mess that grew every time you pressed the button. The plan is now **reconciled with the
disk before anything moves**.

**It files into the folders you already have.** Every folder the plan wants is matched against
what is already there — ignoring `01_` prefixes, plurals and synonyms, and by *meaning*:
`Codes`, `src`, `Source` and `Projects` all mean code; `Pictures`, `Photos` and `Camera Roll` all
mean images. An existing folder wins, prefix and all, so a second run creates **nothing**. Run it
ten times and the result is the same tree, not ten of them.

**Duplicate folders are consolidated.** When two siblings mean the same thing (`Code`, `Codes`,
`Code_New`), one is kept, every planned file is pointed at it, and the emptied leftovers go to the
**Recycle Bin** — the "crowded folders" half of the problem, and recoverable.

**Windows is never touched.** Boot files, registry hives, page files, `desktop.ini`, `*.sys`,
`*.efi`, `~$` Office locks, half-downloaded files, and everything inside `.git`, `node_modules`,
`__pycache__`, `.venv`, `Windows`, `$RECYCLE.BIN` stays exactly where it is — in the planner *and*
in the scanner, which no longer walks into those directories at all.

**Nested folders are organised too.** Turn on **Subfolders** in the file list and files from any
depth are arranged into the same top-level tree, with their real relative paths understood.

**Nothing sensible is called "Other" any more.** A 12-category taxonomy (~500 extensions) names
what a file actually is — `.mov` is a video, `.psd` and `.ai` are design, `.ttf` is a font,
`.blend`/`.dwg` are 3D & CAD, `.sqlite`/`.parquet` are data, `.msi` is an installer, `.srt` follows
its video. Type mode uses those categories, and a persona structure that has no role for a file
falls back to the real one instead of dumping it in `Other`.

**A scan percentage that is not a lie.** The scanner reports what it is doing — indexing, reading,
hashing — with a running count, and a percentage only once it knows the total. The rail under the
top bar shows `Indexing · 3 421 found`, then `Reading · 62 % · 4 210 / 6 800`.

**Your call, every time.** The *House* panel in Arrange lists what will be reused, what will merge,
what is genuinely new, and how many system files are being left alone — with **Reuse**, **Merge**
and **Protect** switches.

## What's new in 1.9.0 — the icon Windows actually draws, and memory

**The old logo on the taskbar is fixed at the source.** Two separate causes, both closed:

- **The executable could keep the previous artwork.** The icon is compiled into the Windows
  resource by `tauri-build`, and Cargo only re-ran that step when it felt like it — so a cached
  `target/` (CI, or any local rebuild after a rebrand) produced a fresh 1.8.0 installer that still
  carried the old monogram inside the `.exe`. `src-tauri/build.rs` now tracks `icons/icon.ico`,
  `icons/icon.png` and `tauri.conf.json`, and the CI build **fails** if the executable's icon is
  not the new deep-blue mark.
- **Explorer kept serving the cached icon.** The installer hooks (`src-tauri/nsis/hooks.nsh`) run
  `SHChangeNotify` for the install directory and the associations, then `ie4uinit.exe -show`, so
  the desktop shortcut, Start-menu entry and taskbar pick up the new mark on install. Already
  pinned? Unpin and re-pin once, or press <kbd>Ctrl</kbd>+<kbd>K</kbd> → **Refresh Windows icons**.

**Right-click any folder → "Arrange with ArrangeIt".** The installer registers a context-menu
entry for folders and for the folder background; ArrangeIt now reads the folder from its own
command line and opens straight into it.

**It learns where you put things.** Rules get a folder 80 % right and 100 % wrong about taste, so
the planner now remembers the destinations you actually choose. Two moves in the same direction
make a habit; a habit is only ever applied to a folder the chosen structure already has, so it can
never invent a destination. The Smart panel lists how many files followed a habit — with a
**Forget** button. Nothing leaves the machine; the whole store is a few hundred bytes of
`localStorage`.

**Folders follow the day the file was made, not the day it was copied.** Camera and screenshot
names carry the real date (`IMG_20240512_113000`, `Screenshot 2024-05-12 at 10.22.31`,
`scan 2023.11.02 001`), while the modified stamp is usually the copy-to-disk date. Dated structures
and photo sessions now prefer the name, and fall back to the stamp when the name has no date.

## What's new in 1.8.0 — the new mark, everywhere

The **stacked-chevron mark** replaces the old `A` monogram: three chevrons rising into a peak,
a cyan-to-royal-blue gradient, and a white counter in the middle that reads as an `A` and as a
folder being tidied at the same time.

- **One artwork, every surface.** The taskbar, Start menu, window, installer, README, browser tab
  and the in-app header all render the same master. `public/brand/icon.png` is the header mark,
  `src-tauri/icons/*` the shell icons, `docs/brand/lockup-*.png` the mark + wordmark.
- **The wordmark is re-set from the designer's own letterforms.** The sheet spelled *ARRENGEIT*
  (an `E` where the `A` belongs); `scripts/make-icon.mjs` now re-orders the designer's glyphs to
  **ARRANGEIT** without redrawing a single stroke — so the mark and the letters stay in one voice.
- **Light and dark lockups.** The README picks one with `<picture>`/`prefers-color-scheme`, and the
  About dialog shows the dark lockup above the version badges.
- **Small sizes stay legible.** The chevrons get a larger share of the tile at 48 px and below, and
  the `.ico` keeps 32-bit **DIB** entries at 16/24/32/48/64/128 with PNG only at 256 — which is
  what Explorer actually honours.
- **Generated, never hand-edited:** `npm run brand` rebuilds every asset — 16 PNG sizes, the
  `.ico`, the `.icns`, the lockups, the favicon — from `docs/brand/source/`.

## What's new in 1.7.0 — the program and its parts move together

**Files that only work together now stay together.** Sorting by type used to break builds:
the `.exe` went to one folder, its `.dll` to another and its `.obj` to a third — and the program
stopped running. ArrangeIt reads the *names*, not just the extensions, to find each program's
set and gives the whole set one destination, anchored on the file you actually launch.

| What it recognises | What it does |
| --- | --- |
| `tool.exe` + `tool.dll` + `tool.pdb` + `tool.obj` + `tool.ilk` + `tool.lib` | one `Programs & Builds` folder |
| `.NET` satellites — `app.deps.json`, `app.runtimeconfig.json`, `app.dll.config` | follow `app.exe` |
| loose runtime files — `SDL2.dll`, `data.pak`, `assets.bundle`, `game.resources` | join the program they serve (when there is exactly one) |
| `tool.py` + `tool.pyc` | the generated file stays with its source |
| photo `.xmp` / `.aae`, Unity `.meta`, Reaper `.reapeaks`, Ableton `.asd` | sidecars follow their file |
| `backup.zip` + `.z01` + `.z02`, `data.part1.rar` + `.part2.rar` | split archives travel as one |
| `.exe`/`.obj` whose name matches a source file in the folder | enough proof to call the folder *code* |

Nothing moves silently: the panel lists every pinned set as **Kept together** with the reason
("runs with tool.exe") and its destination, and a new **Keep programs together** switch turns the
behaviour off if you want a plain type sort. The same pinning applies to Persona structures, so
even a dated or per-project layout never separates a program from its parts.

Developers also get the folders a repository really uses — `Programs & Builds`, `Packages`,
`Logs` — and a folder of `.c`/`.cpp`/`.py`/`.cs` files is detected as code even when the only
signature is its own compiled output.

## What's new in 1.6.0 — Smart arrange, and structures that match real practice

**Smart arrange.** A new mode that reads the folder instead of asking you to describe it.
It weighs *signature* formats (`.aep`, `.prproj`, `.als`, `.CR3`) far above generic ones
(`.jpg`, `.pdf`), reads names for deliverables ("final", "approved"), screenshots and
installers, finds project folders from shared name stems, notices multi-year spans, and — when
a folder really holds two or three disciplines — splits it into `Design/`, `Video/`, `Audio/`…
with each discipline's own role folders. Fields it does not model (legal, medical, teaching…)
fall back to meaning-based folders: *Contracts & Invoices · Final & Approved · Working Files ·
Documents · media · archives*. Everything is explained: detected disciplines with shares, a
confidence meter, reasons per folder and a tree of the result.

**Persona structures rebuilt from practice**, not invented:

| Field | What it produces |
| --- | --- |
| Music producer | `Sessions · Stems · Bounces & Mixes · References · Samples & Loops · Audio Recordings · MIDI · Presets · Docs & Lyrics` — the studio layout, not a bare "Stems" dump |
| Video editor | `Footage · Audio · Project Files · Graphics · Proxies · LUTs · Exports · Documents` |
| Photographer | `2026/2026-05-15_Client/{RAW · Selects · Edited · JPEG · Exports · Documents}` — date-first, the way shoots are filed |
| Graphic designer | `Brief & Contracts · Research & References · Working Files · Exports · Assets · Fonts · Documents` |
| Motion / 3D | `Project Files · Renders · Assets · Footage · Audio · Scripts · Fonts · References`; 3D adds Scenes, Rigs, Models, Textures, Cache |
| Developer | conventional repository layout: `Tests · Docs · Config · Scripts · Assets · Source · Build` |
| Student | `Lectures · Assignments · Notes · Readings · Exams · Slides · Admin` |
| Office / marketing / social / CAD | contracts & invoices, campaigns & creative, reels & captions, CAD & sheets & regs |

14 professions × 4 templates = **56 structures**, plus per-project variants that give every
project the full skeleton. Numbers are applied **at plan time**, so a plan never ships `02_` and
`05_` with nothing between them — and only folders that actually receive files are created.

**Fixed: "Hide desktop.ini" did not hide it.** Scans no longer list `desktop.ini`, `Thumbs.db`,
`.DS_Store` or `~$` lock files; the hide step now sets *and verifies* hidden+system, retries
once, and `[ViewState]` was removed from the generated file so Explorer stops rewriting it and
dropping those flags. Turning the switch off makes it visible again, and the switch now acts
immediately on folders that already have an icon.

## What's new in 1.5.0 — arrange like a professional

**52 folder structures across 13 professions.** A graphic designer wants *Design Files · Exports ·
Fonts · Assets*; a video editor wants *Footage · Audio · Project Files · Graphics · LUTs*; a student
wants *Lectures · Assignments · Notes · Papers · Slides · Exam Prep*. Each profession ships four
shapes — **by role**, **role + year**, **project first**, and **project, then role** — so the same
profession can organise two different folders two different ways. ArrangeIt **detects** the likely
profession from the extension mix (showing a confidence figure and a one-click *Use …*), marks the
variant it recommends for the files actually present, and always allows a manual pick.

**No more empty folders.** A file already sitting in its planned folder no longer produces a move,
and the Rust executor only creates directories it is about to write into — anything a failed move
leaves behind is pruned. Nested `Project/Role` targets are supported (each segment sanitised).

**Folders rename like files.** The rename tab gained a *Files / Folders* switch: the same pattern
tokens, find/replace and case rules, the same two-phase temp-staging commit, the same Ctrl+Z undo.

**Glass with a body.** Panels are no longer a transparent rectangle — they layer a fine grain, a lit
top edge and a tinted fill under a `backdrop-filter` blur, so the aurora behind is implied rather
than seen. Fast mode drops the blur, not the texture.

**Insights that do something.** Every insight now carries the ids of the files it is about, so
*Show N files* selects and highlights them in the list — and a new *largest file* insight jumps
straight to the heaviest file in the folder instead of just naming it.

**Duplicate review, side by side.** Click any copy in a group (thumbnail strip or row) and it opens
in the right-hand preview pane — image, audio with waveform, video or text. Matching got smarter:
a video *same cut* matcher (equal duration ±2 s and the same frame size), a size-band boost for
re-saved assets, and a guard against pairing a 200 KB file with a 40 MB one on name alone.

**Smart audition — off by default.** The *Audition* chip under the file list turns on instant
preview, audio autoplay, and ↑/↓ navigation that auditions each file as you walk the list. Built for
sorting hundreds of sounds without opening an external player.

**Smaller things:** category chips share one height and baseline with a scroll fade; an About dialog
(header mark or status-bar version) with shortcuts, the privacy line and *Developed by Qmer*;
palette commands for *Arrange by profession*, *Batch rename folders* and *Smart audition*.

## What's new in 1.4.1 — a real identity

The first icon was a folder with an arrow: accurate, and completely forgettable — the same
silhouette as every other file utility. It is replaced by a **single geometric `A` monogram**:
warm white on a frosted violet tile, one light sweep, a diagonal sheen, nothing else.

- One letter survives 16 px better than any pictogram, so the taskbar, Start menu, installer
  and window title all carry the same recognisable mark.
- Generated, never hand-edited: `scripts/make-icon.mjs` renders the vector master into a
  hand-built `.ico` — 32-bit **DIB at 16/24/32/48/64/128** and **PNG only at 256** (Windows
  ignores PNG entries below 256) — plus every Store logo size, with a heavier stroke variant for
  the smallest sizes. `npm run icons` rebuilds everything in about six seconds.
- The in-app header (`BrandMark.tsx`) draws the same geometry as live SVG.

## What's new in 1.4.0

- **The stuck "working" spinner is gone.** `busy` was a single shared boolean written by eight
  async jobs, so an overlapping scan could leave it true forever. It is now a **task registry**:
  every job registers `{label, startedAt, cancellable}`, the status bar lists what is actually
  running with elapsed seconds, long jobs can be cancelled, and a **run token** means a stale
  scan can never apply its results over a newer one. Scans default to *this folder only*.
- **New app icon** — a geometric `A` monogram on a frosted tile (see 1.4.1 above for the final
  design). Vector master (`scripts/make-icon.mjs`) → exact multi-size `.ico`
  (DIB 16/24/32/48/64/128 + PNG 256), plus every Windows Store logo size.
- **Advanced duplicate finder** — stat strip (groups · extra copies · reclaimable · biggest),
  size / cross-folder / media filters, keeper strategies (best quality, newest, oldest, largest,
  shortest path), thumbnail compare strip with the keeper ringed green, per-group confidence,
  ignore list, *keep one per folder*, and CSV export of the full report.
- **Batched, cancellable hashing** — the pixel pass runs 24 images at a time with live progress;
  images over 48 MB or 80 MP are skipped before decoding.
- **Fast mode** — drops the aurora animation and blur radius for low-power GPUs; auto-enabled on
  4-core machines, toggleable in the appearance menu and remembered.

## What's new in 1.3.0 — the "Frost" interface

- **Glassmorphism done properly** — every panel is a frosted layer
  (`backdrop-filter: blur(26px) saturate(160%)`) with a hairline top-light, a 20 px corner
  radius and a layered shadow. Behind them sits a slow-drifting **aurora mesh** (three blurred
  colour fields, 34–52 s loops) plus an SVG **film-grain** overlay so big gradients never band.
- **Floating dock + detached top bar** — the six workspaces live in a glass pill; the active tab
  gets a gradient wash, an accent ring and a soft glow.
- **Interaction depth** — file rows sweep an accent gradient with an inset left edge, insight
  cards lift and catch a spotlight, primary buttons carry an inner highlight and a coloured bloom.
- **Command palette** — 40 px blur, bloom behind the sheet, accent-tinted hover row.
- **Four glass themes** — Dusk, Midnight, Amber and the light **Paper** (frosted white, no glow)
  so the same layout stays crisp in daylight.
- **Respects your settings** — `prefers-reduced-motion` stops the aurora and every transition;
  `prefers-contrast: more` removes translucency and thickens borders.

## What's new in 1.2.0

- **Folder Intelligence** — the *Insights* tab turns the folder into a to-do list: duplicate
  groups, screenshot piles, oversized media, stale downloads, installers, junk drawers,
  near-identical names and folders with no look yet. Each card turns into an arrange plan you
  review before a single file moves.
- **Visually similar detection** — a perceptual dHash (9×8 luma, Hamming distance) catches the
  same photo re-saved, resized or renamed, which byte hashing alone never will.
- **Any folder can be styled** — 25 hand-drawn icon glyphs, 16 presets and 20 colours, and the
  folder does not have to live inside the scanned directory: pick it from the folder picker.
  *Auto-style* gives every plain folder a look based on what is actually inside it.
- **Command palette** — `Ctrl+K`, then type: tabs, themes, folder actions, arrange, dedupe, undo.
- **Faster everywhere** — scanning is metadata-only (no file is opened), the file list is
  virtualised (smooth at 20 000+ files), and hashing/pixel reading only runs on demand. Every
  Rust loop is rayon-parallel.

## Features

| Feature | What it does |
| --- | --- |
| **Auto-arrange** | Buckets files by **date** (year/month/day), **type**, **size** range, **name** (A–F…), **extension**, or **similarity** (fuzzy name clustering). Move or copy, with dry-run by default and an undo record per run. |
| **Compare** | Two folders side by side: folder verdicts by **content** (mirror · same content moved · holds more/less), file verdicts with evidence (*identical*, *same content different bytes*, *probable copy* with reasons, **name clashes** where both sides hold different files), and **keep left / keep right** as one previewed, undoable plan. Clashes are never in the plan. |
| **Duplicate finder** | SHA-256 byte-identical groups, plus near-duplicates: audio matched on duration, images on pixel dimensions, **perceptual dHash for visually similar pictures**, and fuzzy name matching. Stat strip + size/cross-folder/media filters. Keeper strategies (best quality · newest · oldest · largest · shortest path), thumbnail compare with the keeper ringed green, ignore list, *one per folder*, CSV report, Recycle Bin + undo. |
| **Batch rename** | Token patterns (`{name} {ext} {counter} {date} {kind} {size} {folder}`), find/replace, case modes, sequence padding, live conflict detection, two-phase commit so `a ↔ b` swaps are safe. |
| **Folder styles** | 25 glyphs × 20 colours × 16 presets, for **any** directory (not just subfolders of the scan root). Generates a real 16/32/48/256 px `.ico`, writes a quoted `IconResource` `desktop.ini`, applies `attrib +r/+s/+h`, flushes the shell cache with `ie4uinit -show`. Re-applying clears old attributes first, and **Remove style** restores the default look. *Auto-style* picks a look from the dominant file type. |
| **Folder intelligence** | `buildInsights()` — duplicates, screenshots, large files, stale downloads, installers, junk drawers, similar names, unstyled folders, **empty folders, scattered projects, naming inconsistencies, protected-folder review and learned-structure offers** — each with a reason, a severity and buttons that open a reviewed plan. |
| **Protection** | Your own *never touch* folders, inherited into subfolders, honoured by every planner and reported in the plan with the reason you typed. |
| **Learning** | Frequency-based habits and structure templates (`year → client → role`), offered above a confidence threshold you set, previewed with the folders they would create, never applied automatically. |
| **Settings** | One versioned `arrangeit.settings` record: protection, learning, insight types and thresholds, empty-folder rules, forced folders, plus export/import of everything learned. |
| **Preview** | Real previews via Tauri's asset protocol: image thumbnails, inline video playback, audio playback with a waveform decoded from the actual file, plus text previews, metadata and the planned destination. |
| **Themes** | Dusk, Midnight, Amber and Paper, persisted per machine. Every theme is a glass recipe: translucent surfaces, aurora mesh, film grain. |
| **Command palette** | `Ctrl+K` — every action, tab, theme and folder in one fuzzy search. |
| **Undo & export** | Every run records a reversible op; undo moves files back on disk. History persists across restarts and is re-checked against the disk before an undo is offered. Arrange and rename plans export to CSV. |
| **Durability** | A journal is written before a run touches the disk and closed after it, so an interrupted run is reported at the next start instead of being forgotten. Long paths (past `MAX_PATH`) work through scan, move, rename, prune and style. Recent folders are remembered; an exclude list keeps a folder out of every plan while its files stay visible. |

## Quick start (from source)

```bash
git clone https://github.com/mubareksam/Arrangeit.git
cd Arrangeit
npm install
npm run dev          # browser demo — full UI, simulated filesystem
```

Desktop app (needs Rust 1.77+ and `cargo install tauri-cli@^2`):

```bash
cargo tauri dev
npm run icons        # regenerate every icon from the vector master
cargo tauri build    # → src-tauri/target/release/bundle/nsis/ArrangeIt_2.5.0_x64-setup.exe
```

## How it works

The app is split into a **pure planner** and a **thin executor**:

```
src/lib/organizer/
├── types.ts      # AppFile, ArrangeRule, DuplicateGroup, FolderStyle…
├── engine.ts     # arrangePreview, findDuplicates, applyRename, buildDesktopIni — no I/O
├── house.ts      # the one-root house: 128 folders → Organised/ with six areas
├── protections.ts# the user's own "never touch this", inherited or shallow
├── projects.ts   # related-file clusters, five weighted signals, two required
├── empty.ts      # empty folders: structural / scaffold / kept / junk
├── templates.ts  # structure learning and template application
├── settings.ts   # the single versioned arrangeit.settings record
├── mockData.ts   # 81 deliberately messy demo files
└── bridge.ts     # invoke() to Rust, or an in-browser simulation

src-tauri/src/
├── model.rs      # AppFile / UndoRecord / FolderStyle (camelCase on the wire)
└── commands/     # scan, arrange, duplicates, rename, style
```

Every UI action builds a **plan** first (`arrangePreview(...)` → `ArrangeItem[]`). The Rust side only executes plans, and refuses to write unless `dryRun` is `false`. That is why the preview is trustworthy and why dry-run costs nothing.

Rust commands exposed to the frontend:

| Command | Purpose |
| --- | --- |
| `scan_folder(path, recursive, hash)` | walkdir + rayon, metadata only by default (paths, size, mtime) — nothing is opened |
| `inspect_file(path)` | dimensions / duration / bitrate / text preview for the one file in the preview pane |
| `compute_hashes(paths)` | SHA-256 on demand, 128 KB buffers, 512 MB cap |
| `image_signatures(paths)` | 9×8 perceptual dHash for the visually-similar pass |
| `execute_arrange(items, action, dryRun, root)` | move/copy per plan, `name (2).ext` collision handling, returns undo record |
| `delete_duplicates(paths, toRecycleBin)` | Recycle Bin deletes, bytes reclaimed |
| `rename_files(pairs, dryRun)` | two-phase temp-then-final rename |
| `apply_folder_style(style, root, dryRun)` | generates `.ico`, writes `desktop.ini`, sets attributes, refreshes cache |
| `reset_folder_style(root, folder, path?)` | removes `desktop.ini`, clears the read-only flag, flushes cache |
| `list_folders(path)` | immediate sub-folders, including empty ones |
| `revert_files(ops)` | moves recorded paths back (undo) |
| `refresh_shell()` | `ie4uinit -show` |
| `write_text_file(path, contents)` | saves exported CSV/JSON plans |
| `reveal_in_explorer(path)` | opens Explorer with the file selected |

## Keyboard

| Key | Action |
| --- | --- |
| `Ctrl/⌘ + K` | Command palette |
| `F5` | Rescan (cancellable) |
| `1`–`6` | Arrange · Duplicates · Rename · Styles · Insights · History |
| `Ctrl/⌘ + O` | Choose a folder |
| `F5` | Rescan the current folder |
| `Ctrl/⌘ + Z` | Undo the last recorded action |
| `Enter` | Run the arrange plan (Arrange tab) |
| `/` | Focus the file search |
| `Ctrl/⌘ + click` | Multi-select files |

Dialogs trap Tab and Shift+Tab, close on `Escape`, and return focus to where it was. Toasts are announced to screen readers.

## Notes on previews and styles

- Previews use the **asset protocol**, enabled in `tauri.conf.json` with a permissive scope.
  In the browser demo you only get placeholders — real files need the desktop build.
- Windows caches folder icons aggressively. If a new icon does not appear, press **F5** in
  Explorer or hit **Refresh Explorer** in the Styles tab.
- The interface is pure CSS glass: `backdrop-filter` plus an animated aurora layer. No images,
  no runtime dependency, and it degrades to solid surfaces on machines without backdrop-filter.
- If the UI feels heavy on a low-power GPU, turn on **Fast mode** (appearance menu). It removes the
  aurora animation and shrinks the blur radius; the layout is unchanged.
- Icons are generated, never hand-edited: `npm run icons` rewrites `src-tauri/icons/*` from the SVG
  in `scripts/make-icon.mjs` (≈6 s; the master is rasterised once and reused for every size).

## Status

The frontend is complete and builds with `npm run build`; 72 Vitest tests cover the planners, the comparison engine and durability, and the Rust side has unit tests for path safety and long paths. The native layer implements all fifteen commands; compiling requires a Rust toolchain, which is why CI-friendly `npm` builds never touch `src-tauri`. Installers are produced by GitHub Actions on `windows-latest` and published to Releases.

See [`CREATION_GUIDE.md`](./CREATION_GUIDE.md) to rebuild this project from scratch, and [`CREATE_REPO.md`](./CREATE_REPO.md) to publish it.

## License

MIT © mubareksam
