# FleetLive

[![Quality](https://github.com/F-MED/FleetLive/actions/workflows/quality.yml/badge.svg)](https://github.com/F-MED/FleetLive/actions/workflows/quality.yml)
[![Security](https://github.com/F-MED/FleetLive/actions/workflows/security.yml/badge.svg)](https://github.com/F-MED/FleetLive/actions/workflows/security.yml)

Track 200 simulated vehicles across San Francisco. Pick a van, scrub through its last ten minutes of driving, then draw a geofence to see which vehicles arrive and leave. The dashboard runs locally with no map token or external tile service.

![FleetLive desktop dashboard with color-coded vehicle markers and neighborhood clusters](docs/dashboard.png)

[Route replay](docs/replay.png) · [Phone layout](docs/mobile.png) · [System and database design](docs/architecture.md) · [Deployment guide](docs/deployment.md)

## Start a demo

Install Node.js 24.15+ in the 24.x series and the .NET 10 SDK. From the repository root, run these commands.

```sh
npm ci --ignore-scripts
npm run build
dotnet run --project server --urls http://127.0.0.1:5000
```

Open **http://127.0.0.1:5000**. This mode uses an in-process feed and memory storage. To work on the UI with hot reload, leave the API running and start `npm run dev` in a second terminal.

### Run with PostgreSQL and MQTT

With Docker Compose v2, generate a local database password and start all three containers. Keep the same password when reusing the volume.

```sh
# Bash, first run only
umask 077
printf 'FLEET_PASSWORD=%s\n' "$(openssl rand -hex 24)" > .env
docker compose up -d --build --wait
```

```powershell
# PowerShell 7, first run only
$secret = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
"FLEET_PASSWORD=$secret" | Set-Content .env
docker compose up -d --build --wait
```

Visit **http://127.0.0.1:5080**. The database and broker stay on an internal network. `docker compose down` stops the stack and preserves the volume.

## A quick tour

1. Search for **FL-001** or a street. Click a vehicle to inspect its model, driver and speed. Use **Replay route** to pause, seek or return to the live feed.
2. Click a blue count to zoom into a group. Toggle individual vehicles and geofence boundaries in **Map layers**.
3. Choose **Geofences → New zone**, tap the map, give the zone a unique name and set a radius between 100 m and 2 km. **Alerts** lists the most recent crossings. Click one to locate the vehicle.
4. Filter by movement status, sort by driver or speed, and export the current selection as JSON. The desktop **Vehicles** tab adds a table view.

## How it works

- **React 19 and TypeScript** render the map, search, replay timeline and live connection status. Native EventSource receives updates without a polling loop.
- **ASP.NET Core 10** generates deterministic positions on 439 street polylines. A sample arrives every three seconds. Vehicles drive, idle and park on a repeating schedule.
- **MQTTnet and Mosquitto** carry complete frames at QoS 1 in the Compose profile. The consumer drops duplicate or stale frames.
- **PostgreSQL 17 and Npgsql** commit frames and crossing events together. History is bounded to ten minutes. A restart reloads recent samples and saved zones.
- **The local basemap** is derived from the U.S. Census Bureau's [2025 TIGER/Line files](https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.html). [Rebuild instructions and credits](docs/map.md) describe the projection, labels and limitations.

## Verification

```sh
dotnet restore FleetLive.slnx --locked-mode
dotnet test tests --no-restore --settings tests/coverage.runsettings --collect:"XPlat Code Coverage" --results-directory TestResults
npx playwright install chromium
npm run verify
```

For full integration coverage, set `TEST_DB` to a disposable PostgreSQL connection with schema creation permission and `TEST_MQTT_PORT` to a local MQTT 3.1.1 broker port before running the .NET tests. Without these variables the two external service cases return early. CI provides both services, checks coverage, runs two Chromium scenarios and restarts the Compose application to verify persistence.

| Local run with both services | Lines     | Branches  |
| ---------------------------- | --------- | --------- |
| C# application, Coverlet     | 289 / 289 | 194 / 194 |
| React and TypeScript, V8     | 237 / 237 | 162 / 162 |

These metrics cover the application modules. They exclude SQL, CSS, generated map data, tests and deployment scripts. The [Quality workflow](.github/workflows/quality.yml) publishes reports and screenshots. The [Security workflow](.github/workflows/security.yml) runs CodeQL plus NuGet and npm audits on changes and daily. Dependabot checks for updates weekly.

## Scope

FleetLive is a single-instance portfolio simulator. Names, assignments and telemetry are fictional. Street segments are traversed in both directions regardless of traffic restrictions. The shared dashboard has no user accounts and all connected viewers can change zones. Keep it on loopback or behind an authenticated proxy. Do not connect it to personal location data.
