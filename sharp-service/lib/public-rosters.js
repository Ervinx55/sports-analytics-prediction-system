import { TEAM_REGISTRY } from '../team-registry.js';

// Public roster position evidence only. These rows cannot establish provider
// identity, participation, a forecast adjustment or a betting decision.
export const PUBLIC_ROSTER_CONTRACT = 'edge-public-roster-v1';
export const ROSTER_CACHE_MS = 60 * 60 * 1000;
export const ROSTER_FAILURE_CACHE_MS = 10 * 60 * 1000;
const MAX_BYTES = 1024 * 1024;
const MAX_ATHLETES = 250;
const SOURCE_NAME = 'ESPN current team roster';
const PATHS = Object.freeze({ NBA: 'basketball/nba', NFL: 'football/nfl' });
const POSITIONS = Object.freeze({ NBA: ['G', 'F', 'C', 'PG', 'SG', 'SF', 'PF'], NFL: ['QB', 'RB', 'WR', 'TE', 'FB'] });
const normalize = value => String(value).toLowerCase().replace(/[^a-z0-9]/g, '');
const cleanText = value => typeof value === 'string' && value.trim() && value.length <= 120 && !/[\u0000-\u001f\u007f]/.test(value) ? value.trim() : null;
const fail = reason => { throw new Error(reason); };

