import { test, expect } from "@playwright/test";
import { getState } from "./helpers/state";
import { setAuthToken } from "./helpers/auth";

test("optional per-pool names, Home-only encouragement, and permanent dismissal", async ({ page }) => {
  const { auth_token, scored_week } = getState().test;
  await setAuthToken(page, auth_token);
  const headers = { Authorization: `Bearer ${auth_token}` };
  const banner = page.getByText("Help your pool recognize you", { exact: true });

  await page.goto("/");
  await expect(page.getByText("Welcome to _Test FE League")).toBeVisible();
  await expect(banner).toHaveCount(0); // Existing and new pools start with prompting off.
  await page.goto("/admin/settings");
  const promptSwitch = page.getByRole("switch", { name: "Encourage members to add a display name" });
  await expect(promptSwitch).not.toBeChecked();
  await promptSwitch.check();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();

  try {
    await page.goto("/");
    await expect(banner).toBeVisible();
    await page.getByRole("button", { name: "Add display name", exact: true }).click();
    const settings = page.getByRole("dialog", { name: "Display name", exact: true });
    await expect(settings.getByText("Leave blank to stay unnamed.")).toBeVisible();
    await page.screenshot({ path: test.info().outputPath("display-name-settings.png"), animations: "disabled" });
    await expect(settings.getByText(/Applies only to/)).toHaveCount(0); // Single-pool user.
    await settings.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(banner).toBeVisible();
    await page.goto("/picks-and-results");
    await expect(page.locator("table")).toBeVisible();
    await expect(banner).toHaveCount(0);
    await page.goto("/");
    await expect(banner).toBeVisible();
    await page.getByRole("button", { name: "Don’t ask again in this pool", exact: true }).click();
    await expect(banner).toHaveCount(0);
    await page.reload();
    await expect(page.getByText("Welcome to _Test FE League")).toBeVisible();
    await expect(banner).toHaveCount(0);

    // Dismissal does not prevent editing later through the avatar menu.
    await page.getByRole("button", { name: "Open user menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Display name…", exact: true }).click();
    await settings.getByRole("textbox", { name: "Display name (optional)", exact: true }).fill("  Chris M.  ");
    await settings.getByRole("button", { name: "Save", exact: true }).click();
    await expect(settings).toHaveCount(0);
    const me = await page.request.get("http://localhost:8000/auth/me", { headers });
    expect((await me.json()).display_name).toBe("Chris M.");

    for (const route of ["/picks-and-results", "/year-to-date"]) {
      // Real development data may contain only a partly scored week, which YTD correctly omits.
      if (route === "/year-to-date") {
        await page.route("**/schedule/current_week", (request) => request.fulfill({ json: { week: scored_week, status: "final", any_locked: true } }));
      }
      await page.goto(route);
      await page.getByRole("button", { name: "1 _TestFE", exact: true }).click();
      const people = page.getByRole("dialog", { name: "Person managing _TestFE", exact: true });
      await expect(people.getByText("Chris M.", { exact: true })).toBeVisible();
      await page.screenshot({ path: test.info().outputPath(route === "/year-to-date" ? "ytd-names.png" : "results-names.png"), animations: "disabled" });
      await people.getByRole("button", { name: "Close people", exact: true }).click();
    }

    await page.goto("/");
    await page.getByRole("button", { name: "Open user menu", exact: true }).click();
    await page.getByRole("menuitem", { name: "Display name…", exact: true }).click();
    await expect(settings.getByRole("textbox")).toHaveValue("Chris M.");
    await settings.getByRole("textbox").fill("   ");
    await settings.getByRole("button", { name: "Save", exact: true }).click();
    await expect(settings).toHaveCount(0);
    await page.reload();
    await expect(page.getByText("Welcome to _Test FE League")).toBeVisible();
    await expect(banner).toHaveCount(0);
    await page.goto("/picks-and-results");
    await expect(page.locator("table")).toBeVisible();
    await expect(page.getByRole("button", { name: "1 _TestFE", exact: true })).toHaveCount(0);
  } finally {
    await page.request.patch("http://localhost:8000/admin/league", { headers, data: { display_name_prompt_enabled: false } });
    await page.request.put("http://localhost:8000/me/display-name", { headers, data: { display_name: "" } });
  }
});

test("mobile multi-pool settings explain scope and popovers list multiple shared names", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setAuthToken(page, getState().test.auth_token);
  await page.addInitScript(() => localStorage.setItem("pp_color_mode", "light"));
  await page.route("**/auth/me", async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    me.available_tenants.push({ ...me.available_tenants[0], tenant_id: -1, name: "Other Pool" });
    await route.fulfill({ json: me });
  });
  await page.route("**/players/display-names", (route) => route.fulfill({ json: [{ pigeon_number: 1, display_names: ["Jamie R.", "Sam T."] }] }));
  await page.goto("/");
  await page.getByRole("button", { name: "Open user menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Display name…", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Display name", exact: true });
  await expect(settings.getByText("Applies only to _Test FE League.", { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("mobile-settings.png"), animations: "disabled" });
  await settings.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.goto("/picks-and-results");
  await page.getByRole("button", { name: "1 _TestFE", exact: true }).click();
  const people = page.getByRole("dialog", { name: "People managing _TestFE", exact: true });
  await expect(people.getByText("Jamie R.", { exact: true })).toBeVisible();
  await expect(people.getByText("Sam T.", { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("mobile-results.png"), animations: "disabled" });
  await page.keyboard.press("Escape");
  await expect(people).toHaveCount(0);
});
