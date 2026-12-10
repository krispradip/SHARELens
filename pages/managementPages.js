import {
  KPI_CARD_DEFINITIONS,
  SCORE_FAMILIES
} from "../data/platformData.js";

import {
  MANAGEMENT_TARGETS,
  BU_LEAD_DASHBOARD,
  PROGRAMME_LEAD_DASHBOARD,
  MANAGEMENT_AMBASSADORS,
  MANAGEMENT_CAMPAIGNS,
  MANAGEMENT_TRAINING,
  MANAGEMENT_KNOWLEDGE_CHECKS,
  MANAGEMENT_ONBOARDING,
  MANAGEMENT_SUBMISSIONS,
  MANAGEMENT_RECOGNITION
} from "../data/managementData.js";

import { getInteractionSnapshot } from "../services/interactionMetricsService.js";
import {isCorporateApiMode} from "../services/apiAuthClient.js";
import {getAmbassadorRequests,getAmbassadorRequestError,getLifecycleNotice,getBulkNotice,renderUatRecoveryPanel} from "../services/ambassadorRequestsService.js";
import {renderRoleAssignmentSelect} from "../services/roleManagementService.js";
import {getSubmissions} from "../services/submissionService.js";

import {
  getCreatedCampaigns,
  createManagementCampaign,
  getCommunicationResponses,
  recordAmbassadorReview,
  getAmbassadorReviews,
  getCreatedTrainingEvents,
  createTrainingEvent
} from "../services/managementActionService.js";


let managementCampaignComposerOpen = false;
let managementTrainingEventComposerOpen = false;
let managementKnowledgeCheckModalOpen = false;


/* =========================================================
   COMPONENT: Management Dashboard Renderer
   Owner: Pradip

   PURPOSE:
   Renders the BU Lead and Programme Lead home experiences
   from a shared production-shaped data contract.

   BUSINESS MEANING:
   Both roles use the same programme KPI framework but at
   different organisational scopes.

   INPUTS:
   Management dashboard data contract.

   OUTPUTS:
   KPI summary, organisational drill-down, attention areas,
   campaigns, training, Service Pulse, recognition and
   submission summaries.

   PRODUCTION DATA REQUIREMENT:
   Replace temporary managementData.js values with repository
   / API responses. UI markup should not change when the
   persistence layer moves to PostgreSQL / Aurora, Databricks
   or approved enterprise sources.

   CHANGE IMPACT:
   BU Lead / Team Lead home and Marian / Programme Lead home.
========================================================= */

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function formatNumber(value) {
  return value === null || value === undefined || value === "" ? "—" : Number(value).toLocaleString();
}

// Presentation only: monetary figures are illustrative until sales integration.
function formatSalesAed(value) {
  if(value===null||value===undefined)return "Unavailable";
  const amount = Number(value);
  if (amount < 1000000) {
    return `AED ${Math.round(amount).toLocaleString("en-AE")}`;
  }
  return `AED ${(amount / 1000000).toLocaleString("en-AE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}M`;
}


function statusClass(value, target, higherIsBetter = true) {
  if(value==null || target==null)return "neutral";
  const good =
    higherIsBetter
      ? value >= target
      : value <= target;

  return good
    ? "good"
    : "attention";
}


function managementCardDefinition(
  label
) {

  const definitions = {
    "Total Ambassadors":
      KPI_CARD_DEFINITIONS.totalAmbassadors,
    "Ambassadors":
      KPI_CARD_DEFINITIONS.totalAmbassadors,
    "Active":
      KPI_CARD_DEFINITIONS.activeRate,
    "Active Rate":
      KPI_CARD_DEFINITIONS.activeRate,
    "SHARE Performance":
      KPI_CARD_DEFINITIONS.sharePerformance,
    "Ambassador Performance":
      KPI_CARD_DEFINITIONS.ambassadorPerformance,
    "SHARE Acquisition":
      KPI_CARD_DEFINITIONS.acquisition,
    "Members Acquired":
      KPI_CARD_DEFINITIONS.acquisition,
    "Sales Penetration":
      KPI_CARD_DEFINITIONS.salesPenetration,
    "Service Pulse":
      KPI_CARD_DEFINITIONS.servicePulse,
    "Training Completion":
      KPI_CARD_DEFINITIONS.trainingCompletion,
    "Current Knowledge Score":
      KPI_CARD_DEFINITIONS.knowledgeScore,
    "Knowledge Score":
      KPI_CARD_DEFINITIONS.knowledgeScore
  };

  return definitions[label] || "";
}


function managementInfoTooltip(
  text
) {

  if (!text) {
    return "";
  }

  return `
    <span
      class="v12-tooltip-wrap v12-management-tooltip-wrap"
      onclick="event.stopPropagation()"
    >
      <button
        type="button"
        class="v12-tooltip-trigger"
        aria-label="More information"
        onclick="event.stopPropagation()"
      >
        i
      </button>

      <span class="v12-tooltip-content">
        ${text}
      </span>
    </span>
  `;
}


function managementKpiCard(
  label,
  value,
  target,
  suffix = "",
  route = "",
  helper = "",
  totalSalesAed = null
) {

  const numeric = value == null ? null : Number(value);

  const display = numeric == null ? "Unavailable" :
    suffix === "%"
      ? `${numeric.toFixed(
          Number.isInteger(numeric)
            ? 0
            : 1
        )}%`
      : suffix
        ? `${formatNumber(numeric)}${suffix}`
        : formatNumber(numeric);

  const targetDisplay =
    target == null
      ? ""
      : `Target ${target}${suffix === "%" ? "%" : ""}`;

  const definition =
    managementCardDefinition(
      label
    );

  return `
    <div
      class="v12-management-kpi ${route ? "is-clickable" : ""}"
      ${route
        ? `
          role="button"
          tabindex="0"
          onclick="navigateTo('${route}')"
          onkeydown="if(event.key==='Enter' || event.key===' '){event.preventDefault();navigateTo('${route}')}"
        `
        : ""
      }
    >
      <div class="v12-management-kpi-top">

        <span class="v12-management-kpi-label">
          ${label}
          ${managementInfoTooltip(
            definition
          )}
        </span>

        ${targetDisplay
          ? `<em>${targetDisplay}</em>`
          : ""
        }
      </div>

      <strong>${display}</strong>

      ${label === "Sales Penetration" && Number.isFinite(totalSalesAed)
        ? `
          <div class="v12-management-sales-values" aria-label="Illustrative month-to-date sales values">
            <div>
              <span>Total sales</span>
              <strong>${formatSalesAed(totalSalesAed)}</strong>
            </div>
            <div>
              <span>SHARE sales</span>
              <strong>${formatSalesAed(totalSalesAed * numeric / 100)}</strong>
            </div>
            <small>Illustrative · MTD</small>
          </div>
        `
        : ""
      }

      <div class="v12-management-kpi-bottom">
        <span class="${
          target == null
            ? ""
            : statusClass(
                numeric,
                target
              )
        }">
          ${
            target == null
              ? helper
              : numeric >= target
                ? "On target"
                : "Below target"
          }
        </span>

        ${route
          ? "<span>View →</span>"
          : ""
        }
      </div>
    </div>
  `;
}


function managementHeader(
  eyebrow,
  title,
  subtitle,
  scope
) {

  return `
    <div class="v12-management-page-head">

      <div>
        <span class="v12-management-eyebrow">
          ${eyebrow}
        </span>

        <h1>${title}</h1>

        <p>${subtitle}</p>
      </div>

    </div>
  `;
}


