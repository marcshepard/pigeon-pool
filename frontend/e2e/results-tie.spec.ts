import { expect, test } from "@playwright/test";
import { getState } from "./helpers/state";
import { setAuthToken } from "./helpers/auth";

test("Results displays imported ties without changing cached Analytics or YTD", async ({ page }) => {
  await setAuthToken(page, getState().test.auth_token);
  const games = [
    { game_id: 507, home_abbr: "NYJ", away_abbr: "NE", home_score: 34, away_score: 0, kickoff_at: "2026-12-27T18:00:00Z" },
    { game_id: 508, home_abbr: "ARI", away_abbr: "NO", home_score: 132, away_score: 0, kickoff_at: "2026-12-27T21:00:00Z" },
    { game_id: 509, home_abbr: "DET", away_abbr: "CHI", home_score: 7, away_score: 0, kickoff_at: "2026-12-29T01:00:00Z" },
  ];
  const picks = [48, 16].flatMap(pn => games.map((game, index) => ({
    ...game, week_number: 16, status: "final", pigeon_number: pn,
    pigeon_name: pn === 48 ? "HWH" : "ehowells", picked_home: true,
    predicted_margin: pn === 16 ? 0 : [0, 1, 7][index], has_pick: pn === 48,
  })));
  const leaderboard = [
    { pigeon_number: 48, pigeon_name: "HWH", week_number: 16, score: 172, rank: 32, points: 32 },
    { pigeon_number: 16, pigeon_name: "ehowells", week_number: 16, score: 800, rank: 68, points: 68 },
  ];
  await page.route("**/schedule/current_week", route => route.fulfill({ json: { week: 16, status: "final", any_locked: true } }));
  await page.route("**/results/weeks/16/picks", route => route.fulfill({ json: picks }));
  await page.route("**/results/weeks/16/leaderboard", route => route.fulfill({ json: leaderboard }));
  await page.route("**/results/leaderboard", route => route.fulfill({ json: leaderboard }));
  await page.route("**/players/display-names", route => route.fulfill({ json: [] }));

  await page.goto("/analytics");
  await expect(page.locator("tbody tr")).toHaveCount(3);
  const yourPicksBefore = await page.locator("table").innerText();
  await page.getByRole("tab", { name: /top \d+/i }).click();
  await expect(page.locator("table")).toBeVisible();
  const top5Before = await page.locator("table").innerText();
  const bestBefore = await page.getByText(/Your best possible rank:/).innerText();

  await page.getByRole("button", { name: "Year-to-Date", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  const ytdBefore = await page.locator("table").innerText();

  await page.getByRole("button", { name: "Picks and Results", exact: true }).click();
  const hwh = page.locator("tbody tr").filter({ hasText: "48 HWH" });
  await expect(hwh.getByText("TIE (41)", { exact: true })).toBeVisible();
  await expect(hwh.locator("td").nth(1)).toHaveText("172");
  await expect(hwh.locator("td").nth(2)).toHaveText("32");
  const absent = page.locator("tbody tr").filter({ hasText: "16 ehowells" });
  await expect(absent.locator("td").nth(1)).toHaveText("—");
  expect((await absent.locator("td").allTextContents()).slice(3).every(text => text.trim() === "")).toBe(true);
  await page.screenshot({ path: test.info().outputPath("results-tie.png"), fullPage: true });

  // SPA navigation retains the same shared cache, exercising cross-page isolation.
  await page.getByRole("button", { name: "Analytics", exact: true }).click();
  await expect(page.locator("table")).toHaveText(yourPicksBefore, { useInnerText: true });
  await page.getByRole("tab", { name: /top \d+/i }).click();
  await expect(page.locator("table")).toHaveText(top5Before, { useInnerText: true });
  await expect(page.getByText(/Your best possible rank:/)).toHaveText(bestBefore);
  await page.getByRole("button", { name: "Year-to-Date", exact: true }).click();
  await expect(page.locator("table")).toHaveText(ytdBefore, { useInnerText: true });
});
