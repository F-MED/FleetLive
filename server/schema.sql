CREATE TABLE IF NOT EXISTS frames (
    at_seconds bigint PRIMARY KEY CHECK(at_seconds > 0),
    vehicles jsonb NOT NULL CHECK(jsonb_typeof(vehicles) = 'array'
        AND jsonb_array_length(vehicles) BETWEEN 1 AND 400)
);
CREATE TABLE IF NOT EXISTS zones (
    id integer PRIMARY KEY,
    name varchar(40) NOT NULL,
    x integer NOT NULL CHECK(x BETWEEN 0 AND 14520),
    y integer NOT NULL CHECK(y BETWEEN 0 AND 13320),
    radius integer NOT NULL CHECK(radius BETWEEN 100 AND 2000)
);
CREATE UNIQUE INDEX IF NOT EXISTS zone_name ON zones(lower(name));
CREATE TABLE IF NOT EXISTS crossings (
    at_seconds bigint REFERENCES frames(at_seconds) ON DELETE CASCADE,
    vehicle_id integer NOT NULL CHECK(vehicle_id BETWEEN 1 AND 400),
    zone_name varchar(40) NOT NULL,
    entered boolean NOT NULL,
    PRIMARY KEY(at_seconds, vehicle_id, zone_name)
);
CREATE INDEX IF NOT EXISTS crossings_vehicle ON crossings(vehicle_id, at_seconds DESC);
CREATE TABLE IF NOT EXISTS fleet_meta (singleton boolean PRIMARY KEY CHECK(singleton));

