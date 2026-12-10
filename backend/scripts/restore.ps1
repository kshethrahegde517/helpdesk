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
    [string]$PgBin = "C:\Program Files\PostgreSQL\18\bin",
    [string]$DbHost = "localhost",
    [int]$Port = 5432,
    [string]$Database = "helpdesk",
    [string]$User = "postgres"
)
$ErrorActionPreference = "Stop"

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
