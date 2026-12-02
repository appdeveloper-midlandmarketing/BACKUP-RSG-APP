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
