// A one-way, opt-in link from a trusted editor to the local Hub window.
// No workspace scanning, file contents, debug values or persistent settings.
const vscode = require('vscode');
const {createHash} = require('node:crypto');
const http = require('node:http');
const {relative,sep} = require('node:path');

const sha = text => createHash('sha256').update(text).digest('hex');
function focus(editor, root) {
  const doc=editor?.document;
  const folder=doc && vscode.workspace.getWorkspaceFolder(doc.uri);
  if(!folder || folder.uri.toString()!==root.toString() || doc.uri.scheme!=='file' ||
     !/\.(?:[ch]|cc|cpp|cxx|hpp|hh|hxx|ipp|inl|tpp|inc|ixx|cppm)$/i.test(doc.uri.fsPath))return null;
  const path=relative(root.fsPath,doc.uri.fsPath).split(sep).join('/');
  if(!path || path.startsWith('../') || doc.lineCount>100000)return null;
  const text=doc.getText();
  if(text.length>1024*1024 || Buffer.byteLength(text)>1024*1024)return null;
  return {path:sha(path),source:sha(text),line:editor.selection.active.line+1,dirty:doc.isDirty};
}

function post(port,code,value) {
  return new Promise((resolve,reject)=>{
    const req=http.request({host:'127.0.0.1',port,method:'POST',path:'/api/editor/focus',
      headers:{'content-type':'application/json','x-hub-pair':code},timeout:3000},response=>{
        response.resume();
        response.statusCode===200 ? resolve() : reject(Error('Pairing closed'));
      });
    req.on('error',reject);
    req.on('timeout',()=>req.destroy(Error('Hub is unavailable')));
    req.end(JSON.stringify({focus:value}));
  });
}

let stop=()=>{};
function activate(context) {
  const {window,workspace,commands}=vscode;
  const badge=window.createStatusBarItem(vscode.StatusBarAlignment.Left,10);
  badge.text='$(layers) QNX Hub';
  badge.tooltip='Sharing the active C/C++ file fingerprints and line with local QNX Hub. Click to stop.';
  badge.command='qnxHub.stop';
  async function start() {
    const root=workspace.getWorkspaceFolder(window.activeTextEditor?.document.uri ?? workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file('/'))?.uri;
    if(!workspace.isTrusted || root?.scheme!=='file') {
      window.showWarningMessage('Open a file in a trusted local project folder first.');return;
    }
    const input=await window.showInputBox({title:'Follow the active C/C++ file in QNX Hub',
      prompt:'Enter the pairing code from your local map. Share file and path hashes, line and edit status in this folder.',
      password:true,ignoreFocusOut:true});
    if(!input)return;
    const match=/^([1-9]\d{0,4})-([0-9a-f]{32})$/.exec(input.trim());
    if(!match || Number(match[1])>65535 || Number(match[1])<1024) {
      window.showErrorMessage('Use the pairing code from Connect VS Code in your project map.');return;
    }
    stop();
    let timer,heartbeat,closed=false,inFlight=false,queued=false;
    const listeners=[];
    stop=()=>{
      if(closed)return;
      closed=true;clearTimeout(timer);clearInterval(heartbeat);
      listeners.forEach(x=>x.dispose());
      badge.hide();
      post(+match[1],match[2],null).catch(()=>{});
    };
    const publish=async()=>{
      if(closed)return;
      if(inFlight){queued=true;return;}
      inFlight=true;
      try {
        await post(+match[1],match[2],focus(window.activeTextEditor,root));
        if(!closed)badge.show();
      } catch {
        if(!closed) {
          stop();
          window.showInformationMessage('QNX Hub stopped following. Pair again from the local map to resume.');
        }
      } finally {
        inFlight=false;
        if(queued){queued=false;schedule();}
      }
    };
    const schedule=()=>{clearTimeout(timer);if(!closed)timer=setTimeout(publish,95);};
    listeners.push(window.onDidChangeActiveTextEditor(schedule),window.onDidChangeTextEditorSelection(schedule),
      workspace.onDidChangeTextDocument(e=>{if(e.document===window.activeTextEditor?.document)schedule();}),
      workspace.onDidSaveTextDocument(schedule),workspace.onDidChangeWorkspaceFolders(()=>stop()));
    heartbeat=setInterval(publish,4000);
    await publish();
  }
  context.subscriptions.push(badge,commands.registerCommand('qnxHub.follow',start),
    commands.registerCommand('qnxHub.stop',()=>stop()),{dispose:()=>stop()});
}
module.exports={activate,deactivate:()=>stop(),focus};
