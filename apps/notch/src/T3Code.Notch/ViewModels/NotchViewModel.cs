using System.Collections.ObjectModel;
using System.ComponentModel;
using System.Runtime.CompilerServices;
using Microsoft.UI.Dispatching;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Media;
using T3Code.Notch.Models;
using T3Code.Notch.Services;

namespace T3Code.Notch.ViewModels;

public sealed class NotchViewModel : INotifyPropertyChanged
{
    private const int CollapsedLimit = 3;
    private readonly T3CodeNotchClient _client;
    private readonly DispatcherQueue _dispatcher = DispatcherQueue.GetForCurrentThread();
    private readonly Dictionary<string, NotchSessionStatus> _previousStatuses = new(StringComparer.Ordinal);
    private T3CodeConnectionState _connectionState = T3CodeConnectionState.Connecting;
    private SessionItem? _selectedSession;
    private int _overflowCount;

    public ObservableCollection<SessionItem> Sessions { get; } = [];
    public ObservableCollection<SessionItem> CollapsedSessions { get; } = [];
    public string Header =>
        Sessions.Count == 0
            ? "No active agents"
            : $"{Sessions.Count} session{(Sessions.Count == 1 ? string.Empty : "s")}";

    public string ConnectionText => _connectionState switch
    {
        T3CodeConnectionState.Connecting => "Connecting to T3 Code",
        T3CodeConnectionState.Connected => "Connected",
        T3CodeConnectionState.Reconnecting => "Reconnecting",
        T3CodeConnectionState.VersionMismatch => "Version mismatch",
        _ => "T3 Code offline"
    };

    /// <summary>Primary collapsed-pill label when no sessions are active.</summary>
    public string CollapsedStatusText => _connectionState switch
    {
        T3CodeConnectionState.Connecting => "Connecting…",
        T3CodeConnectionState.Connected => "Ready",
        T3CodeConnectionState.Reconnecting => "Reconnecting…",
        T3CodeConnectionState.VersionMismatch => "Version mismatch",
        _ => "Offline"
    };

    public SolidColorBrush ConnectionStatusBrush => new(ConnectionStatusColor(_connectionState));

    public bool IsConnected => _connectionState == T3CodeConnectionState.Connected;
    public string OverflowText => _overflowCount > 0 ? $"+{_overflowCount}" : string.Empty;
    public bool HasOverflow => _overflowCount > 0;
    public SessionItem? SelectedSession { get => _selectedSession; set => Set(ref _selectedSession, value); }

    public NotchViewModel(T3CodeNotchClient client)
    {
        _client = client;
        client.SnapshotReceived += (_, snapshot) => _dispatcher.TryEnqueue(() => Apply(snapshot));
        client.ConnectionStateChanged += (_, state) => _dispatcher.TryEnqueue(() =>
        {
            _connectionState = state;
            if (state != T3CodeConnectionState.Connected) ClearSessions();
            Notify(nameof(ConnectionText));
            Notify(nameof(CollapsedStatusText));
            Notify(nameof(ConnectionStatusBrush));
            Notify(nameof(IsConnected));
        });
    }

    private void Apply(NotchSnapshot snapshot)
    {
        var incoming = snapshot.Sessions.OrderByDescending(Priority).ThenByDescending(x => x.UpdatedAt).ToArray();
        Sessions.Clear();
        foreach (var session in incoming) Sessions.Add(new(session));
        CollapsedSessions.Clear();
        var collapsed = Sessions.Take(CollapsedLimit).ToArray();
        for (var i = 0; i < collapsed.Length; i++)
        {
            collapsed[i].ShowTrailingDivider = i < collapsed.Length - 1;
            CollapsedSessions.Add(collapsed[i]);
        }
        _overflowCount = Math.Max(0, Sessions.Count - CollapsedLimit);
        Notify(nameof(Header));
        Notify(nameof(OverflowText));
        Notify(nameof(HasOverflow));

        foreach (var session in incoming)
        {
            var wasAttention = _previousStatuses.TryGetValue(session.Id, out var previous) && IsAttention(previous);
            if (IsAttention(session.Status) && !wasAttention)
                AttentionRequested?.Invoke(this, Sessions.First(x => x.Id == session.Id));
            _previousStatuses[session.Id] = session.Status;
        }
        foreach (var removed in _previousStatuses.Keys.Except(incoming.Select(x => x.Id)).ToArray()) _previousStatuses.Remove(removed);
    }

    private void ClearSessions()
    {
        Sessions.Clear();
        CollapsedSessions.Clear();
        _overflowCount = 0;
        _previousStatuses.Clear();
        Notify(nameof(Header));
        Notify(nameof(OverflowText));
        Notify(nameof(HasOverflow));
    }

    public void Open(SessionItem item) => _client.OpenSession(item.Model);
    public void OpenT3Code() => _client.OpenT3Code();
    private static bool IsAttention(NotchSessionStatus status) => status is NotchSessionStatus.Permission or NotchSessionStatus.Question or NotchSessionStatus.Failed or NotchSessionStatus.NeedsAttention;
    private static int Priority(NotchSession session) => session.Status switch
    {
        NotchSessionStatus.Failed => 5,
        NotchSessionStatus.Permission => 4,
        NotchSessionStatus.Question => 3,
        NotchSessionStatus.NeedsAttention => 2,
        NotchSessionStatus.Completed => 1,
        _ => 0
    };

