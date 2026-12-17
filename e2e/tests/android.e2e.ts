import { test } from "@e2e-dev/mobile";
import { expect } from "e2e";

test.describe("Android Real Device", () => {
  test("launches USTB Manager APK cleanly on connected device", async ({ app }) => {
    await app.open();
    const shotPath = await app.screenshot("android-launch");
    expect(shotPath.length).toBeGreaterThan(0);
  });
});
