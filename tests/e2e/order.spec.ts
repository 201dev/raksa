import { expect, test } from "@playwright/test";
for (const width of [360, 1280]) {
  test("simulasi margin " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    const slider = page.getByRole("slider", { name: "Total HPP" });
    await expect(slider).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    await page.screenshot({
      path: "test-results/" + width + ".png",
      fullPage: true,
    });
    await slider.press("End");
    await expect(page.getByText("Margin di bawah target")).toBeVisible();
    await page.getByText("Reset").click();
    await expect(slider).toHaveValue("9300000");
    await page.getByText("Panduan").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByText("Panduan")).toBeFocused();
  });
}
