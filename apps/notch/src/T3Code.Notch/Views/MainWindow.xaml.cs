using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Microsoft.UI.Xaml.Media.Animation;
using T3Code.Notch.Interop;
using T3Code.Notch.Models;
using T3Code.Notch.ViewModels;
using Windows.UI.ViewManagement;

namespace T3Code.Notch.Views;

public sealed partial class MainWindow : Window
{
    private OverlayWindowManager? _overlay;
    private CancellationTokenSource? _hoverTransition;
    private CancellationTokenSource? _panelTransition;
    private bool _pinned;
    public NotchViewModel ViewModel { get; }

    public MainWindow(NotchViewModel viewModel)
    {
        ViewModel = viewModel;
        InitializeComponent();
        SystemBackdrop = null;
        ViewModel.Sessions.CollectionChanged += (_, _) => DispatcherQueue.TryEnqueue(UpdateCollapsed);
        ViewModel.AttentionRequested += (_, item) => DispatcherQueue.TryEnqueue(() => ShowAttention(item));
        ViewModel.PropertyChanged += (_, args) =>
        {
            if (args.PropertyName is nameof(NotchViewModel.ConnectionText)
                or nameof(NotchViewModel.CollapsedStatusText)
                or nameof(NotchViewModel.IsConnected)
                or nameof(NotchViewModel.OverflowText)
                or nameof(NotchViewModel.HasOverflow))
                DispatcherQueue.TryEnqueue(UpdateCollapsed);
        };
        Activated += (_, _) => { if (_overlay is not null) return; _overlay = new(this); UpdateCollapsed(); };
    }

    private void UpdateCollapsed()
    {
        if (OverviewPanel.Visibility == Visibility.Visible || AttentionPanel.Visibility == Visibility.Visible)
            return;

        var hasSessions = ViewModel.IsConnected && ViewModel.Sessions.Count > 0;
        ConnectionCollapsed.Visibility = hasSessions ? Visibility.Collapsed : Visibility.Visible;
        SessionsCollapsed.Visibility = hasSessions ? Visibility.Visible : Visibility.Collapsed;
        OverflowChip.Visibility = ViewModel.HasOverflow ? Visibility.Visible : Visibility.Collapsed;
        OverflowText.Text = ViewModel.OverflowText;
        Island.CornerRadius = new CornerRadius(0, 0, 22, 22);
        _ = TransitionToSizeAsync(CollapsedSize(), animate: false);
    }

    private (int Width, int Height) CollapsedSize()
    {
        var hasSessions = ViewModel.IsConnected && ViewModel.Sessions.Count > 0;
        var count = ViewModel.CollapsedSessions.Count;
        var width = !hasSessions ? 200 : count switch { 1 => 360, 2 => 620, _ => 820 };
        if (ViewModel.HasOverflow) width += 48;
        return (width, 44);
    }

    private (int Width, int Height) OverviewSize() =>
        (640, Math.Clamp(100 + ViewModel.Sessions.Count * 60, 180, 440));

    private async void ShowOverview(bool pinned = false)
    {
        _pinned = pinned;
        AttentionPanel.Visibility = Visibility.Collapsed;
        Island.CornerRadius = new CornerRadius(0, 0, 18, 18);
        await TransitionPanelsAsync(
            show: OverviewPanel,
            hide: CollapsedPanel,
            size: OverviewSize(),
            animate: true);
    }

    private async void Collapse()
    {
        _pinned = false;
        AttentionPanel.Visibility = Visibility.Collapsed;
        Island.CornerRadius = new CornerRadius(0, 0, 22, 22);
        var hasSessions = ViewModel.IsConnected && ViewModel.Sessions.Count > 0;
        ConnectionCollapsed.Visibility = hasSessions ? Visibility.Collapsed : Visibility.Visible;
        SessionsCollapsed.Visibility = hasSessions ? Visibility.Visible : Visibility.Collapsed;
        OverflowChip.Visibility = ViewModel.HasOverflow ? Visibility.Visible : Visibility.Collapsed;
        OverflowText.Text = ViewModel.OverflowText;
        await TransitionPanelsAsync(
            show: CollapsedPanel,
            hide: OverviewPanel,
            size: CollapsedSize(),
            animate: true);
    }

