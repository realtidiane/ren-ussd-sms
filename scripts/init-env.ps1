# Génère .env (et backend/.env) à partir de .env.example avec des secrets aléatoires.
# Usage : powershell -ExecutionPolicy Bypass -File scripts/init-env.ps1   (n'écrase jamais un .env existant)
# Compatible Windows PowerShell 5.1 et PowerShell 7.
$root = Split-Path -Parent $PSScriptRoot
$target = Join-Path $root '.env'
if (Test-Path $target) { Write-Host ".env existe deja : rien a faire."; exit 0 }
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
function New-Secret {
  $b = New-Object byte[] 32
  $rng.GetBytes($b)
  ([Convert]::ToBase64String($b) -replace '[+/=]', 'x')
}
$utf8 = New-Object System.Text.UTF8Encoding $false
$text = [System.IO.File]::ReadAllText((Join-Path $root '.env.example'), $utf8)
# Un même marqueur (ex. le mot de passe PostgreSQL, présent aussi dans DATABASE_URL) reçoit la même valeur.
$map = @{}
$text = [regex]::Replace($text, 'CHANGE_ME_\w+', { param($m) if (-not $map.ContainsKey($m.Value)) { $map[$m.Value] = New-Secret }; $map[$m.Value] })
[System.IO.File]::WriteAllText($target, $text, $utf8)
Copy-Item $target (Join-Path $root 'backend/.env')
Write-Host ".env et backend/.env crees avec des secrets aleatoires (ne pas les versionner)."