function managementFilterBar(isProgrammeLead) {

  return `
    <section class="v12-management-filterbar">

      ${isProgrammeLead
        ? `
          <label>
            <span>Country</span>
            <select>
              <option>All Countries</option>
              <option>UAE</option>
              <option>KSA</option>
              <option>Egypt</option>
              <option>Oman</option>
            </select>
          </label>
        `
        : ""
      }

      <label>
        <span>Business Unit</span>
        <select>
          <option>
            ${isProgrammeLead
              ? "All Business Units"
              : "Entertainment"
            }
          </option>
        </select>
      </label>

      <label>
        <span>Brand</span>
        <select>
          <option>All Brands</option>
        </select>
      </label>

      <label>
        <span>Period</span>
        <select>
          <option>Month to Date</option>
          <option>Quarter to Date</option>
          <option>Year to Date</option>
        </select>
      </label>

    </section>
  `;
}


function attentionCard(items, route) {

  return `
    <section class="dashboard-card v12-management-panel">

      <div class="v12-management-panel-head">
        <h2>REQUIRES ATTENTION</h2>

        <button
          class="small-button"
          onclick="navigateTo('${route}')"
        >
          View all
        </button>
      </div>

      <div class="v12-management-attention-list">
        ${items.map(item => `
          <button
            onclick="navigateTo('${item.route}')"
            class="v12-management-attention-row"
          >
            <span class="v12-severity ${item.severity.toLowerCase()}">
              ${item.severity}
            </span>

            <div>
              <strong>${item.title}</strong>
              <small>${item.detail}</small>
            </div>

            <span>→</span>
          </button>
        `).join("")}
      </div>

    </section>
  `;
}


function brandPerformanceTable(items, route) {

  return `
    <section class="dashboard-card v12-management-panel v12-brand-performance-panel">

      <div class="v12-management-panel-head">
        <h2>PERFORMANCE BY BRAND</h2>

        <button
          class="small-button"
          onclick="navigateTo('${route}')"
        >
          View details
        </button>
      </div>

      <div class="v12-management-table">

        <div class="v12-management-table-head">
          <span>Brand</span>
          <span>Ambassadors</span>
          <span>Active</span>
          <span>SHARE Perf.</span>
          <span>Ambassador Perf.</span>
          <span>Sales Pen.</span>
          <span>Service Pulse</span>
        </div>

        ${items.map(item => `
          <div class="v12-management-table-row">
            <strong>${item.name}</strong>
            <span class="v12-brand-metric" data-label="Ambassadors">${formatNumber(item.ambassadors)}</span>
            <span class="v12-brand-metric" data-label="Active">${item.activeRate==null?"Unavailable":item.activeRate+"%"}</span>
            <span class="v12-brand-metric" data-label="SHARE Performance">${item.sharePerformance==null?"Unavailable":item.sharePerformance+"%"}</span>
            <span class="v12-brand-metric" data-label="Ambassador Performance">${item.ambassadorPerformance==null?"Unavailable":item.ambassadorPerformance+"%"}</span>
            <span class="v12-brand-metric ${statusClass(item.salesPenetration, MANAGEMENT_TARGETS.salesPenetration)}" data-label="Sales Penetration">
              ${item.salesPenetration==null?"Unavailable":item.salesPenetration+"%"}
            </span>
            <span class="v12-brand-metric ${statusClass(item.servicePulse, MANAGEMENT_TARGETS.servicePulse)}" data-label="Service Pulse">
              ${item.servicePulse==null?"Unavailable":item.servicePulse+"%"}
            </span>
          </div>
        `).join("")}

      </div>

    </section>
  `;
}


function buPerformanceTable(items, route) {

  return `
    <section class="dashboard-card v12-management-panel">

      <div class="v12-management-panel-head">
        <h2>PERFORMANCE BY BUSINESS UNIT</h2>

        <button
          class="small-button"
          onclick="navigateTo('${route}')"
        >
          View details
        </button>
      </div>

      <div class="v12-management-table">

        <div class="v12-management-table-head">
          <span>Business Unit</span>
          <span>Ambassadors</span>
          <span>Active</span>
          <span>SHARE Perf.</span>
          <span>Ambassador Perf.</span>
          <span>Sales Pen.</span>
          <span>Service Pulse</span>
        </div>

        ${items.map(item => `
          <div class="v12-management-table-row">
            <strong>${item.name}</strong>
            <span>${formatNumber(item.ambassadors)}</span>
            <span>${item.activeRate==null?"Unavailable":item.activeRate+"%"}</span>
            <span>${item.sharePerformance==null?"Unavailable":item.sharePerformance+"%"}</span>
            <span>${item.ambassadorPerformance==null?"Unavailable":item.ambassadorPerformance+"%"}</span>
            <span class="${statusClass(item.salesPenetration, MANAGEMENT_TARGETS.salesPenetration)}">
              ${item.salesPenetration==null?"Unavailable":item.salesPenetration+"%"}
            </span>
            <span class="${statusClass(item.servicePulse, MANAGEMENT_TARGETS.servicePulse)}">
              ${item.servicePulse==null?"Unavailable":item.servicePulse+"%"}
            </span>
          </div>
        `).join("")}

      </div>

    </section>
  `;
}


function campaignCard(data, route, programmeLead = false) {
  const activity = getInteractionSnapshot(programmeLead);

  return `
    <section class="dashboard-card v12-management-panel">

      <div class="v12-management-panel-head">
        <h2>CAMPAIGNS & COMMUNICATIONS</h2>

        <button
          class="primary-small"
          onclick="navigateTo('${route}')"
        >
          + New campaign
        </button>
      </div>

      <div class="v12-management-mini-grid">
        <div>
          <span>Active campaigns</span>
          <strong>${isCorporateApiMode ? activity.publishedCampaigns : data.active + activity.publishedCampaigns}</strong>
        </div>

        <div>
          <span>Participation</span>
          <strong>${data.participationRate == null ? "Not available" : data.participationRate+"%"}</strong>
        </div>

        ${data.broadcasts != null
          ? `
            <div>
              <span>Broadcasts</span>
              <strong>${isCorporateApiMode ? activity.publishedBroadcasts : data.broadcasts + activity.publishedBroadcasts}</strong>
            </div>

            <div>
              <span>Acknowledgement</span>
              <strong>${data.acknowledgementRate == null ? "Not available" : data.acknowledgementRate+"%"}</strong>
            </div>
          `
          : `
            <div>
              <span>Submissions</span>
              <strong>${formatNumber(data.submissions)}</strong>
            </div>

            <div>
              <span>Participating stores</span>
              <strong>${formatNumber(data.participatingStores)}</strong>
            </div>
          `
        }

        <div>
          <span>Recorded campaign responses</span>
          <strong>${activity.campaignResponses}</strong>
        </div>
        <div>
          <span>Recorded acknowledgements</span>
          <strong>${activity.broadcastAcknowledgements}</strong>
        </div>
      </div>

    </section>
  `;
}


function trainingCard(data, route, programmeLead = false) {
  const activity = getInteractionSnapshot(programmeLead);

  return `
    <section class="dashboard-card v12-management-panel">

      <div class="v12-management-panel-head">
        <h2>TRAINING & DEVELOPMENT</h2>

        <button
          class="small-button"
          onclick="navigateTo('${route}')"
        >
          View training
        </button>
      </div>

      <div class="v12-management-mini-grid">
        <div>
          <span>Online completion</span>
          <strong>${data.onlineCompletion==null?"Unavailable":data.onlineCompletion+"%"}</strong>
        </div>

        <div>
          <span>${data.inPersonSessions != null ? "In-person sessions" : "Physical sessions"}</span>
          <strong>${isCorporateApiMode ? activity.physicalTraining : (data.inPersonSessions ?? data.physicalSessions) + activity.physicalTraining}</strong>
        </div>

        <div>
          <span>${data.peopleReached != null ? "People reached" : "Evaluation score"}</span>
          <strong>${isCorporateApiMode ? activity.peopleReached : data.peopleReached != null ? data.peopleReached + activity.peopleReached : `${data.evaluationScore}/5`}</strong>
        </div>

        <div>
          <span>Knowledge score</span>
          <strong>${data.knowledgeScore==null?"Unavailable":data.knowledgeScore+"%"}</strong>
        </div>
      </div>

    </section>
  `;
}


