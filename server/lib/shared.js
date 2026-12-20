// Loads the site's own js/config.js and js/core.js so the server prices
// stays and applies the cancellation policy with exactly the same code
// the browser uses. One source of truth for prices.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

export const SITE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export function loadShared() {
  const context = vm.createContext({ window: {}, console });
  for (const file of ["js/config.js", "js/core.js"]) {
    vm.runInContext(fs.readFileSync(path.join(SITE_ROOT, file), "utf8"), context, { filename: file });
  }
  return context.window.PJ;
}
