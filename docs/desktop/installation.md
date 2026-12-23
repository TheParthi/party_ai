# QuickAssist AI for Windows

You need Windows 10 (version 1803 or later) or Windows 11, 64-bit, and the address of a running QuickAssist backend. Chrome and Edge are not
needed. The program uses WebView2, which Windows 11 has; on a computer without it the installer downloads it from Microsoft.

## Install

1. Get `QuickAssist AI_<version>_x64-setup.exe`, or [build it](packaging.md).
2. Open it and follow the steps. It installs for your user account only and asks for no administrator rights.
3. Start **QuickAssist AI** from the Start menu. Enter the address of your server, or keep the suggested
   `http://localhost:8200` when the backend runs on the same computer, and sign in. An administrator creates accounts in the admin panel under Users.

If the installer is not signed, Windows may show "Windows protected your PC". Continue only if you built the file yourself or
got it from someone you trust: **More info**, then **Run anyway**.

For many computers: `"QuickAssist AI_0.12.0_x64-setup.exe" /S` installs without questions. `/NS` leaves out the shortcuts.

## Upgrade

Open the newer installer; the old version does not have to be removed first. Settings and the session stay. There is no
automatic update.

## Uninstall

Windows Settings, **Apps**, **Installed apps**, QuickAssist AI, **Uninstall**. To remove the settings too, tick **Delete the application data**.
Sign out before you uninstall: that removes the session from Windows Credential Manager and ends it on the server. Conversations
belong to your account and stay on the server.

## Window and tray

| You want to | Do this |
|---|---|
| Keep it ready in the background | Close the window and choose to keep it running. The icon near the clock brings it back |
| Quit | Right-click the icon near the clock, then **Quit** |
| Start it with Windows | Settings, **Start with Windows**. It is off at first |
| Start it without a window | Settings, **Start without a window** |

Size and position are remembered. The window never stays above other programs. The [quick panel](../quick-actions/shortcuts.md#the-quick-panel) does if you pin it.

## When something does not work

| Symptom | Cause and fix |
|---|---|
| "Not connected" at the top | The server cannot be reached. Text you have typed stays; the program connects by itself when the server answers again |
| Signed out by itself | The session ended or was revoked. Sign in again |
| "Windows did not allow a picture of the screen" | The screen was locked. Capture again |
| A shortcut does nothing | Shortcuts are off at first. Turn them on under **Shortcuts**; a row says when another program has the keys |
| "No selected text was found" | The program does not give out its text. See [compatibility](../quick-actions/selection-and-compatibility.md) |
| A captured video is black | The program that shows it protects it from pictures. QuickAssist does not work around that |
