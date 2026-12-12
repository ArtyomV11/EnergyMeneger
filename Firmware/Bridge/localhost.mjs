import {execFileSync} from 'node:child_process';
import {X509Certificate} from 'node:crypto';
import {getCACertificates, setDefaultCACertificates} from 'node:tls';
import {join} from 'node:path';

// Only public ASP.NET development certificates from this Windows account.
export function loadLocalCertificates() {
  const shell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const query = [
    '$ErrorActionPreference = "Stop"',
    '$now = Get-Date',
    '$store = New-Object System.Security.Cryptography.X509Certificates.X509Store("My","CurrentUser")',
    '$store.Open("ReadOnly,OpenExistingOnly")',
    '$store.Certificates | Where-Object {',
    '  $_.Subject -eq "CN=localhost" -and $_.Issuer -eq $_.Subject -and',
    '  $_.HasPrivateKey -and $_.NotBefore -le $now -and $_.NotAfter -gt $now -and',
    '  ($_.Extensions | Where-Object { $_.Oid.Value -eq "1.3.6.1.4.1.311.84.1.1" })',
    '} | ForEach-Object { [Convert]::ToBase64String($_.RawData) }',
    '$store.Close()'
  ].join('\n');
  const output = execFileSync(shell, ['-NoProfile','-NonInteractive','-Command',query],
    {encoding:'utf8', windowsHide:true, timeout:10000, stdio:['ignore','pipe','pipe']});
  const certs = output.trim().split(/\s+/).filter(Boolean)
    .map(line => new X509Certificate(Buffer.from(line,'base64')))
    .filter(cert => !cert.ca && cert.checkHost('localhost') && cert.verify(cert.publicKey));
  if (certs.length) setDefaultCACertificates([...getCACertificates('default'), ...certs.map(c=>c.toString())]);
  return certs.length;
}

export function configureLocalHttps() {
  try {
    if (loadLocalCertificates()) console.log('Загружен сертификат ASP.NET для localhost.');
  } catch {
    console.warn('Не удалось прочитать сертификаты ASP.NET. Использую системное хранилище.');
  }
}
