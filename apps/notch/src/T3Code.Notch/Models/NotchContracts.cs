using System.Text.Json.Serialization;

namespace T3Code.Notch.Models;

public sealed record NotchStreamFrame
{
    public required string Type { get; init; }
    public required NotchSnapshot Snapshot { get; init; }
}

public sealed record NotchSnapshot
{
    public int Version { get; init; }
    public long Sequence { get; init; }
    public IReadOnlyList<NotchSession> Sessions { get; init; } = [];
    public DateTimeOffset UpdatedAt { get; init; }
}

public sealed record NotchSession
{
    public required string Id { get; init; }
    public required string EnvironmentId { get; init; }
    public required string Provider { get; init; }
    public string? Model { get; init; }
    public string? ProjectName { get; init; }
    public required string Title { get; init; }
    public required string ActivityText { get; init; }
    [JsonConverter(typeof(JsonStringEnumConverter<NotchSessionStatus>))]
    public required NotchSessionStatus Status { get; init; }
    public DateTimeOffset? StartedAt { get; init; }
    public DateTimeOffset UpdatedAt { get; init; }
    public DateTimeOffset? CompletedAt { get; init; }
    public bool Unread { get; init; }
    public NotchAttention? Attention { get; init; }
    public required string DeepLink { get; init; }
}

public sealed record NotchAttention(string Kind, string Summary);

public enum NotchSessionStatus
{
    [JsonStringEnumMemberName("starting")] Starting,
    [JsonStringEnumMemberName("thinking")] Thinking,
    [JsonStringEnumMemberName("working")] Working,
    [JsonStringEnumMemberName("running")] Running,
    [JsonStringEnumMemberName("waiting")] Waiting,
    [JsonStringEnumMemberName("needs_attention")] NeedsAttention,
    [JsonStringEnumMemberName("permission")] Permission,
    [JsonStringEnumMemberName("question")] Question,
    [JsonStringEnumMemberName("completed")] Completed,
    [JsonStringEnumMemberName("failed")] Failed
}

public enum T3CodeConnectionState { Connecting, Connected, Reconnecting, Offline, VersionMismatch }
