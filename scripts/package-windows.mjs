import { spawnSync } from 'node:child_process';
import { build, Platform, Arch } from 'electron-builder';

process.env.CSC_IDENTITY_AUTO_DISCOVERY ??= 'false';

const architectures = process.argv.slice(2);
if (architectures.length === 0) architectures.push('x64', 'arm64');
if (architectures.some(arch => !['x64', 'arm64'].includes(arch))) {
  throw new Error('Choose x64 or arm64.');
}

function run(script, args = []) {
  const result = spawnSync(process.execPath, [script, ...args], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run('node_modules/vite/bin/vite.js', ['build']);
for (const arch of architectures) {
  const engine = `package-engine/${arch}`;
  run('scripts/build-engine.mjs', [arch, engine]);
  await build({
    publish: 'never',
    targets: Platform.WINDOWS.createTarget(['nsis'], Arch[arch]),
    config: {
      appId: 'com.soundwave.mixer',
      productName: 'Soundwave',
      directories: { output: 'release' },
      artifactName: 'Soundwave-Setup-${version}-${arch}.${ext}',
      files: ['desktop/**', 'dist/**', 'package.json', 'LICENSE'],
      extraResources: [
        { from: engine, to: 'engine-bin' },
        { from: 'build/licenses', to: 'licenses' },
      ],
      win: {
        icon: 'build/soundwave.ico',
      },
      nsis: {
        installerIcon: 'build/soundwave.ico',
        uninstallerIcon: 'build/soundwave.ico',
        oneClick: false,
        perMachine: false,
        allowElevation: false,
        allowToChangeInstallationDirectory: true,
        createDesktopShortcut: true,
      },
    },
  });
}
