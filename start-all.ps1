# ==========================================
# RSG App - All-in-One Startup Script
# ==========================================
$rootDir = if ($PSScriptRoot) { $PSScriptRoot } else { "Z:\MM16_Ramana\RSG APP" }

# Refresh PATH from Registry so child PowerShell windows always find node/npm/npx
$machinePath = [Environment]::GetEnvironmentVariable("Path", "Machine")
$userPath    = [Environment]::GetEnvironmentVariable("Path", "User")
$env:Path    = ($machinePath, $userPath | Where-Object { $_ }) -join ";"

Write-Host "1. Checking Docker Desktop & Starting Backend/Database..." -ForegroundColor Cyan

# Check if Docker engine is running; if not, launch Docker Desktop
docker info >$null 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host "   Docker daemon is not running. Launching Docker Desktop..." -ForegroundColor Yellow
    $dockerDesktopPaths = @(
        "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe",
        "$env:LOCALAPPDATA\Programs\Docker\Docker\Docker Desktop.exe",
        "$env:LOCALAPPDATA\Programs\DockerDesktop\Docker Desktop.exe"
    )
    $dockerDesktopPath = $dockerDesktopPaths | Where-Object { Test-Path $_ } | Select-Object -First 1
    if ($dockerDesktopPath) {
        Start-Process $dockerDesktopPath
    } else {
        Write-Warning "Docker Desktop executable not found in standard locations. Please start Docker Desktop manually."
    }

    Write-Host "   Waiting for Docker daemon to initialize..." -ForegroundColor Yellow
    $dockerReady = $false
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Seconds 2
        docker info >$null 2>&1
        if ($LASTEXITCODE -eq 0) {
            $dockerReady = $true
            break
        }
    }
    if (-not $dockerReady) {
        Write-Warning "Docker daemon took too long to respond. Continuing with compose..."
    }
}

Push-Location "$rootDir\rsg-app-backend\docker"
try {
    docker compose up -d
} finally {
    Pop-Location
}

Write-Host "`n2. Launching Web Portal in a new window..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$rootDir\rsg-app-frontend-web'; npm run dev"

Write-Host "3. Launching Mobile Expo Server in a new window..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$rootDir\rsg-app-frontend-mobile'; npx expo start"

Write-Host "`n4. Launching Client Portal in a new window..." -ForegroundColor Blue
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$rootDir\client-portal'; npm run dev"

if (Get-Command cloudflared -ErrorAction SilentlyContinue) {
    Write-Host "`n5. Launching Cloudflare Tunnels (API, Web Portal, Client Portal)..." -ForegroundColor Cyan
    $cfLogDir = Join-Path $env:TEMP "rsg-cloudflared"
    New-Item -ItemType Directory -Path $cfLogDir -Force | Out-Null
    $apiLog    = Join-Path $cfLogDir "cf-api.log"
    $webLog    = Join-Path $cfLogDir "cf-web.log"
    $clientLog = Join-Path $cfLogDir "cf-client.log"
    Remove-Item $apiLog, $webLog, $clientLog -ErrorAction SilentlyContinue

    Start-Process powershell -ArgumentList "-NoExit", "-Command", "Write-Host 'Cloudflare Tunnel - Backend API (4000)' -ForegroundColor Cyan; cloudflared tunnel --url http://127.0.0.1:4000 2>&1 | ForEach-Object { `$_.ToString() } | Tee-Object -FilePath '$apiLog'"
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "Write-Host 'Cloudflare Tunnel - Web Portal (5173)' -ForegroundColor Green; cloudflared tunnel --url http://127.0.0.1:5173 2>&1 | ForEach-Object { `$_.ToString() } | Tee-Object -FilePath '$webLog'"
    Start-Process powershell -ArgumentList "-NoExit", "-Command", "Write-Host 'Cloudflare Tunnel - Client Portal (5174)' -ForegroundColor Blue; cloudflared tunnel --url http://127.0.0.1:5174 2>&1 | ForEach-Object { `$_.ToString() } | Tee-Object -FilePath '$clientLog'"

    Write-Host "   Waiting for Cloudflare Tunnel URLs..." -ForegroundColor Yellow
    $apiUrl = $null; $webUrl = $null; $clientUrl = $null
    $pattern = 'https://[a-zA-Z0-9-]+\.trycloudflare\.com'
    for ($i = 0; $i -lt 30; $i++) {
        Start-Sleep -Seconds 1
        if (-not $apiUrl -and (Test-Path $apiLog)) {
            $m = Select-String -Path $apiLog -Pattern $pattern -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($m) { $apiUrl = $m.Matches[0].Value }
        }
        if (-not $webUrl -and (Test-Path $webLog)) {
            $m = Select-String -Path $webLog -Pattern $pattern -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($m) { $webUrl = $m.Matches[0].Value }
        }
        if (-not $clientUrl -and (Test-Path $clientLog)) {
            $m = Select-String -Path $clientLog -Pattern $pattern -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($m) { $clientUrl = $m.Matches[0].Value }
        }
        if ($apiUrl -and $webUrl -and $clientUrl) { break }
    }

    $urlLogPath = Join-Path $rootDir "tunnel-urls.txt"
    $timestamp  = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    $logEntry   = @"
==========================================
RSG App - Cloudflare Tunnel URLs ($timestamp)
==========================================
Admin (Web Portal): $(if ($webUrl) { $webUrl } else { 'Pending - check Web Portal tunnel window' })
Client Portal:      $(if ($clientUrl) { $clientUrl } else { 'Pending - check Client Portal tunnel window' })
Backend API:        $(if ($apiUrl) { $apiUrl } else { 'Pending - check Backend API tunnel window' })

Mobile .env (rsg-app-frontend-mobile/.env):
EXPO_PUBLIC_API_URL=$(if ($apiUrl) { $apiUrl } else { 'https://...' })

"@
    Add-Content -Path $urlLogPath -Value $logEntry -Encoding UTF8
    Start-Process notepad.exe $urlLogPath
} else {
    Write-Warning "`ncloudflared not found. Skipping Cloudflare Tunnels."
}

Write-Host "`nAll services initiated!" -ForegroundColor Magenta
Write-Host "- Web:    http://localhost:5173"
Write-Host "- Client: http://localhost:5174"
Write-Host "- Mobile: http://localhost:8082"
Write-Host "- API:    http://localhost:4000/health"
Write-Host "- Public: Check the 3 Cloudflare Tunnel windows for your https://*.trycloudflare.com URLs"
