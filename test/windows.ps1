# Installs, uses, updates and removes Movie Date on a real Windows computer.
$ErrorActionPreference = 'Continue'; $script:bad = 0
function ok($n, $x) { if ($x) { "PASS $n" } else { "FAIL $n"; $script:bad++ } }
function up { foreach ($i in 1..60) { try { if ((Invoke-RestMethod http://127.0.0.1:8798/hello -TimeoutSec 2).helper) { return $true } } catch {}; Start-Sleep -Milliseconds 500 }; $false }
function down { foreach ($i in 1..30) { if (-not (Get-Process node -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$D*" })) { return $true }; Start-Sleep -Milliseconds 500 }; $false }
$D = 'C:\MOVIE_DATE_APP\Movie Date'; $S = (Resolve-Path dl\MovieDate-Setup.exe).Path; $E = "$D\Movie Date.exe"; $L = "$D\cashed_movies"
New-Item HKCU:\Software\Classes\magnet\shell\open\command -Force | Out-Null; Set-ItemProperty HKCU:\Software\Classes\magnet\shell\open\command '(default)' '"C:\other.exe" "%1"'
Start-Process $S "/S /STARTUP /MAGNET /D=$D" -Wait
ok 'installed without admin questions' (Test-Path $E); ok 'start menu' (Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Movie Date.lnk"); ok 'desktop' (Test-Path "$([Environment]::GetFolderPath('Desktop'))\Movie Date.lnk")
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'; ok 'start with Windows' ((Get-ItemProperty $run).'Movie Date' -eq "`"$E`" --quiet")
$un = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Movie Date'; ok 'listed in Windows apps' ((Get-ItemProperty $un).DisplayVersion -eq '3.1.1')
$sig = Get-AuthenticodeSignature "$D\app\WebView2Loader.dll"; ok 'web engine loader is signed by Microsoft' ($sig.Status -eq 'Valid' -and $sig.SignerCertificate.Subject -match 'O=Microsoft Corporation')
node test/window.js $D; if ($LASTEXITCODE) { $script:bad++ }; Get-Process 'Movie Date' -ErrorAction SilentlyContinue | Out-Null
Start-Process $E; ok 'starts' (up); Start-Sleep 3
ok 'one tray program' (@(Get-Process 'Movie Date').Count -eq 1); ok 'no console window' (-not (Get-Process node | Where-Object { $_.Path -like "$D*" -and $_.MainWindowHandle -ne 0 }))
ok 'hidden folder' ((Get-Item "$L\.unfinished" -Force).Attributes -match 'Hidden')
$env:MAGNET_OUT = "$PWD\link.txt"; $env:WAIT_FOR_LINK = '1'
$job = Start-Process node "test/engine.js `"$D\app\ffmpeg.exe`" `"$L`" keep" -PassThru -NoNewWindow -RedirectStandardOutput engine.txt
foreach ($i in 1..60) { if (Test-Path link.txt) { break }; Start-Sleep 1 }; Start-Sleep 2; Start-Process (Get-Content link.txt)
$job.WaitForExit(240000) | Out-Null; Get-Content engine.txt; if ((Get-Content engine.txt | Select-String 'FAIL') -or -not (Get-Content engine.txt | Select-String 'plays while')) { $script:bad++ }
# update over a running copy
Start-Process $S '/S' -Wait; ok 'update closed the running app' (down); ok 'update kept the movie' (Test-Path "$L\Test Film 2026.mkv"); ok 'update found the same folder' ((Get-ItemProperty $un).InstallLocation -eq $D); ok 'update kept start with Windows' ((Get-ItemProperty $run).'Movie Date' -ne $null)
Start-Process $E '--quiet'; ok 'starts again after updating' (up); ok 'still knows the room' ((Invoke-RestMethod http://127.0.0.1:8798/memory).us.room.Length -eq 10); ok 'still lists the movie' (@((Invoke-RestMethod http://127.0.0.1:8798/ready).saved).Count -eq 1)
Get-Process 'Movie Date' | Stop-Process -Force; ok 'engine stops if the tray program dies' (down)
Start-Process $E '--quiet'; up | Out-Null; Start-Process $E '--quit' -Wait; ok 'quits cleanly' ((down) -and -not (Get-Process 'Movie Date' -ErrorAction SilentlyContinue))
Start-Process $E '--quiet'; up | Out-Null; Start-Process "$D\Uninstall.exe" '/S' -Wait; foreach ($i in 1..40) { if (-not (Test-Path $E)) { break }; Start-Sleep 1 }; Start-Sleep 2
ok 'uninstall removed the app' (-not (Test-Path $E) -and -not (Test-Path "$D\app")); ok 'uninstall kept the movie' (Test-Path "$L\Test Film 2026.mkv"); ok 'uninstall cleaned up' (-not (Test-Path "$env:LOCALAPPDATA\Movie Date") -and -not (Test-Path $un) -and (Get-ItemProperty $run).'Movie Date' -eq $null)
ok 'magnet links went back to the other app' ((Get-ItemProperty HKCU:\Software\Classes\magnet\shell\open\command).'(default)' -like '*other.exe*')
Get-Content "$env:USERPROFILE\.movie-date\log.txt" -ErrorAction SilentlyContinue | Select-Object -Last 15
"failed: $script:bad"; exit [Math]::Min($script:bad, 1)
