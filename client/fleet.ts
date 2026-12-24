export type Status = "Moving" | "Idle" | "Parked";
export type Vehicle = {
  id: number;
  x: number;
  y: number;
  heading: number;
  speed: number;
  status: Status;
  street: string;
};
export type Zone = { id: number; name: string; x: number; y: number; radius: number };
export type Crossing = { at: number; vehicleId: number; zone: string; entered: boolean };
export type Snapshot = { at: number; vehicles: Vehicle[]; zones: Zone[]; alerts: Crossing[] };
export type Reading = { at: number; vehicle: Vehicle };
export type Point = { x: number; y: number };
export const states: Status[] = ["Moving", "Idle", "Parked"];
export const number = (id: number) => `FL-${String(id).padStart(3, "0")}`;
export const model = (id: number) =>
  [
    "Ford Transit",
    "Mercedes Sprinter",
    "Ram ProMaster",
    "Ford F-150",
    "Toyota Tacoma",
    "Nissan NV200",
  ][(id - 1) % 6];
export const driver = (id: number) => {
  const names =
    "James Sofia Marcus Emma Rafael Amelia Jack Daniel Leo Olivia Liam Mia Amir Ella Ethan Zara Lucas Noah Ava Chloe".split(
      " ",
    );
  const family = "Carter Chen Davis Silva Patel Wilson Torres Jones Baker Wong".split(" ");
  return `${names[(id - 1) % names.length]} ${family[(Math.floor((id - 1) / 20) + id - 1) % family.length]}`;
};
export const time = (unix: number) =>
  new Date(unix * 1000).toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZone: "America/Los_Angeles",
  });
export function matches(v: Vehicle, q: string, status: string) {
  const text = [number(v.id), driver(v.id), v.street, model(v.id)].join(" ").toLowerCase();
  return (!status || status === v.status) && text.includes(q.trim().toLowerCase());
}
export const center = { x: 7060, y: 5710 };
export function group(vehicles: Vehicle[], unit: number) {
  const cells = new Map<string, Vehicle[]>();
  for (const v of vehicles) {
    const key = unit ? `${Math.floor(v.x / unit)},${Math.floor(v.y / unit)}` : String(v.id);
    const cell = cells.get(key) ?? [];
    cell.push(v);
    cells.set(key, cell);
  }
  return Array.from(cells.entries()).map(([key, items]) => ({
    key,
    items,
    x: items.reduce((sum, v) => sum + v.x, 0) / items.length,
    y: items.reduce((sum, v) => sum + v.y, 0) / items.length,
  }));
}
export async function mutate(zone: Zone, remove: boolean) {
  const response = await fetch(`/api/zones${remove ? `/${zone.id}` : ""}`, {
    method: remove ? "DELETE" : "POST",
    headers: { "Content-Type": "application/json", "X-FleetLive": "dashboard" },
    body: remove ? undefined : JSON.stringify(zone),
  });
  if (!response.ok)
    throw Error(
      remove
        ? "Zone unavailable. Refresh and try again."
        : "Choose a unique zone name. Up to 20 zones allowed.",
    );
}
