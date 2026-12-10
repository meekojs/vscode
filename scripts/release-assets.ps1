param(
  [Parameter(Mandatory)] [string] $Directory,
  [Parameter(Mandatory)] [string] $Version
)

# Comprueba que la carpeta contiene exactamente los seis VSIX de la versión y devuelve sus rutas.
$ErrorActionPreference = 'Stop'
$targets = @(& (Join-Path $PSScriptRoot 'vsix-targets.ps1'))
$expected = @($targets | ForEach-Object { "meeko-language-$Version-$_.vsix" })

$root = [System.IO.Path]::GetFullPath($Directory)
if (!(Test-Path -LiteralPath $root -PathType Container)) { throw "Asset directory does not exist: $root" }
$actual = @(Get-ChildItem -LiteralPath $root -File | Select-Object -ExpandProperty Name)
$missing = @($expected | Where-Object { $_ -cnotin $actual })
$unexpected = @($actual | Where-Object { $_ -cnotin $expected })
if ($missing.Count -or $unexpected.Count) {
  throw "Invalid release assets. Missing: $($missing -join ', '); unexpected: $($unexpected -join ', ')."
}

@($expected | ForEach-Object { Join-Path $root $_ })
