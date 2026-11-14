$ErrorActionPreference = 'Stop'
$config = Get-Content -LiteralPath (Join-Path (Get-Location).Path 'apply-config.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$installDir = [string]$config.installDir
$stageDir = [string]$config.stageDir
$resultFile = [string]$config.resultFile
$exe = [string]$config.exe
$version = [string]$config.version
$processId = [int]$config.processId
$launchArguments = @()
if ($config.args) {
  foreach ($argument in @($config.args)) {
    $text = [string]$argument
    if ($text -match '\s') {
      $launchArguments += ('"' + $text + '"')
    }
    else {
      $launchArguments += $text
    }
  }
}
$logFile = Join-Path $stageDir 'apply.log'
$tarExe = Join-Path (Join-Path $env:SystemRoot 'System32') 'tar.exe'

function Expand-Package([string]$zip, [string]$destination) {
  if (($zip -match '^[\x20-\x7E]+$') -and ($destination -match '^[\x20-\x7E]+$')) {
    & $tarExe -xf $zip -C $destination
    if ($LASTEXITCODE -ne 0) {
      throw ('Could not unpack ' + (Split-Path -Leaf $zip) + '.')
    }
    return
  }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  try {
    [System.IO.Compression.ZipFile]::ExtractToDirectory($zip, $destination)
  }
  catch {
    throw ('Could not unpack ' + (Split-Path -Leaf $zip) + '.')
  }
}

function Write-Log([string]$message) {
  Add-Content -LiteralPath $logFile -Value ((Get-Date -Format s) + ' ' + $message) -Encoding UTF8
}

function Test-InstallRunning {
  if (Get-Process -Id $processId -ErrorAction SilentlyContinue) {
    return $true
  }
  $others = @(Get-Process -Name 'StreamStudio', 'StreamStudioBackend' -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and $_.Path.StartsWith($installDir, [System.StringComparison]::OrdinalIgnoreCase) })
  return $others.Count -gt 0
}

function Wait-ForExit {
  $deadline = (Get-Date).AddSeconds(90)
  while ((Get-Date) -lt $deadline) {
    if (-not (Test-InstallRunning)) {
      return $true
    }
    Start-Sleep -Milliseconds 500
  }
  return $false
}

$applied = New-Object System.Collections.ArrayList
$ok = $false
$message = ''

try {
  if (-not (Wait-ForExit)) {
    throw 'The app did not close in time.'
  }
  $plan = Get-Content -LiteralPath (Join-Path $stageDir 'plan.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  foreach ($component in $plan.components) {
    $zip = Join-Path $stageDir ([string]$component.file)
    if (-not (Test-Path -LiteralPath $zip)) {
      throw ('The downloaded file ' + $component.file + ' is missing.')
    }
    if ($component.sha512) {
      $actualSize = (Get-Item -LiteralPath $zip).Length
      if ($component.size -and $actualSize -ne [int64]$component.size) {
        throw ('The staged file ' + $component.file + ' has the wrong size.')
      }
      $actualHash = (Get-FileHash -LiteralPath $zip -Algorithm SHA512).Hash
      if ($actualHash.ToLowerInvariant() -ne ([string]$component.sha512).ToLowerInvariant()) {
        throw ('The staged file ' + $component.file + ' failed its integrity check.')
      }
    }
    $entry = @{ Targets = (New-Object System.Collections.ArrayList); Backups = (New-Object System.Collections.ArrayList) }
    [void]$applied.Add($entry)
    foreach ($relative in $component.replace) {
      $target = Join-Path $installDir (([string]$relative) -replace '/', '\')
      $backup = $target + '.old'
      [void]$entry.Targets.Add($target)
      if (Test-Path -LiteralPath $backup) {
        Remove-Item -LiteralPath $backup -Recurse -Force
      }
      if (Test-Path -LiteralPath $target) {
        Move-Item -LiteralPath $target -Destination $backup
        [void]$entry.Backups.Add(@($target, $backup))
      }
    }
    Expand-Package $zip $installDir
  }
  Copy-Item -LiteralPath (Join-Path $stageDir 'state.json') -Destination (Join-Path $installDir 'resources\components.json') -Force
  foreach ($entry in $applied) {
    foreach ($pair in $entry.Backups) {
      Remove-Item -LiteralPath $pair[1] -Recurse -Force -ErrorAction SilentlyContinue
    }
  }
  $ok = $true
}
catch {
  $message = $_.Exception.Message
  Write-Log ('failed: ' + $message)
  for ($index = $applied.Count - 1; $index -ge 0; $index--) {
    $entry = $applied[$index]
    foreach ($target in $entry.Targets) {
      if (Test-Path -LiteralPath $target) {
        Remove-Item -LiteralPath $target -Recurse -Force -ErrorAction SilentlyContinue
      }
    }
    foreach ($pair in $entry.Backups) {
      if (Test-Path -LiteralPath $pair[1]) {
        Move-Item -LiteralPath $pair[1] -Destination $pair[0] -Force -ErrorAction SilentlyContinue
      }
    }
  }
}

$result = @{ ok = $ok; version = $version; message = $message } | ConvertTo-Json -Compress
[System.IO.File]::WriteAllText($resultFile, $result, (New-Object System.Text.UTF8Encoding($false)))
if ($ok) {
  Remove-Item -LiteralPath $stageDir -Recurse -Force -ErrorAction SilentlyContinue
}
if (Test-Path -LiteralPath $exe) {
  if ($launchArguments.Count -gt 0) {
    Start-Process -FilePath $exe -WorkingDirectory $installDir -ArgumentList $launchArguments
  }
  else {
    Start-Process -FilePath $exe -WorkingDirectory $installDir
  }
}