/** Resolve a sport-scoped registry entry, never an arbitrary path or URL. */
export function resolvePublicRosterTeam(sportInput, value) {
  const sport = typeof sportInput === 'string' ? sportInput.trim().toUpperCase() : '';
  if (!PATHS[sport] || typeof value !== 'string' || !/^[a-z0-9][a-z0-9 _.'-]{0,159}$/i.test(value.trim())) return null;
  const suffix = value.trim().match(/_(NBA|NFL|NHL|MLB|CFB|NCAAF)$/i);
  if (suffix && suffix[1].toUpperCase() !== sport) return null;
  const key = normalize(suffix ? value.trim().slice(0, -suffix[0].length) : value.trim());
  const matches = TEAM_REGISTRY.filter(team => team.sport === sport && [team.name, team.abbreviation, ...team.aliases].some(alias => normalize(alias) === key));
  if (matches.length !== 1 || !/^[1-9]\d{0,8}$/.test(matches[0].espnTeamId)) return null;
  const team = matches[0], teamName = team.name === 'LA Clippers' ? 'Los Angeles Clippers' : team.name;
  return { sport, teamId: `${teamName.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_${sport}`, teamName, espnTeamId: team.espnTeamId };
}

function currentSeason(sport, now) {
  const date = new Date(now), year = date.getUTCFullYear(), month = date.getUTCMonth();
  // NBA roster seasons use their ending year. NFL January/February belong to
  // the preceding season; the new league year starts in March.
  return sport === 'NBA' ? year + Number(month >= 6) : year - Number(month < 2);
}

function sourceFor(team) {
  return `https://site.api.espn.com/apis/site/v2/sports/${PATHS[team.sport]}/teams/${team.espnTeamId}/roster`;
}

export function parseEspnRoster(payload, { team, now = Date.now() } = {}) {
  if (!team || !PATHS[team.sport] || !payload || typeof payload !== 'object' || Array.isArray(payload) || payload.status !== 'success') fail('ROSTER_DATA_INVALID');
  const responseTeam = resolvePublicRosterTeam(team.sport, payload.team?.displayName);
  if (String(payload.team?.id) !== team.espnTeamId || responseTeam?.espnTeamId !== team.espnTeamId) fail('ROSTER_TEAM_MISMATCH');
  const year = currentSeason(team.sport, now), season = team.sport === 'NBA' ? `${year - 1}-${String(year).slice(2)}` : String(year);
  if (payload.season?.year !== year || payload.season.displayName !== season || ![1, 2, 3].includes(payload.season.type)) fail('ROSTER_SEASON_MISMATCH');
  const sourceAt = typeof payload.timestamp === 'string' ? Date.parse(payload.timestamp) : NaN;
  if (!Number.isFinite(sourceAt) || sourceAt > now + 5000 || now - sourceAt > 24 * 60 * 60 * 1000) fail('ROSTER_TIMESTAMP_INVALID');
  if (!Array.isArray(payload.athletes) || payload.athletes.length > MAX_ATHLETES) fail('ROSTER_DATA_INVALID');
  const athletes = [];
  for (const item of payload.athletes) {
    if (team.sport === 'NFL') {
      if (!item || !Array.isArray(item.items) || item.items.length > MAX_ATHLETES) fail('ROSTER_DATA_INVALID');
      athletes.push(...item.items);
    } else athletes.push(item);
  }
  if (athletes.length > MAX_ATHLETES) fail('ROSTER_DATA_INVALID');
  const players = new Map(), seen = new Set();
  for (const athlete of athletes) {
    if (!athlete || typeof athlete !== 'object') continue;
    const espnPlayerID = typeof athlete.id === 'string' && /^[1-9]\d{0,19}$/.test(athlete.id) ? athlete.id : null;
    if (!espnPlayerID) continue;
    // Repeated source IDs are ambiguous even if their fields happen to agree.
    if (seen.has(espnPlayerID)) { players.delete(espnPlayerID); continue; }
    seen.add(espnPlayerID);
    const name = cleanText(athlete.fullName) || cleanText(athlete.displayName);
    const displayName = cleanText(athlete.displayName) || name;
    const position = athlete.position?.abbreviation;
    if (!name || !displayName || typeof position !== 'string' || !POSITIONS[team.sport].includes(position)) continue;
    players.set(espnPlayerID, { espnPlayerID, name, displayName, position });
  }
  if (!players.size) fail('ROSTER_NO_SUPPORTED_PLAYERS');
  return { season, seasonYear: year, sourceUpdatedAt: new Date(sourceAt).toISOString(), players: [...players.values()] };
}

async function readRoster(url, fetchImpl, timeoutMs) {
  const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, { method: 'GET', redirect: 'error', signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) fail(`SOURCE_HTTP_${response.status}`);
    if (response.redirected || response.url && response.url !== url) fail('SOURCE_REDIRECT_NOT_ALLOWED');
    if (!/application\/json/i.test(response.headers?.get?.('content-type') || '')) fail('SOURCE_CONTENT_TYPE_NOT_JSON');
    const declared = Number(response.headers?.get?.('content-length'));
    if (Number.isFinite(declared) && declared > MAX_BYTES) fail('SOURCE_PAYLOAD_TOO_LARGE');
    if (!response.body?.getReader) fail('SOURCE_STREAM_NOT_AVAILABLE');
    const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true });
    let bytes = 0, text = '';
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        bytes += value.byteLength;
        if (bytes > MAX_BYTES) fail('SOURCE_PAYLOAD_TOO_LARGE');
        text += decoder.decode(value, { stream: true });
      }
      text += decoder.decode();
    } finally { await reader.cancel().catch(() => {}); }
    try { return JSON.parse(text); } catch { fail('SOURCE_JSON_INVALID'); }
  } catch (error) {
    if (controller.signal.aborted) fail('SOURCE_TIMEOUT');
    if (/^SOURCE_[A-Z_]+(?:_\d{3})?$/.test(error?.message || '')) throw error;
    fail('SOURCE_FETCH_FAILED');
  } finally { clearTimeout(timeout); }
}

