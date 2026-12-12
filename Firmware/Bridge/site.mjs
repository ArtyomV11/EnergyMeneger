import {spawn} from 'node:child_process';
import {configureLocalHttps} from './localhost.mjs';
import {setTimeout as wait} from 'node:timers/promises';
import {join} from 'node:path';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const installed = String.raw`C:\diplom\EnergyMeneger-lab3-angular-backup`;
const root = process.env.ENERGY_ROOT || (existsSync(join(installed,'EnergyMeneger.csproj'))
  ? installed : fileURLToPath(new URL('../../', import.meta.url)));
const children = [];
let stopping = false;
function shutdown(){
  stopping = true;
  for (const child of children) if (child.exitCode === null) child.kill();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
async function ready(url, expected){
  try {
    const response = await fetch(url,{signal:AbortSignal.timeout(1500), redirect:'manual'});
    await response.body?.cancel();
    return response.status === expected;
  } catch(e) {
    if (e.cause?.code?.includes('CERT')) throw Error('Проверь сертификат ASP.NET localhost. ' + e.cause.code);
    return false;
  }
}
async function start(url,expected,exe,args,cwd,env={}){
  if (await ready(url,expected)) return;
  if (stopping) return;
  console.log('Запуск',url);
  const child=spawn(exe,args,{cwd,windowsHide:true,env:{...process.env,...env},stdio:['ignore','inherit','inherit']});
  children.push(child);
  child.on('error',e=>{ console.error(e.message); shutdown(); });
  child.on('exit',()=>{ if(!stopping){ console.error('Процесс завершился',url);process.exitCode=1;shutdown(); } });
  for (let i=0;i<60 && !stopping;i++){
    await wait(1000);
    if(await ready(url,expected))return;
  }
  if(!stopping)throw Error('Не дождался запуска '+url);
}
try {
  configureLocalHttps();
  await start('https://localhost:7080/api/equipment',401,'dotnet',['bin/Debug/net8.0/EnergyMeneger.dll'],root,{
    ASPNETCORE_ENVIRONMENT:'Development',ASPNETCORE_URLS:'https://localhost:7080;http://localhost:5080'
  });
  await start('http://localhost:4200/',200,process.execPath,['node_modules/@angular/cli/bin/ng.js','serve','--port','4200'],join(root,'frontend'),{NG_CLI_ANALYTICS:'false'});
  if(!stopping)console.log('Готово. Открой http://localhost:4200/ и запусти Start.cmd. Это окно оставь открытым.');
} catch(e) {
  console.error(e.message);
  process.exitCode=1;
  shutdown();
}
