import { PUBLIC_MATCHUP_CONTRACT, publicMatchupService } from '../lib/public-matchups.js';
import { PUBLIC_ROSTER_CONTRACT, publicRosterService, resolvePublicRosterTeam } from '../lib/public-rosters.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ contract: PUBLIC_MATCHUP_CONTRACT, error: 'GET required' });
  }
  const sport = req.query?.sport;
  if (typeof sport !== 'string' || !/^[a-z]{2,8}$/i.test(sport)) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(400).json({ contract: PUBLIC_MATCHUP_CONTRACT, error: 'One sport code is required, for example NBA or NFL.' });
  }
  if (Object.hasOwn(req.query || {}, 'roster')) {
    if (!resolvePublicRosterTeam(sport, req.query.roster)) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(400).json({ contract: PUBLIC_ROSTER_CONTRACT, error: 'One known NBA or NFL team is required.' });
    }
    const roster = await publicRosterService.get(sport, req.query.roster);
    const remaining = Math.max(1, Math.floor((Date.parse(roster.expiresAt) - Date.now()) / 1000));
    res.setHeader('Cache-Control', `public, max-age=60, s-maxage=${remaining}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.status(200).json(roster);
  }
  const body = await publicMatchupService.get(sport);
  // CDN caching complements the per-instance cache and in-flight coalescing.
  // Failures are intentionally cached too; card rendering cannot cause retries.
  const remaining = body.expiresAt ? Math.max(1, Math.floor((Date.parse(body.expiresAt) - Date.now()) / 1000)) : 600;
  res.setHeader('Cache-Control', `public, max-age=60, s-maxage=${remaining}`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(200).json(body);
}
