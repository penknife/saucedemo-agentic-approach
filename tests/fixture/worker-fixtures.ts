import { test as base } from "@playwright/test";
import * as fs from "fs";
import * as path from "path";
import type { WorkerFixtures } from "./types";
import { LoginPage } from "../../pages/login";
import { getSauceDemoPassword, getEnv } from "./env";
import { BASE_URL } from "../../playwright.config";

const AUTH_DIR = path.join(process.cwd(), ".auth");

/**
 * Worker-level fixture layer.
 *
 * Owns authentication: each worker lazily ensures it has a valid, logged-in
 * session and exposes the path to its saved storage state. Login lives here
 * (not in a global setup step) so the suite is self-healing — a missing or
 * stale `.auth/state-{index}.json` is repaired automatically instead of
 * failing every test in the worker.
 */
export const testWithWorkerStorage = base.extend<{}, WorkerFixtures>({
  workerStorageState: [
    async ({ browser }, use, workerInfo) => {
      const fileName = path.join(
        AUTH_DIR,
        `state-${workerInfo.parallelIndex}.json`,
      );

      // Seed a context with any previously saved session, then verify it by
      // visiting a protected page. SauceDemo is a client-side SPA that does NOT
      // redirect unauthenticated visits away from "/inventory.html" — the URL
      // stays put and it silently renders the login form instead. So the URL
      // can't tell us whether the session is valid; check for the login form
      // itself. (Exception to the "no isVisible() forwarding" rule: this is a
      // one-off auth probe, not a page object method.)
      const context = await browser.newContext({
        storageState: fs.existsSync(fileName) ? fileName : undefined,
        baseURL: BASE_URL,
      });
      const page = await context.newPage();
      const loginPage = new LoginPage(page);

      await loginPage.goto("/inventory.html");

      const isLoggedIn = !(await loginPage.loginButtonLocator.isVisible());
      if (!isLoggedIn) {
        const password = getSauceDemoPassword();
        if (!password) {
          throw new Error(
            "SAUCE_DEMO_PASSWORD is required to authenticate the worker session",
          );
        }
        const username = getEnv("STANDARD_USER") || "standard_user";
        await loginPage.login(username, password);
        // Confirm login succeeded before persisting state.
        await page.waitForURL("**/inventory.html");
      }

      fs.mkdirSync(AUTH_DIR, { recursive: true });
      await context.storageState({ path: fileName });
      await context.close();

      await use(fileName);
    },
    { scope: "worker" },
  ],

  // Override Playwright's built-in storageState fixture with the per-worker path
  storageState: ({ workerStorageState }, use) => use(workerStorageState),
});
