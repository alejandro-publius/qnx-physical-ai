// This is only needed to regenerate the checked-in browser bundle.
const {buildSync}=require('esbuild');
const {resolve,dirname}=require('node:path');
const {readFileSync,writeFileSync}=require('node:fs');
const web=resolve(__dirname,'..');
const three=resolve(dirname(require.resolve('three')),'..');
const license=readFileSync(resolve(three,'LICENSE'),'utf8');
const result=buildSync({entryPoints:[resolve(__dirname,'viewer.mjs')],format:'iife',bundle:true,
  write:false,platform:'browser',target:'es2022',minify:true,legalComments:'inline',
  banner:{js:'/*! '+license+' */'},nodePaths:[dirname(three)]});
const js=result.outputFiles[0].text.replace(/[ \t]+$/gm,'');
writeFileSync(resolve(web,'twins.js'),js);
if(process.argv[2]){
  const css=readFileSync(resolve(web,'twins.css'),'utf8');
  const html=readFileSync(resolve(web,'twins.html'),'utf8')
   .replace(/^.*data-shared.*$/gm,'')
   .replace('<html lang="en">','<html lang="en" data-portable="true">')
   .replace('<link rel="stylesheet" href="/twins.css">',()=>'<style>'+css+'</style>')
   .replace('<script src="/twins.js" defer></script>','')
   .replace('</body>',()=>'<script>'+js+'</script></body>');
  writeFileSync(resolve(process.argv[2]),html);
}
