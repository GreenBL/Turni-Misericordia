// Reassemble classic scripts in their original order; preserves global hoisting.
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
const root=new URL("../",import.meta.url);
const files=[
  "src/js/01-core.js",
  "src/js/02-schedule.js",
  "src/js/03-export-theme.js",
  "src/js/04-announcements-navigation.js",
  "src/js/05-booking-availability.js",
  "src/js/06-admin-utilities.js",
  "src/js/07-startup-profile.js",
  "src/js/08-calendar-navigation.js",
  "src/js/09-hours-desktop-christmas.js"
];
const output=files.map(p=>readFileSync(new URL(p,root),"utf8")).join("");
const release="r"+String(JSON.parse(readFileSync(new URL("version.json",root),"utf8")).version).padStart(4,"0");
if(!process.argv.includes("--check"))mkdirSync(new URL("assets/"+release+"/",root),{recursive:true});
const target=new URL("assets/"+release+"/app.js",root);
const cssFiles=[
  "src/css/01-base-components.css",
  "src/css/02-actions-identity-profile.css",
  "src/css/03-calendar-navigation.css",
  "src/css/04-desktop-utilities.css",
  "src/css/05-seasonal.css"
];
const products=[[target,output],[new URL("assets/"+release+"/app.css",root),cssFiles.map(p=>readFileSync(new URL(p,root),"utf8")).join("")],[new URL("assets/"+release+"/early.css",root),readFileSync(new URL("src/css/early.css",root),"utf8")]];
for(const ext of ["js","css"])products.push([new URL("assets/"+release+"/foundation."+ext,root),readFileSync(new URL("src/"+ext+"/foundation."+ext,root),"utf8")]);
for(const ext of ["js","css"])products.push([new URL("assets/"+release+"/registro."+ext,root),readFileSync(new URL("src/"+ext+"/registro."+ext,root),"utf8")]);
for(const [path,content] of products){if(process.argv.includes("--check")){if(readFileSync(path,"utf8")!==content)throw Error("Bundle out of sync: "+path);}else writeFileSync(path,content);}
console.log("Frontend bundles match sources");
