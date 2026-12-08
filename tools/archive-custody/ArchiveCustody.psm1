Set-StrictMode -Version Latest

$script:instanceSlugs = @{
    'Development/Test' = 'development-test'
    'Commercial' = 'commercial'
    'Client Production' = 'client-production'
}
$script:utf8 = [Text.UTF8Encoding]::new($false, $true)
$script:profile = [Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
$script:vault = Join-Path $script:profile 'BarrelHub/ArchiveCustody'
$script:docker = Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'Docker/Docker/resources/bin/docker.exe'
$script:dockerEndpoint = 'npipe:////./pipe/dockerDesktopLinuxEngine'

function Get-CustodySlot {
    param([string]$Instance, [string]$CredentialId)

    if (!$script:instanceSlugs.ContainsKey($Instance) -or $CredentialId -cnotmatch '\A[a-z0-9][a-z0-9-]{0,62}\z') {
        throw 'CUSTODY_SELECTION_INVALID'
    }
    $slot = "$($script:instanceSlugs[$Instance])-$CredentialId"
    @{
        Path = Join-Path $script:vault "$slot.dpapi"
        Context = $script:utf8.GetBytes("BarrelHub/ArchiveCustody/v1/$($script:instanceSlugs[$Instance])/$CredentialId")
    }
}

function Assert-PlainPath {
    param([IO.FileSystemInfo]$Item, [bool]$Directory)
    if ($Item.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint) -or
        $Item.Attributes.HasFlag([IO.FileAttributes]::Directory) -ne $Directory) {
        throw 'CUSTODY_PATH_INVALID'
    }
}

function Assert-PrivateOwner {
    param([IO.FileSystemInfo]$Item, [Security.Principal.SecurityIdentifier]$Identity, [switch]$VaultRoot)
    $acl = [IO.FileSystemAclExtensions]::GetAccessControl($Item)
    $rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
    if (!$acl.GetOwner([Security.Principal.SecurityIdentifier]).Equals($Identity) -or
        ($VaultRoot -and !$acl.AreAccessRulesProtected) -or !$rules.Count -or
        @($rules | Where-Object { !$_.IdentityReference.Equals($Identity) }).Count) {
        throw 'CUSTODY_ACL_INVALID'
    }
}

function Get-CustodyVault {
    param([switch]$Create)

    $identity = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $vaultDir = [IO.DirectoryInfo]::new($script:vault)
    $parents = [Collections.Generic.Stack[IO.DirectoryInfo]]::new()
    for ($parent = $vaultDir.Parent; $parent; $parent = $parent.Parent) {
        $parents.Push($parent)
    }
    foreach ($parent in $parents) {
        if ($parent.Exists) { Assert-PlainPath $parent $true }
    }
    if (!$vaultDir.Exists) {
        if (!$Create) { throw 'CUSTODY_NOT_AVAILABLE' }
        $acl = [Security.AccessControl.DirectorySecurity]::new()
        $acl.SetOwner($identity)
        $acl.SetAccessRuleProtection($true, $false)
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
            $identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow'
        ))
        $vaultDir = [IO.FileSystemAclExtensions]::CreateDirectory($acl, $script:vault)
    }
    Assert-PlainPath $vaultDir $true
    Assert-PrivateOwner $vaultDir $identity -VaultRoot
    $identity
}

function Get-CustodyRecord {
    param([string]$Path, [Security.Principal.SecurityIdentifier]$Identity)
    $record = [IO.FileInfo]::new($Path)
    if (!$record.Exists) { throw 'CUSTODY_NOT_AVAILABLE' }
    Assert-PlainPath $record $false
    Assert-PrivateOwner $record $Identity
    if ($record.Length -lt 1 -or $record.Length -gt 8192) { throw 'CUSTODY_RECORD_INVALID' }
    $record
}

function Write-CustodySecret {
    param([hashtable]$Slot, [byte[]]$Password)

    $null = Get-CustodyVault -Create
    $cipher = [Security.Cryptography.ProtectedData]::Protect($Password, $Slot.Context, 'CurrentUser')
    $temp = Join-Path $script:vault ("." + [guid]::NewGuid().ToString('N') + '.dpapi')
    $created = $false
    try {
        $stream = [IO.File]::Open($temp, 'CreateNew', 'Write', 'None')
        $created = $true
        try {
            $stream.Write($cipher, 0, $cipher.Length)
            $stream.Flush($true)
        } finally {
            $stream.Dispose()
        }
        try {
            [IO.File]::Move($temp, $Slot.Path)
        } catch [IO.IOException] {
            if ([IO.File]::Exists($Slot.Path)) { throw 'CUSTODY_SLOT_EXISTS' }
            throw
        }
    } finally {
        if ($created) { [IO.File]::Delete($temp) }
    }
}

