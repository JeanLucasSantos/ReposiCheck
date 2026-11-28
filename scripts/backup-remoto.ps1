param(
    [Parameter(Mandatory)][string]$Instancia,
    [Parameter(Mandatory)][string]$DiretorioPrivado
)

$ErrorActionPreference = 'Stop'
$projeto = 'reposimais'
$raiz = (Resolve-Path -LiteralPath (Split-Path $PSScriptRoot -Parent)).Path
$firebase = Join-Path $raiz '.tools\node_modules\.bin\firebase.cmd'
if ($Instancia -notmatch '^reposimais[a-z0-9-]*$') { throw 'Informe a instância confirmada do ReposiMais.' }
if ($env:FIREBASE_DATABASE_EMULATOR_HOST -or $env:FIREBASE_AUTH_EMULATOR_HOST -or $env:FIREBASE_TOKEN) {
    throw 'Execute em um terminal autenticado oficialmente, fora do ambiente de teste.'
}
$pai = (Resolve-Path -LiteralPath $DiretorioPrivado).Path
if ($pai -eq $raiz -or $pai.StartsWith($raiz + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'O backup remoto precisa de um diretório privado fora do repositório.'
}
$pasta = Join-Path $pai ('reposimais-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff'))
New-Item -ItemType Directory -Path $pasta | Out-Null

function Exportar([string]$Caminho, [string]$Arquivo, [string[]]$Opcoes) {
    & $firebase database:get $Caminho --project $projeto --instance $Instancia --output $Arquivo @Opcoes
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $Arquivo)) { throw "A exportação de $Caminho falhou." }
}

$dados = Join-Path $pasta 'dados-export.json'
$regras = Join-Path $pasta 'regras.json'
Exportar '/' $dados @('--export')
Exportar '/.settings/rules' $regras @()
# O RTDB distingue maiúsculas de minúsculas. ConvertFrom-Json do Windows
# PowerShell rejeita chaves legadas como Usuarios e usuarios no mesmo objeto.
node -e "JSON.parse(require('node:fs').readFileSync(process.argv[1], 'utf8').replace(/^\uFEFF/, ''))" $dados
if ($LASTEXITCODE -ne 0) { throw 'A exportação de dados não pôde ser relida como JSON.' }
$objRegras = Get-Content -LiteralPath $regras -Raw -Encoding UTF8 | ConvertFrom-Json
if ($null -eq $objRegras.rules) { throw 'A resposta de regras não corresponde ao formato esperado.' }

$manifesto = [ordered]@{
    projeto = $projeto
    instancia = $Instancia
    horarioUtc = [DateTime]::UtcNow.ToString('o')
    arquivos = @(foreach ($arquivo in @($dados, $regras)) {
        $item = Get-Item -LiteralPath $arquivo
        [ordered]@{ nome = $item.Name; bytes = $item.Length; sha256 = (Get-FileHash -LiteralPath $arquivo).Hash }
    })
}
$arquivoManifesto = Join-Path $pasta 'manifesto.json'
$manifesto | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $arquivoManifesto -Encoding UTF8
$releitura = Get-Content -LiteralPath $arquivoManifesto -Raw -Encoding UTF8 | ConvertFrom-Json
foreach ($entrada in $releitura.arquivos) {
    $arquivo = Join-Path $pasta $entrada.nome
    if ((Get-Item -LiteralPath $arquivo).Length -ne $entrada.bytes -or (Get-FileHash -LiteralPath $arquivo).Hash -ne $entrada.sha256) {
        throw 'O manifesto não confere com o arquivo relido.'
    }
}
Write-Output "Backup relido e validado por SHA-256 em $pasta"
