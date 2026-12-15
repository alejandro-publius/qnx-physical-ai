// A static SVG from checked review data. No DOM, filenames, patch text or
// imported labels are copied into the report. snapshotMark is the Hub icon.
function impactSnapshot({headline,selection,programs,selected,tally,base,source,known,record}){
  const ink='#1b2029',muted='#525d6b',blue='#204ef5',line='#d9dfe7';
  const n=programs.length,focus=programs[selected],pending=known<n&&!record?.guest;
  const [clean,fault]=focus.observations||[];
  const hostOnly=focus.bin===null&&!focus.fresh&&!!record;
  const origin=focus.fresh?'QNX rerun':hostOnly?(record.mac?'Mac test':'Host test'):
    focus.bin===null?'No QNX result':'QNX build '+focus.bin;
  const evidence=record?(record.guest?'QNX guest':'Host')+' · '+record.passed+'/'+n+' passed'+
    (record.passed<n?' · Review blocked':record.guest?' · 4 controls matched':pending?' · QNX check pending':''):
    pending?'Review blocked · QNX evidence required':'Recorded QNX checks';
  const story=!fault?['No archived build matches this source.','Run this revision on QNX to check it.']:
    hostOnly?['These observations are from the host.','This build still needs a QNX run.']:
    focus.fresh&&!focus.values[2]?['The QNX rerun failed a check.','Review both close conditions.']:
    fault.cleanup===0?['The library returned success after','the service stopped. The caller','received no cleanup error.']:
    fault.exit===0?['The library returned an error.','The caller still exited with code 0.',fault.next?'The next read succeeded.':'The test skipped the next read.']:
    !fault.next?['The caller reported the error.','The test skipped the next read.']:
    ['The caller reported the error.','The test read 73 from the new','service after restart.'];
  const details=[
    ['Library cleanup',!fault?'Unknown':fault.cleanup===-4?'−4 · error':'0 · success'],
    ['Exit on failed close',!fault?'Unknown':fault.exit?'1 · error':'0 · success'],
    ['Follow-up read',!fault?'Unknown':fault.next?'73 · recovered':'Skipped']
  ];
  const footer=fault?'Clean exit '+clean.exit+'   ·   '+fault.calls.toLocaleString('en-US')+
    (fault.calls===1?' transfer':' transfers'):'Awaiting a matching QNX run';
  const checks=['Reports error','Reads again','Both'];
  const status=v=>v===null?'unknown':v?'yes':'no';
  const description=[
    'QNX OS 8.0.0 x86_64 in QEMU with simulated I²C.',evidence+'.',
    ...programs.map(p=>p.name+(p.fresh?' from QNX rerun':'')+'. '+p.values.map((v,i)=>checks[i]+' '+status(v)).join(', ')+'.'),
    'Selected program '+focus.name+'. '+origin+'.',...story,
    ...details.map(([label,value])=>label+' '+value+'.')
  ].join(' ');
  const xml=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const out=[
    '<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="810" viewBox="0 0 1440 810" role="img" aria-labelledby="title description">',
    '<title id="title">'+xml('QNX Hub · '+selection+' · '+headline)+'</title>',
    '<desc id="description">'+xml(description)+'</desc>',
    '<rect width="1440" height="810" fill="#fff"/>',
    '<g font-family="Helvetica Neue, Helvetica, Arial, sans-serif">'
  ];
  function text(x,y,value,size=22,weight=400,fill=ink,anchor='start',extra=''){
    out.push('<text x="'+x+'" y="'+y+'" font-size="'+size+'" font-weight="'+weight+'" fill="'+fill+
      '" text-anchor="'+anchor+'"'+extra+'>'+xml(value)+'</text>');
  }
  function rule(x,y,x2,y2=y,color=line){
    out.push('<path d="M'+x+' '+y+'L'+x2+' '+y2+'" stroke="'+color+'" fill="none"/>');
  }
  function mark(x,y,value){
    if(value===null)return text(x,y+9,'?',26,700,muted,'middle');
    out.push('<path transform="translate('+x+' '+y+')" d="'+(value?'M-10 0l7 7 14-15':'M-7-7 7 7M-7 7 7-7')+
      '" fill="none" stroke="'+(value?blue:'#677280')+'" stroke-linecap="round" stroke-linejoin="round" stroke-width="4"/>');
  }

  out.push('<g transform="translate(59 31)">'+snapshotMark+'</g>');
  text(112,62,'QNX Hub',30,700);
  rule(272,35,272,68);
  text(298,60,'Raspberry Pi samples',23,500);
  text(1380,60,'QNX OS 8.0.0 · x86_64 · QEMU · simulated I²C',21,400,muted,'end');
  rule(60,96,1380);
  text(60,141,selection,25,700,blue);
  text(1380,140,evidence,22,500,muted,'end');
  text(58,207,headline,52,700,ink,'start',' letter-spacing="-1.5"');

  const columns=[465,648,806];
  text(79,272,'Program',21,500,muted);
  checks.forEach((label,i)=>text(columns[i],272,label,21,500,muted,'middle'));
  for(const [i,program] of programs.entries()){
    const top=291+i*52,active=i===selected;
    if(active)out.push('<rect x="60" y="'+top+'" width="804" height="52" fill="#f0f4ff"/>',
      '<rect x="60" y="'+top+'" width="5" height="52" fill="'+blue+'"/>');
    rule(60,top,864);
    text(79,top+35,program.name,24,active?700:400,active?blue:ink);
    if(program.fresh)text(399,top+32,'Rerun',17,500,blue,'end');
    program.values.forEach((value,k)=>mark(columns[k],top+26,value));
  }
  rule(60,655,864,655,'#969fab');
  text(79,702,'Passed on QNX',25,700);
  tally.forEach((value,i)=>text(columns[i],703,value+' / '+n,29,700,ink,'middle'));

  rule(896,253,896,709);
  text(930,272,'Selected program',21,500,muted);
  text(1380,272,origin,21,500,muted,'end');
  rule(930,291,1380);
  text(929,343,focus.name,36,700,ink,'start',' letter-spacing="-0.8"');
  story.forEach((s,i)=>text(930,389+i*30,s,23,400,muted));
  for(const [i,[label,value]] of details.entries()){
    const y=477+i*59;
    rule(930,y,1380);
    text(930,y+38,label,23);
    text(1380,y+38,value,23,700,ink,'end');
  }
  rule(930,655,1380,655,'#969fab');
  text(930,700,footer,22,500,muted);
  rule(60,738,1380);
  text(60,779,'Base '+base.slice(0,7),19,500,muted);
  text(261,779,'Source SHA-256',19,500,muted);
  text(429,779,source.slice(0,16)+'…',19,500,ink,'start',' font-family="Menlo, Consolas, monospace"');
  text(1380,779,known+'/'+n+' exact matches in the QNX archive',19,500,muted,'end');
  return out.join('\n')+'\n</g>\n</svg>\n';
}