    private async void ShowAttention(SessionItem item)
    {
        ViewModel.SelectedSession = item;
        AttentionLogo.Source = new Microsoft.UI.Xaml.Media.Imaging.SvgImageSource(new(item.LogoUri));
        AttentionHeading.Text = item.Model.Status switch
        {
            NotchSessionStatus.Permission => "Needs your approval",
            NotchSessionStatus.Question => "Needs your answer",
            NotchSessionStatus.NeedsAttention => "Needs your help",
            NotchSessionStatus.Failed => "Task failed",
            _ => "Needs your help",
        };
        AttentionTitle.Text = item.Title;
        AttentionSummary.Text = item.Model.Attention?.Summary ?? item.Activity;
        Island.CornerRadius = new CornerRadius(0, 0, 18, 18);
        CollapsedPanel.Visibility = Visibility.Collapsed;
        OverviewPanel.Visibility = Visibility.Collapsed;
        await TransitionPanelsAsync(
            show: AttentionPanel,
            hide: null,
            size: (520, 210),
            animate: true);
    }

    private async Task TransitionPanelsAsync(
        FrameworkElement show,
        FrameworkElement? hide,
        (int Width, int Height) size,
        bool animate)
    {
        _panelTransition?.Cancel();
        _panelTransition?.Dispose();
        _panelTransition = new CancellationTokenSource();
        var token = _panelTransition.Token;

        show.Visibility = Visibility.Visible;
        if (animate && AreAnimationsEnabled())
        {
            show.Opacity = 0;
            if (hide is not null && hide.Visibility == Visibility.Visible)
                BeginOpacity(hide, from: hide.Opacity <= 0 ? 1 : hide.Opacity, to: 0, milliseconds: 120);
            BeginOpacity(show, from: 0, to: 1, milliseconds: 180);
            try
            {
                if (_overlay is not null)
                    await _overlay.AnimateResizeAndCenterAsync(size.Width, size.Height, cancellationToken: token);
            }
            catch (OperationCanceledException)
            {
                return;
            }
            if (hide is not null)
            {
                hide.Visibility = Visibility.Collapsed;
                hide.Opacity = 1;
            }
            show.Opacity = 1;
            return;
        }

        if (hide is not null)
        {
            hide.Visibility = Visibility.Collapsed;
            hide.Opacity = 1;
        }
        show.Opacity = 1;
        _overlay?.ResizeAndCenter(size.Width, size.Height);
    }

    private Task TransitionToSizeAsync((int Width, int Height) size, bool animate)
    {
        if (_overlay is null) return Task.CompletedTask;
        if (!animate || !AreAnimationsEnabled())
        {
            _overlay.ResizeAndCenter(size.Width, size.Height);
            return Task.CompletedTask;
        }
        return _overlay.AnimateResizeAndCenterAsync(size.Width, size.Height);
    }

    private static void BeginOpacity(FrameworkElement element, double from, double to, int milliseconds)
    {
        var animation = new DoubleAnimation
        {
            From = from,
            To = to,
            Duration = new Duration(TimeSpan.FromMilliseconds(milliseconds)),
            EasingFunction = new CubicEase { EasingMode = EasingMode.EaseOut },
        };
        Storyboard.SetTarget(animation, element);
        Storyboard.SetTargetProperty(animation, "Opacity");
        var board = new Storyboard();
        board.Children.Add(animation);
        board.Begin();
    }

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

    private async void OnPointerEntered(object sender, PointerRoutedEventArgs e)
    {
        _hoverTransition?.Cancel();
        _hoverTransition = new();
        try
        {
            await Task.Delay(85, _hoverTransition.Token);
            if (CollapsedPanel.Visibility == Visibility.Visible) ShowOverview();
        }
        catch (OperationCanceledException) { }
    }

    private async void OnPointerExited(object sender, PointerRoutedEventArgs e)
    {
        if (_pinned || AttentionPanel.Visibility == Visibility.Visible) return;
        _hoverTransition?.Cancel();
        _hoverTransition = new();
        try
        {
            await Task.Delay(380, _hoverTransition.Token);
            Collapse();
        }
        catch (OperationCanceledException) { }
    }

    private void OnCollapsedTapped(object sender, TappedRoutedEventArgs e)
    {
        e.Handled = true;
        if (_pinned) Collapse();
        else ShowOverview(true);
    }

    private void OnOpenSession(object sender, RoutedEventArgs e)
    {
        if ((sender as Button)?.Tag is SessionItem item)
        {
            ViewModel.Open(item);
            Collapse();
        }
    }

    private void OnOpenSelected(object sender, RoutedEventArgs e)
    {
        if (ViewModel.SelectedSession is { } item) ViewModel.Open(item);
        Collapse();
    }

    private void OnOpenT3Code(object sender, RoutedEventArgs e)
    {
        ViewModel.OpenT3Code();
        Collapse();
    }

    private void OnDismiss(object sender, RoutedEventArgs e) => Collapse();
    private void OnKeyDown(object sender, KeyRoutedEventArgs e)
    {
        if (e.Key == Windows.System.VirtualKey.Escape) Collapse();
    }
}
