# Сборка release APK «Свой Гараж» (автосервис или продавец).
# Копирует исходники mobile/<app> в ASCII-каталог (кириллица/пробелы в пути
# ломают prebuild/Gradle), при необходимости патчит подпись релиза и запускает
# gradlew assembleRelease. Готовый APK копируется в mobile/releases/.
#
# Использование:  powershell -File mobile\build-apk.ps1 [-App autoservice|seller|evacuator] [-SkipSync] [-Bump]
#   -App   seller    — приложение продавца из mobile/seller (в C:\s-seller)
#   -App   evacuator — приложение водителя эвакуатора из mobile/evacuator (в C:\s-evak)
#   -Bump  увеличить patch-версию в app.json (1.0.1 -> 1.0.2) и versionCode
#          в android/app/build.gradle перед сборкой
param(
    [ValidateSet("autoservice", "seller", "evacuator")]
    [string]$App = "autoservice",
    [switch]$SkipSync,
    [switch]$Bump,
    [string]$BuildDir = ""
)

$ErrorActionPreference = "Stop"
$mobileDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$appDirName = switch ($App) { "seller" { "seller" } "evacuator" { "evacuator" } default { "app" } }
if (-not $BuildDir) {
    $BuildDir = switch ($App) { "seller" { "C:\s-seller" } "evacuator" { "C:\s-evak" } default { "C:\s" } }
}
$appDir = Join-Path $mobileDir $appDirName
$apkPrefix = switch ($App) { "seller" { "sg-seller" } "evacuator" { "sg-evak" } default { "sg-autoservice" } }
$keysDir = Join-Path $mobileDir "keys"
$releasesDir = Join-Path $mobileDir "releases"
$appJsonPath = Join-Path $appDir "app.json"

