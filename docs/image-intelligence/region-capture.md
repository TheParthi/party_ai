# Capturing the page, or part of it

How the visible page, or an area of it, becomes a picture that is asked about. There are three ways, and each begins with an action of the user.

## The whole page at once

Press the shortcut for the whole page (Alt+X at first). There is nothing to draw: what is visible in the tab is captured and sent at
once, and the answer opens on the page. An answer box that was open is closed first, so that it is not in the picture. What is scrolled
out of view is not included; scroll to the question first.

## Answer a part on the page

Press the shortcut for a part (Alt+Shift+X at first, or Chrome's Alt+Shift+S), the entry in the popup or the one in the right-click menu. Drag over the question. **Letting go of the
mouse captures the area and sends it at once**, and the answer opens under it. The side panel stays closed. Escape before letting go sends nothing.
Without a mouse, arrow keys choose the area and Enter confirms it. The picture waits in memory until it was answered, so that "Try again" works.

## Look first, in the panel

1. **Start:** the Capture button in Image mode.
2. **Choose:** the page is dimmed. Drag over a part of it. Eight handles change the size; dragging inside moves the area. Without a
   mouse, arrow keys move it and Shift with an arrow changes its size.
3. **Confirm:** "Use this area" or Enter. Escape, "Cancel" on the page or "Cancel" in the panel ends it without a picture.
4. **Look:** the picture appears in the panel with its size in pixels. Press it to see it large. "Capture again" replaces it, the
   cross removes it.
5. **Ask:** Send, or an action such as Explain.

## How it works

| Step | Where |
|---|---|
| Draw the overlay in a closed shadow root in the top layer, above dialogs of the page | `content/region.ts` |
| Remove the overlay, wait two frames, report the area | `content/region.ts` |
| For the whole page: close our box, wait two frames, measure the visible page | `background/capture.ts`, in the page |
| Check that this extension started the selection and that the tab is still in front | `background/capture.ts` |
| Take a screenshot of the visible tab and keep only the area | `background/capture.ts` |
| Hand the picture to the panel | `shared/intents.ts` |
| Or keep it for the answer on the page, which never receives the picture itself | `background/picture.ts`, `background/answer.ts` |

The screenshot of the whole tab exists only inside the service worker, for the moment of cutting.

## Accuracy

The area is measured in CSS pixels, the screenshot in device pixels. `devicePixelRatio` connects them; it already
contains display scaling and browser zoom. Chrome rounds the size of a zoomed page to whole pixels, so deriving the ratio from
that size would be off by up to a pixel at the far edge. When the ratio does not fit the screenshot, the screenshot
decides. Pinch zoom is included through the visual viewport.

A browser test captures a box with four colours on a scrolled page and compares the corners of the picture:

| Display scaling | Browser zoom | Result |
|---|---|---|
| 100% | 75, 100, 125, 150% | Exact, or within one pixel where the edge itself lies between two pixels |
| 150% | 75, 100, 125, 150% | The same |
| 200% | 75, 100, 125, 150% | The same |

Pinch zoom is covered by a unit test only.

## What cannot be captured

- **Protected pages:** `chrome://` pages, the Chrome Web Store and some documents. The panel says so.
- **Anything outside the tab:** other programs, the desktop, other windows. An extension that could do that would need
  a broad permission. Take a screenshot with the computer instead (Windows+Shift+S, or Cmd+Ctrl+Shift+4 on a Mac) and
  paste it into the panel. A saved file can be chosen or dropped.
- **Parts that are not visible:** scroll there first. Scrolling is off while the area is being chosen.
- **A tab you have left:** if another tab is in front when the area is confirmed, nothing is captured.

Chrome must have given access to the page: a click on the toolbar icon, a menu entry or a shortcut does that. The
Capture button inside the panel uses that access and explains what to do when it is missing. See [permissions](../extension/permissions.md).
