import { build } from "esbuild";
import { readFile, mkdir } from "node:fs/promises";
import { extname } from "node:path";

const local = process.argv.includes("--local");
const names = ["index.html", "desk.js", "editor.js", "board.js", "desk.css", "editor.css", "board.css", "favicon.svg", "icons.svg", "fonts/dm-regular.woff", "fonts/dm-bold.woff"];
const types = {".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8", ".js":"application/javascript; charset=utf-8", ".woff":"font/woff", ".svg":"image/svg+xml"};
const files = Object.fromEntries(await Promise.all(names.map(async name => {
  const data = await readFile(new URL("../public/"+name, import.meta.url));
  return ["/"+name, {type:types[extname(name)], base64:data.toString("base64")}];
})));
await mkdir("dist", {recursive:true});
await build({
  entryPoints: ["worker/index.js"], outfile: local ? "dist/worker-local.mjs" : "dist/worker.mjs",
  bundle:true, format:"esm", platform:"browser", target:"es2022",
  define:{LOCAL_PREVIEW:JSON.stringify(local)},
  plugins:[{name:"desk-assets", setup(plugin) {
    plugin.onResolve({filter:/^desk:assets$/}, () => ({path:"assets", namespace:"desk"}));
    plugin.onLoad({filter:/.*/, namespace:"desk"}, () => ({contents:"export default "+JSON.stringify(files),loader:"js"}));
  }}],
});
