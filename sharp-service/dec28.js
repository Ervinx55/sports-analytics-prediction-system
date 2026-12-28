import {selection} from './dec27.js';

// Dec 28, Central time. Both orders verified in Kalshi. The eight-leg shares all four original props.
export const filled4=[
 ['NBA','CLE','BOS','BOS','Derrick White','assists','over',3.5],
 ['NBA','CLE','BOS','CLE','Donovan Mitchell','assists','under',7.5],
 ['NFL','NYG','DET','DET','Jared Goff','passing yards','under',324.5],
 ['NFL','NYG','DET','DET','Jahmyr Gibbs','rushing yards','over',69.5]
].map(selection);
export const filled8=[...filled4,...[
 ['NBA','CLE','BOS','CLE','Jarrett Allen','rebounds','under',11.5],
 ['NBA','NO','TOR','NO','Yves Missi','rebounds','over',3.5],
 ['NFL','NYG','DET','NYG','Cam Skattebo','rushing yards','under',89.5],
 ['NFL','NYG','DET','NYG','J.J. McCarthy','passing yards','over',149.5]
].map(selection)];
export const singles28=filled8;