function submissionCard(data, route, programmeLead = false) {
  const activity = getInteractionSnapshot(programmeLead);

  const entries = Object.entries(data).map(([key, value]) => [
    key, isCorporateApiMode ? (activity[key] ?? 0) : value + (activity[key] || 0)
  ]);

  return `
    <section class="dashboard-card v12-management-panel">

      <div class="v12-management-panel-head">
        <h2>FORMS & SUBMISSIONS</h2>

        <button
          class="small-button"
          onclick="navigateTo('${route}')"
        >
          Open hub
        </button>
      </div>

      <div class="v12-management-submission-grid">
        ${entries.map(([key, value]) => `
          <div>
            <span>${key
              .replace(/([A-Z])/g, " $1")
              .replace(/^./, char => char.toUpperCase())
            }</span>
            <strong>${formatNumber(value)}</strong>
          </div>
        `).join("")}
      </div>

    </section>
  `;
}


export function renderBULeadHomeV012() {

  const d =
    BU_LEAD_DASHBOARD;

  return `
    ${managementHeader(
      "BU LEAD",
      isCorporateApiMode ? "BU Lead Dashboard" : "Entertainment UAE Dashboard",
      "Manage Ambassador performance, participation, learning and programme activity across your brands.",
      d.scopeLabel
    )}

    ${managementFilterBar(false)}

    <div class="v12-management-kpi-grid">
      ${managementKpiCard("Total Ambassadors", d.totalAmbassadors, null, "", "ambassadors")}
      ${managementKpiCard("Active Rate", d.activeRate, MANAGEMENT_TARGETS.activeRate, "%", "ambassadors")}
      ${managementKpiCard("SHARE Performance", d.sharePerformance, MANAGEMENT_TARGETS.sharePerformance, "%", "team-performance")}
      ${managementKpiCard("Ambassador Performance", d.ambassadorPerformance, MANAGEMENT_TARGETS.ambassadorPerformance, "%", "team-performance")}
      ${managementKpiCard("SHARE Acquisition", d.acquisition, d.acquisitionTarget, "", "manager-acquisition")}
      ${managementKpiCard("Sales Penetration", d.salesPenetration, MANAGEMENT_TARGETS.salesPenetration, "%", "team-performance", "", d.totalSalesAed)}
      ${managementKpiCard("Service Pulse", d.servicePulse, MANAGEMENT_TARGETS.servicePulse, "%", "team-service-pulse")}
      ${managementKpiCard("Training Completion", d.trainingCompletion, MANAGEMENT_TARGETS.trainingCompletion, "%", "training-overview")}
    </div>

    <div class="v12-management-main-grid v12-brand-attention-grid">
      ${brandPerformanceTable(d.brands, "team-performance")}
      ${attentionCard(d.requiresAttention, "team-attention")}
    </div>

    <div class="v12-management-secondary-grid">
      ${campaignCard(d.campaignSummary, "manager-communications", false)}
      ${trainingCard(d.trainingSummary, "training-overview", false)}
    </div>

    ${submissionCard(d.submissions, "manager-hub", false)}
  `;
}


export function renderProgrammeLeadHomeV012() {

  const d =
    PROGRAMME_LEAD_DASHBOARD;

  return `
    ${managementHeader(
      "PROGRAMME LEAD",
      "SHARE Ambassador Programme",
      "Cross-business, cross-market view of programme performance and where intervention is required.",
      d.scopeLabel
    )}

    ${managementFilterBar(true)}

    <div class="v12-management-kpi-grid">
      ${managementKpiCard("Total Ambassadors", d.totalAmbassadors, null, "", "group-ambassadors")}
      ${managementKpiCard("Active Rate", d.activeRate, MANAGEMENT_TARGETS.activeRate, "%", "group-ambassadors")}
      ${managementKpiCard("SHARE Performance", d.sharePerformance, MANAGEMENT_TARGETS.sharePerformance, "%", "group-performance")}
      ${managementKpiCard("Ambassador Performance", d.ambassadorPerformance, MANAGEMENT_TARGETS.ambassadorPerformance, "%", "group-performance")}
      ${managementKpiCard("SHARE Acquisition", d.acquisition, d.acquisitionTarget, "", "group-acquisition")}
      ${managementKpiCard("Sales Penetration", d.salesPenetration, MANAGEMENT_TARGETS.salesPenetration, "%", "group-performance", "", d.totalSalesAed)}
      ${managementKpiCard("Service Pulse", d.servicePulse, MANAGEMENT_TARGETS.servicePulse, "%", "service-pulse")}
      ${managementKpiCard("Training Completion", d.trainingCompletion, MANAGEMENT_TARGETS.trainingCompletion, "%", "group-training")}
    </div>

    <div class="v12-management-main-grid">
      ${buPerformanceTable(d.businessUnits, "group-performance")}
      ${attentionCard(d.requiresAttention, "group-attention")}
    </div>

    <div class="v12-management-secondary-grid">
      ${campaignCard(d.campaignSummary, "group-communications", true)}
      ${trainingCard(d.trainingSummary, "group-training", true)}

      <section class="dashboard-card v12-management-panel">
        <div class="v12-management-panel-head">
          <h2>SERVICE PULSE</h2>

          <button
            class="small-button"
            onclick="navigateTo('service-pulse')"
          >
            Open Service Pulse
          </button>
        </div>

        <div class="v12-management-mini-grid">
          <div>
            <span>Average score</span>
            <strong>${d.servicePulseSummary.score==null?"Unavailable":d.servicePulseSummary.score+"%"}</strong>
          </div>

          <div>
            <span>Assessments</span>
            <strong>${formatNumber(d.servicePulseSummary.assessments||0)}</strong>
          </div>

          <div>
            <span>Compliant stores</span>
            <strong>${d.servicePulseSummary.compliantStores==null?"Unavailable":d.servicePulseSummary.compliantStores+"%"}</strong>
          </div>
        </div>
      </section>

      <section class="dashboard-card v12-management-panel">
        <div class="v12-management-panel-head">
          <h2>REWARDS & RECOGNITION</h2>

          <button
            class="small-button"
            onclick="navigateTo('group-recognition')"
          >
            View all
          </button>
        </div>

        <div class="v12-management-mini-grid">
          <div>
            <span>Spark recognition</span>
            <strong>${formatNumber(d.recognition.sparks)}</strong>
          </div>

          <div>
            <span>Service Pulse winners</span>
            <strong>${d.recognition.servicePulseWinners}</strong>
          </div>

          <div>
            <span>Top Ambassadors</span>
            <strong>${d.recognition.topAmbassadors}</strong>
          </div>
        </div>
      </section>
    </div>

    ${submissionCard(d.submissions, "group-hub", true)}
  `;
}


/* =========================================================
   MANAGEMENT DRILL-DOWN PAGES
   Owner: Pradip

   PURPOSE:
   Working operational layouts for BU Lead and Programme
   Lead personas.

   BUSINESS MEANING:
   These pages turn the management dashboard into a usable
   operating workspace rather than a collection of summary
   cards.

   PRODUCTION DATA REQUIREMENT:
   Read models should come from APIs / repositories. Actions
   should write through authenticated services to the
   approved transactional database and external systems.
========================================================= */

function scopedAmbassadors(programmeLead) {
  // Backend enforces organisation access and returns only authorised Ambassadors.
  return MANAGEMENT_AMBASSADORS;
}


function pageShell(
  programmeLead,
  eyebrow,
  title,
  subtitle,
  body
) {

  const scope =
    programmeLead
      ? PROGRAMME_LEAD_DASHBOARD.scopeLabel
      : BU_LEAD_DASHBOARD.scopeLabel;

  return `
    ${managementHeader(
      eyebrow,
      title,
      subtitle,
      scope
    )}

    ${managementFilterBar(
      programmeLead
    )}

    ${body}
  `;
}


