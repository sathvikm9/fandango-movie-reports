import {parseInputs} from './config.mjs';
import {appendFileSync,readFileSync} from 'node:fs';
const config=parseInputs(process.env);
if(!process.env.GITHUB_OUTPUT)throw Error('GITHUB_OUTPUT required');
appendFileSync(process.env.GITHUB_OUTPUT,`matrix=${JSON.stringify({include:config.include})}\n`);
console.log(JSON.stringify(config));
if(process.env.GITHUB_STEP_SUMMARY){
  const baseZips=config.zips.length?config.zips.length:JSON.parse(readFileSync(new URL('../data/markets.json',import.meta.url),'utf8')).length;
  const queries=baseZips*(config.includeNextDay?2:1);
  const scope=config.zips.length?'pilot ZIPs':'nationwide search plan';
  const listingMinutes=(queries*0.5/60).toFixed(1);
  const estimate=process.env.RECALCULATE_ONLY==='true'?'Saved-report recalculation: zero source requests.':process.env.RECHECK_UNRESOLVED==='true'?'Recheck unresolved shows only: one seat-map request per unresolved show of the latest completed report (general admission skipped), no theatre search.':`${baseZips.toLocaleString()} baseline ${scope}; at least ${queries.toLocaleString()} listing requests per job before pagination or remembered theatre ZIPs, plus one seat request per show in seats mode. Listing request spacing alone is about ${listingMinutes} minutes per job; seat-map starts are at least 1 second apart. ZIP-centroid proximity does not guarantee exhaustive US theatre coverage.`;
  appendFileSync(process.env.GITHUB_STEP_SUMMARY,`## Requested scan plan\n\n${config.pairing==='explicit'?'Explicit pairs: only the combinations listed below will run.':'Cross-product: every movie runs on every supplied date.'}\n\n| Movie ID | Movie name | Show date |\n| --- | --- | --- |\n${config.include.map(p=>`| ${p.movieId} | ${p.movieTitle??'—'} | ${p.date} |`).join('\n')}\n\n${config.include.length} job(s). ${estimate} Source requests begin only after owner/source authorization checks.\n`);
}
