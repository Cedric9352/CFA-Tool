$ErrorActionPreference = 'Stop'

$ProjectRoot = Split-Path -Parent $PSScriptRoot
$Executable = Join-Path $ProjectRoot 'src-tauri/target/release/cfa-tool.exe'
$PortableDir = Join-Path $ProjectRoot 'dist/portable'
$Archive = Join-Path $ProjectRoot 'dist/cfa-review-portable.zip'
$Readme = Join-Path $PSScriptRoot 'windows-portable-README.txt'

if (-not (Test-Path $Executable -PathType Leaf)) {
    throw "Release executable not found: $Executable"
}

if (Test-Path $PortableDir) {
    Remove-Item $PortableDir -Recurse -Force
}
New-Item $PortableDir -ItemType Directory | Out-Null
Copy-Item $Executable (Join-Path $PortableDir 'cfa-tool.exe')
Copy-Item $Readme (Join-Path $PortableDir 'README.txt')
New-Item (Join-Path $PortableDir 'portable.flag') -ItemType File | Out-Null
New-Item (Join-Path $PortableDir 'data') -ItemType Directory | Out-Null

if (Test-Path $Archive) {
    Remove-Item $Archive -Force
}
Compress-Archive -Path (Join-Path $PortableDir '*') -DestinationPath $Archive -CompressionLevel Optimal
Get-FileHash $Archive -Algorithm SHA256 | Format-List
