param(
    [string]$ExtensionId = "pmcfhhcdpoleahlapmoonlgfglpkkgfe"
)

$ErrorActionPreference = "Stop"

$HostExe = (Resolve-Path "..\src-tauri\target\release\voltdm-native-host.exe").Path
$ManifestPath = Join-Path $PSScriptRoot "com.voltdm.native.json"

$Manifest = @{
    name = "com.voltdm.native"
    description = "VoltDM Native Messaging Host"
    path = $HostExe
    type = "stdio"
    allowed_origins = @("chrome-extension://$ExtensionId/")
} | ConvertTo-Json -Depth 4

Set-Content -Path $ManifestPath -Value $Manifest -Encoding UTF8

$RegPaths = @(
    "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.voltdm.native",
    "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.voltdm.native",
    "HKCU:\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.voltdm.native"
)

foreach ($Path in $RegPaths) {
    New-Item -Path $Path -Force | Out-Null
    Set-ItemProperty -Path $Path -Name "(Default)" -Value $ManifestPath
}

Write-Host "VoltDM Native Messaging Host registered successfully!" -ForegroundColor Green
Write-Host "Extension ID: $ExtensionId"
Write-Host "Manifest:     $ManifestPath"
Write-Host "Binary:       $HostExe"
