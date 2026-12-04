param(
    [Parameter(Mandatory = $true)][string]$PackagePath,
    [switch]$OperationalCandidate,
    [switch]$PilotCandidate,
    [switch]$DevtestWebCandidate
)
$ErrorActionPreference = 'Stop'
if ($DevtestWebCandidate -and $PilotCandidate) { throw 'Select exactly one DevTest packaging mode' }
$repository = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$root = [IO.Path]::GetFullPath($PackagePath)
$zip = "$root.zip"
if ((Test-Path -LiteralPath $root) -or (Test-Path -LiteralPath $zip) -or
    -not (Test-Path -LiteralPath (Split-Path $root -Parent) -PathType Container)) {
    throw 'Select a new package directory with an existing parent'
}
$commit = git -C $repository rev-parse HEAD
if ($LASTEXITCODE -ne 0 -or $commit -cnotmatch '^[a-f0-9]{40}$') { throw 'Candidate commit unavailable' }
if (git -C $repository status --porcelain=v1 --untracked-files=normal) { throw 'Candidate checkout must be clean' }

$api = Join-Path $repository 'apps/api'
$typescript = Join-Path $api 'node_modules/typescript'
$compiler = Join-Path $typescript 'bin/tsc'
$build = Join-Path (Split-Path $root -Parent) ("desktop-compile-" + [Guid]::NewGuid().ToString('N'))
if (Test-Path -LiteralPath $build) { throw 'Compiler output already exists' }
node $compiler -p (Join-Path $api 'tsconfig.build.json') --outDir $build --incremental false
if ($LASTEXITCODE -ne 0) { throw 'Candidate compilation failed' }

$nodeVersion = node -p process.versions.node
$files = @(
    'tools/update-manager-browser/catalog-preview.cjs',
    'tools/update-manager-browser/index.html',
    'tools/update-manager-desktop/Verify-Package.ps1',
    'docs/RELEASE-RECOVERY-PHASE3.4A.md'
)
$guide = 'docs/RELEASE-RECOVERY-PHASE3.4A.md'
if ($PilotCandidate -or $DevtestWebCandidate) { $OperationalCandidate = $true }
if ($OperationalCandidate) {
    $guide = if ($DevtestWebCandidate) { 'docs/RELEASE-ROLLBACK.md' } elseif ($PilotCandidate) { 'docs/RELEASE-RECOVERY-PHASE3.4D.md' } else { 'docs/RELEASE-RECOVERY-PHASE3.4C.md' }
    $files += @('tools/update-manager-browser/launcher.cjs', 'tools/update-manager-browser/launcher-graphical.cjs', $guide)
}
if (Test-Path -LiteralPath (Join-Path $repository 'tools/recovery-engine/cli.cjs') -PathType Leaf) {
    $files += @(git -C $repository ls-files -- tools/recovery-engine | Where-Object { $_ -notmatch '\.test\.cjs$' })
    if ($LASTEXITCODE -ne 0) { throw 'Recovery Engine runtime inventory unavailable' }
}
New-Item -ItemType Directory -Path $root | Out-Null
foreach ($file in $files) {
    $target = Join-Path $root $file
    New-Item -ItemType Directory -Path (Split-Path $target -Parent) -Force | Out-Null
    Copy-Item -LiteralPath (Join-Path $repository $file) -Destination $target
}
$dist = Join-Path $root 'apps/api/dist'
New-Item -ItemType Directory -Path $dist | Out-Null
foreach ($directory in @('update-manager','database','release')) {
    Get-ChildItem -LiteralPath (Join-Path $build $directory) -Recurse -File | Where-Object { $_.Extension -in @('.js','.json') } | ForEach-Object {
        $target = Join-Path $dist ([IO.Path]::GetRelativePath($build, $_.FullName))
        New-Item -ItemType Directory -Path (Split-Path $target -Parent) -Force | Out-Null
        Copy-Item -LiteralPath $_.FullName -Destination $target
    }
}
$checker = Join-Path $root 'apps/api/node_modules/typescript'
New-Item -ItemType Directory -Path (Join-Path $checker 'lib') | Out-Null
foreach ($file in @('package.json', 'LICENSE.txt', 'ThirdPartyNoticeText.txt', 'lib/typescript.js')) {
    Copy-Item -LiteralPath (Join-Path $typescript $file) -Destination (Join-Path $checker $file)
}
$runtimeArgs = @($api, (Split-Path $checker -Parent))
if ($OperationalCandidate) { $runtimeArgs += '--graphical' }
node (Join-Path $PSScriptRoot 'copy-preview-runtime.cjs') @runtimeArgs
if ($LASTEXITCODE -ne 0) { throw 'Candidate runtime dependencies incomplete' }

$archive = Join-Path $root 'candidate-source.zip'
$sources = @('apps/api','packages/contracts','tools/update-manager-browser','tools/update-manager-desktop',
    $guide,'package.json','pnpm-lock.yaml','pnpm-workspace.yaml','tsconfig.base.json')
if ($PilotCandidate) { $sources += @('.github/workflows/devtest-web-compatibility.yml','tools/devtest-web-evidence') }
if (Test-Path -LiteralPath (Join-Path $repository 'tools/recovery-engine/cli.cjs') -PathType Leaf) {
    $sources += @('tools/recovery-engine','docs/RECOVERY-ENGINE-PHASE2.md')
}
git -C $repository archive --format=zip --output=$archive $commit @sources
if ($LASTEXITCODE -ne 0) { throw 'Candidate Git archive failed' }

$inventory = @(Get-ChildItem -LiteralPath $root -Recurse -File | Sort-Object FullName | ForEach-Object {
    [ordered]@{
        path = [IO.Path]::GetRelativePath($root, $_.FullName)
        sha256 = (Get-FileHash -LiteralPath $_.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    }
})
$metadata = [ordered]@{
    schema = 1
    commit = $commit
    mode = if ($DevtestWebCandidate) { 'CANDIDATE_WEB_ONLY_SINGLE_CONFIRMATION' }
        elseif ($PilotCandidate) { 'CANDIDATE_CSS_PILOT_DISABLED_BY_DEFAULT' }
        elseif ($OperationalCandidate) { 'CANDIDATE_OPERATIONAL_CATALOG_READ_ONLY' } else { 'CANDIDATE_PREVIEW_ONLY' }
    authorizedToDeploy = $false
    nodeVersion = $nodeVersion
    files = $inventory
}
$metadata | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $root 'manifest.json') -Encoding utf8
& (Join-Path $PSScriptRoot 'Verify-Package.ps1') -PackagePath $root
Compress-Archive -Path (Join-Path $root '*') -DestinationPath $zip -CompressionLevel Optimal
Get-FileHash -LiteralPath $zip -Algorithm SHA256 | Select-Object Path, Hash
