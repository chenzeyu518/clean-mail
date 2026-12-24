#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
openssl req -x509 -newkey rsa:2048 -keyout key.pem -out cert.pem -days 2 -nodes -subj "/CN=127.0.0.1" 2>/dev/null
trap 'rm -f key.pem cert.pem' EXIT
NODE_TLS_REJECT_UNAUTHORIZED=0 node mock-imap.test.mjs
node units.test.mjs
