"""The ops:deploy scripts, run for real against a fake Coolify and a fake live app."""

import json
import os
import subprocess
import threading
import time
from collections.abc import Iterator
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

SKILL = Path(__file__).parents[1] / "plugins/ops/skills/deploy"
TOKEN = "s3cr3t-t0ken"
OLD = "0" * 40


def find_sh() -> str:
    """Git's own sh on Windows, where a bare sh may be missing and bash may be WSL's."""
    if os.name != "nt":
        return "sh"
    exec_path = subprocess.run(
        ["git", "--exec-path"], capture_output=True, text=True, check=True
    ).stdout.strip()
    return str(Path(exec_path).parents[2] / "usr/bin/sh.exe")


SH = find_sh()


@dataclass
class Coolify:
    """Answers like Coolify 4.7, and serves the live app's health at /health."""

    url: str = ""
    token_status: int = 200
    apps: tuple[str, ...] = ("app1",)
    deploy_status: int = 200
    states: list[str] = field(default_factory=lambda: ["in_progress", "finished"])
    health: list[str] = field(default_factory=list)
    reply: str | None = None
    calls: list[tuple[str, str, str, str | None]] = field(default_factory=list)

    def next_of(self, answers: list[str]) -> str:
        return answers.pop(0) if len(answers) > 1 else answers[0]

    def answer(self, method: str, path: str, body: str) -> tuple[int, str]:
        if path == "/health":
            return 200, self.next_of(self.health)
        path = path.removeprefix("/api/v1")
        if self.reply is not None:
            return 200, self.reply
        if path.startswith("/deployments/applications/"):
            app = path.rsplit("/", 1)[1].partition("?")[0]
            if self.token_status == 200 and app not in self.apps:
                return 404, '{"message":"Application not found."}'
            return self.token_status, '{"count":0,"deployments":[]}'
        if path == "/deploy" and method == "POST":
            started = [
                {
                    "message": "queued",
                    "resource_uuid": app,
                    "deployment_uuid": "d" + app,
                }
                for app in json.loads(body)["uuid"].split(",")
                if app in self.apps
            ]
            return self.deploy_status, json.dumps(
                {"deployments": started}, separators=(",", ":")
            )
        if path.startswith("/deployments/"):
            state = {
                "deployment_url": "/project/p/deployment/d",
                "status": self.next_of(self.states),
            }
            return self.token_status, json.dumps(state, separators=(",", ":")).replace(
                "/", "\\/"
            )
        return 404, '{"message":"Not found."}'

    def asked(self, method: str, path: str) -> int:
        return sum(m == method and p.startswith(path) for m, p, _, _ in self.calls)


@pytest.fixture
def coolify() -> Iterator[Coolify]:
    fake = Coolify()

    class Handler(BaseHTTPRequestHandler):
        def handle_any(self) -> None:
            length = int(self.headers.get("Content-Length") or 0)
            body = self.rfile.read(length).decode()
            fake.calls.append(
                (self.command, self.path, body, self.headers.get("Authorization"))
            )
            status, text = fake.answer(self.command, self.path, body)
            self.send_response(status)
            self.end_headers()
            self.wfile.write(text.encode())

        do_GET = do_POST = do_PATCH = handle_any

        def log_message(self, *args: object) -> None:
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    fake.url = f"http://127.0.0.1:{server.server_port}"
    yield fake
    server.shutdown()
    server.server_close()


@pytest.fixture
def remote(tmp_path: Path) -> tuple[Path, str]:
    """A git remote whose main is at the returned commit."""
    path = tmp_path / "remote"
    identity = ["-c", "user.name=t", "-c", "user.email=t@example.com"]
    subprocess.run(["git", "init", "-q", "-b", "main", str(path)], check=True)
    subprocess.run(
        ["git", *identity, "commit", "-q", "--allow-empty", "-m", "x"],
        cwd=path,
        check=True,
    )
    head = subprocess.run(
        ["git", "rev-parse", "HEAD"],
        cwd=path,
        capture_output=True,
        text=True,
        check=True,
    )
    return path, head.stdout.strip()


def run(
    script: str, *args: str, env: dict[str, str], stdin: str = ""
) -> subprocess.CompletedProcess[str]:
    clean = {
        key: value
        for key, value in os.environ.items()
        if not key.upper().endswith("_PROXY")
        and not key.startswith(("COOLIFY_", "CI_"))
    }
    result = subprocess.run(
        [SH, (SKILL / script).as_posix(), *args],
        env=clean | env,
        input=stdin,
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=60,
    )
    assert TOKEN not in result.stdout + result.stderr
    return result


