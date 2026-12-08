#requires -Version 7.4
param([string]$ModulePath = (Join-Path $PSScriptRoot "ArchiveCustody.psm1"))
$ErrorActionPreference = 'Stop'
$module = Import-Module $ModulePath -PassThru -Force
$proof = & $module {
    $labels = @{
        'Development/Test' = 'bh.devtest.release'
        Commercial = 'bh.commercial.release'
        'Client Production' = 'bh.client.v23.prep'
    }
    $id = 'a' * 64
    $run = 'CUSTODY-ISOLATION-FIXTURE'
    $script:inspectFixture = @{
        id = $id; running = $true; rootReadOnly = $true; network = 'none'; logs = 'none'
        privileged = $false; ports = @{}; tmpfs = @{ '/ram' = 'rw' }
        mounts = @(@{ Type = 'bind'; Destination = '/kit.tar'; RW = $false })
        memory = 1024; memorySwap = 1024
    }
    function script:Invoke-CustodyDocker {
        param([string[]]$Arguments,[byte[]]$Password,[int]$Repetitions,[switch]$Inspect)
        if (!$Inspect -or $Password -or $Repetitions) { throw 'UNEXPECTED_CREDENTIAL_INPUT' }
        $script:inspectFixture | ConvertTo-Json -Compress -Depth 4
    }
    foreach ($instance in $labels.Keys) {
        $script:inspectFixture.labels = @{ 'bh.photo.kind' = 'source' }
        $script:inspectFixture.labels[$labels[$instance]] = $run
        Assert-CustodyContainer $instance 'Seal' $run $id
        foreach ($other in $labels.Keys | Where-Object { $_ -cne $instance }) {
            try {
                Assert-CustodyContainer $other 'Verify' $run $id
                throw 'INCOMPATIBLE_CONTAINER_ACCEPTED'
            } catch {
                if ($_.Exception.Message -cne 'CUSTODY_CONTAINER_UNSAFE') { throw }
            }
        }
        try {
            Assert-CustodyContainer $instance 'Open' $run $id
            throw 'WRONG_ROLE_ACCEPTED'
        } catch {
            if ($_.Exception.Message -cne 'CUSTODY_CONTAINER_UNSAFE') { throw }
        }
        $script:inspectFixture.labels['bh.photo.kind'] = 'restore'
        Assert-CustodyContainer $instance 'Open' $run $id
    }
    $script:inspectFixture.ports['5432/tcp'] = @(@{HostIp='127.0.0.1'; HostPort='15432'})
    $last = $labels.Keys | Where-Object { $script:inspectFixture.labels.ContainsKey($labels[$_]) }
    try {
        Assert-CustodyContainer $last 'Open' $run $id
        throw 'PORT_BINDING_ACCEPTED'
    } catch {
        if ($_.Exception.Message -cne 'CUSTODY_CONTAINER_UNSAFE') { throw }
    }
    [ordered]@{ syntheticMetadataOnly=$true; validatedInstances=3; wrongInstanceRejected=6; wrongRoleRejected=3; publishedPortRejected=$true }
}
$proof | ConvertTo-Json -Compress
