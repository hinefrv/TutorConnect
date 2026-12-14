import { expect, Page, test } from "@playwright/test";
import { ADMIN } from "./global-setup";

const WIDTHS = [320, 768, 1440, 1920];
const PASSWORD = "Test@123456";

const WORKSPACES = [
  {
    name: "marketplace",
    account: null,
    routes: ["/", "/tutors", "/auth/login", "/register", "/auth/forgot-password", "/privacy"],
  },
  {
    name: "learning",
    account: { email: "student@test.local", password: PASSWORD },
    routes: ["/dashboard", "/learning/tutors", "/bookings", "/learning/history", "/programs", "/library", "/study", "/learning/journal", "/learning/reports", "/payments", "/family", "/messages", "/notifications", "/settings"],
  },
  {
    name: "teaching",
    account: { email: "tutor.math.approved@test.local", password: PASSWORD },
    routes: ["/tutor/dashboard", "/tutor/students", "/tutor/booking-requests", "/tutor/schedule", "/tutor/programs", "/tutor/questions", "/tutor/library", "/tutor/study", "/tutor/journal", "/tutor/reviews", "/tutor/profile", "/tutor/settings", "/payments"],
  },
  {
    name: "admin",
    account: ADMIN,
    routes: ["/admin/dashboard", "/admin/users", "/admin/tutors", "/admin/enrollments", "/admin/programs", "/admin/bookings", "/admin/payments", "/admin/recordings", "/admin/family", "/admin/ai", "/admin/reviews", "/admin/system", "/admin/audit", "/admin/settings"],
  },
];

async function signIn(page: Page, account: { email: string; password: string }) {
  const response = await page.request.post("http://localhost:3001/api/v1/auth/login", { data: account });
  expect(response.ok(), `sign in as ${account.email}`).toBeTruthy();
}

/** The Learning Workspace opens with a first booking request, so make one. */
async function enrol(page: Page) {
  const api = "http://localhost:3001/api/v1";
  const me = await (await page.request.get(`${api}/learning/me`)).json();
  if (me.workspaceUnlocked) return;
  const tutors = await (await page.request.get(`${api}/tutors/search`)).json();
  const csrf = await (await page.request.get(`${api}/auth/csrf-token`)).json();
  for (const tutor of tutors.items) {
    const slots = await (await page.request.get(`${api}/tutors/${tutor.id}/availability`)).json();
    for (const slot of Array.isArray(slots) ? slots : (slots.slots ?? [])) {
      const booked = await page.request.post(`${api}/bookings`, { data: { availabilitySlotId: slot.id }, headers: { "x-csrf-token": csrf.csrfToken } });
      if (booked.ok()) return;
    }
  }
  throw new Error("no open lesson slot to book for the demo student");
}

/** What is wrong with the page as it is on screen now. */
function inspect(page: Page) {
  return page.evaluate(() => {
    const visible = (element: Element) => {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return box.width > 0 && box.height > 0 && style.visibility !== "hidden" && style.display !== "none";
    };
    const describe = (element: Element) => element.outerHTML.replace(/\s+/g, " ").slice(0, 120);
    const problems: string[] = [];
    const overflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    if (overflow > 1) problems.push(`horizontal overflow of ${overflow}px`);
    for (const image of document.querySelectorAll("img:not([alt])")) problems.push(`image without alt: ${describe(image)}`);
    for (const element of document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea")) {
      if (!visible(element) || element.closest("[aria-hidden=true]")) continue;
      const labels = (element as HTMLInputElement).labels;
      // Icon glyph names are hidden from assistive technology.
      const clone = element.cloneNode(true) as Element;
      clone.querySelectorAll("[aria-hidden=true]").forEach((node) => node.remove());
      const name = element.getAttribute("aria-label") || element.getAttribute("aria-labelledby") || element.getAttribute("title") || labels?.[0]?.textContent || clone.textContent?.trim() || clone.querySelector("img[alt]:not([alt=''])")?.getAttribute("alt") || element.getAttribute("placeholder");
      if (!name) problems.push(`control without a name: ${describe(element)}`);
      // WCAG 2.5.8 minimum target, ignoring links inside running text.
      const box = element.getBoundingClientRect();
      const inline = element.tagName === "A" && getComputedStyle(element).display === "inline";
      const choice = element.matches("input[type=checkbox], input[type=radio]") && element.closest("label");
      if (!inline && !choice && box.width > 1 && (box.width < 24 || box.height < 24)) problems.push(`target ${Math.round(box.width)}x${Math.round(box.height)}: ${describe(element)}`);
    }
    if (!document.querySelector("h1")) problems.push("no h1");
    if (!document.documentElement.lang) problems.push("no lang");
    return problems;
  });
}

/** The first few Tab stops must be visibly focused. */
async function keyboard(page: Page) {
  const problems: string[] = [];
  let focused = false;
  for (let step = 0; step < 6; step += 1) {
    await page.keyboard.press("Tab");
    const state = await page.evaluate(() => {
      const element = document.activeElement;
      if (!element || element === document.body) return "nothing";
      // Development overlays are not part of the product.
      if (element.tagName === "NEXTJS-PORTAL") return null;
      const chain = [element, element.parentElement, element.parentElement?.parentElement];
      const marked = chain.some((node) => {
        if (!node) return false;
        const style = getComputedStyle(node);
        return (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== "none";
      });
      return marked ? null : `no visible focus: ${element.outerHTML.replace(/\s+/g, " ").slice(0, 100)}`;
    });
    if (state === "nothing") {
      if (!focused) problems.push("Tab reaches no control");
      break;
    }
    focused = true;
    if (state) problems.push(state);
  }
  return problems;
}

for (const workspace of WORKSPACES) {
  test(`${workspace.name}: every page fits 320–1920px and is operable`, async ({ page }) => {
    const report: string[] = [];
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(`${page.url()} ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(`${page.url()} ${message.text().slice(0, 200)}`);
    });
    if (workspace.account) await signIn(page, workspace.account);
    if (workspace.name === "learning") await enrol(page);

    for (const route of workspace.routes) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      for (const problem of await keyboard(page)) report.push(`${route} keyboard: ${problem}`);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(250);
        for (const problem of await inspect(page)) report.push(`${route} @${width}: ${problem}`);
      }
      expect(new URL(page.url()).pathname, `${route} stays reachable`).toBe(route);
      if (process.env.SHOTS_DIR) {
        for (const width of [320, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await page.screenshot({ path: `${process.env.SHOTS_DIR}/${workspace.name}${route.replace(/\//g, "_")}-${width}.png` });
        }
      }
    }
    expect.soft([...new Set(report)], "layout and accessibility").toEqual([]);
    expect.soft([...new Set(errors)], "console errors").toEqual([]);
  });
}
