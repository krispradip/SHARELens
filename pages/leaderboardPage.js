import {currentLeaderboard} from "../services/coreDataClient.js";
const esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
export function renderLeaderboardPage(){
 const board=currentLeaderboard();
 const rows=board?.items||[];
 return `<section class="page-heading"><span class="section-label">PROGRAMME PERFORMANCE</span>
 <h1>Engagement Leaderboard</h1><p>Recorded activities from PostgreSQL within your authorised organisation scope.</p></section>
 <section class="dashboard-card"><h3>Ambassador engagement ranking</h3>
 <p>Ranking counts verified recorded submissions and campaign/broadcast responses. It is not an acquisition or weighted performance score.</p>
 <div style="overflow:auto"><table class="s360-management-table"><thead><tr>
 <th>Rank</th><th>Ambassador ID</th><th>BU</th><th>Country</th><th>Brand</th><th>Store</th><th>Recorded engagements</th></tr></thead><tbody>
 ${rows.map(x=>`<tr><td>${x.rank}</td><td>${esc(x.ambassadorId)}</td><td>${esc(x.businessUnit)}</td>
 <td>${esc(x.country)}</td><td>${esc(x.brand)}</td><td>${esc(x.store)}</td><td>${x.engagements}</td></tr>`).join("")}
 </tbody></table></div>
 ${rows.length?"":'<p>No recorded engagement activity in this scope.</p>'}</section>`;
}
