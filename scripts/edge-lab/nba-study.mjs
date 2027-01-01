// Read-only. Use a verified numeric NBA ID and roster position.
import {collectStudy,studyVeto} from '../../sharp-service/lib/nba-study-feeds.js';
const [id,team,opponent,position,season,marketType,side,startsAt]=process.argv.slice(2);
const target={playerId:Number(id),team,opponent,position,season};
if(!(Date.parse(startsAt)>Date.now())||!marketType||!side)throw Error('Provide a future tip, market and side.');
const data=await collectStudy(target);
const veto=studyVeto({...target,nbaId:target.playerId,marketType,side,startsAt},data,Date.now());
console.log(JSON.stringify({...data,marketType,side,startsAt,veto,decision:veto?.status??'PASS'},null,2));
