# Yoo one-line installer for Windows.
#   iwr -UseBasicParsing https://raw.githubusercontent.com/simba-source/yoo/main/install.ps1 | iex
$ErrorActionPreference = "Stop"

function Refresh-Path {
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" +
                [System.Environment]::GetEnvironmentVariable("Path", "User")
}
function Need($name, $wingetId, $url) {
    if (Get-Command $name -ErrorAction SilentlyContinue) { return }
    Write-Host "Yoo: installing $name…"
    if (Get-Command winget -ErrorAction SilentlyContinue) {
        winget install --id $wingetId -e --accept-source-agreements --accept-package-agreements --silent
        Refresh-Path
    }
    if (-not (Get-Command $name -ErrorAction SilentlyContinue)) {
        Write-Host "Yoo: $name is required. Install it from $url, reopen PowerShell, and re-run this command." -ForegroundColor Red
        exit 1
    }
}

Need git Git.Git "https://git-scm.com/download/win"
Need node OpenJS.NodeJS.LTS "https://nodejs.org"

if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
    Write-Host "Yoo: enabling pnpm…"
    try {
        corepack enable
        corepack prepare pnpm@9.15.9 --activate
    } catch {
        npm install -g pnpm@9.15.9
    }
    Refresh-Path
}
if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
    Write-Host "Yoo: pnpm setup failed. Reopen PowerShell and re-run this command." -ForegroundColor Red
    exit 1
}

$dest = Join-Path $env:USERPROFILE "yoo"
if (Test-Path (Join-Path $dest ".git")) {
    Write-Host "Yoo: updating existing checkout at $dest"
    git -C $dest pull --ff-only
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Yoo: local changes found — stashing them (recoverable via 'git stash pop') and retrying"
        git -C $dest stash push --include-untracked -m "yoo-installer" | Out-Null
        git -C $dest pull --ff-only
        if ($LASTEXITCODE -ne 0) {
            Write-Host "Yoo: could not update $dest. Delete that folder and re-run this command." -ForegroundColor Red
            exit 1
        }
    }
} elseif (Test-Path $dest) {
    Write-Host "Yoo: $dest exists but is not a Yoo checkout. Move it aside and re-run." -ForegroundColor Red
    exit 1
} else {
    Write-Host "Yoo: cloning into $dest"
    git clone https://github.com/simba-source/yoo $dest
    if ($LASTEXITCODE -ne 0) { Write-Host "Yoo: clone failed." -ForegroundColor Red; exit 1 }
}

Set-Location $dest
Write-Host "Yoo: installing and building (first run takes a few minutes)…"
pnpm yoo:install
if ($LASTEXITCODE -ne 0) { Write-Host "Yoo: install failed — paste the output above into your agent chat." -ForegroundColor Red; exit 1 }

if (Get-Command code -ErrorAction SilentlyContinue) {
    Write-Host "Yoo: opening VS Code. Reload the window, then click 'Call to Agent' in the status bar (bottom-right)."
    code $dest
} elseif (Get-Command cursor -ErrorAction SilentlyContinue) {
    Write-Host "Yoo: opening Cursor. Reload the window, then click 'Call to Agent' in the status bar."
    cursor $dest
} else {
    Write-Host "Yoo: open VS Code yourself on $dest, reload, then click 'Call to Agent' in the status bar."
}
Write-Host "Yoo: done. The Call panel opens beside the agent chat — not inside it."
