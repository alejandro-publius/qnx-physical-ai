// Map live-only actions to this app's own export and import flows.
// Leave the workflow compiler, release selection and review validator intact.
module.exports=(s,file)=>{
  if(file.endsWith('/app.mjs')){
    s=s.replace(/async function runRecipe\(r\) \{[\s\S]*?\n\}/, "async function runRecipe(r){return bundleView(r,'host');}")
      .replace(/btn\('run', '(Run on host|Re-run workflow)', 'play'/g,"btn('run', 'Get host kit', 'download'")
      .replaceAll("btn('run', 'Run baseline', 'play'","btn('run', 'Get baseline kit', 'download'")
      .replace("btn('run', 'Try 2 ms limit', 'play'", "btn('run', 'Get 2 ms kit', 'download'")
      .replace("btn('drill', 'Try 1 ns limit', 'activity')","btn('drill', 'Get 1 ns kit', 'download')")
      .replace("btn('publish', 'Publish locally', 'plus', 'blue')","btn('json', 'Export workflow', 'download', 'blue')")
      .replace("${btn('json', 'Export workflow', 'file')}","")
      .replace("Publish locally to add this version to your checkout. To share it, export the workflow or open a pull request.","Export the workflow to save a copy. To propose changes, fork the latest release and edit the checks.")
      .replace("${btn('review', 'Save locally', 'check')}","")
      .replace('Reviews stay in this checkout. Export your review to share it. QNX Hub doesn’t verify reviewer names.','Export your review as JSON to share it with the maintainer. Hub doesn’t verify reviewer names.')
      .replace('Run this workflow manually on Ubuntu with GitHub Actions. Results apply only to the host.', 'Extract the ZIP file into an empty folder and review the files. Run the command below with Node.js 22.14 or later, Bash, and a C compiler on macOS or Linux. Results apply only to the host.')
      .replace('${reportHint &&',`\${t==='host'?'<pre>node .qnxhub/run.mjs &gt; report.json</pre>':''}
 \${t==='host' && !reportHint ? '<p class="tiny">Import <code>report.json</code> in <b>Workflow runs</b>. To propose an update, edit a fork of the latest release and get a separate kit from <b>Propose changes</b>.</p>' : ''}
 \${reportHint &&`)
      .replace('The host C compiler builds four probes','Download the baseline kit and follow the instructions. Your C compiler builds four probes');
  }
  if(file.endsWith('/community.mjs')){
    s=s.replace("btn('run','Run on host','play'","btn('run','Get host kit','download'")
      .replace("btn('community-run','Run on host','play'","btn('community-run','Get host kit','download'")
      .replace("case 'community-run': return prepare();","case 'community-run': return installProposal('host');")
      .replaceAll('Try a local example','Try an example')
      .replace(/\$\{!sender && ready \? btn\('community-accept'.*? : ''\}/,'')
      .replace('Hub reruns the checks on this host. If they pass, it saves the release and review in this checkout.', 'Download the proposal. Open it in a local Hub checkout to rerun the checks and accept the changes.')
      .replace('Hub saves the release and review in this checkout without rerunning the QNX checks.','Download the proposal. Open it in a local Hub checkout to accept the changes without rerunning the QNX checks.');
  }
  if(file.endsWith('/genome.mjs')){
    s=s.replace("${btn('g-run', busy ? 'Measuring…' : 'Run C relay', 'play', 'blue', busy ? 'disabled' : '')}","")
      .replace('The C relay measures real round trips over local pipes.', 'Use Install workflow to download the C relay and measure real round trips over local pipes.');
  }
  return s;
};
