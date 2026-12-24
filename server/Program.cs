using System.Runtime.CompilerServices;
using System.Text.Json;
using FleetLive;

var builder = WebApplication.CreateBuilder(args);
var config = builder.Configuration;
builder.Services.AddSingleton(new Simulator(config.GetValue("VEHICLES", 200)));
if (config["FLEET_DB"] is { Length: > 0 } connection)
    builder.Services.AddSingleton(_ => new Archive(connection));
builder.Services.AddSingleton(s => new Fleet(s.GetRequiredService<Simulator>(), Feed.Now, s.GetService<Archive>()));
builder.Services.AddHostedService<Feed>();
builder.WebHost.ConfigureKestrel(o => o.Limits.MaxRequestBodySize = 4096);
var app = builder.Build();
app.Use(async (ctx, next) =>
{
    ctx.Response.Headers.ContentSecurityPolicy = "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'";
    ctx.Response.Headers.XContentTypeOptions = "nosniff";
    if (ctx.Request.Method is "POST" or "DELETE" && ctx.Request.Headers["X-FleetLive"] != "dashboard")
    {
        ctx.Response.StatusCode = 403;
        return;
    }
    await next();
});
app.UseDefaultFiles();
app.UseStaticFiles();
app.MapGet("/api/health", (Fleet fleet) => Feed.Now - fleet.Snapshot().At <= 15
    ? Results.Ok(new { ok = true }) : Results.StatusCode(503));
app.MapGet("/api/fleet", (Fleet fleet) => fleet.Snapshot());
app.MapGet("/api/vehicles/{id:int}/history", (Fleet fleet, int id) =>
    fleet.Trail(id) is { Length: > 0 } trail ? Results.Ok(trail) : Results.NotFound());
app.MapPost("/api/zones", (Fleet fleet, Zone zone) =>
    fleet.Add(zone) is Zone saved ? Results.Created("/api/zones/" + saved.Id, saved)
    : Results.BadRequest(new { error = "Use a unique name, valid map location and 100–2,000 m radius. Maximum 20 zones." }));
app.MapDelete("/api/zones/{id:int}", (Fleet fleet, int id) =>
    fleet.Remove(id) ? Results.NoContent() : Results.NotFound());
app.MapGet("/api/live", (Fleet fleet, CancellationToken ct) =>
    TypedResults.ServerSentEvents(Updates(fleet, ct)));
app.Run();

static async IAsyncEnumerable<string> Updates(Fleet fleet, [EnumeratorCancellation] CancellationToken token)
{
    using var timer = new PeriodicTimer(TimeSpan.FromSeconds(1));
    using var cancel = token.Register(timer.Dispose);
    Overview? previous = null;
    int quiet = 0;
    do
    {
        var data = fleet.Snapshot();
        if (previous?.At != data.At || !previous.Zones.SequenceEqual(data.Zones) || ++quiet >= 10)
        {
            yield return JsonSerializer.Serialize(data, Simulator.Json);
            previous = data;
            quiet = 0;
        }
    } while (await timer.WaitForNextTickAsync());
}
public partial class Program { }


