# Data flow and database design

```mermaid
flowchart LR
  S[Vehicle simulator] -->|QoS 1| B[Mosquitto]
  B -->|fleetlive/demo/v1/frames| F[.NET feed consumer]
  S -. In-memory mode .-> F
  F --> V[Validation and geofence transitions]
  V -->|Write transaction| P[(PostgreSQL)]
  P -->|Restore| M[Ten-minute memory window]
  V -->|After commit| M
  M -->|SSE and history| R[React dashboard]
  R -->|Zone commands| V
```

The simulator and consumer live in the same service. In broker mode the consumer subscribes first and receives published frames through Mosquitto. In standalone mode the simulator submits frames to the same validation method in memory. The simulator advances using Unix seconds so different runs at the same instant produce the same coordinates.

## Persistence

```mermaid
erDiagram
  FRAMES ||--o{ CROSSINGS : records
  FRAMES {
    bigint at_seconds PK
    jsonb vehicles
  }
  CROSSINGS {
    bigint at_seconds PK,FK
    integer vehicle_id PK
    varchar zone_name PK
    boolean entered
  }
  ZONES {
    integer id PK
    varchar name UK
    integer x
    integer y
    integer radius
  }
  FLEET_META {
    boolean singleton PK
  }
```

The [schema](../server/schema.sql) stores a fleet snapshot as one JSONB array. A map refresh consumes that entire array and a selected vehicle uses an in-memory projection. This avoids a separate write per vehicle. A reporting service with long-range queries would benefit from a table partitioned by timestamp with indexed vehicle IDs.

The crossing key prevents duplicate events within a frame. A snapshot of the zone name is retained so deleting a zone does not erase its recent alerts. Frame deletion cascades to crossings. The metadata row distinguishes a fresh database from an intentionally empty zone list.

## Correctness rules

- The default fleet has 200 units, configurable from 1 to 400. Vehicle IDs are contiguous and one-based. Positions are local map meters. Speed is in mph. Headings are degrees clockwise from north.
- The feed accepts strictly increasing timestamps within 15 seconds behind or three seconds ahead of the server clock. A malformed frame is rejected in full. Delivery can be repeated. A broker outage causes retries and the dashboard marks readings stale after 15 seconds.
- The zone test compares squared distance against the squared radius. A point exactly on the circle is inside. Only a change between consecutive observations generates an event. A gap greater than 15 seconds suppresses the comparison. Crossings between two observations can be missed.
- Each update holds a process lock. PostgreSQL writes the frame, transitions and retention changes in a single transaction before the in-memory state is exposed. Running multiple application writers against the same database is unsupported.
- Initial startup generates the prior ten minutes of simulated movement. Startup with recent persisted frames restores them. If the whole window expired, startup reseeds the demo using the saved zones. A restart during an outage can leave gaps until fresh frames arrive.
- Each SSE client receives a snapshot on connection and when telemetry or zones change. Quiet connections receive a heartbeat snapshot after ten seconds. Reconnecting clients get current state, without an event backlog. The alert view retains up to 100 recent crossings.
- The dashboard loads a fixed route for playback. Returning to live switches to the latest vehicle. A request counter prevents a delayed history response from replacing a newer selection.

## API

| Method and path               | Response                                                             |
| ----------------------------- | -------------------------------------------------------------------- |
| GET `/api/health`             | 200 when the latest frame is no older than 15 seconds, otherwise 503 |
| GET `/api/fleet`              | Current timestamp, vehicles, zones and alerts                        |
| GET `/api/live`               | `text/event-stream` with one JSON snapshot per event                 |
| GET `/api/vehicles/1/history` | Oldest-first readings with a timestamp and vehicle, or 404           |
| POST `/api/zones`             | 201 with the created zone, or 400 for an invalid or duplicate zone   |
| DELETE `/api/zones/4`         | 204 if deleted, 404 if absent                                        |

Write calls require `X-FleetLive: dashboard`. That header prevents a plain cross-origin form submission. It grants no identity or access control. The API accepts up to 20 zones with names up to 40 characters.

```sh
curl -N http://127.0.0.1:5000/api/live
curl -X POST http://127.0.0.1:5000/api/zones \
  -H 'Content-Type: application/json' -H 'X-FleetLive: dashboard' \
  -d '{"name":"North yard","x":7900,"y":4550,"radius":650}'
```

## Configuration

| Variable       | Default              | Purpose                                                |
| -------------- | -------------------- | ------------------------------------------------------ |
| VEHICLES       | 200                  | Simulated units, 1–400                                 |
| FLEET_DB       | unset                | Npgsql connection string. An unset value uses memory   |
| MQTT_HOST      | unset                | Broker hostname. An unset value bypasses the broker    |
| MQTT_PORT      | 1883                 | MQTT 3.1.1 TCP listener                                |
| FLEET_PASSWORD | required for Compose | Hexadecimal database password in the ignored .env file |
| RELEASE        | local                | Compose image tag for rollback                         |
