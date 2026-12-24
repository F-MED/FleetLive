using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.DependencyInjection;
using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using FleetLive;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Xunit;

public sealed class Tests
{
    const long Start = 1700000000;
    readonly Simulator sim = new(12);
    static Fix Car(int x, int id = 1) => new(id, x, 500, 170, 31, "Moving", "Test Road");

    [Fact]
    public async Task StaleSnapshotsAndAlertLimit()
    {
        var stale = new Fleet(sim, Feed.Now - 60);
        await using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b => b.ConfigureServices(services => services.AddSingleton(stale)));
        using var client = factory.CreateClient();
        Assert.Equal(HttpStatusCode.ServiceUnavailable, (await client.GetAsync("/api/health")).StatusCode);
        var f = new Fleet(sim, Start);
        f.Add(new(0, "Warehouse", 500, 500, 100));
        for (int i = 1; i <= 120; i++)
            Assert.True(f.Accept(new(Start + i, [Car(i % 2 == 1 ? 500 : 800)]), Start + i));
        Assert.Equal(100, f.Snapshot().Alerts.Length);
        Assert.Equal(Start + 120, f.Snapshot().Alerts.First().At);
    }

    [Fact]
    public void RepeatableSimulationHasBoundedPositionsAndAllStates()
    {
        Assert.Throws<ArgumentOutOfRangeException>(() => new Simulator(0));
        Assert.Throws<ArgumentOutOfRangeException>(() => new Simulator(401));
        var source = new Simulator(400);
        var points = source.Frame(Start).Vehicles;
        Assert.Equal(points, source.Frame(Start).Vehicles);
        Assert.Equal(3, points.Select(p => p.Status).Distinct().Count());
        Assert.All(points, p =>
        {
            Assert.InRange(p.X, 0, 14520); Assert.InRange(p.Y, 0, 13320);
            Assert.InRange(p.Heading, 0, 359);
            Assert.Equal(p.Speed > 0, p.Status == "Moving");
        });
        var route = new Route("A", [[10, 20], [10, 20], [10, 100]]);
        Assert.All(Enumerable.Range(0, 100), i => Assert.InRange(route.Locate(1, Start + i).Y, 20, 100));
    }

    [Fact]
    public void CrossingsUseInclusiveBoundaryAndDoNotRepeat()
    {
        var f = new Fleet(sim, Start);
        Assert.Null(f.Add(new(0, "  ", 5, 5, 150)));
        Assert.Null(f.Add(new(0, new string('a', 41), 5, 5, 150)));
        Assert.Null(f.Add(new(0, " mission HUB ", 5, 5, 150)));
        foreach (var z in new Zone[] { new(0, "a", -1, 0, 100), new(0, "a", 14521, 0, 100), new(0, "a", 0, -1, 100), new(0, "a", 0, 13321, 100), new(0, "a", 0, 0, 99), new(0, "a", 0, 0, 2001) }) Assert.Null(f.Add(z));
        Zone zone = Assert.IsType<Zone>(f.Add(new(0, " Zone ", 500, 500, 100)));
        Assert.Equal("Zone", zone.Name);
        int i = 0;
        foreach (var x in new[] { 399, 400, 500, 600, 601 })
        {
            var time = Start + ++i;
            Assert.True(f.Accept(new(time, [Car(x)]), time));
            Assert.False(f.Accept(new(time, [Car(x)]), time));
        }
        Assert.Equal(new[] { false, true }, f.Snapshot().Alerts.Where(a => a.Zone == "Zone").Select(a => a.Entered));
        Assert.True(f.Remove(zone.Id)); Assert.False(f.Remove(zone.Id));
        for (int n = 0; n < 17; n++) Assert.NotNull(f.Add(new(0, "N" + n, 500, 500, 100)));
        Assert.Null(f.Add(new(0, "Full", 500, 500, 100)));
        Assert.True(f.Accept(new(Start + 700, [Car(500)]), Start + 700));
        Assert.Single(f.Trail(1)); Assert.Empty(f.Trail(0)); Assert.Empty(f.Trail(2));
        Assert.Empty(f.Snapshot().Alerts);
    }

    [Fact]
    public void RejectsInvalidBatchesBeforeMutation()
    {
        var f = new Fleet(sim, Start);
        Assert.False(f.Accept(new(Start + 1, []), Start));
        Assert.False(f.Accept(new(Start + 1, new Fix[401]), Start));
        Assert.False(f.Accept(new(Start + 1, [Car(1)]), Start + 60));
        Assert.False(f.Accept(new(Start + 4, [Car(1)]), Start));
        var a = Car(1);
        foreach (var item in new Fix[]{null!,Car(1,2),Car(-1),Car(14521),a with {Y=-1},a with {Y=13321},
            a with {Heading=-1},a with {Heading=360},a with {Speed=-1},a with {Speed=121},
            a with {Status="xyz"},a with {Street=""},a with {Street=new string('x',101)}})
            Assert.False(f.Accept(new(Start + 1, [item]), Start + 1));
        Assert.Equal(Start, f.Snapshot().At);
        var feed = new Feed(new Fleet(sim, Feed.Now - 10), sim, new ConfigurationBuilder().Build(), NullLogger<Feed>.Instance);
        Assert.False(feed.Receive("{")); Assert.False(feed.Receive("null"));
        Assert.True(feed.Receive(JsonSerializer.Serialize(sim.Frame(Feed.Now))));
    }

    [Fact]
    public async Task HttpAndStream()
    {
        await using var factory = new WebApplicationFactory<Program>();
        using var client = factory.CreateClient();
        Assert.True((await client.GetAsync("/api/health")).IsSuccessStatusCode);
        var data = await client.GetFromJsonAsync<Overview>("/api/fleet");
        Assert.Equal(200, data!.Vehicles.Length);
        Assert.NotEmpty((await client.GetFromJsonAsync<Reading[]>("/api/vehicles/1/history"))!);
        Assert.Equal(HttpStatusCode.NotFound, (await client.GetAsync("/api/vehicles/900/history")).StatusCode);
        var z = new Zone(0, "new depot", 5000, 5000, 150);
        Assert.Equal(HttpStatusCode.Forbidden, (await client.PostAsJsonAsync("/api/zones", z)).StatusCode);
        client.DefaultRequestHeaders.Add("X-FleetLive", "dashboard");
        var created = await client.PostAsJsonAsync("/api/zones", z);
        Assert.Equal(HttpStatusCode.Created, created.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/api/zones", z)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await client.DeleteAsync(created.Headers.Location)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await client.DeleteAsync(created.Headers.Location)).StatusCode);
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(15));
        using var stream = await client.GetStreamAsync("/api/live", timeout.Token);
        using var reader = new StreamReader(stream);
        var line = await reader.ReadLineAsync(timeout.Token);
        Assert.StartsWith("data:", line);
        do { line = await reader.ReadLineAsync(timeout.Token); } while (string.IsNullOrEmpty(line));
        Assert.StartsWith("data:", line);
    }

    [Fact]
    public async Task PostgresRestartAndRollback()
    {
        var connection = Environment.GetEnvironmentVariable("TEST_DB");
        if (string.IsNullOrEmpty(connection)) return;
        using var conn = new NpgsqlConnection(connection);
        conn.Open();
        var schema = "test_" + Guid.NewGuid().ToString("N");
        using var create = new NpgsqlCommand($"CREATE SCHEMA {schema}", conn);
        create.ExecuteNonQuery();
        try
        {
            var cs = new NpgsqlConnectionStringBuilder(connection) { SearchPath = schema, Pooling = false }.ConnectionString;
            using (var archive = new Archive(cs))
            {
                var f = new Fleet(sim, Start, archive);
                Assert.True(f.Remove(1));
                Assert.NotNull(f.Add(new(0, "Bay", 500, 500, 100)));
                Assert.True(f.Accept(new(Start + 3, [Car(500)]), Start + 3));
                Assert.Throws<PostgresException>(() => archive.Save(new(Start + 4, [Car(501)]), [new(Start + 4, 500, "Bay", false)]));
            }
            using var restored = new Archive(cs);
            var again = new Fleet(sim, Start + 6, restored);
            Assert.Equal(Start + 3, again.Snapshot().At);
            Assert.Contains(again.Snapshot().Alerts, a => a.Zone == "Bay" && a.Entered);
            Assert.DoesNotContain(again.Snapshot().Zones, z => z.Id == 1);
            var later = new Fleet(sim, Start + 1000, restored);
            Assert.Contains(later.Snapshot().Zones, z => z.Name == "Bay");
            await using var factory = new WebApplicationFactory<Program>().WithWebHostBuilder(b => b.UseSetting("FLEET_DB", cs));
            using var client = factory.CreateClient();
            var snapshot = await client.GetFromJsonAsync<Overview>("/api/fleet");
            Assert.Contains(snapshot!.Zones, z => z.Name == "Bay");
        }
        finally
        {
            using var cleanup = new NpgsqlCommand($"DROP SCHEMA {schema} CASCADE", conn);
            cleanup.ExecuteNonQuery();
        }
    }

    [Fact]
    public async Task ConnectionFailureIsRetried()
    {
        var config = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?> { ["MQTT_HOST"] = "127.0.0.1", ["MQTT_PORT"] = "invalid" }).Build();
        using var feed = new Feed(new Fleet(sim, Start), sim, config, NullLogger<Feed>.Instance);
        await feed.StartAsync(default);
        await Task.Delay(3300);
        Assert.False(feed.ExecuteTask!.IsCompleted);
        await feed.StopAsync(default);
    }
    [Fact]
    public async Task MqttRoundTrip()
    {
        var port = Environment.GetEnvironmentVariable("TEST_MQTT_PORT");
        if (string.IsNullOrEmpty(port)) return;
        var f = new Fleet(sim, Feed.Now);
        var start = f.Snapshot().At;
        var feed = new Feed(f, sim, new ConfigurationBuilder().Build(), NullLogger<Feed>.Instance);
        using var cancellation = new CancellationTokenSource(TimeSpan.FromSeconds(12));
        var pump = feed.Pump("127.0.0.1", int.Parse(port), cancellation.Token);
        while (!pump.IsCompleted && f.Snapshot().At == start) await Task.Delay(3300);
        cancellation.Cancel();
        await pump;
        Assert.True(f.Snapshot().At > start);
    }
}




