import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const script = readFileSync(join(process.cwd(), 'scripts/qa/test-holiday-management-migration.ps1'), 'utf8');

test('local identity check compares exact database, user, port and normalized loopback host', () => {
  assert.match(script, /current_database\(\) \|\| '\|'/);
  assert.match(script, /coalesce\(inet_server_port\(\)::text,'<null>'\)/);
  assert.match(script, /current_user \|\| '\|'[\s\S]*host\(inet_server_addr\(\)\)/);
  assert.match(script, /\$actualDatabase -cne \$expectedDatabase/);
  assert.match(script, /\$actualUser -cne \$expectedOwner/);
  assert.match(script, /\$actualAddress -notin @\('127\.0\.0\.1','::1'\)/);
  assert.match(script, /\$actualPort -cne \[string\]\$expectedPort/);
  assert.match(script, /-split '\\\|', 4/);
  assert.doesNotMatch(script, /inet_server_addr\(\)::text/);
});

test('PowerShell passes SQL through stdin and joins multiline psql output before comparisons', () => {
  assert.match(script, /\$sql \| & psql\.exe/);
  assert.doesNotMatch(script, /psql\.exe[^\r\n]*\s-c\s/);
  assert.match(script, /\[string\]::Join\(\[Environment\]::NewLine/);
  assert.match(script, /\$code = \$LASTEXITCODE/);
});

test('local migration URL sources agree and an applied migration resumes at verification', () => {
  assert.match(script, /\$env:DATABASE_URL = \$ownerUrl\s+\$env:DIRECT_URL = \$ownerUrl/);
  assert.match(script, /\$ownerUrl = ConvertTo-LocalUrl \$expectedOwner \$ownerPassword/);
  assert.match(script, /\$runtimeUrl = ConvertTo-LocalUrl \$expectedRuntime \$runtimePassword/);
  assert.match(script, /elseif \(\$targetMigration -notin \$appliedNames\) \{ throw/);
  assert.match(script, /\$postHistory = Invoke-LocalPsql/);
});
