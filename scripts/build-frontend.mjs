// Reassemble classic scripts in their original order; preserves global hoisting.
import {readdirSync,readFileSync,writeFileSync,mkdirSync} from "node:fs";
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
  "src/js/09-hours-desktop-christmas.js",
  "src/js/10-radio.js"
];
const version=JSON.parse(readFileSync(new URL("version.json",root),"utf8"));
const source=files.map(p=>readFileSync(new URL(p,root),"utf8")).join("");
const buildLine=/const APP_BUILD="[^"]+";/;
if(!buildLine.test(source))throw Error("APP_BUILD missing from sources");
const output=source.replace(buildLine,`const APP_BUILD="${version.build}";`);
const release="r"+String(version.version).padStart(4,"0");
if(!process.argv.includes("--check"))mkdirSync(new URL("assets/"+release+"/",root),{recursive:true});
const target=new URL("assets/"+release+"/app.js",root);
const products = [[target, output]];

// Keep each bundle in a predictable cascade order on every platform.
for (const name of ["early", "app", "foundation", "registro"]) {
  const dir = new URL("src/css/" + name + "/", root);
  const files = readdirSync(dir).filter(file => file.endsWith(".css")).sort();
  const order = files.map(file => file.slice(0, 2));
  if (!files.length || files.some(file => !/^\d{2}-.+\.css$/.test(file)) ||
      new Set(order).size !== files.length) {
    throw Error("Expected CSS modules with unique NN- prefixes in " + dir.pathname);
  }
  const css = files.map(file => readFileSync(new URL(file, dir), "utf8")).join("\n");
  products.push([new URL(name + ".css", target), css]);
}
for (const name of ["foundation.js", "registro.js", "radio-mic.js"]) {
  products.push([new URL(name, target), readFileSync(new URL("src/js/" + name, root), "utf8")]);
}
for (const [path, content] of products) {
  if (process.argv.includes("--check")) {
    if (readFileSync(path, "utf8") !== content) throw Error("Bundle out of sync: " + path);
  } else {
    writeFileSync(path, content);
  }
}
console.log("Frontend bundles match sources");
