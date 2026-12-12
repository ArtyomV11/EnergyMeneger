import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {monitor,relay} from './bridge.mjs';
const item = isEnabled => ({id:42,name:'motor',workshopId:3,isEnabled});
test('No boot start, explicit switch, automatic shutdown, timer with no restart', async () => {
  const calls = [];
  let active = false;
  const step = monitor(42,'motor',async action=>{
    calls.push(action);
    if(action==='START')active=true;
    if(action==='STOP')active=false;
    return active?'ON':'OFF';
  });
  for (const enabled of [true,true,false,true,true,false,true]) await step(item(enabled));
  active=false;
  for (const enabled of [true,true,false,true]) await step(item(enabled));
  assert.deepEqual(calls,['STATUS','STATUS','STATUS','START','KEEP','STOP','START','KEEP','STATUS','STATUS','START']);
  await assert.rejects(step({...item(true),workshopId:1}));
  await assert.rejects(step(item('false')));
  await assert.rejects(step({...item(true),id:7}));
});
test('Signed requests and replies',async()=>{
  const key='1234567890abcdef'.repeat(2);
  const nonce='a'.repeat(32);
  const sign=text=>createHmac('sha256',key).update(text).digest('hex');
  const board=async (url,options)=>{
    if(url.endsWith('/challenge'))return nonce;
    assert.equal(options.body,'START:'+sign(nonce+':START'));
    return 'ON:'+sign(nonce+':START:ON');
  };
  assert.equal(await relay('192.168.1.2',key,board)('START'),'ON');
  await assert.rejects(relay('192.168.1.2',key,async(url)=>url.endsWith('challenge')?nonce:'ON:fake')('START'));
});
test('API data alone cannot restart a disconnected motor',async()=>{
  const step=monitor(42,'motor',async action=>action==='STATUS'?'OFF':'ON');
  await step(item(false));
  await step(item(true));
  await assert.rejects(step(item(false)));
});
