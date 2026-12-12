import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';
import {execSync} from 'child_process';

// Version shown in the app (commit and build date), so it is easy to check which build is running.
function appVersion(): string {
  let commit = 'unknown';
  try { commit = execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { /* not a git checkout */ }
  return `${commit} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
}

// Folders the server writes to while running (database files, archives, logs, uploads). Vite must
// not watch them: any change there makes it reload the page, which throws the user back to the
// Metro hub (e.g. saving a maintenance record writes the database and the asset folder).
const RUNTIME_DIRS = [
  'data', 'logs', 'backups', 'capture', 'hotfolders',
  'asset archive', 'tickets archive', 'ticket requests', 'letters archive', 'organization_devices',
];
const runtimeIgnored = [
  ...RUNTIME_DIRS.map(d => path.resolve(__dirname, d).replace(/\\/g, '/') + '/**'),
  ...[process.env.LAS_ARCHIVE_ROOT, process.env.CAPTURE_ROOT].filter(Boolean).map(d => path.resolve(d!).replace(/\\/g, '/') + '/**'),
];

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    define: {
      __APP_VERSION__: JSON.stringify(appVersion()),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : { ignored: runtimeIgnored },
    },
  };
});
