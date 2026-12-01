import {
  getCampaignPerformance, facebookAccountSources, summarizeAds, summarizeWebsiteConversions,
  type AdCampaign, type AdPerformance, type CampaignPerformanceRow, type CampaignSource, type LinkCtrSummary
} from "../../src/campaignPerformance.js";
import type { MetaAccountSync } from "../../src/metaAccountDiscovery.js";
import type { SiteAnalyticsDashboardData } from "../../src/siteAnalytics.js";
import { Info } from "lucide-react";
import { hasProjectPage, summarizeFacebookProjectCampaigns, summarizeGoogleProjectCampaigns, type CampaignProjectRow, type UnmatchedProjectCampaign } from "../../src/campaignProjects.js";
import { liveSortValue } from "../../src/tableSorting.js";
import { CampaignProjectRowButton } from "./campaign-project-row-button.js";
import { CampaignProjectInclusionToggle } from "./campaign-project-inclusion-toggle.js";
import { readCampaignProjectVisibility, type CampaignProjectVisibility } from "../../src/campaignProjectVisibility.js";
import { applyCampaignProjectTitles, readCampaignProjectTitles, type CampaignProjectTitles } from "../../src/campaignProjectTitles.js";
import { CampaignProjectTitle } from "./campaign-project-title.js";
import { CampaignProjectTable } from "./campaign-project-table.js";
import { getProjectPageManagementData, projectPageKey, type ManagedProjectPage } from "../../src/projectPageManagement.js";
import { filterCampaignProjectsByManager, summarizeFilteredCampaignProjects } from "../../src/campaignAccountManagerFilter.js";
import {
  CAMPAIGN_CTR_BENCHMARK_PERCENT,
  GOOGLE_CTR_BENCHMARK_PERCENT,
  PROJECT_CVR_BENCHMARK_PERCENT,
  campaignBenchmarkComparison,
  type CampaignBenchmarkComparison
} from "../../src/campaignBenchmarks.js";

const number = new Intl.NumberFormat("nl-BE");
const percent = new Intl.NumberFormat("nl-BE", { maximumFractionDigits: 2 });
const percentage = (value: number | null) => value === null ? "—" : `${percent.format(value)}%`;

function rateColor(value: number | null, target: number) {
  if (value === null || !Number.isFinite(value)) return undefined;
  const belowTarget = value < target;
  // Pale near the target; full red at 0% or green at three times the target.
  const distance = Math.min(1, belowTarget ? 1 - value / target : (value / target - 1) / 2);
  const intensity = (40 + distance * 60).toFixed(2);
  return `color-mix(in srgb, var(--${belowTarget ? "danger" : "green"}) ${intensity}%, var(--ink))`;
}

type CampaignPerformanceProps = {
  dashboard: SiteAnalyticsDashboardData; discoverySites?: { id: string; name: string; url: string }[]; forceMetaSync?: boolean; syncHref?: string;
  selectedAccountManager?: string;
};

export async function loadCampaignPerformanceBaseData({ dashboard, discoverySites, forceMetaSync }: Omit<CampaignPerformanceProps, "syncHref" | "selectedAccountManager">) {
  const { rows, message, facebookLinkCtr, projects, unmatchedCampaigns, metaSync } = await getCampaignPerformance(dashboard, { discoverySites, forceMetaSync, requireCrmConversions: true });
  const managers = await getProjectPageManagementData({ pages: projects.map((project) => ({ siteId: project.siteId, siteName: project.siteName, path: project.sourcePath, title: project.title, url: project.url })) });
  const accountManagers = Object.fromEntries(managers.pages.map((page) => [page.key, page]));
  return { rows, message: [message, managers.error, metaSync?.message].filter(Boolean).join(" "), facebookLinkCtr,
    projects, unmatchedCampaigns, accountManagers, metaSync, managers: managers.pages };
}

export type CampaignPerformanceBaseData = Awaited<ReturnType<typeof loadCampaignPerformanceBaseData>>;

