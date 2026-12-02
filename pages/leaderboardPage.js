import {currentLeaderboard} from "../services/coreDataClient.js";
const esc=v=>String(v??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
export function renderLeaderboardCard({compact=false}={}){
  const board=currentLeaderboard();
  const rows=board?.items||[];
  const scope=board?.scope?.businessUnit&&board?.scope?.country
    ?board.scope.businessUnit+" · "+board.scope.country
    :board?.scope?.type==="assigned_scopes"?"Your assigned business scopes":"All programme countries and BUs";
  const scored=board?.metric==="ambassador_performance_score";
  const heading=scored?(compact?"Top Ambassador Scores":"Ambassador Performance Rankings"):(compact?"Engagement Leaderboard":"Ambassador Engagement Leaderboard");
  const limited=compact?rows.slice(0,10):rows;
  const yourRank=board?.own?'<p><strong>Your rank: '+board.own.rank+' of '+board.groupSize+'</strong> · '+(scored?board.own.performanceScore+"% performance score · ":"")+board.own.engagements+' recorded engagements</p>':"";
  return `<section class="dashboard-card" style="margin-top:18px">
    <span class="section-label">PROGRAMME PERFORMANCE</span>
    <h3>${heading}</h3>
    <p>${esc(scope)} · calculated from recorded activities in PostgreSQL. Scores appear only after Platform Admin configures the scoring policy.</p>
    ${yourRank}
    <div style="overflow:auto"><table class="s360-management-table">
      <thead><tr><th>Rank</th><th>Ambassador</th><th>Brand</th><th>Store</th><th>Recorded engagements</th><th>Performance Score</th></tr></thead>
      <tbody>${limited.map(x=>`<tr ${x.isSelf?'style="font-weight:700"':""}><td>${x.rank}</td>
        <td>${esc(x.ambassadorId)}${x.isSelf?" (You)":""}</td><td>${esc(x.brand)}</td>
        <td>${esc(x.store)}</td><td>${Number(x.engagements)||0}</td><td>${x.performanceScore==null?"Awaiting configuration":Number(x.performanceScore).toFixed(1)+"%"}</td></tr>`).join("")}</tbody>
    </table></div>
    ${rows.length?"":'<p>No Ambassadors are currently available in this scope.</p>'}
    ${compact&&rows.length>limited.length?'<p>Showing the top 10 Ambassadors for this scope.</p>':""}
  </section>`;
}
export function renderLeaderboardPage(){
  return '<section class="page-heading"><span class="section-label">PROGRAMME PERFORMANCE</span><h1>Engagement Leaderboard</h1><p>Scoped to your authenticated profile.</p></section>'
    +renderLeaderboardCard();
}