@dataclass
class Deploy:
    coolify: Coolify
    remote: Path
    commit: str

    def __call__(self, **env: str) -> subprocess.CompletedProcess[str]:
        settings = {
            "COOLIFY_URL": self.coolify.url,
            "COOLIFY_TOKEN": TOKEN,
            "COOLIFY_APPS": "app1",
            "HEALTH_URLS": f"{self.coolify.url}/health",
            "CI_COMMIT_SHA": self.commit,
            "CI_DEFAULT_BRANCH": "main",
            "DEPLOY_REMOTE": self.remote.as_posix(),
            "DEPLOY_INTERVAL": "0",
            "DEPLOY_TIMEOUT": "20",
            "DEPLOY_PROOF_WAIT": "1",
        }
        return run("templates/deploy.sh", env=settings | env)


@pytest.fixture
def deploy(coolify: Coolify, remote: tuple[Path, str]) -> Deploy:
    path, commit = remote
    coolify.health = [json.dumps({"commit": OLD}), json.dumps({"commit": commit})]
    return Deploy(coolify, path, commit)


def test_passes_once_the_live_app_names_the_commit(deploy: Deploy) -> None:
    result = deploy()
    assert result.returncode == 0, result.stderr
    assert "deployed and proven" in result.stdout
    posts = [c for c in deploy.coolify.calls if c[0] == "POST"]
    assert [(p[1], json.loads(p[2])) for p in posts] == [
        ("/api/v1/deploy", {"uuid": "app1", "force": False})
    ]
    assert posts[0][3] == f"Bearer {TOKEN}"


@pytest.mark.parametrize(
    "template", ['{{"version": "{}"}}', "{}", '{{"a":{{"sha":"{}"}}}}']
)
def test_the_commit_may_be_anywhere_in_the_reply(deploy: Deploy, template: str) -> None:
    deploy.coolify.health = [template.format(deploy.commit)]
    assert deploy().returncode == 0


def test_a_healthy_old_version_is_not_proof(deploy: Deploy) -> None:
    deploy.coolify.health = ['{"status":"ok"}']
    before = time.monotonic()
    result = deploy()
    assert result.returncode == 1
    assert "does not return SOURCE_COMMIT" in result.stderr
    assert time.monotonic() - before < 15, "waited for the timeout, not the proof wait"


def test_a_failed_build_fails_at_once_with_its_log(deploy: Deploy) -> None:
    deploy.coolify.states = ["queued", "failed"]
    result = deploy()
    assert result.returncode == 1
    assert "ended as failed" in result.stderr
    assert f"{deploy.coolify.url}/project/p/deployment/d" in result.stderr


def test_a_redeploy_of_the_live_commit_still_waits_for_its_build(
    deploy: Deploy,
) -> None:
    deploy.coolify.health = [deploy.commit]
    deploy.coolify.states = ["in_progress", "failed"]
    assert deploy().returncode == 1


def test_a_moved_branch_deploys_nothing(deploy: Deploy) -> None:
    result = deploy(CI_COMMIT_SHA=OLD)
    assert result.returncode == 1
    assert "deploy from the newer pipeline" in result.stderr
    assert deploy.coolify.asked("POST", "/") == 0


@pytest.mark.parametrize(
    ("env", "token_status", "message"),
    [
        ({}, 401, "rejected COOLIFY_TOKEN"),
        ({"COOLIFY_APPS": "app1,typo"}, 200, "no application typo"),
        ({"HEALTH_URLS": ""}, 403, "nothing could prove this deploy"),
    ],
)
def test_a_bad_setup_is_found_before_deploying(
    deploy: Deploy, env: dict[str, str], token_status: int, message: str
) -> None:
    deploy.coolify.token_status = token_status
    result = deploy(**env)
    assert result.returncode == 1
    assert message in result.stderr
    assert deploy.coolify.asked("POST", "/") == 0


def test_a_deploy_only_token_relies_on_the_live_app(deploy: Deploy) -> None:
    deploy.coolify.token_status = 403
    assert deploy().returncode == 0
    assert deploy.coolify.asked("GET", "/api/v1/deployments/dapp1") == 0


def test_a_worker_with_no_address_relies_on_coolify(deploy: Deploy) -> None:
    result = deploy(HEALTH_URLS="")
    assert result.returncode == 0, result.stderr
    assert deploy.coolify.asked("GET", "/health") == 0


def test_every_application_must_finish(deploy: Deploy) -> None:
    deploy.coolify.apps = ("app1", "app2")
    deploy.coolify.states = ["finished", "failed"]
    result = deploy(COOLIFY_APPS="app1,app2")
    assert result.returncode == 1
    assert "deployment dapp2 ended as failed" in result.stderr


