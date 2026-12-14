const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');

module.exports = {
  apps: [
    {
      name: 'tutorconnect-api',
      cwd: path.join(ROOT_DIR, 'apps/api'),
      script: 'dist/src/main.js',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '700M',
      env: {
        NODE_ENV: 'production',
        PORT: 3001,
        NODE_OPTIONS: '--max-old-space-size=512',
      },
    },
    {
      name: 'tutorconnect-web',
      cwd: path.join(ROOT_DIR, 'apps/web'),
      script: path.join(ROOT_DIR, 'node_modules/next/dist/bin/next'),
      args: 'start -p 3000 -H 127.0.0.1',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '900M',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
        NODE_OPTIONS: '--max-old-space-size=768',
      },
    },
  ],
};
