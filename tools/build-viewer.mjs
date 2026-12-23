import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const root=new URL('../',import.meta.url);
let html=fs.readFileSync(new URL('web/viewer.html',root),'utf8');
const policy=fs.readFileSync(new URL('src/seat-policy.mjs',root),'utf8').replace(/^export /gm,'');
const legacyFormats=fs.readFileSync(new URL('web/legacy-formats.mjs',root),'utf8').replace(/^export /gm,'');
const history=fs.readFileSync(new URL('src/history-index.mjs',root),'utf8').replace(/^export /gm,'');
const core=fs.readFileSync(new URL('web/core.mjs',root),'utf8').replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
const app=fs.readFileSync(new URL('web/app.mjs',root),'utf8').replace(/^import .*;\n/gm,'');
const reportImage=fs.readFileSync(new URL('web/report-image.mjs',root),'utf8').replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
const demo=fs.readFileSync(new URL('web/demo.mjs',root),'utf8').replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
const posters=fs.readFileSync(new URL('web/posters.mjs',root),'utf8').replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
// The scanner's own blocked-seat rules, so confirmations made in the viewer count exactly the same way.
const blockedSeats=fs.readFileSync(new URL('src/blocked-seats.mjs',root),'utf8').replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
const confirmedSeats=fs.readFileSync(new URL('web/confirmed-seats.mjs',root),'utf8').replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
// Order matters: base, then the report picker, then responsive overrides last.
const css=['premium','history','mobile'].map(name=>fs.readFileSync(new URL(`web/${name}.css`,root),'utf8')).join('\n');
const input=process.argv[2],output=path.resolve(process.argv[3]??'viewer.html');
let data='null';if(input){data=JSON.stringify(JSON.parse(fs.readFileSync(input,'utf8'))).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');}
const hosted=process.env.VIEWER_HOSTED==='true';
const script=`(()=>{\nconst HOSTED_VIEWER=${hosted};\n${policy}\n${history}\n${legacyFormats}\n${core}\n${reportImage}\n${posters}\nconst {loadConfirmed,saveConfirmed,applyConfirmedSeats,confirmedKey}=(()=>{\n${blockedSeats}\n${confirmedSeats}\nreturn {loadConfirmed,saveConfirmed,applyConfirmedSeats,confirmedKey};})();\n${demo}\n${app}\n})();`;
const hash=createHash('sha256').update(script).digest('base64');
const csp=`default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data: blob: https://raw.githubusercontent.com; connect-src ${hosted?'https://raw.githubusercontent.com https://api.github.com':"'none'"}; base-uri 'none'; form-action 'none'; object-src 'none'`;
html=html.replace('/* PREMIUM_CSS */',()=>css).replace('/* CSP_POLICY */',()=>csp).replace('/* APP_CODE */',()=>script).replace('/* INITIAL_DATA */',()=>data);
fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,html);console.log(output);
