# Dot-sourced by backup.ps1 and restore.ps1: reads the DB_* connection settings from backend\.env.
# Each script's own parameters override what is read here.
function Read-HelpdeskDbEnv {
    $envFile = Join-Path $PSScriptRoot "..\.env"
    $values = @{}
    if (Test-Path $envFile) {
        foreach ($line in Get-Content $envFile) {
            if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') {
                $values[$Matches[1]] = $Matches[2].Trim('"', "'")
            }
        }
    }
    foreach ($key in "DB_HOST", "DB_PORT", "DB_NAME", "DB_USER") {
        if (-not $values[$key]) { throw "$key is not set in backend\.env (or pass it as a parameter)" }
    }
    return $values
}
