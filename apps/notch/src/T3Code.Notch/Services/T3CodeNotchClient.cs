using System.Net.Http.Headers;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using T3Code.Notch.Models;

namespace T3Code.Notch.Services;

public sealed class T3CodeConnectionOptions
{
    public Uri? HttpBaseUri { get; } = Uri.TryCreate(Environment.GetEnvironmentVariable("T3_NOTCH_HTTP_BASE_URL"), UriKind.Absolute, out var value) ? value : null;
    public string? BearerToken { get; } = Environment.GetEnvironmentVariable("T3_NOTCH_BEARER_TOKEN");
    public string Scheme { get; } = Environment.GetEnvironmentVariable("T3_NOTCH_DESKTOP_SCHEME") ?? "t3code";
    public bool IsConfigured => HttpBaseUri is not null && !string.IsNullOrWhiteSpace(BearerToken);
}

public sealed class T3CodeNotchClient(T3CodeConnectionOptions options, ILogger<T3CodeNotchClient> logger) : BackgroundService
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web) { PropertyNameCaseInsensitive = true };
    public event EventHandler<NotchSnapshot>? SnapshotReceived;
    public event EventHandler<T3CodeConnectionState>? ConnectionStateChanged;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (!options.IsConfigured)
        {
            PublishState(T3CodeConnectionState.Offline);
            return;
        }

        var attempt = 0;
        while (!stoppingToken.IsCancellationRequested)
        {
            PublishState(attempt == 0 ? T3CodeConnectionState.Connecting : T3CodeConnectionState.Reconnecting);
            try
            {
                await ConnectOnceAsync(stoppingToken).ConfigureAwait(false);
                attempt = 0;
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { return; }
            catch (NotSupportedException exception)
            {
                logger.LogError(exception, "T3 Code notch protocol version mismatch.");
                PublishState(T3CodeConnectionState.VersionMismatch);
                return;
            }
            catch (Exception exception)
            {
                logger.LogWarning(exception, "T3 Code notch connection lost.");
                PublishState(T3CodeConnectionState.Offline);
            }
            attempt++;
            await Task.Delay(TimeSpan.FromMilliseconds(Math.Min(10_000, 500 * Math.Pow(2, Math.Min(attempt, 5)))), stoppingToken).ConfigureAwait(false);
        }
    }

    private async Task ConnectOnceAsync(CancellationToken token)
    {
        var ticket = await IssueWebSocketTicketAsync(token).ConfigureAwait(false);
        var builder = new UriBuilder(options.HttpBaseUri!)
        {
            Scheme = options.HttpBaseUri!.Scheme == "https" ? "wss" : "ws",
            Path = "/api/notch/ws",
            Query = $"wsTicket={Uri.EscapeDataString(ticket)}"
        };
        using var socket = new ClientWebSocket();
        await socket.ConnectAsync(builder.Uri, token).ConfigureAwait(false);
        PublishState(T3CodeConnectionState.Connected);

        var buffer = new byte[16 * 1024];
        while (socket.State == WebSocketState.Open && !token.IsCancellationRequested)
        {
            using var message = new MemoryStream();
            WebSocketReceiveResult result;
            do
            {
                result = await socket.ReceiveAsync(buffer, token).ConfigureAwait(false);
                if (result.MessageType == WebSocketMessageType.Close) return;
                message.Write(buffer, 0, result.Count);
            } while (!result.EndOfMessage);
            var frame = JsonSerializer.Deserialize<NotchStreamFrame>(message.ToArray(), JsonOptions);
            if (frame is null || !frame.Type.Equals("snapshot", StringComparison.Ordinal)) continue;
            if (frame.Snapshot.Version != 1) throw new NotSupportedException($"Unsupported notch protocol version {frame.Snapshot.Version}.");
            SnapshotReceived?.Invoke(this, frame.Snapshot);
        }
    }

    private async Task<string> IssueWebSocketTicketAsync(CancellationToken token)
    {
        using var http = new HttpClient { BaseAddress = options.HttpBaseUri };
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", options.BearerToken);
        using var response = await http.PostAsync("/api/auth/websocket-ticket", null, token).ConfigureAwait(false);
        response.EnsureSuccessStatusCode();
        using var json = JsonDocument.Parse(await response.Content.ReadAsStreamAsync(token).ConfigureAwait(false));
        return json.RootElement.GetProperty("ticket").GetString() ?? throw new InvalidDataException("T3 Code returned an empty WebSocket ticket.");
    }

    public void OpenSession(NotchSession session)
    {
        var path = session.DeepLink.StartsWith('/') ? session.DeepLink : $"/{session.DeepLink}";
        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo($"{options.Scheme}://app{path}") { UseShellExecute = true });
    }

    public void OpenT3Code() => System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo($"{options.Scheme}://app/") { UseShellExecute = true });
    private void PublishState(T3CodeConnectionState state) => ConnectionStateChanged?.Invoke(this, state);
}
