-- Replace MODEL_HASH with the exact hash in the runner. Export the rows field as JSON.
-- Export one side per player/game/stat. Run separately per model.
with matched as materialized (
 select o.identity,o.payload result,d.payload p,d.decided_at ts,d.starts_at tip
 from public.nba_prop_outcomes_v1 o
 cross join lateral (
  select v.payload,v.decided_at,v.starts_at from public.nba_live_decisions_v1 v
  where v.identity=o.identity and v.model_hash='MODEL_HASH'
  and v.decided_at<v.starts_at and v.decided_at<v.valid_until
  order by v.decided_at desc,v.decision_id limit 1
 ) d
 where d.starts_at >= '2026-11-11T00:00:00Z' and d.starts_at < '2026-11-29T00:00:00Z'
 and o.payload->>'outcome' in ('WIN','LOSS') and o.payload->>'officialEventId'=d.payload->>'eventID'
 and o.payload->>'playerID'=d.payload->>'playerID' and (o.payload->>'officialStartAt')::timestamptz=d.starts_at
 and (o.payload->>'actualMinutes')::numeric>0
), features as materialized (
 select identity,p->>'eventID' game,p->>'playerID' player,p->>'market' stat,p->>'side' side,
 (p->>'line')::numeric line,(p->>'odds')::int odds,(p->>'oppositeOdds')::int opposite,
 (p->>'modelProbability')::numeric model,(p->>'marketProbability')::numeric fair,
 (result->>'actual')::numeric actual,(p#>>'{evidence,projectedMinutes}')::numeric mins,
 p#>>'{evidence,availability,status}' availability,ts,tip,(result->>'retrievedAt')::timestamptz settled,
 p->>'status' status,(p->>'forecastAt')::timestamptz forecast,(p->>'quoteAt')::timestamptz quote,
 (p->>'oppositeQuoteAt')::timestamptz other_quote
 from matched where p->>'book'='draftkings' and (p->>'quoteAt')::timestamptz between ts-interval '10 minutes' and ts
 and (p->>'oppositeQuoteAt')::timestamptz between ts-interval '10 minutes' and ts
 and (p->>'forecastAt')::timestamptz<=ts and p->>'available' is distinct from 'false'
), ranked as (
 select *,row_number() over(partition by game,player,stat order by ts desc,
 model-(case when odds>0 then 100.0/(100+odds) else odds::numeric/(odds-100) end) desc,line,side) rn
 from features where abs(odds)>=100 and model between 0 and 1 and fair between 0 and 1 and side in ('OVER','UNDER')
)
select json_agg(json_build_array(game_id,stat,side,line,odds,opposite,model,fair,mins,availability,
 round(extract(epoch from ts)*1000),round(extract(epoch from tip)*1000),round(extract(epoch from settled)*1000),
 actual,status,round(extract(epoch from forecast)*1000),round(extract(epoch from quote)*1000),
 round(extract(epoch from other_quote)*1000),player_id,
 (f.payload#>>'{features,features,opponentDefense}')::numeric,
 (f.payload#>>'{features,minutes,observedMean}')::numeric,
 (f.payload#>>'{features,minutes,sample}')::int,
 (f.payload#>>'{features,features,recentDelta}')::numeric,
 (f.payload#>>'{features,features,level}')::numeric) order by tip,game_id,player,stat) as rows
from (select *,dense_rank() over(order by game) game_id,
 dense_rank() over(order by player) player_id from ranked where rn=1) t
left join public.nba_prop_forecasts_v1 f on f.identity=t.identity and f.model_hash='MODEL_HASH'
 and (f.payload->>'issuedAt')::timestamptz<=t.ts
 and (f.payload#>>'{features,cutoff}')::timestamptz<=t.ts;

