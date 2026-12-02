"use strict";

// Fixed inline Windows commands. The policy and ACLs of existing directories stay intact.
module.exports = String.raw`
$ErrorActionPreference = 'Stop'
try {
    [Console]::InputEncoding = [Text.Encoding]::UTF8
    $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
    $owner = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $allowed = @($owner.Value, 'S-1-5-18', 'S-1-5-32-544')
    $sidType = [Security.Principal.SecurityIdentifier]
    $inherit = [Security.AccessControl.InheritanceFlags]'ContainerInherit, ObjectInherit'
    function Confirm-Path([string]$Path) {
        $current = [IO.Path]::GetFullPath($Path)
        for (;;) {
            $item = Get-Item -LiteralPath $current -Force
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'LAB_WINDOWS_REPARSE_POINT' }
            $parent = [IO.Path]::GetDirectoryName($current)
            if (!$parent -or $parent -eq $current) { break }
            $current = $parent
        }
    }

    if ($request.create -eq $true) {
        Confirm-Path ([IO.Path]::GetDirectoryName($request.root))
        if (!(Test-Path -LiteralPath $request.root)) {
            $acl = New-Object Security.AccessControl.DirectorySecurity
            $acl.SetOwner($owner)
            $acl.SetAccessRuleProtection($true, $false)
            foreach ($value in $allowed) {
                $sid = New-Object Security.Principal.SecurityIdentifier($value)
                $rule = New-Object Security.AccessControl.FileSystemAccessRule(
                    $sid, 'FullControl', $inherit, 'None', 'Allow')
                $acl.AddAccessRule($rule)
            }
            $null = [IO.Directory]::CreateDirectory($request.root, $acl)
        }
    }

    $paths = [Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)
    $null = $paths.Add($request.root)
    foreach ($target in @($request.targets)) {
        $entry = $target
        while ($entry -and $entry -ne $request.root) {
            $null = $paths.Add($entry)
            $entry = [IO.Path]::GetDirectoryName($entry)
        }
        if ($entry -ne $request.root) { throw 'LAB_WINDOWS_PATH_UNVERIFIABLE' }
    }
    foreach ($entry in $paths) {
        Confirm-Path $entry
        $acl = Get-Acl -LiteralPath $entry
        if (($entry -eq $request.root -and !$acl.AreAccessRulesProtected) -or
            ($acl.GetOwner($sidType).Value -notin $allowed)) { throw 'LAB_WINDOWS_DACL' }
        $contributing = @($acl.GetAccessRules($true, $true, $sidType))
        if (!$contributing.Count) { throw 'LAB_WINDOWS_DACL' }
        foreach ($rule in $contributing) {
            if ($rule.AccessControlType -ne 'Allow' -or
                $rule.IdentityReference.Value -notin $allowed) { throw 'LAB_WINDOWS_DACL' }
        }
        if ($entry -eq $request.root) {
            foreach ($value in $allowed) {
                $full = $contributing | Where-Object {
                    $_.IdentityReference.Value -eq $value -and
                    $_.FileSystemRights -eq [Security.AccessControl.FileSystemRights]::FullControl -and
                    $_.InheritanceFlags -eq $inherit -and $_.PropagationFlags -eq 'None'
                }
                if (!$full) { throw 'LAB_WINDOWS_DACL' }
            }
        }
    }
    [Console]::Out.Write('OK')
} catch {
    $code = $_.Exception.Message
    if ($code -notin @('LAB_WINDOWS_REPARSE_POINT', 'LAB_WINDOWS_DACL')) { $code = 'LAB_WINDOWS_PATH_UNVERIFIABLE' }
    [Console]::Out.Write($code)
    exit 1
}
`;
