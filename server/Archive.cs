using System.Text.Json;
using Npgsql;

namespace FleetLive;

public record Saved(Batch[] History, Zone[] Zones, Crossing[] Alerts);

public sealed class Archive : IDisposable
{
    private readonly NpgsqlDataSource db;
    public Archive(string connection)
    {
        db = NpgsqlDataSource.Create(connection);
        using var sql = new StreamReader(typeof(Archive).Assembly.GetManifestResourceStream("FleetLive.schema.sql")!);
        using var cmd = db.CreateCommand(sql.ReadToEnd());
        cmd.ExecuteNonQuery();
    }

    private T[] Query<T>(string sql, Func<NpgsqlDataReader, T> read, params object[] values)
    {
        using var cmd = db.CreateCommand(sql);
        foreach (var v in values) cmd.Parameters.AddWithValue(v);
        using var rows = cmd.ExecuteReader();
        List<T> result = [];
        while (rows.Read()) result.Add(read(rows));
        return result.ToArray();
    }

    public Saved? Load(long since)
    {
        if (Query("SELECT singleton FROM fleet_meta", r => r.GetBoolean(0)).Length == 0) return null;
        var frames = Query("SELECT at_seconds,vehicles FROM frames WHERE at_seconds >= $1 ORDER BY at_seconds",
            r => new Batch(r.GetInt64(0), JsonSerializer.Deserialize<Fix[]>(r.GetString(1), Simulator.Json)!), since);
        var zones = Query("SELECT id,name,x,y,radius FROM zones ORDER BY id",
            r => new Zone(r.GetInt32(0), r.GetString(1), r.GetInt32(2), r.GetInt32(3), r.GetInt32(4)));
        var alerts = Query("SELECT at_seconds,vehicle_id,zone_name,entered FROM crossings WHERE at_seconds >= $1 ORDER BY at_seconds DESC,vehicle_id,zone_name LIMIT 100",
            r => new Crossing(r.GetInt64(0), r.GetInt32(1), r.GetString(2), r.GetBoolean(3)), since);
        return new(frames, zones, alerts);
    }

    private static void Execute(NpgsqlConnection conn, string sql, params object[] args)
    {
        using var cmd = new NpgsqlCommand(sql, conn);
        foreach (var value in args) cmd.Parameters.AddWithValue(value);
        cmd.ExecuteNonQuery();
    }
    private static void Frame(NpgsqlConnection conn, Batch b) =>
        Execute(conn, "INSERT INTO frames VALUES($1,$2::jsonb)", b.At, JsonSerializer.Serialize(b.Vehicles, Simulator.Json));
    private static void Events(NpgsqlConnection conn, IEnumerable<Crossing> changes)
    {
        foreach (var c in changes) Execute(conn, "INSERT INTO crossings VALUES($1,$2,$3,$4)", c.At, c.VehicleId, c.Zone, c.Entered);
    }
    private static void ZoneRow(NpgsqlConnection conn, Zone z) =>
        Execute(conn, "INSERT INTO zones VALUES($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING", z.Id, z.Name, z.X, z.Y, z.Radius);

    public void Seed(IEnumerable<Batch> batches, IEnumerable<Zone> zones, IEnumerable<Crossing> events)
    {
        using var conn = db.OpenConnection();
        using var tx = conn.BeginTransaction();
        Execute(conn, "DELETE FROM frames");
        foreach (var z in zones) ZoneRow(conn, z);
        foreach (var frame in batches) Frame(conn, frame);
        Events(conn, events);
        Execute(conn, "INSERT INTO fleet_meta VALUES(true) ON CONFLICT DO NOTHING");
        tx.Commit();
    }
    public void Save(Batch batch, IEnumerable<Crossing> delta)
    {
        using var conn = db.OpenConnection();
        using var tx = conn.BeginTransaction();
        Frame(conn, batch);
        Events(conn, delta);
        Execute(conn, "DELETE FROM frames WHERE at_seconds < $1", batch.At - 600);
        tx.Commit();
    }
    public void Insert(Zone z)
    {
        using var conn = db.OpenConnection();
        ZoneRow(conn, z);
    }
    public void Delete(int id)
    {
        using var conn = db.OpenConnection();
        Execute(conn, "DELETE FROM zones WHERE id=$1", id);
    }
    public void Dispose() => db.Dispose();
}
