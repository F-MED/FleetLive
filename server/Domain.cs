using System.Text.Json;

namespace FleetLive;

public record Fix(int Id, double X, double Y, int Heading, int Speed, string Status, string Street);
public record Batch(long At, Fix[] Vehicles);
public record Reading(long At, Fix Vehicle);
public record Zone(int Id, string Name, int X, int Y, int Radius)
{
    public bool Contains(Fix p) => Math.Pow(X - p.X, 2) + Math.Pow(Y - p.Y, 2) <= Radius * Radius;
}
public record Crossing(long At, int VehicleId, string Zone, bool Entered);
public record Overview(long At, Fix[] Vehicles, Zone[] Zones, Crossing[] Alerts);

public sealed record Route(string Street, int[][] Line)
{
    private static double Distance(int[] a, int[] b) =>
        Math.Sqrt(Math.Pow(a[0] - b[0], 2) + Math.Pow(a[1] - b[1], 2));

    private readonly double[] lengths = Line.Zip(Line.Skip(1), Distance).ToArray();
    private readonly double total = Line.Zip(Line.Skip(1), Distance).Sum();

    // Every cycle includes driving, idling and a parked interval. Distance only
    // accumulates during the moving phase, including across day boundaries.
    public Fix Locate(int id, long at)
    {
        var seconds = at + 131L * id;
        var phase = seconds % 600;
        var speed = 16 + id * 13 % 22;
        var driveTime = seconds / 600 * 414 + Math.Min(phase, 414);
        var distance = (driveTime * speed * 0.44704 + id * 109) % (2 * total);
        var returning = distance > total;
        if (returning) distance = 2 * total - distance;
        int index = 0;
        while (index < lengths.Length - 1 && (distance > lengths[index] || lengths[index] == 0))
            distance -= lengths[index++];
        var a = Line[index];
        var b = Line[index + 1];
        double dx = b[0] - a[0], dy = b[1] - a[1];
        var fraction = distance / lengths[index];
        var angle = Math.Atan2(dx, -dy) * 180 / Math.PI;
        var status = phase < 414 ? "Moving" : phase < 516 ? "Idle" : "Parked";
        return new(id, Math.Round(a[0] + dx * fraction, 1), Math.Round(a[1] + dy * fraction, 1),
            ((int)Math.Round(angle) + (returning ? 540 : 360)) % 360,
            phase < 414 ? speed : 0, status, Street);
    }
}

public sealed class Simulator
{
    public static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private readonly Route[] routes;
    public Simulator(int count)
    {
        if (count is < 1 or > 400) throw new ArgumentOutOfRangeException(nameof(count));
        var all = JsonSerializer.Deserialize<Route[]>(File.ReadAllText(
            Path.Combine(AppContext.BaseDirectory, "routes.json")), Json)!;
        routes = Enumerable.Range(0, count).Select(i => all[i * 137 % all.Length]).ToArray();
    }
    public Batch Frame(long at) => new(at, routes.Select((r, i) => r.Locate(i + 1, at)).ToArray());
}

public sealed class Fleet
{
    private readonly object gate = new();
    private readonly Queue<Batch> history = new();
    private readonly List<Crossing> alerts = [];
    private readonly List<Zone> zones = [];
    private readonly Archive? storage;
    private Batch last = new(0, []);
    private int nextId;

    public Fleet(Simulator simulator, long now, Archive? archive = null)
    {
        storage = archive;
        var restored = storage?.Load(now - 600);
        zones.AddRange(restored?.Zones ?? [
            new(1,"Mission hub", 9010, 7060, 730),
            new(2,"Marina depot", 6670, 2040, 610),
            new(3,"SoMa warehouse", 10200, 4990, 520)
        ]);
        nextId = zones.Select(z => z.Id).DefaultIfEmpty().Max() + 1;
        if (restored != null)
        {
            foreach (var batch in restored.History) history.Enqueue(batch);
            alerts.AddRange(restored.Alerts);
            if (history.Count > 0) last = history.Last();
        }
        if (last.At == 0)
        {
            for (var at = now - 600; at <= now; at += 3)
                Append(simulator.Frame(at), false);
            storage?.Seed(history, zones, alerts);
        }
    }

    public bool Accept(Batch batch, long now)
    {
        lock (gate)
        {
            if (batch.At <= last.At || batch.At < now - 15 || batch.At > now + 3 ||
                batch.Vehicles is not { Length: > 0 and <= 400 } ||
                batch.Vehicles.Where((v, i) => v == null || v.Id != i + 1 ||
                    !(v.X is >= 0 and <= 14520 && v.Y is >= 0 and <= 13320) ||
                    v.Heading is < 0 or >= 360 || v.Speed is < 0 or > 120 ||
                    v.Status is not ("Moving" or "Idle" or "Parked") ||
                    string.IsNullOrWhiteSpace(v.Street) || v.Street.Length > 100).Any()) return false;
            Append(batch, true);
            return true;
        }
    }

    private void Append(Batch batch, bool persist)
    {
        List<Crossing> delta = [];
        // A long outage cannot establish when, or whether, a boundary was crossed.
        if (batch.At - last.At <= 15)
            foreach (var (before, after) in last.Vehicles.Zip(batch.Vehicles))
            {
                foreach (var zone in zones)
                {
                    var inside = zone.Contains(after);
                    if (zone.Contains(before) != inside)
                        delta.Add(new(batch.At, after.Id, zone.Name, inside));
                }
            }
        // Commit before publication. Failed writes leave the last visible state intact.
        if (persist) storage?.Save(batch, delta);
        alerts.InsertRange(0, delta);
        alerts.RemoveAll(c => c.At < batch.At - 600);
        if (alerts.Count > 100) alerts.RemoveRange(100, alerts.Count - 100);
        history.Enqueue(batch);
        while (history.Peek().At < batch.At - 600) history.Dequeue();
        last = batch;
    }

    public Overview Snapshot()
    {
        lock (gate) return new(last.At, last.Vehicles, zones.ToArray(), alerts.ToArray());
    }

    public Reading[] Trail(int id)
    {
        lock (gate)
            return history.Where(b => id > 0 && id <= b.Vehicles.Length)
                .Select(b => new Reading(b.At, b.Vehicles[id - 1])).ToArray();
    }

    public Zone? Add(Zone z)
    {
        lock (gate)
        {
            if (zones.Count >= 20 || string.IsNullOrWhiteSpace(z.Name) || z.Name.Length > 40 ||
                z.X is < 0 or > 14520 || z.Y is < 0 or > 13320 || z.Radius is < 100 or > 2000 ||
                zones.Any(other => string.Equals(other.Name, z.Name.Trim(), StringComparison.OrdinalIgnoreCase)))
                return null;
            var zone = z with { Id = nextId++, Name = z.Name.Trim() };
            storage?.Insert(zone);
            zones.Add(zone);
            return zone;
        }
    }

    public bool Remove(int id)
    {
        lock (gate)
        {
            storage?.Delete(id);
            return zones.RemoveAll(z => z.Id == id) > 0;
        }
    }
}