    private static Windows.UI.Color ConnectionStatusColor(T3CodeConnectionState state) => state switch
    {
        T3CodeConnectionState.Connected => Windows.UI.Color.FromArgb(255, 52, 211, 153),
        T3CodeConnectionState.Connecting or T3CodeConnectionState.Reconnecting => Windows.UI.Color.FromArgb(255, 218, 119, 87),
        T3CodeConnectionState.VersionMismatch => Windows.UI.Color.FromArgb(255, 245, 158, 11),
        _ => Windows.UI.Color.FromArgb(255, 139, 139, 147)
    };

    public event EventHandler<SessionItem>? AttentionRequested;
    public event PropertyChangedEventHandler? PropertyChanged;
    private void Notify([CallerMemberName] string? name = null) => PropertyChanged?.Invoke(this, new(name));
    private void Set<T>(ref T field, T value, [CallerMemberName] string? name = null) { if (EqualityComparer<T>.Default.Equals(field, value)) return; field = value; Notify(name); }
}

public sealed class SessionItem(NotchSession model) : INotifyPropertyChanged
{
    private bool _showTrailingDivider = true;
    public NotchSession Model { get; } = model;
    public string Id => Model.Id;
    public string Title => Model.Title;
    public string Activity => Model.ActivityText;
    public string CollapsedLabel
    {
        get
        {
            if (Model.Attention is { } attention)
            {
                var prefix = attention.Kind.ToLowerInvariant() switch
                {
                    "permission" => "Needs help",
                    "question" => "Needs help",
                    "failure" => "Failed",
                    _ => "Attention"
                };
                var detail = FirstNonEmpty(attention.Summary, Activity, Title);
                return string.IsNullOrWhiteSpace(detail) ? prefix : $"{prefix} · {Truncate(detail, 42)}";
            }

            return FirstNonEmpty(Activity, Title, "Working…");
        }
    }
    public string Metadata => string.Join(" · ", new[] { Model.ProjectName, Model.Model }.Where(x => !string.IsNullOrWhiteSpace(x)));
    public string Elapsed { get { var span = (Model.CompletedAt ?? DateTimeOffset.UtcNow) - (Model.StartedAt ?? Model.UpdatedAt); return span.TotalHours >= 1 ? $"{(int)span.TotalHours}h {span.Minutes}m" : span.TotalMinutes >= 1 ? $"{(int)span.TotalMinutes}m" : $"{Math.Max(0, (int)span.TotalSeconds)}s"; } }
    public string LogoUri => $"ms-appx:///Assets/Providers/{ProviderAsset(Model.Provider)}.svg";
    public SolidColorBrush StatusBrush => new(StatusColor(Model.Status));
    public string StatusLabel => Model.Status.ToString();
    public string ActionLabel => Model.Status is NotchSessionStatus.Permission or NotchSessionStatus.Question or NotchSessionStatus.NeedsAttention ? "Review" : "Open";
    public bool ShowTrailingDivider
    {
        get => _showTrailingDivider;
        set
        {
            if (_showTrailingDivider == value) return;
            _showTrailingDivider = value;
            PropertyChanged?.Invoke(this, new(nameof(ShowTrailingDivider)));
            PropertyChanged?.Invoke(this, new(nameof(DividerWidth)));
            PropertyChanged?.Invoke(this, new(nameof(DividerMargin)));
        }
    }
    public double DividerWidth => ShowTrailingDivider ? 1 : 0;
    public Thickness DividerMargin => ShowTrailingDivider ? new Thickness(10, 0, 10, 0) : new Thickness(0);

    public event PropertyChangedEventHandler? PropertyChanged;

    private static string FirstNonEmpty(params string?[] values) =>
        values.FirstOrDefault(value => !string.IsNullOrWhiteSpace(value))?.Trim() ?? string.Empty;

    private static string Truncate(string value, int max)
    {
        var trimmed = value.Trim();
        return trimmed.Length <= max ? trimmed : $"{trimmed[..(max - 1)].TrimEnd()}…";
    }

    private static string ProviderAsset(string provider)
    {
        provider = provider.ToLowerInvariant();
        return provider.Contains("claude") ? "claude"
            : provider.Contains("cursor") ? "cursor"
            : provider.Contains("opencode") ? "opencode"
            : provider.Contains("t3") ? "t3code"
            : "openai";
    }

    private static Windows.UI.Color StatusColor(NotchSessionStatus status) => status switch
    {
        NotchSessionStatus.Thinking => Windows.UI.Color.FromArgb(255, 195, 194, 149),
        NotchSessionStatus.Working or NotchSessionStatus.Running or NotchSessionStatus.Starting => Windows.UI.Color.FromArgb(255, 218, 119, 87),
        NotchSessionStatus.Permission or NotchSessionStatus.Question or NotchSessionStatus.NeedsAttention or NotchSessionStatus.Waiting => Windows.UI.Color.FromArgb(255, 245, 158, 11),
        NotchSessionStatus.Failed => Windows.UI.Color.FromArgb(255, 248, 113, 113),
        NotchSessionStatus.Completed => Windows.UI.Color.FromArgb(255, 52, 211, 153),
        _ => Windows.UI.Color.FromArgb(255, 139, 139, 147)
    };
}