if ($Bump) {
    $raw = Get-Content $appJsonPath -Raw -Encoding UTF8
    if ($raw -notmatch '"version":\s*"(\d+)\.(\d+)\.(\d+)"') {
        throw "Не удалось прочитать версию из app.json"
    }
    $newVersion = "$($Matches[1]).$($Matches[2]).$([int]$Matches[3] + 1)"
    $raw = $raw -replace '"version":\s*"\d+\.\d+\.\d+"', ('"version": "' + $newVersion + '"')
    [System.IO.File]::WriteAllText($appJsonPath, $raw, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host "==> Версия app.json: $newVersion"
}

if (-not $SkipSync) {
    Write-Host "==> Синхронизация исходников в $BuildDir"
    # Исключаем только корневые каталоги (по полному пути): имя "android" без пути
    # выкинуло бы и src/widgets/android с кодом виджетов.
    $xd = @()
    foreach ($d in "node_modules", "android", ".expo", "dist", "web-build") {
        $xd += (Join-Path $appDir $d)
        $xd += (Join-Path $BuildDir $d)
    }
    robocopy $appDir $BuildDir /MIR /XD $xd /XF *.log /NFL /NDL /NJH /NJS | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy failed: $LASTEXITCODE" }
}

# Приложение продавца импортирует общий код из mobile/app/shared — Metro в
# BuildDir резолвит ../app/shared, поэтому shared копируем рядом с BuildDir.
if ($App -eq "seller") {
    $sharedSrc = Join-Path $mobileDir "app\shared"
    $sharedDst = Join-Path (Split-Path $BuildDir -Parent) "app\shared"
    robocopy $sharedSrc $sharedDst /MIR /NFL /NDL /NJH /NJS | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy shared failed: $LASTEXITCODE" }
}

# Подпись релиза: keystore и properties из mobile/keys -> android/app,
# патч build.gradle добавляет signingConfigs.release (идемпотентно).
$androidApp = Join-Path $BuildDir "android\app"
Copy-Item (Join-Path $keysDir "sg-release.jks") $androidApp -Force
Copy-Item (Join-Path $keysDir "keystore.properties") $androidApp -Force
$gradleFile = Join-Path $androidApp "build.gradle"
$gradle = Get-Content $gradleFile -Raw -Encoding UTF8
if ($gradle -notmatch "signingConfig signingConfigs\.release") {
    Write-Host "==> Патч build.gradle: release signingConfig"
    $gradle = $gradle.Replace(
        "signingConfigs {`r`n        debug {",
        "signingConfigs {`r`n        debug {"
    )
    $releaseConfig = @"
        release {
            def ksProps = new Properties()
            def ksFile = file('keystore.properties')
            if (ksFile.exists()) {
                ksProps.load(new FileInputStream(ksFile))
                storeFile file(ksProps['storeFile'])
                storePassword ksProps['storePassword']
                keyAlias ksProps['keyAlias']
                keyPassword ksProps['keyPassword']
            }
        }
"@
    $gradle = $gradle -replace "(\n    signingConfigs \{\r?\n        debug \{[^}]+\})", "`$1`n$releaseConfig"
    $gradle = $gradle -replace "release \{\s*// Caution! In production[^\r\n]*\r?\n\s*// see https://reactnative\.dev/docs/signed-apk-android\.\r?\n\s*signingConfig signingConfigs\.debug", "release {`n            signingConfig signingConfigs.release"
    [System.IO.File]::WriteAllText($gradleFile, $gradle, (New-Object System.Text.UTF8Encoding($false)))
    $gradle = Get-Content $gradleFile -Raw -Encoding UTF8
    $hasReleaseConfig = $gradle -match "signingConfigs\s*\{[\s\S]*?release\s*\{"
    $hasReleaseUsage = $gradle -match "signingConfig\s+signingConfigs\.release"
    if (-not ($hasReleaseConfig -and $hasReleaseUsage)) {
        throw "Не удалось пропатчить build.gradle: добавьте signingConfigs.release вручную"
    }
}

# versionCode/versionName в build.gradle должны соответствовать app.json
$appJson = Get-Content $appJsonPath -Raw -Encoding UTF8 | ConvertFrom-Json
$version = [string]$appJson.expo.version
$gradle = Get-Content $gradleFile -Raw -Encoding UTF8
if ($gradle -match "versionCode\s+(\d+)") {
    $code = [int]$Matches[1]
    $needCode = $false
    $targetCode = $code
    # versionCode растёт только вместе с версией: если versionName отстаёт — bump
    if ($gradle -match 'versionName\s+"([^"]+)"' -and $Matches[1] -ne $version) {
        $targetCode = $code + 1
        $needCode = $true
    }
    # после свежего prebuild versionCode = 1 — берём не меньше major*10000+minor*100+patch
    if ($version -match '^(\d+)\.(\d+)\.(\d+)') {
        $derived = [int]$Matches[1] * 10000 + [int]$Matches[2] * 100 + [int]$Matches[3]
        if ($targetCode -lt $derived) { $targetCode = $derived }
    }
    $newGradle = $gradle -replace 'versionCode\s+\d+', "versionCode $targetCode"
    $newGradle = $newGradle -replace 'versionName\s+"[^"]+"', ('versionName "' + $version + '"')
    if ($newGradle -ne $gradle) {
        [System.IO.File]::WriteAllText($gradleFile, $newGradle, (New-Object System.Text.UTF8Encoding($false)))
        Write-Host "==> build.gradle: versionName $version, versionCode $targetCode"
    }
}

Push-Location (Join-Path $BuildDir "android")
try {
    Write-Host "==> gradlew assembleRelease"
    & ".\gradlew.bat" assembleRelease --console=plain
    if ($LASTEXITCODE -ne 0) { throw "gradle failed: $LASTEXITCODE" }
} finally {
    Pop-Location
}

$apk = Join-Path $BuildDir "android\app\build\outputs\apk\release\app-release.apk"
$appJson = Get-Content (Join-Path $appDir "app.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$version = $appJson.expo.version
$target = Join-Path $releasesDir "$apkPrefix-$version.apk"
Copy-Item $apk $target -Force
Write-Host "==> Готово: $target"
