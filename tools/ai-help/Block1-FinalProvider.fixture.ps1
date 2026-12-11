#Requires -Version 7.4
param(
    [Parameter(Mandatory)][string]$Worker,
    [Parameter(Mandatory)][string]$Operation,
    [Parameter(Mandatory)][int]$TimeoutSeconds,
    [switch]$GuardedDispatch
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or !$GuardedDispatch -or !$env:BLOCK1_FINAL_PROVIDER_JSON -or
    [IO.Path]::GetFullPath($Worker) -cne (Join-Path $PSScriptRoot 'Invoke-AiHelpOpenAI.ps1')) {
    throw 'SYNTHETIC_QUALIFICATION_ONLY'
}

$tokens = $null
$errors = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($Worker, [ref]$tokens, [ref]$errors)
$reader = @($ast.FindAll({
    param($item)
    $item -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $item.Name -ceq 'Read-DevTestBearer'
}, $false))
if ($errors.Count -ne 0 -or $reader.Count -ne 1) { throw 'WORKER_SYNTAX_OR_CUSTODY_BOUNDARY' }

# Only substitute the custody read and HTTP client. Execute the candidate worker's actual validation and pipe protocol.
$source = $ast.Extent.Text
$source = $source.Substring(0, $reader[0].Extent.StartOffset) +
    'function Read-DevTestBearer { return [Security.SecureString]::new() }' +
    $source.Substring($reader[0].Extent.EndOffset)

function Invoke-WebRequest {
    param($Uri, $Method, $MaximumRetryCount, $MaximumRedirection, $SkipHttpErrorCheck,
        $ConnectionTimeoutSeconds, $OperationTimeoutSeconds, $Authentication, $Token, $Headers, $ContentType, $Body)
    $endpoint = [Uri]$Uri
    $path = if ($Operation -clike 'Count*') { '/v1/responses/input_tokens' } else { '/v1/responses' }
    if ($endpoint.Scheme -cne 'https' -or $endpoint.Host -cne 'api.openai.com' -or $endpoint.Port -ne 443 -or
        $endpoint.AbsolutePath -cne $path -or $Method -cne 'POST' -or !$Body.Length -or
        $MaximumRetryCount -ne 0 -or $MaximumRedirection -ne 0 -or $Token.Length -ne 0) {
        throw 'UNEXPECTED_TRANSPORT_BOUNDARY'
    }
    return @{ StatusCode = 200; Headers = @{ 'x-request-id' = 'req_Block1Synthetic' };
        Content = $env:BLOCK1_FINAL_PROVIDER_JSON }
}

& ([ScriptBlock]::Create($source)) -Operation $Operation -TimeoutSeconds $TimeoutSeconds -GuardedDispatch