function attentionSummaryGrid(
  programmeLead
) {

  const ambassadors =
    scopedAmbassadors(
      programmeLead
    );

  const inactivity =
    ambassadors.filter(
      item =>
        item.activity !==
        "Active"
    ).length;

  const belowSales =
    ambassadors.filter(
      item =>
        item.salesPenetration != null && item.salesPenetration <
        MANAGEMENT_TARGETS
          .salesPenetration
    ).length;

  const belowPulse =
    ambassadors.filter(
      item =>
        item.servicePulse != null && item.servicePulse <
        MANAGEMENT_TARGETS
          .servicePulse
    ).length;

  const overdueTraining =
    ambassadors.filter(
      item =>
        item.trainingCompletion != null && item.trainingCompletion <
        MANAGEMENT_TARGETS
          .trainingCompletion
    ).length;

  return `
    <div class="v12-management-kpi-grid">
      ${managementKpiCard(
        "Inactivity Reviews",
        inactivity,
        null,
        "",
        programmeLead
          ? "group-ambassadors"
          : "ambassadors",
        "Human review required"
      )}

      ${managementKpiCard(
        "Below Sales Target",
        belowSales,
        null,
        "",
        programmeLead
          ? "group-performance"
          : "team-performance",
        "Ambassadors in scope"
      )}

      ${managementKpiCard(
        "Below Service Pulse",
        belowPulse,
        null,
        "",
        "service-pulse",
        "Below 85% threshold"
      )}

      ${managementKpiCard(
        "Training Follow-up",
        overdueTraining,
        null,
        "",
        programmeLead
          ? "group-training"
          : "training-overview",
        "Below completion target"
      )}
    </div>
  `;
}


export function renderManagementPerformanceV012(
  programmeLead = false
) {

  const source =
    programmeLead
      ? PROGRAMME_LEAD_DASHBOARD
      : BU_LEAD_DASHBOARD;

  const hierarchy =
    programmeLead
      ? source.businessUnits
      : source.brands;

  const label =
    programmeLead
      ? "Business Unit"
      : "Brand";

  return pageShell(
    programmeLead,
    "PERFORMANCE",
    programmeLead
      ? "Programme Performance"
      : "BU Programme Performance",
    "Review the same programme KPI framework used by Ambassadors, rolled up to your authorised organisational scope.",
    `
      <div class="v12-management-kpi-grid">
        ${managementKpiCard(
          "SHARE Performance",
          source.sharePerformance,
          MANAGEMENT_TARGETS.sharePerformance,
          "%"
        )}

        ${managementKpiCard(
          "Ambassador Performance",
          source.ambassadorPerformance,
          MANAGEMENT_TARGETS.ambassadorPerformance,
          "%"
        )}

        ${managementKpiCard(
          "Sales Penetration",
          source.salesPenetration,
          MANAGEMENT_TARGETS.salesPenetration,
          "%"
        )}

        ${managementKpiCard(
          "Service Pulse",
          source.servicePulse,
          MANAGEMENT_TARGETS.servicePulse,
          "%"
        )}

        ${managementKpiCard(
          "Training Completion",
          source.trainingCompletion,
          MANAGEMENT_TARGETS.trainingCompletion,
          "%"
        )}

        ${managementKpiCard(
          "Knowledge Score",
          source.knowledgeScore,
          MANAGEMENT_TARGETS.knowledgeScore,
          "%"
        )}
      </div>

      <section class="dashboard-card v12-management-panel">

        <div class="v12-management-panel-head">
          <h2>
            PERFORMANCE BY ${label.toUpperCase()}
          </h2>

          <span class="v12-data-source-note">
            Available data
          </span>
        </div>

        <div class="v12-management-table">

          <div class="v12-management-table-head">
            <span>${label}</span>
            <span>Ambassadors</span>
            <span>Active</span>
            <span>SHARE Perf.</span>
            <span>Ambassador Perf.</span>
            <span>Sales Pen.</span>
            <span>Service Pulse</span>
          </div>

          ${hierarchy
            .map(
              item => `
                <div class="v12-management-table-row">
                  <strong>${item.name}</strong>
                  <span>${formatNumber(item.ambassadors)}</span>
                  <span>${item.activeRate==null?"Unavailable":item.activeRate+"%"}</span>
                  <span>${item.sharePerformance==null?"Unavailable":item.sharePerformance+"%"}</span>
                  <span>${item.ambassadorPerformance==null?"Unavailable":item.ambassadorPerformance+"%"}</span>
                  <span class="${statusClass(
                    item.salesPenetration,
                    MANAGEMENT_TARGETS.salesPenetration
                  )}">
                    ${item.salesPenetration==null?"Unavailable":item.salesPenetration+"%"}
                  </span>
                  <span class="${statusClass(
                    item.servicePulse,
                    MANAGEMENT_TARGETS.servicePulse
                  )}">
                    ${item.servicePulse==null?"Unavailable":item.servicePulse+"%"}
                  </span>
                </div>
              `
            )
            .join("")}

        </div>

      </section>
    `
  );
}


export function renderManagementAttentionV012(
  programmeLead = false
) {

  const source =
    programmeLead
      ? PROGRAMME_LEAD_DASHBOARD
      : BU_LEAD_DASHBOARD;

  return pageShell(
    programmeLead,
    "PERFORMANCE",
    "Requires Attention",
    "Focus only on areas where the programme can take action, using controlled KPI gaps and activity signals.",
    `
      ${attentionSummaryGrid(
        programmeLead
      )}

      <section class="dashboard-card v12-management-panel">

        <div class="v12-management-panel-head">
          <h2>PRIORITY ACTION QUEUE</h2>
        </div>

        <div class="v12-management-attention-list">

          ${source
            .requiresAttention
            .map(
              item => `
                <button
                  class="v12-management-attention-row large"
                  onclick="navigateTo('${item.route}')"
                >
                  <span class="v12-severity ${item.severity.toLowerCase()}">
                    ${item.severity}
                  </span>

                  <div>
                    <strong>${item.title}</strong>
                    <small>${item.detail}</small>
                  </div>

                  <span>Review →</span>
                </button>
              `
            )
            .join("")}

        </div>

      </section>
    `
  );
}