export function filterCampaignPerformanceViewData(base: CampaignPerformanceBaseData, selectedAccountManager?: string, syncHref?: string, visibility?: CampaignProjectVisibility, titles?: CampaignProjectTitles) {
  const projects = applyCampaignProjectTitles(base.projects.filter(hasProjectPage), titles);
  const filtered = filterCampaignProjectsByManager(projects, base.accountManagers, selectedAccountManager, visibility?.hiddenKeys);
  const filteredSiteIds = new Set(filtered.projects.map((project) => project.siteId));
  const filteredRows = filtered.selectedManager ? base.rows.filter((row) => filteredSiteIds.has(row.siteId)) : base.rows;
  const filteredMetaAccountIds = new Set(filtered.projects.flatMap((project) => project.campaigns.map((campaign) => `act_${campaign.accountId}`)));
  const filteredMetaSync = filtered.selectedManager && base.metaSync
    ? { ...base.metaSync, accounts: base.metaSync.accounts.filter((account) => filteredMetaAccountIds.has(account.id)) }
    : base.metaSync;
  return { ...base, rows: filteredRows, message: [base.message, visibility?.error, titles?.error].filter(Boolean).join(" "),
    inactiveProjectKeys: [...(visibility?.inactiveKeys ?? [])],
    canRenameProjects: titles?.canSave ?? false,
    hiddenProjects: visibility?.canSave ? filtered.hiddenProjects : [], canDeleteProjects: visibility?.canSave ?? false,
    facebookLinkCtr: filtered.selectedManager ? filteredProjectLinkCtr(filtered.projects) : base.facebookLinkCtr,
    projects: filtered.projects, unmatchedCampaigns: filtered.selectedManager ? [] : base.unmatchedCampaigns,
    metaSync: filteredMetaSync, syncHref,
    managers: filtered.managers, selectedManager: filtered.selectedManager, totalProjects: filtered.totalProjects };
}

export async function loadCampaignPerformanceViewData({ selectedAccountManager, syncHref, ...props }: CampaignPerformanceProps) {
  const base = await loadCampaignPerformanceBaseData(props);
  const projects = base.projects.filter(hasProjectPage);
  const [visibility, titles] = await Promise.all([readCampaignProjectVisibility(projects), readCampaignProjectTitles(projects)]);
  return filterCampaignPerformanceViewData(base, selectedAccountManager, syncHref, visibility, titles);
}

export async function CampaignPerformance(props: CampaignPerformanceProps) {
  return <CampaignPerformanceView {...await loadCampaignPerformanceViewData(props)} />;
}

