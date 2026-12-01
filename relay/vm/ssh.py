#!/usr/bin/env python3
"""VM helper: run a shell command or upload a file over SSH (paramiko).

Usage:
  python3 ssh.py run "<command>"
  python3 ssh.py put <local> <remote>
  python3 ssh.py get <remote> <local>
"""
import sys, os
import paramiko

KEY = os.path.join(os.path.dirname(__file__), "../../../../downloads/ssh-key-2026-12-01.key")
HOST = "168.110.4.96"
USER = "opc"


def client():
    k = paramiko.RSAKey.from_private_key_file(os.path.abspath(KEY))
    c = paramiko.SSHClient()
    c.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    c.connect(HOST, username=USER, pkey=k, timeout=25, banner_timeout=25, auth_timeout=25)
    return c


def main():
    mode = sys.argv[1]
    if mode == "run":
        cmd = sys.argv[2]
        with client() as c:
            stdin, stdout, stderr = c.exec_command(cmd, timeout=180)
            out = stdout.read().decode(errors="replace")
            err = stderr.read().decode(errors="replace")
            code = stdout.channel.recv_exit_status()
            if out:
                print(out, end="")
            if err:
                print("--- stderr ---", file=sys.stderr)
                print(err, end="", file=sys.stderr)
            sys.exit(code)
    elif mode == "put":
        local, remote = sys.argv[2], sys.argv[3]
        with client() as c:
            sftp = c.open_sftp()
            sftp.put(os.path.abspath(local), remote)
            print(f"uploaded {local} -> {remote} ({os.path.getsize(local)} bytes)")
    elif mode == "get":
        remote, local = sys.argv[2], sys.argv[3]
        with client() as c:
            sftp = c.open_sftp()
            sftp.get(remote, os.path.abspath(local))
            print(f"downloaded {remote} -> {local}")
    else:
        raise SystemExit("unknown mode")


if __name__ == "__main__":
    main()
