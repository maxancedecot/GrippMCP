import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext, type AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime.js";
import { campaignPerformanceTotals, CampaignPerformanceView, filterCampaignPerformanceViewData,
  type CampaignPerformanceBaseData } from "../app/dashboard/campaign-performance.js";
import { readCampaignProjectVisibility, setCampaignProjectHidden, setCampaignProjectInactive } from "../src/campaignProjectVisibility.js";
import { summarizeAds } from "../src/campaignPerformance.js";
import type { CampaignProjectRow } from "../src/campaignProjects.js";
import type { ManagedProjectPage } from "../src/projectPageManagement.js";

function fixture() {
  const data = new Map<string, unknown>();
  const store = {
    readMany: async <T>(keys: string[]) => keys.map((key) => structuredClone(data.get(key) as T ?? null)),
    write: async (key: string, value: unknown) => { data.set(key, structuredClone(value)); },
    delete: async (key: string) => { data.delete(key); }
  };
  return { data, store };
}

function baseData(): CampaignPerformanceBaseData {
  const campaign = { id: "shared", accountId: "123", name: "Ledoux", ctr: 2, impressions: 100, spend: 10,
    currency: "EUR", live: false, unavailable: false, projectCount: 2 };
  const projects: CampaignProjectRow[] = [
    { key: "one:/a", siteId: "one", siteName: "One", sourcePath: "/a", url: "https://one.example/a", title: "Project A",
      visitors: 100, leads: 5, appointments: 2, leadSource: "crm", appointmentSource: "crm", cvr: 7,
      hasConversionMapping: true, facebookState: "connected", googleState: "connected", campaigns: [campaign],
      googleCampaigns: [{ ...campaign, accountId: "456", ctr: 10, clicks: 10, spend: 20 }] },
    { key: "one:/b", siteId: "one", siteName: "One", sourcePath: "/b", url: "https://one.example/b", title: "Project B",
      visitors: 1000, leads: 100, appointments: 50, leadSource: "crm", appointmentSource: "crm", cvr: 15,
      hasConversionMapping: true, facebookState: "connected", googleState: "connected", campaigns: [{ ...campaign, id: "b", ctr: 20, spend: 600, projectCount: 1 }],
      googleCampaigns: [{ ...campaign, id: "b", accountId: "456", ctr: 50, clicks: 50, spend: 900, projectCount: 1 }] },
    { key: "one:/c", siteId: "one", siteName: "One", sourcePath: "/c", url: "https://one.example/c", title: "Project C",
      visitors: 50, leads: 1, appointments: 0, leadSource: "crm", appointmentSource: "crm", cvr: 2,
      hasConversionMapping: true, facebookState: "connected", googleState: "connected", campaigns: [campaign],
      googleCampaigns: [{ ...campaign, accountId: "456", ctr: 10, clicks: 10, spend: 20 }] }
  ];
  const managers = projects.map((project): ManagedProjectPage => ({ siteId: project.siteId, siteName: project.siteName,
    key: project.key, path: project.sourcePath, title: project.title, url: project.url, accountManagerId: project.sourcePath === "/b" ? 2 : 1,
    accountManagerName: project.sourcePath === "/b" ? "Manager B" : "Manager A", clientName: null, grippProjectName: null,
    source: "manual", reason: "", needsAssignment: false }));
  return { rows: [], projects, managers, accountManagers: Object.fromEntries(managers.map((manager) => [manager.key, manager])),
    unmatchedCampaigns: [], message: "", metaSync: undefined, facebookLinkCtr: { campaigns: 99, ctr: 99, unavailable: false } };
}

test("switching a row off persists independently of deletion and is scoped to the canonical site and page", async () => {
  const f = fixture();
  const input = { siteId: "one", path: "/?p_slug=a&utm_source=facebook#top" };
  const projects = [{ siteId: "one", sourcePath: "/?p_slug=a" }, { siteId: "one", sourcePath: "/?p_slug=b" }, { siteId: "two", sourcePath: "/?p_slug=a" }];
  await setCampaignProjectInactive(input, true, f);
  await setCampaignProjectInactive(input, true, f);
  for (const snapshot of [projects, structuredClone(projects)]) {
    const selection = await readCampaignProjectVisibility(snapshot, f);
    assert.deepEqual([...selection.inactiveKeys!], ["one:/?p_slug=a"]);
    assert.equal(selection.hiddenKeys.size, 0);
  }
  await setCampaignProjectHidden(input, true, f);
  await setCampaignProjectHidden(input, false, f);
  assert.equal((await readCampaignProjectVisibility(projects, f)).inactiveKeys?.size, 1);
  await setCampaignProjectInactive(input, false, f);
  await setCampaignProjectInactive(input, false, f);
  assert.equal((await readCampaignProjectVisibility(projects, f)).inactiveKeys?.size, 0);
  assert.equal(f.data.size, 0);
});

