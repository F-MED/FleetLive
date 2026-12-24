using System.Text.Json;
using MQTTnet;
using MQTTnet.Formatter;
using MQTTnet.Protocol;

namespace FleetLive;

public sealed class Feed(Fleet fleet, Simulator simulator, IConfiguration config, ILogger<Feed> log) : BackgroundService
{
    public const string Topic = "fleetlive/demo/v1/frames";
    public static long Now => DateTimeOffset.UtcNow.ToUnixTimeSeconds();
    public bool Receive(string text)
    {
        try
        {
            var batch = JsonSerializer.Deserialize<Batch>(text, Simulator.Json);
            return batch != null && fleet.Accept(batch, Now);
        }
        catch (JsonException) { return false; }
    }

    public async Task Pump(string? host, int port, CancellationToken token)
    {
        using var client = new MqttClientFactory().CreateMqttClient();
        if (!string.IsNullOrWhiteSpace(host))
        {
            client.ApplicationMessageReceivedAsync += args =>
            {
                Receive(args.ApplicationMessage.ConvertPayloadToString());
                return Task.CompletedTask;
            };
            var options = new MqttClientOptionsBuilder().WithTcpServer(host, port)
                .WithProtocolVersion(MqttProtocolVersion.V311).Build();
            await client.ConnectAsync(options, token);
            await client.SubscribeAsync(Topic, MqttQualityOfServiceLevel.AtLeastOnce, token);
        }
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(3));
        using var cancel = token.Register(timer.Dispose);
        while (await timer.WaitForNextTickAsync())
        {
            var batch = simulator.Frame(Now);
            if (string.IsNullOrWhiteSpace(host)) fleet.Accept(batch, Now);
            else
            {
                var message = new MqttApplicationMessageBuilder().WithTopic(Topic)
                    .WithQualityOfServiceLevel(MqttQualityOfServiceLevel.AtLeastOnce)
                    .WithPayload(JsonSerializer.SerializeToUtf8Bytes(batch, Simulator.Json)).Build();
                await client.PublishAsync(message, token);
            }
        }
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try { await Pump(config["MQTT_HOST"], config.GetValue("MQTT_PORT", 1883), stoppingToken); }
            catch (Exception ex) when (!stoppingToken.IsCancellationRequested)
            {
                log.LogWarning(ex, "Feed interrupted, reconnecting in 3 seconds");
                try { await Task.Delay(3000, stoppingToken); }
                catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            }
        }
    }
}

