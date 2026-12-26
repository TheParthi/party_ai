# Phase completion report

State on 26 December 2026, version 0.18.2. Each phase is a Git tag. A summary of the whole product is in the [completion report](COMPLETION_REPORT.md).

| Phase | Status | Checkpoint |
|---|---|---|
| 0. Architecture and foundation | COMPLETED | `phase-0-foundation` |
| 1. Backend foundation | COMPLETED | `phase-1-backend-foundation` |
| 2. Admin panel foundation | COMPLETED | `phase-2-admin-panel-foundation` |
| 3. Provider and API key management | COMPLETED | `phase-3-provider-key-management` |
| 4. AI orchestration | COMPLETED | `phase-4-ai-orchestration` |
| 5. Chrome extension foundation | COMPLETED | `phase-5-chrome-extension-foundation` |
| 6. Text intelligence | COMPLETED | `phase-6-text-intelligence` |
| 7. Image intelligence | COMPLETED | `phase-7-image-intelligence` |
| 8. Coding intelligence | COMPLETED | `phase-8-coding-intelligence` |
| 9. Windows application | COMPLETED | `phase-9-windows-desktop` |
| 10. Shortcuts and quick actions | COMPLETED, except for the checks that need the visible screen, listed below | `phase-10-universal-quick-actions` |
| 11. Image, speech and meetings | COMPLETED, except for real Meet and Teams calls and what needs the visible screen, listed below | `phase-11-speech-meeting-intelligence` |
| 12. Integration, security, performance and release | COMPLETED for a controlled release. Signing, real providers and real meetings are open, listed below | `phase-12-production-readiness` |
| 13. The bar of the Windows application | COMPLETED, except for the checks that need the visible screen, listed below | `phase-13-desktop-bar` |
| 14. Answers at once, and all keys of the bar | COMPLETED, except for the checks that need the visible screen, listed below | `part-2-desktop` |
| 15. The product: website, plans, orders, tracking of keys, new name | COMPLETED for a controlled release. Real money, a real mail server and hosting are open, listed below | `phase-15-product`, `keys-and-colours`, `paying-and-website`, `answer-box`, `black-and-white` |

