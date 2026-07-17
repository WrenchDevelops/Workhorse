using System.Diagnostics;
using System.Runtime.InteropServices;
using Microsoft.UI.Dispatching;
using Microsoft.UI.Windowing;
using Microsoft.UI.Xaml;
using Windows.Graphics;
using Windows.UI.ViewManagement;
using WinRT.Interop;

namespace T3Code.Notch.Interop;

public sealed partial class OverlayWindowManager
{
    private const int GwlStyle = -16;
    private const int GwlExStyle = -20;
    private const long WsCaption = 0x00C00000L;
    private const long WsThickFrame = 0x00040000L;
    private const long WsBorder = 0x00800000L;
    private const long WsSysMenu = 0x00080000L;
    private const long WsMinimizeBox = 0x00020000L;
    private const long WsMaximizeBox = 0x00010000L;
    private const long WsExToolWindow = 0x00000080L;
    private const long WsExClientEdge = 0x00000200L;
    private const long WsExWindowEdge = 0x00000100L;
    private const long WsExDlgModalFrame = 0x00000001L;
    private const long WsExStaticEdge = 0x00020000L;
    private const int DwmwaWindowCornerPreference = 33;
    private const int DwmwaBorderColor = 34;
    private const int DwmwaCaptionColor = 35;
    private const uint DwmwaColorNone = 0xFFFFFFFE;
    private const uint DwmwcpDoNotRound = 1;
    private const uint SwpNoSize = 0x0001;
    private const uint SwpNoMove = 0x0002;
    private const uint SwpNoZOrder = 0x0004;
    private const uint SwpFrameChanged = 0x0020;
    private const uint SwpNoActivate = 0x0010;
    private const int RgnOr = 2;
    private static readonly TimeSpan DefaultResizeDuration = TimeSpan.FromMilliseconds(240);

    private readonly AppWindow _appWindow;
    private readonly nint _handle;
    private readonly DispatcherQueue _dispatcher;
    private CancellationTokenSource? _resizeCts;

    public OverlayWindowManager(Window window)
    {
        window.ExtendsContentIntoTitleBar = true;
        window.SystemBackdrop = null;
        _dispatcher = window.DispatcherQueue;
        _handle = WindowNative.GetWindowHandle(window);
        _appWindow = AppWindow.GetFromWindowId(Microsoft.UI.Win32Interop.GetWindowIdFromWindow(_handle));
        if (_appWindow.Presenter is OverlappedPresenter presenter)
        {
            presenter.SetBorderAndTitleBar(false, false);
            presenter.IsResizable = false;
            presenter.IsMinimizable = false;
            presenter.IsMaximizable = false;
            presenter.IsAlwaysOnTop = true;
        }
        _appWindow.IsShownInSwitchers = false;
        ApplyBorderlessChrome();
    }

    public void ResizeAndCenter(int width, int height)
    {
        _resizeCts?.Cancel();
        ApplySize(width, height);
    }

    public Task AnimateResizeAndCenterAsync(
        int width,
        int height,
        TimeSpan? duration = null,
        CancellationToken cancellationToken = default)
    {
        if (!AreAnimationsEnabled())
        {
            ResizeAndCenter(width, height);
            return Task.CompletedTask;
        }

        _resizeCts?.Cancel();
        _resizeCts?.Dispose();
        _resizeCts = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        var token = _resizeCts.Token;
        var span = duration ?? DefaultResizeDuration;

        var startSize = _appWindow.Size;
        var startWidth = Math.Max(1, startSize.Width);
        var startHeight = Math.Max(1, startSize.Height);
        if (startWidth == width && startHeight == height)
        {
            ApplySize(width, height);
            return Task.CompletedTask;
        }

        var tcs = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        var stopwatch = Stopwatch.StartNew();
        var timer = _dispatcher.CreateTimer();
        timer.Interval = TimeSpan.FromMilliseconds(8);
        timer.IsRepeating = true;
        timer.Tick += (_, _) =>
        {
            if (token.IsCancellationRequested)
            {
                timer.Stop();
                tcs.TrySetCanceled(token);
                return;
            }

            var progress = Math.Clamp(stopwatch.Elapsed / span, 0, 1);
            var eased = EaseOutCubic(progress);
            var frameWidth = (int)Math.Round(startWidth + ((width - startWidth) * eased));
            var frameHeight = (int)Math.Round(startHeight + ((height - startHeight) * eased));
            ApplySize(Math.Max(1, frameWidth), Math.Max(1, frameHeight), updateChrome: false);

            if (progress >= 1)
            {
                timer.Stop();
                ApplySize(width, height);
                tcs.TrySetResult();
            }
        };
        timer.Start();
        token.Register(() =>
        {
            timer.Stop();
            tcs.TrySetCanceled(token);
        });
        return tcs.Task;
    }

