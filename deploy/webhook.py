#!/usr/bin/env python3
"""GitHub webhook listener that deploys tabletennis-scorer once CI passes.

GitHub sends a `workflow_run` event when the CI workflow finishes. When it
finished successfully on a push to the branch checked out in REPO_PATH, this
backs up the SQLite database, fast-forwards to the commit CI tested, and runs
`docker compose up -d --build`. Failed runs, pull requests and other branches
are ignored, so a red build never reaches the server.

The deploy runs in a background thread and the request is answered with 202
straight away, because GitHub gives up on a delivery after 10 seconds.
Results go to the journal:
    journalctl -u tabletennis-webhook -f

The shared secret is read from SECRET_FILE (chmod 600), never from this file.
"""

import hashlib
import hmac
import json
import os
import subprocess
import sys
import threading
import time
import urllib.request
from http.server import HTTPServer, BaseHTTPRequestHandler

SECRET_FILE = os.path.expanduser("~/.config/webhooks/tabletennis.secret")
REPO_PATH = "/opt/tabletennis-scorer"
SERVICE = "tabletennis-scorer"
PORT = 9120
HEALTH_URL = "http://127.0.0.1:8095/healthz"
WORKFLOW = "CI"
KEEP_BACKUPS = 10

with open(SECRET_FILE) as f:
    SECRET = f.read().strip().encode()

deploy_lock = threading.Lock()


def run(cmd, **kw):
    # REPO_PATH is root-owned and the service user is not in the docker group.
    return subprocess.run(["sudo", "-n", *cmd], capture_output=True, text=True, timeout=600, **kw)


def log(msg, err=False):
    print(msg, file=sys.stderr if err else sys.stdout, flush=True)


def healthy():
    for _ in range(15):
        try:
            with urllib.request.urlopen(HEALTH_URL, timeout=2) as r:
                if r.status == 200:
                    return True
        except OSError:
            pass
        time.sleep(2)
    return False


def current_branch():
    return run(["git", "-C", REPO_PATH, "symbolic-ref", "--short", "HEAD"]).stdout.strip()


def backup():
    b = run(["docker", "compose", "exec", "-T", SERVICE, "node", "server/cli.js", "backup"], cwd=REPO_PATH)
    if b.returncode != 0:
        log(f"backup error: {b.stderr.strip()}", err=True)
        return False
    log(b.stdout.strip())
    run(["docker", "compose", "exec", "-T", SERVICE, "sh", "-c",
         f"ls -t /data/backup-*.db | tail -n +{KEEP_BACKUPS + 1} | xargs -r rm"], cwd=REPO_PATH)
    return True


def deploy(branch, sha):
    with deploy_lock:
        if current_branch() != branch:
            log(f"{branch} is no longer checked out, skipping")
            return
        old_sha = run(["git", "-C", REPO_PATH, "rev-parse", "HEAD"]).stdout.strip()
        if old_sha == sha:
            log(f"already at {sha[:8]}, nothing to deploy")
            return
        run(["git", "-C", REPO_PATH, "fetch", "origin", branch])
        # Only move forward, and only to the commit CI tested.
        if run(["git", "-C", REPO_PATH, "merge-base", "--is-ancestor", "HEAD", sha]).returncode != 0:
            log(f"{sha[:8]} is not ahead of {old_sha[:8]}, skipping", err=True)
            return
        if not backup():
            return
        merge = run(["git", "-C", REPO_PATH, "merge", "--ff-only", sha])
        if merge.returncode != 0:
            log(f"git merge error: {merge.stderr.strip()}", err=True)
            return
        up = run(["docker", "compose", "up", "-d", "--build"], cwd=REPO_PATH)
        if up.returncode != 0:
            log(f"docker compose error: {up.stderr.strip()}", err=True)
            return
        if not healthy():
            log(f"deployed {sha[:8]} but {HEALTH_URL} is not answering", err=True)
            return
        log(f"deployed {old_sha[:8]} -> {sha[:8]}")


class WebhookHandler(BaseHTTPRequestHandler):
    def reply(self, status, text):
        self.send_response(status)
        self.end_headers()
        self.wfile.write(text.encode())

    def do_POST(self):
        if self.path != "/webhook":
            return self.reply(404, "Not found")
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        expected = "sha256=" + hmac.new(SECRET, body, hashlib.sha256).hexdigest()
        if not hmac.compare_digest(self.headers.get("X-Hub-Signature-256", ""), expected):
            return self.reply(403, "Invalid signature")

        event = self.headers.get("X-GitHub-Event", "")
        if event == "ping":
            return self.reply(200, "pong")
        if event != "workflow_run":
            return self.reply(200, f"Ignored {event}")
        payload = json.loads(body)
        wr = payload.get("workflow_run") or {}
        branch = current_branch()
        if payload.get("action") != "completed" or wr.get("name") != WORKFLOW:
            return self.reply(200, "Ignored (not a finished CI run)")
        if wr.get("event") != "push" or wr.get("head_branch") != branch:
            return self.reply(200, f"Ignored (deployed branch is {branch})")
        if wr.get("conclusion") != "success":
            log(f"CI {wr.get('conclusion')} for {wr.get('head_sha', '')[:8]}, not deploying")
            return self.reply(200, "Ignored (CI did not pass)")

        threading.Thread(target=deploy, args=(branch, wr["head_sha"]), daemon=True).start()
        self.reply(202, "Deploy started")

    def log_message(self, format, *args):
        print(f"[webhook] {args[0]}", flush=True)


if __name__ == "__main__":
    server = HTTPServer(("127.0.0.1", PORT), WebhookHandler)
    print(f"Webhook listener on port {PORT}", flush=True)
    server.serve_forever()
