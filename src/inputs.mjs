import {parseInputs} from './config.mjs';
import {appendFileSync} from 'node:fs';
const config=parseInputs(process.env);
if(!process.env.GITHUB_OUTPUT)throw Error('GITHUB_OUTPUT required');
appendFileSync(process.env.GITHUB_OUTPUT,`matrix=${JSON.stringify({include:config.include})}\n`);
console.log(JSON.stringify(config));
