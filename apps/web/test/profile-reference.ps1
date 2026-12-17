# Run from the isolated repository root, against archived Git files only.
param([ValidateSet("dev","client","base")]$Source,[switch]$After,[string]$Label)
$ErrorActionPreference="Stop"
$sha=@{dev='c9927d79e4215616d2983e845c68196ecde9c445';client='b7c985693b5d104fe18ed4701637bf0cb5d6e559';base='15b7d8248f90f263287b12a4d5f9136f2ada17d6'}[$Source]
if (!$Label) {$Label=if($After){"$Source-after"}else{$Source}}
if ($Label -notmatch '^[a-z0-9-]+$') {throw 'Invalid evidence path'}
$root="$PWD\data\$Label"
New-Item -ItemType Directory $root | Out-Null
git archive --format=tar --output="$root\web.tar" $sha apps/web tsconfig.base.json
if($LASTEXITCODE){throw 'archive'}
tar -xf "$root\web.tar" -C "$root"
if($LASTEXITCODE){throw 'extract'}
if($After){
  # Patch operational sources with one context line. Retain the source-specific legacy header.
  $delta="data/$Label/delta.patch"
  git diff --binary -U1 15b7d824 HEAD --output=$delta -- apps/web/src apps/web/public apps/web/vite.config.ts ':(exclude)apps/web/src/branding.ts' ':(exclude)**/*.spec.*'
  git apply --no-index --check --directory="data/$Label" $delta
  if($LASTEXITCODE){throw 'incompatible source delta'}
  git apply --no-index --directory="data/$Label" $delta
  if($LASTEXITCODE){throw 'delta'}
  # The old Commercial logo is declared on one line in the two historical profiles.
  # Only transplant the report-track record. Preserve the legacy record and resolver byte for byte.
  $path="$root/apps/web/src/branding.ts"
  $old=[IO.File]::ReadAllText($path)
  $new=[IO.File]::ReadAllText("$PWD/apps/web/src/branding.ts")
  $begin='  "report-track": {'
  $end='export function resolveBrandProfile'
  if(!$old.Contains($begin) -or !$old.Contains($end)){throw 'branding layout'}
  $record=$new.Substring($new.IndexOf($begin),$new.IndexOf($end)-$new.IndexOf($begin))
  if(!$old.Contains("headerSrc?")){$record=$record -replace '(?m)^ +headerSrc:.*\r?\n',''}
  [IO.File]::WriteAllText($path,$old.Substring(0,$old.IndexOf($begin))+$record+$old.Substring($old.IndexOf($end)))
  if(!(Test-Path "$root/apps/web/src/commercial/entry.tsx")){throw 'missing candidate'}
}
New-Item -Type Junction -Path "$root\apps\web\node_modules" -Target "$PWD\apps\web\node_modules" | Out-Null
$env:VITE_API_URL='/api/v1'
if($After -and $Source -ne "base"){$env:VITE_BRAND_PROFILE='barrel-hub'}else{Remove-Item Env:VITE_BRAND_PROFILE -ErrorAction SilentlyContinue}
Push-Location "$root\apps\web"
node node_modules/vite/bin/vite.js build --logLevel error
if($LASTEXITCODE){throw 'build'}
Pop-Location
if($After){node apps/web/test/profile-parity.mjs $Label $Source}else{node apps/web/test/profile-parity.mjs $Label}
if($LASTEXITCODE){throw "Difference against $Source"}
