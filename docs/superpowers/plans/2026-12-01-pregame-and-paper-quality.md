# Pregame and paper review quality

Keep production eligibility, model weights, and pick labels unchanged. Reuse existing official NBA sources and paper journal. No added odds API traffic or wager actions.

- [ ] Prove a cached NBA prop observation just before a pregame checkpoint survives after that checkpoint today; cap its lifetime at the next T-30/T-10/T-2 checkpoint for the relevant events. Concurrent requests for the same event set must still coalesce; a delayed pre-checkpoint read must not be reused across a checkpoint. Show the actual latest attempt timestamp in Research separately from official publication.
- [ ] Prove a new report can be hidden for five minutes in both the NBA availability process cache and shared edge cache. Cap both at 60 seconds without extending the underlying report freshness ceiling or changing the official final-inactives cache.
- [ ] Add optional paired pregame probability estimates to paper comparisons. Enforce nesting for easier lines or the exact core + add-on, show full-payout-only expected return at recorded costs, do not infer estimates from leg probabilities, and keep original records readable.
- [ ] Report equal-cost paper net return for each version and paired binary win counts without silently counting refunds or partial payouts as wins or losses. Add regression and paper browser checks; keep real wagers separate.
- [ ] Keep NFL availability checks separate: official inactive lists are not active-roster or snap projections. Validate a later scoped NFL implementation against named game-day samples before enabling anything. The NBA change is demand-driven and evidence-only, not a scheduled forecast rerun.
