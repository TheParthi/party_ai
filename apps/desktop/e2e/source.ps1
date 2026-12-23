# A small program to select text in, for the tests of shortcuts. Each line of the file given says what to show and what is
# selected. The last one counts: {"id":1,"kind":"text","text":"...","from":0,"length":4}. Kinds: text, rich, password, button.
param([string]$File)
Add-Type -AssemblyName System.Windows.Forms
$form = New-Object Windows.Forms.Form -Property @{ Text = 'Exam paper'; Width = 500; Height = 300; StartPosition = 'CenterScreen' }
$script:shown = 0
$timer = New-Object Windows.Forms.Timer -Property @{ Interval = 40 }
$timer.Add_Tick({
  $ask = Get-Content -Raw -Encoding UTF8 $File -ErrorAction SilentlyContinue | ConvertFrom-Json
  if (-not $ask -or $ask.id -eq $script:shown) { return }
  $form.Controls.Clear()
  $control = switch ($ask.kind) {
    'rich' { New-Object Windows.Forms.RichTextBox }
    'button' { New-Object Windows.Forms.Button }
    default { New-Object Windows.Forms.TextBox -Property @{ Multiline = $ask.kind -eq 'text' } }
  }
  if ($ask.kind -eq 'password') { $control.UseSystemPasswordChar = $true }
  $control.Dock = 'Fill'
  $control.Text = $ask.text
  $form.Controls.Add($control)
  $form.Activate()
  [void]$control.Focus()
  if ($ask.kind -ne 'button') { $control.Select([int]$ask.from, [int]$ask.length) }
  $script:shown = $ask.id
  $form.Text = "Exam paper $($ask.id)"
})
$timer.Start()
[Windows.Forms.Application]::Run($form)
