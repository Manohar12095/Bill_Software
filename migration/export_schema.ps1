param(
    [string]$Root = (Split-Path -Parent $PSScriptRoot),
    [string]$OutDir = (Join-Path $PSScriptRoot "exported_json")
)

$ErrorActionPreference = "Stop"
if (!(Test-Path -LiteralPath $OutDir)) {
    [void][System.IO.Directory]::CreateDirectory($OutDir)
}

function Get-MdbSchema {
    param([string]$MdbPath)
    $conn = New-Object System.Data.OleDb.OleDbConnection("Provider=Microsoft.Jet.OLEDB.4.0;Data Source=$MdbPath;")
    $conn.Open()
    $tables = ($conn.GetOleDbSchemaTable([System.Data.OleDb.OleDbSchemaGuid]::Tables, $null) |
        Where-Object { $_.TABLE_TYPE -eq 'TABLE' }).TABLE_NAME | Sort-Object

    $colsTable = $conn.GetOleDbSchemaTable([System.Data.OleDb.OleDbSchemaGuid]::Columns, $null)
    $idxTable = $conn.GetOleDbSchemaTable([System.Data.OleDb.OleDbSchemaGuid]::Indexes, $null)

    $schema = [ordered]@{}
    foreach ($t in $tables) {
        $cols = $colsTable | Where-Object { $_.TABLE_NAME -eq $t } | Sort-Object ORDINAL_POSITION | ForEach-Object {
            [ordered]@{
                name = $_.COLUMN_NAME
                oleDbType = [string]([System.Data.OleDb.OleDbType]$_.DATA_TYPE)
                nullable = [bool]$_.IS_NULLABLE
                maxLength = if ($_.CHARACTER_MAXIMUM_LENGTH -is [System.DBNull]) { $null } else { [int]$_.CHARACTER_MAXIMUM_LENGTH }
                precision = if ($_.NUMERIC_PRECISION -is [System.DBNull]) { $null } else { [int]$_.NUMERIC_PRECISION }
                scale = if ($_.NUMERIC_SCALE -is [System.DBNull]) { $null } else { [int]$_.NUMERIC_SCALE }
                autoIncrement = $false
            }
        }
        $indexes = $idxTable | Where-Object { $_.TABLE_NAME -eq $t } | ForEach-Object {
            [ordered]@{
                indexName = $_.INDEX_NAME
                columnName = $_.COLUMN_NAME
                primaryKey = [bool]$_.PRIMARY_KEY
                unique = [bool]$_.UNIQUE
                ordinal = if ($_.ORDINAL_POSITION -is [System.DBNull]) { $null } else { [int]$_.ORDINAL_POSITION }
            }
        }
        # Detect AutoIncrement via DataReader/FillSchema on top 0
        $da = New-Object System.Data.OleDb.OleDbDataAdapter("SELECT * FROM [$t] WHERE 1=0", $conn)
        $dt = New-Object System.Data.DataTable
        [void]$da.FillSchema($dt, [System.Data.SchemaType]::Source)
        foreach ($c in $cols) {
            if ($dt.Columns.Contains($c.name)) {
                $c.autoIncrement = [bool]$dt.Columns[$c.name].AutoIncrement
            }
        }
        $schema[$t] = [ordered]@{
            columns = @($cols)
            indexes = @($indexes)
        }
    }
    $conn.Close()
    return $schema
}

$out = [ordered]@{
    company = Get-MdbSchema (Join-Path $Root "Company.mdb")
    data2022 = Get-MdbSchema (Join-Path $Root "OLD-EXE\data2022 - Copy.mdb")
    data2023 = Get-MdbSchema (Join-Path $Root "OLD-EXE\data2023.mdb")
}
$outPath = Join-Path $OutDir "schema.json"
[System.IO.File]::WriteAllText($outPath, ($out | ConvertTo-Json -Depth 8), [System.Text.UTF8Encoding]::new($false))
Write-Output "Saved schema to $outPath"
