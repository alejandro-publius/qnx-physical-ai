import {randomBytes} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {zip} from './archive.mjs';
import {appendFiles} from '../web/append.mjs';

const read=name=>readFileSync(new URL('../tools/companion/'+name,import.meta.url),'utf8');

// The editor can publish just one ephemeral focus value. Pairing confers no
// authority to read the map or call the workspace API. No history is kept.
export function editorLink(now=Date.now) {
  let expires=0,key,current=null,seen=0;
  function active(code) {
    if(!key || code!==key || now()>=expires)throw Error('Pair this editor again from the project map.');
  }
  return {
    control(body,port) {
      if(body?.action==='pair') {
        key=randomBytes(16).toString('hex');
        current=null;seen=0;expires=now()+120000;
        return {code:port+'-'+key};
      }
      active(body?.code);
      if(body.action==='stop') {key=null;current=null;return {};}
      if(body.action!=='read')throw Error('Unknown editor request.');
      expires=now()+120000;
      const connected=!!seen && now()-seen<10000;
      return {connected,focus:connected?current:null};
    },
    receive(code,body) {
      active(code);
      const f=body?.focus;
      const hash=s=>typeof s==='string' && /^[0-9a-f]{64}$/.test(s);
      if(!body || Object.keys(body).join()!=='focus' || (f!==null &&
         (!f || Object.keys(f).sort().join()!=='dirty,line,path,source' || !hash(f.path) || !hash(f.source) ||
          !Number.isSafeInteger(f.line) || f.line<1 || f.line>100000 || typeof f.dirty!=='boolean')))
        throw Error('Expected editor fingerprints and cursor position.');
      current=f;seen=now();
      return {};
    }
  };
}

export async function extensionZip() {
  const meta=read('package.json'),{publisher,name,version,displayName,description,engines}=JSON.parse(meta);
  const manifest=`<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="${name}" Version="${version}" Publisher="${publisher}" />
    <DisplayName>${displayName}</DisplayName><Description xml:space="preserve">${description}</Description>
    <Categories>Other</Categories><License>extension/LICENSE</License>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${engines.vscode}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="ui" />
    </Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code" /></Installation>
  <Dependencies/>
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE" Addressable="true" />
  </Assets>
</PackageManifest>`;
  const types=`<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="json" ContentType="application/json" />
  <Default Extension="cjs" ContentType="application/javascript" />
  <Default Extension="md" ContentType="text/markdown" />
  <Default Extension="vsixmanifest" ContentType="text/xml" />
  <Override PartName="/extension/LICENSE" ContentType="text/plain" />
</Types>`;
  const core=zip({'extension.vsixmanifest':manifest,'extension/package.json':meta,
    'extension/README.md':read('README.md'),'extension/extension.cjs':read('extension.cjs'),
    'extension/LICENSE':read('../../LICENSE')});
  return Buffer.from(await appendFiles(core,[['[Content_Types].xml',types]]).arrayBuffer());
}