**One thing to know first:** no automatic test has used Gemini, OpenAI or another paid provider. The owner has had answers from Groq in the extension. The phase 4 criterion "a real configured provider can generate a text response" was met with a real
model on a local server, through the OpenAI-compatible provider. The same is true of pictures in phase 7 and code in phase 8. See [Not verified](#not-verified).

## Checks

The 28 checks of `npm run check` for version 0.18.2, 26 December 2026, in parts: all passed.

| Check | Result |
|---|---|
| Backend unit tests | 379 passed |
| Backend integration tests, on PostgreSQL | 397 passed |
| Admin panel tests | 103 passed |
| Website tests | 180 passed |
| A customer's way through the built website (`npm run test:journey`) | 20 passed for 0.18.0, for 0.18.1 on 25 December at 23:09, and for 0.18.2 on 26 December at 17:04 |
| Paying in the real test window of Razorpay (`npm run test:payment`) | 6 passed on 24 December at 20:03. From 20:34 Razorpay answered to that test key as to one that does not exist, so the finished 0.18.0 was never paid with. With a second pair of test keys: 6 passed for 0.18.1 on 25 December at 23:07. The window of the new account offers other banks at the width of a phone than in the wide window, and the test now takes IDBI in the wide window and SBI at the width of a phone |
| Extension unit and component tests | 232 passed |
| Extension browser tests (`npm run test:browser`), Chromium, Google Chrome 159 and Microsoft Edge 159 | 89 passed in each for 0.13.0; for 0.14.0 text, pictures and meetings again in Chromium: 42 passed; for 0.15.0 text and meetings: 16 passed; for 0.17.0 all nine files in Chromium, with the three display scales: 107 passed; for 0.18.0 the session and plans: 21 passed; for 0.18.1 all ten files in Chromium, with the new one for the box on the page: 113 passed. For 0.18.2 all ten files again, the meeting with a computer voice included: 117 passed. Chrome and Edge themselves not again |
| Windows application, component tests | 61 passed |
| Windows application, native tests in Rust, and lint | 44 passed |
| The built Windows program with the real backend (`npm run test:app`) | 60 passed, 2 left out (see phase 9). For 0.17.0 all of it again: 62 passed, 2 left out. For 0.18.0 the session and the bar: 30 passed. For 0.18.1, with the changed panel and the Windows application in black and white: `1-session`, `2-ask`, `3-capture` and `6-bar`, 41 passed, 2 left out. For 0.18.2 all six files: 62 passed, 2 left out. |
| Installer: install, start, upgrade, uninstall (`test:install`) | 6 passed for 0.13.0, unsigned; not run since: it would replace the program that is installed on the development computer. Phase 9 also with a test certificate |
| Backend lint, format, types (Ruff, mypy) | Passed |
| Admin panel and website: lint, types, production build | Passed. Vite warns that the main bundle is over 500 kB |
| Extension lint, types, production build | Passed |
| API types match the backend | Passed |
| Secret scan of the repository | Nothing found |
| Live provider tests, run separately | Local models: text passed (phase 4), pictures passed (phase 7), code passed (phase 8). Gemini and OpenAI skipped, because there is no key |

## Phase 9: the Windows application

| Criterion | Evidence |
|---|---|
| Launches independently | The installed program starts in 1.7 seconds on Windows 11, without a browser |
| Login, backend, existing conversations | `1-session.mjs`: sign-in, restart, lost connection, revoked session, sign-out |
| Text, image and coding work | `2-ask.mjs`, `3-capture.mjs`, with a scripted provider |
| Settings persist | After a restart and after an upgrade |
| Extension remains functional | All 79 browser tests, after its interface moved to `packages/assistant` |
| Can be packaged | A 3.4 MB installer; signing tested with a certificate made for the test |
| No provider keys exposed | The test searches storage, settings and responses. The program never receives one |

**Left out of the last run**, because the tests now run on a hidden desktop: the pixels of a captured area and pasting. Both passed earlier on the
visible screen (242 ms from confirming to the preview, at 125% scaling). Their code has not changed since.

**Not tested:** Windows 10, more than one monitor, a certificate from an authority, a build with Visual Studio's compiler.

## Phase 10: shortcuts and quick actions

| Criterion | Evidence |
|---|---|
| Global shortcuts work | `4-shortcuts.mjs`: Windows registers them, and its message about one leads to an answer. The panel appears 64 to 74 ms later. The test sends that message itself; **nobody has pressed the keys yet** |
| Browser shortcuts work independently | `2-page.mjs`: the extension alone answers a selected exam question. Chrome lists all 15 commands |
| Configuration persists | After a restart of the program |
| Selection in supported programs | Read from a plain and a rich text box of another program, and from web pages. Others are marked as expected in the [matrix](quick-actions/selection-and-compatibility.md#compatibility) |
| Right kind of question | 36 of 36 samples it was built with; of 20 others 16 right by form and 4 left to the model. No real model has been tried for those |
| Preferred language respected | Backend tests, and a program in the preferred and then in another language |
| Panel, hide and restore | Resizes, keeps in front when pinned, hides, comes back with its content, opens in the main window |
| Clipboard not watched | It is opened only for Paste and for the copy after a shortcut. Tests on a clipboard of their own show that its content comes back |
| Conflicts | Windows' refusal of taken keys is shown, duplicates and reserved keys are refused, common ones get a note |

**Not tested, because it needs the visible screen and the user's keyboard:** pressing the keys for real; that the other program keeps the
keyboard on the visible desktop; the Ctrl+C step in a real program; every program marked "expected".

Found and fixed on the way: Escape pressed at once after Capture could be lost (since phase 9), because the layer was visible before it could react.

## Phase 11: image, speech and meetings

| Criterion | Evidence |
|---|---|
| Capturing an area or a window | `3-capture.mjs`, on a hidden desktop. Its pixels there cannot be checked |
| Questions in pictures | A new action, Answer, that repeats the question and answers in the form it asks for. Tested with the scripted provider only |
| Speech recognition | NVIDIA Parakeet 110M on the server, also inside the container with 371 MB of memory. [Findings about the models](meetings/speech-engine.md#what-was-found-out-about-parakeet) |
| Live text, final text, times, silence, noise, interruption | Backend tests; five live tests with a computer voice; a connection that is cut in the real Windows program |
| A meeting in the browser | `7-meeting.mjs`: the sound of a real tab becomes text, a question and a suggestion. The test page is ours, not Meet or Teams |
| A meeting in the Windows application | `5-meeting.mjs`: the same, with a recording in place of the speaker. A native test opens the real loopback of Windows, without checking its sound |
| Consent and visible activity | Start is refused until the user confirms. Bar, badge, title of the window, tray |
| Not every piece of sound goes to a paid model | The browser test checks that no request leaves before the user asks |
| Speed | [Measurements](meetings/speech-engine.md#measurements) |

**Not tested:** real calls in Google Meet and Teams; a real microphone; real voices and accents; the larger model for 25
languages; the Teams application; a suggestion from Gemini or OpenAI, and so the time to it.

Found and fixed on the way: a second question could replace the one about to be answered; questions asked in a row were skipped when
suggestions come by themselves; sound that arrives a little slowly was cut in the middle of a sentence; clearing a meeting could not be undone; nothing said that no sound arrives.

## Phase 12: integration, security, performance and release

| Criterion | Evidence |
|---|---|
| One backend for everything | Extension, Windows application and meetings use the same account, conversations, routes, keys and budgets: `1-session.mjs`, `2-ask.mjs`, `6-complete.mjs` |
| Providers | Two integrations at that time (Gemini, and everything with the API of OpenAI, local servers included: three adapters). Claude, Grok, Groq and OpenRouter came with the commit after the packages of 0.13.0 (`7887d86`) and are in every version from 0.14.0, seven adapters in all. Fallback, rate limits, quota, wrong keys: `test_answers.py`. No model name or price is in the program |
| Costs | [Limits here and at the provider](release/costs.md) |
| Security | [Audit](security/security-audit.md), with a test that calls every address of the API |
| Privacy | [What goes where](security/privacy.md). New: conversations can be given an end |
| Speed and interruptions | [Performance](release/performance.md), `npm run measure` |
| Environments | [Compatibility](release/compatibility.md). Edge is new |
| Packages | `npm run release`. The server package was unpacked into an empty folder and started by its guide; signing in and listening worked through its proxy; a backup was made and restored. The extension packages were loaded in Chrome and Edge. The installer passed its six tests |

Found and fixed on the way: listening did not work behind the proxy of the containers; a new session could be refused for a moment after
the server's clock was set back; a test took the latest time for the latest record.

## Phase 13: the bar

The Windows application is now used through a small bar with a menu, laid out after pictures of a reference product that the owner chose. No code,
picture or name of that product, or of the open projects looked at for ideas, was used.

| Criterion | Evidence |
|---|---|
| The bar, its menu and cards; the window is exactly as large as what is drawn | `6-bar.mjs`, 23 component tests; pictures of 14 states in dark and light, compared with the reference |
| Capture, send, listen, hide and show by shortcut, each of them changeable | `6-bar.mjs`, `4-shortcuts.mjs`. The program was told of the shortcut as Windows does it; no key was pressed |
| Hiding keeps everything, and an answer goes on | `4-shortcuts.mjs` |
| Listening asks first, shows itself always, and suggests answers | `6-bar.mjs`, with a computer voice |
| Language, kind of question and additional prompt reach the model | `6-bar.mjs`, `test_text_intelligence.py`, `test_images.py` |

**Left out on purpose:** hiding from screen sharing, recording or exam software, and disguising the program. Not there because the backend had
nothing behind them at the time: signing up, product keys and paid plans. Signing up and plans came with 0.16: [plans](plans/plans-and-limits.md).

**Not tested:** real key presses, how the bar looks over real programs on the visible screen, several monitors, a real microphone, Windows 10.

Found and fixed on the way: a new version of WebView2 made the menu fail when a page of it was scrolled; a message covered the menu for eight seconds;
the bar took the light theme of Windows, so it now has a theme of its own, dark at first.

## Phase 14: answers at once, and all keys of the bar

| Criterion | Evidence |
|---|---|
| One press takes the whole screen and asks at once (0.14.1) | `6-bar.mjs` up to the message that a hidden desktop gives no picture; component and native tests |
| Only questions of the others are answered when the computer is listened to; a stumble does not hide one | `test_meeting.py`, `test_speech.py` |
| Letting go of the mouse captures the area and asks at once; the answer is in the card under the bar. A setting turns this off | `6-bar.mjs`, component tests, with a scripted provider |
| Keys move the bar, scroll the answer, go to the earlier and later one, and answer what was just said while listening | `4-shortcuts.mjs`, `6-bar.mjs`, component tests. The program was told of the shortcut as Windows does it; no key was pressed |
| The keys for scrolling and paging belong to other programs again when no answer is open | Native tests |
| Answers with code open in a wide card, whose size is kept apart from that for text | Component tests; pictures in dark and light |

**Left out on purpose**, as in phase 13: hiding from screenshots, recording and screen sharing.

**Not tested:** the same as in phase 13, and real answers of a paid provider in this program.

## Phase 15: the product

What people see is now called Party. Names that are only inside (folders, packages, database, cookies, the identifier of the program) stay, so that nobody
loses a session or a setting.

| Criterion | Evidence |
|---|---|
| Anybody can look at the website, and only somebody with an account can download | `journey.mjs`: every download is refused without signing in, and the server package is never offered |
| Extension and Windows application have separate plans and prices, set by an administrator and shown at once | `journey.mjs`, `test_plans.py` |
| Free use is limited for text, pictures and listening, and an administrator can change it, add to it for one person, lift it, or make everything free | `test_plans.py`, `journey.mjs`, admin panel tests |
| A used-up plan stops before a provider is asked, says why, and leads to the prices | `8-plans.mjs` in the real extension, `6-bar.mjs` in the real Windows program |
| Ordering, paying and starting a plan | `journey.mjs`: an order waits until an administrator confirms the payment |
| Use of every person and every key, with a forecast of when it runs out | `test_tracking.py`, admin panel tests |
| An administrator can set a new password for somebody | `test_admin.py` |
| The website in its container, behind its security rules | Built and opened in a browser on 24 December 2026: no errors |

**Left out:** an application for the Mac, which must be built on one. A payment provider and e-mail were missing at first and came with [0.18.0](#version-0180-paying-and-the-whole-website).

**Not tested:** the website on a public address with TLS; real customers and payments; an iPhone, an iPad or a Mac.

Found and fixed on the way: at the start the hidden large window of the Windows application took the keyboard from the program somebody worked in;
used and remaining minutes were both rounded down and did not add up; the website relied on a font that only another package
had asked for, so its container could not be built.

### Version 0.17.0: keys and colours

| Criterion | Evidence |
|---|---|
| Any key can be chosen, and those that cannot be given say why | Tests of the rules in the extension and in Rust; `4-shortcuts.mjs`: a key of another program is refused by Windows, a change is kept after a restart |
| A chosen key does nothing else on a page | `9-keys.mjs` in the real extension: the page does not get it, also in a frame, held down, and on a page that stops events |
| A chosen key does nothing else in Windows | Windows gives a registered key to Party alone. That the Alt menu stays shut and copying sends no other keys is covered by native tests of the logic only |
| Black and green everywhere, and readable | Every page of the website and admin panel at two widths, the panel of the extension, and every screen of the Windows app in light and dark, measured and looked at. `1-session.mjs` and `6-bar.mjs` now measure the contrast of all visible text |

**Not tested:** chosen keys pressed by hand in other programs on the visible screen.

Found and fixed on the way: large headings were black on black after a new colour had the name of an existing text size; a conversation opened right after its
answer was stopped said that it does not exist, because the server saves it a moment later; two test runs side by side could use the same port;
one test only passed when it ran alone.

### Version 0.18.0: paying and the whole website

| Criterion | Evidence |
|---|---|
| People pay in the window of Razorpay, and the plan runs at once | `payment.mjs`, in the real test window with the owner's test keys: paid, refused by the bank, closed, and paid on a phone whose browser could not report it |
| Nobody gets a plan without paying | `test_payments.py`: made-up reports, the report of another order, a price from the browser, money that was given back. Eight protections were broken on purpose, one at a time, and the tests noticed each |
| Whoever paid gets the plan, also when the browser is closed | `test_payments.py`, `journey.mjs`, `payment.mjs` |
| The secret of Razorpay stays on the server | `test_payments.py`; a search of the repository |
| Terms, privacy, refunds, contact and about say what the program does, with the owner's details and settings | `reading.test.tsx`, `journey.mjs`. The facts in them were compared with the code and with the documentation of Razorpay |
| Receipts, to print or to save | `journey.mjs`, and printed into a file |
| A forgotten password is replaced with a link that works once | `test_password_link.py`; `journey.mjs` with a mail server of the test |
| People delete their account, and what must stay is without a name | `test_leaving.py` looks into every table; `journey.mjs`. Twelve protections of this and the links were broken on purpose, and the tests noticed each |
| Search engines find one address for each page, and stay away from a website without a public address | `search-engines.test.ts`, `app.test.tsx`, and a real build in a browser |
| Every page and state can be read on a computer and on a phone | Pictures of all of them at 1280 and 375 pixels were looked at, and a reviewer who had not written them went through them. The receipt and the pages with rules were also printed |

**Not tested:** paying at Razorpay with the finished 0.18.0, because the test key ended there on the way; 0.18.1 was paid with a day later, through new test keys ([Checks](#checks)); real money and live keys; UPI, which shows only a QR code in the test window; a real mail server (only that the one of Gmail answers, with
encryption); the containers with the new settings, for which this computer had too little free memory.

Found and fixed on the way: the window of Razorpay turned the black page around it white; Razorpay's list of orders fails at times although people can pay, so the admin panel now asks
for something else; a sign-in that had ended took the prices off the page; two pages said that we never see how somebody paid, but Razorpay shows it to us; search engines were told that
every page is the start page; printed headings stood on another page than their text; the secret scan took the name of the next setting for a password; when the test key ended at Razorpay, only the page for
plans said that nobody can pay, so the first page of the admin panel says it now.

### Version 0.18.1: the answer box on the page

| Criterion | Evidence |
|---|---|
| The box begins under the selected text, at its left edge, and leaves the text readable | `anchor.test.ts` for the rule. `2-box.mjs` in the real extension: under a paragraph, in a window that is too low for that, and beside a problem that is as high as the window, where a program gets the room next to it. Looked at on seven public websites in a hidden browser |
| **Make bigger** puts the box in the middle of the window at its largest size, and the same button puts it back | `2-box.mjs` |
| In a dialog of the page the box is in front, and closing it leaves the dialog open | `2-box.mjs` |
| Formulas are drawn as formulas, and a price stays a price | `2-box.mjs`: the four formulas of an answer are MathML, and none of the signs they were written with is left. `math.test.ts`, `markdown.test.ts` |
| In a PDF the box says why a shortcut cannot read the selection, and offers a captured area | `2-box.mjs` with a PDF in Chromium's own viewer: the test calls what Chrome calls for the shortcut, no provider is asked for the message, and the captured area is answered under it. No key is pressed and nothing is selected in the PDF. `shared.test.ts` for the popup and the panel |
| The right-click menu answers text that is selected in a PDF | Expected, not shown by a test: `2-box.mjs` hands the menu's own listener a text of its own. Chrome does not let a test press the menu itself, and nobody tried it by hand |
| The panel keeps its place: its tabs stay where they are before the first question, and nothing moves sideways when a scroll bar appears | Measured by hand in the real panel at three sizes, in a hidden browser |
| Everything else works as before | All ten files of the browser tests in Chromium: 113 passed. The Windows application shares the panel: its 60 component tests and 42 native tests passed. The built Windows program ran with it later that night, with its new colours: 41 passed, 2 left out |

**Not tested:** a page in full screen, which a hidden browser cannot show; LeetCode, HackerRank, Stack Overflow and Google, which turn away a browser that a test controls, so
pages built like them stood in; text selected inside code editors such as Monaco, Ace and CodeMirror, where an attempt failed for other reasons, so it is open whether a shortcut can read
it (the button **Capture part of the page** is the way around); Google Chrome and Edge themselves by a test, though the owner tried the box in their Chrome and said that it works. The built Windows program, the packages and the installer came later that night, see the next section.

Found and fixed on the way: Chrome refused the script of a page once it contained certain characters of the formula library, so these scripts are now written in plain ASCII; taking the page's
styles off the box also took them off its formulas; the dots at the end of a shortened highlight could not be read; a new test took the notation that KaTeX keeps inside a formula, and Chrome does not show, for visible text.

**Reviewed afterwards** by readers who had not written the changes, with each finding checked against the code by a second one. Found and fixed the same night:
the scroll keys of the Windows bar looked for a class that the panel no longer has, and code in its wide card no longer used the card's whole width (both in the black and white version below);
buttons at the edge of an answer and the list of conversations reached 2 pixels outside their column, so the panel could be pushed sideways, and the field changed its height while a stored conversation
was loading (commit `49a87c0`: in the real side panel at 360 and at 600 pixels, in a hidden browser, nothing can be pushed sideways any more after an answer, after a program or in the list; the 89 tests
of the panel passed on the working tree as it was then, one fewer than the commit alone defines, because a change of the extension session to one test file was already in the tree, and one of them only when it ran alone; the session of the Windows application reports `2-ask` and `6-bar` on the built program with it: 22 passed, 1 left out); two tables called
the right-click menu in a PDF tested, and now say what the test does. The packages in `release/0.18.1` were made from that commit.

**Found by that review in the packages of 0.18.1** (commit `49a87c0`) and repaired afterwards in `e7979bc`, which is in the packages of 0.18.2. Six were in the box on the page, three of them also in the bar
for selected text and in the layer for choosing an area, which use the same code, and one was in the popup: when a page closed a dialog of its own while the box was in it, the box went with it and
its request ran on; with several dialogs, or one inside a shadow root, the box could land where it was shown and could not be pressed; the line under an answer that was cut, stopped or broke off
part-way, the reason in red too, was lost when formulas were drawn after it; a formula inside a sentence that was wider than the box was cut off; a page's own rules for popovers could colour the
backdrop that the box has in the top layer; the box without a known place began at the middle of the window instead of standing in the middle; and the main button of the popup could be pressed before it
knew the tab, and did nothing then. The same commit names two more: the script of the box was loaded again for every picture answered on a page, so that two boxes could stay and the keys reached only
the newer one, and the page did not get its keyboard focus back after a drawn capture. The extension session reports for that commit: 223 unit tests, and the browser tests `1-session`, `2-box`, `2-page`,
`4-image`, `5-coding`, `8-plans` and `9-keys` in Chromium on the hidden desktop, 89 passed, with new ones for a dialog that closes and for one box after pictures. `3-text`, `6-complete` and `7-meeting`
were not run with it. Not tried by running: a dialog that the page removes from the document, a modal dialog inside a shadow root, full screen entered while the box is open, and a page's own rule for
`::backdrop`.

**Then in the formulas of the box** (`apps/extension/src/content/formulas.ts`): the same review found seven mistakes, among them a short formula with nested definitions that can freeze the tab, and
formulas that Chrome draws wrong without any error (`\mathbb`, `\boxed`, `\cancel`, several aligned rows). The extension session repaired all seven in `039c9ec` on 26 December, the limit also in the
panel, and reports 231 unit tests and the browser test `2-box`, 8 passed. The Windows application ran with it for 0.18.2, see below.

### Version 0.18.1, later the same night: the Windows application in black and white, opacity down to 20 percent, the whole résumé

The owner's wishes of 25 December, 22:20 to 22:35: nothing green in the Windows application, which should be "completely dark"; the green stays on the website.
The chat should hide further than 80 percent opacity allows. A résumé should be read "nook and corner", and a new one should replace the old.

| Criterion | Evidence |
|---|---|
| Nothing in the Windows application is green: the bar and its key chips, buttons, switches, meters, ticks, the welcome board and selected text are black, white and grey, in the light theme and in the dark. The website, the extension and the admin panel are unchanged | `apps/desktop/src/theme.css` (the window, under the class `desktop`) and `overlay/overlay.css` (the bar) give the Windows application its own values of the shared tokens, so no shared part changed; `packages/ui/src/theme.css` is untouched. Two parts counted on a third colour and have a rule of their own in the light theme: the thumb of a switch that is on, and the sign on the listening bar. The 60 component tests and `test:app` with the contrast of all visible text measured in `1-session` and `6-bar` passed. Looked at by a person: not yet, the owner sees it after the reinstall |
| Chat opacity goes down to 20 percent | `LEAST_OPACITY` in `settings.rs` and `SMALLEST` of the slider are 20 instead of 80; the native test that pushes 10 up to the floor passed. `docs/quick-actions/shortcuts.md` says 20 to 100 |
| A résumé is read whole, and a new one replaces the old | The prompt `background.read@2` asks for everything under headings (summary, experience, projects, skills, education, certifications, achievements, other) and forbids leaving anything out; `background` holds 12,000 characters instead of 4,000, in the schema, the reader and the box under Settings; the request gets the answer room of code (`long_answer` on the template, `test_ai_parts.py`), so a long answer is not cut at the general limit. `test_background.py`: a background longer than 4,000 characters is kept whole, and a second résumé replaces the first. A real résumé through a real provider: not tested |

**Checks:** backend ruff, mypy, and the tests of the résumé and of the prompt parts (50 passed); `check.mjs desktop` (types, lint, 60 component tests, clippy, 42 native tests, 1 ignored);
`test:app` with `1-session`, `2-ask`, `3-capture` and `6-bar` on the built program: 41 passed, 2 left out (pixels of a capture and pasting need the visible screen and clipboard);
shared types regenerated without a change. Then `npm run release` for 0.18.1.

**Not tested:** the look by a person, in either theme; a real résumé with the owner's provider; Windows 10; the installer is not signed.

### Version 0.18.2: a spoken question is answered sooner

The owner's wish in the night to 26 December: text, pictures and speech as fast and as accurate as possible, above all from the voice to the text and to the answer.
The packages also contain what the sections above call repaired after 0.18.1, for the extension, the server and the website.

| Criterion | Evidence |
|---|---|
| A spoken sentence is text sooner | A sentence ends after 0.65 seconds of silence. Its text is now made during that silence, not after it. In real time, with the larger model on four threads and five recordings of computer voices, from the last word to the final text (middle value): 0.81 instead of 1.09 seconds in a call that goes on, 0.84 instead of 1.31 seconds when the computer falls silent at once. A sentence whose live text had just been started took up to 1.4 seconds. On 48 recordings with the smaller model the words were the same in 45; in the other 3 the new text was the right one. Tests in `test_speech.py` |
| The last sentence does not wait when the computer falls silent | Windows gives no sound at all while nothing plays, not even silence, so the server waited for its slower timer of 0.9 seconds. The Windows application now adds up to one second of silence. Native tests in `listening.rs` |
| More short questions and tasks are found, and fewer other sentences are taken for one | New rules in `speech/questions.py`. On a list of sentences that nobody had looked at while writing the rules: 92 instead of 74 percent of the questions found, and 8 instead of 15 percent of the other sentences taken for one. They were written for this test, not taken from real calls |
| What was said in one breath before a question goes with it | "The table has 10 rows. How do I index it?" sent only the question. `overlay.test.tsx` |
| Another model answers when one does not accept a question, a long question gets a long answer, and the working comes before the result | `b5c68d0`, `e54b3d5`; `test_adapters.py`, `test_ai_parts.py`. Content that a provider blocks still goes to no other model |
| The settings of the Windows application use the words of the extension | `085877d`; the component tests, and `6-bar.mjs`, which still looked for the old name of one button and was corrected |

**Checks:** the 28 checks of `npm run check`, area by area. `test:app` with all six files on the built program: 62 passed, 2 left out (pixels of a capture and pasting need the visible screen and clipboard).
`test:browser` with all ten files in Chromium, the meeting with a computer voice among them: 117 passed. `test:journey`: 20 passed. On GitHub one browser test of the commit before had failed, "the keys work
inside frames": it pressed **Close** 8 to 18 milliseconds after the box had appeared, when Chrome still gives a click to the frame of another website below it. Nobody is that fast, and the box closed at the next click every time;
the test now waits. `test:payment` and `test:install` were not run again.

**Not tested:** a real call with people speaking, and a real microphone; how fast the owner's provider answers after the text is there; the look by a person; Windows 10; the installer, which is still not signed,
on a computer without an older version.

## Verified by running it

The extension in Chromium, with the real side panel and popup, against the real backend: installing, signing in, a
streamed answer, stopping, regenerating, text selected on a page, a restart of the browser with the session and
conversation intact, signing out, and a search for secrets in storage and requests; all text actions, a whole page with
its preview, follow-up questions and preferences; choosing, adjusting, cancelling and repeating a capture, its pixels at three
display scales and four zoom levels, files, pasting and dropping, refused files, a stopped upload, pictures that are
not kept, kept, and deleted, and a model without image input; problems in all eight languages, every action on code, an error with
its code, a captured picture read, corrected and solved, a syntax error that is pointed out, and a missing coding model. The answers came from a scripted provider.

**The whole product with a real model.** `6-complete.mjs` goes through the 22 steps of the specification: install, sign in, ask, read a
streamed answer, explain a selection, capture and preview an area, ask about it, solve a problem, fix an error, restart
Chrome, find the conversation, then look into the admin panel, add up the budget and search every response for secrets. It passed with the scripted provider and
with Qwen3-VL 2B on a local server, which read the captured heading correctly.

**Measured** on the development computer, with the built extension in Chromium: the panel shows its first content after 48 to 80 ms (five
reloads); the first words appear about 0.1 seconds after Send when the provider answers at once; the panel uses 19 MB of memory.
The extension takes 1.9 MB on disk. Formula and Markdown code is loaded when first needed.

**Pictures with a real vision model.** Qwen3-VL 2B on a local server answered eight questions through the complete backend:
a settings window, an error message, a diagram, a bar chart (twice), an equation, a program and "copy the text". The test draws
the pictures and checks that the answers contain what is in them. It shows that the way through the system works; it is not a measure of
quality. A model of this size makes mistakes: after explaining the diagram correctly it added wrong remarks about it.

**Code with a real model.** The same model answered six questions: a complete solution in Python, only the code in Java, an explanation,
a fix, a review and test cases. The solution had all headings, a correct program by reading, and a table of cases. The mistakes were those of
a small model: the Java program lacked its imports, which a syntax check cannot see; one explanation
got the length of an empty list wrong; expected results in tables were partly wrong; and the test cases ran into the
length limit, which was set to 1,500 tokens for this test. Nothing was executed.

In phase 4, in the production containers, starting from an empty database, through a browser and the public API:

- the 16 steps of the specification: sign in, add a provider, save and test its key, turn it on, add a model, set the
  route, create a user, ask a question as that user, then find its usage, conversation and budget charge
- streaming through nginx: the first text arrived after 0.4 seconds of a 4-second answer
- a normal user is refused on administrator routes (403)
- the provider key is absent from API responses, the page, the backend logs and a database dump

On the development servers, also:

- fallback: a provider that returned errors, and then one that was gone, were each retried once and replaced by the next model
- a question stopped by the user is recorded as cancelled, with its cost counted in full
- the kill switch (503) and a used-up budget (402) refuse questions before any provider is called
- a wrong key is recognised as refused by a real call to Gemini and by the local server
- the panel at 375, 768 and 1440 pixels and in light and dark (not every combination for every page), without
  sideways scrolling or console errors, in Chromium

## Not verified

- **Answers, streaming and token counts from Gemini, OpenAI, Claude, Grok, Groq and OpenRouter.** Each was contacted with a
  wrong key, which was recognised as such. Their adapters are tested against simulated
  responses only. To verify one, run the [live test](development/local-development.md#tests-against-a-real-provider) with a key.
- Pressing Chrome's own right-click menu, shortcuts and permission dialog. The code behind them is tested; Chrome
  does not let a test press them.
- Chrome on Mac and Linux.
- Firefox, Safari, real phones and screen readers.
- Load beyond 25 people at once, and use over days.
- Any cloud deployment, and the website on a public address.

## Limitations

- Costs are estimates from prices an administrator types in. The provider's invoice decides.
- A budget stops this system only. A limit at the provider is still needed.
- If the server stops during a request, the reserved amount counts until the budget period ends.
- Dollar prices need an exchange rate entered by hand; without one their cost is unknown.
- Security limitations are listed in [security-design.md](security/security-design.md#known-limitations).
- Code is parsed and never run, because there is no isolated sandbox: [why](coding-intelligence/code-execution-security.md).
- The extension captures only the visible part of a tab. The Windows application captures any part of the screen.
- The local companion is a reserved folder with no code.