function Read-CustodySecret {
    param([hashtable]$Slot)

    $record = Get-CustodyRecord $Slot.Path (Get-CustodyVault)
    try {
        return ,([Security.Cryptography.ProtectedData]::Unprotect(
            [IO.File]::ReadAllBytes($record.FullName), $Slot.Context, 'CurrentUser'
        ))
    } catch [Security.Cryptography.CryptographicException] {
        throw 'CUSTODY_NOT_AVAILABLE'
    }
}

function ConvertFrom-CustodySecureString {
    param([Security.SecureString]$Secret)

    if ($Secret.Length -lt 1 -or $Secret.Length -gt 255) { throw 'CUSTODY_PASSWORD_FORMAT' }
    $chars = [char[]]::new($Secret.Length)
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Secret)
    try {
        [Runtime.InteropServices.Marshal]::Copy($ptr, $chars, 0, $chars.Length)
        if ($chars -contains [char]0 -or $chars -contains [char]10 -or $chars -contains [char]13) {
            throw 'CUSTODY_PASSWORD_FORMAT'
        }
        return ,($script:utf8.GetBytes($chars))
    } finally {
        [Array]::Clear($chars)
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
    }
}

function Read-CustodyForm {
    param([string]$Instance, [string]$CredentialId, [switch]$ConfirmTwice, [scriptblock]$OnShown)

    if ([Threading.Thread]::CurrentThread.GetApartmentState() -ne 'STA' -or ![Environment]::UserInteractive) {
        throw 'CUSTODY_INTERACTIVE_SESSION_REQUIRED'
    }
    Add-Type -AssemblyName PresentationFramework
    $window = [Windows.Window]::new()
    $window.Title = 'Parola arhivei de backup'
    $window.WindowStartupLocation = 'CenterScreen'
    $window.ResizeMode = 'NoResize'
    $window.SizeToContent = 'Height'
    $window.Width = 480
    $window.Topmost = $true
    $panel = [Windows.Controls.StackPanel]::new()
    $panel.Margin = [Windows.Thickness]::new(16)
    $window.Content = $panel
    $label = [Windows.Controls.TextBlock]::new()
    $label.Text = "$Instance · $CredentialId"
    $label.TextWrapping = 'Wrap'
    [void]$panel.Children.Add($label)
    $boxes = for ($index = 0; $index -lt (1 + [int]$ConfirmTwice.IsPresent); $index++) {
        $box = [Windows.Controls.PasswordBox]::new()
        $box.MaxLength = 255
        $box.Margin = [Windows.Thickness]::new(0, 10, 0, 0)
        $box.ToolTip = if ($index -eq 0) { 'Parola arhivei' } else { 'Repetă parola arhivei' }
        [void]$panel.Children.Add($box)
        $box
    }
    $first = @($boxes)[0]
    $again = if ($ConfirmTwice) { @($boxes)[1] }
    $submit = [Windows.Controls.Button]::new()
    $submit.Content = 'Confirmă local'
    $submit.IsDefault = $true
    $submit.Margin = [Windows.Thickness]::new(0, 12, 0, 0)
    [void]$panel.Children.Add($submit)
    $result = @{ Password = $null }
    $convert = ${function:ConvertFrom-CustodySecureString}
    $submit.Add_Click({
        $firstSecure = $first.SecurePassword
        $againSecure = if ($again) { $again.SecurePassword }
        $firstBytes = $null
        $againBytes = $null
        try {
            $firstBytes = & $convert $firstSecure
            if ($againSecure) {
                $againBytes = & $convert $againSecure
                if (![Linq.Enumerable]::SequenceEqual([byte[]]$firstBytes, [byte[]]$againBytes)) {
                    $label.Text = 'Cele două parole trebuie să coincidă.'
                    return
                }
            }
            $result.Password = $firstBytes
            $firstBytes = $null
            $window.DialogResult = $true
        } catch {
            $label.Text = 'Introdu o parolă validă.'
        } finally {
            $firstSecure.Dispose()
            if ($againSecure) { $againSecure.Dispose() }
            if ($firstBytes) { [Array]::Clear($firstBytes) }
            if ($againBytes) { [Array]::Clear($againBytes) }
        }
    }.GetNewClosure())
    $window.Add_Loaded({ [void]$first.Focus() }.GetNewClosure())
    if ($OnShown) {
        $window.Add_ContentRendered({ & $OnShown $first $again $submit }.GetNewClosure())
    }
    try {
        if ($window.ShowDialog() -ne $true -or !$result.Password) { throw 'CUSTODY_CANCELLED' }
        return ,$result.Password
    } finally {
        foreach ($box in $boxes) { $box.Clear() }
    }
}