export function CampaignPerformanceView({ rows, message, projects, unmatchedCampaigns, accountManagers, metaSync, syncHref,
  selectedManager = "", totalProjects = projects.length, hiddenProjects = [], canDeleteProjects = false, canRenameProjects = false,
  inactiveProjectKeys = [] }: {
  rows: CampaignPerformanceRow[]; message: string; facebookLinkCtr: LinkCtrSummary;
  projects: CampaignProjectRow[]; unmatchedCampaigns: UnmatchedProjectCampaign[];
  accountManagers: Record<string, ManagedProjectPage>;
  metaSync?: MetaAccountSync; syncHref?: string;
  managers?: [string, string][]; selectedManager?: string; totalProjects?: number;
  hiddenProjects?: CampaignProjectRow[]; canDeleteProjects?: boolean;
  canRenameProjects?: boolean;
  inactiveProjectKeys?: string[];
}) {
  const { activeProjects, projectSummary, googleSources, facebookSources, facebookLinkCtr,
    googleComparison, facebookComparison, websiteComparison } = campaignPerformanceTotals(projects, inactiveProjectKeys);
  const inactiveKeys = new Set(inactiveProjectKeys);
  const cvr = projectSummary.conversionRate;
  const leadSummary = { connected: projectSummary.leadProjects, total: activeProjects.length,
    count: projectSummary.leadProjects ? projectSummary.leads : null };
  const appointmentSummary = { connected: projectSummary.appointmentProjects, total: activeProjects.length,
    count: projectSummary.appointmentProjects ? projectSummary.appointments : null };
  const issues = rows.flatMap((row) => {
    const basic = (["google", "leads", "appointments"] as const)
      .filter((key) => row[key].state !== "connected")
      .map((key) => ({ key: `${row.siteId}:${key}`, site: row.name, message: row[key].message }));
    const meta = facebookAccountSources(row).flatMap((account, index) =>
      (["facebook", "facebookLinkCtr", "facebookCampaignPages"] as const)
        .filter((key) => account[key].state === "unavailable" || (key === "facebook" && account[key].state === "not_configured"))
        .map((key) => ({ key: `${row.siteId}:${index}:${key}`, site: row.name, message: account[key].message })));
    const google = row.google.state === "connected" && row.googleCampaignPages.message
      ? [{ key: `${row.siteId}:googleCampaignPages`, site: row.name, message: row.googleCampaignPages.message }] : [];
    return [...basic, ...meta, ...google];
  });

  return (
    <div className="campaign-performance">
      {message ? <p className="data-notice">{message}</p> : null}
      {selectedManager ? <p className="campaign-filter-summary">{number.format(projects.length)} van {number.format(totalProjects)} projectpagina’s</p> : null}
      <section className="campaign-channel-grid" aria-label="Advertentie- en website-KPI's">
        <ChannelPanel name="Google" sources={googleSources} comparison={googleComparison} />
        <ChannelPanel name="Facebook" sources={facebookSources} linkCtr={facebookLinkCtr} comparison={facebookComparison} />
        <ConversionPanel name="Leads" summary={leadSummary} detail="Unieke contacten met de tags ledoux + brochure, ledoux + contact of ledoux + teaser en een opportunity in de projectpipeline uit de gekozen periode. Een afspraaktag heeft voorrang." />
        <ConversionPanel name="Afspraken" summary={appointmentSummary}
          detail="Unieke contacten met ledoux en de tag afspraak, appointment of afspraak aangevraagd en een opportunity in de projectpipeline uit de gekozen periode." />
        <WebsiteCvrPanel value={percentage(cvr)} detail="CRM-leads en afspraken gedeeld door websitebezoekers van de gekoppelde projectpagina’s"
          comparison={formatBelowAverage(websiteComparison, "project", "projecten", "CVR")}
          availability={projectSummary.measuredProjects > 0 ? `${projectSummary.measuredProjects} van ${activeProjects.length} projectpagina’s met metingen` : "Nog geen conversiemetingen"} />
      </section>

      <section className="panel campaign-overview" aria-labelledby="campaign-projects-title">
        <CampaignProjectTable hiddenProjects={hiddenProjects} canDeleteProjects={canDeleteProjects} info={<details className="campaign-project-info">
          <summary aria-label="Meer informatie over de projectcijfers" title="Toelichting tonen of verbergen"><Info size={20} aria-hidden="true" /></summary>
          <div className="campaign-info-content"><p>Met Meetellen schakel je een projectrij uit of opnieuw in. Uitgeschakelde rijen blijven grijs zichtbaar en tellen niet mee in spend, CTR, leads, afspraken, CVR en vergelijkingen bovenaan. Deze keuze blijft voor alle periodes gelden totdat je de rij weer inschakelt.</p><p>Facebook en Google tonen per project één gewogen gemiddelde CTR, de totale spend en Live zodra minstens één campagne live is. Beweeg over een cijfer of status voor de afzonderlijke campagnes. Google CTR onder {GOOGLE_CTR_BENCHMARK_PERCENT}%, Facebook CTR onder {CAMPAIGN_CTR_BENCHMARK_PERCENT}% en project-CVR onder {PROJECT_CVR_BENCHMARK_PERCENT}% zijn rood, vanaf die grenzen groen; de kleur wordt sterker verder van de grens. CTR en spend gelden voor de gekozen periode; Live is de huidige status. Bij een campagne voor meerdere projectpagina’s gelden CTR en spend voor die pagina’s samen. Leads en afspraken komen uit de gekoppelde GoHighLevel-projectpipeline. Ontbrekende CRM-data wordt met een streepje en een melding getoond. De contacttags bepalen de telling: ledoux + brochure, ledoux + contact of ledoux + teaser is een lead; ledoux met afspraak, appointment of afspraak aangevraagd is een afspraak. Bij meerdere tags heeft afspraak voorrang. De periode gebruikt de aanmaakdatum van de opportunity in de projectpipeline, zodat een bestaand contact met een nieuwe projectaanvraag ook meetelt. Project-CVR is (leads + afspraken) gedeeld door websitebezoekers.</p></div>
        </details>} columns={[
          { key: "included", label: "Meetellen", sortable: false },
          { key: "title", label: "Projectpagina", text: true },
          { key: "live", label: "Facebook live" },
          { key: "googleLive", label: "Google live" },
          { key: "ctr", label: "Facebook CTR (link)", description: "Gemiddelde CTR, gewogen op vertoningen" },
          { key: "spend", label: "Facebook spend", description: "Totale spend van de campagnes binnen het project" },
          { key: "googleCtr", label: "Google CTR", description: "Gemiddelde CTR, gewogen op vertoningen" },
          { key: "googleSpend", label: "Google spend", description: "Totale spend van de campagnes binnen het project" },
          { key: "visitors", label: "Bezoekers" },
          { key: "leads", label: "Leads (CRM)" }, { key: "appointments", label: "Afspraken (CRM)" }, { key: "cvr", label: "Project CVR" }, { key: "actions", label: "Acties", sortable: false }
        ]} rows={projects.map((project) => {
          const inactive = inactiveKeys.has(projectPageKey({ siteId: project.siteId, path: project.sourcePath }));
          const google = summarizeGoogleProjectCampaigns(project.googleCampaigns);
          const facebook = summarizeFacebookProjectCampaigns(project.campaigns);
          const manager = accountManagers[projectPageKey({ siteId: project.siteId, path: project.sourcePath })];
          return {
            key: project.key,
            accountManagerId: manager?.accountManagerId ?? null,
            accountManagerName: manager?.accountManagerName ?? null,
            sortValues: {
              title: project.title, ctr: facebook.ctr,
              spend: project.campaigns.length ? project.campaigns.reduce((sum, campaign) => sum + campaign.spend, 0) : null,
              live: liveSortValue(project.campaigns.map((campaign) => campaign.live)),
              googleCtr: google.ctr,
              googleSpend: project.googleCampaigns.length ? project.googleCampaigns.reduce((sum, campaign) => sum + campaign.spend, 0) : null,
              googleLive: liveSortValue(project.googleCampaigns.map((campaign) => campaign.live)),
              visitors: project.visitors, leads: project.leads, appointments: project.appointments, cvr: project.cvr
            },
            content: <tr key={project.key} className={inactive ? "campaign-project-row--inactive" : undefined}
              data-project-key={project.key} data-account-manager-id={manager?.accountManagerId ?? "unassigned"} data-included={!inactive}>
              <td className="campaign-project-inclusion-cell"><CampaignProjectInclusionToggle siteId={project.siteId}
                path={project.sourcePath} title={project.title} inactive={inactive} disabled={!canDeleteProjects} /></td>
              <th scope="row"><CampaignProjectTitle siteId={project.siteId} path={project.sourcePath} title={project.title}
                url={project.url} disabled={!canRenameProjects} />
                {manager?.accountManagerName ? <span className="cell-muted campaign-project-manager" title={[manager.reason, manager.clientName, manager.grippProjectName].filter(Boolean).join(" · ")}>Accountmanager: {manager.accountManagerName}</span>
                  : <a className="cell-muted campaign-project-manager" href="/dashboard?tab=data-management">Accountmanager: nog toe te wijzen</a>}
                <span className="cell-muted">{project.siteName}</span><span className="cell-muted" title={project.sourcePaths?.join("\n")}>{project.sourcePaths ? "Samengevoegde projectpagina’s" : project.sourcePath}</span>
                {inactive ? <span className="cell-muted">Uitgeschakeld · telt niet mee</span> : null}
                {project.crmMessage ? <span className="cell-muted">{project.crmMessage}</span> : null}</th>
              <td data-metric="status"><ProjectCampaignMetric project={project} summary={facebook} channel="facebook" metric="status" /></td>
              <td data-metric="google-status"><ProjectCampaignMetric project={project} summary={google} channel="google" metric="status" /></td>
              <td data-metric="ctr"><ProjectCampaignMetric project={project} summary={facebook} channel="facebook" metric="ctr" /></td>
              <td data-metric="spend"><ProjectCampaignMetric project={project} summary={facebook} channel="facebook" metric="spend" /></td>
              <td data-metric="google-ctr"><ProjectCampaignMetric project={project} summary={google} channel="google" metric="ctr" /></td>
              <td data-metric="google-spend"><ProjectCampaignMetric project={project} summary={google} channel="google" metric="spend" /></td>
              <td><strong>{project.visitors === null ? "—" : number.format(project.visitors)}</strong></td>
              <td><ConversionSourceValue value={project.leads} source={project.leadSource} label="Leads" /></td>
              <td><ConversionSourceValue value={project.appointments} source={project.appointmentSource} label="Afspraak" /></td>
              <td><strong className="campaign-project-cvr-value" style={{ color: rateColor(project.cvr, PROJECT_CVR_BENCHMARK_PERCENT) }}>{percentage(project.cvr)}</strong>
                {!project.hasConversionMapping ? <span className="cell-muted">CRM-meting nog niet beschikbaar</span> : null}</td>
              <td className="campaign-project-actions-cell"><CampaignProjectRowButton siteId={project.siteId} path={project.sourcePath}
                title={project.title} disabled={!canDeleteProjects} /></td>
            </tr>
          };
        })} />
        {unmatchedCampaigns.length > 0 ? <div className="campaign-unmatched">
          <h3>Nog aan een projectpagina te koppelen</h3>
          <ul>{unmatchedCampaigns.map((campaign) => <li key={`${campaign.channel}:${campaign.siteId}:${campaign.accountId ?? ""}:${campaign.campaignId}`}>
            {campaign.siteName} — {campaign.channel === "google" ? "Google" : "Facebook"}: {campaign.campaignName}
          </li>)}</ul>
        </div> : null}
      </section>

      {issues.length > 0 || (metaSync && metaSync.state !== "not_configured") ? <div className="campaign-technical-details">
        {issues.length > 0 ? <details className="campaign-connection-details">
          <summary>Koppelingen aanvullen <span>{issues.length}</span></summary>
          <ul>{issues.map((issue) => <li key={issue.key}><strong>{issue.site}</strong> — {issue.message}</li>)}</ul>
        </details> : null}

        {metaSync && metaSync.state !== "not_configured" ? <details className="campaign-connection-details">
          <summary>Meta-accounts <span>{metaSync.accounts.length}</span></summary>
          <p>De databronnen worden op werkdagen tussen 08:00 en 19:00 maximaal één keer per uur vernieuwd. Campagnes worden via hun advertentielinks aan websites gekoppeld.</p>
          {syncHref ? <p><a className="header-meta-link" href={syncHref}>Nu synchroniseren</a></p> : null}
          {metaSync.message ? <p className="data-notice" role="status">{metaSync.message}</p> : null}
          <ul>{metaSync.accounts.map((account) => <li key={account.id}>
            <strong>{account.name}</strong> — {account.siteNames.length ? `Gekoppeld aan ${account.siteNames.join(", ")}.` : "Nog niet gekoppeld."}
            {account.message ? ` ${account.message}` : ""}
          </li>)}</ul>
        </details> : null}
      </div> : null}

      <details className="campaign-method-info">
        <summary aria-label="Meer informatie over de cijfers en databronnen" title="Toelichting tonen of verbergen"><Info size={20} aria-hidden="true" /><span>Over deze cijfers</span></summary>
        <div className="campaign-info-content"><p>
        Live = momenteel actief volgens het advertentieplatform. Google CTR = alle klikken ÷ vertoningen.
        Facebook link-CTR is het gemiddelde van de campagnepercentages, gewogen op vertoningen in de gekozen periode, ook bij gestopte campagnes.
        Facebook-cijfers tellen alleen campagnes met “Ledoux” in de naam, inclusief hun Instagram-plaatsingen.
        Projectpagina’s worden gekoppeld via vastgelegde campagnekoppelingen of de bestemmingslink van de advertenties.
        Leads hebben ledoux + brochure, ledoux + contact of ledoux + teaser als contacttags. Afspraken hebben ledoux en de tag afspraak, appointment of afspraak aangevraagd; deze combinatie heeft voorrang. De periode gebruikt de aanmaakdatum van de opportunity in de projectpipeline, zodat een bestaand contact met een nieuwe projectaanvraag ook meetelt.
        Beide tellingen gebruiken de gekozen periode. Ze zijn niet uitsluitend aan advertenties toegeschreven.
        Websitemetingen gebruiken de tijdzone Brussel; advertentiecijfers volgen de accounttijdzone.
        Bij onvolledige koppelingen tonen de kaarten alleen de beschikbare gegevens.
        </p></div>
      </details>
    </div>
  );
}

