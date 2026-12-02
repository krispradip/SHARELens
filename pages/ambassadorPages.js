import {
  USERS,
  AMBASSADOR_KPIS,
  ACQUISITION,
  TRAINING,
  KNOWLEDGE_SOURCES,
  KNOWLEDGE_ARTICLES,
  SERVICE_PULSE,
  NEXT_BEST_ACTIONS,
  SCORE_FAMILIES,
  KPI_CARD_DEFINITIONS,
  AMBASSADOR_PERFORMANCE,
  COMMUNICATIONS
} from "../data/platformData.js";

import { getUserContext } from "../services/userContextService.js";
import { apiRequest, isCorporateApiMode } from "../services/apiAuthClient.js";
import {currentLeaderboard} from "../services/coreDataClient.js";
import { getAmbassadorScoreSnapshotV012 } from "../services/ambassadorScoreService.js";
import {
  getPublishedCommunicationsForAmbassador
} from "../services/managementActionService.js";
import {
  createSubmission,
  getSubmissions,
  getSubmissionsByType,
  updateSubmission
} from "../services/submissionService.js";

import {
  getLastLogin,
  getActivityStatus,
  formatLastLogin
} from "../services/userActivityService.js";


/* =========================================================
   MODULE: Ambassador Pages v0.12.0

   PURPOSE:
   Owns the new Ambassador experience without increasing the
   size and coupling of the legacy app.js file.

   BUSINESS MEANING:
   Gives Ambassadors one operational workspace to view KPIs,
   complete programme actions and access specialist systems.

   INPUTS:
   User context, KPI configuration, training/knowledge
   integration configuration and native submissions.

   OUTPUTS:
   Screen HTML and structured user submissions.

   DEPENDENCIES:
   platformData.js
   userContextService.js
   submissionService.js

   CHANGE IMPACT:
   UI changes in this module affect the Ambassador persona
   only unless shared services/data contracts are changed.
========================================================= */

let selectedServicePulseScenario = SERVICE_PULSE.scenarios[0];
let selectedCommunicationId = null;
let selectedCommunicationType = "all";


/* =========================================================
   COMPONENT: Shared Page Helpers

   PURPOSE:
   Keeps repeated markup and safety handling consistent.

   CHANGE IMPACT:
   Changes can affect all v0.12 Ambassador pages.
========================================================= */

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function fieldValue(id) {
  return document.getElementById(id)?.value?.trim() || "";
}

function selectedValue(name) {
  return document.querySelector(`input[name="${name}"]:checked`)?.value || "";
}

function pageHeading(label, title, subtitle) {
  return `
    <div class="page-heading">
      <span class="section-label">${label}</span>
      <h1>${title}</h1>
      <p>${subtitle}</p>
    </div>
  `;
}


/* =========================================================
   COMPONENT: Transcript-Grounded Tooltip

   PURPOSE:
   Gives users enough context to understand what each KPI or
   programme card means and what the measure is based on.

   BUSINESS MEANING:
   The workshop explicitly called for users to understand an
   indicator and the action to take next.

   INPUTS:
   Tooltip copy derived from the discovery / review workshop.

   OUTPUTS:
   Accessible focusable tooltip trigger and explanatory text.

   CHANGE IMPACT:
   Copy changes affect user interpretation only; KPI logic is
   unchanged.
========================================================= */

function tooltip(text) {
  return `
    <span class="v12-tooltip-wrap">
      <button
        type="button"
        class="v12-tooltip-trigger"
        aria-label="More information"
      >
        i
      </button>
      <span class="v12-tooltip-content">
        ${escapeHtml(text)}
      </span>
    </span>
  `;
}

function contextStrip() {
  const user = getUserContext();

  return `
    <section class="v12-context-strip">
      <div>
        <span>Ambassador</span>
        <strong>${escapeHtml(user.name)}</strong>
      </div>
      <div>
        <span>Business Unit</span>
        <strong>${escapeHtml(user.businessUnit)}</strong>
      </div>
      <div>
        <span>Brand</span>
        <strong>${escapeHtml(user.brand)}</strong>
      </div>
      <div>
        <span>Location</span>
        <strong>${escapeHtml(user.location)}</strong>
      </div>
      <div class="v12-context-lock">
        <span>Context source</span>
        <strong>Authenticated profile</strong>
      </div>
    </section>
  `;
}

function statusPill(status) {
  const normalised = String(status).toLowerCase();
  const cls =
    normalised.includes("complete") || normalised.includes("submitted")
      ? "good"
      : normalised.includes("progress")
        ? "warning"
        : "neutral";

  return `<span class="v12-status-pill ${cls}">${escapeHtml(status)}</span>`;
}

function metricCard(metric) {
  const available = metric.actual !== null && metric.actual !== undefined && Number.isFinite(Number(metric.actual));
  const belowTarget = available && Number(metric.actual) < Number(metric.target);
  const trendPositive = metric.trend !== null && Number(metric.trend) >= 0;

  const tooltipCopy = {
    performance:
      KPI_CARD_DEFINITIONS.sharePerformance,
    acquisition:
      KPI_CARD_DEFINITIONS.acquisition,
    penetration:
      KPI_CARD_DEFINITIONS.salesPenetration,
    servicePulse:
      KPI_CARD_DEFINITIONS.servicePulse
  };

  return `
    <section class="dashboard-card v12-kpi-card v12-motion-card ${belowTarget ? "needs-attention" : ""}">
      <div class="v12-kpi-topline">
        <span class="v12-kpi-label">
          ${escapeHtml(metric.label)}
          ${tooltip(tooltipCopy[metric.key] || metric.description || "")}
        </span>
        ${isCorporateApiMode?"":`<span class="v12-target">Target ${metric.target}${metric.unit}</span>`}
      </div>

      <strong
        data-count-to="${available ? metric.actual : ""}"
        data-decimals="${Number.isInteger(metric.actual) ? 0 : 1}"
        data-suffix="${metric.unit}"
      >
        ${available ? metric.actual+metric.unit : "Unavailable"}
      </strong>

      <div class="v12-kpi-bottom">
        <span class="${trendPositive ? "trend-up" : "trend-down"}">
          ${metric.trend == null ? "No trend available" : (trendPositive ? "↑" : "↓") + " " + Math.abs(metric.trend) + "%"}
        </span>
        <span>${!available ? "Integration pending" : (belowTarget ? "Below target" : "On target")}</span>
      </div>
    </section>
  `;
}

function submissionRows(type, emptyText = "No submissions yet.") {
  const rows = getSubmissionsByType(type).slice(0, 5);

  if (!rows.length) {
    return `<div class="v12-empty-state">${emptyText}</div>`;
  }

  return rows.map(item => {
    const date = new Date(item.createdAt).toLocaleString();
    const summary =
      item.data.feedback ||
      item.data.issueReason ||
      item.data.topics ||
      item.data.sessionType ||
      item.data.scenario ||
      item.data.comments ||
      item.type;

    return `
      <div class="v12-activity-row">
        <div>
          <strong>${escapeHtml(summary)}</strong>
          <span>${escapeHtml(date)}</span>
        </div>
        ${statusPill(item.status)}
      </div>
    `;
  }).join("");
}


/* =========================================================
   COMPONENT: Page Motion Initializer

   PURPOSE:
   Adds restrained motion to live KPI values, progress bars
   and newly rendered cards.

   BUSINESS MEANING:
   Makes changing performance and attribution data feel live
   without implying data is updating in real time.

   INPUTS:
   data-count-to and data-progress-to attributes rendered by
   the page components.

   OUTPUTS:
   Count-up values and animated progress indicators.

   ACCESSIBILITY:
   Respects prefers-reduced-motion and immediately renders
   final values when reduced motion is requested.

   CHANGE IMPACT:
   Visual behaviour only. No KPI values or business logic are
   changed by this component.
========================================================= */

export function initializeV12Motion() {

  const reduceMotion =
    window.matchMedia?.(
      "(prefers-reduced-motion: reduce)"
    )?.matches;

  const numberNodes =
    document.querySelectorAll(
      "[data-count-to]"
    );

  numberNodes.forEach(node => {

    if (node.dataset.countTo === "") return;
    const target = Number(node.dataset.countTo);

    const decimals =
      Number(
        node.dataset.decimals ||
        0
      );

    const prefix =
      node.dataset.prefix ||
      "";

    const suffix =
      node.dataset.suffix ||
      "";

    const formatted = value =>
      `${prefix}${Number(value).toLocaleString(
        undefined,
        {
          minimumFractionDigits: decimals,
          maximumFractionDigits: decimals
        }
      )}${suffix}`;


    if (
      reduceMotion ||
      !Number.isFinite(target)
    ) {

      node.textContent =
        formatted(target);

      return;

    }


    const duration = 900;

    const start =
      performance.now();


    const frame = now => {

      const elapsed =
        Math.min(
          1,
          (now - start) /
          duration
        );

      const eased =
        1 -
        Math.pow(
          1 - elapsed,
          3
        );

      node.textContent =
        formatted(
          target * eased
        );


      if (elapsed < 1) {

        requestAnimationFrame(
          frame
        );

      }

    };


    requestAnimationFrame(
      frame
    );

  });


  document
    .querySelectorAll(
      "[data-progress-to]"
    )
    .forEach(node => {

      const target =
        Math.max(
          0,
          Math.min(
            100,
            Number(
              node.dataset.progressTo ||
              0
            )
          )
        );


      if (reduceMotion) {

        node.style.width =
          `${target}%`;

        return;

      }


      requestAnimationFrame(
        () => {

          node.style.width =
            `${target}%`;

        }
      );

    });


  if (!reduceMotion) {

    document
      .querySelectorAll(
        ".v12-motion-card"
      )
      .forEach(
        (node, index) => {

          node.style
            .setProperty(
              "--motion-delay",
              `${Math.min(index * 55, 385)}ms`
            );

          node.classList.add(
            "v12-motion-ready"
          );

        }
      );

  }

}


