// The add-on's browser check: serves the built test Storybook, opens stories, and checks what the Scout panel shows.
// Run with `yarn workspace @scoutui/storybook-addon test:browser`. Screenshots go to test-storybook/dist/shots.
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../test-storybook/dist/", import.meta.url));
const shots = join(root, "shots");
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/")).replace(/^(\.\.[/\\])+/, "");
  const file = join(root, path.endsWith("/") ? `${path}index.html` : path);
  if (!file.startsWith(root)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" }).end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
await mkdir(shots, { recursive: true });

const failures = [];
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "✓" : "✗"} ${name}${ok || !detail ? "" : `\n    ${detail}`}`);
  if (!ok) failures.push(name);
};

const browser = await chromium.launch();
const consoleLines = [];
async function openPanel(page, storyId) {
  await page.goto(`${base}/?path=/story/${storyId}`);
  const tab = page.getByRole("tab", { name: /Scout/ });
  try {
    await tab.waitFor({ timeout: 20_000 });
  } catch (error) {
    await page.screenshot({ path: join(shots, "no-scout-tab.png") });
    throw new Error(`No Scout tab on ${storyId}. Tabs: ${(await page.getByRole("tab").allInnerTexts()).join(" | ")}. Console: ${consoleLines.slice(-8).join(" / ")}`, { cause: error });
  }
  await tab.click();
  await page.getByTestId("scout-panel").waitFor({ timeout: 10_000 });
  await page.waitForTimeout(500);
  return page.getByTestId("scout-panel");
}

try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => consoleLines.push(`${m.type()}: ${m.text().slice(0, 200)}`));

  // A · Usage, on PIE's Button.
  let panel = await openPanel(page, "components-button--primary");
  let header = await page.getByTestId("scout-header").innerText();
  check("Button: header names the package and its uses", header.includes("@justeattakeaway/pie-button") && header.includes("133 uses in 3 repos"), header);
  const coverageLine = await page.getByTestId("scout-story-coverage").innerText();
  check("Button: story coverage counts the file's 4 stories", coverageLine.includes("4 stories"), coverageLine);
  check("Button: freshness line says when and where the file was built", (await page.getByTestId("scout-freshness").innerText()).includes("demo.scoutui.dev"));
  await page.screenshot({ path: join(shots, "a-usage-button.png") });

  // B · Prop coverage.
  await panel.getByRole("button", { name: /Prop coverage/ }).click();
  const table = await page.getByTestId("scout-coverage").innerText();
  const row = (label) => table.split("\n").find((l) => l.startsWith(label)) ?? "";
  check("Button: size = xsmall is used with no story", row("size = xsmall").includes("no story"), row("size = xsmall"));
  check("Button: variant = secondary is in a story", /yes/.test(row("variant = secondary")), row("variant = secondary"));
  check("Button: the default size = medium counts as shown", /yes/.test(row("size = medium")), row("size = medium"));
  await page.screenshot({ path: join(shots, "b-coverage-button.png") });

  // C · Story from real usage, from a gap.
  const make = page.getByTestId("scout-coverage").locator("tr", { hasText: "size = xsmall" }).getByRole("button", { name: /Make story/ });
  await make.click();
  const prompt = await page.getByTestId("scout-prompt").innerText();
  const code = await page.getByTestId("scout-code").innerText();
  check("Button: Make story picks a real combination with size = xsmall", prompt.includes('size: "xsmall"') && prompt.includes("pie-button"), prompt);
  check("Button: the prompt names the stories file", prompt.includes("button.stories.ts"), prompt);
  check("Button: the story code is plain CSF with those args", code.includes("export const Xsmall") && code.includes('size: "xsmall"'), code);
  await page.screenshot({ path: join(shots, "c-real-usage-button.png") });

  // D · Deprecation, on Text Input.
  panel = await openPanel(page, "components-text-input--default");
  const title = await page.getByTestId("scout-tab-title").innerText();
  check("Text Input: the panel tab carries a Retired badge", title.includes("Retired"), title);
  header = await page.getByTestId("scout-header").innerText();
  check("Text Input: header leads with the note and uses left", header.includes("Use native input element") && header.includes("33 uses left in 3 repos"), header);
  await page.screenshot({ path: join(shots, "d-retired-text-input.png") });

  // Checkbox matches by its tag; a story with no component gets the empty state.
  await openPanel(page, "components-checkbox--checked");
  check("Checkbox: matched by tag", (await page.getByTestId("scout-header").innerText()).includes("pie-checkbox"));
  await openPanel(page, "docs-colour-swatch--swatch");
  check("A story with no component explains how to name one", (await page.getByTestId("scout-note").innerText()).includes("doesn't name a component"));
  await page.screenshot({ path: join(shots, "e-no-component.png") });

  check("No page errors", errors.length === 0, errors.join("\n"));

  // No usage file: a fresh page where the file 404s.
  const bare = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
  await bare.route("**/scout-usage.json", (r) => r.fulfill({ status: 404, body: "" }));
  await openPanel(bare, "components-button--primary");
  check("No usage file: the panel says how to export one", (await bare.getByTestId("scout-note").innerText()).includes("scout export --usage"));
  await bare.screenshot({ path: join(shots, "f-no-file.png") });
} catch (error) {
  failures.push(String(error));
  console.error(error);
} finally {
  await browser.close();
  server.close();
}
console.log(failures.length ? `\n${failures.length} failed` : "\nAll panel checks passed");
process.exit(failures.length ? 1 : 0);
