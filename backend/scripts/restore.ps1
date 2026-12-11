<#
.SYNOPSIS
  Restore the Helpdesk database and attachments from a backup made by backup.ps1.

.DESCRIPTION
  WARNING: replaces the current contents of the target database and attachment folder.
  Stop the backend before restoring.

.EXAMPLE
  .\scripts\restore.ps1 -BackupPath D:\helpdesk-backups\helpdesk_20261209_020000
#>
param(
    [Parameter(Mandatory = $true)][string]$BackupPath,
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

$dump = Join-Path $BackupPath "database.dump"
if (-not (Test-Path $dump)) { throw "No database.dump found in $BackupPath" }

& (Join-Path $PgBin "pg_restore.exe") -h $DbHost -p $Port -U $User -d $Database --clean --if-exists --no-owner $dump
if ($LASTEXITCODE -ne 0) { throw "pg_restore failed with exit code $LASTEXITCODE" }

$src = Join-Path $BackupPath "attachments"
$dst = Join-Path $PSScriptRoot "..\storage\attachments"
if (Test-Path $src) {
    if (Test-Path $dst) { Remove-Item -Recurse -Force -Confirm:$false $dst }
    Copy-Item -Recurse -Path $src -Destination $dst
}
Write-Output "Restored from $BackupPath"
