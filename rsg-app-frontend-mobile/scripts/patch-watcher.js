const fs = require('fs');
const path = require('path');

const targetFile = path.join(
  __dirname,
  '..',
  'node_modules',
  '@expo',
  'metro-file-map',
  'build',
  'watchers',
  'FallbackWatcher.js'
);

if (fs.existsSync(targetFile)) {
  let content = fs.readFileSync(targetFile, 'utf8');

  // 1. Patch isIgnorableFileError to ignore UNKNOWN on win32
  if (!content.includes("(error.code === 'UNKNOWN' && platform === 'win32')")) {
    const target = "error.code === 'EPERM' && platform === 'win32';";
    const replacement = "(error.code === 'EPERM' && platform === 'win32') ||\n    (error.code === 'UNKNOWN' && platform === 'win32');";
    if (content.includes(target)) {
      content = content.replace(target, replacement);
    }
  }

  // 2. Add polling fields and method to FallbackWatcher for Windows SMB network share support
  if (!content.includes('#pollTimer = null;')) {
    const classFieldsTarget = '#watched = Object.create(null);';
    const classFieldsReplacement = '#watched = Object.create(null);\n    #pollTimer = null;\n    #fileMtimes = new Map();';
    if (content.includes(classFieldsTarget)) {
      content = content.replace(classFieldsTarget, classFieldsReplacement);
    }
  }

  // 3. Trigger #startPolling in startWatching()
  if (!content.includes('this.#startPolling();')) {
    const startWatchingTarget = 'this.#checkedEmitError, this.ignored);\n        });\n    }';
    const startWatchingReplacement = 'this.#checkedEmitError, this.ignored);\n        });\n        this.#startPolling();\n    }';
    if (content.includes(startWatchingTarget)) {
      content = content.replace(startWatchingTarget, startWatchingReplacement);
    }
  }

  // 4. Inject #startPolling implementation
  if (!content.includes('#startPolling() {')) {
    const pollingMethod = `
    #startPolling() {
        const POLL_INTERVAL = 800;
        this.#pollTimer = setInterval(async () => {
            try {
                for (const dir of Object.keys(this.#dirRegistry)) {
                    const files = this.#dirRegistry[dir];
                    if (!files) continue;
                    for (const filename of Object.keys(files)) {
                        const fullPath = _path().default.join(dir, filename);
                        try {
                            const stat = await fsPromises.lstat(fullPath);
                            const prev = this.#fileMtimes.get(fullPath);
                            const current = stat.mtimeMs;
                            if (prev !== undefined && current > prev) {
                                this.#fileMtimes.set(fullPath, current);
                                this.#normalizeChange(dir, 'change', filename);
                            } else if (prev === undefined) {
                                this.#fileMtimes.set(fullPath, current);
                            }
                        } catch (err) {
                            if (this.#fileMtimes.has(fullPath)) {
                                this.#fileMtimes.delete(fullPath);
                                this.#normalizeChange(dir, 'rename', filename);
                            }
                        }
                    }
                    try {
                        const currentDirFiles = await fsPromises.readdir(dir);
                        for (const child of currentDirFiles) {
                            if (!files[child]) {
                                const childPath = _path().default.join(dir, child);
                                try {
                                    const childStat = await fsPromises.lstat(childPath);
                                    if (!childStat.isDirectory()) {
                                        this.#fileMtimes.set(childPath, childStat.mtimeMs);
                                        this.#normalizeChange(dir, 'change', child);
                                    }
                                } catch (_) {}
                            }
                        }
                    } catch (_) {}
                }
            } catch (_) {}
        }, POLL_INTERVAL);
    }
`;
    const injectBeforeStopWatching = 'async stopWatching() {';
    if (content.includes(injectBeforeStopWatching)) {
      content = content.replace(injectBeforeStopWatching, pollingMethod + '\n    async stopWatching() {');
    }
  }

  // 5. Clean up pollTimer in stopWatching()
  if (!content.includes('clearInterval(this.#pollTimer);')) {
    const stopWatchingTarget = 'async stopWatching() {\n        await super.stopWatching();';
    const stopWatchingReplacement = 'async stopWatching() {\n        if (this.#pollTimer) {\n            clearInterval(this.#pollTimer);\n            this.#pollTimer = null;\n        }\n        await super.stopWatching();';
    if (content.includes(stopWatchingTarget)) {
      content = content.replace(stopWatchingTarget, stopWatchingReplacement);
    }
  }

  fs.writeFileSync(targetFile, content, 'utf8');
  console.log('[patch-watcher] Successfully applied SMB polling patch to FallbackWatcher.js.');
}