export function campaignPerformanceTotals(projects: CampaignProjectRow[], inactiveProjectKeys: string[] = []) {
  const inactiveKeys = new Set(inactiveProjectKeys);
  const activeProjects = projects.filter((project) => !inactiveKeys.has(projectPageKey({ siteId: project.siteId, path: project.sourcePath })));
  return {
    activeProjects,
    projectSummary: summarizeFilteredCampaignProjects(activeProjects),
    googleSources: projectAdSources(activeProjects, "google"),
    facebookSources: projectAdSources(activeProjects, "facebook"),
    facebookLinkCtr: filteredProjectLinkCtr(activeProjects),
    googleComparison: campaignBenchmarkComparison(projectCtrValues(activeProjects, "google"), GOOGLE_CTR_BENCHMARK_PERCENT),
    facebookComparison: campaignBenchmarkComparison(projectCtrValues(activeProjects, "facebook"), CAMPAIGN_CTR_BENCHMARK_PERCENT),
    websiteComparison: campaignBenchmarkComparison(activeProjects.map((project) => project.cvr)
      .filter((value): value is number => value !== null), PROJECT_CVR_BENCHMARK_PERCENT)
  };
}

function ConversionSourceValue({ value, source, label }: {
  value: number | null; source: "website" | "crm" | null; label: string;
}) {
  const sourceLabel = source === "crm" ? "GoHighLevel CRM" : source === "website" ? "Website" : "Niet gekoppeld";
  const display = value === null ? "—" : number.format(value);
  return <strong tabIndex={0} title={`Bron: ${sourceLabel}`} aria-label={`${label}: ${display}. Bron: ${sourceLabel}`}>{display}</strong>;
}

