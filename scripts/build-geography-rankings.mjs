// Run with Node 20+: node scripts/build-geography-rankings.mjs
import fs from 'node:fs';
import vm from 'node:vm';
const path='data/quizzes/geography-ranking-snapshot.js';
const read=(p,key)=>vm.runInNewContext(fs.readFileSync(p,'utf8')+';\n'+key);
const defs=read('data/quizzes/geography-statistics-quiz.js','geographyStatisticsData');
const snapshot=read(path,'geographyRankingSnapshot');
async function request(url,json=true){let last;for(let i=0;i<2;i++){try{const r=await fetch(url,{signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error('HTTP '+r.status);return json?await r.json():await r.text()}catch(e){last=e;await new Promise(r=>setTimeout(r,1000))}}throw last}
const base='https://api.worldbank.org/v2/';
const countries=new Map((await request(base+'country?format=json&per_page=400'))[1].filter(c=>c.region.id!=='NA').map(c=>[c.id,c]));
const row=(code,value,year)=>({iso:countries.get(code).iso2Code,code,name:countries.get(code).name,value,year});
const valid=a=>a.length>=10&&new Set(a.map(x=>x.code)).size===a.length&&a.every(x=>Number.isFinite(x.value)&&/^[A-Z]{2}$/.test(x.iso));
const csv=line=>Array.from(line.matchAll(/("(?:[^"]|"")*"|[^,]*)(,|$)/g)).filter(m=>m[0]!=='').map(m=>m[1].replace(/^"|"$/g,'').replace(/""/g,'"'));
const failures=[];
for(const [,title,code] of defs.items){
 if(code.startsWith('FIX:')||valid(snapshot[code]||[]))continue;
 try{
 let rows=[];
 if(code.startsWith('CT:')){
 const [,hs,flow,metric]=code.split(':');
 const u='https://comtradeapi.un.org/public/v1/preview/C/A/HS?period=2023&partnerCode=0&partner2Code=0&customsCode=C00&motCode=0&cmdCode='+hs+'&flowCode='+flow+'&maxRecords=500';
 const j=await request(u);if(!Array.isArray(j.data)||j.data.length>=500)throw Error('incomplete trade response');
 const field=metric==='kg'?'netWgt':'primaryValue';
 rows=j.data.filter(v=>countries.has(v.reporterISO)&&v.partnerCode===0&&v.flowCode===flow&&String(v.cmdCode)===hs&&Number.isFinite(v[field])&&v[field]>0).map(v=>row(v.reporterISO,v[field],2023));
 }else if(/^O[WY]:/.test(code)){
 const slug=code.slice(3),u='https://ourworldindata.org/grapher/'+(code.startsWith('OY:')?'crop-yields.csv?crop='+slug+'&metric=actual_yield':slug+'.csv');
 const lines=(await request(u,false)).trim().split(/\r?\n/),head=csv(lines.shift());if(head.length!==4||head[1]!=='Code'||head[2]!=='Year')throw Error('unexpected CSV columns');
 const a=lines.map(csv);for(const y of [2023,2022,2021,2020,2019]){rows=a.filter(v=>countries.has(v[1])&&Number(v[2])===y&&v[3]!==''&&Number(v[3])>0).map(v=>row(v[1],Number(v[3]),y));if(valid(rows))break}
 }else{
 const j=await request(base+'country/all/indicator/'+code+'?date=2015:2023&format=json&per_page=20000');
 if(!Array.isArray(j[1])||j[0].pages!==1)throw Error('incomplete WDI response');
 for(const y of [2023,2022,2021,2020,2019,2018,2015]){rows=j[1].filter(v=>countries.has(v.countryiso3code)&&Number(v.date)===y&&Number.isFinite(v.value)).map(v=>row(v.countryiso3code,v.value,y));if(valid(rows))break}
 }
 if(!valid(rows))throw Error('insufficient or duplicate country data');
 snapshot[code]=rows.sort((a,b)=>b.value-a.value).slice(0,10);
 fs.writeFileSync(path,'const geographyRankingSnapshot = '+JSON.stringify(snapshot,null,2)+';\n');
 console.log('OK',code,title);
 }catch(e){failures.push({code,title,error:e.message});console.warn('SKIP',code,e.message)}
}
fs.writeFileSync('data/quizzes/geography-ranking-report.json',JSON.stringify({registered:defs.items.length,available:Object.keys(snapshot).length,failures},null,2));
