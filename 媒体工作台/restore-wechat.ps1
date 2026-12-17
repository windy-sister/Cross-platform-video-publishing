function Restore-WeChatMainWindow([long]$Handle = 0) {
  # 微信 4.x 可能把主窗口藏到托盘/隐藏；用 C# 内部 EnumWindows 恢复，避免 PowerShell 回调失效。
  try {
    if (-not ('WxRestore.Win' -as [type])) {
      Add-Type -Namespace WxRestore -Name Win -MemberDefinition @"
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, System.IntPtr l);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(System.IntPtr h, out uint p);
[System.Runtime.InteropServices.DllImport("user32.dll", CharSet=System.Runtime.InteropServices.CharSet.Unicode)] public static extern int GetWindowText(System.IntPtr h, System.Text.StringBuilder s, int n);
[System.Runtime.InteropServices.DllImport("user32.dll", CharSet=System.Runtime.InteropServices.CharSet.Unicode)] public static extern int GetClassName(System.IntPtr h, System.Text.StringBuilder s, int n);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr h, int c);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsWindowVisible(System.IntPtr h);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool IsIconic(System.IntPtr h);
[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);
public delegate bool EnumProc(System.IntPtr h, System.IntPtr l);
public static int Restore(long target) {
  int n = 0;
  EnumWindows((h, l) => {
    try {
      if (target != 0 && h.ToInt64() != target) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      var p = System.Diagnostics.Process.GetProcessById((int)pid);
      if (!(p.ProcessName == "Weixin" || p.ProcessName == "WeChat")) return true;
      var t = new System.Text.StringBuilder(256); GetWindowText(h, t, 256);
      var c = new System.Text.StringBuilder(256); GetClassName(h, c, 256);
      if (t.ToString() == "微信" || c.ToString().Contains("MainWindow")) {
        if (!IsWindowVisible(h) || IsIconic(h)) { ShowWindow(h, target == 0 ? 4 : 9); n++; }
        if (target != 0) SetForegroundWindow(h);
      }
    } catch {}
    return true;
  }, IntPtr.Zero);
  return n;
}
"@ -ErrorAction Stop
    }
    [void][WxRestore.Win]::Restore($Handle)
    Start-Sleep -Milliseconds 300
  } catch {}
}