function ProjectCampaignMetric({ project, summary, metric, channel }: {
  project: CampaignProjectRow; summary: ReturnType<typeof summarizeGoogleProjectCampaigns>; metric: "ctr" | "spend" | "status"; channel: "facebook" | "google";
}) {
  const campaigns = channel === "google" ? project.googleCampaigns : project.campaigns;
  const state = channel === "google" ? project.googleState : project.facebookState;
  if (!campaigns.length) return metric === "status"
    ? <span className="cell-muted">{state === "not_configured" ? "Niet gekoppeld"
      : state === "unavailable" ? "Niet beschikbaar" : "Geen campagne"}</span>
    : <strong>—</strong>;
  const status = (live: boolean | null) => live === true ? "Live" : live === false ? "Niet live" : "Onbekend";
  const detail = campaigns.map((campaign) => [
    campaign.name,
    `CTR: ${percentage(campaign.ctr)} · Spend: ${formatSpend([{ amount: campaign.spend, currency: campaign.currency }])} · ${status(campaign.live)}`,
    ...(campaign.unavailable || (campaign.ctr === null && campaign.impressions > 0) ? ["CTR niet beschikbaar."]
      : campaign.impressions === 0 ? ["Geen vertoningen in deze periode."] : []),
    ...(campaign.projectCount > 1 ? [`CTR en spend voor ${campaign.projectCount} projectpagina’s samen.`] : [])
  ].join("\n")).join("\n\n");
  const title = `${channel === "facebook" ? "Facebook" : "Google"}-campagnes · ${project.title}\nCTR gewogen op vertoningen; spend opgeteld.\n\n${detail}`;
  const value = metric === "ctr" ? percentage(summary.ctr) : metric === "spend" ? formatSpend(summary.spend) : status(summary.live);
  return <span className="campaign-project-summary campaign-ctr-trigger" tabIndex={0} title={title} aria-label={`${value}. ${title}`}>
    {metric === "status" ? <span className={`campaign-status campaign-status--${summary.live === true ? "live" : summary.live === false ? "offline" : "unknown"}`}>
      <i aria-hidden="true" />{value}
    </span> : <strong style={metric === "ctr" ? { color: rateColor(summary.ctr, channel === "google" ? GOOGLE_CTR_BENCHMARK_PERCENT : CAMPAIGN_CTR_BENCHMARK_PERCENT) } : undefined}>{value}</strong>}
  </span>;
}

