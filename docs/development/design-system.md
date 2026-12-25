# Admin panel design system

Reference for tokens and components. Tokens live in `packages/ui/src/theme.css`. The website has the same black and the same green, and a direction
of its own, in `apps/website/src/theme.css` and `apps/website/DESIGN.md`. The boxes that the extension puts on web pages repeat the colours in
`packages/assistant/src/shared/layer.ts`: change these three together, and with them the green that is written out in `apps/extension/src/content/answer.ts` (the dot of a waiting answer). The Windows application has values of its own, without green, in
`apps/desktop/src/theme.css` (the window), `apps/desktop/src/overlay/overlay.css` (the bar) and `apps/desktop/src/capture-layer.ts` (the layer for choosing an area): see [Colour](#colour).

## Logo

`packages/ui/brand/logo.svg` is the source, and `logo-small.svg` the version for 24 pixels and less, with fewer and thicker parts. After a change,
`node packages/ui/brand/icons.mjs` writes every icon of the panel, the website, the extension and the Windows app. Never edit those files. The logo keeps its own blue and grey
on every ground; nothing else takes its colours.

## Direction

- **Product:** the console of one administrator in India who runs an AI service on ₹500 a month. It answers:
  is it working, what does it cost, who uses it, can I stop it?
- **Personality:** exact, calm, candid. Not playful, not corporate, not "AI magic".
- **Concept:** a prepaid balance. The first thing on screen is what is left and until when, drawn as a rail
  that compares money used with the part of the month already gone.
- **The one bold thing:** the budget rail and its sentence. Everything else stays quiet. The sign-in page
  asks its three questions in the same green.
- **Considered and rejected:** a grid of equal figure cards (any product could have it), a red or orange
  accent (would compete with warnings), any purple.

## Colour

**Black ground, green buttons**: the owner's decision of 24 December 2026, at first for every part of Party; since the next day the Windows application is the exception below. Dark is what a new account starts with; light and
"as the system" can be chosen. Greys are neutral, without a tint. Green means "act here" or "money spent". Red and amber are only used for state,
always with an icon and words. "Working" is green too, so it is never said by its colour alone.

**The Windows application is black, white and grey**, with no green at all, since 25 December 2026: the owner wants the green only on the
website. Its own values stand in `apps/desktop/src/theme.css` (the window) and `apps/desktop/src/overlay/overlay.css` (the bar) under the
same token names, so the shared parts follow without a change: what can be pressed is ink on the sheet, black on white in the light theme
and white on black in the dark one; `success` is ink too, and the words and icons still say the state. Red and amber keep their meaning.
The extension and the admin panel keep the green of this table.

| Token | Light | Dark | Use |
|---|---|---|---|
| `frame` | `#e9e9e8` | `#121212` | Navigation and the area around the work sheet |
| `sheet` | `#ffffff` | `#000000` | Page ground, dialogs, controls |
| `sunken` | `#f3f3f2` | `#1c1c1c` | Hover, notes, empty tracks |
| `ink` / `muted` | `#1c1c1b` / `#5c5c5a` | `#f2f2f2` / `#b0b0b0` | Text |
| `rule` / `control` | `#dcdcda` / `#858583` | `#2e2e2e` / `#7f7f7f` | Dividers / control outlines (3:1 or better) |
| `signal` / `signal-ink` | `#4fcf80` / `#04140b` | the same | Primary button, spent money. Not as text on a light ground |
| `board` / `board-ink` | `#000000` / `#4fcf80` | the same | The large questions beside the sign-in form, and the first page of the app |
| `success` `warning` `danger` | `#1b6e3c` `#8f4a00` `#b3261e` | `#5fd68c` `#f2a45c` `#ff9186` | State, as text or icon |
| `warning-fill` | `#d96f00` | `#f2a45c` | Warning as an area in a meter or chart |

The green on white is below 3:1, so a green fill always carries ink: button text (9.5:1), or the needle of a meter.

## Type

Anek Latin (variable, self-hosted), drawn by Ek Type in Mumbai. It has a native ₹ and figures of equal width.
One family; the display size is set slightly narrow (`font-stretch: 88%`) so an amount and a date fit on a line.

`text-xs` 13, `text-sm` 15 (controls and tables), `text-base` 16, `text-lg` 18 (section titles),
`text-xl` 22, `text-2xl` 28 (page titles), `text-display` 32 to 52. Weights 400, 500, 600.
Sentence case everywhere. No monospace except identifiers people copy.

## Layout

```
frame        sheet (max 1200px, left aligned)
[Overview ]  Overview                         AI requests are on
[Providers]  ₹412.30 left until 1 January
[Keys     ]  [######|.......................today........]
[...      ]  ----------------------------------------------
[account  ]  Requests since 1 December    |  Setup
```

- The current navigation item is a tab of the sheet: same ground, no accent colour.
- Parts of a page are divided by one rule and space, not by cards. Only dialogs and menus are raised.
- Below 1024px navigation moves behind a Menu button. Tables hide secondary columns and repeat them under
  the first cell or in the detail; nothing scrolls sideways at 375px.
- Radii: 6px controls, 12px dialogs. Shadow only on layers that float.

## Behaviour

- One primary (green) button per view. Others are `secondary` or `ghost`.
- Zero is a state: an empty meter shows a dotted track, and a page with no data says what will fill it.
- Unset numbers are empty fields with a unit. A form shows only the fields that apply.
- Never invent a figure. Put uncertainty into words next to the number.
- A button names its action, and the toast repeats it: "Deactivate", then "Deactivated".
- Settings are saved per group, and only the changed values are sent. The save button is disabled until something changes.
- After a save that replaces the form, show the toast after `await mutateAsync`; callbacks of `mutate` are dropped
  when their component is gone.
- What a person or a key has left is said in words first, then drawn as a meter, then with the day it will run out. A forecast is only shown when
  there is a pace to work it out from.
- Charts (`components/bar-chart.tsx`): one measure and one axis, the highest value in words, arrow keys to
  read each bar, and a table with the same numbers.
- Motion: only answers to an action (dialog, menu, expanding row), 150 ms. Removed under reduced motion.

## Components

`packages/ui/src`, which the admin panel imports as `@/components/ui`, the website as `@quickassist/ui` and the extension and the Windows application as `@ui`: Button, Input (`prefix`, `suffix`), PasswordInput, SearchInput, Textarea, Select, Switch, Checkbox,
Combobox, RadioCards, Field, FormError, Dialog, ConfirmDialog, DropdownMenu, DataTable, Pagination, StatusBadge,
Meter, SegmentBar, FactList, PageHeader, Section (`split` for forms and facts), EmptyState, ErrorState, Notice, Skeleton.

`src/lib` of the admin panel: `api` (requests), `session` (sign-in state), `forms` (server errors to fields), `format`
(money, numbers, dates), `use-list-params` (filters in the URL). `forms`, `format` and the working parts of `api` and `session` only pass on `packages/ui/src/lib`, which the website, the extension and the
Windows application use too; `use-list-params` is the admin panel's own.

## Extension panel

The side panel and the toolbar popup use the same tokens and components. The panel is `packages/assistant/src/panel`, shared with the window of the Windows application; the popup is `apps/extension/src/popup`.

- **Product:** a strip 320 to 480px wide beside the page a person is reading. Its job: ask about that page without
  leaving it.
- **Personality:** attentive, brief, exact. Not chatty, not a mascot, not "AI magic".
- **Concept:** notes in the margin. What you take from the page is marked with the highlighter; the question is a
  heading and the answer is the note under it. No bubbles and no avatars, so an answer has the full width.
- **The one bold thing:** the highlighter. Text taken from the page is green while it waits for your question. Once
  sent it becomes a quiet quote. The colour keeps its meaning, "act here".
- **Voice:** an empty conversation asks one question in large type, a different one for each mode ("What are you
  reading?"), as the console's sign-in page does.
- **Colour:** the tokens above. Code adds two inks, `--code-text` and `--code-value`; keywords are bold and comments
  muted. State colours are never used in code.
- **Motion:** 150 ms answers to an action, and the block at the end of an answer that is being written.

```
frame   Why does count stay alive?      [+] [=]    title, new conversation, menu
sheet   Why does count stay alive?                 question: semibold
        Because the inner function...              answer: full width
        Test model              [copy] [again]
frame   [ Ask ][ Text ][ Image ][ Code ]           tabs belong to the field, not to the conversation
sheet   |highlighted text          x|
        [Explain] [Summarize] [Translate]
        [ Ask about this text       [Send] ]
```

- **Tabs sit on the field** because a mode changes how you ask. The conversation above stays the same one.
- **A picture is large until it has been asked about.** Then it shrinks to one line, because the answer needs the room.
- **Attached code keeps its lines.** It is shown as code, not under the highlighter, because its shape carries meaning.
- **A picture of code becomes text the user can correct** before anything is done with it. Recognition is never trusted silently.
- **Considered and rejected:** tabs at the top (they suggest four separate conversations), chat bubbles (they take a
  quarter of a narrow panel), a brand header (Chrome already shows the name above the panel), suggested prompts.
- **Width:** 320px is the design width. Wide code and tables scroll in their own box. Buttons may wrap; tabs do not.
- **Escape** closes a menu or dialog, then a view, then the panel. It leaves the panel open while an answer is being
  written or a question is waiting to be sent.
- **A new mode** is one entry in `panel/modes/registry.ts` and one file that renders `<Composer>`.

## Meeting view

- **Concept:** still notes in the margin. The transcript is the page; a question waits there under the highlighter, and the
  suggestion is the note beside or above it. In that note the question is large until there is a suggestion; then the words to say are.
- **The question stays where it is** while the talk runs on, beside it in a wide window and below it in the panel. A new question
  never pushes away the one on screen. It announces itself with a green button, "New question".
- **The one bold thing:** a solid bar (black in light, white in dark) above every view for as long as Party listens, with the time, Pause and Stop. It uses
  the ink colour, which nothing else fills, so it cannot be taken for part of a page. While paused it is pale and has no running time.
- **Before the start** the form asks one question in large type, "Do the others know?". It is asked every time.
- **Speakers** are "You" and "Others", only when there are two sources. A name is shown when the speaker changes, not on every line.
- **Unfinished words are muted**, and become ink when they are final. Nothing moves or fades.
- **Considered and rejected:** chat bubbles for speakers, a waveform (it says nothing the timer does not), a floating window over
  the meeting (it would cover faces, and look like something that hides).

## References studied

Vercel spend management and Google Cloud spend caps (say plainly what stops at the limit, admit estimates),
OpenRouter limits (money held for running requests is separate from money spent), a review of eleven usage
screens at SaaSFrame (remaining amount plus reset date beats a bare percentage), Primer data tables
(right-align numbers, at most one inline row action). No layouts or assets were taken.
