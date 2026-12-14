// Rebuild with the pinned dependencies from the existing digital-twin viewer.
const {createRequire}=require('node:module');
const {resolve,dirname}=require('node:path');
const {readFileSync,writeFileSync}=require('node:fs');
const deps=createRequire(resolve(__dirname,'../twins/package.json'));
const {buildSync}=deps('esbuild');
const three=resolve(dirname(deps.resolve('three')),'..');
const license=readFileSync(resolve(three,'LICENSE'),'utf8');
const result=buildSync({entryPoints:[resolve(__dirname,'app.mjs')],format:'iife',bundle:true,
  write:false,platform:'browser',target:'es2022',minify:true,legalComments:'inline',
  banner:{js:'/*! '+license+' */'},nodePaths:[dirname(three)]});
const js=result.outputFiles[0].text.replace(/[ \t]+$/gm,'');
writeFileSync(resolve(__dirname,'app.js'),js);
