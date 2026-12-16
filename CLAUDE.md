# Dynasty league site (Sleeper)

Static site for an 8-team full-PPR dynasty league on Sleeper, seasons 2020–present.
Current league ID: 1331120780389384192 (chain followed via previous_league_id).
User is not a programmer: keep replies short, plain language, small steps, low token usage.
Never print big data into the conversation; inspect with tiny node one-liners (counts, one record).

## Layout
- `scripts/build.js`: the only data script (Node 18+, no deps). `node scripts/build.js`
- `owners.json`: overrides. merge {oldUserId: keepUserId}, names {userId: name}, rosters {"season:rosterId": userId}
- `cache/raw/<leagueId>.json`: raw Sleeper data for COMPLETE seasons only (never re-fetched). Current season always re-fetched.
- `cache/players.json`: trimmed players/nfl `{fetched, players:{id:[name,pos,team,age]}}`, refreshed at most every 23h.
- `site/`: static site (plain HTML/CSS/JS, hash routing). `site/data/` is generated output.

## Data formats (site/data). Owner id = Sleeper user_id (after owners.json merge). Player id = Sleeper player_id.
- `league.json`: {updated, leagueId, current, name, seasons:[{s,id,status,champ,runner,last,pws,playoffTeams,rounds,roundType,median,lastWeek,teams}], owners:{id:{name,avatar,teams:{season:teamName},rosters:{season:rosterId},co:{season:[names]}}}}
- `seasons/<year>.json`: {s,id,status,settings,scoring,positions,
  standings:[{o,rid,w,l,t,pf,pa,rank(reg season),place(final, complete seasons)}],
  winners/losers:[{r,m,p,a,b,ap,bp,w,weeks}] (owner ids, points),
  drafts:[{season,startup,rounds,start,picks:[{r,n,l:"1.04",o(picker),from(original owner),pid}]}],
  weeks:{w:{games:[[a,ap,b,bp,type]], teams:{o:{p,type,s:[starter pids],sp:[starter pts],b:benchPts}}}}}
- `stats.json`: allTime{o:{reg{w,l,t,pf,pa},po{w,l,pf,pa},titles[],runnerUps[],lasts[],playoffs[],seasons[]}},
  h2h{a:{b:{reg:[w,l,t],po:[w,l]}}}, records{reg|po:{high,low,blowouts,narrow}, streaks{win,lose}, bestSeasons, worstSeasons},
  owners{o:{trades,waiver,fa,partners,topPartner,starters{season:n},draft[],top5[[pid,pts]],best}},
  leaders{titles,traded,teams,points: [[pid,value]]}, events[{d:"YYYY-MM-DD",t:trade|title|draft|high,...}]
- `trades.json`: newest first [{id,s,w,d,ts,owners[],sides:{o:{players[],picks[{s,r,orig,from,pid?,l?,by?}],faab,value}}}]
  value = starter points the side's incoming players (incl. players drafted with incoming picks) scored for that side since the trade week.
- `players.json`: {pid:{n,p,t,a,pts:{o:[reg,po]},titles[seasons],traded,owners[],ev:[[date,type,owner,...]]}}
  ev types: draft(label), trade(fromOwner, tradeId), add(kind,faabBid), drop(kind)

## Rules
- Game types: reg (week < playoff_week_start), po (winners bracket, incl. 3rd-place game), cons (losers bracket, excluded from records), none.
- Champion = winners bracket p=1 winner. Last place = points-loser of the consolation final between two teams that lost earlier consolation games.
- Settings come from the league (playoff_week_start, playoff_round_type, league_average_match). 2020 playoffs started wk 14, later wk 16.
- Trade dates use `created` (proposal date, matches Sleeper app); adds/drops use status_updated.
- Week dates are approximate (week 1 Sunday = Labor Day + 6).

## Hosting
Live: https://carsondherrick-droid.github.io/dynasty-boys/  Repo: github.com/carsondherrick-droid/dynasty-boys (public, branch main).
gh CLI was downloaded to a temp folder (not installed); if `gh` is missing, re-download from github.com/cli/cli releases and `gh auth login`.
`.github/workflows/nightly.yml`: nightly (09:00 UTC), on push to main, or manual. Runs build.js (cache/ kept via actions/cache),
deploys site/ to GitHub Pages (Pages source = GitHub Actions). cache/ and site/data/ are gitignored (generated).
Repo must be public for free Pages. GitHub pauses scheduled workflows after 60 days with no commits: re-enable in Actions tab.

## Status
Site: `site/index.html`, `style.css`, `app.js` (routes object maps hash -> async page fn returning HTML; helpers own(), ply(), pick(), tradeCard()).
Preview: `node scripts/serve.js` (port 8080; .claude/launch.json "site").
Helpers also: tabs(id,{label:html}), pct(), wk(s,w). After editing app.js, reload the preview (browser caches it).
Done: data script, Home, History, Seasons (#/seasons, #/season/<year>), Owners (#/owners, #/owner/<id>), Players (#/players), Player journey (#/player/<id>), Trades (#/trades, #/trade/<id>). All V1 pages done and hosted. Original page list: Season, Owners, Players, Player journey, Trades), then GitHub Pages + nightly Action.
V2 ideas (not built): power rankings, luck index, bench points (data already in weeks.teams.b), recaps, pick tracker, roster age.