test("inactive rows stay visible across snapshots and manager filters while every KPI excludes them", async () => {
  const f = fixture();
  const base = baseData();
  await setCampaignProjectInactive({ siteId: "one", path: "/b" }, true, f);
  for (const snapshot of [base, structuredClone(base)]) {
    const visibility = await readCampaignProjectVisibility(snapshot.projects, f);
    const view = filterCampaignPerformanceViewData(snapshot, undefined, undefined, visibility);
    assert.equal(view.projects.length, 3);
    assert.equal(view.hiddenProjects.length, 0);
    const totals = campaignPerformanceTotals(view.projects, view.inactiveProjectKeys);
    assert.deepEqual(totals.activeProjects.map((project) => project.sourcePath), ["/a", "/c"]);
    assert.deepEqual([totals.projectSummary.visitors, totals.projectSummary.leads, totals.projectSummary.appointments], [150, 6, 2]);
    assert.equal(totals.projectSummary.conversionRate, 8 / 150 * 100);
    assert.deepEqual(summarizeAds(totals.googleSources).spend, [{ currency: "EUR", amount: 20 }]);
    assert.deepEqual(summarizeAds(totals.facebookSources).spend, [{ currency: "EUR", amount: 10 }]);
    assert.equal(summarizeAds(totals.googleSources).ctr, 10);
    assert.equal(totals.facebookLinkCtr.ctr, 2);
    assert.equal(totals.facebookLinkCtr.campaigns, 1);
    for (const comparison of [totals.googleComparison, totals.facebookComparison, totals.websiteComparison]) assert.equal(comparison.measured, 2);
    const manager = filterCampaignPerformanceViewData(snapshot, "2", undefined, visibility);
    assert.equal(manager.projects.length, 1);
    assert.equal(manager.projects[0].key, "one:/b");
    assert.equal(campaignPerformanceTotals(manager.projects, manager.inactiveProjectKeys).activeProjects.length, 0);
    assert.ok(manager.managers.some(([id]) => id === "2"));
  }
  assert.equal(base.projects[1].leads, 100);
  await setCampaignProjectInactive({ siteId: "one", path: "/b" }, false, f);
  const visibility = await readCampaignProjectVisibility(base.projects, f);
  const restored = campaignPerformanceTotals(base.projects, [...visibility.inactiveKeys!]);
  assert.equal(restored.projectSummary.leads, 106);
  assert.deepEqual(summarizeAds(restored.googleSources).spend, [{ currency: "EUR", amount: 920 }]);
  assert.deepEqual(summarizeAds(restored.facebookSources).spend, [{ currency: "EUR", amount: 610 }]);
});

test("a shared campaign counts once if any included row remains, and all-off produces empty totals", () => {
  const base = baseData();
  const shared = campaignPerformanceTotals(base.projects, ["one:/a", "one:/b"]);
  assert.deepEqual(summarizeAds(shared.facebookSources).spend, [{ currency: "EUR", amount: 10 }]);
  const empty = campaignPerformanceTotals(base.projects, base.projects.map((project) => project.key));
  assert.equal(empty.projectSummary.leads, 0);
  assert.equal(empty.projectSummary.appointments, 0);
  assert.equal(empty.projectSummary.conversionRate, null);
  assert.equal(empty.facebookLinkCtr.ctr, null);
  assert.deepEqual(summarizeAds(empty.googleSources).spend, []);
});

test("inactive row UI keeps its switch enabled and displays grey state while top cards use active metrics", () => {
  const base = baseData();
  const view = filterCampaignPerformanceViewData(base, undefined, undefined,
    { hiddenKeys: new Set(), inactiveKeys: new Set(["one:/b"]), canSave: true, error: "" });
  const router = { back() {}, forward() {}, refresh() {}, hmrRefresh() {}, push() {}, replace() {}, prefetch() {} } as AppRouterInstance;
  const html = renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: router }, createElement(CampaignPerformanceView, view)));
  assert.match(html, /class="campaign-project-row--inactive"[^>]*data-project-key="one:\/b"/);
  assert.match(html, /role="switch" aria-checked="false" aria-label="Project B: meetellen in totalen"/);
  assert.match(html, /Uitgeschakeld · telt niet mee/);
  const cards = html.slice(0, html.indexOf('class="panel campaign-overview"'));
  assert.match(cards, /<dt>Conversies<\/dt><dd>6<\/dd>/);
  assert.match(cards, /<dt>Conversies<\/dt><dd>2<\/dd>/);
  assert.doesNotMatch(cards, /99%|600|900/);
});

test("invalid activity requests and storage failures do not silently change the totals selection", async () => {
  const f = fixture();
  for (const input of [{ siteId: "", path: "/a" }, { siteId: "one", path: "//other.test/" }, { siteId: "one", path: "/a", extra: true }]) {
    await assert.rejects(setCampaignProjectInactive(input, true, f));
  }
  await assert.rejects(setCampaignProjectInactive({ siteId: "one", path: "/a" }, "false" as unknown as boolean, f));
  await assert.rejects(setCampaignProjectInactive({ siteId: "one", path: "/a" }, true,
    { store: { ...f.store, write: async () => { throw new Error("Unavailable"); } } }));
  await setCampaignProjectInactive({ siteId: "one", path: "/a" }, true, f);
  await assert.rejects(setCampaignProjectInactive({ siteId: "one", path: "/a" }, false,
    { store: { ...f.store, delete: async () => { throw new Error("Unavailable"); } } }));
  assert.equal((await readCampaignProjectVisibility(baseData().projects, f)).inactiveKeys?.has("one:/a"), true);
});
