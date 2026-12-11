<#
.SYNOPSIS
  Back up the Helpdesk database and attachment files.

.DESCRIPTION
  Creates <BackupDir>\helpdesk_<timestamp>\ containing:
    database.dump   - pg_dump custom-format archive (restore with restore.ps1 / pg_restore)
    attachments\    - copy of the attachment storage folder
  Old backups beyond -Keep are deleted. Schedule it with Windows Task Scheduler
  (e.g. daily) for regular backups.

.EXAMPLE
  .\scripts\backup.ps1 -BackupDir D:\helpdesk-backups -Keep 14
#>
param(
    [string]$BackupDir = (Join-Path $PSScriptRoot "..\backups"),
    [int]$Keep = 14,
    [string]$PgBin,
    [string]$DbHost,
    [int]$Port,
    [string]$Database,
    [string]$User
)
$ErrorActionPreference = "Stop"

# Connection settings default to the DB_* values in backend\.env.
. (Join-Path $PSScriptRoot "db-env.ps1")
$dbEnv = Read-HelpdeskDbEnv
if (-not $DbHost)   { $DbHost = $dbEnv["DB_HOST"] }
if (-not $Port)     { $Port = [int]$dbEnv["DB_PORT"] }
if (-not $Database) { $Database = $dbEnv["DB_NAME"] }
if (-not $User)     { $User = $dbEnv["DB_USER"] }
if (-not $PgBin)    { $PgBin = $dbEnv["LIBPQ_DIR"] }   # PostgreSQL bin folder (holds pg_dump/pg_restore)
if (-not $PgBin)    { throw "Pass -PgBin or set LIBPQ_DIR in backend\.env to the PostgreSQL bin folder" }
# Password: $env:PGPASSWORD if set, else DB_PASSWORD from .env, else a pgpass.conf file.
if (-not $env:PGPASSWORD -and $dbEnv["DB_PASSWORD"]) { $env:PGPASSWORD = $dbEnv["DB_PASSWORD"] }

$stamp = Get-Date -Format "yyyyMMdd_HHmmss"
$target = Join-Path $BackupDir "helpdesk_$stamp"
New-Item -ItemType Directory -Force -Path $target | Out-Null

& (Join-Path $PgBin "pg_dump.exe") -h $DbHost -p $Port -U $User -F c -f (Join-Path $target "database.dump") $Database
if ($LASTEXITCODE -ne 0) { throw "pg_dump failed with exit code $LASTEXITCODE" }

$attachments = Join-Path $PSScriptRoot "..\storage\attachments"
if (Test-Path $attachments) {
    Copy-Item -Recurse -Path $attachments -Destination (Join-Path $target "attachments")
}

Get-ChildItem $BackupDir -Directory -Filter "helpdesk_*" | Sort-Object Name -Descending |
    Select-Object -Skip $Keep | Remove-Item -Recurse -Force -Confirm:$false

Write-Output "Backup written to $target"
