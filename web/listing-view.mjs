import {industries, problems, previewListing} from './directory.mjs';

// A listing points to public source. Previewing it needs neither GitHub
// access nor a checkout. A maintainer reviews the revision separately.
export function contributions({index,modal,dlg,h,chooseFile,readJSON,jsonFile,go}) {
  function edit(draft={}) {
    const input=(id,label,limit,hint)=>`<label class="field">${label}
      <input name="${id}" required maxlength="${limit}" value="${h(draft[id]||'')}" placeholder="${hint}" autocomplete="off" spellcheck="false">
    </label>`;
    const group=(name,title,items)=>`<fieldset><legend>${title}</legend>
      <div>${items.map(x=>`<label><input type="checkbox" name="${name}" value="${x.id}" ${draft[name]?.includes(x.id)?'checked':''}>${x.name}</label>`).join('')}</div>
    </fieldset>`;
    modal('List a QNX project',`<p class="tiny">Use a public GitHub repository. You can share the listing as a file. Hub won’t fetch or run the code.</p>
      <form id="listing-form" class="listing-form">
        <div class="listing-pair">
          ${input('name','Project name',90,'Station display')}
          ${input('id','Short ID',64,'station-display')}
        </div>
        ${input('repository','GitHub owner and repository',150,'owner/repository')}
        ${input('revision','Full Git commit ID',40,'40 lowercase hexadecimal characters')}
        ${input('label','Project type and platform',96,'Example · QNX 8 on x86-64')}
        <label class="field">What can someone do with it?
          <textarea name="description" rows="3" required maxlength="420" placeholder="Explain the task and the part that runs on QNX.">${h(draft.description||'')}</textarea>
        </label>
        ${group('industries','Industries',industries)}
        ${group('problems','Problems',problems)}
        ${input('keywords','Search terms',250,'display updates passenger information')}
        <p class="tiny">Choose at least one industry and one problem. A listing carries no test results.</p>
        <div id="listing-error" role="alert" hidden class="alert"></div>
        <div class="row"><button type="submit" class="blue">Preview listing</button></div>
      </form>`,true);
    const form=dlg.querySelector('form');
    form.onsubmit=e=>{
      e.preventDefault();
      const fields=new FormData(form);
      const row=Object.fromEntries(fields);
      row.industries=fields.getAll('industries');
      row.problems=fields.getAll('problems');
      if(draft.exercise)row.exercise=draft.exercise;
      try { review(row); }
      catch(error) {
        const box=form.querySelector('#listing-error');
        box.hidden=false;
        box.textContent=error.message.replace(/^projects.json entry \d+: /,'');
        box.scrollIntoView({block:'nearest'});
      }
    };
    form.elements.namedItem('name').focus({preventScroll:true});
  }

  function review(row) {
    const entry=previewListing(row,index);
    modal('Review project listing',`<div class="listing-review">
      <p class="tiny">The fields are valid. Check the source, its licence and the project’s claims before sharing.</p>
      <h3>${h(entry.name)}</h3>
      <small>${h(entry.label)} · ${h(entry.id)}</small>
      <p>${h(entry.description)}</p>
      <a href="${h(entry.source)}" target="_blank" rel="noopener noreferrer">${h(row.repository)}<br><code>${h(entry.revision)}</code></a>
      <dl><dt>Industries</dt><dd>${entry.fields.map(f=>f.name).join(', ')}</dd>
      <dt>Problems</dt><dd>${entry.issues.map(p=>p.name).join(', ')}</dd>
      <dt>Search terms</dt><dd>${h(row.keywords)}</dd>
      ${row.exercise?`<dt>Related exercise</dt><dd>${h(row.exercise)}</dd>`:''}</dl>
      <p class="tiny">Download the JSON to send it to a maintainer. Adding it here lasts until this tab reloads. The shared catalogue stays unchanged.</p>
      <div class="row">
        <button id="listing-download" class="blue">Download listing</button>
        <button id="listing-add">Add to this tab</button>
        <button id="listing-edit">Edit details</button>
      </div>
    </div>`);
    dlg.querySelector('#listing-edit').onclick=()=>edit(row);
    dlg.querySelector('#listing-download').onclick=()=>jsonFile(row.id+'.json',row);
    dlg.querySelector('#listing-add').onclick=()=>{
      index.push(entry);
      dlg.close();
      go(entry.url.slice(1));
    };
    dlg.querySelector('#listing-download').focus({preventScroll:true});
  }

  return {
    create:(field,problem)=>edit({industries:field?[field.id]:[],problems:problem?[problem.id]:[]}),
    open:()=>chooseFile('.json',async ([file])=>{
      const row=await readJSON(file);
      if(dlg.open)review(row);
    }),
  };
}
