# NBA weighted BUY shadow — review candidate, not production approval

## Scope and safety

- Read-only audit of saved forecasts; new code uses the existing first-seen NBA paired-quote research ledger and existing grading process. No database migration, new provider requests, approval changes, public BUY rules, or NFL ledger edits.
- New research captures freeze the decision, policy version, input identity, availability receipt and weighting at issuance. Old records are not rewritten: historical replay is computed separately with unavailable historical availability treated as unknown. No retrospective result is marked prospective.
- Exact available sportsbook pairs, half-point lines, identity and pregame timing remain required. Current official adverse status and source conflicts hold the new research strategies. Only the upstream verified, fresh explicit Available report retains full independent weight; confirmed starter evidence does not silently override the official report requirement. Other evidence remains unverified. SharpAPI coverage may not support the SGO-specific official identity contract.
- The UI counts stored pairs, not all provider markets or the entire production rejection journal. DNP is excluded from simulated selections. Main vs alternate and historical vs prospective results stay separate. Drawdown groups simultaneous tips. CLV remains unavailable because no exact matched closing prop evidence is present.

## Policies frozen for review

Using the saved history-model probability p, no-vig same-book probability m, and entry payout per unit b:

- Strict: p-m >= 6 percentage points, p*(1+b)-1 >= 6%.
- EV4: edge >= 2.5pp, EV >= 4%.
- EV3: edge >= 2.5pp, EV >= 3%.
- EV2: edge >= 1.5pp, EV >= 2%.
- Weighted: substitute q = m + w*(p-m) with w=1 for explicit fresh Available, otherwise 0.5; require edge >= 2.5pp and EV >= 3%.
- Compare the saved V3 side and probability, without changing its calculation or eligibility. These policy variants deliberately use the separate history-model baseline, not V3's 80%-market probability; do not compare their volumes with a threshold sweep using V3 as its input.

## Read-only replay on December 30

169 stored main-line forecasts from four games; zero finals and 169 pending at retrieval. Zero malformed or duplicate inputs. No new prospective forecasts were written or graded.

| Configuration | Research signals | Over | Under |
|---|---:|---:|---:|
| Existing V3 | 0 | 0 | 0 |
| Strict | 81 | 43 | 38 |
| EV4 | 94 | 49 | 45 |
| EV3 | 103 | 54 | 49 |
| EV2 | 109 | 55 | 54 |
| Weighted | 60 | 29 | 31 |

All replay rows lack captured explicit availability; 71 have variable-role flags, 41 low-minutes flags and 25 low-attempt flags. Flags are explanations, not additional fitted coefficients. ROI, Brier, calibration gap, maximum drawdown and CLV must stay null until the required evidence exists. The retrospective study of the older, separate November baseline showed a positive weighted ROI but does not establish the new paired tracker model's performance.

## Review gates

1. Review changes and run mobile regression before deploying any tracker update.
2. Preserve the 493 NFL point forecasts and collect graded prospective results by sport, market, side and quote type; do not clear any automatic BUY.
3. Add source-verified availability for other provider identities, comprehensive unique-scan rejection counts, PRA and other combination markets, and matched closing price collection as separately reviewed work. Avoid increasing provider quotas without explicit approval.
4. Validate against current V3 and market using a predeclared prospective sample, calibration, ROI, event-level uncertainty, drawdown, and CLV. Keep hard production approval gates unchanged pending explicit review.