function projectAdSources(projects: CampaignProjectRow[], channel: "facebook" | "google"): CampaignSource<AdPerformance>[] {
  const accounts = new Map<string, { accountId: string; currency: string; campaigns: Map<string, AdCampaign> }>();
  for (const project of projects) {
    const campaigns = channel === "google" ? project.googleCampaigns : project.campaigns;
    for (const campaign of campaigns) {
      const key = `${campaign.accountId}:${campaign.currency}`;
      const account = accounts.get(key) ?? { accountId: campaign.accountId, currency: campaign.currency, campaigns: new Map<string, AdCampaign>() };
      if (!account.campaigns.has(campaign.id)) account.campaigns.set(campaign.id, {
        id: campaign.id,
        name: campaign.name,
        live: campaign.live,
        clicks: "clicks" in campaign && typeof campaign.clicks === "number" ? campaign.clicks
          : campaign.ctr === null ? 0 : campaign.impressions * campaign.ctr / 100,
        impressions: campaign.impressions,
        spend: campaign.spend
      });
      accounts.set(key, account);
    }
  }
  return [...accounts.values()].map((account) => ({
    state: "connected" as const,
    message: "",
    data: { accountId: account.accountId, currency: account.currency, campaigns: [...account.campaigns.values()] }
  }));
}

