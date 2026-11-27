param(
  [ValidateSet('start','build','stop','status','logs','export','export-sports','import')][string]$Action='start',
  [string]$File
)
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '../..')
$directory = Join-Path $env:LOCALAPPDATA 'OKHockey/development'
$env:DEV_STATE = $directory.Replace('\','/')
$transfers = Join-Path $directory 'transfer'
[IO.Directory]::CreateDirectory($transfers) | Out-Null
$lock = [IO.File]::Open((Join-Path $directory 'controller.lock'), 'OpenOrCreate','ReadWrite','None')
try {
  function Ensure-File($name,$value) {
    $path = Join-Path $directory $name
    if (!(Test-Path -LiteralPath $path)) {
      [IO.File]::WriteAllText($path,$value)
    }
  }
  function New-Secret {
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    return [BitConverter]::ToString($bytes).Replace('-','').ToLowerInvariant()
  }
  Ensure-File 'compose.env' (Get-Content -Raw deploy/local/defaults.env)
  Ensure-File 'active.env' ''
  Ensure-File 'admin-password' (New-Secret)
  $admin = (Get-Content -Raw (Join-Path $directory 'admin-password')).Trim()
  $sha = [Security.Cryptography.SHA256]::Create()
  try { $hash = [BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($admin))).Replace('-','').ToLowerInvariant() } finally { $sha.Dispose() }
  Ensure-File 'api.env' ("ADMIN_PASSWORD_SHA256=$hash" + [Environment]::NewLine + "SMTP_URL=")
  Ensure-File 'worker.env' ("PUSH_MODE=simulate" + [Environment]::NewLine + "APNS_SANDBOX=1")
  Ensure-File 'proxy.env' ('PROXY_TOKEN=' + (New-Secret))

  $docker = (Get-Command docker -ErrorAction SilentlyContinue).Source
  if (!$docker) { $docker = Join-Path $env:ProgramFiles 'Docker/Docker/resources/bin/docker.exe' }
  if (!(Test-Path $docker)) { throw 'Docker Desktop mit Linux-Containern installieren.' }
  $env:Path = (Split-Path $docker) + [IO.Path]::PathSeparator + $env:Path
  function Docker-Command { & $docker @args; if ($LASTEXITCODE) { throw "Docker meldet Fehler $LASTEXITCODE." } }
  $options = @('compose','--project-name','okhockey-dev','--env-file','deploy/local/defaults.env','--env-file',(Join-Path $directory 'compose.env'),'--env-file',(Join-Path $directory 'active.env'),'--file','compose.yaml')
  function Compose { Docker-Command @options @args }
  $settings = ConvertFrom-StringData ((Get-Content (Join-Path $directory 'compose.env') | Where-Object { $_ -match '^[A-Z_]+=' }) -join [Environment]::NewLine)
  if (!$env:LAN_HOST) { $env:LAN_HOST = $settings.LAN_HOST }
  if (!$env:LAN_HOST) {
    $network = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Sort-Object { $_.NetIPv4Interface.InterfaceMetric } | Select-Object -First 1
    if (!$network) { throw 'LAN_HOST in compose.env auf eine eigene IPv4-Adresse setzen.' }
    $env:LAN_HOST = ($network.IPv4Address | Select-Object -First 1).IPAddress
  }
  $port = if ($env:LAN_PORT) { $env:LAN_PORT } elseif ($settings.LAN_PORT) { $settings.LAN_PORT } else { 8443 }
  $url = "https://$($env:LAN_HOST):$port"
  $env:LOCAL_CADDY_CONFIG_SHA = (Get-FileHash deploy/local/Caddyfile).Hash
  if ($Action -in @('export','export-sports','import')) {
    if (!$File -or $File -notmatch '^[a-zA-Z0-9_-][a-zA-Z0-9._-]*\.sqlite$') { throw 'Dateinamen wie sport.sqlite im Ordner development/transfer angeben.' }
    if ($Action -eq 'import') {
      if (!(Test-Path -LiteralPath (Join-Path $transfers $File) -PathType Leaf)) { throw 'Importdatei fehlt.' }
      $previous = 'vor-import-' + [guid]::NewGuid().ToString('N') + '.sqlite'
      Compose stop worker api
      try {
        Compose run --rm --no-deps -T transfer export "/transfer/$previous"
        Compose run --rm --no-deps -T transfer import "/transfer/$File"
      } finally { Compose up -d --wait caddy api worker }
    } else { Compose run --rm --no-deps -T transfer $Action "/transfer/$File" }
  } elseif ($Action -eq 'logs') { Compose logs --tail=100 worker api caddy }
  elseif ($Action -eq 'status') { Compose ps }
  elseif ($Action -eq 'stop') { Compose stop }
  else {
    & $docker desktop status | Out-Null
    if ($LASTEXITCODE) { Docker-Command desktop start --timeout 180 }
    if ($Action -eq 'build') {
      Docker-Command build -t okhockey-dev:worktree .
      [IO.File]::WriteAllText((Join-Path $directory 'active.env'),'APP_IMAGE=okhockey-dev:worktree')
    } else {
      [IO.File]::WriteAllText((Join-Path $directory 'active.env'),'')
      Compose pull api worker caddy
    }
    Compose up -d --wait --wait-timeout 240 caddy api worker
    Compose cp 'caddy:/data/caddy/pki/authorities/local/root.crt' (Join-Path $directory 'okhockey-dev-ca.crt')
    Write-Host "OKHockey: $url   Bereitschaft: $url/ready   Quellen: $url/admin"
    Write-Host "Lokale CA und Admin-Passwort liegen unter $directory."
  }
} finally { $lock.Dispose() }
