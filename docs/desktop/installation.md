# Party for Windows

You need Windows 10 (version 1803 or later) or Windows 11, 64-bit, and the address of a running Party backend. Chrome and Edge are not
needed. The program uses WebView2, which Windows 11 has; on a computer without it the installer downloads it from Microsoft.

## Install

1. Get `Party_<version>_x64-setup.exe` from the [website](../plans/website.md) after signing in, or [build it](packaging.md).
2. Open it and follow the steps. It installs for your user account only and asks for no administrator rights.
3. Start **Party** from the Start menu. Enter the address of your server, or keep the suggested
   `http://localhost:8200` when the backend runs on the same computer, and sign in. Accounts are made on the website, or by an administrator in the admin panel under Users.

If the installer is not signed, Windows may show "Windows protected your PC". Continue only if you built the file yourself or
got it from someone you trust: **More info**, then **Run anyway**.

For many computers: `"Party_0.15.1_x64-setup.exe" /S` installs without questions. `/NS` leaves out the shortcuts.

## Upgrade

Open the newer installer; the old version does not have to be removed first. Settings and the session stay. There is no
automatic update.

## Uninstall

Windows Settings, **Apps**, **Installed apps**, Party, **Uninstall**. To remove the settings too, tick **Delete the application data**.
Sign out before you uninstall: that removes the session from Windows Credential Manager and ends it on the server. Conversations
belong to your account and stay on the server.

## Window and tray

| You want to | Do this |
|---|---|
| Keep it ready in the background | Close the window and choose to keep it running. The icon near the clock brings it back |
| Quit | The button at the right of the bar's menu, or right-click the icon near the clock, then **Quit** |
| Start it with Windows | Settings, **Start with Windows**. It is off at first |
| Start it without a window | Settings, **Start without a window** |

After the first start only [the bar](../quick-actions/shortcuts.md#the-bar) opens. It stays above other programs until you hide it. The full window opens from the bar under
Profile, or from the icon near the clock; it never stays above others, and its size and position are remembered.

## When something does not work

| Symptom | Cause and fix |
|---|---|
| "Not connected" at the top | The server cannot be reached. Text you have typed stays; the program connects by itself when the server answers again |
| Signed out by itself | The session ended or was revoked. Sign in again |
| "Windows did not allow a picture of the screen" | The screen was locked. Capture again |
| A shortcut does nothing | Turn them on under Settings, **Edit shortcuts**; a row says when another program has the keys |
| "No selected text was found" | The program does not give out its text. See [compatibility](../quick-actions/selection-and-compatibility.md) |
| A captured video is black | The program that shows it protects it from pictures. Party does not work around that |