export function createPublicRosterService({ fetchImpl = (...args) => fetch(...args), now = () => Date.now(), timeoutMs = 8000 } = {}) {
  const cache = new Map(), inFlight = new Map();
  async function refresh(team) {
    const sourceUrl = sourceFor(team);
    let parsed = null, reason = null;
    try { parsed = parseEspnRoster(await readRoster(sourceUrl, fetchImpl, timeoutMs), { team, now: now() }); }
    catch (error) { reason = /^(?:SOURCE|ROSTER)_[A-Z_]+(?:_\d{3})?$/.test(error?.message || '') ? error.message : 'ROSTER_DATA_INVALID'; }
    const fetched = now(), ttl = parsed ? ROSTER_CACHE_MS : ROSTER_FAILURE_CACHE_MS;
    const result = {
      contract: PUBLIC_ROSTER_CONTRACT, ...team, fetchedAt: new Date(fetched).toISOString(), expiresAt: new Date(fetched + ttl).toISOString(),
      sourceName: SOURCE_NAME, sourceUrl, season: parsed?.season ?? null, seasonYear: parsed?.seasonYear ?? null, sourceUpdatedAt: parsed?.sourceUpdatedAt ?? null,
      status: parsed ? 'AVAILABLE' : 'UNAVAILABLE', explanationOnly: true, productionEligible: false, productionWeight: 0,
      players: parsed?.players ?? [], ...(reason ? { reason } : {})
    };
    cache.set(`${team.sport}:${team.espnTeamId}`, { until: fetched + ttl, season: currentSeason(team.sport, fetched), result });
    return result;
  }
  return {
    async get(sport, teamInput) {
      const team = resolvePublicRosterTeam(sport, teamInput);
      if (!team) return { contract: PUBLIC_ROSTER_CONTRACT, status: 'UNSUPPORTED', reason: 'INVALID_ROSTER_REQUEST', fetchedAt: null, expiresAt: null, players: [], explanationOnly: true, productionEligible: false, productionWeight: 0 };
      const key = `${team.sport}:${team.espnTeamId}`, entry = cache.get(key), checkedAt = now();
      if (entry && entry.until > checkedAt && entry.season === currentSeason(team.sport, checkedAt)) return entry.result;
      if (inFlight.has(key)) return inFlight.get(key);
      const pending = refresh(team).finally(() => inFlight.delete(key));
      inFlight.set(key, pending);
      return pending;
    }
  };
}

export const publicRosterService = createPublicRosterService();

export function nflRosterAlias(name,p){
 const alias={
  'cameron skattebo':['4696981','cam skattebo'],
  'cameron ward':['4688380','cam ward'],
  'chigoziem okonkwo':['4360635','chig okonkwo']
 }[name];
 return !!alias&&p.espnPlayerID===alias[0]&&String(p.displayName).toLowerCase()===alias[1];
}

// Display evidence only. Never assign a provider ID or clear a player by name.
export async function attachRosterLabels(events,sport,service=publicRosterService,now=Date.now()){
 const key=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[.'’]/g,'').replace(/\s+/g,' ').trim();
 await Promise.allSettled(events.slice(0,16).map(async event=>{
  const teams=await Promise.all(['home','away'].map(side=>service.get(sport,event.matchup[side].name)));
  if(teams.some(t=>t.status!=='AVAILABLE'||!(Date.parse(t.expiresAt)>now))||teams[0].espnTeamId===teams[1].espnTeamId)return;
  const all=teams.flatMap(t=>t.players.map(p=>({p,t})));
  for(const player of event.players){
   const prop=player.prop,n=key(prop?.playerName);
   if(!n.includes(' '))continue;
   const matches=all.filter(({p})=>sport==='NFL'&&nflRosterAlias(n,p)||[p.name,p.displayName].some(s=>key(s)===n||key(s).replace(/ (jr|sr|ii|iii|iv)$/,'')===n));
   // A portrait alias must match both the official name and athlete ID
   // on one of these two live rosters. It cannot authorize a roster label.
   const alias=sport==='NBA'&&n==='cam johnson'?['3138196','cameron johnson']:
    sport==='NFL'&&n==='matthew hibner'?['4432260','matt hibner']:null;
   const candidates=matches.length||!alias?matches:all.filter(({p})=>
    p.espnPlayerID===alias[0]&&key(p.displayName)===alias[1]);
   if(candidates.length!==1)continue;
   const {p,t}=candidates[0];
   if([prop.espnPlayerID,player.historyMatch?.athlete].some(id=>id&&String(id)!==p.espnPlayerID)||
      prop.verifiedTeam&&key(prop.verifiedTeam)!==key(t.teamName))continue;
   if(!prop.playerID&&event.eventID&&p.espnPlayerID){
    player.rosterPortrait={sport,eventID:event.eventID,player:prop.playerName.trim(),id:p.espnPlayerID,expiresAt:t.expiresAt};
   }
   if(!matches.length)continue;
   player.rosterLabel={team:t.teamName,position:p.position,expiresAt:t.expiresAt};
  }
 }));
}
