// Single-page app: routes by URL hash (#/owner/<id>, #/player/<id>, ...). Data comes from data/*.json.
const cache = {};
// no-cache: revalidate with the server so data files never mix old and new nightly builds
const load = f => cache[f] ??= fetch('data/' + f, { cache: 'no-cache' }).then(r => r.json());
const $app = document.getElementById('app');

// ---------- helpers ----------
let L, P; // league.json and players.json, loaded once
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = x => (x ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rec = (w, l, t) => `${w}-${l}${t ? '-' + t : ''}`;
const own = (o, avatar = true) => {
  const x = L.owners[o]; if (!x) return '—';
  const img = avatar ? `<img class="av" src="${x.avatar || ''}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : '';
  return `<a class="own" href="#/owner/${o}">${img}${esc(x.name)}</a>`;
};
const ply = pid => { const p = P[pid]; return p ? `<a href="#/player/${pid}">${esc(p.n)}</a> <span class="pos">${esc(p.p)}</span>` : esc(pid); };
const pick = k => k.pid ? `${k.s} ${k.l} ${ply(k.pid)}` : `${k.s} Round ${k.r}${k.orig ? ` (${esc(L.owners[k.orig]?.name)}'s)` : ''}`;
const sgn = x => (x > 0 ? '+' : '') + (x ?? 0).toFixed(1);
const post = a => ({ w: a.po.w + a.cons.w, l: a.po.l + a.cons.l, pf: a.po.pf + a.cons.pf, pa: a.po.pa + a.cons.pa });
const date = d => d ? new Date(d + 'T12:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';

function tradeCard(t) {
  const sides = Object.entries(t.sides).map(([o, s]) => {
    const items = [...s.players.map(ply), ...s.picks.map(pick), ...(s.faab ? [`$${s.faab} FAAB`] : [])];
    return `<div class="side">${own(o)} got<ul>${items.map(i => `<li>${i}</li>`).join('') || '<li class="muted">nothing</li>'}</ul>
      <div class="muted">${num(s.value)} starter pts (${sgn(s.par)} vs. replacement) · ${num(s.total)} total pts${L.ktc.on ? ` · ${(s.ktc || 0).toLocaleString()} KTC` : ''}</div>
      ${t.win === o ? `<div class="won">✓ Won the trade · score ${s.score}</div>` : !t.pending && s.score != null ? `<div class="muted">score ${s.score}</div>` : ''}</div>`;
  }).join('');
  const verdict = t.pending ? `<div class="muted">⏳ Too early to tell${t.lean ? ` · leaning ${own(t.lean, false)} on KTC value` : ''}</div>` : '';
  return `<div class="trade"><div class="muted"><a href="#/trade/${t.id}">${date(t.d)}</a> · ${t.s} Week ${t.w}</div><div class="sides">${sides}</div>${verdict}</div>`;
}

// ---------- pages ----------
async function home() {
  const [S, T] = await Promise.all([load('stats.json'), load('trades.json')]);
  const cur = await load(`seasons/${L.current}.json`);
  const done = L.seasons.filter(s => s.champ), last = done[done.length - 1];

  const banner = last ? `<div class="card champ">
      <img class="av big" src="${L.owners[last.champ].avatar || ''}" alt="">
      <div><div class="label">${last.s} Champion</div><div class="name"><a href="#/owner/${last.champ}">${esc(L.owners[last.champ].name)}</a></div>
      <div class="muted">${esc(L.owners[last.champ].teams[last.s] || '')} · beat ${esc(L.owners[last.runner]?.name)} in the final</div></div></div>` : '';

  const standings = `<div class="card"><h2>${cur.s} Standings</h2>
    <table><tr><th>#</th><th>Team</th><th class="n">W-L</th><th class="n">PF</th><th class="n">PA</th></tr>
    ${cur.standings.map(t => `<tr><td>${t.rank}</td><td>${own(t.o)}</td><td class="n">${rec(t.w, t.l, t.t)}</td><td class="n">${num(t.pf)}</td><td class="n">${num(t.pa)}</td></tr>`).join('')}
    </table><div class="muted">Regular season through Week ${cur.settings.lastWeek} · top ${cur.settings.playoffTeams} make the playoffs</div></div>`;

  const trades = `<div class="card"><h2>Latest Trades</h2>${T.slice(0, 5).map(tradeCard).join('')}<a class="more" href="#/trades">All trades →</a></div>`;

  // this day in league history: events from past years within 3 days of today's date
  const today = new Date(), md = d => { const x = new Date(d + 'T12:00'); x.setFullYear(2000); return x; };
  const t0 = md(today.toLocaleDateString('en-CA'));
  const near = S.events.filter(e => e.d && +e.d.slice(0, 4) < today.getFullYear() && Math.abs(md(e.d) - t0) <= 3 * 864e5)
    .sort((a, b) => Math.abs(md(a.d) - t0) - Math.abs(md(b.d) - t0) || b.d.localeCompare(a.d)).slice(0, 6);
  const tById = Object.fromEntries(T.map(t => [t.id, t]));
  const evText = e => {
    if (e.t === 'title') return `🏆 ${own(e.o)} won the ${e.s} championship`;
    if (e.t === 'high') return `🔥 ${own(e.o)} put up ${num(e.p)}, the top score of ${e.s} Week ${e.w}`;
    if (e.t === 'draft') return `📋 The ${e.s} ${e.startup ? 'startup' : 'rookie'} draft`;
    const t = tById[e.id]; if (!t) return '';
    const [a, b] = Object.entries(t.sides);
    const got = s => [...s.players.map(ply), ...s.picks.map(pick)].slice(0, 3).join(', ') || 'FAAB';
    return `🔁 ${own(a[0])} traded with ${own(b?.[0])}: ${own(a[0], false)} got ${got(a[1])}`;
  };
  const history = `<div class="card"><h2>This Day in League History</h2>${near.length
    ? `<ul class="list">${near.map(e => `<li><div class="muted">${date(e.d)}</div>${evText(e)}</li>`).join('')}</ul>`
    : '<p class="muted">Nothing happened around this date in past seasons.</p>'}</div>`;

  const R = S.records, hi = R.reg.high[0], lo = R.reg.low[0], bl = R.reg.blowouts[0], st = R.streaks.win[0], bs = R.bestSeasons[0];
  const mostTitles = Object.entries(S.allTime).sort((a, b) => b[1].titles.length - a[1].titles.length)[0];
  const box = (label, big, sub) => `<div><span class="muted">${label}</span><b>${big}</b>${sub}</div>`;
  const records = `<div class="card"><h2>Record Book</h2><div class="rec">
    ${hi ? box('Highest score', num(hi.p), `${own(hi.o)} · ${hi.s} Wk ${hi.w}`) : ''}
    ${lo ? box('Lowest score', num(lo.p), `${own(lo.o)} · ${lo.s} Wk ${lo.w}`) : ''}
    ${bl ? box('Biggest blowout', '+' + num(bl.m), `${own(bl.win)} over ${own(bl.lose, false)} · ${bl.s} Wk ${bl.w}`) : ''}
    ${st ? box('Longest win streak', st.n + ' games', `${own(st.o)} · ${st.from[0]}–${st.to[0]}`) : ''}
    ${bs ? box('Best season', rec(bs.w, bs.l, bs.t), `${own(bs.o)} · ${bs.s}`) : ''}
    ${mostTitles ? box('Most titles', mostTitles[1].titles.length, `${own(mostTitles[0])} · ${mostTitles[1].titles.join(', ')}`) : ''}
    </div><div class="muted">Regular season only.</div><a class="more" href="#/history">Full record book →</a></div>`;

  return banner + `<div class="grid two"><div>${standings}${history}</div><div>${trades}</div></div>` + records;
}

// Tabs: tabs('id', {label: html}) renders buttons + panes; only the active pane shows.
const tabs = (id, panes) => {
  const keys = Object.keys(panes);
  return `<div class="tabs" id="${id}">${keys.map((k, i) => `<button class="${i ? '' : 'on'}" onclick="showTab('${id}',${i})">${k}</button>`).join('')}</div>`
    + keys.map((k, i) => `<div class="pane" data-tab="${id}" ${i ? 'hidden' : ''}>${panes[k]}</div>`).join('');
};
window.showTab = (id, i) => {
  document.querySelectorAll(`#${id} button`).forEach((b, j) => b.classList.toggle('on', i === j));
  document.querySelectorAll(`[data-tab="${id}"]`).forEach((p, j) => p.hidden = i !== j);
};
const pct = (w, l, t = 0) => (w + l + t ? ((w + t / 2) / (w + l + t)).toFixed(3).replace(/^0/, '') : '—');
const wk = (s, w) => `<a href="#/season/${s}">${s}</a> Wk ${w}`;

async function history() {
  const S = await load('stats.json'), R = S.records, ids = Object.keys(S.allTime);

  const wall = `<div class="card"><h2>Champions</h2><div class="wall">${L.seasons.filter(s => s.champ).reverse().map(s => `
    <div class="tile"><a class="yr" href="#/season/${s.s}">${s.s}</a>
      <img class="av big" src="${L.owners[s.champ].avatar || ''}" alt=""><div>🏆 ${own(s.champ, false)}</div>
      <div class="muted">${esc(L.owners[s.champ].teams[s.s] || '')}</div>
      <div class="muted">2nd: ${own(s.runner, false)}<br>Last: ${own(s.last, false)}</div></div>`).join('')}</div></div>`;

  const A = S.allTime, byPct = ids.sort((a, b) => pct(A[b].reg.w, A[b].reg.l, A[b].reg.t) - pct(A[a].reg.w, A[a].reg.l, A[a].reg.t) || A[b].reg.pf - A[a].reg.pf);
  const standings = `<div class="card"><h2>All-Time Standings</h2>${tabs('ats', {
    'Regular season': `<div class="scroll"><table><tr><th>Owner</th><th class="n">Yrs</th><th class="n">W-L-T</th><th class="n">Pct</th><th class="n">PF</th><th class="n">PA</th></tr>
      ${byPct.map(o => { const r = A[o].reg; return `<tr><td>${own(o)}</td><td class="n">${A[o].seasons.length}</td><td class="n">${rec(r.w, r.l, r.t) }</td><td class="n">${pct(r.w, r.l, r.t)}</td><td class="n">${num(r.pf)}</td><td class="n">${num(r.pa)}</td></tr>`; }).join('')}</table></div>`,
    'Playoffs': `<div class="scroll"><table><tr><th>Owner</th><th class="n">Titles</th><th class="n">2nd</th><th class="n">Apps</th><th class="n">W-L</th><th class="n">PF</th><th class="n">Last</th></tr>
      ${[...ids].sort((a, b) => A[b].titles.length - A[a].titles.length || A[b].po.w - A[a].po.w).map(o => { const r = A[o]; return `<tr><td>${own(o)}</td><td class="n">${r.titles.length}</td><td class="n">${r.runnerUps.length}</td><td class="n">${r.playoffs.length}</td><td class="n">${rec(r.po.w, r.po.l)}</td><td class="n">${num(r.po.pf)}</td><td class="n">${r.lasts.length}</td></tr>`; }).join('')}</table></div>`,
    'All postseason': `<div class="scroll"><table><tr><th>Owner</th><th class="n">W-L</th><th class="n">Pct</th><th class="n">PF</th><th class="n">PA</th></tr>
      ${[...ids].sort((a, b) => pct(post(A[b]).w, post(A[b]).l) - pct(post(A[a]).w, post(A[a]).l) || post(A[b]).w - post(A[a]).w).map(o => { const r = post(A[o]); return `<tr><td>${own(o)}</td><td class="n">${rec(r.w, r.l)}</td><td class="n">${pct(r.w, r.l)}</td><td class="n">${num(r.pf)}</td><td class="n">${num(r.pa)}</td></tr>`; }).join('')}</table></div>`,
    'Loser bracket': `<div class="scroll"><table><tr><th>Owner</th><th class="n">W-L</th><th class="n">Pct</th><th class="n">PF</th><th class="n">PA</th></tr>
      ${[...ids].sort((a, b) => A[b].cons.w - A[a].cons.w || A[a].cons.l - A[b].cons.l).map(o => { const r = A[o].cons; return `<tr><td>${own(o)}</td><td class="n">${rec(r.w, r.l)}</td><td class="n">${pct(r.w, r.l)}</td><td class="n">${num(r.pf)}</td><td class="n">${num(r.pa)}</td></tr>`; }).join('')}</table></div>`,
  })}<div class="muted">Playoffs = winners bracket. Loser bracket = consolation games. All postseason = every game after the regular season, either bracket.</div></div>`;

  const lk = o => A[o].reg.hw - A[o].reg.xw;
  const luckT = list => `<table><tr><th>Owner</th><th>Year</th><th class="n">Wins</th><th class="n">All-play</th><th class="n">Expected W</th><th class="n">Luck</th></tr>${list.map(x => `<tr><td>${own(x.o)}</td><td><a href="#/season/${x.s}">${x.s}</a></td><td class="n">${x.hw}</td><td class="n">${rec(x.apw, x.apl, x.apt)}</td><td class="n">${x.xw.toFixed(1)}</td><td class="n ${x.luck > 0 ? 'up' : 'down'}"><b>${sgn(x.luck)}</b></td></tr>`).join('')}</table>`;
  const luck = `<div class="card"><h2>Luck Index</h2>${tabs('lk', {
    'All-time': `<div class="scroll"><table><tr><th>Owner</th><th class="n">H2H W-L</th><th class="n">All-play</th><th class="n">Expected W</th><th class="n">Luck</th></tr>
      ${[...ids].sort((a, b) => lk(b) - lk(a)).map(o => { const r = A[o].reg; return `<tr><td>${own(o)}</td><td class="n">${rec(r.hw, r.w + r.l + r.t - r.hw)}</td><td class="n">${rec(r.apw, r.apl, r.apt)}</td><td class="n">${r.xw.toFixed(1)}</td><td class="n ${lk(o) > 0 ? 'up' : 'down'}"><b>${sgn(lk(o))}</b></td></tr>`; }).join('')}</table></div>`,
    'Luckiest seasons': `<div class="scroll">${luckT(R.luck.lucky)}</div>`,
    'Unluckiest seasons': `<div class="scroll">${luckT(R.luck.unlucky)}</div>`,
  })}<div class="muted">All-play = your record if you played every team every week. Expected W = all-play win rate × games. Luck = actual head-to-head wins − expected wins. Regular season only.</div></div>`;

  const grid = type => `<div class="scroll"><table class="h2h"><tr><th></th>${byPct.map(o => `<th title="${esc(L.owners[o].name)}"><a href="#/owner/${o}"><img class="av" src="${L.owners[o].avatar || ''}" alt="${esc(L.owners[o].name)}"></a></th>`).join('')}</tr>
    ${byPct.map(a => `<tr><th>${own(a, false)}</th>${byPct.map(b => {
      if (a === b) return '<td class="x"></td>';
      const r = S.h2h[a]?.[b]?.[type] || [0, 0, 0], [w, l, t = 0] = r;
      return `<td class="${w > l ? 'up' : w < l ? 'down' : ''}">${w + l + t ? rec(w, l, t) : '–'}</td>`;
    }).join('')}</tr>`).join('')}</table></div>`;
  const h2h = `<div class="card"><h2>Head to Head</h2>${tabs('h2h', { 'Regular season': grid('reg'), 'Playoffs': grid('po') })}<div class="muted">Row owner's record against column owner.</div></div>`;

  const scoreT = list => `<table><tr><th>#</th><th>Team</th><th class="n">Pts</th><th>Opp</th><th>When</th></tr>${list.map((x, i) => `<tr><td>${i + 1}</td><td>${own(x.o)}</td><td class="n"><b>${num(x.p)}</b></td><td>${own(x.opp, false)} ${num(x.op)}</td><td>${wk(x.s, x.w)}</td></tr>`).join('')}</table>`;
  const marginT = list => `<table><tr><th>#</th><th>Winner</th><th class="n">Margin</th><th>Loser</th><th>When</th></tr>${list.map((x, i) => `<tr><td>${i + 1}</td><td>${own(x.win)} ${num(x.wp)}</td><td class="n"><b>${num(x.m)}</b></td><td>${own(x.lose, false)} ${num(x.lp)}</td><td>${wk(x.s, x.w)}</td></tr>`).join('')}</table>`;
  const book = type => ['high', 'low', 'blowouts', 'narrow'].map(k => `<h3>${{ high: 'Highest scores', low: 'Lowest scores', blowouts: 'Biggest blowouts', narrow: 'Narrowest wins' }[k]}</h3>
    <div class="scroll">${R[type][k].length ? (k === 'high' || k === 'low' ? scoreT : marginT)(R[type][k]) : '<p class="muted">None yet.</p>'}</div>`).join('');
  const streakT = list => `<table><tr><th>Owner</th><th class="n">Games</th><th>From</th><th>To</th></tr>${list.map(x => `<tr><td>${own(x.o)}</td><td class="n"><b>${x.n}</b>${x.active ? ' <span class="muted">active</span>' : ''}</td><td>${wk(...x.from)}</td><td>${wk(...x.to)}</td></tr>`).join('')}</table>`;
  const seasonT = list => `<table><tr><th>Owner</th><th>Year</th><th class="n">W-L</th><th class="n">PF</th><th class="n">Finish</th></tr>${list.map(x => `<tr><td>${own(x.o)}</td><td><a href="#/season/${x.s}">${x.s}</a></td><td class="n">${rec(x.w, x.l, x.t)}</td><td class="n">${num(x.pf)}</td><td class="n">${x.place ?? ''}</td></tr>`).join('')}</table>`;
  const records = `<div class="card"><h2>Record Book</h2>${tabs('rb', {
    'Regular season': book('reg'),
    'Playoffs': book('po'),
    'Streaks & seasons': `<h3>Longest win streaks</h3><div class="scroll">${streakT(R.streaks.win)}</div><h3>Longest losing streaks</h3><div class="scroll">${streakT(R.streaks.lose)}</div>
      <h3>Best seasons</h3><div class="scroll">${seasonT(R.bestSeasons)}</div><h3>Worst seasons</h3><div class="scroll">${seasonT(R.worstSeasons)}</div>
      <p class="muted">Streaks are regular season only and carry over between seasons. Seasons ranked by regular-season win %, then points.</p>`,
  })}</div>`;

  return `<h1>League History</h1>${wall}${standings}${luck}${h2h}${records}`;
}

async function seasons() {
  return `<h1>Seasons</h1><div class="card"><div class="wall">${[...L.seasons].reverse().map(s => `
    <a class="tile" href="#/season/${s.s}"><span class="yr">${s.s}</span>
    ${s.champ ? `<img class="av big" src="${L.owners[s.champ].avatar || ''}" alt=""><span>🏆 ${esc(L.owners[s.champ].name)}</span>` : '<span class="muted">In progress</span>'}</a>`).join('')}</div></div>`;
}

async function season(year) {
  const D = await load(`seasons/${year}.json`), set = D.settings, team = o => esc(L.owners[o]?.teams[year] || '');
  const nav = `<div class="tabs">${L.seasons.map(s => `<a href="#/season/${s.s}"><button class="${s.s == year ? 'on' : ''}">${s.s}</button></a>`).join('')}</div>`;
  const done = D.status === 'complete', rows = done ? [...D.standings].sort((a, b) => a.place - b.place) : D.standings;

  const standings = `<div class="card"><h2>${done ? 'Final Standings' : `Standings · through Week ${set.lastWeek}`}</h2><div class="scroll"><table>
    <tr><th>${done ? 'Finish' : '#'}</th><th>Team</th><th class="n">W-L</th><th class="n">PF</th><th class="n">PA</th><th class="n">Luck</th>${done ? '<th class="n">Seed</th>' : ''}</tr>
    ${rows.map(t => `<tr><td>${done ? (t.place === 1 ? '🏆' : t.place) : t.rank}</td><td>${own(t.o)}<div class="muted">${team(t.o)}</div></td>
      <td class="n">${rec(t.w, t.l, t.t)}</td><td class="n">${num(t.pf)}</td><td class="n">${num(t.pa)}</td><td class="n ${t.luck > 0 ? 'up' : 'down'}">${sgn(t.luck)}</td>${done ? `<td class="n">${t.rank}</td>` : ''}</tr>`).join('')}
    </table></div><div class="muted">W-L, PF and PA are regular season only. Luck = head-to-head wins − expected wins from the all-play record.${set.median ? ' Includes a weekly game against the league median.' : ''}</div></div>`;

  const roundName = (r, isWin) => r === set.rounds ? (isWin ? 'Finals' : 'Final round') : r === set.rounds - 1 ? (isWin ? 'Semifinals' : 'Consolation round ' + r) : 'Round ' + r;
  const matchName = m => m.p === 1 ? 'Championship' : m.p ? `${m.p}${['', 'st', 'nd', 'rd'][m.p] || 'th'} place game` : '';
  const bracket = (list, isWin) => !list.length ? '<p class="muted">Bracket not set yet.</p>' : `<div class="bracket">${[...new Set(list.map(m => m.r))].sort().map(r => `
    <div class="round"><h3>${roundName(r, isWin)} <span class="muted">Wk ${list.find(m => m.r === r).weeks.join('–')}</span></h3>
    ${list.filter(m => m.r === r).sort((a, b) => (a.p || 99) - (b.p || 99)).map(m => `<div class="match">${isWin && matchName(m) ? `<div class="muted">${matchName(m)}</div>` : ''}
      ${[['a', 'ap'], ['b', 'bp']].map(([k, pk]) => `<div class="slot ${m.w && m.w === m[k] ? 'won' : ''}"><span>${m[k] ? own(m[k]) : '<span class="muted">TBD</span>'}</span><span>${m[pk] != null ? num(m[pk]) : ''}</span></div>`).join('')}
    </div>`).join('')}</div>`).join('')}</div>`;
  const playoffs = `<div class="card"><h2>Playoffs</h2>${tabs('br', { 'Winners bracket': bracket(D.winners, true), 'Consolation': bracket(D.losers, false) })}
    <div class="muted">Playoffs start Week ${set.pws}, top ${set.playoffTeams} teams.</div></div>`;

  const board = dr => {
    const teams = set.teams, byRound = {};
    dr.picks.forEach(p => (byRound[p.r] ??= []).push(p));
    return `<div class="scroll"><table class="board"><tr><th>Rd</th>${Array.from({ length: teams }, (_, i) => `<th>${i + 1}</th>`).join('')}</tr>
      ${Object.entries(byRound).map(([r, ps]) => `<tr><th>${r}</th>${ps.sort((a, b) => a.n - b.n).map(p => {
        const pl = P[p.pid]; return `<td class="pk ${pl ? 'p-' + esc(pl.p) : ''}"><div class="muted">${p.l}</div>${pl ? `<a href="#/player/${p.pid}"><b>${esc(pl.n)}</b></a> <span class="pos">${esc(pl.p)}</span>` : '—'}
        <div class="muted">${esc(L.owners[p.o]?.name)}${p.from && p.from !== p.o ? ` <span title="original owner">via ${esc(L.owners[p.from]?.name)}</span>` : ''}</div></td>`;
      }).join('')}</tr>`).join('')}</table></div>`;
  };
  const drafts = D.drafts.length ? `<div class="card"><h2>Draft Board</h2>${D.drafts.length > 1
    ? tabs('dr', Object.fromEntries(D.drafts.map(d => [d.startup ? 'Startup draft' : `${d.season} Rookie draft`, board(d)])))
    : `<h3>${D.drafts[0].startup ? 'Startup draft' : `${D.drafts[0].season} Rookie draft`}</h3>${board(D.drafts[0])}`}</div>` : '';

  return `<h1>${year} Season</h1>${nav}${standings}${playoffs}${drafts}`;
}

async function owners() {
  const S = await load('stats.json'), A = S.allTime;
  const ids = Object.keys(A).sort((a, b) => A[b].titles.length - A[a].titles.length || pct(A[b].reg.w, A[b].reg.l, A[b].reg.t) - pct(A[a].reg.w, A[a].reg.l, A[a].reg.t));
  return `<h1>Owners</h1><div class="card"><div class="wall">${ids.map(o => { const a = A[o], x = L.owners[o]; return `
    <a class="tile" href="#/owner/${o}"><img class="av big" src="${x.avatar || ''}" alt=""><b>${esc(x.name)}</b>
    <span class="muted">${esc(x.teams[L.current] || '')}</span><span>${'🏆'.repeat(a.titles.length) || '&nbsp;'}</span>
    <span class="muted">${rec(a.reg.w, a.reg.l, a.reg.t)} · ${a.playoffs.length} playoff apps</span></a>`; }).join('')}</div></div>`;
}

async function owner(o) {
  const x = L.owners[o]; if (!x) return '<div class="card">Owner not found.</div>';
  const S = await load('stats.json'), a = S.allTime[o], st = S.owners[o];
  const years = Object.keys(x.rosters).sort().reverse();
  const SD = Object.fromEntries(await Promise.all(years.map(async y => [y, await load(`seasons/${y}.json`)])));
  const box = (label, big, sub = '') => `<div><span class="muted">${label}</span><b>${big}</b>${sub}</div>`;
  const ord = n => n ? n + (['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || 'th') : '';

  const head = `<div class="card champ"><img class="av big" src="${x.avatar || ''}" alt="">
    <div><div class="name">${esc(x.name)}</div><div class="muted">${esc(x.teams[years[0]] || '')} · ${a.seasons.length} seasons</div>
    <div>${a.titles.map(s => `🏆 ${s}`).join(' ')}</div></div></div>`;

  const b = st.best;
  const summary = `<div class="card"><div class="rec">
    ${box('Titles', a.titles.length, a.titles.join(', '))}
    ${box('Regular season', rec(a.reg.w, a.reg.l, a.reg.t), `${pct(a.reg.w, a.reg.l, a.reg.t)} · ${num(a.reg.pf)} pts`)}
    ${box('Playoffs', rec(a.po.w, a.po.l), `${a.playoffs.length} appearances · ${num(a.po.pf)} pts`)}
    ${box('Loser bracket', rec(a.cons.w, a.cons.l), `${num(a.cons.pf)} pts`)}
    ${box('All postseason', rec(post(a).w, post(a).l), 'both brackets')}
    ${box('Luck', sgn(a.reg.hw - a.reg.xw), `wins vs. expected · all-play ${rec(a.reg.apw, a.reg.apl, a.reg.apt)}`)}
    ${box('Total points', num(a.reg.pf + a.po.pf), 'regular season + playoffs')}
    ${b ? box('Best season', b.s, `${ord(b.place)} place · ${rec(b.w, b.l, b.t)}`) : ''}
    ${box('Trades', st.trades, st.topPartner ? `most with ${own(st.topPartner.o, false)} (${st.topPartner.n})` : '')}
    ${box('Waiver / FA adds', `${st.waiver} / ${st.fa}`)}
    ${st.pickup ? box('Best pickup', ply(st.pickup.pid), `${num(st.pickup.pts)} starter pts · ${st.pickup.s}`) : ''}
    ${box('Trade record', `<a href="#/trades/${o}/won">${st.tradeRec[0]}</a>-<a href="#/trades/${o}/lost">${st.tradeRec[1]}</a>`, `trades won-lost · <a href="#/trades/${o}/early">${st.tradesPending} too early to tell</a> · <a href="#/trades/${o}">all</a>`)}
    </div></div>`;

  const bySeason = `<div class="card"><h2>Season by Season</h2><div class="scroll"><table>
    <tr><th>Year</th><th>Team</th><th class="n">W-L</th><th class="n">PF</th><th class="n">Seed</th><th class="n">Finish</th><th class="n">Luck</th><th class="n">Players started</th></tr>
    ${years.map(y => { const t = SD[y].standings.find(t => t.o === o); return t ? `<tr><td><a href="#/season/${y}">${y}</a></td><td>${esc(x.teams[y] || '')}</td>
      <td class="n">${rec(t.w, t.l, t.t)}</td><td class="n">${num(t.pf)}</td><td class="n">${t.rank}</td><td class="n">${t.place === 1 ? '🏆' : t.place ? ord(t.place) : '—'}</td><td class="n">${sgn(t.luck)}</td><td class="n">${st.starters[y] || 0}</td></tr>` : ''; }).join('')}
    </table></div><div class="muted">Players started = different players in the starting lineup that season.</div></div>`;

  const others = Object.keys(S.allTime).filter(p => p !== o);
  const vs = `<div class="card"><h2>Against Each Owner</h2><div class="scroll"><table>
    <tr><th>Opponent</th><th class="n">Regular season</th><th class="n">Playoffs</th><th class="n">Trades</th></tr>
    ${others.map(p => { const h = S.h2h[o]?.[p] || { reg: [0, 0, 0], po: [0, 0] }; return `<tr><td>${own(p)}</td>
      <td class="n">${rec(...h.reg)}</td><td class="n">${h.po[0] + h.po[1] ? rec(...h.po) : '–'}</td><td class="n">${st.partners[p] || 0}</td></tr>`; }).join('')}
    </table></div></div>`;

  const top5 = `<div class="card"><h2>Top Scorers for This Owner</h2><ol class="list">${st.top5.map(([pid, v]) => `<li>${ply(pid)} <span class="muted">· ${num(v)} starter pts</span></li>`).join('')}</ol></div>`;

  const draft = `<div class="card"><h2>Draft History</h2>${st.draft.filter(d => !d.startup).length ? `<div class="scroll"><table><tr><th>Year</th><th>Pick</th><th>Player</th></tr>
    ${st.draft.filter(d => !d.startup).sort((a, b) => b.s - a.s || a.l.localeCompare(b.l, undefined, { numeric: true })).map(d => `<tr><td><a href="#/season/${d.s}">${d.s}</a></td><td>${d.l}</td><td>${ply(d.pid)}</td></tr>`).join('')}
    </table></div>` : '<p class="muted">No rookie picks made.</p>'}<div class="muted">Rookie drafts only.</div></div>`;

  return `${head}${summary}<div class="grid two"><div>${top5}${vs}</div><div>${draft}</div></div>${bySeason}`;
}

const totPts = p => Object.values(p.pts).reduce((a, v) => a + v[0] + v[1], 0);
window.searchPlayers = q => {
  q = q.trim().toLowerCase();
  const hits = q.length < 2 ? [] : Object.entries(P).filter(([, p]) => p.n.toLowerCase().includes(q)).sort((a, b) => totPts(b[1]) - totPts(a[1])).slice(0, 30);
  document.getElementById('hits').innerHTML = q.length < 2 ? '' : hits.length
    ? `<ul class="list">${hits.map(([id, p]) => `<li>${ply(id)} <span class="muted">${esc(p.t || 'FA')} · ${num(totPts(p))} starter pts · ${p.owners.length} team${p.owners.length === 1 ? '' : 's'}</span></li>`).join('')}</ul>`
    : '<p class="muted">No player found. Only players who were on a roster in this league are listed.</p>';
};

async function players() {
  const S = await load('stats.json'), Ld = S.leaders;
  const board = (title, list, unit, note = '') => `<div class="card"><h2>${title}</h2><ol class="list">${list.slice(0, 10).map(([id, v]) =>
    `<li>${ply(id)} <span class="muted">· ${unit === 'pts' ? num(v) + ' pts' : v + ' ' + unit}</span></li>`).join('') || '<li class="muted">None yet.</li>'}</ol>${note ? `<div class="muted">${note}</div>` : ''}</div>`;
  return `<h1>Players</h1><div class="card"><input class="search" type="search" placeholder="Search any player ever rostered…" oninput="searchPlayers(this.value)" autofocus><div id="hits"></div></div>
    <div class="grid two">
      ${board('Most Championships', Ld.titles, 'titles', "On the champion's roster in the final week.")}
      ${board('Most Points as a Starter', Ld.points, 'pts', 'Regular season + playoffs, in this league only.')}
      ${board('Most Times Traded', Ld.traded, 'trades')}
      ${board('Most Teams', Ld.teams, 'teams', 'Different owners who rostered him.')}
    </div>
    <div class="card"><h2>Best Free-Agent Pickups</h2><div class="scroll"><table><tr><th>#</th><th>Player</th><th>Picked up by</th><th>When</th><th class="n">Starter pts</th></tr>
      ${S.pickups.slice(0, 15).map((a, i) => `<tr><td>${i + 1}</td><td>${ply(a.pid)}</td><td>${own(a.o)}</td><td>${date(a.d)} <span class="muted">${a.kind === 'waiver' ? `waivers${a.bid ? ` $${a.bid}` : ''}` : 'free agent'}</span></td><td class="n"><b>${num(a.pts)}</b></td></tr>`).join('')}
    </table></div><div class="muted">Starter points (regular season + playoffs) for the owner who picked him up, until he was dropped or traded.</div></div>`;
}

async function player(pid) {
  const p = P[pid]; if (!p) return '<div class="card">Player not found.</div>';
  const head = `<div class="card champ"><div><div class="label">${esc(p.p)}${p.t ? ' · ' + esc(p.t) : ' · Free agent'}${p.a ? ' · Age ' + p.a : ''}</div>
    <div class="name">${esc(p.n)}</div><div>${p.titles.map(s => `🏆 ${s}`).join(' ') || '<span class="muted">No titles in this league</span>'}</div></div></div>`;

  const rows = Object.entries(p.pts).sort((a, b) => b[1][0] + b[1][1] - a[1][0] - a[1][1]);
  const pts = `<div class="card"><h2>Starter Points by Team</h2>${rows.length ? `<table><tr><th>Owner</th><th class="n">Regular season</th><th class="n">Playoffs</th><th class="n">Total</th></tr>
    ${rows.map(([o, v]) => `<tr><td>${own(o)}</td><td class="n">${num(v[0])}</td><td class="n">${num(v[1])}</td><td class="n"><b>${num(v[0] + v[1])}</b></td></tr>`).join('')}
    </table>` : '<p class="muted">Never started in this league.</p>'}<div class="muted">Points only count weeks he was in the starting lineup.</div></div>`;

  const kind = { waiver: 'on waivers', free_agent: 'as a free agent', commish: 'by the commissioner', trade: 'to make room in a trade' };
  const line = ([d, t, o, x, y]) => {
    if (t === 'draft') return ['📋', `Drafted by ${own(o)} · ${esc(x)}`];
    if (t === 'trade') return ['🔁', `Traded to ${own(o)}${x ? ` from ${own(x, false)}` : ''} · <a href="#/trade/${y}">see trade</a>`];
    if (t === 'add') return ['➕', `Added by ${own(o)} ${kind[x] || ''}${y ? ` ($${y} bid)` : ''}`];
    return ['➖', `Dropped by ${own(o)}${x === 'commish' || x === 'trade' ? ' ' + kind[x] : ''}`];
  };
  const tl = `<div class="card"><h2>Journey</h2>${p.ev.length ? `<ul class="list tl">${p.ev.map(e => { const [i, h] = line(e); return `<li><span class="ic">${i}</span><div><div class="muted">${date(e[0])}</div>${h}</div></li>`; }).join('')}</ul>`
    : '<p class="muted">No drafts, trades or moves recorded.</p>'}</div>`;

  const facts = `<div class="card"><div class="rec">
    <div><span class="muted">Teams</span><b>${p.owners.length}</b></div><div><span class="muted">Times traded</span><b>${p.traded}</b></div>
    <div><span class="muted">Starter points</span><b>${num(totPts(p))}</b></div><div><span class="muted">Titles</span><b>${p.titles.length}</b></div></div></div>`;
  return head + facts + `<div class="grid two"><div>${pts}</div><div>${tl}</div></div>`;
}

window.filterTrades = async () => {
  const T = await load('trades.json'), [o, s, r] = ['fo', 'fs', 'fr'].map(id => document.getElementById(id).value);
  // result is from the chosen owner's side; with no owner, won/lost both mean "has a winner"
  const res = t => t.pending ? 'early' : !t.win ? 'none' : !o ? 'decided' : t.win === o ? 'won' : 'lost';
  const list = T.filter(t => (!o || t.owners.includes(o)) && (!s || t.s == s) && (!r || res(t) === r || (res(t) === 'decided' && (r === 'won' || r === 'lost'))));
  document.getElementById('tlist').innerHTML = `<p class="muted">${list.length} trade${list.length === 1 ? '' : 's'}</p>` + (list.map(tradeCard).join('') || '');
};

async function trades(fo = '', fr = '') {
  const S = await load('stats.json');
  const sel = (id, label, opts) => `<select id="${id}" onchange="filterTrades()"><option value="">${label}</option>${opts}</select>`;
  const opt = (v, label, cur) => `<option value="${v}"${v === cur ? ' selected' : ''}>${label}</option>`;
  setTimeout(filterTrades);
  return `<h1>Trades</h1><div class="card filters">
    ${sel('fo', 'All owners', Object.entries(L.owners).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([o, x]) => opt(o, esc(x.name), fo)).join(''))}
    ${sel('fs', 'All seasons', [...L.seasons].reverse().map(s => `<option>${s.s}</option>`).join(''))}
    ${sel('fr', 'All results', [['won', '✓ Won'], ['lost', '✗ Lost'], ['early', '⏳ Too early to tell'], ['none', 'No decision']].map(([v, l]) => opt(v, l, fr)).join(''))}
    <p class="muted">⏳ Too early to tell = a pick in the trade hasn't been drafted yet, or fewer than ${S.decideWeeks} regular-season weeks have been played since; it leans toward whoever got more KTC value. After that, ✓ marks the winner by a score out of 100: KTC value 50%, points above replacement 35%, total pts 15%, each side getting its share of each. Starter pts = points the incoming players (including players drafted with incoming picks) scored in that team's starting lineup since the trade. Vs. replacement = those starter points minus what a waiver-level player at the same position averaged that season, so a disappointing starter can come out negative. Total pts = all their points since, bench included. ${L.ktc.on ? `KTC value = today's KeepTradeCut ${esc(L.ktc.format)} value of what came in${L.ktc.asOf ? ` (as of ${date(L.ktc.asOf)})` : ''}; unused picks count as that year's mid pick.` : `KTC values not loaded yet (league format: ${esc(L.ktc.format)}).`}</p></div>
    <div class="card"><h2>Trade Records</h2><div class="scroll"><table><tr><th>Owner</th><th class="n">Trades</th><th class="n">Won-Lost</th><th class="n">Win %</th><th class="n">Too early</th></tr>
      ${Object.keys(S.owners).filter(o => S.owners[o].trades).sort((a, b) => pct(...S.owners[b].tradeRec) - pct(...S.owners[a].tradeRec) || S.owners[b].tradeRec[0] - S.owners[a].tradeRec[0]).map(o => { const r = S.owners[o].tradeRec; return `<tr><td>${own(o)}</td><td class="n">${S.owners[o].trades}</td><td class="n"><a href="#/trades/${o}/won">${r[0]}</a>-<a href="#/trades/${o}/lost">${r[1]}</a></td><td class="n">${pct(...r)}</td><td class="n"><a href="#/trades/${o}/early">${S.owners[o].tradesPending}</a></td></tr>`; }).join('')}
    </table></div><div class="muted">Trades where nobody has scored yet count for neither side.</div></div>
    <div class="card" id="tlist"></div>`;
}

async function trade(id) {
  const t = (await load('trades.json')).find(t => t.id === id);
  return t ? `<h1>Trade</h1><div class="card">${tradeCard(t)}</div><a class="more" href="#/trades">← All trades</a>` : '<div class="card">Trade not found.</div>';
}

const soon = name => async () => `<div class="card"><h1>${name}</h1><p class="muted">Coming soon.</p></div>`;
const routes = { '': home, history, seasons, season, owners, owner, players, player, trades, trade };

// ---------- router ----------
async function render() {
  const [page = '', ...args] = location.hash.replace(/^#\/?/, '').split('/');
  const section = ['season', 'owner', 'player', 'trade'].includes(page) ? page + 's' : page;
  document.querySelectorAll('nav a').forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#/' + section));
  try {
    [L, P] = await Promise.all([load('league.json'), load('players.json')]);
    document.getElementById('brand').textContent = L.name || 'League';
    document.title = L.name || 'League History';
    document.getElementById('foot').textContent = 'Data from Sleeper · updated ' + new Date(L.updated).toLocaleString();
    $app.innerHTML = await (routes[page] || routes[''])(...args);
    window.scrollTo(0, 0);
  } catch (e) { $app.innerHTML = `<div class="card">Something went wrong loading data. <span class="muted">${esc(e.message)}</span></div>`; console.error(e); }
}
addEventListener('hashchange', render);
render();
