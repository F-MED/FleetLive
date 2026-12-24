import { expect, test } from "@playwright/test";

test("live telemetry, search, playback, zones and export", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.goto("/");
  await expect(page.locator(".row")).toHaveCount(200);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, (i) => i.decode()));
  });
  await page.screenshot({ path: "test-results/dashboard.png" });
  const initial = await page.locator(".timestamp").innerText();
  await expect(page.locator(".timestamp")).not.toHaveText(initial, { timeout: 10000 });
  const search = page.getByRole("searchbox");
  await search.fill("FL-001");
  await expect(page.locator(".row")).toHaveCount(1);
  await page.locator(".row").first().click();
  await page.getByText("Replay route").click();
  await page.getByLabel("Pause").click();
  await page.getByLabel("Route timeline").fill("85");
  await page.screenshot({ path: "test-results/replay.png" });
  await page.getByText("Back to live").click();
  await page.getByLabel("Close details").click();
  await search.fill("");
  await page.getByRole("button", { name: "Geofences", exact: true }).click();
  await page.getByText("New zone").click();
  await page.getByPlaceholder("Distribution center").fill("Field test");
  await page.getByTestId("surface").click({ position: { x: 325, y: 230 } });
  await page.getByText("Save zone").click();
  await expect(page.getByText("Field test", { exact: true }).first()).toBeVisible();
  await page.getByLabel("Delete Field test").click();
  await page.getByText("Delete zone").click();
  await expect(page.getByLabel("Delete Field test")).toHaveCount(0);
  await page.getByRole("button", { name: "Vehicles", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(200);
  const download = page.waitForEvent("download");
  await page.getByText("Export JSON").click();
  expect((await download).suggestedFilename()).toBe("fleet-snapshot.json");
  expect(errors).toEqual([]);
});
test("phone layout and touch controls", async ({ browser, baseURL }) => {
  const p = await browser.newPage({
    baseURL,
    isMobile: true,
    hasTouch: true,
    viewport: { width: 390, height: 844 },
  });
  await p.goto("/");
  await expect(p.locator(".row")).toHaveCount(200);
  await p.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, (i) => i.decode()));
  });
  await p.screenshot({ path: "test-results/mobile.png" });
  await p.locator(".row").first().tap();
  await expect(p.locator(".details")).toBeVisible();
  await p.getByLabel("Close details").tap();
  await p.getByLabel("Map layers").tap();
  await p.getByLabel("Group vehicles").uncheck();
  await expect(p.locator(".marker")).toHaveCount(200);
  await p.getByLabel("Fit fleet").tap();
  expect(await p.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await p.close();
});