def test_a_server_error_is_not_sent_again(deploy: Deploy) -> None:
    deploy.coolify.deploy_status = 500
    assert deploy().returncode == 1
    assert deploy.coolify.asked("POST", "/api/v1/deploy") == 1


def test_an_application_that_did_not_start_fails_the_job(deploy: Deploy) -> None:
    deploy.coolify.reply = (
        '{"deployments":[{"message":"Unauthorized","resource_uuid":"app1"}]}'
    )
    result = deploy()
    assert result.returncode == 1
    assert "started 0 of 1" in result.stderr


def call_env(coolify: Coolify) -> dict[str, str]:
    return {"COOLIFY_URL": coolify.url + "/", "COOLIFY_TOKEN": TOKEN}


def test_call_masks_every_secret_in_the_reply(coolify: Coolify) -> None:
    secrets = {
        "value": 'a"b\\c',
        "real_value": "r",
        "postgres_password": "p",
        "internal_db_url": "postgres://u:p@h/d",
        "private_key": "k\nk",
        "manual_webhook_secret_gitlab": "w",
    }
    plain = {"uuid": "abc", "key": "API_KEY", "is_shown_once": False}
    coolify.reply = json.dumps(secrets | plain, separators=(",", ":"))
    result = run("scripts/coolify.sh", "GET", "/x", env=call_env(coolify))
    assert json.loads(result.stdout) == dict.fromkeys(secrets, "***") | plain


def test_call_sends_the_body_as_it_is(coolify: Coolify) -> None:
    body = {"name": 'q"uote \\ back\\nslash', "text": "tab\tline\nżółć"}
    run(
        "scripts/coolify.sh",
        "POST",
        "/projects",
        "-",
        env=call_env(coolify),
        stdin=json.dumps(body, indent=2, ensure_ascii=False),
    )
    method, path, sent, authorization = coolify.calls[0]
    assert (method, path, json.loads(sent)) == ("POST", "/api/v1/projects", body)
    assert authorization == f"Bearer {TOKEN}"


def test_call_fails_on_an_http_error_and_shows_it(coolify: Coolify) -> None:
    result = run("scripts/coolify.sh", "GET", "/nope", env=call_env(coolify))
    assert result.returncode == 1
    assert "Not found." in result.stdout
    assert "HTTP 404" in result.stderr


def push(
    coolify: Coolify, tmp_path: Path, text: str
) -> subprocess.CompletedProcess[str]:
    path = tmp_path / ".env.production"
    path.write_bytes(text.encode())
    return run("scripts/push-env.sh", "app1", path.as_posix(), env=call_env(coolify))


def test_push_env_sends_runtime_only_values_and_prints_names(
    coolify: Coolify, tmp_path: Path
) -> None:
    coolify.reply = "[]"
    text = (
        "# comment\r\n\r\n"
        "PLAIN=abc=def  \r\n"
        'export QUOTED="sp ace # kept"\r\n'
        "SINGLE='$HOME \"x\" \\n'\r\n"
        "EMPTY=\r\n"
        "LAST=pa$$w0rd"
    )
    result = push(coolify, tmp_path, text)
    assert result.returncode == 0, result.stderr
    method, path, body, _ = coolify.calls[0]
    assert (method, path) == ("PATCH", "/api/v1/applications/app1/envs/bulk")
    items = json.loads(body)["data"]
    assert {i["key"]: i["value"] for i in items} == {
        "PLAIN": "abc=def",
        "QUOTED": "sp ace # kept",
        "SINGLE": '$HOME "x" \\n',
        "LAST": "pa$$w0rd",
    }
    flags = {(i["is_literal"], i["is_runtime"], i["is_buildtime"]) for i in items}
    assert flags == {(True, True, False)}
    assert result.stdout.splitlines() == [
        "sent: PLAIN QUOTED SINGLE LAST",
        f"skipped, empty in {(tmp_path / '.env.production').as_posix()}: EMPTY",
    ]


@pytest.mark.parametrize(
    "line", ["KEY=hunter2 # note", 'KEY="hunter2', "hunter2", "MY-KEY=hunter2"]
)
def test_push_env_refuses_what_it_could_misread(
    coolify: Coolify, tmp_path: Path, line: str
) -> None:
    result = push(coolify, tmp_path, f"GOOD=1\n{line}\n")
    assert result.returncode == 1
    assert "line 2" in result.stderr
    assert "hunter2" not in result.stdout + result.stderr
    assert coolify.calls == []
