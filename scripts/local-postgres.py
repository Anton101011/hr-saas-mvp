#!/usr/bin/env python3
"""Start an isolated, loopback-only PostgreSQL development database.
Requires PostgreSQL16 tools on PATH, POSTGRES_BIN or Homebrew's normal prefix.
Never resets an existing cluster or overwrites an existing .env.
"""
import argparse
import os
from pathlib import Path
import secrets
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / '.local'
CLUSTER = ROOT / 'data' / 'postgres-dev'
PORT = '55432'

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['start', 'stop', 'status'])
    args = parser.parse_args()
    executable = shutil.which('pg_ctl')
    prefix = Path(os.environ.get('POSTGRES_BIN', '/opt/homebrew/opt/postgresql@16/bin'))
    if executable and 'POSTGRES_BIN' not in os.environ:
        prefix = Path(executable).parent
    if not (prefix / 'pg_ctl').exists():
        raise SystemExit('Install PostgreSQL16 or set POSTGRES_BIN to its bin directory.')
    STATE.mkdir(mode=0o700, exist_ok=True)
    STATE.chmod(0o700)
    env_file = ROOT / '.env'
    password_file = STATE / 'postgres-password'
    if args.action != 'start':
        result = subprocess.run([str(prefix / 'pg_ctl'), '-D', str(CLUSTER), args.action, *(['-m', 'fast'] if args.action == 'stop' else [])])
        raise SystemExit(result.returncode)
    if not password_file.exists():
        if (CLUSTER / 'PG_VERSION').exists():
            raise SystemExit('Existing cluster has no local password record; refusing to change its credentials.')
        password_file.write_text(secrets.token_urlsafe(30))
        password_file.chmod(0o600)
    password = password_file.read_text().strip()
    if not env_file.exists():
        env_file.write_text('\n'.join([
            f'DATABASE_URL="postgresql://northstar:{password}@127.0.0.1:{PORT}/northstar_hr?schema=public"',
            'PORT=4000',
            'CORS_ORIGINS="http://localhost:3000,http://127.0.0.1:3000"',
            f'JWT_ACCESS_SECRET="{secrets.token_urlsafe(48)}"',
            'BOOTSTRAP_TENANT_SLUG="local"',
            'BOOTSTRAP_TENANT_NAME="Northstar 本地开发企业"',
            'BOOTSTRAP_ADMIN_EMAIL="admin@northstar.local"',
            'BOOTSTRAP_ADMIN_NAME="本地管理员"',
            f'BOOTSTRAP_ADMIN_PASSWORD="{secrets.token_urlsafe(24)}"',
            '',
        ]))
        env_file.chmod(0o600)
    if not (CLUSTER / 'PG_VERSION').exists():
        CLUSTER.parent.mkdir(exist_ok=True)
        subprocess.run([str(prefix / 'initdb'), '-D', str(CLUSTER), '-U', 'northstar', '--auth-local=scram-sha-256', '--auth-host=scram-sha-256', '--encoding=UTF8', '--locale=C', '--pwfile', str(password_file)], check=True)
    status = subprocess.run([str(prefix / 'pg_ctl'), '-D', str(CLUSTER), 'status'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    if status.returncode:
        socket = STATE / 'postgres-socket'
        socket.mkdir(mode=0o700, exist_ok=True)
        subprocess.run([str(prefix / 'pg_ctl'), '-D', str(CLUSTER), '-l', str(STATE / 'postgres.log'), '-o', f'-p {PORT} -h 127.0.0.1 -k {socket}', 'start'], check=True)
    env = {**os.environ, 'PGPASSWORD': password}
    common = ['-h', '127.0.0.1', '-p', PORT, '-U', 'northstar']
    exists = subprocess.run([str(prefix / 'psql'), *common, '-d', 'postgres', '-tAc', "SELECT 1 FROM pg_database WHERE datname='northstar_hr'"], env=env, text=True, capture_output=True, check=True)
    if exists.stdout.strip() != '1':
        subprocess.run([str(prefix / 'createdb'), *common, 'northstar_hr'], env=env, check=True)
    print(f'Local PostgreSQL is ready on 127.0.0.1:{PORT}; credentials stay in .env and .local/.')

if __name__ == '__main__':
    main()
