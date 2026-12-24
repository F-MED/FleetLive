import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import App from "./App";
import { driver, group, type Snapshot, type Vehicle } from "./fleet";

let source: Stream;
class Stream {
  onmessage!: (e: { data: string }) => void;
  onerror!: () => void;
  constructor() {
    source = this;
  }
  close = vi.fn();
}
const v: Vehicle = {
  id: 1,
  x: 6000,
  y: 5000,
  heading: 45,
  speed: 25,
  status: "Moving",
  street: "Market St",
};
const data: Snapshot = {
  at: 1800000000,
  vehicles: [
    v,
    { ...v, id: 2, x: 6010, speed: 0, status: "Idle" },
    { ...v, id: 3, x: 9000, speed: 0, status: "Parked" },
  ],
  alerts: [
    { at: 1800000000, vehicleId: 1, entered: true, zone: "Marina" },
    { at: 1799999997, vehicleId: 2, entered: false, zone: "Market" },
    { at: 1799999994, vehicleId: 8, entered: false, zone: "Old" },
  ],
  zones: [{ id: 1, name: "Marina", x: 6500, y: 6000, radius: 450 }],
};
const emit = (payload = data) => act(() => source.onmessage({ data: JSON.stringify(payload) }));
const el = (q: string) => document.querySelector(q) as HTMLElement;
const click = (q: string) => fireEvent.click(el(q));
const label = (name: string) => fireEvent.click(screen.getByLabelText(name));
const text = (s: string) => fireEvent.click(screen.getByText(s));
const step = async (ms = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
const mock = vi.fn();
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(data.at * 1000);
  vi.stubGlobal("EventSource", Stream);
  vi.stubGlobal("fetch", mock);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private cb: (x: unknown[]) => void) {}
      observe() {
        this.cb([{ contentRect: { width: 1150, height: 800 } }]);
      }
      disconnect() {}
    },
  );
  vi.stubGlobal("PointerEvent", MouseEvent);
  HTMLElement.prototype.setPointerCapture = vi.fn();
  URL.createObjectURL = vi.fn(() => "blob:test");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  mock.mockReset();
});
test("bootstrap mounts, goes stale, reconnects, and closes the stream", async () => {
  document.body.innerHTML = '<div id="root"></div>';
  await act(async () => {
    await import("./main");
  });
  expect(screen.getByText("Waiting for telemetry…")).toBeTruthy();
  emit();
  expect(el(".good")).toBeTruthy();
  act(() => source.onerror());
  emit({ ...data, at: data.at + 3 });
  expect(el(".good")).toBeTruthy();
  await step(21000);
  expect(el(".bad")).toBeTruthy();
  emit();
  emit();
  expect(el(".bad")).toBeTruthy();
  document.body.replaceChildren();
});
test("counts, search, filters, sort modes, exports, directory and alerts", async () => {
  const root = render(<App />);
  emit();
  expect(document.querySelectorAll(".row")).toHaveLength(3);
  click(".stats .Moving");
  expect(document.querySelectorAll(".row")).toHaveLength(1);
  click(".stats .Moving");
  click(".stats button");
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "unknown" } });
  expect(screen.getByText("No matching vehicles")).toBeTruthy();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "market" } });
  for (const mode of ["Driver", "Speed", "Vehicle ID"]) {
    text("Sort by");
    text(mode);
  }
  label("Export current view");
  await step(1000);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test");
  click("nav button:nth-child(2)");
  expect(document.querySelectorAll("tbody tr")).toHaveLength(3);
  click("td button");
  expect(el(".details").textContent).toContain(driver(1));
  text("Center");
  label("Close details");
  click("nav button:last-child");
  click(".entry:last-child");
  expect(el(".details")).toBeNull();
  click(".entry");
  expect(el(".details")).toBeTruthy();
  click("nav button:last-child");
  emit({ ...data, alerts: [] });
  expect(screen.getByText("No crossings yet.")).toBeTruthy();
  root.unmount();
  expect(source.close).toHaveBeenCalled();
});
test("map groups, layers, drag, wheel and selection", () => {
  render(<App />);
  emit();
  expect(group(data.vehicles, 1000)[0].items).toHaveLength(2);
  click(".bubble");
  label("Map layers");
  label("Group vehicles");
  label("Geofences");
  expect(el(".boundary")).toBeTruthy();
  label("Zoom in");
  label("Zoom out");
  label("Fit fleet");
  const surface = screen.getByTestId("surface");
  fireEvent.pointerMove(surface);
  fireEvent.pointerDown(surface, { clientX: 0, clientY: 0 });
  fireEvent.pointerMove(surface, { clientX: 200, clientY: 120 });
  fireEvent.pointerCancel(surface);
  fireEvent.pointerDown(surface);
  fireEvent.pointerMove(surface);
  fireEvent.pointerUp(surface);
  for (const deltaY of [-1, -1, -1, -1, -1, 1]) fireEvent.wheel(surface, { deltaY });
  for (let i = 0; i < 6; i++) label("Zoom in");
  label("Locate FL-003");
  expect(el(".details").textContent).toContain(driver(3));
  click(".marker.active");
});
test("draft, position, save, validation, confirmation and delete", async () => {
  render(<App />);
  emit();
  text("Geofences");
  click(".grow");
  label("Delete Marina");
  text("Cancel");
  text("New zone");
  text("Cancel");
  text("New zone");
  fireEvent.change(screen.getByPlaceholderText("Distribution center"), {
    target: { value: "New yard" },
  });
  fireEvent.change(screen.getByRole("slider"), { target: { value: 650 } });
  const surface = screen.getByTestId("surface");
  fireEvent.pointerDown(surface);
  fireEvent.pointerMove(surface, { clientX: 100 });
  fireEvent.pointerUp(surface);
  fireEvent.pointerDown(surface, { clientX: 200, clientY: 300 });
  fireEvent.pointerUp(surface, { clientX: 200, clientY: 300 });
  mock.mockResolvedValueOnce({ ok: false });
  text("Save zone");
  await step();
  expect(screen.getByRole("alert").textContent).toContain("unique");
  mock.mockResolvedValueOnce({ ok: true });
  text("Save zone");
  await step();
  const request = JSON.parse(mock.mock.calls[1][1].body);
  expect(request.radius).toBe(650);
  expect(request.x).not.toBe(7060);
  label("Delete Marina");
  mock.mockResolvedValueOnce({ ok: false });
  text("Delete zone");
  await step();
  expect(screen.getByRole("alert").textContent).toContain("unavailable");
  mock.mockResolvedValueOnce({ ok: true });
  text("Delete zone");
  await step();
  expect(mock).toHaveBeenLastCalledWith(
    "/api/zones/1",
    expect.objectContaining({ method: "DELETE" }),
  );
});
test("playback advances, pauses, seeks, finishes and restores live positions", async () => {
  render(<App />);
  emit();
  click(".row");
  mock.mockResolvedValueOnce({ ok: false });
  text("Replay route");
  await step();
  expect(screen.getByRole("alert").textContent).toContain("unavailable");
  const points = [0, 1, 2].map((i) => ({
    at: data.at + i * 3,
    vehicle: { ...v, x: v.x + i * 50 },
  }));
  mock.mockResolvedValue({ ok: true, json: async () => points });
  text("Replay route");
  await step();
  label("Pause");
  label("Play");
  await step(110);
  const slider = screen.getByLabelText("Route timeline") as HTMLInputElement;
  expect(slider.value).toBe("1");
  await step(110);
  expect(slider.value).toBe("2");
  label("Play");
  expect(slider.value).toBe("0");
  fireEvent.change(slider, { target: { value: "2" } });
  text("Back to live");
  expect(screen.getByText("Replay route")).toBeTruthy();
  text("Replay route");
  label("Close details");
  await step();
  expect(el(".details")).toBeNull();
  click(".row");
  text("Replay route");
  await step();
  emit({ ...data, vehicles: [] });
  text("Back to live");
  expect(el(".details")).toBeNull();
  emit();
  click(".row");
  mock.mockRejectedValueOnce(Error());
  text("Replay route");
  label("Close details");
  await step();
});
