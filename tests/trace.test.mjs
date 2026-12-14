import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {hubServer} from '../lib/server.mjs';
import {tracePage} from '../lib/trace.mjs';
import {priorityPage} from '../lib/priority.mjs';
import {createHash} from 'node:crypto';

test('project catalog serves the QNX trace with same-origin protection',async()=>{
 const server=hubServer();
 const fetchPage=origin=>new Promise(resolve=>{
   const headers={},req={url:'/trace.html',method:'GET',headers:{origin,host:'127.0.0.1:5095'},socket:{localPort:5095}};
   let status;
   server.emit('request',req,{setHeader(k,v){headers[k]=v},writeHead(s,h){status=s;Object.assign(headers,h)},end(body){resolve({headers,status,body})}});
 });
 const actual=await fetchPage('http://127.0.0.1:5095');
 assert.equal(actual.status,200);
 const page=tracePage();
 assert.equal(actual.body,page.html);
 assert.equal(actual.headers['Content-Security-Policy'],page.policy);
 const payload=page.html.match(/<script>([\s\S]*?)<\/script>/)[1];
 assert.ok(page.policy.includes(createHash('sha256').update(payload).digest('base64')));
 assert.equal((await fetchPage('https://elsewhere.invalid')).status,403);
 assert.match(priorityPage(true).html,/href="\/trace.html"/);
 assert.doesNotMatch(priorityPage(false).html,/href="\/trace.html"/);
 assert.ok(page.html.includes('HUBT1 QNX 8.0.0 x86_64'));
});
