#Requires -Version 7.4
param(
    [Parameter(Mandatory)][ValidateSet('Count', 'Generate', 'Models')][string]$Operation,
    [Parameter(Mandatory)][ValidateRange(1, 120)][int]$TimeoutSeconds
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$VerbosePreference = 'SilentlyContinue'
$DebugPreference = 'SilentlyContinue'

function Require-PrivateFileSystemItem {
    param([IO.FileSystemInfo]$Item, [Security.Principal.SecurityIdentifier]$Identity, [switch]$Root)
    if (!$Item.Exists -or $Item.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) {
        throw 'CUSTODY_PATH_INVALID'
    }
    $acl = [IO.FileSystemAclExtensions]::GetAccessControl($Item)
    $rules = $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])
    if (!$acl.GetOwner([Security.Principal.SecurityIdentifier]).Equals($Identity) -or
        ($Root -and !$acl.AreAccessRulesProtected) -or !$rules.Count -or
        @($rules | Where-Object { !$_.IdentityReference.Equals($Identity) }).Count) {
        throw 'CUSTODY_ACL_INVALID'
    }
}

function Read-DevTestBearer {
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $profile = [Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
    if (![IO.Path]::IsPathFullyQualified($profile)) { throw 'WINDOWS_PROFILE_REQUIRED' }
    $dir = [IO.DirectoryInfo]::new((Join-Path $profile 'ReportTrackAI-DevTest-OpenAI'))
    for ($parent = $dir.Parent; $parent; $parent = $parent.Parent) {
        if ($parent.Exists -and $parent.Attributes.HasFlag([IO.FileAttributes]::ReparsePoint)) { throw 'CUSTODY_PATH_INVALID' }
    }
    Require-PrivateFileSystemItem $dir $identity -Root
    $file = [IO.FileInfo]::new((Join-Path $dir.FullName 'service-account.dpapi'))
    Require-PrivateFileSystemItem $file $identity
    if ($file.Length -lt 1 -or $file.Length -gt 8192) { throw 'CUSTODY_SIZE_INVALID' }
    $entropy = [Text.Encoding]::UTF8.GetBytes('CursuriSuportVital/OpenAI/v1/proj_OaLElekex5cQHcM4Op3Xg4jX/report-track-ai-devtest')
    $bytes = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($file.FullName), $entropy, 'CurrentUser')
    $token = [Security.SecureString]::new()
    try {
        if ($bytes.Length -lt 19 -or $bytes.Length -gt 515 -or $bytes[0] -ne 115 -or $bytes[1] -ne 107 -or
            $bytes[2] -ne 45 -or [Text.Encoding]::ASCII.GetString($bytes, 0, 9) -ceq 'sk-admin-') {
            throw 'CUSTODY_FORMAT_INVALID'
        }
        foreach ($byte in $bytes) {
            if ([char]$byte -cnotmatch '[A-Za-z0-9_-]') { throw 'CUSTODY_FORMAT_INVALID' }
            $token.AppendChar([char]$byte)
        }
        $token.MakeReadOnly()
        return $token
    } catch { $token.Dispose(); throw }
    finally { [Array]::Clear($bytes) }
}

function Output-Result {
    param([hashtable]$Result)
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    [Console]::Out.WriteLine(($Result | ConvertTo-Json -Compress -Depth 15))
}

