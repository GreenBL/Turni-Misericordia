// Reassemble classic scripts in their original order; preserves global hoisting.
import {readFileSync,writeFileSync} from "node:fs";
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
const target=new URL("assets/r0287/app.js",root);
if(process.argv.includes("--check")){if(readFileSync(target,"utf8")!==output)throw Error("Bundle out of sync");console.log("Bundle matches sources");}else{writeFileSync(target,output);}
