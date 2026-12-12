import { createHmac } from 'node:crypto';
import {configureLocalHttps} from './localhost.mjs';
import {loadProfile, saveProfile, forgetProfile} from './profile.mjs';
import { isIPv4 } from 'node:net';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { setTimeout as wait } from 'node:timers/promises';

async function request(url, options = {}, timeout = 1200) {
  const result = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(timeout) });
  if (!result.ok) throw Error(url + ' HTTP ' + result.status);
  return result.text();
}

export function relay(ip, key, send = request) {
  if (!isIPv4(ip) || !/^[a-f0-9]{32}$/.test(key)) throw Error('Проверь IP и KEY из монитора порта');
  const base = 'http://' + ip;
  const sign = msg => createHmac('sha256', key).update(msg).digest('hex');
  return async action => {
    const nonce = await send(base + '/challenge');
    if (!/^[a-f0-9]{32}$/.test(nonce)) throw Error('Неверный ответ ESP32');
    const msg = nonce + ':' + action;
    const result = await send(base + '/control', {
      method: 'POST', headers: {'Content-Type':'text/plain'},
      body: action + ':' + sign(msg)
    });
    for (const state of ['OFF','ON']) {
      if (result === state + ':' + sign(msg + ':' + state)) return state;
    }
    throw Error('Не удалось проверить ответ ESP32');
  };
}

export function monitor(id, name, control) {
  let previous, running = false;
  return async item => {
    if (item?.id !== id || item.workshopId !== 3 || item.name !== name ||
        typeof item.isEnabled !== 'boolean') throw Error('Изменилась привязка оборудования');
    const enabled = item.isEnabled;
    let action = 'STATUS';
    if (!enabled && running) action = 'STOP';
    else if (enabled && previous === false) action = 'START';
    else if (enabled && running) action = 'KEEP';
    const state = await control(action);
    if ((action === 'STOP' || action === 'STATUS') && state !== 'OFF')
      throw Error('Неожиданное включение реле');
    if (action === 'START' && state !== 'ON') throw Error('Нет подтверждения запуска');
    const changed = previous !== enabled || running !== (state === 'ON');
    running = state === 'ON';
    previous = enabled;
    if (changed) return running ? 'Реле 1 включено, максимум 30 с' :
      enabled ? 'Реле выключено. Для запуска выключи и снова включи станок на сайте.' :
      'Реле выключено. Ожидаю включения на сайте.';
  };
}

async function main() {
  if (process.argv.includes('--forget')) {
    forgetProfile();
    console.log('Локальный профиль X16 удалён.');
    return;
  }
  configureLocalHttps();
  const base = 'https://localhost:7080/api';
  console.log('Проверяю API EnergyMeneger на порту 7080…');
  const probe = await fetch(base + '/equipment', {
    redirect: 'manual', signal: AbortSignal.timeout(6000)
  });
  await probe.body?.cancel();
  if (probe.status !== 401) throw Error('Неожиданный ответ API — HTTP ' + probe.status + '. Проверь окно Site.cmd.');
  console.log('API доступен.');
  let muted = false, quit = false;
  const output = new Writable({ write(chunk, enc, done) {
    if (!muted) process.stdout.write(chunk);
    done();
  }});
  const terminal = createInterface({input:process.stdin, output, terminal:true});
  async function secret(prompt) {
    process.stdout.write(prompt);
    muted = true;
    try { return await terminal.question(''); }
    finally { muted = false; console.log(); }
  }
  let control, armed = false;
  terminal.on('SIGINT', () => { quit = true; terminal.close(); });
  terminal.on('close', () => { quit = true; });
  try {
    console.log('Energy X16 • Цех №3 • Реле 1');
    let profile = null;
    try { profile = loadProfile(); } catch { console.warn('Профиль недоступен. Введи данные заново.'); }
    if (profile) {
      const answer = await terminal.question('Профиль ' + profile.login + ' / ' + profile.ip + '. Enter — использовать, N — заново, D — удалить → ');
      if (answer.trim().toUpperCase() === 'D') forgetProfile();
      if (answer.trim()) profile = null;
    }
    const ip = profile?.ip ?? (await terminal.question('IP платы без http:// → ')).trim();
    const key = profile?.key ?? (await secret('KEY платы (ввод скрыт) → ')).trim();
    control = relay(ip, key);
    if (await control('STATUS') !== 'OFF') throw Error('Сначала введи STOP в мониторе порта');
    const login = profile?.login ?? await terminal.question('Логин EnergyMeneger → ');
    const password = profile?.password ?? await secret('Пароль EnergyMeneger (ввод скрыт) → ');
    const {accessToken} = JSON.parse(await request(base + '/auth/login', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({login,password})
    }, 10000));
    if (!accessToken) throw Error('Нет токена API');
    if (!profile && (await terminal.question('Сохранить IP, KEY, логин и пароль для этой учётной записи Windows? [y/N] → ')).trim().toLowerCase() === 'y') {
      try {
        saveProfile({ip,key,login,password});
        console.log('Профиль сохранён через Windows DPAPI.');
      } catch { console.warn('Профиль не сохранён. Продолжаем без сохранения.'); }
    }
    const get = async (path, timeout) => JSON.parse(await request(base + '/equipment' + path,
      {headers:{Authorization:'Bearer ' + accessToken}}, timeout));
    const list = await get('?workshopId=3', 8000);
    for (const item of list) console.log(item.id, item.name, item.isEnabled ? 'ВКЛ' : 'ВЫКЛ');
    const id = Number(await terminal.question('ID станка для реле №1 (Enter для отмены) → '));
    const selected = list.find(x => x.id === id && x.workshopId === 3);
    if (!selected || quit) return;
    console.log(selected.name + ' → реле 1. Ctrl+C завершает работу. Для остановки с платы введи STOP.');
    const step = monitor(id, selected.name, control);
    armed = true;
    while (!quit) {
      const current = await get('/' + id);
      if (quit) break;
      const message = await step(current);
      if (message) console.log(message);
      await wait(550);
    }
  } finally {
    terminal.close();
    if (armed) {
      try { if (await control('STOP') !== 'OFF') throw Error(); console.log('Реле выключено'); }
      catch { console.error('Нет подтверждения STOP. Проверь реле на макете.'); }
    }
  }
}

if (import.meta.main) main().catch(e => {
  const code = e.cause?.code ?? e.name;
  console.error('Связь остановлена.', e.message, code, e.cause?.message ?? '');
  if (code === 'ECONNREFUSED') console.error('Подключение отклонено. Запусти Site.cmd и дождись готовности API и сайта.');
  if (/CERT|SELF_SIGNED|ISSUER/.test(code)) console.error('Не удалось проверить сертификат HTTPS. Проверь dotnet dev-certs https --check --trust');
  process.exitCode = 1;
});

