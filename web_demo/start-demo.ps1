param([ValidateRange(1024,65535)][int]$Port=8766)
$ErrorActionPreference='Stop'
$projectPath=(Resolve-Path -LiteralPath (Split-Path -Parent $MyInvocation.MyCommand.Path)).Path
$runtimePath=Join-Path $projectPath '.runtime'
New-Item -ItemType Directory -Force -Path (Join-Path $runtimePath 'tmp') | Out-Null
$savedEnvironment=@{}
$localEnvironment=@{TEMP=(Join-Path $runtimePath 'tmp');TMP=(Join-Path $runtimePath 'tmp');PYTHONDONTWRITEBYTECODE='1';PYTHONPYCACHEPREFIX=(Join-Path $runtimePath 'pycache')}
try{
 foreach($name in $localEnvironment.Keys){$savedEnvironment[$name]=[Environment]::GetEnvironmentVariable($name,'Process');[Environment]::SetEnvironmentVariable($name,$localEnvironment[$name],'Process')}
 Write-Host ('RouteRain: http://127.0.0.1:'+ $Port)
 Write-Host 'Open the URL yourself. Press Ctrl+C here to stop. No browser or background service is started.'
 & python -S -B (Join-Path $projectPath 'server.py') --port $Port
 if($LASTEXITCODE -ne 0){throw 'Server stopped with an error. If the port is busy, select another -Port.'}
}finally{
 foreach($name in $savedEnvironment.Keys){[Environment]::SetEnvironmentVariable($name,$savedEnvironment[$name],'Process')}
}
