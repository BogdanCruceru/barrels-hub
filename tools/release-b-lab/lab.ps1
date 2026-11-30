param([ValidateSet('Start','Status','Stop','CopyTestPin','ReadOnly','ResumeWrites','Verify','VerifyReadOnly','Recovery')][string]$Action='Start')
$ErrorActionPreference='Stop'
$profilePath=Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'BarrelsHub/ReleaseB/credentials.xml'
if(!(Test-Path -LiteralPath $profilePath)){
  if($Action -ne 'Start'){throw 'Pornește întâi laboratorul.'}
  $dir=Split-Path -Parent $profilePath
  [void][IO.Directory]::CreateDirectory($dir)
  $values=@{}
  foreach($name in 'BH_LAB_PG','BH_LAB_JWT','BH_LAB_S3_ID','BH_LAB_S3_KEY'){
    $values[$name]=ConvertTo-SecureString ([Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))) -AsPlainText -Force
  }
  $values['BH_LAB_PIN']=ConvertTo-SecureString ([Security.Cryptography.RandomNumberGenerator]::GetInt32(1000,10000).ToString()) -AsPlainText -Force
  $values | Export-Clixml -LiteralPath $profilePath
}
$values=Import-Clixml -LiteralPath $profilePath
foreach($name in $values.Keys){[Environment]::SetEnvironmentVariable($name,[Net.NetworkCredential]::new('lab',$values[$name]).Password,'Process')}
$compose=Join-Path $PSScriptRoot 'compose.yaml'
function RunCompose { docker compose -f $compose @args; if($LASTEXITCODE -ne 0){throw 'Operația Docker locală a eșuat.'} }
if($Action -eq 'CopyTestPin'){Set-Clipboard $env:BH_LAB_PIN;return}
if($Action -eq 'Status'){RunCompose ps;return}
if($Action -eq 'Stop'){RunCompose stop;return}
if($Action -eq 'Recovery'){
  $env:BH_LAB_RESTORE_VOLUME='barrels-release-b-recovery-'+[Guid]::NewGuid().ToString('N')
  RunCompose up -d --no-deps restore-store
  $healthy=$false
  for($i=0;$i -lt 30;$i++){
    try{if((Invoke-WebRequest 'http://127.0.0.1:59113/minio/health/ready' -TimeoutSec 2).StatusCode -eq 200){$healthy=$true;break}}catch{}
    Start-Sleep -Seconds 1
  }
  if(!$healthy){throw 'Storage-ul izolat de restaurare este indisponibil.'}
  node (Join-Path $PSScriptRoot 'recovery.cjs');if($LASTEXITCODE -ne 0){throw 'Restore local neverificat.'};return}
if($Action -eq 'VerifyReadOnly'){node (Join-Path $PSScriptRoot 'read-only.cjs');if($LASTEXITCODE -ne 0){throw 'Rollback local neverificat.'};return}
if($Action -eq 'Verify'){node (Join-Path $PSScriptRoot 'verify.cjs');if($LASTEXITCODE -ne 0){throw 'Verificare eșuată.'};return}
$env:BH_LAB_READ_ONLY=if($Action -eq 'ReadOnly'){'true'}else{'false'}
if($Action -eq 'Start'){RunCompose up -d --build}else{RunCompose up -d --no-deps api}
$ready=$false
for($i=0;$i -lt 50;$i++){
  try {$r=Invoke-RestMethod -Uri 'http://127.0.0.1:59111/api/v1/health/ready' -TimeoutSec 3
    if($r.protocols.communications -eq 'communications-v23'){$ready=$true;break}
  }catch{}
  Start-Sleep -Seconds 2
}
if(!$ready){throw 'API-ul local nu a ajuns la readiness.'}
if($Action -eq 'Start'){node (Join-Path $PSScriptRoot 'seed.cjs');if($LASTEXITCODE -ne 0){throw 'Inițializarea sintetică a eșuat.'}}
Write-Output 'Web http://127.0.0.1:59112 · API http://127.0.0.1:59111/api/v1'