function filteredProjectLinkCtr(projects: CampaignProjectRow[]): LinkCtrSummary {
  const campaigns = new Map<string, CampaignProjectRow["campaigns"][number]>();
  for (const project of projects) {
    for (const campaign of project.campaigns) campaigns.set(`${campaign.accountId}:${campaign.id}`, campaign);
  }
  const values = [...campaigns.values()];
  const measured = values.filter((campaign) => campaign.impressions > 0);
  const unavailable = measured.some((campaign) => campaign.unavailable || campaign.ctr === null);
  const impressions = measured.reduce((sum, campaign) => sum + campaign.impressions, 0);
  return {
    campaigns: values.length,
    unavailable,
    ctr: unavailable || impressions === 0 ? null
      : measured.reduce((sum, campaign) => sum + campaign.ctr! * campaign.impressions, 0) / impressions
  };
}

function ConversionPanel({ name, summary, detail }: {
  name: string; summary: ReturnType<typeof summarizeWebsiteConversions>; detail: string;
}) {
  return <article className="panel campaign-channel-panel">
    <div className="panel-heading"><h2>{name}</h2></div>
    <dl className="campaign-channel-metrics campaign-channel-metrics--single">
      <div><dt>Conversies</dt><dd>{summary.count === null ? "—" : number.format(summary.count)}</dd></div>
    </dl>
    <details className="campaign-channel-info">
      <summary aria-label={`Meer informatie over ${name}`} title="Toelichting tonen of verbergen"><Info size={20} aria-hidden="true" /></summary>
      <div className="campaign-info-content"><p>{detail}</p><small className="campaign-coverage">{summary.connected} van {summary.total} projectpagina’s met CRM-metingen</small></div>
    </details>
  </article>;
}

