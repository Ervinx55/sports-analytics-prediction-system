import {selection} from './dec27.js';

// Summaries of the Dec 29 pregame matchup review and projected lineups.
// Keep each review with its exact selection, independent of settlement data.
function reviewedLeg(row, minutes, portraitID, why, risk){
 return {...selection(row),portraitID,why:'Pregame · Projected starter, '+minutes+' minutes. '+why,risk};
}

export const singles29=[
 reviewedLeg(['NBA','CHI','ATL','CHI','Matas Buzelis','threes','over',1.5],23,'ESPN_4711294_NBA',
  'Atlanta had allowed the third-most threes to forwards. Buzelis had made at least two in 8 of his previous 10 games.',
  'His 23-minute projection was the lowest on the slip. Fewer attempts and cold shooting made this the riskiest leg.'),
 reviewedLeg(['NBA','MIL','OKC','OKC','Jared McCain','threes','over',1.5],31,'ESPN_4683778_NBA',
  'Milwaukee had allowed the second-most threes to guards. McCain had made at least two in 7 of his previous 10 games.',
  'A big Oklahoma City lead could cut his late minutes. Even with enough attempts, he still needed two makes.'),
 reviewedLeg(['NBA','CHI','ATL','ATL','Dyson Daniels','assists','over',3.5],30,'DYSON_DANIELS_1_NBA',
  'Chicago had allowed the second-most assists to forwards. With Jalen Johnson out, we liked Daniels for four assists instead of the six needed to clear 5.5.',
  'He had cleared 5.5 in only 5 of his previous 10 games. That inconsistency was why we chose the lower target.'),
 reviewedLeg(['NBA','HOU','LAL','LAL','Austin Reaves','rebounds','under',5.5],31,'AUSTIN_REAVES_1_NBA',
  'Houston had allowed the fewest rebounds to guards. Reaves had four or fewer in 4 of his previous 5 games. Under 5.5 gave him room for a fifth.',
  'Luka Dončić was questionable at review time. His availability could change Reaves’s role and rebounding opportunities.'),
 reviewedLeg(['NBA','MIL','OKC','OKC','Isaiah Hartenstein','rebounds','over',7.5],30,'ESPN_4222252_NBA',
  'Milwaukee had allowed the most rebounds to centers. Chet Holmgren was out, and we chose eight rebounds instead of the twelve needed to clear 11.5.',
  'Oklahoma City was favored by 12.5 points. A blowout could shorten Hartenstein’s rotation.')
];
