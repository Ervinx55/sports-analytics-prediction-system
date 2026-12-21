# NBA matchup data integrity audit

**Audit date:** 2026-12-18  
**Base:** `master` at `7e0e6c6c1599894a5297e6b2f657cb19500d417d`  
**Scope:** Read-only review of the NBA public matchup feed, player-position binding, and matchup explanation logic. No production data, model weights, or deployment settings were changed.

## Executive result

The current implementation has useful identity and freshness protections, but it is not yet suitable for treating every displayed NBA defense-vs-position (DvP) label as a verified directional betting signal. Keep DvP explanation-only and keep NBA production model weight at zero until the issues below are repaired and tested.

## Source inventory

| Source | Current use | What the code verifies | Important limitations |
|---|---|---|---|
| FantasyPros FanDuel NBA Defense vs Position | Primary NBA position feed | Explicit season heading, selected season option, expected columns, position class, team identity, season rows, duplicate rejection; ranks only when all 30 teams are present for the exact group | Provider average denominator is not stated; exact game cutoff is not published; position assignment method is not identified by the parser |
| NBA House | Fallback only when FantasyPros returns no rows | Explicit raw-stat label, season string, per-game wording, five explicit position headers, team identity; rank/mean only with complete 30-team coverage | Exact game cutoff and team game count are not supplied; position assignment method is conditional on a specific explanatory sentence being present |
| ESPN current team roster | Missing-position fallback for NBA/NFL | Team ID/name, current season, timestamp, duplicate player IDs, supported position labels, exact ID/name match, team-bound event | ESPN can return broad G/F/C position labels; G/F cannot establish PG/SG or SF/PF individually |

Source URLs are fixed in `sharp-service/lib/public-matchups.js` and `sharp-service/lib/public-rosters.js`.

## Findings

### F-01 — No concurrent independent DvP cross-check
**Severity: High**

In `createPublicMatchupService().refresh('NBA')`, FantasyPros is fetched first. NBA House is fetched only when the FantasyPros result contains zero rows. A partially populated or systematically incorrect FantasyPros response can therefore be accepted without an independent comparison.

**Required repair**
- Collect FantasyPros and NBA House independently for the same refresh.
- Preserve source identity on every fact; never average unlike methodologies or silently select a preferred source.
- Compare only matching team, exact position, raw statistic, season, and compatible units.
- If values conflict beyond an explicitly documented tolerance, expose a source conflict and withhold a directional matchup interpretation.
- If one source lacks a cutoff or comparable scope, label the comparison non-equivalent rather than pretending it is a clean validation.

### F-02 — Broad roster positions are not exact player positions
**Severity: High**

The ESPN roster parser intentionally accepts NBA positions `G`, `F`, and `C` alongside `PG`, `SG`, `SF`, and `PF`. The evidence builder maps `G` to PG+SG and `F` to SF+PF. That is a cautious display fallback, but it does not identify a player's actual position for a single-position conclusion.

**Required repair**
- Keep broad labels visibly broad; never display them as a confirmed exact position.
- Do not convert broad G/F into one selected position based on player name, team, or intuition.
- Prefer an authoritative exact position source with stable player ID and current-season scope.
- If only broad position is available, show the separate possible position splits, label identity as unconfirmed, and prohibit directional DvP wording.

### F-03 — DvP allowance can be phrased as an Over/Under signal without player-level evidence
**Severity: Critical**

In `buildMatchupEvidence()`, an exact-position allowance above or below the league average can produce phrases such as “Allowance supports the over” or “Allowance works against the under.” A team-level position allowance is context, not an individual projection and not a comparison against the player's actual prop line.

**Required repair**
- Replace directional phrases with neutral, factual wording such as “Opponent allows X assists per game to PGs; league average Y.”
- Do not derive BUY OVER/BUY UNDER from DvP alone.
- Any final direction must separately pass player projection, minutes/role, injury/availability, market line, price, and probability/value checks.
- Preserve the explanation-only contract and zero production weight.

### F-04 — Source cutoffs are not sufficiently auditable
**Severity: High**

FantasyPros and NBA House rows can be accepted with a season label while their exact game cutoff is unknown. The current UI can correctly say the cutoff is unpublished, but that means the feed cannot prove the snapshot includes the latest completed games.

**Required repair**
- Display season and cutoff status separately.
- Never call retrieval time the statistical cutoff.
- Mark unknown-cutoff data as season-context-only, not current-form evidence.
- Add a stale-season check and tests for season transitions and future/invalid source metadata.

### F-05 — Existing identity safeguards should be retained
**Status: Pass with continued regression coverage**

The current evidence path binds player and event IDs, scheduled start, team and opponent; rejects conflicting team bindings; requires the opponent's team key for the position allowance; checks snapshot freshness; and keeps public matchup evidence explanation-only. Existing tests cover opponent-vs-own-team selection, event/player/time mismatch, broad-position display, stale roster, and duplicate identities.

Do not weaken these checks while repairing source coverage.

## Acceptance criteria before NBA DvP can be trusted

1. Both DvP sources are independently collected and their provenance remains visible.
2. Exact comparable rows are cross-checked; conflicts and non-comparable scopes are explicitly flagged.
3. Broad or missing positions never masquerade as exact PG/SG/SF/PF/C assignments.
4. DvP copy is neutral and cannot independently recommend an Over or Under.
5. Season, cutoff, sample size, unit, methodology, and retrieval timestamp are distinct fields in the evidence display.
6. Regression tests include:
   - player’s own team must never be selected as opponent defense;
   - wrong opponent, event, player, or scheduled start is rejected;
   - explicit exact-position conflicts are withheld;
   - G/F remain broad and non-directional;
   - one-source outage does not erase the other source;
   - conflicting source values are flagged, not silently merged;
   - unknown statistical cutoff is never presented as current-form data;
   - DvP-only evidence cannot produce directional Over/Under wording.
7. All relevant tests pass; review and merge through a pull request. No production deployment or model-weight change is part of this audit.

## Files reviewed

- `sharp-service/lib/public-matchups.js`
- `sharp-service/lib/public-rosters.js`
- `sharp-service/handlers/public-matchups.js`
- `sharp-service/matchup-evidence.js`
- `sharp-service/api/nbaprops.js`
- `sharp-service/lib/nba-player-evidence.js`
- `tests/node/public-matchups.test.mjs`
- `tests/node/public-rosters.test.mjs`
- `tests/node/matchup-evidence.test.mjs`

## Decision

**Do not promote or use the current DvP wording as a betting signal.** Implement F-01 through F-04 on a separate change branch, add the acceptance tests, run the full CI suite, and review the resulting pull request before any merge.
