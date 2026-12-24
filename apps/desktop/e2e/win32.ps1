# Answers questions about real windows, one JSON line for each line read. Started by win32.mjs.
Add-Type @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class Win {
  public struct Rect { public int left, top, right, bottom; }
  public delegate bool Each(IntPtr window, IntPtr data);
  [DllImport("user32")] static extern bool EnumWindows(Each each, IntPtr data);
  [DllImport("user32")] public static extern uint GetWindowThreadProcessId(IntPtr window, out uint process);
  [DllImport("user32")] public static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32")] public static extern bool IsIconic(IntPtr window);
  [DllImport("user32")] public static extern bool GetWindowRect(IntPtr window, out Rect rect);
  [DllImport("user32")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32")] public static extern bool MoveWindow(IntPtr window, int x, int y, int width, int height, bool draw);
  [DllImport("user32", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr window, StringBuilder text, int size);
  [DllImport("user32", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string kind, string title);
  [DllImport("user32")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr first, IntPtr second);
  [DllImport("user32")] public static extern bool RegisterHotKey(IntPtr window, int id, uint modifiers, uint key);
  [DllImport("user32")] public static extern bool UnregisterHotKey(IntPtr window, int id);
  [DllImport("user32")] public static extern int GetWindowLong(IntPtr window, int index);
  [StructLayout(LayoutKind.Sequential)] struct Input { public int size, flags; public IntPtr active, focus, capture, menu, moving, caret; public Rect place; }
  [DllImport("user32")] static extern bool GetGUIThreadInfo(uint thread, ref Input info);
  /// The window of a program that would get the keys, or zero.
  public static IntPtr Active(IntPtr window) {
    uint process; var info = new Input { size = Marshal.SizeOf(typeof(Input)) };
    return GetGUIThreadInfo(GetWindowThreadProcessId(window, out process), ref info) ? info.active : IntPtr.Zero;
  }
  /// Tells a program that one of its shortcuts was pressed, as Windows does. No key is pressed.
  public static bool Shortcut(uint wanted, int number) {
    for (IntPtr window = IntPtr.Zero; (window = FindWindowEx((IntPtr)(-3), window, "Static", "Party shortcuts")) != IntPtr.Zero;) {
      uint process; GetWindowThreadProcessId(window, out process);
      if (process == wanted) return PostMessage(window, 0x0312, (IntPtr)number, IntPtr.Zero);
    }
    return false;
  }
  public static string Title(IntPtr window) { var text = new StringBuilder(300); GetWindowText(window, text, 300); return text.ToString(); }
  public static List<IntPtr> Of(uint wanted) {
    var found = new List<IntPtr>();
    EnumWindows((window, data) => { uint process; GetWindowThreadProcessId(window, out process); if (process == wanted) found.Add(window); return true; }, IntPtr.Zero);
    return found;
  }
}
'@
function Describe($window) {
  $rect = New-Object Win+Rect; [void][Win]::GetWindowRect($window, [ref]$rect)
  $process = 0; [void][Win]::GetWindowThreadProcessId($window, [ref]$process)
  @{ handle = [long]$window; topmost = [bool]([Win]::GetWindowLong($window, -20) -band 8); process = $process; title = [Win]::Title($window); visible = [Win]::IsWindowVisible($window) -and -not [Win]::IsIconic($window)
     x = $rect.left; y = $rect.top; width = $rect.right - $rect.left; height = $rect.bottom - $rect.top }
}
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $ask = $line | ConvertFrom-Json
  $answer = switch ($ask.name) {
    'windows' { @([Win]::Of([uint32]$ask.process) | ForEach-Object { Describe $_ }) }
    'move' { [Win]::MoveWindow([IntPtr]$ask.handle, $ask.x, $ask.y, $ask.width, $ask.height, $true) }
    'close' { [Win]::PostMessage([IntPtr]$ask.handle, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) }
    'shortcut' { [Win]::Shortcut([uint32]$ask.process, $ask.number) }
    'grab' { [Win]::RegisterHotKey([IntPtr]::Zero, 1, $ask.modifiers, $ask.key) }
    'release' { [Win]::UnregisterHotKey([IntPtr]::Zero, 1) }
    'active' { Describe ([Win]::Active([IntPtr]$ask.handle)) }
    'foreground' { Describe ([Win]::GetForegroundWindow()) }
  }
  [Console]::Out.WriteLine((ConvertTo-Json -Compress -Depth 4 @{ answer = $answer }))
}
