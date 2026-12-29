// Public query contract. Native IDs are documented by SportsGameOdds; this is
// a request capability list, never a claim that a book currently offers a line.
// https://sportsgameodds.com/docs/data-types/stats
// https://sportsgameodds.com/docs/data-types/periods
// NFL main slates can be several days away. Price freshness is independent of kickoff.
export const researchWindowMs=league=>(league==='NFL'?168:48)*3600000;
export const RESEARCH_PROP_MARKETS=Object.freeze({
 NBA:Object.freeze(['points','rebounds','assists','threePointersMade','points+rebounds','points+assists','rebounds+assists','points+rebounds+assists']),
 NFL:Object.freeze(['passing_yards','passing_touchdowns','rushing_yards','receiving_receptions','receiving_yards'])
});
export const RESEARCH_GAME_MARKETS=Object.freeze(['moneyline','spread','total','threeWay']);
export const FIRST_HALF_LEAGUES=Object.freeze(['NBA','NFL','NCAAF','NCAAB','WNBA']);
function invalid(message){return Object.assign(new Error(message),{code:'INVALID_RESEARCH_SCOPE',status:400});}
export function researchScopeQuery(query={},league='NBA',kind='props'){
 const period=query.period??'game';
 if(!['game','1h'].includes(period))throw invalid('Choose full game (game) or first half (1h).');
 if(period==='1h'&&!FIRST_HALF_LEAGUES.includes(league))throw invalid('First-half research is not supported for this league.');
 const rawAlt=query.includeAltLines??false;
 if(![true,false,'true','false'].includes(rawAlt))throw invalid('includeAltLines must be true or false.');
 const includeAltLines=rawAlt===true||rawAlt==='true';
 const supported=kind==='games'?RESEARCH_GAME_MARKETS:RESEARCH_PROP_MARKETS[league];
 if(!supported)throw invalid('This league does not have a supported player-prop research adapter.');
 const value=query.markets??supported;
 const markets=typeof value==='string'?value.split(','):Array.isArray(value)?value:null;
 if(!markets||!markets.length||markets.length>supported.length||new Set(markets).size!==markets.length||markets.some(m=>typeof m!=='string'||!supported.includes(m)))throw invalid('Choose only supported, distinct markets for this league.');
 return {period,includeAltLines,markets:[...markets]};
}
export function researchPeriodLabel(period){return period==='1h'?'First half':period==='game'?'Full game':period==='reg'?'Regulation':'Period unverified';}
export function researchMarketLabel(market){return ({threePointersMade:'Made threes','points+rebounds':'Points + rebounds','points+assists':'Points + assists','rebounds+assists':'Rebounds + assists','points+rebounds+assists':'Points + rebounds + assists',threeWay:'Three-way moneyline'})[market]||String(market??'').replaceAll('_',' ').replace(/^./,c=>c.toUpperCase());}
