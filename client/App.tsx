import {
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  ChevronRight,
  CircleDashed,
  Clock3,
  Download,
  History,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  Navigation,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  center,
  driver,
  matches,
  model,
  mutate,
  number,
  type Point,
  type Reading,
  type Snapshot,
  states,
  time,
  type Vehicle,
  type Zone,
} from "./fleet";
import { MapView } from "./Map";

const pages = [
  ["Live map", MapIcon],
  ["Vehicles", Truck],
  ["Geofences", CircleDashed],
  ["Alerts", Bell],
] as const;
type Page = (typeof pages)[number][0];
const empty: Snapshot = { at: 0, vehicles: [], zones: [], alerts: [] };
function useFleet() {
  const [data, setData] = useState(empty);
  const [online, setOnline] = useState(false);
  useEffect(() => {
    const source = new EventSource("/api/live");
    let last = 0;
    source.onmessage = (e) => {
      const snapshot: Snapshot = JSON.parse(e.data);
      if (snapshot.at !== last) {
        last = snapshot.at;
        setData(snapshot);
        setOnline(true);
      } else setData(snapshot);
      if (Math.abs(Date.now() / 1000 - last) > 15) setOnline(false);
    };
    source.onerror = () => setOnline(false);
    const interval = setInterval(() => {
      if (Date.now() / 1000 - last > 15) setOnline(false);
    }, 3000);
    return () => {
      clearInterval(interval);
      source.close();
    };
  }, []);
  return { data, online };
}
export default function App() {
  const { data, online } = useFleet();
  const { vehicles, alerts, zones } = data;
  const [page, setPage] = useState<Page>("Live map");
  const [query, search] = useState("");
  const [filter, setFilter] = useState("");
  const [sorting, setSorting] = useState(false);
  const [sort, order] = useState("Vehicle ID");
  const [active, select] = useState(0);
  const [focus, go] = useState<Point | null>(null);
  const [showZones, setZones] = useState(false);
  const [draft, edit] = useState<Zone>();
  const [removing, confirm] = useState<Zone>();
  const [message, notify] = useState("");
  const [trail, replay] = useState<Reading[]>([]);
  const [cursor, seek] = useState(0);
  const [playing, play] = useState(false);
  const request = useRef(0);
  const index = trail[cursor];
  const live = vehicles.find((v) => v.id === active);
  const selected = index?.vehicle ?? live;
  const visible = vehicles
    .filter((v) => matches(v, query, filter))
    .sort((a, b) =>
      sort === "Speed"
        ? b.speed - a.speed
        : sort === "Driver"
          ? driver(a.id).localeCompare(driver(b.id))
          : a.id - b.id,
    );
  const counts = states.map((s) => vehicles.filter((v) => v.status === s).length);
  function stop() {
    request.current++;
    replay([]);
    seek(0);
    play(false);
    notify("");
  }
  function navigate(next: Page) {
    setPage(next);
    select(0);
    edit(undefined);
    confirm(undefined);
    stop();
    setSorting(false);
    if (next === "Geofences") setZones(true);
  }
  function choose(id: number) {
    const v = vehicles.find((item) => item.id === id);
    if (!v) return;
    navigate("Live map");
    select(id);
    go({ x: v.x, y: v.y });
  }
  async function start() {
    const n = ++request.current;
    notify("");
    try {
      const response = await fetch(`/api/vehicles/${active}/history`);
      if (!response.ok) throw Error();
      const points: Reading[] = await response.json();
      if (n !== request.current) return;
      replay(points);
      seek(0);
      play(true);
      const xs = points.map((p) => p.vehicle.x);
      const ys = points.map((p) => p.vehicle.y);
      go({
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        y: (Math.min(...ys) + Math.max(...ys)) / 2,
      });
    } catch {
      if (n === request.current) notify("History unavailable. Try again.");
    }
  }
  useEffect(() => {
    if (!playing) return;
    if (cursor >= trail.length - 1) {
      play(false);
      return;
    }
    const timer = setTimeout(() => seek(cursor + 1), 110);
    return () => clearTimeout(timer);
  }, [playing, trail, cursor]);
  async function save(z: Zone, remove = false) {
    try {
      await mutate(z, remove);
      edit(undefined);
      confirm(undefined);
      notify("");
    } catch (error) {
      notify((error as Error).message);
    }
  }
  function toggle(s: string) {
    setFilter(filter === s ? "" : s);
    select(0);
    stop();
  }
  const alertCount = alerts.length;
  const mapMode = page === "Live map";
  const listMode = mapMode || page === "Vehicles";
  const download = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify({ ...data, vehicles: visible }, null, 2)], {
        type: "application/json",
      }),
    );
    a.download = "fleet-snapshot.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  return (
    <div className={`app ${mapMode ? "live" : ""} ${draft ? "editing" : ""}`}>
      <header>
        <div className="brand">
          <img src="/fleet.svg" width="36" height="36" alt="" />
          Fleet<span>Live</span>
        </div>
        <nav aria-label="Main">
          {pages.map(([p, Icon]) => (
            <button
              type="button"
              key={p}
              aria-current={page === p ? "page" : undefined}
              onClick={() => navigate(p)}
            >
              <Icon />
              {p}
              {p === "Alerts" && alertCount > 0 && <b>{alertCount}</b>}
            </button>
          ))}
        </nav>
        <div className="connection">
          <span className={online ? "good" : "bad"}>
            <i />
            {online ? "Live" : "Reconnecting"}
          </span>
          <span className="timestamp">{data.at ? `${time(data.at)} PT` : "Connecting…"}</span>
        </div>
      </header>
      <main>
        <aside>
          {listMode && (
            <>
              <div className="overview">
                <div className="line">
                  <h1>Fleet overview</h1>
                  <button
                    type="button"
                    title="Export current view"
                    aria-label="Export current view"
                    className="icon"
                    onClick={download}
                  >
                    <Download />
                  </button>
                </div>
                <div className="stats">
                  <button type="button" aria-pressed={!filter} onClick={() => toggle("")}>
                    <strong>{vehicles.length}</strong>
                    <span>All vehicles</span>
                  </button>
                  {states.map((s, i) => (
                    <button
                      type="button"
                      className={s}
                      key={s}
                      aria-pressed={filter === s}
                      onClick={() => toggle(s)}
                    >
                      <strong>{counts[i]}</strong>
                      <span>
                        <i />
                        {s}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="bar">
                  {states.map((s, i) => (
                    <i key={s} className={s} style={{ flex: counts[i] }} />
                  ))}
                </div>
              </div>
              <div className="listing">
                <div className="line">
                  <h2>
                    Vehicles <small>{visible.length}</small>
                  </h2>
                  <button
                    type="button"
                    onClick={() => setSorting(!sorting)}
                    aria-expanded={sorting}
                    className="sort"
                  >
                    <SlidersHorizontal size={15} />
                    Sort by
                  </button>
                </div>
                {sorting && (
                  <div className="sortBy">
                    {["Vehicle ID", "Speed", "Driver"].map((label) => (
                      <button
                        type="button"
                        key={label}
                        aria-pressed={sort === label}
                        onClick={() => {
                          order(label);
                          setSorting(false);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
                <label className="search">
                  <Search />
                  <input
                    type="search"
                    aria-label="Search vehicles"
                    placeholder="Search vehicle, driver or street"
                    value={query}
                    onChange={(e) => {
                      search(e.target.value);
                      select(0);
                      stop();
                    }}
                  />
                </label>
              </div>
              <div className="scroll">
                {!visible.length && (
                  <p className="muted">
                    {data.at ? "No matching vehicles" : "Waiting for telemetry…"}
                  </p>
                )}
                {visible.map((v) => (
                  <button
                    type="button"
                    key={v.id}
                    className={`row ${active === v.id ? "chosen" : ""}`}
                    onClick={() => choose(v.id)}
                  >
                    <span className="truck">
                      <Truck />
                    </span>
                    <span className="info">
                      <strong>{number(v.id)}</strong>
                      <span>{driver(v.id)}</span>
                    </span>
                    <span className="end">
                      <Status v={v} />
                      <span>{v.speed} mph</span>
                    </span>
                    <ChevronRight className="chevron" />
                  </button>
                ))}
              </div>
            </>
          )}
          {page === "Geofences" && (
            <div className="panel scroll">
              <div className="line">
                <h1>Geofences</h1>
                {!draft && (
                  <button
                    className="primary"
                    type="button"
                    onClick={() => {
                      edit({ id: 0, name: "", ...center, radius: 500 });
                      go({ ...center });
                      setZones(true);
                      confirm(undefined);
                      notify("");
                    }}
                  >
                    <Plus />
                    New zone
                  </button>
                )}
              </div>
              {draft ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void save(draft);
                  }}
                >
                  <p>
                    Tap the map to place the center. Vehicles trigger alerts when they cross its
                    boundary.
                  </p>
                  <label>
                    Zone name
                    <input
                      required
                      maxLength={40}
                      value={draft.name}
                      onChange={(e) => edit({ ...draft, name: e.target.value })}
                      placeholder="Distribution center"
                    />
                  </label>
                  <label>
                    Radius · {draft.radius} m
                    <input
                      type="range"
                      min="100"
                      max="2000"
                      step="50"
                      value={draft.radius}
                      onChange={(e) => edit({ ...draft, radius: Number(e.target.value) })}
                    />
                  </label>
                  <div className="actions">
                    <button
                      type="button"
                      onClick={() => {
                        edit(undefined);
                        notify("");
                      }}
                    >
                      Cancel
                    </button>
                    <button type="submit" className="primary">
                      Save zone
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <p>
                    Monitor arrivals and departures at {zones.length} locations. Changes apply to
                    all viewers.
                  </p>
                  {zones.map((z) => (
                    <div key={z.id} className="entry">
                      <button
                        type="button"
                        className="grow"
                        onClick={() => {
                          setZones(true);
                          go({ ...z });
                        }}
                      >
                        <CircleDashed />
                        <span className="info">
                          <strong>{z.name}</strong>
                          <span>{z.radius} m radius</span>
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${z.name}`}
                        onClick={() => {
                          confirm(z);
                          notify("");
                        }}
                        className="icon"
                      >
                        <Trash2 />
                      </button>
                    </div>
                  ))}
                  {removing && (
                    <div className="confirm">
                      Delete {removing.name}?
                      <div className="actions">
                        <button type="button" onClick={() => confirm(undefined)}>
                          Cancel
                        </button>
                        <button
                          type="button"
                          className="danger"
                          onClick={() => save(removing, true)}
                        >
                          Delete zone
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
              {message && <p role="alert">{message}</p>}
            </div>
          )}
          {page === "Alerts" && (
            <div className="panel scroll">
              <h1>Geofence alerts</h1>
              <p>Entries and exits in the last 10 minutes, newest first.</p>
              {!alerts.length && <p>No crossings yet.</p>}
              {alerts.map((a) => (
                <button
                  type="button"
                  key={`${a.at}-${a.zone}-${a.vehicleId}`}
                  className="entry"
                  onClick={() => choose(a.vehicleId)}
                >
                  {a.entered ? <ArrowDownLeft color="#059669" /> : <ArrowUpRight color="#d97706" />}
                  <span className="info">
                    <strong>
                      {number(a.vehicleId)} {a.entered ? "entered" : "left"}
                    </strong>
                    <span>{a.zone}</span>
                  </span>
                  <time>{time(a.at)}</time>
                </button>
              ))}
            </div>
          )}
        </aside>
        {page === "Vehicles" ? (
          <section className="directory">
            <div className="line">
              <h1>Vehicle directory</h1>
              <button type="button" className="primary" onClick={download}>
                <Download />
                Export JSON
              </button>
            </div>
            <table>
              <thead>
                <tr>
                  {["Vehicle", "Driver", "Street", "Status", "Speed"].map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((v) => (
                  <tr key={v.id}>
                    <td>
                      <button type="button" onClick={() => choose(v.id)}>
                        {number(v.id)}
                      </button>
                      <small>{model(v.id)}</small>
                    </td>
                    <td>{driver(v.id)}</td>
                    <td>{v.street}</td>
                    <td>
                      <Status v={v} />
                    </td>
                    <td>{v.speed} mph</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ) : (
          <div className="canvas">
            <MapView
              vehicles={visible}
              zones={zones}
              selected={selected}
              pick={choose}
              trail={trail}
              focus={focus}
              draft={draft}
              moveDraft={(p) => edit(draft && { ...draft, ...p })}
              showZones={showZones}
              toggleZones={() => setZones(!showZones)}
            />
            {selected && (
              <section className="details">
                <div className="line">
                  <div className="vehicle">
                    <span className="truck">
                      <Truck />
                    </span>
                    <div>
                      <h2>{number(selected.id)}</h2>
                      <small>{model(selected.id)}</small>
                    </div>
                  </div>
                  <Status v={selected} />
                  <button
                    type="button"
                    className="icon"
                    aria-label="Close details"
                    onClick={() => navigate("Live map")}
                  >
                    <X />
                  </button>
                </div>
                <div className="facts">
                  <strong>{driver(selected.id)}</strong>
                  <span>
                    <Navigation size={14} />
                    {selected.speed} mph
                  </span>
                </div>
                <p>
                  <MapPin />
                  {selected.street}, San Francisco
                </p>
                {index ? (
                  <div className="playback">
                    <div className="line">
                      <Clock3 />
                      {time(index.at)} PT
                      <button
                        type="button"
                        onClick={() => {
                          stop();
                          if (live) go({ ...live });
                        }}
                      >
                        <Radio />
                        Back to live
                      </button>
                    </div>
                    <div className="actions">
                      <button
                        type="button"
                        aria-label={playing ? "Pause" : "Play"}
                        onClick={() => {
                          if (cursor === trail.length - 1) seek(0);
                          play(!playing);
                        }}
                      >
                        {playing ? (
                          <Pause />
                        ) : cursor === trail.length - 1 ? (
                          <RotateCcw />
                        ) : (
                          <Play />
                        )}
                      </button>
                      <input
                        type="range"
                        aria-label="Route timeline"
                        min={0}
                        max={trail.length - 1}
                        value={cursor}
                        onChange={(e) => {
                          play(false);
                          seek(Number(e.target.value));
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="actions">
                    <button type="button" className="primary" onClick={start}>
                      <History />
                      Replay route
                    </button>
                    <button type="button" onClick={() => go({ ...selected })}>
                      <LocateFixed />
                      Center
                    </button>
                  </div>
                )}
                {message && <p role="alert">{message}</p>}
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
function Status({ v }: { v: Vehicle }) {
  return (
    <span className={`status ${v.status}`}>
      <i />
      {v.status}
    </span>
  );
}
