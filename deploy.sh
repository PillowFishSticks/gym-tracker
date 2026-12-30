#!/bin/sh
# Publishes the app to Cloudflare. Only the files listed here go live (never /sync, which holds sign-in codes).
set -e
cd "$(dirname "$0")"
rm -rf dist
mkdir dist
cp -r index.html styles.css sw.js manifest.webmanifest js icons dist/
npx --yes wrangler deploy