/* =========================================================
   PAGE: Ambassador Home

   PURPOSE:
   Provides a simple operational view centred on the four
   agreed programme KPIs.

   BUSINESS MEANING:
   Next Best Actions are driven only by controlled KPI gaps.

   INPUTS:
   KPI configuration + local native activity.

   OUTPUTS:
   KPI status, approved actions and direct workflow entry.
========================================================= */

/* =========================================================
   COMPONENT: Ambassador Performance Card

   PURPOSE:
   Shows the Ambassador's own engagement-based performance
   directly below the home greeting.

   BUSINESS MEANING:
   Separates Ambassador participation / engagement from the
   programme KPI cards below it.

   INPUTS:
   Campaign participation, broadcast acknowledgements,
   Feedback + Suggestions and SHARE Wall submissions.

   OUTPUTS:
   Transparent sub-metrics plus combined monthly threshold.

   CHANGE IMPACT:
   New submissions immediately change the Feedback +
   Suggestions count in this environment.
========================================================= */

function ambassadorPerformanceCard() {
  const performance = AMBASSADOR_PERFORMANCE;
  const {
    counts, threshold, combinedProgress, campaignRate, acknowledgementRate,
    campaignAvailable, campaignParticipated, broadcastsSent, broadcastsAcknowledged,
    wallSubmitted, wallRate, campaignAttainment, acknowledgementAttainment,
    feedbackSuggestionAttainment, wallAttainment, ambassadorPerformanceScore,
    ambassadorScoreDecimals, ambassadorScoreDisplay, scoringPolicy
  } = getAmbassadorScoreSnapshotV012();

  return `
    <section class="dashboard-card v12-motion-card v12-ambassador-performance">

      <div class="v12-ambassador-performance-head">

        <div>

          <h2 class="v12-section-heading">
            AMBASSADOR PERFORMANCE SCORE

            ${tooltip(
              KPI_CARD_DEFINITIONS.ambassadorPerformance
            )}
          </h2>

          <p>
            Your recorded participation and engagement in the SHARE Ambassador programme. The overall score requires Admin-configured targets.
          </p>

        </div>


        <div class="v12-performance-score-ring">
          <div class="v12-performance-score-inner">
            <div
              class="v12-performance-score-value"
              data-count-to="${ambassadorPerformanceScore??""}"
              data-decimals="${ambassadorScoreDecimals}"
              data-suffix="${ambassadorPerformanceScore===null?"":"%"}"
            >
              ${ambassadorPerformanceScore===null?"Awaiting setup":ambassadorScoreDisplay+"%"}
            </div>
          </div>
        </div>

      </div>


      <div class="v12-performance-subgrid">

        <article class="v12-performance-subcard">

          <div class="v12-subcard-top">

            ${tooltip(
              performance
                .campaignParticipation
                .description
            )}

          </div>

          <strong
            class="v12-subcard-value"
            data-count-to="${campaignRate}"
            data-decimals="0"
            data-suffix="%"
          >
            ${campaignRate}%
          </strong>

          <span>
            Campaign Participation
          </span>

          <small>
            ${campaignParticipated} of ${campaignAvailable} campaigns participated · target ${scoringPolicy?scoringPolicy.campaignThreshold+"%":"not configured"}
          </small>

          <div class="v12-subcard-progress">
            <div data-progress-to="${campaignAttainment??""}"></div>
          </div>

          <button
            type="button"
            class="v12-subcard-link"
            onclick="navigateTo('communications', { communicationType: 'campaign' })"
          >
            View campaigns
          </button>

        </article>


        <article class="v12-performance-subcard">

          <div class="v12-subcard-top">

            ${tooltip(
              performance
                .broadcastAcknowledgement
                .description
            )}

          </div>

          <strong
            class="v12-subcard-value"
            data-count-to="${broadcastsSent?acknowledgementRate:""}"
            data-decimals="0"
            data-suffix="%"
          >
            ${broadcastsSent?acknowledgementRate+"%":"No broadcasts"}
          </strong>

          <span>
            Broadcast Acknowledgement
          </span>

          <small>
            ${broadcastsAcknowledged} of ${broadcastsSent} acknowledged · target ${scoringPolicy?scoringPolicy.broadcastThreshold+"%":"not configured"}
          </small>

          <div class="v12-subcard-progress">
            <div data-progress-to="${acknowledgementAttainment??""}"></div>
          </div>

          <button
            type="button"
            class="v12-subcard-link"
            onclick="navigateTo('communications', { communicationType: 'broadcast' })"
          >
            View broadcasts
          </button>

        </article>


        <article class="v12-performance-subcard v12-feedback-suggestion-card">

          <div class="v12-subcard-top">

            ${tooltip(
              performance
                .feedbackSuggestions
                .description
            )}

          </div>

          <strong class="v12-subcard-value">
            <span
              data-count-to="${counts.combined}"
              data-decimals="0"
            >${counts.combined}</span>
            <small>
              / ${threshold??"Not configured"}
            </small>
          </strong>

          <span>
            Feedback & Suggestions
          </span>

          <small>
            ${counts.feedbackCount} feedback · ${counts.suggestionCount} suggestions
          </small>

          <div class="v12-subcard-progress">
            <div data-progress-to="${scoringPolicy?combinedProgress:""}"></div>
          </div>

          <div class="v12-subcard-actions">

            <button
              type="button"
              onclick="navigateTo('feedback')"
            >
              Feedback
            </button>

            <button
              type="button"
              onclick="navigateTo('suggestions')"
            >
              Suggestion
            </button>

          </div>

        </article>


        <article class="v12-performance-subcard">

          <div class="v12-subcard-top">

            ${tooltip(
              performance
                .shareWall
                .description
            )}

          </div>

          <strong class="v12-subcard-value">
            ${wallSubmitted}
            <small>
              / ${scoringPolicy?.wallMonthlyThreshold??"Not configured"}
            </small>
          </strong>

          <span>
            SHARE Wall Submission
          </span>

          <small>
            Current-period wall updates submitted
          </small>

          <div class="v12-subcard-progress">
            <div data-progress-to="${scoringPolicy?wallRate:""}"></div>
          </div>

          <button
            type="button"
            class="v12-subcard-link"
            onclick="navigateTo('share-wall')"
          >
            Update SHARE Wall
          </button>

        </article>

      </div>




    </section>
  `;
}


/* =========================================================
   COMPONENT: Time-Based Greeting

   PURPOSE:
   Generates the Ambassador greeting from the user's local
   device time rather than a fixed label.

   BUSINESS MEANING:
   Keeps the home experience contextually correct across
   morning, afternoon and evening use.

   INPUTS:
   Browser-local hour.

   OUTPUTS:
   Good morning / Good afternoon / Good evening.

   CHANGE IMPACT:
   Display only; no workflow or business data impact.
========================================================= */

function timeBasedGreetingV012() {

  const hour =
    new Date()
      .getHours();


  if (hour < 12) {
    return "Good morning";
  }


  if (hour < 17) {
    return "Good afternoon";
  }


  return "Good evening";

}