function WebsiteCvrPanel({ value, detail, availability, comparison }: {
  value: string; detail: string; availability: string; comparison: string;
}) {
  return <article className="panel campaign-channel-panel">
    <div className="panel-heading">
      <h2>Project CVR</h2>
    </div>
    <dl className="campaign-channel-metrics campaign-channel-metrics--single">
      <div><dt>Conversieratio</dt><dd>{value}</dd></div>
    </dl>
    <p className="campaign-benchmark">{comparison}</p>
    <details className="campaign-channel-info">
      <summary aria-label="Meer informatie over Project CVR" title="Toelichting tonen of verbergen"><Info size={20} aria-hidden="true" /></summary>
      <div className="campaign-info-content"><p>{detail}</p><small className="campaign-coverage">{availability}</small></div>
    </details>
  </article>;
}

function ChannelPanel({ name, sources, linkCtr, comparison }: {
  name: string; sources: CampaignSource<AdPerformance>[]; linkCtr?: LinkCtrSummary; comparison: CampaignBenchmarkComparison;
}) {
  const summary = summarizeAds(sources);
  return <article className="panel campaign-channel-panel">
    <div className="panel-heading">
      <h2>{name} Ads</h2>
    </div>
    <dl className="campaign-channel-metrics">
      <div><dt>{linkCtr ? `Facebook link-CTR${linkCtr.campaigns > 1 ? " (gewogen)" : ""}` : `${name} CTR`}</dt>
        <dd style={{ color: rateColor(linkCtr ? linkCtr.ctr : summary.ctr, comparison.benchmark) }}>{percentage(linkCtr ? linkCtr.ctr : summary.ctr)}</dd></div>
      <div><dt>{name} spend</dt><dd>{formatSpend(summary.spend)}</dd></div>
    </dl>
    <p className="campaign-benchmark">{formatBelowAverage(comparison, "project", "projecten", "CTR")}</p>
    <details className="campaign-channel-info">
      <summary aria-label={`Meer informatie over ${name} Ads`} title="Toelichting tonen of verbergen"><Info size={20} aria-hidden="true" /></summary>
      <div className="campaign-info-content">
        <p>{coverage(summary, "website-accountkoppelingen")}</p>
        {linkCtr ? <p>CTR (taux de clics sur le lien) uit Ads Manager, per Ledoux-campagne in de gekozen periode, ook als die nu niet meer live is.</p> : null}
        {linkCtr && linkCtr.campaigns > 1 ? <p>
          Gewogen op vertoningen per campagne. Hieronder zie je het gemiddelde per project; hover toont de afzonderlijke campagnes.
        </p> : null}
        {linkCtr?.unavailable ? <p>Link-CTR niet beschikbaar voor alle gekoppelde campagnes.</p> : null}
      </div>
    </details>
  </article>;
}

function formatBelowAverage(comparison: CampaignBenchmarkComparison, singular: string, plural: string, metric: string) {
  if (comparison.measured === 0) return `Geen ${plural} met ${metric}-meting`;
  return `${number.format(comparison.below)} van ${number.format(comparison.measured)} ${comparison.measured === 1 ? singular : plural} onder het gemiddelde (${metric} lager dan ${percent.format(comparison.benchmark)}%)`;
}

function projectCtrValues(projects: CampaignProjectRow[], channel: "facebook" | "google") {
  return projects.map((project) => channel === "google"
    ? summarizeGoogleProjectCampaigns(project.googleCampaigns).ctr
    : summarizeFacebookProjectCampaigns(project.campaigns).ctr)
    .filter((value): value is number => value !== null);
}

function formatSpend(values: { amount: number; currency: string }[]) {
  return values.length ? values.map(({ amount, currency }) => new Intl.NumberFormat("nl-BE", { style: "currency", currency }).format(amount)).join(" + ") : "—";
}

function coverage({ connected, total }: { connected: number; total: number }, label = "sites") {
  return connected === 0 ? "Nog geen gegevens beschikbaar" : `${connected} van ${total} ${label} gekoppeld${connected < total ? " · gedeeltelijk totaal" : ""}`;
}
