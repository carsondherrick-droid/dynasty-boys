#!/usr/bin/env node
// Pulls league history from the Sleeper API and writes compact JSON to site/data/.
// Run: node scripts/build.js   (no dependencies; needs Node 18+)
const fs = require('fs'), path = require('path');

const ROOT = path.join(__dirname, '..');
const LEAGUE_ID = process.env.LEAGUE_ID || '1331120780389384192';
const API = 'https://api.sleeper.app/v1';
const CACHE = path.join(ROOT, 'cache'), RAW = path.join(CACHE, 'raw'), OUT = path.join(ROOT, 'site', 'data');
const HOUR = 36e5;

const sleep = ms => new Promise(r => setTimeout(r, ms));
const range = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
const r2 = x => Math.round((x || 0) * 100) / 100;
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJSON = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o)); };
const nyDate = ms => ms ? new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) : '';
// Approximate Sunday of an NFL week: week 1 Sunday = 6 days after Labor Day.
const weekDate = (s, w) => { const d = new Date(Date.UTC(s, 8, 1)); while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1); d.setUTCDate(d.getUTCDate() + 6 + 7 * (w - 1)); return d.toISOString().slice(0, 10); };

async function get(p) {
  for (let i = 0; i < 5; i++) {
    try { const r = await fetch(API + p); if (r.ok) return await r.json(); if (r.status === 404) return null; } catch {}
    await sleep(1000 * (i + 1));
  }
  throw new Error('Request failed: ' + p);
}

// ---------- fetching ----------
const pickM = m => ({ roster_id: m.roster_id, matchup_id: m.matchup_id, points: m.points, starters: m.starters, starters_points: m.starters_points, players: m.players, players_points: m.players_points });
const pickT = t => ({ transaction_id: t.transaction_id, type: t.type, status: t.status, created: t.created, status_updated: t.status_updated, leg: t.leg, roster_ids: t.roster_ids, adds: t.adds, drops: t.drops, draft_picks: t.draft_picks, waiver_budget: t.waiver_budget, settings: t.settings });

async function fetchSeason(id) {
  const league = await get(`/league/${id}`);
  const [users, rosters, winners, losers, tradedPicks, drafts] = await Promise.all(
    ['users', 'rosters', 'winners_bracket', 'losers_bracket', 'traded_picks', 'drafts'].map(x => get(`/league/${id}/${x}`)));
  const matchups = {};
  (await Promise.all(range(1, 18).map(w => get(`/league/${id}/matchups/${w}`))))
    .forEach((m, i) => { if (m && m.length) matchups[i + 1] = m.map(pickM); });
  const seen = new Set(), transactions = [];
  for (const leg of await Promise.all(range(0, 18).map(w => get(`/league/${id}/transactions/${w}`))))
    for (const t of leg || []) if (!seen.has(t.transaction_id)) { seen.add(t.transaction_id); transactions.push(pickT(t)); }
  for (const d of drafts || []) d.picks = (await get(`/draft/${d.draft_id}/picks`)) || [];
  return { league, users: users || [], rosters: rosters || [], winners: winners || [], losers: losers || [], tradedPicks: tradedPicks || [], drafts: drafts || [], matchups, transactions };
}

async function loadSeasons() {
  const out = []; let id = LEAGUE_ID;
  while (id && id !== '0') {
    const f = path.join(RAW, id + '.json'); let d = readJSON(f);
    if (d && d.league.status === 'complete') console.log('cached ', d.league.season);
    else { d = await fetchSeason(id); console.log('fetched', d.league.season); if (d.league.status === 'complete') writeJSON(f, d); }
    out.unshift(d); id = d.league.previous_league_id;
  }
  return out;
}

// players/nfl is ~5 MB: download at most once a day, keep [name, pos, team, age].
async function loadPlayers() {
  const f = path.join(CACHE, 'players.json'); let c = readJSON(f);
  if (!c || Date.now() - c.fetched > 23 * HOUR) {
    console.log('downloading players/nfl');
    const all = await get('/players/nfl'), p = {};
    for (const [id, x] of Object.entries(all))
      p[id] = [x.full_name || [x.first_name, x.last_name].filter(Boolean).join(' '), x.position || '', x.team || '', x.age || null];
    c = { fetched: Date.now(), players: p }; writeJSON(f, c);
  }
  return c.players;
}

const normName = n => String(n).toLowerCase().replace(/\b(jr|sr|ii|iii|iv|v)\b\.?/g, '').replace(/[^a-z]/g, '');
const ord = n => n + (['th', 'st', 'nd', 'rd'][n] || 'th');

function weeksForRound(set, r, rounds) {
  const pws = set.playoff_week_start, t = set.playoff_round_type || 0;
  if (t === 2) return [pws + 2 * (r - 1), pws + 2 * (r - 1) + 1];   // every round two weeks
  if (t === 1 && r === rounds) return [pws + r - 1, pws + r];        // two-week final
  return [pws + r - 1];
}

