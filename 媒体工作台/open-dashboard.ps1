$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'portable-settings.ps1')
$url = Get-PortableDashboardUrl (Resolve-PortablePath $PortableSettings.Workspace)
Start-Process $url
