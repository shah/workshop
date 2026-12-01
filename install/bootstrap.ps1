# workshop bootstrap for Windows 11+ (PowerShell 7 or newer; Windows PowerShell 5.1 is refused).
#
#   irm https://raw.githubusercontent.com/shah/workshop/main/install/bootstrap.ps1 | iex
#   .\install\bootstrap.ps1             # from a checkout of github.com/shah/workshop
#
# Safe to re-run. It needs git (it stops with the winget command when git is
# missing), makes sure Bun 1.4+ is present (mise installs the latest Bun; mise
# itself is the one pinned download, checked by SHA-256 and kept under
# ~\.local\share\workshop\bin, no admin rights), adds ~\.local\bin to your user
# PATH once, clones shah/workshop to
# $env:WORKSPACES_HOME\github.com\shah\workshop (default ~\workspaces), or
# fast-forwards it, and runs `workshop apply` from that checkout. A second run
# reports "No changes needed." Set $env:WORKSHOP_REF to a branch, tag or commit
# to try something other than main. Arguments are passed to `workshop apply`.
#
# Everything runs inside one script block, so `irm | iex` never changes your
# session's strict mode or error preference, and never exits your shell.

& {
  Set-StrictMode -Version Latest
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'

  if ($PSVersionTable.PSVersion.Major -lt 7) {
    Write-Host "workshop bootstrap: Windows PowerShell 5.1 is not supported. Install PowerShell 7 with: winget install --id Microsoft.PowerShell"
    Write-Host "workshop bootstrap: then open 'PowerShell 7' (pwsh) and run this again."
    return
  }

  $Owner = 'shah'; $Repo = 'workshop'; $Directory = 'src'
  $MiseVersion = '2026.11.14'
  # Pinned checksums from the mise v2026.11.14 release SHASUMS256.txt (the official zip, which carries mise-shim.exe).
  $Checksums = @{
    'windows-x64'   = 'f1a197ba2d5e4b0ccac323038efd55b007846c6d38828baf529439387b61eb5a'
    'windows-arm64' = '84b775314cb92f394c0974f514c591165c250618be86b1f8829c59a5763b4225'
  }

  function Say([string]$Message) { Write-Host "workshop bootstrap: $Message" }

  $OnWindows = ($PSVersionTable.PSEdition -eq 'Desktop') -or ((Test-Path variable:IsWindows) -and $IsWindows)
  # Same rule as workshop.ts: HOME when set, otherwise the Windows profile folder.
  $HomeDir = if ($env:HOME) { $env:HOME } elseif ($env:USERPROFILE) { $env:USERPROFILE } else { [Environment]::GetFolderPath('UserProfile') }

  function Get-XdgBase([string]$Name, [string]$Fallback) {
    $value = [Environment]::GetEnvironmentVariable($Name)
    # The XDG spec says relative values are invalid and must be ignored.
    if ($value -and [IO.Path]::IsPathRooted($value)) { return $value }
    return (Join-Path $HomeDir $Fallback)
  }

  $CacheDir = Join-Path (Get-XdgBase 'XDG_CACHE_HOME' '.cache') 'workshop'
  $MiseDir = Join-Path (Join-Path (Get-XdgBase 'XDG_DATA_HOME' '.local/share') 'workshop') 'bin'
  $MiseExe = Join-Path $MiseDir ($(if ($OnWindows) { 'mise.exe' } else { 'mise' }))
  $BinDir = Split-Path -Parent (Join-Path (Get-XdgBase 'XDG_BIN_HOME' '.local/bin') 'workshop')

  function Test-BunVersion([string]$Path) {
    if (-not $Path -or -not (Test-Path -LiteralPath $Path)) { return $false }
    try { $v = (& $Path --version 2>$null | Out-String).Trim() } catch { return $false }
    $parts = $v.Split('.')
    if ($parts.Count -lt 2) { return $false }
    $major = 0; $minor = 0
    if (-not [int]::TryParse($parts[0], [ref]$major) -or -not [int]::TryParse($parts[1], [ref]$minor)) { return $false }
    return ($major -gt 1) -or ($major -eq 1 -and $minor -ge 4)
  }

  function Get-Sha256([string]$Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() }

  # mise is the only download this script verifies; Bun and the rest come from it.
  function Install-Mise {
    $found = Get-Command mise -CommandType Application -ErrorAction SilentlyContinue
    if ($found) { return $found.Source }
    if (-not $OnWindows) { throw 'On Linux and macOS, use bootstrap.sh.' }
    $arch = $env:PROCESSOR_ARCHITECTURE
    $target = switch -Regex ($arch) { '^(AMD64|X64)$' { 'windows-x64' } '^(ARM64|Arm64)$' { 'windows-arm64' } default { throw "Unsupported CPU: $arch" } }
    $expected = $Checksums[$target]
    New-Item -ItemType Directory -Force -Path $CacheDir | Out-Null
    $zip = Join-Path $CacheDir "mise-v$MiseVersion-$target.zip"
    if (-not (Test-Path -LiteralPath $zip) -or (Get-Sha256 $zip) -ne $expected) {
      Say "downloading mise $MiseVersion ($target)"
      $part = "$zip.part"
      Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/jdx/mise/releases/download/v$MiseVersion/mise-v$MiseVersion-$target.zip" -OutFile $part
      if ((Get-Sha256 $part) -ne $expected) { Remove-Item -Force $part; throw 'mise checksum mismatch; nothing was installed.' }
      Move-Item -Force $part $zip
    }
    if (-not (Test-Path -LiteralPath $MiseExe)) {
      $unpack = Join-Path ([IO.Path]::GetTempPath()) ("workshop-mise-" + [guid]::NewGuid())
      try {
        Expand-Archive -LiteralPath $zip -DestinationPath $unpack -Force
        New-Item -ItemType Directory -Force -Path $MiseDir | Out-Null
        foreach ($name in 'mise.exe', 'mise-shim.exe') {
          $file = Get-ChildItem -LiteralPath $unpack -Recurse -Filter $name | Select-Object -First 1
          if ($file) { Copy-Item -Force $file.FullName (Join-Path $MiseDir $name) }
        }
      } finally {
        Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $unpack
      }
    }
    return $MiseExe
  }

  # Returns the command words that run Bun 1.4+: one already on PATH, else the latest Bun through mise.
  function Get-BunCommand {
    $found = Get-Command bun -ErrorAction SilentlyContinue
    if ($found -and (Test-BunVersion $found.Source)) { return @($found.Source) }
    $mise = Install-Mise
    Say "installing the latest Bun with mise"
    # Run from the home folder with no project settings: a project's mise.toml (say, locked = true) must not affect this.
    Push-Location $HOME
    $oldLocked = $env:MISE_LOCKED
    try {
      $env:MISE_LOCKED = '0'
      # Take every line, then the first: stopping the pipe early leaves $LASTEXITCODE unset.
      # GitHub's download servers now and then hand back a damaged file, so a failed install gets two more tries.
      $path = $null
      foreach ($attempt in 1..3) {
        # mise writes progress to stderr; under a caller's `2>&1` Windows PowerShell 5.1 turns that into errors, so do not stop on them (the exit code decides).
        $savedPreference = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
        try { $lines = @(& $mise exec bun@latest -- where.exe bun); $code = $LASTEXITCODE } finally { $ErrorActionPreference = $savedPreference }
        $path = $lines | Where-Object { $_ } | Select-Object -First 1
        if ($code -eq 0 -and $path) { break }
        $path = $null
        if ($attempt -lt 3) { Say "mise could not install Bun; trying again"; Start-Sleep -Seconds 2 }
      }
      if (-not $path) { throw "mise could not install Bun." }
    } finally {
      if ($null -eq $oldLocked) { Remove-Item Env:MISE_LOCKED -ErrorAction SilentlyContinue } else { $env:MISE_LOCKED = $oldLocked }
      Pop-Location
    }
    return @($path)
  }

  function Add-UserPath([string]$Directory) {
    $sep = [IO.Path]::PathSeparator
    if (($env:PATH -split [regex]::Escape($sep)) -notcontains $Directory) { $env:PATH = "$Directory$sep$env:PATH" }
    if (-not $OnWindows) { return } # on Linux and macOS, `workshop shell` handles PATH
    $user = [Environment]::GetEnvironmentVariable('Path', 'User')
    $entries = if ($user) { $user -split ';' } else { @() }
    if ($entries -notcontains $Directory) {
      [Environment]::SetEnvironmentVariable('Path', (@($Directory) + $entries | Where-Object { $_ }) -join ';', 'User')
      Say "added $Directory to your user PATH (new terminals pick it up)"
    }
  }

  function Invoke-Git {
    # Native stderr must not become a terminating error under -Stop (Windows PowerShell 5.1).
    $saved = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try { $out = & git @args 2>&1 | ForEach-Object { "$_" } } finally { $ErrorActionPreference = $saved }
    $script:GitOutput = ($out | Out-String).Trim()
    return ($LASTEXITCODE -eq 0)
  }

  function Get-WorkspacesRoot {
    if ($env:WORKSPACES_HOME) { return $env:WORKSPACES_HOME }
    $omarchy = Join-Path (Get-XdgBase 'XDG_DATA_HOME' '.local/share') 'omarchy'
    if (-not $OnWindows -and ((Get-Command omarchy -ErrorAction SilentlyContinue) -or (Test-Path -LiteralPath $omarchy))) { return (Join-Path $HomeDir 'Work') }
    return (Join-Path $HomeDir 'workspaces')
  }

  # Clone shah/workshop into the workspaces root, or fast-forward it; returns its path.
  function Update-Checkout {
    $url = if ($env:WORKSHOP_URL) { $env:WORKSHOP_URL } else { "https://github.com/$Owner/$Repo.git" }
    $ref = $env:WORKSHOP_REF
    $checkout = Join-Path (Join-Path (Join-Path (Get-WorkspacesRoot) 'github.com') $Owner) $Repo
    if (-not (Test-Path -LiteralPath $checkout)) {
      New-Item -ItemType Directory -Force -Path (Split-Path -Parent $checkout) | Out-Null
      Say "cloning $Owner/$Repo into $checkout"
      if (-not (Invoke-Git clone --quiet $url $checkout)) { throw "Could not clone ${url}: $GitOutput" }
    } else {
      if (-not (Test-Path -LiteralPath (Join-Path $checkout '.git'))) { throw "$checkout exists but is not a git checkout; move it away and re-run." }
      $null = Invoke-Git -C $checkout remote get-url origin
      $origin = $GitOutput
      if ($origin -ne $url -and $origin -notmatch "[/:]$Owner/$Repo(\.git)?$") { throw "$checkout is a checkout of something other than $Owner/$Repo; move it away and re-run." }
    }
    if ($ref) {
      if (-not (Invoke-Git -C $checkout fetch --quiet origin $ref)) { throw "Could not fetch $ref from ${url}: $GitOutput" }
      if (-not (Invoke-Git -C $checkout checkout --quiet --detach FETCH_HEAD)) { throw "Could not check out ${ref}: $GitOutput" }
      return $checkout
    }
    # No ref asked for: follow main, but never disturb work in progress.
    $null = Invoke-Git -C $checkout symbolic-ref --quiet --short HEAD
    $branch = $GitOutput
    $null = Invoke-Git -C $checkout status --porcelain
    $dirty = $GitOutput
    if ($branch -ne 'main') { Say "$checkout is not on main ($(if ($branch) { $branch } else { 'detached' })); using it as it is" }
    elseif ($dirty) { Say "$checkout has local changes; using it as it is" }
    else {
      if (-not (Invoke-Git -C $checkout fetch --quiet origin main)) { throw "Could not fetch main from ${url}: $GitOutput" }
      if (-not (Invoke-Git -C $checkout merge --quiet --ff-only FETCH_HEAD)) { Say "$checkout has diverged from origin/main; using it as it is" }
    }
    return $checkout
  }

  if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    $hint = if ($OnWindows) { 'winget install --id Git.Git -e' } elseif ($IsMacOS) { 'xcode-select --install' } else { 'your package manager (package git)' }
    throw "workshop bootstrap needs git. Install it with: $hint, then re-run."
  }

  # mise is the one binary workshop installs itself, even when Bun is already here.
  if ($OnWindows) { $null = Install-Mise }
  $bun = @(Get-BunCommand)
  Add-UserPath $BinDir

  $here = if ($PSCommandPath) { Split-Path -Parent $PSCommandPath } else { $null }
  if ($here -and (Test-Path -LiteralPath (Join-Path $here 'workshop.ts'))) {
    $script = Join-Path $here 'workshop.ts'
  } else {
    $script = Join-Path (Update-Checkout) "$Directory/workshop.ts"
  }
  $exe = $bun[0]
  $lead = @($bun | Select-Object -Skip 1)
  $savedPreference = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
  try { & $exe @lead --no-env-file $script apply --yes @args } finally { $ErrorActionPreference = $savedPreference }
  if ($LASTEXITCODE -ne 0) { throw "workshop apply failed (exit $LASTEXITCODE)." }
} @args
