#requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Preflight', 'Seal', 'Open')][string]$Stage,
    [Parameter(Mandatory)][string]$RunDirectory,
    [Parameter(Mandatory)][string]$CredentialId,
    [switch]$Manual
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

function Read-Receipt {
    param([string]$Name)
    $receipt = Get-Content -Raw -LiteralPath (Join-Path $directory "$Name.json") | ConvertFrom-Json
    if ($receipt.run -cne $run) { throw 'CUSTODY_RUN_MISMATCH' }
    $receipt
}

function Assert-CheckpointWindow {
    if ((Test-Path -LiteralPath (Join-Path $directory 'abort.ready')) -or
        (Test-Path -LiteralPath (Join-Path $directory 'custody-stopped.ready')) -or
        [DateTimeOffset]::UtcNow -ge $deadline) {
        throw 'CUSTODY_WINDOW_ENDED'
    }
}

try {
    Import-Module (Join-Path $PSScriptRoot 'ArchiveCustody.psm1') -Force
    $directory = (Get-Item -LiteralPath $RunDirectory).FullName
    $run = (Get-Content -Raw -LiteralPath (Join-Path $directory 'run.json') | ConvertFrom-Json).run
    if ($run -cnotmatch '\ADEVTEST-V24-[A-Za-z0-9-]{1,50}\z') { throw 'CUSTODY_RUN_MISMATCH' }
    $deadline = [DateTimeOffset]::Parse((Get-Content -Raw -LiteralPath (Join-Path $directory 'operator-deadline.utc')))
    Assert-CheckpointWindow
    $request = @{ Instance = 'Development/Test'; CredentialId = $CredentialId; Manual = $Manual }
    switch ($Stage) {
        'Preflight' {
            $request.Action = 'Check'
            $marker = 'custody.ready'
        }
        'Seal' {
            $null = Read-Receipt 'captured-before'
            if (!(Test-Path -LiteralPath (Join-Path $directory 'custody.ready'))) { throw 'CUSTODY_PREFLIGHT_REQUIRED' }
            $request.Action = 'Seal'
            $request.RunId = $run
            $request.ContainerId = (Read-Receipt 'lab-source').id
            $request.Directory = 'checkpoint-03-before'
            $request.Archive = 'sealed.7z'
            $marker = 'cipher-tested.ready'
        }
        'Open' {
            if (!(Test-Path -LiteralPath (Join-Path $directory 'download-imported.ready'))) { throw 'CUSTODY_DOWNLOAD_REQUIRED' }
            $download = Read-Receipt 'independent-before'
            $sealed = Read-Receipt 'sealed-before'
            if ($download.sha256 -cne $sealed.sha256 -or $download.bytes -ne $sealed.bytes) {
                throw 'CUSTODY_DOWNLOAD_MISMATCH'
            }
            $request.Action = 'Open'
            $request.RunId = $run
            $request.ContainerId = (Read-Receipt 'lab-restore').id
            $request.Directory = 'independent-03-before'
            $request.Archive = 'from-drive.7z'
            $marker = 'download-opened.ready'
        }
    }
    $markerPath = Join-Path $directory $marker
    if (Test-Path -LiteralPath $markerPath) { throw 'CUSTODY_STAGE_ALREADY_RECORDED' }
    $result = Invoke-BackupArchiveCustody @request
    Assert-CheckpointWindow
    $receiptFile = [IO.File]::Open($markerPath, 'CreateNew', 'Write', 'None')
    try {
        $stamp = [Text.Encoding]::ASCII.GetBytes([DateTimeOffset]::UtcNow.ToString('o'))
        $receiptFile.Write($stamp, 0, $stamp.Length)
        $receiptFile.Flush($true)
    } finally {
        $receiptFile.Dispose()
    }
    $result | ConvertTo-Json -Compress
} catch {
    $message = $_.Exception.Message
    if ($message -cnotmatch '\ACUSTODY_[A-Z_]+\z') { $message = 'CUSTODY_LOCAL_FAILURE' }
    [Console]::Error.WriteLine($message)
    exit 1
}
