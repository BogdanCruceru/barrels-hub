#Requires -Version 7.4
param(
    [Parameter(Mandatory)][ValidateSet('Count', 'Generate', 'Models', 'CountRoute', 'Route', 'CountSynthesis', 'Synthesize', 'CountSemantic', 'GenerateSemantic')][string]$Operation,
    [Parameter(Mandatory)][ValidateRange(1, 120)][int]$TimeoutSeconds,
    [switch]$GuardedDispatch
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
    $inputText = if ($GuardedDispatch) { [Console]::In.ReadLine() } else { [Console]::In.ReadToEnd() }
    $phaseThree = $Operation -cin 'CountRoute', 'Route', 'CountSynthesis', 'Synthesize'
    $semantic = $Operation -cin 'CountSemantic', 'GenerateSemantic'
    $isCount = $Operation -cin 'Count', 'CountRoute', 'CountSynthesis', 'CountSemantic'
    $synthesis = $Operation -cin 'CountSynthesis', 'Synthesize'
    $byteLimit = if ($semantic) { 48000 } elseif ($synthesis) { 16384 } elseif ($phaseThree) { 8192 } else { 2500 }
    if ([Text.Encoding]::UTF8.GetByteCount($inputText) -gt $byteLimit) { throw 'PAYLOAD_SIZE' }
    $argsBody = ConvertFrom-Json -InputObject $inputText -AsHashtable
    if ($argsBody.model -cnotmatch '\Agpt-6\.2-sol(?:-\d{4}-\d{2}-\d{2})?\z') { throw 'MODEL_INVALID' }
    $name = $argsBody.model
    if ($Operation -eq 'Models') {
        $path = '/v1/models'
        $verb = 'GET'
    } elseif ($semantic) {
        if (!$GuardedDispatch -or $env:AI_HELP_V3_ENABLED -cne 'true' -or
            $env:AI_HELP_PHASE3_LOCAL -cne 'true' -or $env:AI_HELP_EXPECTED_PHASE3_CAP_NANOS -cne '5000000000' -or
            $name -cne 'gpt-6.2-sol' -or $argsBody.reasoning.effort -cne 'high' -or
            $argsBody.parallel_tool_calls -cne $false -or $argsBody.tool_choice -cnotin 'auto','none' -or
            $argsBody.input -isnot [array] -or $argsBody.input.Count -notin 2..16 -or
            $argsBody.input[0].role -cne 'developer' -or $argsBody.input[1].role -cne 'user' -or
            $argsBody.text.format.name -cne 'operational_analysis_v3' -or $argsBody.text.format.strict -cne $true) {
            throw 'SEMANTIC_PROFILE'
        }
        foreach ($item in @($argsBody.input | Select-Object -Skip 2)) {
            if ($item.type -cnotin 'reasoning','function_call','function_call_output') { throw 'SEMANTIC_CONTEXT' }
        }
        $fields = @('model','input','reasoning','tools','tool_choice','parallel_tool_calls','text')
        $approvedTools = @($argsBody.tools)
        if ($approvedTools.Count -notin 2..3 -or @($approvedTools | Where-Object {
            $_.type -cne 'function' -or $_.name -cnotin 'read_operational','read_operational_details','read_formal_report' -or
            $_.strict -cne $true -or $_.parameters -isnot [Collections.IDictionary]
        }).Count) { throw 'SEMANTIC_TOOLS' }
        if (!$isCount) {
            $fields += @('store','service_tier','max_output_tokens','truncation','include')
            if ($argsBody.store -cne $false -or $argsBody.service_tier -cne 'default' -or $argsBody.truncation -cne 'disabled' -or
                $argsBody.max_output_tokens -notin 1024,3072,4096 -or
                @($argsBody.include).Count -ne 1 -or $argsBody.include[0] -cne 'reasoning.encrypted_content') { throw 'SEMANTIC_LIMITS' }
        }
        if (@($argsBody.Keys | Where-Object { $_ -cnotin $fields }).Count) { throw 'SEMANTIC_FIELDS' }
        $path = if ($isCount) { '/v1/responses/input_tokens' } else { '/v1/responses' }
        $verb = 'POST'
    } elseif ($phaseThree) {
        if ($env:AI_HELP_PHASE3_LOCAL -cne 'true' -or $env:AI_HELP_EXPECTED_PHASE3_CAP_NANOS -cne '5000000000' -or
            $name -cne 'gpt-6.2-sol' -or $argsBody.reasoning.effort -cne 'high' -or
            $argsBody.instructions -isnot [string] -or $argsBody.parallel_tool_calls -cne $false) { throw 'PHASE3_PROFILE' }
        $fields = @('model','input','instructions','reasoning','tool_choice','parallel_tool_calls')
        if ($synthesis) {
            $fields += 'text'
            if ($argsBody.tool_choice -cne 'none' -or $argsBody.input -isnot [string] -or
                $argsBody.text.format.type -cne 'json_schema' -or $argsBody.text.format.name -cne 'operational_observations' -or
                $argsBody.text.format.strict -cne $true -or $argsBody.text.format.schema -isnot [Collections.IDictionary]) {
                throw 'PHASE3_SYNTHESIS'
            }
            $projection = ConvertFrom-Json -InputObject $argsBody.input -AsHashtable
            if ($projection -isnot [Collections.IDictionary] -or
                $projection['signals'] -isnot [Collections.IDictionary] -or $projection['evidence'] -isnot [Collections.IDictionary] -or
                @($projection.Keys | Where-Object { $_ -cnotin 'signals','previousGoal','evidence' }).Count -or
                ($projection.Contains('previousGoal') -and ($projection['previousGoal'] -isnot [string] -or
                    $projection['previousGoal'] -cnotin 'enumerate','consult','compare','prioritize','explain','recommend','trend')) -or
                @($projection['signals'].Keys | Where-Object { $_ -cnotin 'signals','selectors','previous' }).Count -or
                @($projection['evidence'].Keys | Where-Object { $_ -cnotin 'facts','groups','signals','directions','actions','periods','source' }).Count) {
                throw 'PHASE3_PROJECTION'
            }
            if ($projection['evidence'].Contains('signals')) {
                $groupSignals = $projection['evidence']['signals']
                if ($groupSignals -isnot [array] -or $groupSignals.Count -gt 6) { throw 'PHASE3_GROUP_SIGNALS' }
                foreach ($entry in $groupSignals) {
                    if ($entry -isnot [array] -or
                        !(($entry[0] -ceq 'pressure' -and $entry.Count -eq 4) -or
                          ($entry[0] -ceq 'resolution' -and $entry.Count -eq 7)) -or
                        @($entry | Select-Object -Skip 1 | Where-Object {
                            ($_ -isnot [int] -and $_ -isnot [long] -and $_ -isnot [double] -and $_ -isnot [decimal]) -or
                            ![double]::IsFinite([double]$_) -or $_ -lt 0 }).Count) {
                        throw 'PHASE3_GROUP_SIGNALS'
                    }
                }
            }
        } else {
            $fields += 'tools'
            $approvedTools = @($argsBody.tools)
            if ($argsBody.tool_choice -cne 'auto' -or $argsBody.input -isnot [string] -or
                $approvedTools.Count -lt 1 -or $approvedTools.Count -gt 2 -or
                @($approvedTools | Where-Object { $_.type -cne 'function' -or $_.name -cnotin 'read_operational','read_report' -or
                    $_.strict -cne $true -or $_.parameters -isnot [Collections.IDictionary] -or
                    @($_.Keys | Where-Object { $_ -cnotin 'type','name','strict','parameters','description' }).Count }).Count) {
                throw 'PHASE3_ROUTE'
            }
        }
        if (!$isCount) {
            $fields += @('store','service_tier','max_output_tokens','truncation')
            $maxOutput = if ($synthesis) { 4096 } else { 1024 }
            if ($argsBody.store -cne $false -or $argsBody.service_tier -cne 'default' -or
                $argsBody.truncation -cne 'disabled' -or $argsBody.max_output_tokens -ne $maxOutput) { throw 'PHASE3_LIMITS' }
        }
        if (@($argsBody.Keys | Where-Object { $_ -cnotin $fields }).Count) { throw 'PHASE3_FIELDS' }
        $path = if ($isCount) { '/v1/responses/input_tokens' } else { '/v1/responses' }
        $verb = 'POST'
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
    if ($GuardedDispatch) {
        [Console]::Out.WriteLine('AI_HELP_READY')
        [Console]::Out.Flush()
        if ([Console]::In.ReadLine() -cne 'DISPATCH') { throw 'DISPATCH_CANCELLED' }
    }
    $response = Invoke-WebRequest @requestArgs
    $result = @{ http = [int]$response.StatusCode; body = $null }
    $requestReference = [string]($response.Headers['x-request-id'] | Select-Object -First 1)
    if ($requestReference -cmatch '\Areq_[a-zA-Z0-9]{8,100}\z') { $result.requestReference = $requestReference }
    if ($result.http -eq 200) {
        $json = ConvertFrom-Json -InputObject $response.Content -AsHashtable
        if ($Operation -eq 'Models') { $result.body = @{ visible = $name -cin @($json.data | ForEach-Object { $_.id }) } }
        elseif ($isCount) { $result.body = @{ input_tokens = $json.input_tokens } }
        elseif ($semantic) {
            $items = $json['output']
            $output = @()
            if ($items -is [array] -and $items.Count -in 1..6) {
                $output = @($items | ForEach-Object {
                    if ($_ -isnot [Collections.IDictionary]) { @{ type = 'unusable' } }
                    elseif ($_['type'] -ceq 'reasoning') {
                        @{ type = 'reasoning'; id = $_['id']; encrypted_content = $_['encrypted_content']; summary = @() }
                    } elseif ($_['type'] -ceq 'function_call') {
                        @{ type = 'function_call'; name = $_['name']; call_id = $_['call_id']; arguments = $_['arguments'] }
                    } elseif ($_['type'] -ceq 'message' -and $_['role'] -ceq 'assistant') {
                        @{ type = 'message'; role = 'assistant'; content = @($_['content'] | ForEach-Object {
                            if ($_['type'] -ceq 'output_text') { @{ type = 'output_text'; text = $_['text'] } }
                            else { @{ type = 'unusable' } }
                        }) }
                    } else { @{ type = 'unusable' } }
                })
            }
            $result.body = @{ model = $json.model; status = $json.status; service_tier = $json.service_tier; usage = $json.usage; output = $output }
        }
        else {
            $items = $json['output']
            $last = if ($items -is [array] -and $items.Count -in 1..6) { $items[-1] } else { $null }
            if ($last -and $items.Count -gt 1) {
                foreach ($leading in $items[0..($items.Count - 2)]) {
                    if ($leading -isnot [Collections.IDictionary] -or $leading['type'] -cne 'reasoning' -or
                        $leading['id'] -cnotmatch '\Ars_[A-Za-z0-9_-]{1,120}\z' -or $leading['summary'] -isnot [array] -or
                        ($leading.Contains('status') -and $leading['status'] -cne 'completed')) {
                        $last = $null
                        break
                    }
                }
            }
            $result.body = @{
                model = $json.model; status = $json.status; service_tier = $json.service_tier; usage = $json.usage
                incomplete_details = $json['incomplete_details']
                output = @($last | ForEach-Object {
                    if ($_ -isnot [Collections.IDictionary]) { @{ type = 'unusable' } }
                    elseif ($Operation -ceq 'Route' -and $_['type'] -ceq 'function_call') {
                        $item = @{ type = 'function_call'; name = $_['name']; call_id = $_['call_id']; arguments = $_['arguments'] }
                        if ($_['id']) { $item.id = $_['id'] }
                        if ($_.Contains('status')) { $item.status = $_['status'] }
                        $item
                    } elseif ($Operation -cne 'Route' -and $_['type'] -ceq 'message' -and $_['role'] -ceq 'assistant') {
                        $item = @{ type = 'message'; role = 'assistant'; content = @($_['content'] | ForEach-Object {
                            if ($_ -is [Collections.IDictionary] -and $_['type'] -ceq 'output_text') {
                                @{ type = 'output_text'; text = $_['text'] }
                            } else { @{ type = 'unusable' } }
                        }) }
                        if ($_.Contains('status')) { $item.status = $_['status'] }
                        $item
                    } else { @{ type = 'unusable' } }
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