export function renderAmbassadorHomeV012() {
  const user = getUserContext();
  const metrics = Object.values(AMBASSADOR_KPIS);

  const gapActions = metrics
    .filter(metric => metric.actual != null && metric.target != null && Number(metric.actual) < Number(metric.target))
    .map(metric => {
      const action = NEXT_BEST_ACTIONS.find(item => item.kpi === metric.key);
      if (!action) return "";

      return `
        <div class="v12-nba-item">
          <div class="v12-nba-icon">✦</div>
          <div>
            <span class="section-label">NEXT BEST ACTION</span>
            <strong>${escapeHtml(action.title)}</strong>
            <p>${escapeHtml(action.action)}</p>
          </div>
          <button class="small-button" onclick="navigateTo('${metric.key === "penetration" || metric.key === "acquisition" ? "training-online" : "service-pulse"}')">
            Open
          </button>
        </div>
      `;
    })
    .join("");

  return `
    <div class="v12-home-heading">
      <div>
        <span class="section-label">MY SHARE</span>
        <h1>${timeBasedGreetingV012()}, ${escapeHtml(user.name.split(" ")[0])}</h1>
        <p>One place for your performance, programme actions, training and knowledge.</p>
      </div>

      <div class="v12-profile-qr-card">
        <div class="v12-profile-chip">
          <span>Active Ambassador</span>
          <strong>${escapeHtml(user.brand)} · ${escapeHtml(user.location)}</strong>
        </div>

        <div class="v12-profile-qr-wrap" style="display:flex;gap:16px;flex-wrap:wrap;align-items:center;">
          <div style="max-width:145px;text-align:center">
            <img class="v12-profile-qr-image" src="https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=https%3A%2F%2Fplay.google.com%2Fstore%2Fapps%2Fdetails%3Fid%3Dcom.maf.share" alt="Public Google Play SHARE app download QR" loading="lazy">
            <a href="https://play.google.com/store/apps/details?id=com.maf.share" target="_blank" rel="noopener noreferrer">Android · Google Play</a>
          </div>
          <div style="max-width:145px;text-align:center">
            <img class="v12-profile-qr-image" src="https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=https%3A%2F%2Fapps.apple.com%2Fae%2Fapp%2Fshare-rewards%2Fid1465450657" alt="Public Apple App Store SHARE app download QR" loading="lazy">
            <a href="https://apps.apple.com/ae/app/share-rewards/id1465450657" target="_blank" rel="noopener noreferrer">iPhone · App Store</a>
          </div>
          <small style="flex-basis:100%">Public app-download QR codes. Personalised Adjust QR pending. Public downloads are not attributed to an Ambassador.</small>
        </div>
      </div>
    </div>

    ${ambassadorPerformanceCard()}

    <div class="dashboard-grid four v12-kpi-grid">
      ${metrics.map(metricCard).join("")}
    </div>

    <div class="v12-home-masonry">

      <div class="v12-home-column">
<section class="dashboard-card v12-motion-card">
        <div class="card-heading-row">
          <div>
              <h3 class="v12-section-heading">
              NEXT BEST ACTIONS
              ${tooltip(
                "The intended outcome is for low performance or completion to trigger an action, while strong performance can trigger recognition. For the Ambassador programme, actions should be driven by controlled KPI gaps rather than speculative external causes."
              )}
            </h3>
          </div>
          <span class="v12-evidence-label">KPI-driven</span>
        </div>

        ${gapActions || `
          <div class="v12-empty-state">
            ${metrics.some(metric => metric.actual == null) ? "Some performance indicators are awaiting their approved data sources." : "All four primary KPIs are currently at or above target."}
          </div>
        `}
      </section>
<section class="dashboard-card v12-motion-card v12-acquisition-panel">
        <div class="card-heading-row">
          <div>
            <h3 class="v12-section-heading">
              ACQUISITION PERFORMANCE
              ${tooltip(
                "Individual acquisition QR codes are a priority use case. Each Ambassador should have a personal QR that retains the Ambassador identifier when a customer joins, so acquisition can be attributed to the Ambassador and store for performance, leaderboards and recognition."
              )}
            </h3>
          </div>

        </div>

        <div class="v12-acquisition-metrics-only">
          <div class="v12-acquisition-primary">
            <strong>
              <span
                data-count-to="${ACQUISITION.membersAcquired??""}"
                data-decimals="0"
              >${ACQUISITION.membersAcquired??"Unavailable"}</span>
              ${isCorporateApiMode?"":`<small>/ ${ACQUISITION.target}</small>`}
            </strong>

            <span>
              members acquired
              ${tooltip(
                "Customers attributed to this Ambassador's personalised QR. The workshop linked acquisition performance to the Ambassador's store and individual attribution."
              )}
            </span>
          </div>

          <div class="v12-acquisition-progress">
            <div>
              <span>Target progress</span>
              <strong>${isCorporateApiMode?"Not connected":ACQUISITION.membersAcquired==null?"Unavailable":Math.round((ACQUISITION.membersAcquired / ACQUISITION.target) * 100)+"%"}</strong>
            </div>

            <div class="v12-acquisition-progress-track">
              <div
                data-progress-to="${ACQUISITION.membersAcquired==null?"":(ACQUISITION.membersAcquired / ACQUISITION.target)*100}"
              ></div>
            </div>
          </div>

          <div class="v12-acquisition-stat-grid">
            <div>
              <span>
                Active-member rate
                ${tooltip(
                  "The proportion of attributed acquired members who are active, based on acquisition outcome data returned from Adjust or the approved acquisition source."
                )}
              </span>
              <strong
                data-count-to="${ACQUISITION.activeMemberRate??""}"
                data-decimals="0"
                data-suffix="%"
              >${ACQUISITION.activeMemberRate==null?"Unavailable":ACQUISITION.activeMemberRate+"%"}</strong>
            </div>

            <div>
              <span>
                Attributed spend
                ${tooltip(
                  "Spend associated with members attributed to the Ambassador's acquisition activity. This is an acquisition outcome metric, not a points-value calculator."
                )}
              </span>
              <strong
                data-count-to="${ACQUISITION.attributedSpend??""}"
                data-decimals="0"
                data-prefix="AED "
              >${ACQUISITION.attributedSpend==null?"Unavailable":"AED "+ACQUISITION.attributedSpend.toLocaleString()}</strong>
            </div>
          </div>

          <small class="v12-acquisition-reference">
            Attribution reference: ${escapeHtml(ACQUISITION.qrReference||"Adjust integration pending")}
          </small>
        </div>
      </section>
      </div>

      <div class="v12-home-column">
<section class="dashboard-card v12-motion-card">
        <h3 class="v12-section-heading">DIRECT ACTIONS</h3>

        <div class="v12-action-grid">
          <button onclick="navigateTo('service-pulse')">
            <span>◉</span>
            <strong>Start Service Pulse</strong>
          </button>
          <button onclick="navigateTo('feedback')">
            <span>✎</span>
            <strong>Submit Feedback</strong>
          </button>

          <button onclick="navigateTo('suggestions')">
            <span>＋</span>
            <strong>Submit Suggestion</strong>
          </button>
          <button onclick="navigateTo('manual-transaction')">
            <span>▣</span>
            <strong>Manual Transaction</strong>
          </button>
          <button onclick="navigateTo('share-wall')">
            <span>▧</span>
            <strong>Update SHARE Wall</strong>
          </button>
          <button onclick="navigateTo('training-physical')">
            <span>✓</span>
            <strong>Log Training / Huddle</strong>
          </button>
          <button onclick="navigateTo('knowledge')">
            <span>?</span>
            <strong>Ask / Search Knowledge</strong>
          </button>
        </div>
      </section>
<section class="dashboard-card v12-motion-card">
        <div class="card-heading-row">
          <div>
            <h3 class="v12-section-heading">TRAINING & KNOWLEDGE</h3>
          </div>
        </div>

        <div class="v12-system-card compact">
          <div class="v12-system-icon">M</div>
          <div>
            <strong>Online Training</strong>
            <span>Mitti / SafetyCulture</span>
          </div>
          <button class="small-button" onclick="navigateTo('training-online')">Open</button>
        </div>

        <div class="v12-system-card compact">
          <div class="v12-system-icon">K</div>
          <div>
            <strong>Knowledge Base</strong>
            <span>One experience, multiple approved sources</span>
          </div>
          <button class="small-button" onclick="navigateTo('knowledge')">Open</button>
        </div>
      </section>
      </div>

    </div>

  `;
}


/* =========================================================
   PAGE: Communications

   PURPOSE:
   Gives Ambassadors one place to receive Campaigns,
   Broadcasts and Reminders.

   BUSINESS MEANING:
   Campaign participation and broadcast acknowledgements feed
   the Ambassador engagement model. Reminders route users to
   the relevant task.

   INPUTS:
   Lead / Programme communications from platformData.js and
   locally saved response records.

   OUTPUTS:
   Participation, thumbs-up / thumbs-down acknowledgements
   and reminder navigation.

   CHANGE IMPACT:
   Response records can be used by the Ambassador
   Performance Score and management reporting.
========================================================= */

export function setSelectedCommunicationV012(
  communicationId
) {
  selectedCommunicationId =
    communicationId || null;
}

// Shared category selection for dashboard drill-down and Communications.
export function setCommunicationTypeFilterV012(
  communicationType = "all"
) {
  selectedCommunicationType =
    ["all", "campaign", "broadcast", "reminder"].includes(communicationType)
      ? communicationType
      : "all";
}


function communicationResponse(
  communicationId,
  responseType
) {

  const currentStaffId = getUserContext("ambassador").staffId;
  return getSubmissions()
    .find(item =>
      item.type === responseType &&
      item.data?.communicationId === communicationId &&
      item.context?.staffId === currentStaffId
    );
}


function communicationTypeLabel(type) {

  const labels = {
    campaign: "Campaign",
    broadcast: "Broadcast",
    reminder: "Reminder"
  };

  return labels[type] || type;
}