export function renderManagementServicePulseV012(programmeLead=false){
  // Corporate bootstrap has already restricted submissions to the user's approved scope.
  const items=isCorporateApiMode?getSubmissions().filter(x=>x.type==="service-pulse"
    && !["draft","rejected"].includes(x.status)): [];
  const scored=items.filter(x=>x.data?.score!==null&&x.data?.score!==undefined&&x.data?.score!==""
    && Number.isFinite(Number(x.data.score))&&Number(x.data.score)>=0&&Number(x.data.score)<=100);
  const average=scored.length?Math.round(10*scored.reduce((sum,x)=>sum+Number(x.data.score),0)/scored.length)/10:null;
  const known=new Map(MANAGEMENT_AMBASSADORS.map(a=>[String(a.staffId),a.name]));
  const rows=[...scored].sort((a,b)=>new Date(b.activityAt||b.createdAt||0)-new Date(a.activityAt||a.createdAt||0));
  const stores=new Set(rows.map(x=>[x.data?.assessedStore,x.data?.assessedLocation].join("|")));
  const date=v=>{const d=new Date(v||0);return Number.isNaN(d.getTime())?"Not recorded":d.toLocaleDateString();};
  return pageShell(programmeLead,"SERVICE & QUALITY","Service Pulse",
    "Real Service Pulse assessments submitted by Ambassadors in your authorised organisational scope.",`
    <div class="v12-management-kpi-grid">
      ${managementKpiCard("Service Pulse",average,MANAGEMENT_TARGETS.servicePulse,"%")}
      ${managementKpiCard("Assessments",rows.length,null)}
      ${managementKpiCard("Assessed locations",stores.size,null)}
    </div>
    <section class="dashboard-card v12-management-panel">
      <div class="v12-management-panel-head"><h2>RECORDED SERVICE PULSE ASSESSMENTS</h2></div>
      <p>Scores are calculated from applicable Yes / No responses; N/A answers are excluded. Only saved PostgreSQL submissions appear below.</p>
      <div style="overflow-x:auto"><table class="s360-management-table">
        <thead><tr><th>Date</th><th>Submitted by</th><th>Country / BU</th><th>Brand / Assigned Store</th><th>Assessed Store</th><th>Assessed Location</th><th>Scenario</th><th>Employee observed</th><th>Score</th></tr></thead>
        <tbody>${rows.map(x=>`<tr>
          <td>${escapeHtml(date(x.activityAt||x.createdAt))}</td>
          <td>${escapeHtml(known.get(String(x.context?.staffId))||x.context?.staffId||"Unknown Ambassador")}</td>
          <td>${escapeHtml(x.context?.country||"")} / ${escapeHtml(x.context?.businessUnit||"")}</td>
          <td>${escapeHtml(x.context?.brand||"")} / ${escapeHtml(x.context?.store||"")}</td>
          <td>${escapeHtml(x.data?.assessedStore||"Not recorded")}</td>\n          <td>${escapeHtml(x.data?.assessedLocation||"Not recorded")}</td>\n          <td>${escapeHtml(x.data?.scenario||"")}</td>
          <td>${escapeHtml(x.data?.employee||"")}</td>
          <td>${Number(x.data.score)}%</td>
        </tr>`).join("")||'<tr><td colspan="9">No Service Pulse assessments have been recorded in your scope.</td></tr>'}</tbody>
      </table></div>
    </section>`);
}

export function renderManagementAmbassadorsV012(
  programmeLead = false
) {

  const items =
    scopedAmbassadors(
      programmeLead
    );

  const reviews =
    getAmbassadorReviews();

  return pageShell(
    programmeLead,
    "PEOPLE & AMBASSADORS",
    "Ambassadors",
    "Monitor active status, programme performance and intervention needs at individual Ambassador level.",
    `
      <div class="v12-management-kpi-grid">
        ${managementKpiCard(
          "Ambassadors",
          items.length,
          null,
          "",
          "",
          "Visible"
        )}

        ${managementKpiCard(
          "Active",
          items.filter(
            item =>
              item.activity ===
              "Active"
          ).length,
          null,
          "",
          "",
          "Based on Last Login"
        )}

        ${managementKpiCard(
          "Inactivity Review",
          items.filter(
            item =>
              item.activity !==
              "Active"
          ).length,
          null,
          "",
          "",
          "Human review required"
        )}

        ${managementKpiCard(
          "Reviews Recorded",
          reviews.length,
          null,
          "",
          "",
          "Review tracking"
        )}
      </div>

      <section class="dashboard-card v12-management-panel">

        <div class="v12-management-panel-head">
          <h2>AMBASSADOR POPULATION</h2>
        </div>

        <div class="v12-ambassador-table">

          <div class="v12-ambassador-table-head">
            <span>Ambassador</span>
            <span>Brand / Store</span>
            <span>Last Login</span>
            <span>Activity</span>
            <span>SHARE Perf.</span>
            <span>Ambassador Perf.</span>
            <span>Sales Pen.</span>
            <span>Service Pulse</span>
            <span></span>
          </div>

          ${items.map(item => `
            <div class="v12-ambassador-table-row">

              <div>
                <strong>${item.name}</strong>
                <small>${item.staffId} · ${item.bu}</small>
              </div>

              <div>
                <strong>${item.brand}</strong>
                <small>${item.store}</small>
              </div>

              <span>${item.lastLogin}</span>

              <span class="v12-activity-chip ${
                item.activity ===
                "Active"
                  ? "active"
                  : "review"
              }">
                ${item.activity}
              </span>

              <strong>${item.sharePerformance==null?"Unavailable":item.sharePerformance+"%"}</strong>
              <strong>${item.ambassadorPerformance==null?"Unavailable":item.ambassadorPerformance+"%"}</strong>

              <strong class="${statusClass(
                item.salesPenetration,
                MANAGEMENT_TARGETS.salesPenetration
              )}">
                ${item.salesPenetration==null?"Unavailable":item.salesPenetration+"%"}
              </strong>

              <strong class="${statusClass(
                item.servicePulse,
                MANAGEMENT_TARGETS.servicePulse
              )}">
                ${item.servicePulse==null?"Unavailable":item.servicePulse+"%"}
              </strong>

              <button
                class="small-button"
                onclick="reviewManagementAmbassadorV012('${item.id}')"
              >
                Review
              </button>

            </div>
          `).join("")}

        </div>

      </section>
    `
  );
}


export function renderManagementLifecycleV012(programmeLead=false){
  const esc=escapeHtml;
  const people=scopedAmbassadors(programmeLead);
  if(!programmeLead)return pageShell(false,"PEOPLE & AMBASSADORS","Ambassador Accounts",
    "Programme Lead manages account onboarding and offboarding.",`
      <section class="dashboard-card v12-management-panel">
        <h3>BU Ambassador Directory</h3>
        <p>Only the Programme Lead can create or offboard Ambassador accounts.</p>
        <p>Ambassadors in your organisational scope: ${people.length}</p>
      </section>`);
  const countries=["UAE","Saudi Arabia","Oman","Bahrain","Kuwait","Qatar","Egypt"];
  const bus=["Shopping Malls","Carrefour","Entertainment","Lifestyle"];
  return pageShell(true,"PEOPLE & AMBASSADORS","Onboarding & Offboarding",
    "Create and offboard Ambassador accounts directly. All new accounts receive a generated login ID. Admin or Programme Lead can reveal the temporary password once for secure handover.",`
    <section class="dashboard-card v12-management-panel">
      <div class="v12-management-panel-head"><h2>INDIVIDUAL AMBASSADOR ONBOARDING</h2></div>
      <form onsubmit="s360SubmitAmbassadorRequest(event)" class="s360-profile-grid" id="s360-lifecycle-onboard">
        <input type="hidden" name="request_type" value="onboard">
        ${renderRoleAssignmentSelect("ambassador")}
        <label class="s360-form-field">Full Name *<input name="display_name" required maxlength="120"></label>
        <label class="s360-form-field">Email Address *<input name="email_address" type="email" required maxlength="254" autocomplete="email"></label>
        <label class="s360-form-field">Employment Type *
          <select name="employment_type" required onchange="s360SetEmploymentType(this.value)">
            <option value="MAF">MAF</option><option value="Tenant">Tenant</option>
          </select>
        </label>
        <label class="s360-form-field">Country *
          <select name="country" required><option value="">Select Country</option>
          ${countries.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select>
        </label>
        <label class="s360-form-field">Business Unit (MAF only) *
          <select name="business_unit" required><option value="">Select BU</option>
          ${bus.map(c=>`<option value="${esc(c)}">${esc(c)}</option>`).join("")}</select>
        </label>
        <label class="s360-form-field" hidden>Tenant Company Name *
          <input name="employer" value="MAF" maxlength="120">
        </label>
        <label class="s360-form-field">Brand *<input name="brand" required maxlength="120"></label>
        <label class="s360-form-field">Store / Mall Location *<input name="store" required maxlength="120"></label>
        <label class="s360-form-field">Employer Staff ID <input name="external_staff_id" maxlength="120"></label>
        <label class="s360-form-field">SHARE Programme Membership ID <input name="share_membership_id" maxlength="120"></label>
        <label class="s360-form-field">Manager Name <input name="manager_name" maxlength="120"></label>
        <label class="s360-form-field">Reason / Notes <textarea name="reason" maxlength="500" rows="2"></textarea></label>
        <div class="s360-form-actions"><button class="primary-button s360-compact-button" type="submit">Create Ambassador & Queue Credentials</button></div>
      </form>
    </section>
    <section class="dashboard-card v12-management-panel">
      <div class="v12-management-panel-head"><h2>BULK AMBASSADOR ONBOARDING</h2></div>
      <p>Use the same fields and dropdown values as individual onboarding. Supports CSV and Excel (.xlsx), up to 100 Ambassadors per upload. Tenant BU must be blank.</p>
      <div id="s360-bulk-role-picker">${renderRoleAssignmentSelect("ambassador","","bulk_role_profile_id")}</div>
      <button type="button" class="small-button" onclick="s360DownloadOnboardingXlsxTemplate()">Download Excel Template (.xlsx)</button> <button type="button" class="small-button" onclick="s360DownloadOnboardingTemplate()">Download CSV Template</button>
      <label class="s360-form-field" style="margin-top:12px">Select completed CSV or Excel file
        <input type="file" accept=".csv,.xlsx" onchange="s360PreviewAmbassadorBulk(event)">
      </label>
      <p id="s360-bulk-status" role="status">${esc(getBulkNotice())}</p>
      <button id="s360-bulk-submit" type="button" disabled class="primary-button s360-compact-button" onclick="s360SubmitAmbassadorBulk()">Create Accounts & Queue Credentials</button>
    </section>
    <section class="dashboard-card v12-management-panel">
      <div class="v12-management-panel-head"><h2>AMBASSADOR OFFBOARDING</h2></div>
      <p>Deactivation immediately revokes access while retaining programme records.</p>
      <form id="s360-offboard-form" onsubmit="s360SubmitAmbassadorRequest(event)" class="s360-profile-grid">
        <input type="hidden" name="request_type" value="offboard">
        <label class="s360-form-field">Ambassador *
          <select name="ambassador_id" required><option value="">Select Ambassador</option>
          ${people.filter(p=>p.accountStatus!=="inactive").map(p=>`<option value="${esc(p.id)}">${esc(p.name)} · ${esc(p.staffId)} · ${esc(p.store)}</option>`).join("")}</select>
        </label>
        <label class="s360-form-field">Offboarding Reason *<textarea name="reason" required maxlength="500"></textarea></label>
        <div class="s360-form-actions"><button type="button" class="small-button" onclick="s360ResetProgrammeAmbassadorPassword()">Queue Password Reset</button> <button type="submit" class="primary-button s360-compact-button">Offboard Ambassador</button></div>
      </form>
    </section>
    <p id="s360-lifecycle-message" role="status">${esc(getLifecycleNotice())}</p>
    ${isCorporateApiMode?renderUatRecoveryPanel():""}
  `);
}

