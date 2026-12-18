import fs from 'node:fs';
import path from 'node:path';
const root=new URL('../',import.meta.url);
let html=fs.readFileSync(new URL('web/viewer.html',root),'utf8');
const policy=fs.readFileSync(new URL('src/seat-policy.mjs',root),'utf8').replace(/^export /gm,'');
const core=fs.readFileSync(new URL('web/core.mjs',root),'utf8').replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
const app=fs.readFileSync(new URL('web/app.mjs',root),'utf8').replace(/^import .*;\n/gm,'');
const reportImage=fs.readFileSync(new URL('web/report-image.mjs',root),'utf8').replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
const input=process.argv[2],output=path.resolve(process.argv[3]??'viewer.html');
let data='null';if(input){data=JSON.stringify(JSON.parse(fs.readFileSync(input,'utf8'))).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');}
html=html.replace('/* APP_CODE */',()=>`(()=>{\n${policy}\n${core}\n${reportImage}\n${app}\n})();`).replace('/* INITIAL_DATA */',()=>data);
fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,html);console.log(output);