export function renderCommunicationsV012() {
  const livePerformance = getAmbassadorScoreSnapshotV012();

  const ordered =
    [
      ...getPublishedCommunicationsForAmbassador(getUserContext("ambassador")),
      ...(isCorporateApiMode ? [] : COMMUNICATIONS)
    ]
      .filter(item =>
        selectedCommunicationType === "all" ||
        item.type === selectedCommunicationType
      )
      .sort((a, b) => {

        if (
          a.id === selectedCommunicationId
        ) return -1;

        if (
          b.id === selectedCommunicationId
        ) return 1;

        return 0;

      });


  return `
    ${pageHeading(
      "AMBASSADOR PROGRAM",
      "Communications",
      "Campaigns, broadcasts and reminders sent to you by the SHARE programme."
    )}

    <div class="v12-comms-score-summary" role="status">
      <span>Broadcast acknowledged: <strong>${livePerformance.broadcastsAcknowledged} of ${livePerformance.broadcastsSent}</strong></span>
      <span>Ambassador Performance: <strong>${livePerformance.ambassadorScoreDisplay}${livePerformance.ambassadorPerformanceScore===null?"":"%"}</strong></span>
    </div>

    <div class="v12-comms-filter-row" role="group" aria-label="Filter communications">

      ${[
        ["all", "All"],
        ["campaign", "Campaigns"],
        ["broadcast", "Broadcasts"],
        ["reminder", "Reminders"]
      ].map(([type, label]) => `
        <button
          type="button"
          class="v12-comms-filter ${type} ${selectedCommunicationType === type ? "active" : ""}"
          aria-pressed="${selectedCommunicationType === type}"
          onclick="navigateTo('communications', { communicationType: '${type}' })"
        >
          ${label}
        </button>
      `).join("")}

    </div>


    <div class="v12-comms-list">

      ${ordered.map(item => {

        const reaction =
          communicationResponse(
            item.id,
            "broadcast-acknowledgement"
          );

        const participation =
          communicationResponse(
            item.id,
            "campaign-participation"
          );

        const highlighted =
          item.id ===
          selectedCommunicationId;


        return `
          <article
            id="communication-${item.id}"
            class="dashboard-card v12-communication-card ${highlighted ? "highlighted" : ""}"
          >

            <div class="v12-communication-type-column">

              <span class="v12-communication-type ${item.type}">
                ${communicationTypeLabel(item.type)}
              </span>

              <span class="v12-communication-date">
                ${escapeHtml(item.date)}
              </span>

            </div>


            <div class="v12-communication-content">

              <div class="v12-communication-heading">

                <div>

                  <h3>
                    ${escapeHtml(item.title)}
                  </h3>

                  <span>
                    From ${escapeHtml(item.sender)}
                  </span>

                </div>

                ${item.due
                  ? `
                      <span class="v12-comms-due">
                        Due ${escapeHtml(item.due)}
                      </span>
                    `
                  : ""
                }

              </div>


              <p>
                ${escapeHtml(item.summary)}
              </p>


              ${item.type === "campaign"
                ? `
                    <div class="v12-campaign-response">

                      <label>

                        <span>
                          Your response
                        </span>

                        <input
                          id="campaign-response-${item.id}"
                          placeholder="Example: I nominate Fatima from our team"
                          value="${escapeHtml(participation?.data?.response || "")}"
                        >

                      </label>

                      <button
                        type="button"
                        class="primary-small"
                        onclick="participateInCampaignV012('${item.id}')"
                      >
                        ${participation ? "Update Response" : "Participate"}
                      </button>

                    </div>

                    ${participation
                      ? `
                          <span class="v12-comms-response-status good">
                            ✓ Participation recorded
                          </span>
                        `
                      : ""
                    }
                  `
                : ""
              }


              ${item.type === "broadcast"
                ? `
                    <div class="v12-broadcast-reaction">

                      <span>
                        Acknowledge this broadcast
                      </span>

                      <div>

                        <button
                          type="button"
                          class="${reaction?.data?.reaction === "up" ? "selected" : ""}"
                          onclick="reactToBroadcastV012('${item.id}', 'up')"
                          aria-label="Thumbs up"
                        >
                          👍
                        </button>

                        <button
                          type="button"
                          class="${reaction?.data?.reaction === "down" ? "selected" : ""}"
                          onclick="reactToBroadcastV012('${item.id}', 'down')"
                          aria-label="Thumbs down"
                        >
                          👎
                        </button>

                      </div>

                      ${reaction
                        ? `
                            <span class="v12-comms-response-status good">
                              Acknowledged
                            </span>
                          `
                        : ""
                      }

                    </div>
                  `
                : ""
              }


              ${item.type === "reminder"
                ? `
                    <button
                      type="button"
                      class="small-button"
                      onclick="navigateTo('${item.reminderTarget}')"
                    >
                      ${escapeHtml(item.actionLabel)}
                    </button>
                  `
                : ""
              }

            </div>

          </article>
        `;

      }).join("")}

    </div>
  `;
}


export function participateInCampaignFormV012(
  communicationId
) {

  const field =
    document.getElementById(
      `campaign-response-${communicationId}`
    );

  const response =
    field?.value?.trim() || "";


  if (!response) {

    throw new Error(
      "Enter your campaign response before submitting."
    );

  }


  const existing =
    communicationResponse(
      communicationId,
      "campaign-participation"
    );


  if (existing && !isCorporateApiMode) {

    return updateSubmission(
      existing.submissionId,
      {
        status: "Participated",
        data: {
          communicationId,
          response
        }
      }
    );

  }


  return createSubmission(
    "campaign-participation",
    {
      communicationId,
      response,
      status: "Participated"
    }
  );

}


export function reactToBroadcastFormV012(
  communicationId,
  reaction
) {

  const existing =
    communicationResponse(
      communicationId,
      "broadcast-acknowledgement"
    );


  if (existing && !isCorporateApiMode) {

    return updateSubmission(
      existing.submissionId,
      {
        status: "Acknowledged",
        data: {
          communicationId,
          reaction
        }
      }
    );

  }


  return createSubmission(
    "broadcast-acknowledgement",
    {
      communicationId,
      reaction,
      status: "Acknowledged"
    }
  );

}


/* =========================================================
   PAGE: Service Pulse

   PURPOSE:
   Makes Service Pulse directly usable after authentication.

   BUSINESS MEANING:
   Replaces the previous QR-to-external-form dependency.

   OUTPUTS:
   Structured Service Pulse submission with profile context.
========================================================= */

export function setServicePulseScenarioV012(scenario) {
  if (SERVICE_PULSE.scenarios.includes(scenario)) {
    selectedServicePulseScenario = scenario;
  }
}

export function renderServicePulseV012() {
  const questions = SERVICE_PULSE.questions[selectedServicePulseScenario] || [];

  return `
    ${pageHeading(
      "SERVICE DELIVERY",
      "Service Pulse",
      "Complete the applicable scenario directly in SHARE Service360. Your identity and location context are already known."
    )}

    ${contextStrip()}

    <div class="dashboard-grid two">
      <section class="dashboard-card">
        <div class="card-heading-row">
          <div>
            <span class="section-label">NEW ASSESSMENT</span>
            <h3>Select scenario</h3>
          </div>
          <span class="v12-target-chip">Target ≥ ${SERVICE_PULSE.threshold}%</span>
        </div>

        <div class="v12-scenario-list">
          ${SERVICE_PULSE.scenarios.map((scenario, index) => `
            <button
              class="${scenario === selectedServicePulseScenario ? "active" : ""}"
              onclick="selectServicePulseScenarioV012('${escapeHtml(scenario).replaceAll("'", "\\\\'")}')"
            >
              <span>0${index + 1}</span>
              <strong>${escapeHtml(scenario)}</strong>
            </button>
          `).join("")}
        </div>
      </section>

      <section class="dashboard-card">
        <span class="section-label">CURRENT STATUS</span>
        <h3>Your recent Service Pulse activity</h3>
        ${submissionRows("service-pulse", "No Service Pulse assessments submitted yet.")}
      </section>
    </div>

    <section class="dashboard-card v12-form-card">
      <div class="card-heading-row">
        <div>
          <span class="section-label">ASSESSMENT</span>
          <h3>${escapeHtml(selectedServicePulseScenario)}</h3>
        </div>
        <span class="v12-evidence-label">Yes / No / N/A</span>
      </div>

      <div class="v12-form-grid three">
        <label>
          <span>Employee / Cashier Name</span>
          <input id="sp-employee" placeholder="Enter employee name">
        </label>
        <label>
          <span>Counter / POS</span>
          <input id="sp-counter" placeholder="Optional">
        </label>
        <label>
          <span>Visit date</span>
          <input id="sp-date" type="date">
        </label>
      </div>

      <div class="v12-pulse-questions">
        ${questions.map((question, index) => `
          <div class="v12-pulse-question">
            <div>
              <span>Q${index + 1}</span>
              <strong>${escapeHtml(question)}</strong>
            </div>

            <div class="v12-choice-group">
              ${["Yes", "No", "N/A"].map(value => `
                <label>
                  <input type="radio" name="sp-q-${index}" value="${value}">
                  <span>${value}</span>
                </label>
              `).join("")}
            </div>
          </div>
        `).join("")}
      </div>

      <div class="v12-form-grid two">
        <label>
          <span>Overall interaction rating (1–10)</span>
          <input id="sp-rating" type="number" min="1" max="10" value="8">
        </label>
        <label>
          <span>Assessment notes</span>
          <input id="sp-notes" placeholder="Optional evidence or context">
        </label>
      </div>

      <div class="v12-form-actions">
        <span>Profile and organisational fields will be attached automatically.</span>
        <button class="primary-small" onclick="submitServicePulseV012()">
          Submit Service Pulse
        </button>
      </div>
    </section>
  `;
}

