import {verifiedModules,local} from './build.mjs';
import {read,sha} from '../lcd/source.mjs';
import {notice} from '../contribute/protocol.mjs';
export function clientModel(){
  const model=verifiedModules(),patches={};
  for(const [name,p] of [['stop',read('sources/stop.patch')],['guard',local('guard.patch')]]){
    const text=notice+read('sources/pair.patch')+p;
    patches[name]={text,sha:sha(text)};
  }
  return {...model,patches};
}
