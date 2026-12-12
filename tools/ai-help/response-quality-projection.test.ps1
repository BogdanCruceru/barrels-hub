#Requires -Version 7.4
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

$tokens = $null
$errors = $null
$driver = [Management.Automation.Language.Parser]::ParseFile(
    (Join-Path $PSScriptRoot 'Invoke-AiHelpOpenAI.ps1'), [ref]$tokens, [ref]$errors)
if ($errors.Count) { throw 'Windows transport syntax' }

$cases = @($driver.FindAll({
    param($item)
    $item -is [Management.Automation.Language.IfStatementAst] -and
    $item.Clauses[0].Item1.Extent.Text -ceq '$synthesis' -and
    $item.Clauses[0].Item2.Extent.Text.Contains('PHASE3_PROJECTION')
}, $true))
if ($cases.Count -ne 1) { throw 'Expected one native synthesis validator' }
$definition = $cases[0].Clauses[0].Item2.Extent.Text
if ($definition -match 'Read-DevTestBearer|Invoke-WebRequest') { throw 'The offline test must not open custody or use the network' }
$validate = [scriptblock]::Create($definition.Substring(1, $definition.Length - 2))

function Assert-Projection([string]$json, [string]$expected = '') {
    $fields = @()
    $argsBody = @{
        tool_choice='none'
        input=$json
        text=@{ format=@{ type='json_schema'; name='operational_observations'; strict=$true; schema=@{} } }
    }
    $actual = ''
    try { & $validate }
    catch { $actual = $_.Exception.Message }
    if ($actual -cne $expected) { throw ('Unexpected native projection result ' + $actual) }
}

Assert-Projection '{"signals":{"signals":{}},"previousGoal":"compare","evidence":{"signals":[["pressure",5,3,15],["resolution",5.5,8,25,28,27,32]]}}'
Assert-Projection '{"signals":{"signals":{}},"evidence":{"signals":[["pressure",5,3]]}}' 'PHASE3_GROUP_SIGNALS'
Assert-Projection '{"signals":{"signals":{}},"evidence":{"signals":[["pressure","private text",3,15]]}}' 'PHASE3_GROUP_SIGNALS'
Assert-Projection '{"signals":{"signals":{}},"evidence":{"signals":[["unknown",1,2,3]]}}' 'PHASE3_GROUP_SIGNALS'
Assert-Projection '{"signals":{"signals":{}},"previousGoal":["compare"],"evidence":{"signals":[]}}' 'PHASE3_PROJECTION'
'Native synthesis projection validation passed (5 cases, offline).'