function campaignComposer(
  programmeLead
) {

  if (!managementCampaignComposerOpen) {
    return "";
  }

  return `
    <section class="dashboard-card v12-management-composer">

      <div class="v12-management-panel-head">
        <h2>CREATE CAMPAIGN / BROADCAST</h2>

        <button
          class="small-button"
          onclick="toggleManagementCampaignComposerV012()"
        >
          Close
        </button>
      </div>

      <div class="v12-management-form-grid">

        <label>
          <span>Type</span>
          <select id="mgmt-campaign-type">
            <option>Campaign</option>
            <option>Broadcast</option>
          </select>
        </label>

        <label>
          <span>Audience</span>
          <select id="mgmt-campaign-audience">
            <option>
              ${"All Ambassadors"
              }
            </option>
            ${[...new Set(scopedAmbassadors(programmeLead).map(item => item.brand))]
              .sort()
              .map(brand => `<option value="Brand:${escapeHtml(brand)}">Brand · ${escapeHtml(brand)}</option>`)
              .join("")}
            ${[...new Set(scopedAmbassadors(programmeLead).map(item => item.store))]
              .sort()
              .map(store => `<option value="Store:${escapeHtml(store)}">Store · ${escapeHtml(store)}</option>`)
              .join("")}
          </select>
        </label>

        <label class="wide">
          <span>Title</span>
          <input
            id="mgmt-campaign-title"
            placeholder="Campaign / broadcast title"
          >
        </label>

        <label class="wide">
          <span>Message</span>
          <textarea
            id="mgmt-campaign-message"
            rows="4"
            placeholder="What should the Ambassador know or do?"
          ></textarea>
        </label>

        <label>
          <span>Start date</span>
          <input
            id="mgmt-campaign-start"
            type="date"
          >
        </label>

        <label>
          <span>End date</span>
          <input
            id="mgmt-campaign-end"
            type="date"
          >
        </label>

      </div>

      <div class="v12-management-form-actions">
        <span>
          Writes through managementActionService.
        </span>

        <button
          class="primary-small"
          onclick="submitManagementCampaignV012()"
        >
          Publish
        </button>
      </div>

    </section>
  `;
}


export function renderManagementCampaignsV012(
  programmeLead = false
) {

  const created =
    getCreatedCampaigns();

  const items = [
    ...created,
    ...MANAGEMENT_CAMPAIGNS
  ];

  return pageShell(
    programmeLead,
    "CAMPAIGNS & COMMUNICATIONS",
    "Campaigns & Broadcasts",
    "Create programme communications, target the right audience and measure participation or acknowledgement.",
    `
      <div class="v12-management-actionbar">
        <div>
          <strong>${items.length}</strong>
          <span>campaigns / broadcasts visible</span>
        </div>

        <button
          class="primary-small"
          onclick="toggleManagementCampaignComposerV012()"
        >
          + New Campaign / Broadcast
        </button>
      </div>

      ${campaignComposer(
        programmeLead
      )}

      <section class="dashboard-card v12-management-panel">

        <div class="v12-management-panel-head">
          <h2>COMMUNICATION HISTORY</h2>
        </div>

        <div class="v12-campaign-list">

          ${items.map(item => {
            const isPublished = Boolean(item.createdAt);
            const responses = isPublished
              ? getCommunicationResponses(item.id, item.type)
              : [];
            return `
              <div class="v12-campaign-row">
                <span class="v12-campaign-type ${String(item.type).toLowerCase()}">
                  ${escapeHtml(item.type)}
                </span>
                <div>
                  <strong>${escapeHtml(item.title)}</strong>
                  <small>
                    ${escapeHtml(item.audience)} ·
                    ${escapeHtml(item.start || "Today")} →
                    ${escapeHtml(item.end || "Open")}
                  </small>
                </div>
                <span>${escapeHtml(item.status)}</span>
                <div>
                  <strong>${isPublished ? "—" : `${item.rate || 0}%`}</strong>
                  <small>
                    ${isPublished ? "Delivery not connected" : item.type === "Broadcast"
                      ? "acknowledged"
                      : "participated"}
                  </small>
                </div>
                <span>
                  ${isPublished
                    ? `${responses.length} recorded`
                    : `${formatNumber(item.participated || 0)} / ${formatNumber(item.sent || 0)}`}
                </span>
              </div>

              ${isPublished ? `
                <details class="v12-management-response-details">
                  <summary>
                    View ${responses.length} ${item.type === "Broadcast" ? "acknowledgement(s)" : "response(s)"}
                  </summary>
                  ${responses.length
                    ? responses.map(response => `
                      <div class="v12-management-response-row">
                        <strong>${escapeHtml(response.context?.ambassadorName || response.context?.staffId || "Ambassador")}</strong>
                        <span>${escapeHtml(
                          item.type === "Broadcast"
                            ? response.data?.reaction === "up" ? "👍 Acknowledged · Positive" : "👎 Acknowledged · Negative"
                            : response.data?.response || ""
                        )}</span>
                        <small>${escapeHtml(response.createdAt || "")}</small>
                      </div>
                    `).join("")
                    : `<p>No Ambassador interaction recorded in this browser yet.</p>`
                  }
                </details>
              ` : ""}
            `;
          }).join("")}

        </div>

      </section>
    `
  );
}


