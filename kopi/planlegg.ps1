# Legger inn den ukentlige sikkerhetskopien i Oppgaveplanlegging.
#
#   powershell -ExecutionPolicy Bypass -File kopi\planlegg.ps1
#
# Søndag kl. 03. StartWhenAvailable gjør at en kopi som ble hoppet over fordi
# PC-en sto av, tas så snart den er på igjen, i stedet for å vente en uke.
# Kjøres som Thomas, bare når han er logget inn: da trengs ikke passordet hans
# lagret i Oppgaveplanlegging, og kopimappa ligger uansett i hans profil.
# Kan kjøres flere ganger; oppgaven byttes ut.

$ErrorActionPreference = 'Stop'
$navn = 'Hauge Maskin sikkerhetskopi'
$repo = Split-Path -Parent $PSScriptRoot
$node = (Get-Command node).Source

$handling = New-ScheduledTaskAction -Execute $node -Argument '"kopi\sikkerhetskopi.mjs"' -WorkingDirectory $repo
$tid = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At 3am
$valg = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Hours 2) -RestartCount 2 -RestartInterval (New-TimeSpan -Minutes 30)
$hvem = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $navn -Action $handling -Trigger $tid -Settings $valg -Principal $hvem `
  -Description 'Kopierer alle Supabase-databasene til C:\Users\thoma\Sikkerhetskopier\hauge-maskin. Se hauge-maskin-adminbord/kopi.' -Force | Out-Null

$o = Get-ScheduledTask -TaskName $navn
"Lagt inn: $($o.TaskName), neste gang $((Get-ScheduledTaskInfo -TaskName $navn).NextRunTime)"
