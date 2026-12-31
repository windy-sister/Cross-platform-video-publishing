using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: System.Reflection.AssemblyProduct("发布工作台")]
[assembly: System.Reflection.AssemblyVersion("1.0.0.0")]

sealed class Workbench : Form
{
    const string Title = "发布工作台";
    const string Instance = @"Local\VideoPublishWorkbench.Desktop";
    readonly string root = AppDomain.CurrentDomain.BaseDirectory;
    readonly WebView2 browser = new WebView2 { Dock = DockStyle.Fill };
    readonly NotifyIcon tray = new NotifyIcon();
    readonly Label message = new Label { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter,
        Text = "正在打开发布工作台…", ForeColor = Color.White };
    Process backend;
    bool quitting, notified;
    string address;

    [STAThread]
    static void Main()
    {
        bool first;
        using (var running = new Mutex(false, @"Local\VideoPublishWorkbench.Running"))
        using (var signal = new EventWaitHandle(false, EventResetMode.AutoReset, Instance, out first))
        {
            if (!first) { signal.Set(); return; }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            using (var window = new Workbench())
            using (var timer = new System.Windows.Forms.Timer { Interval = 250 })
            {
                timer.Tick += delegate { if (signal.WaitOne(0)) window.RestoreWindow(); };
                timer.Start();
                Application.Run(window);
            }
        }
    }

    Workbench()
    {
        Text = Title;
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor = Color.FromArgb(15, 20, 30);
        Font = new Font("Microsoft YaHei UI", 10);
        StartPosition = FormStartPosition.CenterScreen;
        var area = Screen.PrimaryScreen.WorkingArea;
        Size = new Size(Math.Min(1440, area.Width), Math.Min(950, area.Height));
        MinimumSize = new Size(600, 420);
        Controls.Add(message);

        var menu = new ContextMenuStrip();
        menu.Items.Add("打开发布工作台", null, delegate { RestoreWindow(); });
        menu.Items.Add("打开待发布文件夹", null, delegate {
            var path = Path.Combine(root, "待发布");
            if (Directory.Exists(path)) Process.Start("explorer.exe", "\"" + path + "\"");
        });
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("退出工作台", null, delegate {
            if (MessageBox.Show("退出后将停止排期检查，正在运行的任务可能中断。确认退出？",
                Title, MessageBoxButtons.OKCancel, MessageBoxIcon.Question,
                MessageBoxDefaultButton.Button2) == DialogResult.OK) { quitting = true; Close(); }
        });
        tray.Text = Text;
        tray.Icon = Icon;
        tray.ContextMenuStrip = menu;
        tray.DoubleClick += delegate { RestoreWindow(); };
        tray.Visible = true;
    }

    void RestoreWindow()
    {
        Show();
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
    }

    protected override async void OnShown(EventArgs e)
    {
        base.OnShown(e);
        try
        {
            backend = Process.Start(new ProcessStartInfo(Path.Combine(root, "python", "python.exe"),
                "-B -X utf8 -u .panel\\desktop.py") {
                WorkingDirectory = root, UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardInput = true, RedirectStandardOutput = true, StandardOutputEncoding = Encoding.UTF8
            });
            address = await backend.StandardOutput.ReadLineAsync();
            if (quitting) return;
            Uri page;
            if (!Uri.TryCreate(address, UriKind.Absolute, out page) || page.Scheme != "http" || page.Host != "127.0.0.1")
                throw new Exception(address ?? "本地服务未启动，请检查安装文件。");
            backend.SynchronizingObject = this;
            backend.Exited += delegate { if (!quitting) Fail("本地服务已停止，请重新打开工作台。"); };
            backend.EnableRaisingEvents = true;
            browser.DefaultBackgroundColor = BackColor;
            Controls.Add(browser);
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(root, ".panel", ".runtime", "webview"));
            if (quitting) return;
            await browser.EnsureCoreWebView2Async(env);
            if (quitting) return;
            browser.CoreWebView2.Settings.AreHostObjectsAllowed = false;
            browser.CoreWebView2.Settings.IsWebMessageEnabled = false;
            browser.NavigationStarting += (s, args) => {
                if (!args.Uri.StartsWith(address, StringComparison.Ordinal)) args.Cancel = true;
            };
            browser.NavigationCompleted += (s, args) => {
                if (args.IsSuccess) { message.Hide(); browser.Focus(); }
                else if (!quitting) Fail("无法加载本地工作台，" + args.WebErrorStatus);
            };
            browser.Source = page;
        }
        catch (WebView2RuntimeNotFoundException)
        {
            message.Text = "此电脑没有安装 Microsoft Edge WebView2，工作台已在默认浏览器中打开。\n" +
                "请保留此窗口或将它最小化到托盘。";
            Process.Start(address);
        }
        catch (Exception error) { if (!quitting) Fail(error.Message); }
    }

    void Fail(string reason)
    {
        quitting = true;
        MessageBox.Show(reason, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
        Close();
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!quitting && e.CloseReason == CloseReason.UserClosing)
        {
            e.Cancel = true;
            Hide();
            if (!notified)
                tray.ShowBalloonTip(3000, Title, "工作台仍在运行。双击托盘图标重新打开，右键可退出。", ToolTipIcon.Info);
            notified = true;
            return;
        }
        quitting = true;
        tray.Dispose();
        browser.Dispose();
        if (backend != null)
        {
            backend.StandardInput.Close();
            backend.WaitForExit(3000);
            backend.Dispose();
        }
        base.OnFormClosing(e);
    }
}
