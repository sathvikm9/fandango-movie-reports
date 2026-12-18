import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
const root=new URL('../',import.meta.url);
let html=fs.readFileSync(new URL('web/viewer.html',root),'utf8');
const policy=fs.readFileSync(new URL('src/seat-policy.mjs',root),'utf8').replace(/^export /gm,'');
const legacyFormats=fs.readFileSync(new URL('web/legacy-formats.mjs',root),'utf8').replace(/^export /gm,'');
const core=fs.readFileSync(new URL('web/core.mjs',root),'utf8').replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
const app=fs.readFileSync(new URL('web/app.mjs',root),'utf8').replace(/^import .*;\n/gm,'');
const reportImage=fs.readFileSync(new URL('web/report-image.mjs',root),'utf8').replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
const demo=fs.readFileSync(new URL('web/demo.mjs',root),'utf8').replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
const css=fs.readFileSync(new URL('web/premium.css',root),'utf8')+'\n'+fs.readFileSync(new URL('web/mobile.css',root),'utf8');
const input=process.argv[2],output=path.resolve(process.argv[3]??'viewer.html');
let data='null';if(input){data=JSON.stringify(JSON.parse(fs.readFileSync(input,'utf8'))).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');}
const script=`(()=>{\n${policy}\n${legacyFormats}\n${core}\n${reportImage}\n${demo}\n${app}\n})();`;
const hash=createHash('sha256').update(script).digest('base64');
const csp=`default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'`;
html=html.replace('/* PREMIUM_CSS */',()=>css).replace('/* CSP_POLICY */',()=>csp).replace('/* APP_CODE */',()=>script).replace('/* INITIAL_DATA */',()=>data);
fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,html);console.log(output);