function Invoke-CustodyDocker {
    param([string[]]$Arguments, [byte[]]$Password, [int]$Repetitions, [switch]$Inspect)

    $info = [Diagnostics.ProcessStartInfo]::new($script:docker)
    $info.UseShellExecute = $false
    $info.CreateNoWindow = $true
    $info.RedirectStandardInput = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $info.StandardInputEncoding = $script:utf8
    $info.Environment.Clear()
    foreach ($name in 'SystemRoot', 'SystemDrive', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP') {
        $value = [Environment]::GetEnvironmentVariable($name)
        if ($value) { $info.Environment[$name] = $value }
    }
    foreach ($argument in (@('--host', $script:dockerEndpoint) + $Arguments)) { $info.ArgumentList.Add($argument) }
    $process = [Diagnostics.Process]::Start($info)
    try {
        $stdout = if ($Inspect) { $process.StandardOutput.ReadToEndAsync() } else {
            $process.StandardOutput.BaseStream.CopyToAsync([IO.Stream]::Null)
        }
        $stderr = $process.StandardError.BaseStream.CopyToAsync([IO.Stream]::Null)
        $inputStream = $process.StandardInput.BaseStream
        try {
            for ($line = 0; $line -lt $Repetitions; $line++) {
                $inputStream.Write($Password, 0, $Password.Length)
                $inputStream.WriteByte(10)
            }
        } finally {
            $process.StandardInput.Close()
        }
        $timeout = if ($Inspect) { 8000 } else { 90000 }
        if (!$process.WaitForExit($timeout)) { throw 'CUSTODY_CODEC_TIMEOUT' }
        if ($Inspect) {
            $output = $stdout.GetAwaiter().GetResult()
        } else {
            [void]$stdout.GetAwaiter().GetResult()
        }
        [void]$stderr.GetAwaiter().GetResult()
        if ($process.ExitCode -ne 0) {
            if ($Inspect) { throw 'CUSTODY_CONTAINER_UNAVAILABLE' }
            throw 'CUSTODY_CODEC_REJECTED'
        }
        if ($Inspect) { return $output }
    } finally {
        try {
            if (!$process.HasExited) { $process.Kill($true); [void]$process.WaitForExit(3000) }
        } finally {
            $process.Dispose()
        }
    }
}

function Assert-CustodyContainer {
    param([string]$Instance, [string]$Action, [string]$RunId, [string]$ContainerId)

    $format = '{"id":{{json .Id}},"running":{{json .State.Running}},"labels":{{json .Config.Labels}},"rootReadOnly":{{json .HostConfig.ReadonlyRootfs}},"network":{{json .HostConfig.NetworkMode}},"logs":{{json .HostConfig.LogConfig.Type}},"tmpfs":{{json .HostConfig.Tmpfs}},"mounts":{{json .Mounts}},"ports":{{json .HostConfig.PortBindings}},"privileged":{{json .HostConfig.Privileged}},"memory":{{json .HostConfig.Memory}},"memorySwap":{{json .HostConfig.MemorySwap}}}'
    $container = Invoke-CustodyDocker @('inspect', '--type', 'container', '--format', $format, $ContainerId) -Inspect |
        ConvertFrom-Json -AsHashtable
    $label = switch ($Instance) {
        'Development/Test' { 'bh.devtest.release' }
        'Commercial' { 'bh.commercial.release' }
        'Client Production' { 'bh.client.v23.prep' }
    }
    $role = $container.labels['bh.photo.kind']
    if ($container.id -cne $ContainerId -or !$container.running -or !$container.rootReadOnly -or
        $container.network -ne 'none' -or $container.logs -ne 'none' -or $container.privileged -or
        ($null -ne $container.ports -and $container.ports.Count -ne 0) -or $container.memory -le 0 -or $container.memorySwap -ne $container.memory -or
        !$container.tmpfs['/ram'] -or $container.labels[$label] -cne $RunId -or
        $role -notin 'source', 'restore' -or ($Action -eq 'Seal' -and $role -ne 'source') -or
        ($Action -eq 'Open' -and $role -ne 'restore') -or
        @($container.mounts | Where-Object {
            $_.Type -ne 'tmpfs' -and ($_.Type -ne 'bind' -or $_.RW -or
                $_.Destination -notin '/stock-config.tar', '/kit.tar')
        }).Count) {
        throw 'CUSTODY_CONTAINER_UNSAFE'
    }
}