// ---------- build ----------
async function main() {
  fs.mkdirSync(RAW, { recursive: true });
  const [seasons, P] = await Promise.all([loadSeasons(), loadPlayers()]);
  // KeepTradeCut values come from ktc.json (typed in by hand). Format must match the league:
  // superflex if a SUPER_FLEX slot or 2+ QB slots; TE premium level from bonus_rec_te.
  const curL = seasons[seasons.length - 1].league, pos = curL.roster_positions || [];
  const sf = pos.includes('SUPER_FLEX') || pos.filter(p => p === 'QB').length > 1;
  const tep = { 0.5: 'TEP', 1: 'TEP+', 1.5: 'TEP++' }[curL.scoring_settings?.bonus_rec_te] || '';
  const ktcFmt = [sf ? 'Superflex' : '1QB', tep].filter(Boolean).join(' '), KTC = readJSON(path.join(ROOT, 'ktc.json'), {});
  const ktcOn = KTC.format === ktcFmt && Object.keys(KTC.values || {}).length > 0;
  if (!ktcOn) console.warn(KTC.format !== ktcFmt ? `ktc.json skipped: league format is "${ktcFmt}", file says "${KTC.format}"` : "ktc.json has no values yet");
  const ktcIdx = {}; if (ktcOn) for (const [n, v] of Object.entries(KTC.values)) ktcIdx[normName(n)] = v;
  const ktcPlayer = pid => P[pid] ? ktcIdx[normName(P[pid][0])] || 0 : 0;
  // shortcut: unused picks valued as "<year> Mid 1st" (or "<year> 1st"), even when the slot is known.
  const ktcPick = (s, r) => ktcIdx[normName(`${s} Mid ${ord(r)}`)] || ktcIdx[normName(`${s} ${ord(r)}`)] || 0;
  const OV = readJSON(path.join(ROOT, 'owners.json'), {});
  const canon = u => (OV.merge || {})[u] || u;

  const owners = {}, G = [], TW = [], ctx = [], pickIndex = {}, titles = {}, events = [];
  const pOwners = {}, evs = {}, allLog = {};
  const touch = (pid, o) => { if (pid && pid !== '0' && o) (pOwners[pid] ??= new Set()).add(o); };
  const ev = (pid, e) => (evs[pid] ??= []).push(e);
  const firstSeason = +seasons[0].league.season;

  for (const d of seasons) {
    const L = d.league, s = +L.season, set = L.settings || {}, pws = set.playoff_week_start || 99;
    const complete = L.status === 'complete', lastWk = complete ? 18 : (set.last_scored_leg || 0), N = d.rosters.length;
    const users = Object.fromEntries(d.users.map(u => [u.user_id, u]));

    // owners (Sleeper user_id, with owners.json overrides)
    const rid2o = {};
    for (const r of d.rosters) {
      const o = canon((OV.rosters || {})[`${s}:${r.roster_id}`] || r.owner_id || `orphan-${s}-${r.roster_id}`);
      rid2o[r.roster_id] = o;
      const u = users[r.owner_id] || {};
      const ow = owners[o] ??= { name: o, avatar: null, teams: {}, rosters: {}, co: {} };
      if (u.display_name) ow.name = u.display_name;
      if (u.avatar) ow.avatar = `https://sleepercdn.com/avatars/thumbs/${u.avatar}`;
      ow.teams[s] = u.metadata?.team_name || u.display_name || ow.name;
      ow.rosters[s] = r.roster_id;
      if (r.co_owners?.length) ow.co[s] = r.co_owners.map(c => users[c]?.display_name || c);
    }

    const wk = {};
    for (const [w, arr] of Object.entries(d.matchups)) if (+w <= lastWk) {
      wk[w] = {};
      for (const m of arr) { wk[w][m.roster_id] = m; for (const p of m.players || []) touch(p, rid2o[m.roster_id]); }
    }
    if (!complete) for (const r of d.rosters) for (const p of r.players || []) touch(p, rid2o[r.roster_id]);
    const ptsOf = (rid, ws) => r2(ws.reduce((a, w) => a + (wk[w]?.[rid]?.points || 0), 0));

    const sg = [];
    const push = (w, type, ra, rb, ap, bp, win, multi) => {
      const g = { s, w, type, a: rid2o[ra], b: rid2o[rb], ap: r2(ap), bp: r2(bp), win };
      if (multi) g.multi = true; sg.push(g); G.push(g);
    };
    // regular season games
    for (const w of Object.keys(wk).map(Number).filter(w => w < pws)) {
      const byM = {};
      for (const m of Object.values(wk[w])) if (m.matchup_id != null) (byM[m.matchup_id] ??= []).push(m);
      for (const [x, y] of Object.values(byM)) if (y) {
        const ap = r2(x.points), bp = r2(y.points);
        push(w, 'reg', x.roster_id, y.roster_id, ap, bp, ap > bp ? rid2o[x.roster_id] : ap < bp ? rid2o[y.roster_id] : null);
      }
    }
    // playoffs (winners bracket) and consolation (losers bracket)
    const rounds = Math.max(0, ...d.winners.map(m => m.r)), wkType = {};
    const doBracket = (arr, type) => arr.map(m => {
      const ws = weeksForRound(set, m.r, rounds), last = ws[ws.length - 1];
      const ra = typeof m.t1 === 'number' ? m.t1 : null, rb = typeof m.t2 === 'number' ? m.t2 : null;
      const out = { r: m.r, m: m.m, p: m.p || null, a: ra ? rid2o[ra] : null, b: rb ? rid2o[rb] : null, ap: null, bp: null, w: null, weeks: ws };
      for (const w of ws) for (const rid of [ra, rb]) if (rid) wkType[`${w}:${rid}`] = type;
      if (ra && rb && ws.every(w => wk[w]?.[ra] && wk[w]?.[rb])) {
        out.ap = ptsOf(ra, ws); out.bp = ptsOf(rb, ws);
        out.w = rid2o[type === 'po' && m.w ? m.w : (out.ap >= out.bp ? ra : rb)];
        push(last, type, ra, rb, out.ap, out.bp, out.w, ws.length > 1);
      }
      return out;
    });
    const winners = doBracket(d.winners, 'po'), losers = doBracket(d.losers, 'cons');

    // weekly lineups
    const weeks = {};
    for (const w of Object.keys(wk).map(Number)) {
      weeks[w] = { games: sg.filter(g => g.w === w).map(g => [g.a, g.ap, g.b, g.bp, g.type]), teams: {} };
      for (const [rid, m] of Object.entries(wk[w])) {
        const o = rid2o[rid], type = w < pws ? 'reg' : (wkType[`${w}:${rid}`] || 'none');
        const st = m.starters || [], sp = (m.starters_points || []).map(r2), ss = new Set(st);
        const b = r2((m.players || []).filter(p => !ss.has(p)).reduce((a, p) => a + (m.players_points?.[p] || 0), 0));
        weeks[w].teams[o] = { p: r2(m.points), type, s: st, sp, b };
        if (type === 'reg' || type === 'po') for (const pid of m.players || []) (allLog[pid] ??= []).push([s * 100 + w, o, m.players_points?.[pid] || 0]);
        TW.push({ s, w, o, type, st, sp });
      }
    }

    // regular-season standings (wins, then points for)
    const tbl = {};
    for (const r of d.rosters) tbl[r.roster_id] = { o: rid2o[r.roster_id], rid: r.roster_id, w: 0, l: 0, t: 0, pf: 0, pa: 0 };
    const byO = Object.fromEntries(Object.values(tbl).map(t => [t.o, t]));
    for (const g of sg) if (g.type === 'reg') {
      const A = byO[g.a], B = byO[g.b];
      A.pf += g.ap; A.pa += g.bp; B.pf += g.bp; B.pa += g.ap;
      if (g.ap > g.bp) { A.w++; B.l++; } else if (g.ap < g.bp) { B.w++; A.l++; } else { A.t++; B.t++; }
    }
    if (set.league_average_match === 1) for (const w of Object.keys(wk).map(Number).filter(w => w < pws)) {
      const ps = Object.entries(wk[w]).map(([rid, m]) => [rid, m.points || 0]), v = ps.map(x => x[1]).sort((a, b) => a - b);
      const med = (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2;
      for (const [rid, p] of ps) { const t = tbl[rid]; p > med ? t.w++ : p < med ? t.l++ : t.t++; }
    }
    // luck: head-to-head wins (no median game) minus expected wins from the all-play record (vs. every team, every week)
    for (const t of Object.values(tbl)) Object.assign(t, { hw: 0, apw: 0, apl: 0, apt: 0, xw: 0 });
    for (const g of sg) if (g.type === 'reg' && g.win) byO[g.win].hw++; else if (g.type === 'reg') { byO[g.a].hw += 0.5; byO[g.b].hw += 0.5; }
    for (const w of Object.keys(wk).map(Number).filter(w => w < pws)) {
      const ps = Object.entries(wk[w]).map(([rid, m]) => [rid, m.points || 0]);
      for (const [rid, p] of ps) { const t = tbl[rid]; if (!t) continue;
        for (const [r2id, q] of ps) if (r2id !== rid) p > q ? t.apw++ : p < q ? t.apl++ : t.apt++;
        t.xw += (ps.filter(x => x[1] < p).length + (ps.filter(x => x[1] === p).length - 1) / 2) / Math.max(1, ps.length - 1); }
    }
    for (const t of Object.values(tbl)) { t.xw = r2(t.xw); t.luck = r2(t.hw - t.xw); }
    console.assert(Math.abs(Object.values(tbl).reduce((a, t) => a + t.luck, 0)) < 0.05 * N, `luck should sum to ~0 in ${s}`);
    const pct = t => (t.w + t.t / 2) / Math.max(1, t.w + t.l + t.t);
    const standings = Object.values(tbl).map(t => ({ ...t, pf: r2(t.pf), pa: r2(t.pa) })).sort((a, b) => pct(b) - pct(a) || b.pf - a.pf);
    standings.forEach((t, i) => t.rank = i + 1);

    // final places: winners bracket p-values; last place = points-loser of the consolation
    // final between two teams that both lost their earlier consolation game.
    let champ = null, runner = null, lastPlace = null, finalWeek = null;
    if (complete) {
      const place = {};
      for (const m of winners) if (m.p && m.w) { place[m.w] = m.p; place[m.w === m.a ? m.b : m.a] = m.p + 1; }
      const lr = Math.max(0, ...losers.map(m => m.r));
      const lost = o => losers.some(m => m.r < lr && m.ap != null && ((m.a === o && m.ap < m.bp) || (m.b === o && m.bp < m.ap)));
      const fin = losers.filter(m => m.r === lr && m.ap != null), bottom = fin.find(m => lost(m.a) && lost(m.b));
      if (bottom) { const lo = bottom.ap < bottom.bp ? bottom.a : bottom.b; place[lo] = N; place[lo === bottom.a ? bottom.b : bottom.a] = N - 1; }
      const wonFin = o => fin.some(m => m !== bottom && m.w === o) ? 1 : 0;
      const used = new Set(Object.values(place)), free = range(1, N).filter(p => !used.has(p));
      standings.filter(t => !place[t.o]).sort((a, b) => wonFin(b.o) - wonFin(a.o) || a.rank - b.rank).forEach((t, i) => place[t.o] = free[i]);
      standings.forEach(t => t.place = place[t.o]);
      const by = n => standings.find(t => t.place === n)?.o || null;
      champ = by(1); runner = by(2); lastPlace = by(N);
      const final = winners.find(m => m.p === 1);
      if (final && champ) {
        finalWeek = final.weeks[final.weeks.length - 1];
        for (const pid of wk[finalWeek]?.[owners[champ].rosters[s]]?.players || []) (titles[pid] ??= []).push(s);
        events.push({ d: weekDate(s, finalWeek), t: 'title', s, o: champ });
      }
    }

    // drafts (startup = first season's big draft; otherwise rookie draft)
    const drafts = [];
    for (const dr of d.drafts) {
      if (!dr.picks?.length) continue;
      // draft list lacks slot_to_roster_id: derive it from draft_order (user -> slot) and rosters (user -> roster)
      const u2r = Object.fromEntries(d.rosters.filter(r => r.owner_id).map(r => [r.owner_id, r.roster_id]));
      const slot = dr.slot_to_roster_id || Object.fromEntries(Object.entries(dr.draft_order || {}).map(([u, sl]) => [sl, u2r[u]]));
      const teams = dr.settings?.teams || N;
      const startup = s === firstSeason && (dr.settings?.rounds || 0) >= 10;
      const picks = dr.picks.map(p => {
        const orig = slot[p.draft_slot], pir = p.pick_no - (p.round - 1) * teams;
        const x = { r: p.round, n: p.pick_no, l: `${p.round}.${String(pir).padStart(2, '0')}`, o: rid2o[p.roster_id], from: orig != null ? rid2o[orig] : null, pid: p.player_id };
        touch(p.player_id, x.o);
        ev(p.player_id, [dr.start_time, 'draft', x.o, (startup ? 'Startup ' : `${dr.season} Rookie `) + x.l]);
        if (!startup && orig != null) pickIndex[`${dr.season}:${p.round}:${orig}`] = { pid: p.player_id, o: x.o, l: x.l };
        return x;
      });
      drafts.push({ id: dr.draft_id, season: +dr.season, startup, type: dr.type, rounds: dr.settings?.rounds, start: dr.start_time, picks });
      events.push({ d: nyDate(dr.start_time), t: 'draft', s: +dr.season, startup });
    }

    const settings = { pws, playoffTeams: set.playoff_teams, rounds, roundType: set.playoff_round_type || 0, median: set.league_average_match === 1, lastWeek: lastWk, teams: N };
    writeJSON(path.join(OUT, 'seasons', `${s}.json`), { s, id: L.league_id, status: L.status, name: L.name, settings, scoring: L.scoring_settings, positions: L.roster_positions, standings, winners, losers, drafts, weeks });
    ctx.push({ s, d, rid2o, complete, champ, runner, last: lastPlace, finalWeek, standings, drafts, winners, settings, id: L.league_id, status: L.status });
  }

  // ---------- player starter points ----------
  const pts = {}, ptsLog = {}, startersBy = {};
  for (const t of TW) {
    if (t.type !== 'reg' && t.type !== 'po') continue;
    const k = t.type === 'reg' ? 0 : 1;
    t.st.forEach((pid, i) => {
      if (!pid || pid === '0') return;
      const p = t.sp[i] || 0;
      ((pts[pid] ??= {})[t.o] ??= [0, 0])[k] += p;
      (ptsLog[pid] ??= []).push([t.s * 100 + t.w, t.o, p]);
      ((startersBy[t.o] ??= {})[t.s] ??= new Set()).add(pid);
    });
  }

  // replacement level per season and position: average weekly score (weeks he scored) of the best rostered player
  // below starter level, where starter level = how many players at that position the league starts each week
  const repl = {};
  for (const c of ctx) {
    const tw = TW.filter(t => t.s === c.s && t.type === 'reg'), nW = new Set(tw.map(t => t.w)).size || 1, starts = {}, avg = {};
    for (const t of tw) for (const pid of t.st) { const pos = P[pid]?.[1]; if (pos) starts[pos] = (starts[pos] || 0) + 1; }
    for (const [pid, log] of Object.entries(allLog)) {
      const pos = P[pid]?.[1], xs = log.filter(x => Math.floor(x[0] / 100) === c.s && x[0] % 100 < c.settings.pws && x[2] > 0);
      if (pos && xs.length) (avg[pos] ??= []).push(xs.reduce((a, x) => a + x[2], 0) / xs.length);
    }
    repl[c.s] = Object.fromEntries(Object.entries(avg).map(([pos, v]) => { v.sort((a, b) => b - a); return [pos, r2(v[Math.min(Math.round((starts[pos] || 0) / nW), v.length - 1)])]; }));
  }
  const replOf = (pid, key) => repl[Math.floor(key / 100)]?.[P[pid]?.[1]] || 0;
  const regKeys = [...new Set(TW.filter(t => t.type === 'reg').map(t => t.s * 100 + t.w))];
  const lastDraft = Math.max(0, ...ctx.flatMap(c => c.drafts.filter(d => !d.startup).map(d => d.season)));
  const DECIDE_WEEKS = 13; // about one full regular season of games after the trade

  // ---------- transactions ----------
  const trades = [], moves = {}, tradedN = {}, outs = {}, faAdds = [];
  const out = (pid, o, key, ts) => o && (outs[pid] ??= []).push([key, ts, o]);
  const mv = o => moves[o] ??= { trades: 0, waiver: 0, fa: 0, partners: {} };
  const side = (sides, o) => sides[o] ??= { players: [], picks: [], faab: 0 };
  for (const c of ctx) {
    const { s, d, rid2o } = c, o = rid => rid2o[rid];
    const txs = d.transactions.filter(t => t.status === 'complete').sort((a, b) => (a.status_updated || a.created) - (b.status_updated || b.created));
    for (const t of txs) {
      // trades: Sleeper's app shows the proposal date (created), not the completion date
      const ts = t.type === 'trade' ? t.created : (t.status_updated || t.created), leg = t.leg || 0, adds = t.adds || {}, drops = t.drops || {};
      if (t.type === 'trade') {
        const parts = (t.roster_ids || []).map(o), sides = {};
        parts.forEach(p => side(sides, p));
        for (const [pid, rid] of Object.entries(adds)) {
          const to = o(rid), from = drops[pid] != null ? o(drops[pid]) : null;
          side(sides, to).players.push(pid); tradedN[pid] = (tradedN[pid] || 0) + 1; touch(pid, to);
          ev(pid, [ts, 'trade', to, from, t.transaction_id]); out(pid, from, s * 100 + leg, ts);
        }
        for (const [pid, rid] of Object.entries(drops)) if (adds[pid] == null) { ev(pid, [ts, 'drop', o(rid), 'trade']); out(pid, o(rid), s * 100 + leg, ts); }
        for (const dp of t.draft_picks || []) {
          const map = ctx.find(x => x.s === +dp.season)?.rid2o || rid2o, res = pickIndex[`${dp.season}:${dp.round}:${dp.roster_id}`];
          side(sides, o(dp.owner_id)).picks.push({ s: +dp.season, r: dp.round, orig: map[dp.roster_id], from: o(dp.previous_owner_id), ...(res ? { pid: res.pid, l: res.l, by: res.o } : {}) });
        }
        for (const b of t.waiver_budget || []) side(sides, o(b.receiver)).faab += b.amount;
        // what each side's incoming players (incl. players drafted with incoming picks) did for it since the trade week:
        // starter pts, starter pts above replacement (par), all pts incl. bench, and today's KTC value
        const key = s * 100 + leg, mine = (log, pid, to) => (log[pid] || []).filter(x => x[1] === to && x[0] >= key);
        for (const [to, sd] of Object.entries(sides)) {
          const ids = [...sd.players, ...sd.picks.map(p => p.pid).filter(Boolean)];
          sd.value = r2(ids.reduce((a, pid) => a + mine(ptsLog, pid, to).reduce((b, x) => b + x[2], 0), 0));
          sd.par = r2(ids.reduce((a, pid) => a + mine(ptsLog, pid, to).reduce((b, x) => b + x[2] - replOf(pid, x[0]), 0), 0));
          sd.total = r2(ids.reduce((a, pid) => a + mine(allLog, pid, to).reduce((b, x) => b + x[2], 0), 0));
          if (ktcOn) sd.ktc = ids.reduce((a, pid) => a + ktcPlayer(pid), 0) + sd.picks.filter(p => !p.pid).reduce((a, p) => a + ktcPick(p.s, p.r), 0);
        }
        // score: each side's share of each measure (shifted up when a measure is negative), weighted; empty measures drop out
        const W = ktcOn ? { ktc: 0.5, par: 0.35, total: 0.15 } : { par: 0.7, total: 0.3 }, SV = Object.values(sides);
        const lo = k => Math.min(0, ...SV.map(x => x[k] || 0)), sum = k => SV.reduce((a, x) => a + (x[k] || 0) - lo(k), 0);
        const used = Object.keys(W).filter(k => sum(k) > 0), wsum = used.reduce((a, k) => a + W[k], 0);
        for (const sd of SV) sd.score = wsum ? Math.round(100 * used.reduce((a, k) => a + W[k] * ((sd[k] || 0) - lo(k)) / sum(k), 0) / wsum) : null;
        const top1 = k => { const r = Object.entries(sides).sort((a, b) => (b[1][k] ?? 0) - (a[1][k] ?? 0)); return (r[0][1][k] ?? 0) > (r[1]?.[1][k] ?? 0) ? r[0][0] : null; };
        // too early: picks still undrafted, or less than about a season of games since the trade; lean = KTC
        const pending = Object.values(sides).some(x => x.picks.some(p => !p.pid && p.s > lastDraft)) || regKeys.filter(k => k >= key).length < DECIDE_WEEKS;
        trades.push({ id: t.transaction_id, s, w: leg, d: nyDate(ts), ts, owners: parts, sides, pending, win: pending || !wsum ? null : top1('score'), lean: pending && ktcOn ? top1('ktc') : null });
        events.push({ d: nyDate(ts), t: 'trade', s, id: t.transaction_id });
        for (const p of parts) { mv(p).trades++; for (const q of parts) if (q !== p) mv(p).partners[q] = (mv(p).partners[q] || 0) + 1; }
      } else {
        const who = o((t.roster_ids || [])[0]);
        if (who && t.type === 'waiver') mv(who).waiver++; else if (who && t.type === 'free_agent') mv(who).fa++;
        const kind = t.type === 'commissioner' ? 'commish' : t.type;
        for (const [pid, rid] of Object.entries(drops)) { ev(pid, [ts, 'drop', o(rid), kind]); out(pid, o(rid), s * 100 + leg, ts); }
        for (const [pid, rid] of Object.entries(adds)) { touch(pid, o(rid)); ev(pid, [ts, 'add', o(rid), kind, t.settings?.waiver_bid ?? null]);
          if (kind === 'waiver' || kind === 'free_agent') faAdds.push({ pid, o: o(rid), s, w: leg, k: s * 100 + leg, ts, d: nyDate(ts), kind, bid: t.settings?.waiver_bid ?? null }); }
      }
    }
  }
  trades.sort((a, b) => b.ts - a.ts);

  // free-agent / waiver pickups: starter points for the adding owner until he left that roster (drop or trade)
  for (const a of faAdds) {
    const end = Math.min(...(outs[a.pid] || []).filter(x => x[2] === a.o && x[1] > a.ts).map(x => x[0]), Infinity);
    a.pts = r2((ptsLog[a.pid] || []).filter(x => x[1] === a.o && x[0] >= a.k && x[0] < end).reduce((b, x) => b + x[2], 0));
  }
  const pickups = faAdds.filter(a => a.pts > 0).sort((a, b) => b.pts - a.pts).map(({ k, ts, ...a }) => a);

  // ---------- league-wide stats ----------
  const all = {}, h2h = {};
  const A = o => all[o] ??= { reg: { w: 0, l: 0, t: 0, pf: 0, pa: 0, hw: 0, xw: 0, apw: 0, apl: 0, apt: 0 }, po: { w: 0, l: 0, pf: 0, pa: 0 }, cons: { w: 0, l: 0, pf: 0, pa: 0 }, titles: [], runnerUps: [], lasts: [], playoffs: [], seasons: [] };
  const H = (a, b) => ((h2h[a] ??= {})[b] ??= { reg: [0, 0, 0], po: [0, 0] });
  for (const c of ctx) {
    for (const t of c.standings) { const x = A(t.o); x.seasons.push(c.s); for (const k of ['w', 'l', 't', 'pf', 'pa', 'hw', 'xw', 'apw', 'apl', 'apt']) x.reg[k] += t[k]; }
    if (c.champ) A(c.champ).titles.push(c.s);
    if (c.runner) A(c.runner).runnerUps.push(c.s);
    if (c.last) A(c.last).lasts.push(c.s);
    new Set(c.winners.flatMap(m => [m.a, m.b]).filter(Boolean)).forEach(o => A(o).playoffs.push(c.s));
  }
  const games = G.filter(g => g.type === 'reg' || g.type === 'po');
  for (const g of games) {
    if (g.type === 'po') {
      const a = A(g.a).po, b = A(g.b).po; a.pf += g.ap; a.pa += g.bp; b.pf += g.bp; b.pa += g.ap;
      const [w, l] = g.win === g.a ? [g.a, g.b] : [g.b, g.a]; A(w).po.w++; A(l).po.l++; H(w, l).po[0]++; H(l, w).po[1]++;
    } else if (g.win) { const l = g.win === g.a ? g.b : g.a; H(g.win, l).reg[0]++; H(l, g.win).reg[1]++; }
    else { H(g.a, g.b).reg[2]++; H(g.b, g.a).reg[2]++; }
  }
  for (const g of G.filter(g => g.type === 'cons')) {
    const a = A(g.a).cons, b = A(g.b).cons; a.pf += g.ap; a.pa += g.bp; b.pf += g.bp; b.pa += g.ap;
    A(g.win).cons.w++; A(g.win === g.a ? g.b : g.a).cons.l++;
  }
  for (const x of Object.values(all)) { for (const k of ['reg', 'po', 'cons']) { x[k].pf = r2(x[k].pf); x[k].pa = r2(x[k].pa); } x.reg.xw = r2(x.reg.xw); }

  const top = (arr, f, n = 10) => [...arr].sort(f).slice(0, n);
  const records = {};
  for (const type of ['reg', 'po']) {
    const gs = games.filter(g => g.type === type && !g.multi);
    const sc = gs.flatMap(g => [{ s: g.s, w: g.w, o: g.a, p: g.ap, opp: g.b, op: g.bp }, { s: g.s, w: g.w, o: g.b, p: g.bp, opp: g.a, op: g.ap }]);
    const mg = gs.filter(g => g.win).map(g => { const aw = g.win === g.a; return { s: g.s, w: g.w, win: g.win, wp: aw ? g.ap : g.bp, lose: aw ? g.b : g.a, lp: aw ? g.bp : g.ap, m: r2(Math.abs(g.ap - g.bp)) }; });
    records[type] = { high: top(sc, (a, b) => b.p - a.p), low: top(sc, (a, b) => a.p - b.p), blowouts: top(mg, (a, b) => b.m - a.m), narrow: top(mg.filter(x => x.m > 0), (a, b) => a.m - b.m) };
  }
  // regular-season streaks, carried across seasons
  const runs = { W: [], L: [] }, seq = {};
  for (const g of games.filter(g => g.type === 'reg').sort((a, b) => a.s - b.s || a.w - b.w))
    for (const o of [g.a, g.b]) (seq[o] ??= []).push({ s: g.s, w: g.w, r: g.win == null ? 'T' : g.win === o ? 'W' : 'L' });
  for (const [o, list] of Object.entries(seq)) {
    let cur = null;
    list.forEach((x, i) => {
      if (cur && cur.r === x.r) { cur.n++; cur.to = [x.s, x.w]; } else { if (cur && cur.r !== 'T') runs[cur.r].push(cur); cur = { o, r: x.r, n: 1, from: [x.s, x.w], to: [x.s, x.w] }; }
      if (i === list.length - 1 && cur.r !== 'T') { cur.active = true; runs[cur.r].push(cur); }
    });
  }
  records.streaks = { win: top(runs.W, (a, b) => b.n - a.n, 5), lose: top(runs.L, (a, b) => b.n - a.n, 5) };
  const seasonRows = ctx.filter(c => c.complete).flatMap(c => c.standings.map(t => ({ s: c.s, o: t.o, w: t.w, l: t.l, t: t.t, pf: t.pf, place: t.place, pct: (t.w + t.t / 2) / Math.max(1, t.w + t.l + t.t) })));
  records.bestSeasons = top(seasonRows, (a, b) => b.pct - a.pct || b.pf - a.pf, 5);
  records.worstSeasons = top(seasonRows, (a, b) => a.pct - b.pct || a.pf - b.pf, 5);
  const luckRows = ctx.flatMap(c => c.standings.map(t => ({ s: c.s, o: t.o, hw: t.hw, xw: t.xw, luck: t.luck, apw: t.apw, apl: t.apl, apt: t.apt })));
  records.luck = { lucky: top(luckRows, (a, b) => b.luck - a.luck, 5), unlucky: top(luckRows, (a, b) => a.luck - b.luck, 5) };

  // owner profiles
  const ownerStats = {};
  for (const o of Object.keys(owners)) {
    const m = moves[o] || { trades: 0, waiver: 0, fa: 0, partners: {} };
    const tp = Object.entries(m.partners).sort((a, b) => b[1] - a[1])[0];
    const scorers = Object.entries(pts).filter(([, v]) => v[o]).map(([pid, v]) => [pid, r2(v[o][0] + v[o][1])]).sort((a, b) => b[1] - a[1]).slice(0, 5);
    ownerStats[o] = {
      trades: m.trades, waiver: m.waiver, fa: m.fa, partners: m.partners, topPartner: tp ? { o: tp[0], n: tp[1] } : null,
      starters: Object.fromEntries(Object.entries(startersBy[o] || {}).map(([s, set]) => [s, set.size])),
      draft: ctx.flatMap(c => c.drafts.flatMap(dr => dr.picks.filter(p => p.o === o).map(p => ({ s: dr.season, l: p.l, pid: p.pid, startup: dr.startup })))),
      top5: scorers,
      best: top(seasonRows.filter(r => r.o === o), (a, b) => (a.place || 99) - (b.place || 99) || b.pct - a.pct, 1)[0] || null,
      pickup: pickups.find(a => a.o === o) || null,
      tradeRec: trades.filter(t => t.owners.includes(o) && t.win).reduce((r, t) => (r[t.win === o ? 0 : 1]++, r), [0, 0]),
      tradesPending: trades.filter(t => t.owners.includes(o) && t.pending).length,
    };
  }

  // weekly top score events for "this day in league history"
  const wkTop = {};
  for (const g of games) if (!g.multi) for (const [o, p] of [[g.a, g.ap], [g.b, g.bp]]) {
    const k = `${g.s}:${g.w}`; if (!wkTop[k] || p > wkTop[k].p) wkTop[k] = { d: weekDate(g.s, g.w), t: 'high', s: g.s, w: g.w, o, p };
  }
  events.push(...Object.values(wkTop));
  events.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);

  // players: everyone ever rostered, drafted, traded or started
  const ids = new Set([...Object.keys(pOwners), ...Object.keys(evs), ...Object.keys(pts)]);
  const players = {};
  for (const pid of ids) {
    if (!pid || pid === '0') continue;
    const [n, p, t, a] = P[pid] || [`Unknown player ${pid}`, '', '', null];
    const pp = Object.fromEntries(Object.entries(pts[pid] || {}).map(([o, v]) => [o, [r2(v[0]), r2(v[1])]]));
    players[pid] = { n, p, t, a, pts: pp, titles: titles[pid] || [], traded: tradedN[pid] || 0, owners: [...(pOwners[pid] || [])],
      ev: (evs[pid] || []).sort((x, y) => (x[0] || 0) - (y[0] || 0)).map(([ts, ...rest]) => [nyDate(ts), ...rest]) };
  }
  const tot = pid => Object.values(players[pid].pts).reduce((a, v) => a + v[0] + v[1], 0);
  const lead = (f, n = 25) => [...ids].filter(pid => players[pid] && f(pid) > 0).map(pid => [pid, r2(f(pid))]).sort((a, b) => b[1] - a[1]).slice(0, n);
  const leaders = { titles: lead(pid => players[pid].titles.length), traded: lead(pid => players[pid].traded), teams: lead(pid => players[pid].owners.length), points: lead(tot) };

  const cur = ctx[ctx.length - 1];
  writeJSON(path.join(OUT, 'league.json'), {
    updated: new Date().toISOString(), leagueId: LEAGUE_ID, current: cur.s, name: cur.d.league.name, avatar: cur.d.league.avatar,
    ktc: { format: ktcFmt, on: ktcOn, asOf: KTC.asOf || null },
    seasons: ctx.map(c => ({ s: c.s, id: c.id, status: c.status, champ: c.champ, runner: c.runner, last: c.last, ...c.settings })),
    owners: Object.fromEntries(Object.entries(owners).map(([o, x]) => [o, { ...x, name: (OV.names || {})[o] || x.name }])),
  });
  writeJSON(path.join(OUT, 'stats.json'), { repl, decideWeeks: DECIDE_WEEKS, allTime: all, h2h, records, owners: ownerStats, leaders, events, pickups: pickups.slice(0, 25) });
  writeJSON(path.join(OUT, 'trades.json'), trades);
  writeJSON(path.join(OUT, 'players.json'), players);
  console.log(`done: ${ctx.length} seasons, ${G.length} games, ${trades.length} trades, ${ids.size} players`);
}

main().catch(e => { console.error(e); process.exit(1); });
