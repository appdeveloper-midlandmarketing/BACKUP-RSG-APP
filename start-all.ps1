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

Write-Host "`nAll services initiated!" -ForegroundColor Magenta
Write-Host "- Web:    http://localhost:5173"
Write-Host "- Client: http://localhost:5174"
Write-Host "- Mobile: http://localhost:8082"
Write-Host "- API:    http://localhost:4000/health"
