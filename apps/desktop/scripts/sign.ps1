# Signs one file with the certificate named by QA_SIGN_THUMBPRINT, from the certificate store of the current user.
# Tauri calls this for the program, the uninstaller and the installer. See docs/desktop/packaging.md.
param([Parameter(Mandatory)][string]$File)
$ErrorActionPreference = 'Stop'
$certificate = Get-Item "Cert:\CurrentUser\My\$env:QA_SIGN_THUMBPRINT"
$options = @{ FilePath = $File; Certificate = $certificate; HashAlgorithm = 'SHA256' }
# With a time stamp the signature stays valid after the certificate has expired.
if ($env:QA_SIGN_TIMESTAMP) { $options.TimestampServer = $env:QA_SIGN_TIMESTAMP }
$signed = Set-AuthenticodeSignature @options
if (-not $signed.SignerCertificate) { throw "Not signed: $($signed.StatusMessage)" }
