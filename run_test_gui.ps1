Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$form = New-Object System.Windows.Forms.Form
$form.Text = 'eRetail Test Runner'
$form.StartPosition = 'CenterScreen'
$form.Size = New-Object System.Drawing.Size(420,150)
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false

$label = New-Object System.Windows.Forms.Label
$label.Text = 'Select test to run:'
$label.Location = New-Object System.Drawing.Point(15,10)
$label.AutoSize = $true
$form.Controls.Add($label)

# Populate combo with spec files from the tests directory
$testsDir = Join-Path $PSScriptRoot 'tests'
if (-not (Test-Path $testsDir)) { New-Item -ItemType Directory -Path $testsDir | Out-Null }
$testFiles = Get-ChildItem -Path $testsDir -Filter '*.spec.js' -File | Sort-Object Name

$combo = New-Object System.Windows.Forms.ComboBox
$combo.Location = New-Object System.Drawing.Point(15,30)
$combo.Size = New-Object System.Drawing.Size(370,24)
$combo.DropDownStyle = 'DropDownList'

if ($testFiles.Count -eq 0) {
    $combo.Items.Add('No tests found') | Out-Null
    $combo.Enabled = $false
} else {
    foreach ($f in $testFiles) { $combo.Items.Add($f.Name) | Out-Null }
    $combo.SelectedIndex = 0
}

$form.Controls.Add($combo)

$btnRun = New-Object System.Windows.Forms.Button
$btnRun.Text = 'Run'
$btnRun.Location = New-Object System.Drawing.Point(215,70)
$btnRun.Size = New-Object System.Drawing.Size(80,30)
$btnRun.Add_Click({
    if ($combo.Enabled -eq $false) { [System.Windows.Forms.MessageBox]::Show('No test files found in the tests folder.','Error',[System.Windows.Forms.MessageBoxButtons]::OK,[System.Windows.Forms.MessageBoxIcon]::Error) | Out-Null; return }
    $sel = $combo.SelectedItem
    $selected = $testFiles | Where-Object { $_.Name -eq $sel }
    if (-not $selected) { [System.Windows.Forms.MessageBox]::Show('Selected test not found.','Error') | Out-Null; return }

    # Run the test from the script folder so paths resolve correctly
    $testName = $selected.Name
    $cmd = "npx playwright test `"$testName`" --headed"
    Start-Process -FilePath 'cmd.exe' -ArgumentList "/k", $cmd -WorkingDirectory $PSScriptRoot
})
$form.Controls.Add($btnRun)

$btnClose = New-Object System.Windows.Forms.Button
$btnClose.Text = 'Close'
$btnClose.Location = New-Object System.Drawing.Point(305,70)
$btnClose.Size = New-Object System.Drawing.Size(80,30)
$btnClose.Add_Click({ $form.Close() })
$form.Controls.Add($btnClose)

[void]$form.ShowDialog()
