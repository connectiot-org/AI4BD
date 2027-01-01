#!/usr/bin/env bash
# Run ONE test file against a freshly reset local PostgreSQL schema.
# Usage: run-one.sh tests/site.test.mjs
set -u
cd "$(dirname "$0")/../.."
export DATABASE_URL='postgres://test@127.0.0.1:5433/postgres'
node tools/pg/reset.mjs >/dev/null || { echo "PostgreSQL is not running on 5433"; exit 2; }
AI4BD_TEST_PG=1 node --test --test-concurrency=1 "$1" 2>&1 | grep -E "^(✔|✖|ℹ (tests|pass|fail))"