function Invoke-CustodyArchive {
    param(
        [string]$Action, [string]$Instance, [string]$RunId, [string]$ContainerId,
        [string]$Directory, [string]$Archive, [byte[]]$Password
    )

    Assert-CustodyContainer $Instance $Action $RunId $ContainerId
    $path = "/ram/$Directory"
    # The shell receives only paths. The binary receives the password through its no-echo input.
    $scriptText = @'
umask 077
action=$1
work=$2
archive=$3
test -d "$work" && test ! -L "$work" || exit 1
case "$action" in
  Seal)
    test -d "$work/payload" && test ! -L "$work/payload" || exit 1
    test ! -e "$archive" && test ! -L "$archive" || exit 1
    stage=$(mktemp -d "$work/.seal-XXXXXX")
    trap 'rm -rf -- "$stage"' EXIT
    cd "$work/payload"
    /tools/rt-codec a -t7z -mhe=on -mx=1 -mmt=2 -ms=off -p "$stage/archive.7z" .
    ln -T -- "$stage/archive.7z" "$archive"
    ;;
  Verify)
    test -f "$archive" && test ! -L "$archive" || exit 1
    exec /tools/rt-codec t "$archive"
    ;;
  Open)
    test -f "$archive" && test ! -L "$archive" || exit 1
    test ! -L "$work/payload" || exit 1
    stage=$(mktemp -d "$work/.open-XXXXXX")
    trap 'rm -rf -- "$stage"' EXIT
    cd "$stage"
    /tools/rt-codec x -y "$archive"
    test -z "$(find . -type l -print -quit)" || exit 1
    if test -d "$work/payload"; then rmdir "$work/payload"; fi
    mv -T -- "$stage" "$work/payload"
    ;;
  *) exit 1 ;;
esac
'@
    $scriptText = $scriptText.Replace([string][char]13, '')
    $repeat = if ($Action -eq 'Seal') { 2 } else { 1 }
    Invoke-CustodyDocker @('exec', '-i', $ContainerId, '/bin/sh', '-ec', $scriptText,
        'archive-custody', $Action, $path, "$path/$Archive") $Password $repeat
}

function Invoke-BackupArchiveCustody {
    [CmdletBinding(SupportsShouldProcess, ConfirmImpact = 'High')]
    param(
        [Parameter(Mandatory)][ValidateSet('Configure', 'Check', 'Seal', 'Verify', 'Open', 'Revoke')][string]$Action,
        [Parameter(Mandatory)][ValidateSet('Development/Test', 'Commercial', 'Client Production')][string]$Instance,
        [Parameter(Mandatory)][string]$CredentialId,
        [ValidatePattern('\A[A-Za-z0-9][A-Za-z0-9-]{0,63}\z')][string]$RunId,
        [ValidatePattern('\A[a-f0-9]{64}\z')][string]$ContainerId,
        [ValidatePattern('\A[a-z0-9][a-z0-9-]{0,63}\z')][string]$Directory,
        [ValidatePattern('\A[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}\.7z\z')][string]$Archive,
        [switch]$Manual
    )

    $slot = Get-CustodySlot $Instance $CredentialId
    $operation = $Action -in 'Seal', 'Verify', 'Open'
    if (($operation -and (!$RunId -or !$ContainerId -or !$Directory -or !$Archive)) -or ($Manual -and !$operation -and $Action -ne 'Check')) {
        throw 'CUSTODY_ARGUMENTS_INVALID'
    }
    $password = $null
    try {
        switch ($Action) {
            'Configure' {
                if ([IO.File]::Exists($slot.Path)) { throw 'CUSTODY_SLOT_EXISTS' }
                $password = Read-CustodyForm $Instance $CredentialId -ConfirmTwice
                Write-CustodySecret $slot $password
            }
            'Revoke' {
                $record = Get-CustodyRecord $slot.Path (Get-CustodyVault)
                if (!$PSCmdlet.ShouldProcess("$Instance · $CredentialId", 'Remove the local DPAPI copy')) { return }
                [IO.File]::Delete($record.FullName)
            }
            default {
                $password = if ($Manual) {
                    Read-CustodyForm $Instance $CredentialId -ConfirmTwice:($Action -eq 'Seal')
                } else {
                    Read-CustodySecret $slot
                }
                if ($operation) {
                    Invoke-CustodyArchive $Action $Instance $RunId $ContainerId $Directory $Archive $password
                    if ($Action -eq 'Seal') {
                        Invoke-CustodyArchive 'Verify' $Instance $RunId $ContainerId $Directory $Archive $password
                    }
                }
            }
        }
        [pscustomobject]@{
            action = $Action
            instance = $Instance
            credentialId = $CredentialId
            mode = if ($Manual) { 'manual' } else { 'DPAPI-CurrentUser' }
            status = 'PASS'
        }
    } finally {
        if ($password) { [Array]::Clear($password) }
    }
}

Export-ModuleMember -Function Invoke-BackupArchiveCustody
