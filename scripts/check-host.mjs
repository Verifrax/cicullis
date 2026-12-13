/* cicullis.verifrax.net: what only this host can check about itself. */
export async function check({ page, ok, at, base, root }) {
  const { readFile } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const contract = JSON.parse(await readFile(join(root, "FAILURE_CODES.json"), "utf8"));
  const titles = await page.evaluate(() => { document.querySelector(".register-more") && document.querySelector(".register-more").click(); return [...document.querySelectorAll(".register-item b")].map((b) => b.textContent); });
  ok(`${at}: every exit code of the contract is listed, with the profile and the action`, Object.entries(contract.codes).every(([n, e]) => titles.includes(`Exit ${n} · ${e.meaning}`)) && titles.includes("Default profile") && titles.includes("Put the gate in a repository"), String(titles.length));
  await page.fill("#lookup", "4");
  await page.press("#lookup", "Enter");
  await page.waitForFunction(() => window.verifrax.result() !== null, null, { timeout: 15000 });
  const four = await page.evaluate(() => ({ report: window.verifrax.result(), word: document.querySelector("#result .verdict-word").textContent, tone: document.querySelector("#result .verdict").dataset.tone }));
  ok(`${at}: typing an exit code and Enter says what that code means, as the contract states it`, four.report.code === 4 && four.report.meaning === contract.codes["4"].meaning && four.tone === "failed" && four.report.pass === false, JSON.stringify(four.report));
  await page.goto(`${base}/#id=0`, { waitUntil: "domcontentloaded" });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.documentElement.dataset.ready === "true" && window.verifrax.result() !== null, null, { timeout: 90000 });
  const zero = await page.evaluate(() => ({ report: window.verifrax.result(), tone: document.querySelector("#result .verdict").dataset.tone }));
  ok(`${at}: exit code 0 is the only one shown as a pass`, zero.report.code === 0 && zero.report.pass === true && zero.tone === "proven");
  await page.goto(`${base}/#id=action`, { waitUntil: "domcontentloaded" });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.documentElement.dataset.ready === "true" && window.verifrax.result() !== null, null, { timeout: 90000 });
  const action = await page.evaluate(() => window.verifrax.result());
  ok(`${at}: the step to put the gate in a repository names this action, its real input and a pinned commit`, action.action === "cicullis" && action.modes === "pass|enforce" && action.default === "pass" && action.step.startsWith("- uses: Verifrax/cicullis@<COMMIT_SHA>"), JSON.stringify(action));
}
