import unittest
from unittest.mock import patch, MagicMock
import json

import release


class TestRelease(unittest.TestCase):
    def test_gate(self):
        sha = "a" * 40
        good = dict(head_sha=sha, head_branch="master", event="push", status="completed",
                    conclusion="success", head_repository={"full_name": release.REPO})
        self.assertTrue(release.approved(good, sha))
        for field, value in [
            ("head_sha", "b" * 40), ("head_branch", "feature"),
            ("event", "pull_request"), ("event", "workflow_dispatch"),
            ("status", "in_progress"), ("conclusion", "failure"),
            ("head_repository", {"full_name": "other/repo"}),
        ]:
            with self.subTest(field=field, value=value):
                self.assertFalse(release.approved({**good, field: value}, sha))

    @patch("release.urlopen")
    @patch("release.subprocess.check_output")
    def test_no_op(self, remote, fetch):
        sha = "a" * 40
        remote.return_value = sha + "\trefs/heads/master\n"
        release.main(sha)
        fetch.assert_not_called()
        fetch.return_value.__enter__.return_value.read.return_value = json.dumps({"workflow_runs": []})
        with patch("release.sys.stdout", new_callable=MagicMock) as output:
            release.main("old")
            output.write.assert_not_called()
