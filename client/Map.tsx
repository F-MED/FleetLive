import { Layers, LocateFixed, MapPin, Minus, Navigation, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { center, group, number, type Point, type Reading, type Vehicle, type Zone } from "./fleet";

type Props = {
  vehicles: Vehicle[];
  zones: Zone[];
  selected?: Vehicle;
  trail: Reading[];
  draft?: Zone;
  moveDraft: (p: Point) => void;
  pick: (id: number) => void;
  focus: Point | null;
  showZones: boolean;
  toggleZones: () => void;
};
export function MapView({
  vehicles,
  zones,
  selected,
  trail,
  draft,
  moveDraft,
  pick,
  focus,
  showZones,
  toggleZones,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; origin: Point; dragged: boolean } | null>(null);
  const [size, resize] = useState({ w: 1050, h: 800 });
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState<Point>(center);
  const [layers, setLayers] = useState(false);
  const [cluster, setCluster] = useState(true);
  useEffect(() => {
    const node = box.current as HTMLDivElement;
    const observer = new ResizeObserver(([r]) =>
      resize({ w: r.contentRect.width, h: r.contentRect.height }),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (focus) {
      setPos(focus);
      setZoom(trail.length ? 1.65 : 2.5);
    }
  }, [focus, trail.length]);
  const scale = Math.min(size.w / 13700, size.h / 10700) * zoom;
  const left = size.w / 2 - pos.x * scale,
    top = size.h / 2 - pos.y * scale;
  const px = (p: Point) => ({ left: left + p.x * scale, top: top + p.y * scale });
  const adjust = (n: number) => setZoom(Math.max(1, Math.min(12, n)));
  const offset = (p: Point) => ({
    x: Math.max(0, Math.min(14520, p.x)),
    y: Math.max(0, Math.min(13320, p.y)),
  });
  const reset = () => {
    setZoom(1);
    setPos(center);
  };
  const groups = group(
    vehicles.filter((v) => v.id !== selected?.id),
    cluster && zoom < 6 ? Math.min(1850, 110 / scale) : 0,
  );
  const route = trail.map((r) => `${r.vehicle.x},${r.vehicle.y}`).join(" ");
  const meters = scale > 0.5 ? 100 : scale > 0.18 ? 250 : 1000;
  return (
    <section className="map" aria-label="Fleet map" ref={box}>
      <div
        className={draft ? "surface draw" : "surface"}
        data-testid="surface"
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY, origin: pos, dragged: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x,
            dy = e.clientY - d.y;
          if (Math.abs(dx) + Math.abs(dy) > 4) {
            d.dragged = true;
            setPos(offset({ x: d.origin.x - dx / scale, y: d.origin.y - dy / scale }));
          }
        }}
        onPointerUp={(e) => {
          if (draft && drag.current && !drag.current.dragged) {
            const rect = e.currentTarget.getBoundingClientRect();
            moveDraft(
              offset({
                x: Math.round((e.clientX - rect.left - left) / scale),
                y: Math.round((e.clientY - rect.top - top) / scale),
              }),
            );
          }
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onWheel={(e) => adjust(zoom * (e.deltaY < 0 ? 1.25 : 0.8))}
      >
        <div className="geo" style={{ left, top, width: 14520 * scale, height: 13320 * scale }}>
          <img src="/sf.svg" alt="San Francisco street map" draggable={false} />
          <svg viewBox="0 0 14520 13320" aria-hidden="true">
            {route && (
              <>
                <polyline points={route} stroke="#fff" strokeWidth={8 / scale} fill="none" />
                <polyline
                  points={route}
                  stroke="#245cf4"
                  strokeWidth={4 / scale}
                  fill="none"
                  strokeLinejoin="round"
                />
              </>
            )}
          </svg>
        </div>
      </div>
      {[...(showZones ? zones : []), ...(draft ? [draft] : [])].map((z) => (
        <div
          key={z.id}
          className={z.id ? "boundary" : "boundary draft"}
          style={{ ...px(z), width: 2 * z.radius * scale, height: 2 * z.radius * scale }}
        >
          <span>{z.name || "New zone"}</span>
        </div>
      ))}
      {!draft &&
        groups.map(({ key, x, y, items }) =>
          items.length === 1 ? (
            <Marker key={key} v={items[0]} point={px({ x, y })} pick={pick} />
          ) : (
            <button
              type="button"
              className="bubble"
              key={key}
              style={px({ x, y })}
              aria-label={`Zoom to ${items.length} vehicles`}
              onClick={() => {
                setPos({ x, y });
                adjust(zoom * 2);
              }}
            >
              {items.length}
            </button>
          ),
        )}
      {selected && !draft && <Marker v={selected} point={px(selected)} pick={pick} active />}
      <div className="city">
        <MapPin size={17} /> San Francisco, CA
      </div>
      <div className="tools">
        <button
          type="button"
          aria-label="Map layers"
          aria-expanded={layers}
          onClick={() => setLayers(!layers)}
        >
          <Layers />
        </button>
        {layers && (
          <div className="layers">
            <strong>Map layers</strong>
            <label>
              <input type="checkbox" checked={showZones} onChange={toggleZones} />
              Geofences
            </label>
            <label>
              <input type="checkbox" checked={cluster} onChange={() => setCluster(!cluster)} />
              Group vehicles
            </label>
          </div>
        )}
      </div>
      <div className="zoom">
        <div>
          <button
            type="button"
            aria-label="Zoom in"
            disabled={zoom >= 12}
            onClick={() => adjust(zoom * 1.5)}
          >
            <Plus />
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            disabled={zoom === 1}
            onClick={() => adjust(zoom / 1.5)}
          >
            <Minus />
          </button>
        </div>
        <button type="button" aria-label="Fit fleet" onClick={reset}>
          <LocateFixed />
        </button>
      </div>
      <div className="scale">
        <span style={{ width: meters * scale }}>{meters === 1000 ? "1 km" : `${meters} m`}</span>
      </div>
      <small className="credit">TIGER/Line · U.S. Census Bureau</small>
    </section>
  );
}
function Marker({
  v,
  point,
  pick,
  active = false,
}: {
  v: Vehicle;
  point: { left: number; top: number };
  pick: (id: number) => void;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      title={number(v.id)}
      className={`marker ${v.status} ${active ? "active" : ""}`}
      style={point}
      aria-label={`Locate ${number(v.id)}`}
      onClick={() => pick(v.id)}
    >
      <Navigation
        size={15}
        strokeWidth={2.4}
        fill="white"
        style={{ transform: `rotate(${v.heading - 45}deg)` }}
      />
      {active && <span>{number(v.id)}</span>}
    </button>
  );
}