export function submitServicePulseFormV012() {
  const questions = SERVICE_PULSE.questions[selectedServicePulseScenario] || [];
  const answers = questions.map((question, index) => ({
    question,
    answer: selectedValue(`sp-q-${index}`)
  }));

  if (!fieldValue("sp-employee")) {
    throw new Error("Enter the employee / cashier name.");
  }

  if (answers.some(item => !item.answer)) {
    throw new Error("Answer all applicable Service Pulse questions.");
  }

  const scored = answers.filter(item => item.answer !== "N/A");
  const yes = scored.filter(item => item.answer === "Yes").length;
  const score = scored.length ? Math.round((yes / scored.length) * 100) : 0;

  return createSubmission("service-pulse", {
    scenario: selectedServicePulseScenario,
    employee: fieldValue("sp-employee"),
    counter: fieldValue("sp-counter"),
    visitDate: fieldValue("sp-date"),
    answers,
    overallRating: Number(fieldValue("sp-rating") || 0),
    notes: fieldValue("sp-notes"),
    score,
    threshold: SERVICE_PULSE.threshold,
    status: "Submitted"
  });
}


/* =========================================================
   PAGE: Feedback

   PURPOSE:
   Replaces the current external feedback form pattern with a
   native authenticated workflow.

   OUTPUTS:
   Feedback category, source, text and optional image name.
========================================================= */

export function renderFeedbackV012() {
  return `
    ${pageHeading(
      "AMBASSADOR PROGRAM",
      "Submit Feedback",
      "Capture member or employee feedback directly in SHARE Service360."
    )}

    ${contextStrip()}

    <div class="dashboard-grid two">
      <section class="dashboard-card v12-form-card">
        <span class="section-label">NEW FEEDBACK</span>
        <h3>What did you hear?</h3>

        <div class="v12-form-grid two">
          <label>
            <span>Feedback From</span>
            <select id="feedback-from">
              <option>Member</option>
              <option>Employee</option>
              <option>Customer</option>
              <option>Other</option>
            </select>
          </label>

          <label>
            <span>Feedback Category</span>
            <select id="feedback-category">
              <option>Promoter (Positive feedback)</option>
              <option>Passive (Neutral feedback)</option>
              <option>Detractor (To be improved)</option>
              <option>Suggestion</option>
              <option>Other</option>
            </select>
          </label>
        </div>

        <label class="v12-full-field">
          <span>Feedback</span>
          <textarea id="feedback-text" rows="6" placeholder="Describe the feedback clearly..."></textarea>
        </label>

        <label class="v12-full-field">
          <span>Optional Image</span>
          <input id="feedback-image" type="file" accept="image/*">
          <small>Only the selected file name is retained. Image storage requires an approved media service.</small>
        </label>

        <div class="v12-form-actions">
          <span>Identity, BU, brand and location are added automatically.</span>
          <button class="primary-small" onclick="submitFeedbackV012()">Submit Feedback</button>
        </div>
      </section>

      <section class="dashboard-card">
        <span class="section-label">MY SUBMISSIONS</span>
        <h3>Recent feedback</h3>
        ${submissionRows("feedback", "No feedback submitted yet.")}
      </section>
    </div>
  `;
}

export function submitFeedbackFormV012() {
  const feedback = fieldValue("feedback-text");

  if (!feedback) {
    throw new Error("Enter the feedback before submitting.");
  }

  const image = document.getElementById("feedback-image")?.files?.[0];

  return createSubmission("feedback", {
    feedbackFrom: fieldValue("feedback-from"),
    feedbackCategory: fieldValue("feedback-category"),
    feedback,
    imageFileName: image?.name || "",
    status: "Submitted"
  });
}


/* =========================================================
   PAGE: Suggestions

   PURPOSE:
   Gives Ambassadors a dedicated native workflow for ideas
   and improvement suggestions.

   BUSINESS MEANING:
   Suggestions count together with Feedback toward the agreed
   minimum monthly participation threshold of 2 submissions
   per Ambassador, in any combination.

   OUTPUTS:
   Structured suggestion submission with authenticated user
   and organisational context.
========================================================= */

export function renderSuggestionsV012() {

  return `
    ${pageHeading(
      "AMBASSADOR PROGRAM",
      "Submit a Suggestion",
      "Share an improvement idea directly in SHARE Service360."
    )}

    ${contextStrip()}


    <div class="dashboard-grid two">

      <section class="dashboard-card v12-form-card">

        <div class="card-heading-row">

          <div>

            <span class="section-label">
              NEW SUGGESTION
            </span>

            <h3>
              What would you improve?
            </h3>

          </div>

        </div>


        <div class="v12-form-grid two">

          <label>

            <span>
              Suggestion Category
            </span>

            <select id="suggestion-category">

              <option>
                Customer Experience
              </option>

              <option>
                SHARE App
              </option>

              <option>
                Process Improvement
              </option>

              <option>
                Ambassador Program
              </option>

              <option>
                Training & Knowledge
              </option>

              <option>
                Other
              </option>

            </select>

          </label>


          <label>

            <span>
              Suggestion Title
            </span>

            <input
              id="suggestion-title"
              placeholder="Short title for your idea"
            >

          </label>

        </div>


        <label class="v12-full-field">

          <span>
            Suggestion
          </span>

          <textarea
            id="suggestion-text"
            rows="6"
            placeholder="Explain the idea, problem or improvement..."
          ></textarea>

        </label>


        <label class="v12-full-field">

          <span>
            Optional Image
          </span>

          <input
            id="suggestion-image"
            type="file"
            accept="image/*"
          >

          <small>
            Only the selected file name is retained.
          </small>

        </label>


        <div class="v12-form-actions">

          <span>
            This submission counts toward the combined monthly Feedback + Suggestions threshold.
          </span>

          <button
            class="primary-small"
            onclick="submitSuggestionV012()"
          >
            Submit Suggestion
          </button>

        </div>

      </section>


      <section class="dashboard-card">

        <span class="section-label">
          MY SUGGESTIONS
        </span>

        <h3>
          Recent suggestions
        </h3>

        ${submissionRows(
          "suggestion",
          "No suggestions submitted yet."
        )}

      </section>

    </div>
  `;
}


export function submitSuggestionFormV012() {

  const title =
    fieldValue(
      "suggestion-title"
    );

  const suggestion =
    fieldValue(
      "suggestion-text"
    );


  if (
    !title ||
    !suggestion
  ) {

    throw new Error(
      "Enter a title and suggestion before submitting."
    );

  }


  const image =
    document
      .getElementById(
        "suggestion-image"
      )
      ?.files?.[0];


  return createSubmission(
    "suggestion",
    {

      suggestionTitle:
        title,

      suggestionCategory:
        fieldValue(
          "suggestion-category"
        ),

      suggestion,

      imageFileName:
        image?.name ||
        "",

      status:
        "Submitted"

    }
  );

}


/* =========================================================
   PAGE: Manual Transaction

   PURPOSE:
   Demonstrates the target SHARE Service360 → OneView workflow.

   BUSINESS MEANING:
   Removes Asana from the target flow where direct OneView
   ticket creation is technically approved.

   OUTPUTS:
   Structured request with illustrative OneView ticket status.
========================================================= */