// Patch @expo/cli Windows browser opener so URLs containing '&' (like OAuth login) do not crash cmd.exe
const expoOpenFile = path.join(
  __dirname,
  '..',
  'node_modules',
  'expo',
  'node_modules',
  '@expo',
  'cli',
  'build',
  'src',
  'utils',
  'open.js'
);

if (fs.existsSync(expoOpenFile)) {
  let openContent = fs.readFileSync(expoOpenFile, 'utf8');
  if (!openContent.includes('EXPO_OPEN_TARGET')) {
    const oldWinStart = `async function spawnWindowsStartAsync(target, browserApp, browserArgs) {
    // Windows preserves env var case in Node, but the OS variable is \`SystemRoot\`.
    const systemRoot = process.env.SYSTEMROOT ?? process.env.SystemRoot ?? 'C:\\\\Windows';
    const cmd = _path().default.join(systemRoot, 'System32', 'cmd.exe');
    // \`start ""\` — the empty quoted string is the window title, so the URL isn't
    // interpreted as a title argument.
    const startArgs = [
        '/c',
        'start',
        '""'
    ];
    if (browserApp) startArgs.push(browserApp);
    startArgs.push(target, ...browserArgs);
    await (0, _spawnasync().default)(cmd, startArgs, {
        stdio: 'ignore'
    });
}`;
    const newWinStart = `async function spawnWindowsStartAsync(target, browserApp, browserArgs) {
    // Use PowerShell Start-Process with env vars so '&' in URLs (e.g. OAuth login)
    // is never split or mangled by cmd.exe /c start.
    const systemRoot = process.env.SYSTEMROOT ?? process.env.SystemRoot ?? 'C:\\\\Windows';
    const powershell = _path().default.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const psScript = browserApp
        ? 'Start-Process -FilePath $env:EXPO_OPEN_BROWSER -ArgumentList $env:EXPO_OPEN_TARGET'
        : 'Start-Process -FilePath $env:EXPO_OPEN_TARGET';
    await (0, _spawnasync().default)(powershell, [
        '-NoProfile',
        '-NonInteractive',
        '-WindowStyle',
        'Hidden',
        '-Command',
        psScript
    ], {
        stdio: 'ignore',
        env: {
            ...process.env,
            EXPO_OPEN_TARGET: target,
            ...(browserApp ? { EXPO_OPEN_BROWSER: browserApp } : {})
        }
    });
}`;
    if (openContent.includes(oldWinStart)) {
      openContent = openContent.replace(oldWinStart, newWinStart);
      fs.writeFileSync(expoOpenFile, openContent, 'utf8');
      console.log('[patch-watcher] Patched @expo/cli open.js for Windows URL handling.');
    }
  }
}

const expoSsoFile = path.join(
  __dirname,
  '..',
  'node_modules',
  'expo',
  'node_modules',
  '@expo',
  'cli',
  'build',
  'src',
  'api',
  'user',
  'expoSsoLauncher.js'
);

if (fs.existsSync(expoSsoFile)) {
  let ssoContent = fs.readFileSync(expoSsoFile, 'utf8');
  const oldCall = '(0, _open.openBrowserAsync)(authorizeUrl);';
  const newCall = '(0, _open.openBrowserAsync)(authorizeUrl).catch(()=>{});';
  if (ssoContent.includes(oldCall)) {
    ssoContent = ssoContent.replace(oldCall, newCall);
    fs.writeFileSync(expoSsoFile, ssoContent, 'utf8');
    console.log('[patch-watcher] Patched @expo/cli expoSsoLauncher.js to catch browser-open errors.');
  }
}
