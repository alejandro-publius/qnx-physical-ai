import {header} from './proof.mjs';
import {replay,policies} from './model.mjs';
export function filesFor(source,pick){
  const {trace,slots,step,policy}=pick;
  const {frames}=replay(trace,slots);
  if(!Number.isInteger(step)||step<1||step>frames.length||!Number.isInteger(policy)||!policies[policy])throw Error('Invalid selection');
  const json=data=>JSON.stringify(data,null,2)+'\n';
  const task=(label, ...args)=>({label,type:'process',command:'node',args:['verify.mjs',...args],problemMatcher:[]});
  return {...source,
    'minimum.h':header(trace.length/4,slots),
    'case.h':`/* The selection in the browser, with 1-based step numbers. */
#define HUB_TRACE "${trace}"
#define HUB_SLOTS ${slots}
`,
    'selection.json':json({trace,slots,step,policy}),
    '.vscode/tasks.json':json({version:'2.0.0',tasks:[
      task('Check selected policy'),task('Check generation fix','3'),
      {label:'Build pulse sample',type:'process',command:'cc',args:['-std=c11','-g','-O0','pulse.c','-o','pulse'],problemMatcher:['$gcc']}
    ]}),
    '.vscode/launch.json':json({version:'0.2.0',configurations:[
      {name:'Replay selected step',type:'node',request:'launch',program:'\${workspaceFolder}/inspect.mjs',console:'integratedTerminal',skipFiles:['<node_internals>/**']},
      {name:'Step through C with CodeLLDB',type:'lldb',request:'launch',program:'\${workspaceFolder}/pulse',cwd:'\${workspaceFolder}',preLaunchTask:'Build pulse sample',stopOnEntry:true}
    ]})
  };
}