export function renderManualTransactionV012() {

  const recent =
    getSubmissionsByType(
      "manual-transaction"
    )[0];

  const validationDone = Boolean(recent);

  const ticketReceived = Boolean(recent?.crmReference || recent?.data?.oneViewTicketId);

  const resolved = recent?.status === "closed";
  const routingState=recent?.deliveryState||"manual_attention";
  const routingLabel={pending_crm:"Pending CRM",crm_processing:"Processing in CRM",crm_sent:"Sent to CRM",
    fallback_pending:"Contact-centre email queued",fallback_processing:"Contact-centre email processing",
    fallback_sent:"Contact-centre email delivered",manual_attention:"Awaiting routing configuration"}[routingState]||"Pending";

  return `
    ${pageHeading(
      "AMBASSADOR PROGRAM",
      "Manual Transaction",
      "Submit a manual transaction request. You can monitor the saved request and its CRM/contact-centre routing status."
    )}

    ${contextStrip()}

    <div class="dashboard-grid two">
      <section class="dashboard-card v12-form-card">
        <div class="card-heading-row">
          <div>
            <span class="section-label">NEW REQUEST</span>
            <h3>Transaction details</h3>
          </div>
        </div>

        <div class="v12-form-grid two">
          <label>
            <span>Customer SHARE ID</span>
            <input id="mt-share-id" placeholder="Enter SHARE ID">
          </label>
          <label>
            <span>Customer Name</span>
            <input id="mt-name" placeholder="Enter customer name">
          </label>
          <label>
            <span>Phone</span>
            <input id="mt-phone" placeholder="+971...">
          </label>
          <label>
            <span>Email</span>
            <input id="mt-email" type="email" placeholder="customer@email.com">
          </label>
          <label>
            <span>Transaction Amount</span>
            <input id="mt-amount" type="number" min="0" step="0.01" placeholder="0.00">
          </label>
          <label>
            <span>Transaction Date</span>
            <input id="mt-date" type="date">
          </label>
        </div>

        <label class="v12-full-field">
          <span>Issue / Reason</span>
          <select id="mt-reason">
            <option>Missing SHARE points</option>
            <option>Transaction not reflected</option>
            <option>Receipt scan issue</option>
            <option>Member identification issue</option>
            <option>Other</option>
          </select>
        </label>

        <label class="v12-full-field">
          <span>Notes</span>
          <textarea id="mt-notes" rows="4" placeholder="Provide the details required for the contact-centre team..."></textarea>
        </label>

        <label class="v12-full-field">
          <span>Receipt Photo</span>
          <input id="mt-receipt" type="file" accept="image/*">
        </label>

        <div
          id="manual-transaction-flow"
          class="v12-ticket-flow"
        >

          <div
            class="v12-ticket-step ${validationDone ? "complete" : "idle"}"
            data-flow-step="validation"
          >
            <span class="v12-ticket-step-icon">1</span>
            <div>
              <strong>Validation</strong>
              <small>Required details verified</small>
            </div>
            <span class="v12-ticket-state">
              ${validationDone ? "Validated" : "Waiting"}
            </span>
          </div>

          <div class="v12-ticket-connector"></div>

          <div
            class="v12-ticket-step ${ticketReceived ? "complete" : "idle"}"
            data-flow-step="oneview"
          >
            <span class="v12-ticket-step-icon">2</span>
            <div>
              <strong>${isCorporateApiMode?"CRM / Contact Centre":"OneView"}</strong>
              <small>${isCorporateApiMode?"Routing requires the approved CRM or fallback email connector":"API payload submitted and ticket created"}</small>
            </div>
            <span class="v12-ticket-state">
              ${isCorporateApiMode?routingLabel:ticketReceived ? "Ticket received" : "Waiting"}
            </span>
          </div>

          <div class="v12-ticket-connector"></div>

          <div
            class="v12-ticket-step ${resolved ? "complete" : "idle"}"
            data-flow-step="resolution"
          >
            <span class="v12-ticket-step-icon">3</span>
            <div>
              <strong>Resolution</strong>
              <small>Agent completes and closes the case</small>
            </div>
            <span class="v12-ticket-state">
              ${resolved ? "Closed" : "Open"}
            </span>
          </div>

        </div>

        <div
          id="manual-ticket-result"
          class="v12-ticket-result ${ticketReceived ? "visible" : ""}"
        >
          <span>${isCorporateApiMode?"Manual Transaction Request":"OneView Ticket"}</span>
          <strong>
            ${isCorporateApiMode?(recent?.crmReference||recent?.submissionId||"Pending"):recent?.data?.oneViewTicketId || "Pending"}
          </strong>
        </div>

        ${
          recent &&
          ticketReceived &&
          !resolved && !isCorporateApiMode
            ? `
                <div class="v12-flow-resolution-action">
                  <span>Ticket is open in OneView.</span>
                  <button
                    type="button"
                    class="small-button"
                    onclick="closeManualTransactionV012('${recent.submissionId}')"
                  >
                    Mark Ticket Closed
                  </button>
                </div>
              `
            : ""
        }

        <div class="v12-form-actions">
          <span>Ambassador and location context will be appended automatically.</span>
          <button class="primary-small" onclick="submitManualTransactionV012()">Create Request</button>
        </div>
      </section>

      <section class="dashboard-card">
        <span class="section-label">MY REQUESTS</span>
        <h3>Recent manual transactions</h3>
        ${submissionRows("manual-transaction", "No manual transaction requests submitted yet.")}
      </section>
    </div>
  `;
}

export function submitManualTransactionFormV012() {
  const shareId = fieldValue("mt-share-id");
  const customerName = fieldValue("mt-name");
  const reason = fieldValue("mt-reason");

  if (!shareId || !customerName) {
    throw new Error("Customer SHARE ID and customer name are required.");
  }

  const receipt = document.getElementById("mt-receipt")?.files?.[0];

  return createSubmission("manual-transaction", {
    customerShareId: shareId,
    customerName,
    phone: fieldValue("mt-phone"),
    email: fieldValue("mt-email"),
    amount: Number(fieldValue("mt-amount") || 0),
    transactionDate: fieldValue("mt-date"),
    issueReason: reason,
    notes: fieldValue("mt-notes"),
    receiptFileName: receipt?.name || "",
    status: "Submitted"
  });
}



export function closeManualTransactionFormV012(
  submissionId
) {

  return updateSubmission(
    submissionId,
    {
      status: "Closed / Resolved",
      data: {
        resolvedAt:
          new Date().toISOString()
      }
    }
  );

}


/* =========================================================
   PAGE: SHARE Wall

   PURPOSE:
   Captures the existing physical wall process digitally.

   BUSINESS MEANING:
   The physical board remains. SHARE Service360 records the update,
   evidence image and declared topics without QR dependency.
========================================================= */

export function renderShareWallV012() {
  return `
    ${pageHeading(
      "AMBASSADOR PROGRAM",
      "SHARE Wall",
      "Update the physical SHARE Wall, upload evidence and record what changed."
    )}

    ${contextStrip()}

    <div class="dashboard-grid two">
      <section class="dashboard-card v12-form-card">
        <span class="section-label">NEW WALL UPDATE</span>
        <h3>Capture this month's update</h3>

        <label class="v12-full-field">
          <span>Topics Added</span>
          <textarea id="wall-added" rows="3" placeholder="What was added to the wall?"></textarea>
        </label>

        <label class="v12-full-field">
          <span>Topics Removed / Outdated</span>
          <textarea id="wall-removed" rows="3" placeholder="What was removed or replaced?"></textarea>
        </label>

        <label class="v12-full-field">
          <span>Photo Evidence</span>
          <input id="wall-photo" type="file" accept="image/*" capture="environment">
          <small>Use the camera on mobile or upload an existing photo.</small>
        </label>

        <label class="v12-full-field">
          <span>Additional Comments</span>
          <textarea id="wall-comments" rows="3" placeholder="Optional notes"></textarea>
        </label>

        <div class="v12-form-actions">
          <span>The physical SHARE Wall remains the operational board.</span>
          <button class="primary-small" onclick="submitShareWallV012()">Submit Update</button>
        </div>
      </section>

      <section class="dashboard-card">
        <span class="section-label">MY UPDATES</span>
        <h3>Recent SHARE Wall submissions</h3>
        ${submissionRows("share-wall", "No SHARE Wall updates submitted yet.")}
      </section>
    </div>
  `;
}

export function submitShareWallFormV012() {
  const added = fieldValue("wall-added");
  const removed = fieldValue("wall-removed");
  const photo = document.getElementById("wall-photo")?.files?.[0];

  if (!added && !removed) {
    throw new Error("Record at least one topic added or removed.");
  }

  if (!photo) {
    throw new Error("Add a photo of the updated SHARE Wall.");
  }

  return createSubmission("share-wall", {
    topics: added || removed,
    topicsAdded: added,
    topicsRemoved: removed,
    photoFileName: photo.name,
    comments: fieldValue("wall-comments"),
    status: "Submitted"
  });
}


/* =========================================================
   PAGE: Training Landing

   PURPOSE:
   Keeps online and physical learning visibly separate.
========================================================= */

export function renderTrainingLandingV012() {
  return `
    ${pageHeading(
      "TRAINING & KNOWLEDGE",
      "Training",
      "Choose between online learning in Mitti and physical / in-store training managed through SHARE Service360."
    )}

    <div class="dashboard-grid two">
      <section class="dashboard-card v12-training-choice">
        <div class="v12-large-system-icon">M</div>
        <span class="section-label">ONLINE TRAINING</span>
        <h2>Mitti / SafetyCulture</h2>
        <p>View assignment status, progress, due dates and scores in SHARE Service360. Launch the actual learning experience in Mitti.</p>

        <ul>
          <li>Assigned courses</li>
          <li>Progress and completion</li>
          <li>Due / overdue status</li>
          <li>Scores and completion date</li>
        </ul>

        <button class="primary-small" onclick="navigateTo('training-online')">Open Online Training</button>
      </section>

      <section class="dashboard-card v12-training-choice">
        <div class="v12-large-system-icon">P</div>
        <span class="section-label">PHYSICAL / IN-STORE</span>
        <h2>Training & Huddles</h2>
        <p>Capture physical sessions natively, including topics, people reached, completion and evidence.</p>

        <ul>
          <li>Training or Huddle</li>
          <li>Topics covered</li>
          <li>Team members reached</li>
          <li>Completion and evidence</li>
        </ul>

        <button class="primary-small" onclick="navigateTo('training-physical')">Open Physical Training</button>
      </section>
    </div>
  `;
}


