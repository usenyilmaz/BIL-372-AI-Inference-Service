# UKUŞ AI - bu bilgisayarda tek komutla kurulum ve çalıştırma (Windows).
#
#   .\run-local.cmd            eksikleri kurar, llama-server'ı ayrı pencerede, backend'i bu pencerede başlatır
#   .\run-local.cmd -Reset     'ukus' veritabanını silip örnek verilerle yeniden kurar
#   .\run-local.cmd -Sample    'ukus'u silip siteyi dolduran örnek veriyle kurar (README > Örnek veri)
#   .\run-local.cmd -NoLlm     model sunucusunu başlatmaz (yalnızca backend)
#
# Adımlar (yapılmış olanlar atlanır):
#   1. Python ortamı (.venv) ve paketler (requirements.txt değişince yeniden)
#   2. .env, MySQL bağlantısı ve 'ukus' veritabanı (tools/dev_setup.py; parola boşsa bir kez sorar)
#   3. llama.cpp (WSL/Ubuntu içinde) ve llama-server + Qwen3-0.6B, ayrı pencerede (127.0.0.1:8080)
#   4. Backend (127.0.0.1:3000). Ctrl+C ile durur; llama-server penceresi açık kalır.
param([switch]$Reset, [switch]$Sample, [switch]$NoLlm)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

function Step($text) { Write-Host "==> $text" -ForegroundColor Cyan }
function Done($text) { Write-Host "    $text" -ForegroundColor DarkGray }
function Fail($text) { Write-Host "HATA: $text" -ForegroundColor Red; exit 1 }
function Test-Http($url) {
    try { $null = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 -Uri $url; return $true } catch { return $false }
}

# ---- 1. Python ortamı -------------------------------------------------------------------------------------------
Step 'Python ortamı'
$python = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (-not (Test-Path $python)) {
    $base = Get-Command py -ErrorAction SilentlyContinue
    if ($base) { & py -3 -m venv .venv } else {
        $base = Get-Command python -ErrorAction SilentlyContinue
        if (-not $base) { Fail 'Python bulunamadı. Kur: winget install Python.Python.3.12' }
        & python -m venv .venv
    }
    if (-not (Test-Path $python)) { Fail '.venv oluşturulamadı.' }
    Done '.venv oluşturuldu'
}
$stamp = Join-Path $PSScriptRoot '.venv\.requirements.stamp'
$reqHash = (Get-FileHash requirements.txt).Hash + (Get-FileHash backend\identity\requirements.txt).Hash
if (-not (Test-Path $stamp) -or (Get-Content $stamp -Raw).Trim() -ne $reqHash) {
    Done 'paketler kuruluyor (requirements.txt)...'
    & $python -m pip install --disable-pip-version-check -q -r requirements.txt
    if ($LASTEXITCODE -ne 0) { Fail 'pip install başarısız.' }
    Set-Content -Path $stamp -Value $reqHash -Encoding ascii
}
Done 'paketler hazır'

# ---- 2. .env, MySQL, veritabanı ----------------------------------------------------------------------------------
Step '.env, MySQL ve veritabanı'
$setupArgs = @('-m', 'tools.dev_setup')
if ($Reset) { $setupArgs += '--reset' }
if ($Sample) { $setupArgs += '--sample' }
& $python @setupArgs
switch ($LASTEXITCODE) {
    0 { }
    2 { Fail "MySQL parolası yanlış. .env'deki MYSQL_PWD / MYSQL_SETUP_PWD'yi düzelt ya da README'deki 'MySQL root parolasını sıfırlama' adımlarını uygula." }
    3 { Fail 'MySQL servisi çalışmıyor. Yönetici PowerShell: Start-Service MySQL80' }
    4 { Fail "MySQL parolası girilmedi. .env'deki MYSQL_PWD ve MYSQL_SETUP_PWD satırlarını doldur." }
    5 { Fail 'Veritabanı eski şemada (normalizasyon öncesi). Yeniden kur: .\run-local.cmd -Sample  (ya da -Reset). Yerel veriler silinir.' }
    default { Fail 'Veritabanı kurulumu başarısız (yukarıdaki çıktıya bak).' }
}

# ---- 3. Model sunucusu (WSL) -------------------------------------------------------------------------------------
if (-not $NoLlm) {
    Step 'Model sunucusu (llama-server, WSL)'
    if (Test-Http 'http://127.0.0.1:8080/health') {
        Done 'zaten çalışıyor: 127.0.0.1:8080'
    } else {
        $distros = (& wsl.exe -l -q) -replace "`0", '' | Where-Object { $_.Trim() }
        if (-not ($distros | Where-Object { $_.Trim() -eq 'Ubuntu' })) {
            Fail "WSL'de Ubuntu yok. Kur: wsl --install -d Ubuntu (sonra bu komutu tekrar çalıştır). Ya da -NoLlm ile model olmadan başlat."
        }
        & wsl.exe -d Ubuntu -- bash deploy/wsl/install-llama.sh
        if ($LASTEXITCODE -ne 0) { Fail 'llama.cpp kurulamadı (yukarıdaki çıktıya bak).' }
        Start-Process -FilePath 'wsl.exe' -ArgumentList '-d', 'Ubuntu', '--', 'bash', 'deploy/wsl/llama-server.sh' `
            -WorkingDirectory $PSScriptRoot -WindowStyle Minimized
        Done 'ayrı (simge durumunda) pencerede başlatıldı; ilk çalıştırmada model (~640 MB) iner'
        $ready = $false
        for ($i = 0; $i -lt 180 -and -not $ready; $i++) {
            Start-Sleep -Seconds 2
            $ready = Test-Http 'http://127.0.0.1:8080/health'
        }
        if (-not $ready) { Fail 'llama-server 6 dakikada hazır olmadı. Simge durumundaki WSL penceresindeki hataya bak.' }
        Done 'hazır: 127.0.0.1:8080'
    }
}

# ---- 4. Backend --------------------------------------------------------------------------------------------------
Step 'Backend'
if (Test-Http 'http://127.0.0.1:3000/api/health') {
    Done 'zaten çalışıyor: http://127.0.0.1:3000'
    exit 0
}
Write-Host ''
Write-Host '  Uygulama:  http://127.0.0.1:3000' -ForegroundColor Green
Write-Host '  Site:      https://usenyilmaz.github.io/BIL-372-AI-Inference-Service/  (giriş kartında Sunucu > Bu bilgisayar; GEÇİCİ)' -ForegroundColor Green
Write-Host '  Durdurmak: Ctrl+C (llama-server penceresi ayrıca kapatılır)' -ForegroundColor DarkGray
Write-Host ''
& $python -m backend
