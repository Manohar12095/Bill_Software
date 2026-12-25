param(
    [string]$Root = (Split-Path -Parent $PSScriptRoot),
    [string]$OutDir = (Join-Path $PSScriptRoot "exported_json")
)

$ErrorActionPreference = "Stop"
if (!(Test-Path -LiteralPath $OutDir)) {
    [void][System.IO.Directory]::CreateDirectory($OutDir)
}

function Export-Mdb {
    param([string]$MdbPath, [string]$Tag)
    Write-Output "Exporting $MdbPath -> $Tag..."
    $conn = New-Object System.Data.OleDb.OleDbConnection("Provider=Microsoft.Jet.OLEDB.4.0;Data Source=$MdbPath;")
    $conn.Open()
    $tables = ($conn.GetOleDbSchemaTable([System.Data.OleDb.OleDbSchemaGuid]::Tables, $null) |
        Where-Object { $_.TABLE_TYPE -eq 'TABLE' }).TABLE_NAME | Sort-Object

    $result = [ordered]@{
        source = [System.IO.Path]::GetFileName($MdbPath)
        tag = $Tag
        exportedAt = (Get-Date).ToString("o")
        tables = [ordered]@{}
        rowCounts = [ordered]@{}
    }

    foreach ($t in $tables) {
        $da = New-Object System.Data.OleDb.OleDbDataAdapter("SELECT * FROM [$t]", $conn)
        $dt = New-Object System.Data.DataTable
        [void]$da.Fill($dt)
        $rows = New-Object System.Collections.Generic.List[object]
        foreach ($r in $dt.Rows) {
            $obj = [ordered]@{}
            foreach ($col in $dt.Columns) {
                $val = $r[$col.ColumnName]
                if ($val -is [System.DBNull]) {
                    $obj[$col.ColumnName] = $null
                } elseif ($val -is [DateTime]) {
                    $obj[$col.ColumnName] = $val.ToString("yyyy-MM-ddTHH:mm:ss")
                } else {
                    $obj[$col.ColumnName] = $val
                }
            }
            $rows.Add($obj)
        }
        $result.tables[$t] = $rows
        $result.rowCounts[$t] = $rows.Count
    }
    $conn.Close()

    $outPath = Join-Path $OutDir "$Tag.json"
    $json = $result | ConvertTo-Json -Depth 6 -Compress
    [System.IO.File]::WriteAllText($outPath, $json, [System.Text.UTF8Encoding]::new($false))
    Write-Output "  Saved $outPath ($($tables.Count) tables)"
}

Export-Mdb -MdbPath (Join-Path $Root "Company.mdb") -Tag "company"
Export-Mdb -MdbPath (Join-Path $Root "OLD-EXE\data2022 - Copy.mdb") -Tag "data2022"
Export-Mdb -MdbPath (Join-Path $Root "OLD-EXE\data2023.mdb") -Tag "data2023"
