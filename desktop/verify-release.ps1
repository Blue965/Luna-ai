param(
    [Parameter(Mandatory)]
    [ValidatePattern('^\d+\.\d+\.\d+$')]
    [string]$Version,
    [switch]$Promote
)

$ErrorActionPreference = 'Stop'
$binary = Get-Item (Join-Path $PSScriptRoot 'src-tauri/target/release/luna-desktop.exe')
if ($binary.VersionInfo.ProductVersion -ne $Version) {
    throw "Version locale incorrecte : $($binary.VersionInfo.ProductVersion)"
}
$name = "Luna-Desktop-$Version-windows-x64.exe"
$url = "https://github.com/Blue965/Luna-ai/releases/download/desktop-v$Version/$name"
$temporary = [IO.Path]::GetTempFileName()
try {
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $temporary -TimeoutSec 90
    if ((Get-FileHash $temporary).Hash -ne (Get-FileHash $binary.FullName).Hash) {
        throw "Le fichier public ne correspond pas au build local."
    }
    if ($Promote) {
        $manifest = Join-Path $PSScriptRoot '../src/lib/desktop-release.json'
        [IO.File]::WriteAllText($manifest, "{ `"version`": `"$Version`" }`n")
    }
    Write-Output "Version et contenu verifies : $url"
} finally {
    Remove-Item -LiteralPath $temporary
}