function trainingEventComposer() {

  if (!managementTrainingEventComposerOpen) {
    return "";
  }

  return `
    <section class="dashboard-card v12-management-composer">

      <div class="v12-management-panel-head">
        <h2>CREATE PHYSICAL / IN-STORE EVENT</h2>

        <button
          class="small-button"
          onclick="toggleManagementTrainingEventComposerV012()"
        >
          Close
        </button>
      </div>

      <div class="v12-management-form-grid">

        <label>
          <span>Event type</span>
          <select id="mgmt-event-type">
            <option>Training</option>
            <option>Huddle</option>
          </select>
        </label>

        <label>
          <span>Topic</span>
          <input
            id="mgmt-event-topic"
            placeholder="e.g. SHARE Member Onboarding"
          >
        </label>

        <label>
          <span>Date</span>
          <input
            id="mgmt-event-date"
            type="date"
          >
        </label>

        <label>
          <span>Start time</span>
          <input
            id="mgmt-event-time"
            type="time"
          >
        </label>

        <label>
          <span>Location</span>
          <input
            id="mgmt-event-location"
            placeholder="Mall / store / training room"
          >
        </label>

        <label>
          <span>Facilitator / Ambassador</span>
          <input
            id="mgmt-event-facilitator"
            placeholder="Name"
          >
        </label>

        <label>
          <span>Expected audience</span>
          <input
            id="mgmt-event-audience"
            type="number"
            min="1"
            placeholder="Number of people"
          >
        </label>

        <label class="wide">
          <span>Notes</span>
          <textarea
            id="mgmt-event-notes"
            rows="3"
            placeholder="Purpose, preparation or follow-up notes"
          ></textarea>
        </label>

      </div>

      <div class="v12-management-form-actions">
        <span>
          Production write path: authenticated API → training_events datastore.
        </span>

        <button
          class="primary-small"
          onclick="submitManagementTrainingEventV012()"
        >
          Create Event
        </button>
      </div>

    </section>
  `;
}


function knowledgeCheckMittiModal() {

  if (!managementKnowledgeCheckModalOpen) {
    return "";
  }

  return `
    <div class="v12-management-modal-backdrop">

      <section
        class="v12-management-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mitti-modal-title"
      >

        <span class="v12-management-eyebrow">
          KNOWLEDGE CHECK
        </span>

        <h2 id="mitti-modal-title">
          Create in Mitti / SafetyCulture
        </h2>

        <p>
          Knowledge Checks are authored and managed in Mitti / SafetyCulture.
          SHARE Service360 will surface participation, scores and knowledge gaps once
          the assessment data is available.
        </p>

        <div class="v12-management-modal-actions">

          <button
            class="small-button"
            onclick="closeManagementKnowledgeCheckModalV012()"
          >
            Cancel
          </button>

          <button
            class="primary-small"
            onclick="openMittiKnowledgeCheckV012()"
          >
            Continue to Mitti
          </button>

        </div>

      </section>

    </div>
  `;
}


export function renderManagementTrainingV012(
  programmeLead = false
) {

  const summary =
    programmeLead
      ? PROGRAMME_LEAD_DASHBOARD
          .trainingSummary
      : BU_LEAD_DASHBOARD
          .trainingSummary;

  const createdEvents =
    getCreatedTrainingEvents();

  const physicalSessions = [
    ...createdEvents,
    ...MANAGEMENT_TRAINING.physicalSessions
  ];

  return pageShell(
    programmeLead,
    "TRAINING & DEVELOPMENT",
    "Training",
    "Keep online learning and physical / in-store learning separate while presenting both through one management experience.",
    `
      <div class="v12-training-mode-grid">

        <section class="dashboard-card v12-management-panel">

          <div class="v12-management-panel-head">
            <h2>ONLINE TRAINING</h2>

            <span class="v12-data-source-note">
              Mitti / SafetyCulture
            </span>
          </div>

          <div class="v12-management-mini-grid">
            <div>
              <span>Completion</span>
              <strong>${summary.onlineCompletion}%</strong>
            </div>

            <div>
              <span>Courses tracked</span>
              <strong>${MANAGEMENT_TRAINING.onlineCourses.length}</strong>
            </div>
          </div>

          <div class="v12-training-list">
            ${MANAGEMENT_TRAINING
              .onlineCourses
              .map(
                item => `
                  <div class="v12-training-row">
                    <div>
                      <strong>${item.title}</strong>
                      <small>
                        ${item.assigned} assigned ·
                        ${item.overdue} overdue
                      </small>
                    </div>

                    <strong>${item.completion}%</strong>
                  </div>
                `
              )
              .join("")}
          </div>

          <button class="small-button">
            Open Mitti
          </button>

        </section>

        <section class="dashboard-card v12-management-panel">

          <div class="v12-management-panel-head">
            <h2>PHYSICAL / IN-STORE TRAINING</h2>

            <button
              class="primary-small"
              onclick="toggleManagementTrainingEventComposerV012()"
            >
              + Create Event
            </button>
          </div>

          ${trainingEventComposer()}

          <div class="v12-training-list">
            ${physicalSessions
              .map(
                item => `
                  <div class="v12-training-row">
                    <div>
                      <strong>
                        ${item.type} · ${item.topic}
                      </strong>

                      <small>
                        ${item.date} ·
                        ${item.location} ·
                        ${item.ambassador || item.facilitator}
                      </small>
                    </div>

                    <div class="v12-training-row-metrics">
                      <span>${item.reached} reached</span>
                      <strong>${item.completion}</strong>
                    </div>
                  </div>
                `
              )
              .join("")}
          </div>

        </section>

      </div>
    `
  );
}


export function renderManagementKnowledgeChecksV012(
  programmeLead = false
) {

  return pageShell(
    programmeLead,
    "TRAINING & DEVELOPMENT",
    "Knowledge Checks",
    "Monitor participation, score and question-level gaps and use those gaps to target corrective learning.",
    `
      <div class="v12-management-kpi-grid">
        ${managementKpiCard(
          "Current Knowledge Score",
          programmeLead
            ? PROGRAMME_LEAD_DASHBOARD.knowledgeScore
            : BU_LEAD_DASHBOARD.knowledgeScore,
          MANAGEMENT_TARGETS.knowledgeScore,
          "%"
        )}

        ${managementKpiCard(
          "Checks Available",
          MANAGEMENT_KNOWLEDGE_CHECKS.length,
          null,
          "",
          "",
          "Available checks"
        )}
      </div>

      ${knowledgeCheckMittiModal()}

      <section class="dashboard-card v12-management-panel">

        <div class="v12-management-panel-head">
          <h2>KNOWLEDGE CHECKS</h2>

          <button
            class="primary-small"
            onclick="openManagementKnowledgeCheckModalV012()"
          >
            + Create Knowledge Check
          </button>
        </div>

        ${MANAGEMENT_KNOWLEDGE_CHECKS
          .map(
            item => `
              <div class="v12-knowledge-check-row">

                <div>
                  <strong>${item.title}</strong>
                  <small>${item.period} · ${item.status}</small>
                </div>

                <div>
                  <span>Responses</span>
                  <strong>${item.responses}</strong>
                </div>

                <div>
                  <span>Participation</span>
                  <strong>${item.participation}%</strong>
                </div>

                <div>
                  <span>Knowledge</span>
                  <strong>${item.score}%</strong>
                </div>

                <div>
                  <span>Top gap</span>
                  <strong>${item.topGap}</strong>
                </div>

              </div>
            `
          )
          .join("")}

      </section>
    `
  );
}


