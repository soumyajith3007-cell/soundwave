import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const localSdk = process.env.LOCALAPPDATA
  && join(process.env.LOCALAPPDATA, 'Soundwave', 'dotnet', 'dotnet.exe');
const dotnet = localSdk && existsSync(localSdk) ? localSdk : 'dotnet';
const architecture = process.argv[2] ?? process.arch;
const destination = process.argv[3] ?? 'engine-bin';
if (!['x64', 'arm64'].includes(architecture)) throw new Error(`Unsupported Windows architecture: ${architecture}`);
const build = spawnSync(dotnet, [
  'publish', 'engine/Soundwave.Engine.csproj', '-c', 'Release',
  '-r', `win-${architecture}`,
  '--self-contained', 'true', '-o', destination,
], { stdio: 'inherit' });
if (build.error) console.error(build.error.message);
process.exitCode = build.status ?? 1;