/* =========================================================
   PAGE: Online Training

   SOURCE OF RECORD:
   Mitti / SafetyCulture.

   SHARE SERVICE360 ROLE:
   Front door + status / reporting layer.
========================================================= */

export function renderOnlineTrainingV012() {
  const courses = TRAINING.online.courses;

  return `
    ${pageHeading(
      "TRAINING · ONLINE",
      "Online Training",
      "Your Mitti learning status in SHARE Service360, with direct access to the learning platform."
    )}

    <section class="dashboard-card v12-integration-hero">
      <div>
        <span class="section-label">CONNECTED LEARNING ENGINE</span>
        <h2>${escapeHtml(TRAINING.online.provider)}</h2>
        <p>SHARE Service360 displays training progress and results. Course delivery remains in Mitti.</p>
      </div>

      <a class="v12-primary-link" href="${TRAINING.online.launchUrl}" target="_blank" rel="noopener noreferrer">
        Open Mitti ↗
      </a>
    </section>

    <div class="dashboard-grid three">
      ${courses.map(course => `
        <section class="dashboard-card v12-course-card">
          <div class="card-heading-row">
            ${statusPill(course.status)}
            <span class="v12-source-badge">Mitti</span>
          </div>

          <h3>${escapeHtml(course.title)}</h3>
          <p>Due ${escapeHtml(course.due)}</p>

          <div class="v12-progress-track">
            <div style="width:${course.progress}%"></div>
          </div>

          <div class="v12-course-footer">
            <strong>${course.progress}%</strong>
            <span>${course.score == null ? "Score pending" : `Score ${course.score}%`}</span>
          </div>
        </section>
      `).join("")}
    </div>

    <section class="dashboard-card v12-architecture-note">
      <strong>Integration model</strong>
      <span>SHARE Service360</span><b>→</b>
      <span>Mitti course/completion data</span><b>+</b>
      <span>Launch to Mitti for learning</span>
    </section>
  `;
}


/* =========================================================
   PAGE: Physical / In-Store Training

   PURPOSE:
   Native logging of training and huddles.
========================================================= */

export function renderPhysicalTrainingV012() {
  return `
    ${pageHeading(
      "TRAINING · PHYSICAL",
      "Physical / In-Store Training",
      "Log training and huddles conducted with your team."
    )}

    ${contextStrip()}

    <div class="dashboard-grid two">
      <section class="dashboard-card v12-form-card">
        <span class="section-label">LOG SESSION</span>
        <h3>Session details</h3>

        <div class="v12-form-grid two">
          <label>
            <span>Session Type</span>
            <select id="training-type">
              ${TRAINING.physical.sessionTypes.map(type => `<option>${type}</option>`).join("")}
            </select>
          </label>

          <label>
            <span>Team Members Reached</span>
            <input id="training-reached" type="number" min="1" placeholder="0">
          </label>
        </div>

        <label class="v12-full-field">
          <span>SHARE Topics</span>
          <textarea id="training-topics" rows="3" placeholder="Topics covered in this session"></textarea>
        </label>

        <label class="v12-full-field">
          <span>Completion</span>
          <select id="training-completion">
            <option>21–40%</option>
            <option>41–60%</option>
            <option>61–80%</option>
            <option>81–99%</option>
            <option>100%</option>
          </select>
        </label>

        <div class="v12-form-grid two">
          <label>
            <span>Evidence Image 1</span>
            <input id="training-image-1" type="file" accept="image/*">
          </label>
          <label>
            <span>Evidence Image 2</span>
            <input id="training-image-2" type="file" accept="image/*">
          </label>
        </div>

        <label class="v12-full-field">
          <span>Additional Comments</span>
          <textarea id="training-comments" rows="3" placeholder="Optional notes"></textarea>
        </label>

        <div class="v12-form-actions">
          <span>Session context is linked automatically to your profile.</span>
          <button class="primary-small" onclick="submitPhysicalTrainingV012()">Log Session</button>
        </div>
      </section>

      <section class="dashboard-card">
        <span class="section-label">MY SESSIONS</span>
        <h3>Recent training / huddles</h3>
        ${submissionRows("physical-training", "No physical training sessions submitted yet.")}
      </section>
    </div>
  `;
}

export function submitPhysicalTrainingFormV012() {
  const topics = fieldValue("training-topics");
  const reached = Number(fieldValue("training-reached") || 0);

  if (!topics || reached < 1) {
    throw new Error("Enter the topics and number of team members reached.");
  }

  const image1 = document.getElementById("training-image-1")?.files?.[0];
  const image2 = document.getElementById("training-image-2")?.files?.[0];

  return createSubmission("physical-training", {
    sessionType: fieldValue("training-type"),
    topics,
    teamMembersReached: reached,
    completion: fieldValue("training-completion"),
    image1FileName: image1?.name || "",
    image2FileName: image2?.name || "",
    comments: fieldValue("training-comments"),
    status: "Submitted"
  });
}


/* =========================================================
   PAGE: Knowledge Base

   PURPOSE:
   Creates one knowledge experience independent from source.

   BUSINESS MEANING:
   Users search SHARE Service360 while approved content can be
   supplied by Knowmax, Databricks, the training portal or
   another approved repository.
========================================================= */

export function renderKnowledgeV012() {
  if (isCorporateApiMode) queueMicrotask(loadCorporateKnowledgeV012);
  return `
    ${pageHeading(
      "TRAINING & KNOWLEDGE",
      "Knowledge Base",
      "Search approved SHARE knowledge without needing to know which source system holds it."
    )}

    <section class="dashboard-card v12-knowledge-search-card">
      <span class="section-label">ASK SHARE</span>
      <h2>What do you need to know?</h2>

      <div class="v12-search-bar">
        <input id="v12-knowledge-search" placeholder="Search SHARE benefits, acquisition, Service Pulse...">
        <button class="primary-small" onclick="filterV12Knowledge()">Search</button>
      </div>

      <p>Answers must be grounded only in approved connected knowledge sources.</p>
    </section>

    <div class="dashboard-grid three">
      ${KNOWLEDGE_SOURCES.map(source => `
        <section class="dashboard-card v12-source-card">
          <div class="v12-source-icon">${escapeHtml(source.name.charAt(0))}</div>
          <strong>${escapeHtml(source.name)}</strong>
          <span>${escapeHtml(source.type)}</span>
          ${statusPill(source.status)}
        </section>
      `).join("")}
    </div>

    <section class="dashboard-card">
      <div class="card-heading-row">
        <div>
          <span class="section-label">APPROVED CONTENT</span>
          <h3>Knowledge results</h3>
        </div>
        <span class="v12-source-badge">Connector-independent UI</span>
      </div>

      <div id="v12-knowledge-results">
        ${renderKnowledgeResultsV012("")}
      </div>
      <pre id="s360-knowledge-article" style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:360px;overflow:auto" hidden></pre>
    </section>
  `;
}

let corporateKnowledgeItems = [];
let corporateKnowledgeState = "Loading knowledge articles...";
let corporateKnowledgeLoaded = false;
async function loadCorporateKnowledgeV012() {
  try {
    const result = await apiRequest("/api/knowledge/articles");
    corporateKnowledgeItems = result.items || [];
    corporateKnowledgeState = corporateKnowledgeItems.length ? "" : "No approved S3 knowledge articles found.";
  } catch(error) {
    corporateKnowledgeItems = [];
    corporateKnowledgeState = error.message || "Knowledge base unavailable";
  } finally {
    corporateKnowledgeLoaded = true;
    const target = document.getElementById("v12-knowledge-results");
    if (target) target.innerHTML = renderKnowledgeResultsV012(document.getElementById("v12-knowledge-search")?.value || "");
  }
}
export async function openCorporateKnowledgeV012(index) {
  if (!isCorporateApiMode || !Number.isInteger(index) || !corporateKnowledgeItems[index]) return;
  const target = document.getElementById("s360-knowledge-article");
  if (!target) return;
  target.hidden = false;
  target.textContent = "Opening article...";
  try {
    const result = await apiRequest("/api/knowledge/article?key=" + encodeURIComponent(corporateKnowledgeItems[index].key));
    target.textContent = result.item?.content || "This article is empty.";
  } catch(error) {
    target.textContent = error.message || "Unable to open article.";
  }
}
if (typeof window !== "undefined") window.openCorporateKnowledgeV012 = openCorporateKnowledgeV012;

