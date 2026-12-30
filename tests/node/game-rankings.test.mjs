import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rankGamePicks} from '../../sharp-service/board-edges.js';

test('game rankings retain one best current edge per event and respect reviews',()=>{
 const row={kind:'games',eventID:'a',period:'game',lineType:'MAIN',freshness:'CURRENT',available:true,
  startsAt:'2026-12-30T22:00:00Z',priceCheck:{status:'COMPARABLE'},marketType:'spread',market:.5,model:.54,odds:-110};
 const rows=[row,{...row,model:.58},{...row,eventID:'b',model:.56},{...row,eventID:'c',model:.7}];
 for(const patch of [{model:.49},{freshness:'STALE'},{available:false},{lineType:'ALT'},{quoteConflict:true},
  {scheduleConflict:true},{priceCheck:null},{nflForecast:{historyOnly:true}},{kind:'props'},{startsAt:'2026-12-30T19:00:00Z'}]){
  rows.push({...row,eventID:'excluded',model:.9,...patch});
 }
 const result=rankGamePicks(rows,[{eventId:'c',marketType:'spread',decision:'AVOID'}],Date.parse('2026-12-30T20:00:00Z'));
 assert.deepEqual(result.map(({r})=>[r.eventID,r.model]),[['a',.58],['b',.56]]);
});
