// Download the LIVE push module rather than replacing it with an older copy.
// All Cloudflare authentication stays with Wrangler on the operator's computer.
import {execFileSync} from "node:child_process";
import {readFileSync,writeFileSync,mkdtempSync,cpSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {createInterface} from "node:readline/promises";

const dir=fileURLToPath(new URL(".",import.meta.url));
const read=file=>readFileSync(file,"utf8");
const options=JSON.parse(read(join(dir,"wrangler.jsonc")));
const dry=process.argv.includes("--dry-run");
const base=mkdtempSync(join(homedir(),"Backup-radio-"));
const original=join(base,options.name),stage=join(base,"radio");
const wrangler=(cwd,...args)=>execFileSync(process.platform==="win32"?"npx.cmd":"npx",
  ["--yes","wrangler@4.177.0",...args],{cwd,stdio:"inherit",shell:process.platform==="win32"});
console.log("Backup locale in",original);
wrangler(base,"init","--from-dash",options.name,"--no-delegate-c3","-y");
const config=JSON.parse(read(join(original,"wrangler.jsonc")));
if(config.name!==options.name||!/^src\/[\w./-]+$/.test(config.main)||config.main.includes("..")||
   config.durable_objects?.bindings?.length||config.migrations?.length)
  throw Error("Configurazione inattesa o radio già installata. Nessuna modifica.");
const code=read(join(original,config.main));
if(!["/send","PUSH_TOKEN","VAPID_PRIVATE_KEY","export default"].every(s=>code.includes(s)))
  throw Error("Gateway push non riconosciuto. Nessuna modifica.");
cpSync(original,stage,{recursive:true});
const entry=read(join(dir,"index.js")).replace('"./push.js"',JSON.stringify("./"+config.main));
writeFileSync(join(stage,"index.js"),entry,{flag:"wx"});
cpSync(join(dir,"room.js"),join(stage,"room.js"));
const merged={...config,main:"index.js",keep_vars:true,durable_objects:options.durable_objects,migrations:options.migrations};
writeFileSync(join(stage,"wrangler.jsonc"),JSON.stringify(merged,null,2));
wrangler(stage,"deploy","--dry-run");
if(!dry){
  const input=createInterface({input:process.stdin,output:process.stdout});
  const answer=await input.question("Aggiungere Radio al Worker "+config.name+" mantenendo /send? [s/N] ");
  input.close();
  if(answer.trim().toLowerCase()!=="s")process.exit(0);
  wrangler(stage,"deploy","--keep-vars");
  for(let i=0;i<10;i++){
    await new Promise(resolve=>setTimeout(resolve,3000));
    const ok=await fetch("https://misericordia-push.bd7wkb7dgy.workers.dev/radio/ready",{redirect:"error",signal:AbortSignal.timeout(6000)})
      .then(async r=>r.ok&&(await r.json()).radio===1).catch(()=>false);
    if(ok){console.log("Radio attiva. Apri Comunicazioni → Radio su due dispositivi.");process.exit(0);}
  }
  throw Error("Attivazione non confermata. Verifica il deployment su Cloudflare.");
}
