<#
.SYNOPSIS
    Pushes the Playwright/Sheets secrets to GitHub Actions from frontend/.env.local.

.DESCRIPTION
    Reads frontend/.env.local plus the service account key file, then sets each
    secret on the repository with `gh secret set`. Values are piped over stdin
    rather than passed as arguments, so they never appear in a command line or
    a process list.

    Safe to re-run: setting an existing secret simply overwrites it. Anything
    missing from .env.local is reported and skipped rather than set to empty —
    an empty secret would make the workflow fail in a confusing way later.

.EXAMPLE
    gh auth login
    pwsh -File scripts/set-github-secrets.ps1
#>
[CmdletBinding()]
param(
    [string]$Repo = "Verzol/gogotravel",
    [string]$EnvFile = "$PSScriptRoot\..\frontend\.env.local"
)

$ErrorActionPreference = "Stop"

$gh = (Get-Command gh -ErrorAction SilentlyContinue)?.Source
if (-not $gh) { $gh = "C:\Program Files\GitHub CLI\gh.exe" }
if (-not (Test-Path $gh)) { throw "GitHub CLI not found. Install it with: winget install GitHub.cli" }

& $gh auth status 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Not authenticated. Run: gh auth login" }

if (-not (Test-Path $EnvFile)) { throw "No env file at $EnvFile" }

# Parse .env.local into a hashtable, ignoring comments and blank lines.
$env_values = @{}
foreach ($line in Get-Content $EnvFile) {
    $trimmed = $line.Trim()
    if ($trimmed -and -not $trimmed.StartsWith("#") -and $trimmed.Contains("=")) {
        $name, $value = $trimmed -split "=", 2
        $env_values[$name.Trim()] = $value.Trim().Trim('"').Trim("'")
    }
}

$wanted = @(
    "NEXT_PUBLIC_SUPABASE_URL",
    "NEXT_PUBLIC_SUPABASE_ANON_KEY",
    "GOOGLE_SHEETS_ID",
    "E2E_OWNER_EMAIL",
    "E2E_OWNER_PASSWORD",
    "E2E_EDITOR_EMAIL",
    "E2E_EDITOR_PASSWORD",
    "E2E_VIEWER_EMAIL",
    "E2E_VIEWER_PASSWORD"
)

$secrets = [ordered]@{}
foreach ($name in $wanted) {
    if ($env_values[$name]) { $secrets[$name] = $env_values[$name] }
}

# The key file travels as base64 so the private key's newlines survive.
$keyPath = $env_values["GOOGLE_SERVICE_ACCOUNT_KEY_FILE"]
if ($keyPath) {
    if (-not [System.IO.Path]::IsPathRooted($keyPath)) {
        $keyPath = Join-Path (Split-Path $EnvFile -Parent) $keyPath
    }
    $keyPath = [System.IO.Path]::GetFullPath($keyPath)
    if (Test-Path $keyPath) {
        $secrets["GOOGLE_SERVICE_ACCOUNT_JSON"] =
            [Convert]::ToBase64String([IO.File]::ReadAllBytes($keyPath))
    } else {
        Write-Warning "Key file not found at $keyPath - skipping GOOGLE_SERVICE_ACCOUNT_JSON"
    }
}

Write-Host "Setting $($secrets.Count) secret(s) on $Repo" -ForegroundColor Cyan
$failed = 0
foreach ($name in $secrets.Keys) {
    $secrets[$name] | & $gh secret set $name --repo $Repo 2>&1 | Out-Null
    if ($LASTEXITCODE -eq 0) {
        Write-Host ("  OK    {0,-32} ({1} chars)" -f $name, $secrets[$name].Length)
    } else {
        Write-Host ("  FAIL  {0}" -f $name) -ForegroundColor Red
        $failed++
    }
}

foreach ($name in $wanted) {
    if (-not $secrets.Contains($name)) {
        Write-Host ("  SKIP  {0,-32} (not in .env.local)" -f $name) -ForegroundColor Yellow
    }
}

Write-Host ""
if ($failed -eq 0) {
    Write-Host "Done. Verify with: gh secret list --repo $Repo" -ForegroundColor Green
} else {
    throw "$failed secret(s) failed to set."
}
