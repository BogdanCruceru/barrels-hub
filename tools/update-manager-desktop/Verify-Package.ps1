param([Parameter(Mandatory = $true)][string]$PackagePath)
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path -LiteralPath $PackagePath).Path.TrimEnd('\')
$rootItem = Get-Item -LiteralPath $root -Force
if (($rootItem.Attributes -band [IO.FileAttributes]::ReparsePoint) -or @(Get-ChildItem -LiteralPath $root -Directory -Recurse -Force | Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint }).Count -ne 0) { throw 'Package reparse point rejected' }
$manifestPath = Join-Path $root 'manifest.json'
if ((Get-Item -LiteralPath $manifestPath -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Manifest reparse point rejected' }
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
if ($manifest.schema -ne 1 -or $manifest.commit -cnotmatch '^[0-9a-f]{40}$' -or @($manifest.files).Count -eq 0) { throw 'Invalid manifest' }
$seen = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
foreach ($entry in $manifest.files) {
    $name = [string]$entry.path
    if ($name -notmatch '^(?:@?[a-zA-Z0-9_.-]+\\)*[a-zA-Z0-9_.-]+$' -or ($name -split '\\') -contains '..' -or ($name -split '\\') -contains '.' -or $name -eq 'manifest.json' -or -not $seen.Add($name) -or $entry.sha256 -cnotmatch '^[a-f0-9]{64}$') { throw 'Invalid manifest entry' }
    $file = Join-Path $root $name
    $item = Get-Item -LiteralPath $file -Force
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -cne $entry.sha256) { throw 'Package integrity check failed' }
}
$all = @(Get-ChildItem -LiteralPath $root -File -Recurse -Force | Where-Object { $_.FullName -ne $manifestPath })
if ($all.Count -ne $seen.Count) { throw 'Unexpected package files' }
foreach ($file in $all) { if (-not $seen.Contains($file.FullName.Substring($root.Length + 1))) { throw 'Unexpected package file' } }
Write-Output "PACKAGE_INTEGRITY_OK $($manifest.commit)"
