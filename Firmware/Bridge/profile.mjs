import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

const folder = () => join(process.env.LOCALAPPDATA, 'EnergyMeneger');
const path = () => join(folder(), 'x16.dpapi');

// DPAPI CurrentUser. Never put secrets into command arguments or error messages.
function transform(data, operation) {
  const script = [
    '$ErrorActionPreference="Stop"',
    'Add-Type -AssemblyName System.Security',
    '$data=[Convert]::FromBase64String([Console]::In.ReadToEnd())',
    '$out=[Security.Cryptography.ProtectedData]::'+operation+'($data,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[Console]::Write([Convert]::ToBase64String($out))'
  ].join(';');
  try {
    const raw = execFileSync(join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe'),
      ['-NoProfile','-NonInteractive','-Command',script],
      {input:data.toString('base64'), encoding:'utf8', windowsHide:true, timeout:10000, stdio:'pipe'});
    if (!raw.trim()) throw Error();
    return Buffer.from(raw.trim(),'base64');
  } catch {
    throw Error('Windows не удалось обработать профиль DPAPI.');
  }
}
export function saveProfile(profile) {
  const cipher = transform(Buffer.from(JSON.stringify(profile)), 'Protect');
  mkdirSync(folder(), {recursive:true});
  writeFileSync(path(), cipher);
}
export function loadProfile() {
  if (!existsSync(path())) return null;
  return JSON.parse(transform(readFileSync(path()), 'Unprotect').toString('utf8'));
}
export function forgetProfile() {
  rmSync(path(), {force:true});
}
