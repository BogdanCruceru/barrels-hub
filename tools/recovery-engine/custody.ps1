[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidatePattern('^[a-z][a-z0-9_]{2,29}$')][string]$Id,
    [Parameter(Mandatory)][ValidateSet('development-test', 'commercial', 'client-production')][string]$Profile,
    [Parameter(Mandatory)][ValidateSet('22', '23')][string]$Version,
    [Parameter(Mandatory)][ValidateSet('protected', 'periodic')][string]$Purpose,
    [ValidatePattern('^[a-f0-9]{64}$')][string]$ReleaseManifestDigest,
    [ValidateSet('run', 'evidence')][string]$Action = 'run',
    [string]$ManifestPath
)

$ErrorActionPreference = 'Stop'
if ([Threading.Thread]::CurrentThread.GetApartmentState() -ne 'STA') { throw 'LAB_CUSTODY_REQUIRES_STA' }

# Only the caller-selected release manifest is read. It can supply neither a command nor an endpoint.
$manifest = $null
if ($Action -eq 'evidence') {
    if (!$ManifestPath -or !$ReleaseManifestDigest) { throw 'LAB_RELEASE_MANIFEST' }
    $item = Get-Item -LiteralPath $ManifestPath
    if ($item.PSIsContainer -or $item.Length -gt 1MB) { throw 'LAB_RELEASE_MANIFEST' }
    $manifest = Get-Content -LiteralPath $item.FullName -Raw -Encoding UTF8
}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$form = New-Object Windows.Forms.Form
$form.Text = 'Recovery Engine - synthetic laboratory password'
$form.StartPosition = 'CenterScreen'
$form.ClientSize = New-Object Drawing.Size(465, 225)
$form.TopMost = $true
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.MinimizeBox = $false

$label = New-Object Windows.Forms.Label
$label.Text = 'Use a fictitious laboratory password only.'
$label.SetBounds(18, 12, 424, 20)
$password = New-Object Windows.Forms.TextBox
$confirmation = New-Object Windows.Forms.TextBox
foreach ($box in @($password, $confirmation)) {
    $box.UseSystemPasswordChar = $true
    $box.MaxLength = 255
}
$passwordLabel = New-Object Windows.Forms.Label
$passwordLabel.Text = 'Password'
$passwordLabel.SetBounds(18, 39, 424, 20)
$password.SetBounds(18, 61, 428, 24)
$confirmationLabel = New-Object Windows.Forms.Label
$confirmationLabel.Text = 'Confirm password'
$confirmationLabel.SetBounds(18, 95, 424, 20)
$confirmation.SetBounds(18, 117, 428, 24)
$confirmButton = New-Object Windows.Forms.Button
$confirmButton.Text = 'Confirm'
$confirmButton.SetBounds(250, 175, 94, 31)
$cancel = New-Object Windows.Forms.Button
$cancel.Text = 'Cancel'
$cancel.DialogResult = [Windows.Forms.DialogResult]::Cancel
$cancel.SetBounds(352, 175, 94, 31)
$form.AcceptButton = $confirmButton
$form.CancelButton = $cancel
$form.Controls.AddRange(@($label, $passwordLabel, $password, $confirmationLabel, $confirmation, $confirmButton, $cancel))
$confirmButton.Add_Click({
    if ($password.Text.Length -eq 0 -or ![string]::Equals($password.Text, $confirmation.Text, [StringComparison]::Ordinal)) {
        $label.Text = 'Enter the same fictitious value in both boxes.'
        return
    }
    $form.DialogResult = [Windows.Forms.DialogResult]::OK
    $form.Close()
})

$packet = $null
$credentials = $null
$child = $null
try {
    if ($form.ShowDialog() -ne [Windows.Forms.DialogResult]::OK) {
        Write-Output '{"mode":"SYNTHETIC_RECOVERY_LAB","status":"BLOCKED","authorizedToDeploy":false,"execution":"NOT_EXECUTED","liveEligibility":"NOT_EVALUATED","checks":[{"id":"custody","status":"BLOCKED","code":"LAB_CUSTODY_CLOSED"}]}'
        exit 1
    }
    $credentials = @{ state = 'CONFIRMED'; password = $password.Text; confirmation = $confirmation.Text } | ConvertTo-Json -Compress
    if ($Action -eq 'evidence') {
        $packet = '{"custody":' + $credentials + ',"manifest":' + $manifest.Trim() + '}'
    } else {
        $packet = $credentials
    }
    $password.Clear()
    $confirmation.Clear()
    $cli = Join-Path $PSScriptRoot 'cli.cjs'
    $start = New-Object Diagnostics.ProcessStartInfo
    $start.FileName = Join-Path $env:ProgramFiles 'nodejs\node.exe'
    $start.Arguments = ('"{0}" {1} {2} {3} {4} {5} {6}' -f $cli, $Action, $Id, $Profile, $Version, $Purpose, $ReleaseManifestDigest).Trim()
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $start.RedirectStandardInput = $true
    $start.RedirectStandardOutput = $true
    $start.EnvironmentVariables.Clear()
    foreach ($name in @('PATH','SystemRoot','WINDIR','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP','ProgramFiles','ProgramData','ProgramW6432','ProgramFiles(x86)')) {
        $value = [Environment]::GetEnvironmentVariable($name)
        if ($value) { $start.EnvironmentVariables[$name] = $value }
    }
    if ($start.PSObject.Properties.Name -contains 'StandardInputEncoding') {
        $start.StandardInputEncoding = New-Object Text.UTF8Encoding($false)
    }
    $child = [Diagnostics.Process]::Start($start)
    # Write UTF-8 bytes directly for Windows PowerShell 5 as well as PowerShell 7.
    $bytes = [Text.Encoding]::UTF8.GetBytes($packet)
    try {
        $child.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length)
        $child.StandardInput.BaseStream.Flush()
    } finally {
        [Array]::Clear($bytes, 0, $bytes.Length)
        $child.StandardInput.Close()
        $credentials = $null
        $packet = $null
    }
    $output = $child.StandardOutput.ReadToEnd()
    $child.WaitForExit()
    Write-Output $output
    exit $child.ExitCode
} finally {
    $password.Clear()
    $confirmation.Clear()
    $form.Dispose()
    if ($child) { $child.Dispose() }
    $credentials = $null
    $packet = $null
}