export function renderManagementAcquisitionV012(
  programmeLead = false
) {

  const source =
    programmeLead
      ? PROGRAMME_LEAD_DASHBOARD
      : BU_LEAD_DASHBOARD;

  const achievement =
    Math.round(
      source.acquisition /
      source.acquisitionTarget *
      100
    );

  const items =
    scopedAmbassadors(
      programmeLead
    )
      .sort(
        (a, b) =>
          b.acquisition -
          a.acquisition
      );

  return pageShell(
    programmeLead,
    "PROGRAMME ACTIVITY",
    "SHARE Acquisition",
    "Track acquisition attributed to individual Ambassador QR activity and roll it up through store, brand and business unit.",
    `
      <div class="v12-management-kpi-grid">
        ${managementKpiCard(
          "Members Acquired",
          source.acquisition,
          source.acquisitionTarget
        )}

        ${managementKpiCard(
          "Target Achievement",
          achievement,
          100,
          "%"
        )}
      </div>

      <section class="dashboard-card v12-management-panel">

        <div class="v12-management-panel-head">
          <h2>AMBASSADOR ACQUISITION</h2>

          <span class="v12-data-source-note">
            Production source: Adjust
          </span>
        </div>

        <div class="v12-acquisition-management-list">
          ${items.map(item => `
            <div class="v12-acquisition-management-row">
              <div>
                <strong>${item.name}</strong>
                <small>${item.brand} · ${item.store}</small>
              </div>

              <div>
                <span>Members</span>
                <strong>${item.acquisition??"Unavailable"}</strong>
              </div>

              <div>
                <span>Sales penetration</span>
                <strong>${item.salesPenetration==null?"Unavailable":item.salesPenetration+"%"}</strong>
              </div>

              <div>
                <span>SHARE performance</span>
                <strong>${item.sharePerformance==null?"Unavailable":item.sharePerformance+"%"}</strong>
              </div>
            </div>
          `).join("")}
        </div>

      </section>
    `
  );
}


export function renderManagementSubmissionsV012(
  programmeLead = false
) {

  const multiplier = isCorporateApiMode ? 0 : programmeLead ? 8 : 1;
  const activity = getInteractionSnapshot(programmeLead);
  const nativeByType = {
    "Feedback": activity.feedback,
    "Suggestions": activity.suggestions,
    "SHARE Wall": activity.shareWall,
    "Physical Training / Huddles": activity.physicalTraining,
    "Manual Transactions": activity.manualTransactions
  };

  return pageShell(
    programmeLead,
    "PROGRAMME ACTIVITY",
    "Forms & Submissions",
    "Consolidated operational submissions captured through SHARE Service360 and connected systems.",
    `
      <div class="v12-submission-management-grid">

        ${MANAGEMENT_SUBMISSIONS
          .map(
            item => `
              <button class="dashboard-card v12-submission-management-card">

                <span>${item.type}</span>

                <strong>
                  ${formatNumber(
                    isCorporateApiMode ? (item.total || 0) : item.total * multiplier + (nativeByType[item.type] || 0)
                  )}
                </strong>

                <div>
                  <span>
                    ${isCorporateApiMode ? (item.awaitingReview == null ? "Not available" : item.awaitingReview) : item.awaitingReview * multiplier}
                    awaiting review
                  </span>

                  <em>${item.source}</em>
                </div>

              </button>
            `
          )
          .join("")}

      </div>
    `
  );
}


export function renderManagementRecognitionV012() {

  return pageShell(
    true,
    "REWARDS & RECOGNITION",
    "Recognition & Leaderboard",
    "Bring together SHARE programme recognition and Spark / SuccessFactors recognition without recreating the source system.",
    `
      <section class="dashboard-card v12-management-panel">

        <div class="v12-management-panel-head">
          <h2>TOP AMBASSADORS</h2>

          <span class="v12-data-source-note">
            Spark integration candidate
          </span>
        </div>

        <div class="v12-recognition-list">
          ${MANAGEMENT_RECOGNITION
            .map(
              item => `
                <div class="v12-recognition-row">

                  <span class="v12-recognition-rank">
                    ${item.rank}
                  </span>

                  <div>
                    <strong>${item.ambassador}</strong>
                    <small>
                      ${item.bu} · ${item.brand}
                    </small>
                  </div>

                  <div>
                    <span>${isCorporateApiMode?"Ambassador Performance Score":"Performance"}</span>
                    <strong>${item.performance==null?"Unavailable":item.performance+"%"}</strong>
                  </div>

                  <div>
                    <span>Acquisition</span>
                    <strong>${item.acquisition==null?"Unavailable":item.acquisition}</strong>
                  </div>

                  <span class="v12-recognition-badge">
                    ${item.recognition}
                  </span>

                </div>
              `
            )
            .join("")}
        </div>

      </section>
    `
  );
}


/* =========================================================
   MANAGEMENT ACTION HANDLERS
========================================================= */

export function toggleManagementCampaignComposerV012() {
  managementCampaignComposerOpen =
    !managementCampaignComposerOpen;
}


export function submitManagementCampaignFormV012(programmeLead = false) {

  const type =
    document
      .getElementById(
        "mgmt-campaign-type"
      )
      ?.value ||
    "Campaign";

  const audience =
    document
      .getElementById(
        "mgmt-campaign-audience"
      )
      ?.value ||
    "All Ambassadors";

  const title =
    document
      .getElementById(
        "mgmt-campaign-title"
      )
      ?.value
      ?.trim();

  const message =
    document
      .getElementById(
        "mgmt-campaign-message"
      )
      ?.value
      ?.trim();

  const start =
    document
      .getElementById(
        "mgmt-campaign-start"
      )
      ?.value ||
    "";

  const end =
    document
      .getElementById(
        "mgmt-campaign-end"
      )
      ?.value ||
    "";

  if (!title) {
    throw new Error(
      "Enter a campaign or broadcast title."
    );
  }

  const created =
    createManagementCampaign({
      type,
      audience,
      title,
      message,
      start,
      end,
      publisherRole: programmeLead ? "service" : "manager"
    });

  managementCampaignComposerOpen =
    false;

  return created;
}


export function reviewManagementAmbassadorFormV012(
  ambassadorId
) {

  return recordAmbassadorReview(
    ambassadorId,
    "Reviewed — retain active pending confirmation"
  );
}


export function toggleManagementTrainingEventComposerV012() {
  managementTrainingEventComposerOpen =
    !managementTrainingEventComposerOpen;
}


export function submitManagementTrainingEventFormV012() {

  const type =
    document
      .getElementById(
        "mgmt-event-type"
      )
      ?.value ||
    "Training";

  const topic =
    document
      .getElementById(
        "mgmt-event-topic"
      )
      ?.value
      ?.trim();

  const date =
    document
      .getElementById(
        "mgmt-event-date"
      )
      ?.value ||
    "";

  const time =
    document
      .getElementById(
        "mgmt-event-time"
      )
      ?.value ||
    "";

  const location =
    document
      .getElementById(
        "mgmt-event-location"
      )
      ?.value
      ?.trim();

  const facilitator =
    document
      .getElementById(
        "mgmt-event-facilitator"
      )
      ?.value
      ?.trim();

  const audience =
    Number(
      document
        .getElementById(
          "mgmt-event-audience"
        )
        ?.value ||
      0
    );

  const notes =
    document
      .getElementById(
        "mgmt-event-notes"
      )
      ?.value
      ?.trim();

  if (
    !topic ||
    !date ||
    !location
  ) {
    throw new Error(
      "Topic, date and location are required."
    );
  }

  const created =
    createTrainingEvent({
      type,
      topic,
      date,
      time,
      location,
      facilitator:
        facilitator ||
        "To be assigned",
      audience,
      notes
    });

  managementTrainingEventComposerOpen =
    false;

  return created;
}


export function openManagementKnowledgeCheckModalStateV012() {
  managementKnowledgeCheckModalOpen = true;
}


export function closeManagementKnowledgeCheckModalStateV012() {
  managementKnowledgeCheckModalOpen = false;
}
