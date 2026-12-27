import { test } from "node:test";
import assert from "node:assert/strict";
import { NAV_GROUPS } from "@/components/nav-items";
import { CAN_HIDE, menuCount, menuFor, onlyEssentials, parseHidden, showEverything } from "@/lib/menu";

const all = NAV_GROUPS.flatMap((g) => g.items.map((i) => i.href));
const hrefs = (items: { href: string }[]) => items.map((i) => i.href);
const sidebar = (menu: ReturnType<typeof menuFor>) => menu.groups.flatMap((g) => hrefs(g.items));

test("every page but Today and Settings can be hidden", () => {
  assert.deepEqual([...CAN_HIDE], all.filter((href) => href !== "/" && href !== "/settings"));
});

test("what is stored counts only where it names a page that can be hidden, once", () => {
  assert.deepEqual(parseHidden(["/goals", "/canvas", "/goals", "/", "/settings", "/nope", 3, null, "__proto__"]), ["/canvas", "/goals"]);
  for (const bad of [null, undefined, "/goals", {}, 4]) assert.deepEqual(parseHidden(bad), []);
});

test("with nothing hidden the menu is what it always was", () => {
  const menu = menuFor("school", [], "/");
  assert.deepEqual(sidebar(menu), all);
  assert.deepEqual(hrefs(menu.tabs), ["/", "/notes", "/tasks", "/calendar"]);
  assert.deepEqual(hrefs(menu.more), ["/ai", ...all.filter((href) => !["/", "/notes", "/tasks", "/calendar"].includes(href))]);
  assert.equal(menu.guest, null);
});

test("a hidden page leaves the menu, and a group with nothing left goes with it", () => {
  const menu = menuFor("school", ["/courses", "/cards", "/review", "/stats", "/references"], "/");
  assert.ok(!menu.groups.some((g) => g.label === "Study"));
  assert.ok(!hrefs(menu.more).includes("/courses"));
});

test("a hidden page is listed while it, or a page under it, is open", () => {
  for (const path of ["/goals", "/goals/123"]) {
    const menu = menuFor("school", ["/goals", "/canvas"], path);
    assert.equal(menu.guest?.href, "/goals", path);
    assert.ok(sidebar(menu).includes("/goals") && hrefs(menu.more).includes("/goals"));
    assert.ok(!sidebar(menu).includes("/canvas"));
  }
  assert.equal(menuFor("school", ["/goals"], "/goalsetting").guest, null);
});

test("on a phone the next page takes the place of a hidden one, but a visit does not", () => {
  assert.deepEqual(hrefs(menuFor("school", ["/calendar"], "/").tabs), ["/", "/notes", "/tasks", "/collections"]);
  const visiting = menuFor("school", ["/calendar", "/collections", "/canvas"], "/calendar");
  assert.deepEqual(hrefs(visiting.tabs), ["/", "/notes", "/tasks", "/search"]);
  assert.ok(hrefs(visiting.more).includes("/calendar"));
});

test("with everything hidden, Today is in the bar and the assistant and Settings are under More", () => {
  const menu = menuFor("school", [...CAN_HIDE], "/");
  assert.deepEqual(sidebar(menu), ["/", "/settings"]);
  assert.deepEqual(hrefs(menu.tabs), ["/"]);
  assert.deepEqual(hrefs(menu.more), ["/ai", "/settings"]);
  const upkeep = menuFor("school", CAN_HIDE.filter((h) => h !== "/audit" && h !== "/trash"), "/");
  assert.deepEqual(hrefs(upkeep.tabs), ["/"], "the audit trail and the trash never take a place in the bar");
});

test("with School off, its pages are out of the menu whatever was chosen, and are not visitors", () => {
  const menu = menuFor("work", ["/goals", "/cards"], "/cards");
  assert.ok(!sidebar(menu).includes("/courses") && !sidebar(menu).includes("/cards"));
  assert.equal(menu.guest, null);
  assert.deepEqual(menuCount("work", ["/goals", "/cards"]), { shown: 14, total: 15, hidden: 1 });
  assert.deepEqual(menuCount("school", ["/goals", "/cards"]), { shown: 17, total: 19, hidden: 2 });
});

test("the quick buttons leave alone what an area already hides", () => {
  assert.deepEqual(sidebar(menuFor("school", onlyEssentials("school", []), "/")), ["/", "/notes", "/search", "/tasks", "/calendar", "/settings"]);
  assert.ok(!onlyEssentials("school", ["/notes"]).includes("/notes"), "an essential that was hidden comes back");
  assert.ok(!onlyEssentials("work", []).includes("/cards"));
  assert.ok(onlyEssentials("work", ["/cards"]).includes("/cards"));
  assert.deepEqual(showEverything("school", ["/cards", "/goals"]), []);
  assert.deepEqual(showEverything("work", ["/cards", "/goals"]), ["/cards"]);
});
