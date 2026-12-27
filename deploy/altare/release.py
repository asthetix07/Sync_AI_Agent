"""Return only the tip of master with successful push CI for that exact SHA."""
import json
import re
import subprocess
import sys
from urllib.request import Request, urlopen

REPO = "asthetix07/Sync_AI_Agent"
URL = f"https://github.com/{REPO}.git"


def approved(run, sha):
    return (
        run.get("head_sha") == sha
        and run.get("head_branch") == "master"
        and run.get("event") == "push"
        and run.get("status") == "completed"
        and run.get("conclusion") == "success"
        and run.get("head_repository", {}).get("full_name", "").lower() == REPO.lower()
    )


def main(current):
    remote = subprocess.check_output(
        ["git", "ls-remote", "--exit-code", URL, "refs/heads/master"],
        timeout=30, text=True,
    )
    sha, ref = remote.split()
    if not re.fullmatch("[a-f0-9]{40}", sha) or ref != "refs/heads/master":
        raise ValueError("Invalid master reference")
    if current == sha:
        return
    request = Request(
        f"https://api.github.com/repos/{REPO}/actions/workflows/syncai.yml/runs"
        f"?branch=master&event=push&head_sha={sha}&per_page=1",
        headers={"User-Agent": "syncai-pull", "Accept": "application/vnd.github+json"},
    )
    with urlopen(request, timeout=20) as response:
        runs = json.load(response)["workflow_runs"]
    if runs and approved(runs[0], sha):
        print(sha)
    else:
        print(f"Waiting for successful master push CI on {sha[:12]}", file=sys.stderr)


if __name__ == "__main__":
    try:
        main(sys.argv[1])
    except (ValueError, KeyError, OSError, subprocess.SubprocessError) as exc:
        sys.exit(f"Release check failed: {exc}")
