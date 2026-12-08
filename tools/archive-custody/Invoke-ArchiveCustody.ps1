#requires -Version 7.4
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateSet('Configure', 'Check', 'Seal', 'Verify', 'Open', 'Revoke')][string]$Action,
    [Parameter(Mandatory)][ValidateSet('Development/Test', 'Commercial', 'Client Production')][string]$Instance,
    [Parameter(Mandatory)][string]$CredentialId,
    [string]$RunId,
    [string]$ContainerId,
    [string]$Directory,
    [string]$Archive,
    [switch]$Manual
)

$ErrorActionPreference = 'Stop'
try {
    Import-Module (Join-Path $PSScriptRoot 'ArchiveCustody.psm1') -Force
    Invoke-BackupArchiveCustody @PSBoundParameters | ConvertTo-Json -Compress
} catch {
    $message = $_.Exception.Message
    if ($message -cnotmatch '\ACUSTODY_[A-Z_]+\z') { $message = 'CUSTODY_LOCAL_FAILURE' }
    [Console]::Error.WriteLine($message)
    exit 1
}