export function renderKnowledgeResultsV012(query = "") {
  const q = query.toLowerCase().trim();
  if (isCorporateApiMode) {
    if (!corporateKnowledgeLoaded) return '<div class="v12-empty-state">Loading approved knowledge...</div>';
    const filtered=corporateKnowledgeItems.map((item,index)=>({...item,index})).filter(item=>!q||item.title.toLowerCase().includes(q)||item.key.toLowerCase().includes(q));
    if (!filtered.length) return '<div class="v12-empty-state">' + escapeHtml(corporateKnowledgeState || "No matching articles.") + '</div>';
    return filtered.map(item => `
      <div class="v12-knowledge-row">
        <div><strong>${escapeHtml(item.title)}</strong><span>S3 knowledge base · ${escapeHtml(item.lastModified?.slice(0,10) || "Date unavailable")}</span></div>
        <button type="button" class="small-button" onclick="openCorporateKnowledgeV012(${item.index})">Open</button>
      </div>`).join("");
  }

  const results = KNOWLEDGE_ARTICLES.filter(item =>
    !q ||
    item.title.toLowerCase().includes(q) ||
    item.category.toLowerCase().includes(q) ||
    item.source.toLowerCase().includes(q)
  );

  if (!results.length) {
    return '<div class="v12-empty-state">No approved knowledge matched that search.</div>';
  }

  return results.map(item => `
    <div class="v12-knowledge-row">
      <div>
        <strong>${escapeHtml(item.title)}</strong>
        <span>${escapeHtml(item.category)} · Updated ${escapeHtml(item.updated)}</span>
      </div>
      <span class="v12-source-badge">${escapeHtml(item.source)}</span>
      <button class="small-button" onclick="showToast('Knowledge article content is not linked for opening yet.')">Open</button>
    </div>
  `).join("");
}


/* =========================================================
   PAGE: Reports

   PURPOSE:
   Shows the Ambassador's own native platform activity.

   BUSINESS MEANING:
   Gives the user traceability without exposing wider
   population reporting.
========================================================= */

export function renderReportsV012() {
  const all = getSubmissions();

  const counts = {
    feedback: getSubmissionsByType("feedback").length,
    wall: getSubmissionsByType("share-wall").length,
    training: getSubmissionsByType("physical-training").length,
    pulse: getSubmissionsByType("service-pulse").length,
    manual: getSubmissionsByType("manual-transaction").length,
    suggestions: getSubmissionsByType("suggestion").length,
    campaigns: getSubmissionsByType("campaign-participation").length,
    broadcasts: getSubmissionsByType("broadcast-acknowledgement").length
  };

  return `
    ${pageHeading(
      "MY ACTIVITY",
      "Reports",
      "Your own SHARE Service360 submissions and programme activity."
    )}

    <div class="dashboard-grid four">
      <section class="dashboard-card metric-card"><span>Feedback</span><strong>${counts.feedback}</strong><small>Submitted</small></section>
      <section class="dashboard-card metric-card"><span>SHARE Wall</span><strong>${counts.wall}</strong><small>Updates</small></section>
      <section class="dashboard-card metric-card"><span>Training / Huddles</span><strong>${counts.training}</strong><small>Sessions</small></section>
      <section class="dashboard-card metric-card"><span>Service Pulse</span><strong>${counts.pulse}</strong><small>Assessments</small></section>
      <section class="dashboard-card metric-card"><span>Campaigns</span><strong>${counts.campaigns}</strong><small>Responses</small></section>
      <section class="dashboard-card metric-card"><span>Broadcasts</span><strong>${counts.broadcasts}</strong><small>Acknowledgements</small></section>
      <section class="dashboard-card metric-card"><span>Suggestions</span><strong>${counts.suggestions}</strong><small>Submitted</small></section>
      <section class="dashboard-card metric-card"><span>Manual Transactions</span><strong>${counts.manual}</strong><small>Requests</small></section>
    </div>

    <section class="dashboard-card">
      <div class="card-heading-row">
        <div>
          <span class="section-label">ACTIVITY LOG</span>
          <h3>Recent submissions</h3>
        </div>
        <span class="v12-source-badge">${all.length} records in this browser</span>
      </div>

      ${all.length ? all.slice(0, 20).map(item => `
        <div class="v12-report-row">
          <div>
            <strong>${escapeHtml(item.type.replaceAll("-", " "))}</strong>
            <span>${new Date(item.createdAt).toLocaleString()}</span>
          </div>
          <span>${escapeHtml(item.submissionId)}</span>
          ${statusPill(item.status)}
        </div>
      `).join("") : '<div class="v12-empty-state">Complete a workflow to create your first activity record.</div>'}
    </section>
  `;
}


/* =========================================================
   PAGE: My Status / Profile

   PURPOSE:
   Shows reusable profile context and programme journey.

   SOURCE:
   Identity master and Adjust attribution reference.
========================================================= */

export function renderStatusV012() {
  const user = isCorporateApiMode ? getUserContext("ambassador") : USERS.ambassador;
  const myRank=isCorporateApiMode?currentLeaderboard()?.own:null;
  const groupSize=isCorporateApiMode?currentLeaderboard()?.groupSize:0;

  const lastLogin =
    getLastLogin(
      user.userId,
      user.lastLogin
    );

  const activity =
    getActivityStatus(
      lastLogin
    );

  return `
    ${pageHeading(
      "AMBASSADOR",
      "My Status",
      "Your programme identity, organisational context and Ambassador journey."
    )}

    <div class="dashboard-grid two">
      <section class="dashboard-card">
        <span class="section-label">PROFILE</span>
        <div class="v12-profile-hero">
          <div class="large-avatar">${escapeHtml(user.initials)}</div>
          <div>
            <h2>${escapeHtml(user.name)}</h2>
            <p>${escapeHtml(user.accountStatus||"Active Ambassador")}</p>
          </div>
        </div>

        <div class="v12-profile-list">
          <div><span>Service360 Login ID</span><strong>${escapeHtml(user.loginId||user.staffId)}</strong></div>
          <div><span>SHARE Membership ID</span><strong>${escapeHtml(user.shareId||"Not provided")}</strong></div>
          <div><span>Employer Staff ID</span><strong>${escapeHtml(user.employeeId||"Not provided")}</strong></div>
          <div><span>Country</span><strong>${escapeHtml(user.country)}</strong></div>
          <div><span>Business Unit</span><strong>${escapeHtml(user.businessUnit)}</strong></div>
          <div><span>Brand</span><strong>${escapeHtml(user.brand)}</strong></div>
          <div><span>Location</span><strong>${escapeHtml(user.location)}</strong></div>
          <div><span>Manager</span><strong>${escapeHtml(user.manager)}</strong></div>
          <div><span>Last Login</span><strong>${escapeHtml(formatLastLogin(lastLogin))}</strong></div>
          <div>
            <span>Activity Status</span>
            <strong class="v12-activity-status ${activity.state}">
              ${escapeHtml(activity.label)}
            </strong>
          </div>
        </div>
      </section>

      <section class="dashboard-card">
        <span class="section-label">AMBASSADOR JOURNEY</span>
        <h3>Programme status</h3>

        <div class="v12-journey-list">
          ${["Onboarded", "Mandatory Training", "Knowledge Check", "Personal QR Code"].map((step, index) => `
            <div>
              <span class="v12-journey-check">${isCorporateApiMode&&index>0?"·":"✓"}</span>
              <div>
                <strong>${index + 1}. ${step}</strong>
                <span>${!isCorporateApiMode?"Complete":index===0?"Registered":index===1?getSubmissionsByType("physical-training").length?"In-store training recorded":"No completion recorded":index===2?getSubmissionsByType("knowledge-check").length?"Knowledge activity recorded":"Pending":"Adjust integration pending"}</span>
              </div>
            </div>
          `).join("")}
        </div>

        <div class="v12-adjust-reference">
          <span>Personal acquisition attribution</span>
          <strong>${escapeHtml(ACQUISITION.qrReference?"Adjust · "+ACQUISITION.qrReference:"Adjust integration pending")}</strong>
        </div>
        ${isCorporateApiMode?`<div class="v12-adjust-reference"><span>Engagement leaderboard status</span><strong>${myRank?"Rank "+myRank.rank+" of "+groupSize+" within "+escapeHtml(user.businessUnit):"No engagement ranking yet"}</strong></div>`:""}
      </section>
    </div>

    ${!isCorporateApiMode?`<div class="dashboard-grid three">
      ${Object.values(SCORE_FAMILIES).map(family => `
        <section class="dashboard-card">
          <span class="section-label">SCORE FAMILY</span>
          <h3>${escapeHtml(family.label)}</h3>
          <ul class="v12-component-list">
            ${family.components.map(component => `<li>${escapeHtml(component)}</li>`).join("")}
          </ul>
          <small>Final weighting remains configurable / to be confirmed.</small>
        </section>
      `).join("")}
    </div>`:""}
  `;
}
