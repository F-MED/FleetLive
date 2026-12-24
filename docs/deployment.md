# FleetLive deployment runbook

Deploy the demo to one Linux VM with Docker Compose v2, persistent local disk and an authenticated HTTPS reverse proxy. A single app instance owns the simulator, live window and zone command lock. Short maintenance windows are expected.

## Prepare a release

1. Check the commit's Quality and Security runs. Open the code-scanning results as well as the dependency audit artifacts. The smoke test uses an isolated Compose project and a disposable zone. Only run it against a test stack.
2. Point a DNS name to the VM. Restrict inbound traffic to HTTPS, the HTTP redirect and administrator access. Do not publish PostgreSQL or MQTT ports.
3. Clone a reviewed commit and follow the [Compose setup](../README.md) to initialize `.env`. Use a fresh random hexadecimal password for the database, keep the file outside version control and limit it to the deploy account. Preserve the same credentials during image upgrades. Changing the environment alone does not rotate an existing PostgreSQL volume's password.
4. Install certificates with renewal and set up the Nginx password file or equivalent identity proxy. Customize [nginx.conf](../deploy/nginx.conf) and validate with `nginx -t`. Disable proxy buffering so browsers receive each event promptly. Every authenticated viewer can edit shared zones.

## Build and start

```sh
export COMPOSE_PROJECT_NAME=fleetlive
export RELEASE=$(git rev-parse --short=12 HEAD)
docker compose config --quiet
docker compose build --pull app
docker compose up -d --no-build --wait --wait-timeout 90
docker compose ps
curl --retry 10 --retry-connrefused --retry-delay 2 -fsS http://127.0.0.1:5080/api/health
```

The .NET container runs as a non-root user. The broker accepts anonymous connections only on the private Compose network. Allow only trusted containers to join that network. For off-host devices, require TLS, individual broker identities and topic ACLs before ingestion. The included simulator has no device enrollment protocol.

Confirm a browser can sign in through HTTPS. In two tabs, watch the timestamp update and add a zone. Both tabs should show it. Reload and check that a vehicle's history is available. Remove the test zone. Save the commit, app image ID, base image digests and release time in the deployment record.

## Monitor and recover

- Monitor the age of the latest frame, HTTP status, broker reconnects, PostgreSQL disk usage and restarts. `/api/health` returns 503 when a frame is more than 15 seconds old. Check the timestamps in `/api/fleet` as well. The simulator preloads a window on first boot.
- Use `docker compose logs --tail 100 app broker postgres` to diagnose startup, subscription and database errors. Keep logs access-controlled.
- Back up PostgreSQL before upgrades and daily. Store protected copies off-host. For example, in a protected Bash session run the following commands.

```sh
umask 077
docker compose exec -T postgres pg_dump -U fleet -Fc fleetlive > "fleet-$(date -u +%Y%m%dT%H%M%S).dump"
```

- Test restoration to a separate database with `pg_restore --exit-on-error`. Check the zone list and recent frames. Only ten minutes of history are retained by design. Older restored frames will be replaced by a new simulated window.
- For a failed rollout, stop ingress and set `RELEASE` to the prior retained image tag. Run `docker compose up -d --no-build --wait app`. Recheck timestamps and zones before reopening the proxy. If a future schema change is incompatible, restore into a fresh volume first and preserve the failed database. Never roll back a PostgreSQL major version by mounting a newer data directory in an older container.
- The current schema initializes an empty store. Version future migrations and rehearse upgrades in staging. A multi-instance design needs a single telemetry writer, cross-instance event distribution and coordinated zone edits.
