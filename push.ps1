Set-Location $PSScriptRoot
git status --short
$msg = Read-Host "Commit message (Enter = update)"
if (-not $msg) { $msg = "update" }
git commit -am $msg
git push origin main
Write-Host ""
Write-Host "Done. Press any key..."
$null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")
