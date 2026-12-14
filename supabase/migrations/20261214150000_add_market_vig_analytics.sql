-- Vig and bookmaker-margin analytics derived from captured two-sided market snapshots.
-- Public access is intentionally revoked; the service-role Edge Function is the only reader.

drop view if exists public.market_vig_book_summary;
drop view if exists public.market_vig_latest;
drop view if exists public.market_vig_snapshots;

create view public.market_vig_snapshots
with (security_invoker = false)
as
with normalized as (
  select
    ms.id, ms.run_id, ms.captured_at, ms.league, ms.event_id, ms.starts_at,
    ms.away_team, ms.home_team, lower(ms.book) as book, lower(ms.market) as market,
    lower(ms.side) as side, ms.line, ms.odds, ms.source,
    case
      when lower(ms.market) = 'spread' then abs(ms.line)
      when lower(ms.market) = 'total' then ms.line
      else 0::numeric
    end as line_key,
    case
      when ms.odds < 0 then abs(ms.odds)::numeric / (abs(ms.odds)::numeric + 100)
      when ms.odds > 0 then 100::numeric / (ms.odds::numeric + 100)
    end as raw_implied_probability
  from public.market_snapshots ms
  where ms.available is distinct from false
    and ms.odds is not null and ms.odds <> 0
    and lower(ms.market) in ('moneyline', 'spread', 'total', 'threeway')
    and lower(ms.side) in ('away', 'home', 'over', 'under', 'draw')
),
grouped as (
  select
    captured_at, run_id, league, event_id, starts_at, away_team, home_team,
    book, market, line_key,
    max(source) as source,
    max(case when side = 'away' then odds end) as away_odds,
    max(case when side = 'home' then odds end) as home_odds,
    max(case when side = 'over' then odds end) as over_odds,
    max(case when side = 'under' then odds end) as under_odds,
    max(case when side = 'draw' then odds end) as draw_odds,
    max(case when side = 'away' then line end) as away_line,
    max(case when side = 'home' then line end) as home_line,
    max(case when side = 'over' then line end) as over_line,
    max(case when side = 'under' then line end) as under_line,
    count(distinct side) filter (where raw_implied_probability is not null) as outcome_count,
    case when market = 'threeway' then 3 else 2 end as expected_outcomes,
    sum(raw_implied_probability) as implied_probability_sum
  from normalized
  group by captured_at, run_id, league, event_id, starts_at, away_team,
    home_team, book, market, line_key
)
select
  captured_at, run_id, league, event_id, starts_at, away_team, home_team,
  book, market,
  case when market in ('spread', 'total') then line_key end as market_line,
  away_odds, home_odds, over_odds, under_odds, draw_odds,
  away_line, home_line, over_line, under_line,
  outcome_count, expected_outcomes,
  (outcome_count = expected_outcomes) as is_complete,
  implied_probability_sum,
  case when outcome_count = expected_outcomes
    then round((implied_probability_sum - 1) * 100, 4) end as overround_pct,
  case when outcome_count = expected_outcomes and implied_probability_sum > 1
    then round((1 - (1 / implied_probability_sum)) * 100, 4) end as theoretical_hold_pct,
  case when outcome_count = expected_outcomes and implied_probability_sum > 0
    then jsonb_build_object(
      'away', case when away_odds is not null then round(
        (case when away_odds < 0 then abs(away_odds)::numeric / (abs(away_odds)::numeric + 100)
          else 100::numeric / (away_odds::numeric + 100) end) / implied_probability_sum * 100, 4) end,
      'home', case when home_odds is not null then round(
        (case when home_odds < 0 then abs(home_odds)::numeric / (abs(home_odds)::numeric + 100)
          else 100::numeric / (home_odds::numeric + 100) end) / implied_probability_sum * 100, 4) end,
      'over', case when over_odds is not null then round(
        (case when over_odds < 0 then abs(over_odds)::numeric / (abs(over_odds)::numeric + 100)
          else 100::numeric / (over_odds::numeric + 100) end) / implied_probability_sum * 100, 4) end,
      'under', case when under_odds is not null then round(
        (case when under_odds < 0 then abs(under_odds)::numeric / (abs(under_odds)::numeric + 100)
          else 100::numeric / (under_odds::numeric + 100) end) / implied_probability_sum * 100, 4) end,
      'draw', case when draw_odds is not null then round(
        (case when draw_odds < 0 then abs(draw_odds)::numeric / (abs(draw_odds)::numeric + 100)
          else 100::numeric / (draw_odds::numeric + 100) end) / implied_probability_sum * 100, 4) end
    ) end as no_vig_probabilities_pct,
  source,
  case
    when outcome_count <> expected_outcomes then 'INCOMPLETE'
    when implied_probability_sum <= 1 then 'UNDERROUND_OR_BAD_DATA'
    else 'VALID'
  end as price_quality_status
from grouped;

create view public.market_vig_latest
with (security_invoker = false)
as
select * from (
  select v.*,
    row_number() over (
      partition by league, event_id, book, market, coalesce(market_line, 0)
      order by captured_at desc, run_id desc
    ) as latest_rank
  from public.market_vig_snapshots v
) ranked
where latest_rank = 1;

create view public.market_vig_book_summary
with (security_invoker = false)
as
select
  league, book, market,
  count(*) filter (where price_quality_status = 'VALID') as valid_market_count,
  count(*) filter (where price_quality_status = 'INCOMPLETE') as incomplete_market_count,
  count(*) filter (where price_quality_status = 'UNDERROUND_OR_BAD_DATA') as anomaly_market_count,
  round(avg(overround_pct) filter (where price_quality_status = 'VALID'), 4) as avg_overround_pct,
  round(avg(theoretical_hold_pct) filter (where price_quality_status = 'VALID'), 4) as avg_theoretical_hold_pct,
  round(max(theoretical_hold_pct) filter (where price_quality_status = 'VALID'), 4) as max_theoretical_hold_pct,
  max(captured_at) as latest_quote_at
from public.market_vig_latest
group by league, book, market;

revoke all on public.market_vig_snapshots from public, anon, authenticated;
revoke all on public.market_vig_latest from public, anon, authenticated;
revoke all on public.market_vig_book_summary from public, anon, authenticated;
grant select on public.market_vig_snapshots to service_role;
grant select on public.market_vig_latest to service_role;
grant select on public.market_vig_book_summary to service_role;
