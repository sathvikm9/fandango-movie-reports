import {parseInputs} from './config.mjs';
import {appendFileSync} from 'node:fs';
const config=parseInputs(process.env);
if(!process.env.GITHUB_OUTPUT)throw Error('GITHUB_OUTPUT required');
appendFileSync(process.env.GITHUB_OUTPUT,`matrix=${JSON.stringify({include:config.include})}\n`);
console.log(JSON.stringify(config));
if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,`## Requested scan plan\n\n${config.pairing==='explicit'?'Explicit pairs: only the combinations listed below will run.':'Cross-product: every movie runs on every supplied date.'}\n\n| Movie ID | Date |\n| --- | --- |\n${config.include.map(p=>`| ${p.movieId} | ${p.date} |`).join('\n')}\n\n${config.include.length} job(s). Source requests begin only after owner/source authorization checks.\n`);
