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
    [string]$PgBin = "C:\Program Files\PostgreSQL\18\bin",
    [string]$DbHost = "localhost",
    [int]$Port = 5432,
    [string]$Database = "helpdesk",
    [string]$User = "postgres"
)
$ErrorActionPreference = "Stop"

# Password: use $env:PGPASSWORD or a pgpass.conf file; never hard-code it here.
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
