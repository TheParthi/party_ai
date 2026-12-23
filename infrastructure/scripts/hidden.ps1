# Runs a command on a Windows desktop of its own, so that its windows never appear on the user's screen or take the
# keyboard. Everything the command starts stays there too. If the desktop cannot be made, nothing is started.
#   powershell -File hidden.ps1 node e2e/run.mjs
$ErrorActionPreference = 'Stop'
Add-Type @'
using System; using System.ComponentModel; using System.Runtime.InteropServices;
public static class Hidden {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Startup { public int cb; public string reserved, desktop, title; public int x, y, cx, cy, chx, chy, fill, flags; public short show, cb2; public IntPtr data, input, output, error; }
  [StructLayout(LayoutKind.Sequential)] struct Info { public IntPtr process, thread; public int pid, tid; }
  [DllImport("user32", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateDesktopW(string name, IntPtr device, IntPtr mode, int flags, uint access, IntPtr security);
  [DllImport("kernel32", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcessW(string app, System.Text.StringBuilder line, IntPtr a, IntPtr b, bool inherit, uint flags, IntPtr env, string folder, ref Startup startup, out Info info);
  [DllImport("kernel32")] static extern IntPtr GetStdHandle(int which);
  [DllImport("kernel32")] static extern bool SetHandleInformation(IntPtr handle, int mask, int flags);
  [DllImport("kernel32")] static extern uint WaitForSingleObject(IntPtr handle, uint time);
  [DllImport("kernel32")] static extern bool GetExitCodeProcess(IntPtr handle, out int code);
  public static int Run(string line, string folder) {
    string name = "quickassist-tests" + Environment.GetEnvironmentVariable("QA_SLOT");
    if (CreateDesktopW(name, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero) == IntPtr.Zero) throw new Win32Exception();
    var startup = new Startup { desktop = name, flags = 0x100, input = GetStdHandle(-10), output = GetStdHandle(-11), error = GetStdHandle(-12) };
    startup.cb = Marshal.SizeOf(startup);
    foreach (var handle in new[] { startup.input, startup.output, startup.error }) SetHandleInformation(handle, 1, 1);
    Info info;
    if (!CreateProcessW(null, new System.Text.StringBuilder(line), IntPtr.Zero, IntPtr.Zero, true, 0x08000000, IntPtr.Zero, folder, ref startup, out info)) throw new Win32Exception();
    WaitForSingleObject(info.process, 0xFFFFFFFF);
    int code; GetExitCodeProcess(info.process, out code); return code;
  }
}
'@
$line = ($args | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }) -join ' '
exit [Hidden]::Run($line, (Get-Location).Path)
