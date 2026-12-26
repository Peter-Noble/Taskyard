import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Six 10 MiB attachments plus multipart headers and comment text.
  experimental: { middlewareClientMaxBodySize: 61 * 1024 * 1024 },
  distDir: process.env.NEXT_DIST_DIR || '.next',
  serverExternalPackages: ['better-sqlite3'],
  transpilePackages: ['@taskyard/core', '@taskyard/db', '@taskyard/protocol'],
};

export default nextConfig;
