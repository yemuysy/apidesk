[CmdletBinding()]
param(
    [string]$BinaryDir = 'target/release',
    [string]$OutputDir = 'release',
    [string]$Tag = ''
)
$ErrorActionPreference = 'Stop'
$version = (Get-Content -LiteralPath 'tauri.conf.json' -Raw | ConvertFrom-Json).version
if ($version -cnotmatch '^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$' -or ($Tag -and $Tag -cne "v$version")) {
    throw 'Tag and release version must match / 正式标签与版本不一致'
}
node tests/docs.cjs
if ($LASTEXITCODE -ne 0) { throw 'Invalid version or documentation / 版本或文档校验失败' }
$exe = Join-Path $BinaryDir 'ApiDesk.exe'
$loader = Join-Path $BinaryDir 'WebView2Loader.dll'
if (!(Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Missing ApiDesk.exe / 缺少主程序' }
$info = [Diagnostics.FileVersionInfo]::GetVersionInfo((Get-Item -LiteralPath $exe).FullName)
if ($info.ProductVersion -cne $version -or $info.ProductName -cne 'ApiDesk') {
    throw 'Unexpected product or binary version / 主程序名称或版本不匹配'
}
$files = @($exe,'README.md','README.zh-CN.md','LICENSE','target/THIRD-PARTY.txt')
if (Test-Path -LiteralPath $loader -PathType Leaf) { $files += $loader }
if (Test-Path -LiteralPath $OutputDir) { throw 'Use a new output directory / 请指定尚不存在的输出目录' }
$stage = Join-Path 'target' ("stage-" + [Guid]::NewGuid().ToString('N'))
$folder = Join-Path $stage 'ApiDesk'
New-Item -ItemType Directory -Path $folder | Out-Null
Copy-Item -LiteralPath $files -Destination $folder
$docs = Join-Path $folder 'docs'
New-Item -ItemType Directory -Path $docs | Out-Null
foreach ($lang in 'zh','en') {
    foreach ($view in 'response','settings') {
        Copy-Item -LiteralPath "docs/$lang-$view.png" -Destination $docs
    }
}
New-Item -ItemType Directory -Path $OutputDir | Out-Null
$zip = "ApiDesk-v$version-windows-x64.zip"
$archive = Join-Path $OutputDir $zip
Compress-Archive -LiteralPath $folder -DestinationPath $archive
$hash = (Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant()
"$hash  $zip" | Set-Content -LiteralPath (Join-Path $OutputDir 'SHA256SUMS.txt') -Encoding ascii
Write-Output "$hash  $zip"
