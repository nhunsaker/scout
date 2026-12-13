// S3 check: the Scout panel in PIE's own Storybook, built locally. Serves the built Storybook, opens PIE stories,
// checks what the panel says and saves screenshots.
//   node scripts/check-pie.mjs <built storybook dir> <screenshots dir>
import { createServer } from "node:http";
import { mkdir, readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { chromium } from "playwright";

const root = resolve(process.argv[2] ?? "");
const shots = resolve(process.argv[3] ?? "shots");
const types = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".png": "image/png", ".ico": "image/x-icon" };
const server = createServer(async (req, res) => {
  const path = normalize(decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/")).replace(/^(\.\.[/\\])+/, "");
  const file = join(root, path.endsWith("/") ? `${path}index.html` : path);
  if (!file.startsWith(root)) return res.writeHead(403).end();
  try {
    res.writeHead(200, { "content-type": types[extname(file)] ?? "application/octet-stream" }).end(await readFile(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
await mkdir(shots, { recursive: true });

const failures = [];
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "✓" : "✗"} ${name}${ok || !detail ? "" : `\n    ${detail.slice(0, 600)}`}`);
  if (!ok) failures.push(name);
};
const browser = await chromium.launch();
const consoleLines = [];

async function open(page, storyId) {
  await page.goto(`${base}/?path=/story/${storyId}`);
  const tab = page.getByRole("tab", { name: /Scout/ });
  try {
    await tab.waitFor({ timeout: 45_000 });
  } catch (error) {
    await page.screenshot({ path: join(shots, `no-scout-tab-${storyId}.png`) });
    throw new Error(`No Scout tab on ${storyId}. Tabs: ${(await page.getByRole("tab").allInnerTexts()).join(" | ")}. Console: ${consoleLines.slice(-8).join(" / ")}`, { cause: error });
  }
  await tab.click();
  await page.getByTestId("scout-panel").waitFor({ timeout: 15_000 });
  await page.waitForTimeout(2500); // PIE's story store loads every story file before coverage settles
}

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 300)));
  page.on("console", (m) => consoleLines.push(`${m.type()}: ${m.text().slice(0, 200)}`));

  await open(page, "components-button--primary");
  const header = await page.getByTestId("scout-header").innerText();
  check("Button: header shows pie-button and its uses", header.includes("@justeattakeaway/pie-button") && header.includes("133 uses in 3 repos"), header);
  const coverageLine = await page.getByTestId("scout-story-coverage").innerText();
  check("Button: story coverage counts PIE's 15 Button stories", coverageLine.includes("15 stories"), coverageLine);
  console.log(`    ${coverageLine}`);
  await page.screenshot({ path: join(shots, "pie-a-usage-button.png") });

  await page.getByTestId("scout-panel").getByRole("button", { name: /Prop coverage/ }).click();
  const table = await page.getByTestId("scout-coverage").innerText();
  console.log(table.split("\n").map((l) => `    ${l}`).join("\n"));
  const row = (label) => table.split("\n").find((l) => l.startsWith(label)) ?? "";
  check("Button: size = xsmall shows as used with no story (S0 found this gap)", row("size = xsmall").includes("no story"), row("size = xsmall"));
  check("Button: variant = secondary is in a story", /yes/.test(row("variant = secondary")), row("variant = secondary"));
  await page.screenshot({ path: join(shots, "pie-b-coverage-button.png") });

  await page.getByTestId("scout-coverage").locator("tr", { hasText: "size = xsmall" }).getByRole("button", { name: /Make story/ }).click();
  const prompt = await page.getByTestId("scout-prompt").innerText();
  check("Button: the prompt names PIE's button stories file", /pie-button\.stories\.ts|button\.stories\.ts/.test(prompt), prompt);
  console.log(prompt.split("\n").map((l) => `    | ${l}`).join("\n"));
  await page.screenshot({ path: join(shots, "pie-c-real-usage-button.png") });

  await open(page, "components-text-input--default");
  check("Text Input: Retired badge on the panel tab", (await page.getByTestId("scout-tab-title").innerText()).includes("Retired"));
  check("Text Input: header leads with the note and uses left", (await page.getByTestId("scout-header").innerText()).includes("33 uses left in 3 repos"));
  await page.screenshot({ path: join(shots, "pie-d-retired-text-input.png") });

  await open(page, "components-checkbox--default");
  check("Checkbox: matched", (await page.getByTestId("scout-header").innerText()).includes("pie-checkbox"));
  await page.getByTestId("scout-panel").getByRole("button", { name: /Prop coverage/ }).click();
  await page.screenshot({ path: join(shots, "pie-e-coverage-checkbox.png") });

  await open(page, "components-tag--neutral");
  await page.getByTestId("scout-panel").getByRole("button", { name: /Prop coverage/ }).click();
  const tagTable = await page.getByTestId("scout-coverage").innerText().catch(() => "");
  check("Tag: isDimmed = true shows as a gap (S0 found 42 uses, no story)", (tagTable.split("\n").find((l) => l.startsWith("isDimmed = true")) ?? "").includes("no story"), tagTable);
  await page.screenshot({ path: join(shots, "pie-f-coverage-tag.png") });

  await open(page, "components-popover--default");
  check("Popover: no product uses it, and the panel says so", (await page.getByTestId("scout-note").innerText()).includes("No product uses"));
  await page.screenshot({ path: join(shots, "pie-g-popover-unused.png") });

  check("No page errors from the add-on", !errors.some((e) => /scout/i.test(e)), errors.join("\n"));
  if (errors.length) console.log(`    other page errors (PIE's own): ${errors.length}`);
} catch (error) {
  failures.push(String(error));
  console.error(String(error).slice(0, 1500));
} finally {
  await browser.close();
  server.close();
}
console.log(failures.length ? `\n${failures.length} failed` : "\nAll PIE panel checks passed");
process.exit(failures.length ? 1 : 0);
