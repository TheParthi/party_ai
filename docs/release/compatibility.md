# Compatibility

**Tested** means the automated tests ran there with the real product. Everything else is said as it is.

| Environment | State |
|---|---|
| Windows 11 (26300), 64-bit | **Tested** |
| Windows 10, version 1803 or later | Expected. No such computer was available |
| Windows on ARM | Not tested. The program is for x64 |
| Google Chrome 159 | **Tested**, all 89 browser tests |
| Microsoft Edge 159 | **Tested**, the same tests |
| Chromium of Playwright | **Tested**, the same tests |
| Chrome 120 to 158 | Expected. 120 is the oldest the extension accepts |
| Chrome on Mac and Linux | Expected, not tested |
| Windows app on a Mac | Does not exist: [what it would need](../plans/website.md#a-mac-app) |
| iPhone, iPad | Not possible: [why](../plans/website.md#which-computers) |
| Firefox, Safari | Not supported |
| Display scaling 100, 150, 200% in the browser | **Tested**, with zoom of 75 to 150% |
| Display scaling of Windows | Capturing **tested** at 125%. Others only by calculation |
| Several monitors | Calculation tested. Not tried with real ones |
| Panel from 320 pixels, window from 380 pixels | **Tested** by looking at pictures of them, light and dark |
| PDF viewers of Chrome and Edge | A shortcut of the extension cannot read the text selected there, and the box says so; a captured area is answered. Both **tested** in Chromium. The right-click menu of the selection is expected to answer: a test ran what the menu calls, and nobody pressed Chrome's own menu on a PDF. In the Windows application: select, then the shortcut. Expected |
| Google Meet in the browser | Address and title recognized. **No real call tested** |
| Microsoft Teams in the browser | The same |
| Teams, Zoom and other programs | Through the sound of the computer in the Windows application. No real call tested |
| Screen readers | Labels and states are in the code. Not tested with one |
| Selecting text in other programs | [Matrix](../quick-actions/selection-and-compatibility.md#compatibility) |