$bearer = $null
try {
    if (!$IsWindows -or ![Console]::IsInputRedirected -or $env:AI_HELP_LOCAL_DEVTEST -cne 'true' -or
        $env:NODE_ENV -cne 'development' -or $env:DATA_STORE -cne 'postgres' -or
        $env:RAILWAY_PROJECT_ID -or $env:RAILWAY_ENVIRONMENT_ID) { throw 'LOCAL_EXECUTOR_REQUIRED' }
    $databaseUri = [Uri]::new($env:DATABASE_URL)
    if ($databaseUri.Scheme -cnotin 'postgresql', 'postgres' -or $databaseUri.Host -cne '127.0.0.1' -or
        $databaseUri.AbsolutePath -cne '/barrels_ai_help_devtest' -or
        $databaseUri.Query -or $databaseUri.Fragment) { throw 'LOCAL_DATABASE_REQUIRED' }
    [Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
    $inputText = [Console]::In.ReadToEnd()
    if ([Text.Encoding]::UTF8.GetByteCount($inputText) -gt 2500) { throw 'PAYLOAD_SIZE' }
    $argsBody = ConvertFrom-Json -InputObject $inputText -AsHashtable
    if ($argsBody.model -cnotmatch '\Agpt-6\.2-sol(?:-\d{4}-\d{2}-\d{2})?\z') { throw 'MODEL_INVALID' }
    $name = $argsBody.model
    if ($Operation -eq 'Models') {
        $path = '/v1/models'
        $verb = 'GET'
    } else {
        $verb = 'POST'
        if ($argsBody.input -isnot [string] -or $argsBody.instructions -isnot [string] -or
            $argsBody.reasoning.effort -cnotin 'low', 'medium', 'high', 'xhigh', 'max') { throw 'PAYLOAD_INVALID' }
        if ($Operation -eq 'Count') {
            if (@($argsBody.Keys | Where-Object { $_ -cnotin 'model', 'input', 'instructions', 'text', 'reasoning' }).Count) { throw 'PAYLOAD_FIELD' }
            $path = '/v1/responses/input_tokens'
        } else {
            if (@($argsBody.Keys | Where-Object { $_ -cnotin 'model', 'input', 'instructions', 'text', 'reasoning', 'store', 'service_tier', 'max_output_tokens', 'truncation' }).Count -or
                $argsBody.store -cne $false -or $argsBody.service_tier -cne 'default' -or $argsBody.truncation -cne 'disabled' -or
                $argsBody.max_output_tokens -ne 4096) { throw 'PAYLOAD_FIELD' }
            $path = '/v1/responses'
        }
    }

    $bearer = Read-DevTestBearer
    $requestArgs = @{
        Uri = "https://api.openai.com$path"; Method = $verb
        MaximumRetryCount = 0; MaximumRedirection = 0; SkipHttpErrorCheck = $true
        ConnectionTimeoutSeconds = $TimeoutSeconds; OperationTimeoutSeconds = $TimeoutSeconds
        Authentication = 'Bearer'; Token = $bearer
        Headers = @{
            'OpenAI-Organization' = 'org-PoaPJV9I9P65dZ6W3Lri8w23'
            'OpenAI-Project' = 'proj_OaLElekex5cQHcM4Op3Xg4jX'
            Accept = 'application/json'
        }
    }
    if ($verb -eq 'POST') {
        $requestArgs.ContentType = 'application/json; charset=utf-8'
        $requestArgs.Body = [Text.Encoding]::UTF8.GetBytes($inputText)
    }
    $response = Invoke-WebRequest @requestArgs
    $result = @{ http = [int]$response.StatusCode; body = $null }
    $requestReference = [string]($response.Headers['x-request-id'] | Select-Object -First 1)
    if ($requestReference -cmatch '\Areq_[a-zA-Z0-9]{8,100}\z') { $result.requestReference = $requestReference }
    if ($result.http -eq 200) {
        $json = ConvertFrom-Json -InputObject $response.Content -AsHashtable
        if ($Operation -eq 'Models') { $result.body = @{ visible = $name -cin @($json.data | ForEach-Object { $_.id }) } }
        elseif ($Operation -eq 'Count') { $result.body = @{ input_tokens = $json.input_tokens } }
        else {
            $result.body = @{
                model = $json.model; status = $json.status; service_tier = $json.service_tier
                incomplete_details = $json.incomplete_details; usage = $json.usage
                output = @($json.output | Where-Object { $_.type -ceq 'message' -and $_.role -ceq 'assistant' } | ForEach-Object {
                    @{ type = 'message'; role = 'assistant'; content = @($_.content | Where-Object { $_.type -ceq 'output_text' } | ForEach-Object {
                        @{ type = 'output_text'; text = $_.text }
                    }) }
                })
            }
        }
    }
    Output-Result $result
} catch [System.TimeoutException] {
    Output-Result @{ timeout = $true }
    exit 1
} catch {
    Output-Result @{ unavailable = $true }
    exit 1
} finally {
    if ($bearer) { $bearer.Dispose() }
}
