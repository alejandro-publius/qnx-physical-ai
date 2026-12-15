// Inspect the fields of one proposed listing in a trusted checkout.
// Never fetch source or overwrite the catalogue during review.
import {writeFileSync} from 'node:fs';
import {readSmall} from '../lib/files.mjs';
import {directory,previewListing,projectListings} from '../web/directory.mjs';
import projects from '../web/projects.json' with {type:'json'};

try {
  const [file,output,...rest]=process.argv.slice(2);
  if(!file || rest.length)throw Error('Use node scripts/check-listing.mjs project.json [new-catalogue.json]');
  const row=JSON.parse(readSmall(file,32768));
  const item=previewListing(row,directory([]));
  const updated=projects.concat([row]);
  projectListings(updated);
  const data=JSON.stringify(updated,null,2)+'\n';
  if(Buffer.byteLength(data)>500000)throw Error('The catalogue exceeds the local serving limit.');
  console.log(JSON.stringify({
    name:item.name,source:item.source,
    industries:item.fields.map(f=>f.name),problems:item.issues.map(p=>p.name),
    review:'Check the project, revision, licence and claims manually. No external code was fetched or run.',
  },null,2));
  if(output)writeFileSync(output,data,{flag:'wx'});
} catch(error) {
  console.error(error.message);
  process.exitCode=2;
}