    private void ApplySize(int width, int height, bool updateChrome = true)
    {
        var area = DisplayArea.GetFromWindowId(_appWindow.Id, DisplayAreaFallback.Primary).WorkArea;
        var x = area.X + Math.Max(0, (area.Width - width) / 2);
        _appWindow.MoveAndResize(new RectInt32(x, area.Y, width, height));
        if (updateChrome) ApplyBorderlessChrome();
        ApplyFlatTopRoundedBottomRegion(width, height, radius: Math.Min(22, height / 2));
    }

    private static double EaseOutCubic(double value) => 1 - Math.Pow(1 - value, 3);

    private static bool AreAnimationsEnabled()
    {
        try
        {
            return new UISettings().AnimationsEnabled;
        }
        catch
        {
            return true;
        }
    }

    private void ApplyBorderlessChrome()
    {
        var style = GetWindowLongPtr(_handle, GwlStyle).ToInt64();
        style &= ~(WsCaption | WsThickFrame | WsBorder | WsSysMenu | WsMinimizeBox | WsMaximizeBox);
        SetWindowLongPtr(_handle, GwlStyle, new nint(style));

        var exStyle = GetWindowLongPtr(_handle, GwlExStyle).ToInt64();
        exStyle &= ~(WsExClientEdge | WsExWindowEdge | WsExDlgModalFrame | WsExStaticEdge);
        exStyle |= WsExToolWindow;
        SetWindowLongPtr(_handle, GwlExStyle, new nint(exStyle));

        var colorNone = DwmwaColorNone;
        _ = DwmSetWindowAttribute(_handle, DwmwaBorderColor, ref colorNone, sizeof(uint));
        _ = DwmSetWindowAttribute(_handle, DwmwaCaptionColor, ref colorNone, sizeof(uint));
        var doNotRound = DwmwcpDoNotRound;
        _ = DwmSetWindowAttribute(_handle, DwmwaWindowCornerPreference, ref doNotRound, sizeof(uint));

        _ = SetWindowPos(_handle, 0, 0, 0, 0, 0, SwpNoSize | SwpNoMove | SwpNoZOrder | SwpFrameChanged | SwpNoActivate);
    }

    private void ApplyFlatTopRoundedBottomRegion(int width, int height, int radius)
    {
        if (width <= 0 || height <= 0) return;
        radius = Math.Clamp(radius, 0, Math.Min(width, height) / 2);
        if (radius == 0)
        {
            SetWindowRgn(_handle, 0, true);
            return;
        }

        var top = CreateRectRgn(0, 0, width + 1, height - radius + 1);
        var bottom = CreateRoundRectRgn(0, height - (radius * 2), width + 1, height + 1, radius * 2, radius * 2);
        var combined = CreateRectRgn(0, 0, 0, 0);
        _ = CombineRgn(combined, top, bottom, RgnOr);
        _ = DeleteObject(top);
        _ = DeleteObject(bottom);
        _ = SetWindowRgn(_handle, combined, true);
    }

    [LibraryImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] private static partial nint GetWindowLongPtr(nint hWnd, int index);
    [LibraryImport("user32.dll", EntryPoint = "SetWindowLongPtrW")] private static partial nint SetWindowLongPtr(nint hWnd, int index, nint value);
    [LibraryImport("user32.dll")] private static partial int SetWindowPos(nint hWnd, nint hWndInsertAfter, int x, int y, int cx, int cy, uint uFlags);
    [LibraryImport("user32.dll")] private static partial int SetWindowRgn(nint hWnd, nint hRgn, [MarshalAs(UnmanagedType.Bool)] bool bRedraw);
    [LibraryImport("gdi32.dll")] private static partial nint CreateRectRgn(int x1, int y1, int x2, int y2);
    [LibraryImport("gdi32.dll")] private static partial nint CreateRoundRectRgn(int x1, int y1, int x2, int y2, int w, int h);
    [LibraryImport("gdi32.dll")] private static partial int CombineRgn(nint hrgnDest, nint hrgnSrc1, nint hrgnSrc2, int fnCombineMode);
    [LibraryImport("gdi32.dll")] private static partial int DeleteObject(nint ho);
    [LibraryImport("dwmapi.dll")] private static partial int DwmSetWindowAttribute(nint hwnd, int dwAttribute, ref uint pvAttribute, int cbAttribute);
}
