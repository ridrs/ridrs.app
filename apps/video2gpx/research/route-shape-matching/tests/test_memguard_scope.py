# SPDX-License-Identifier: AGPL-3.0-or-later
"""The memory guard's limits hold on the maintainer's machine only (maintainer decision 2026-11-20); elsewhere the pipeline uses memory like any program."""
import math
import re

import pytest

from rsm.pipeline import cli, config as C, memguard, resources as R

OWN = C.MEMGUARD_MACHINES[0]


class _Proc:
    def __init__(self, rc):
        self.stdout, self.pid, self._rc = [], 0, rc

    def wait(self):
        return self._rc

    def poll(self):
        return self._rc


def _worker(tmp_path, monkeypatch, machine, rc=0):
    """cli.Run.run_worker with a fake subprocess -> (exit code, command, events)"""
    monkeypatch.setattr(R, "machine_id", lambda: machine)
    seen, events = {}, []
    monkeypatch.setattr(cli, "emit", lambda e: events.append(e))

    def popen(cmd, **kw):
        seen["cmd"] = cmd
        return _Proc(rc)
    monkeypatch.setattr(cli.subprocess, "Popen", popen)
    a = cli.parse_args(["run", "--video", __file__, "--bbox", "46.5,8.5,46.7,8.7", "--pbf", __file__, "--out", str(tmp_path)])
    code, _, _ = cli.Run(a).run_worker("map", 2)
    return code, seen["cmd"], events


def _limits(cmd):
    return float(cmd[cmd.index("--max-gb") + 1]), float(cmd[cmd.index("--min-free") + 1])


def test_machine_id_is_a_hash_of_the_hardware_id():
    m = R.machine_id()
    assert m is None or re.fullmatch(r"[0-9a-f]{64}", m)
    assert all(re.fullmatch(r"[0-9a-f]{64}", h) for h in C.MEMGUARD_MACHINES)   # only hashes in the source, never the id itself


def test_guard_limits_on_the_own_machine_only(monkeypatch):
    monkeypatch.setattr(R, "machine_id", lambda: OWN)
    assert R.guard_limits() == C.MEMGUARD
    for other in ("0" * 64, None):
        monkeypatch.setattr(R, "machine_id", lambda: other)
        lim = R.guard_limits()
        assert math.isinf(lim["max_gb"]) and lim["min_free"] == 0.0


def test_step_runs_without_limits_elsewhere(tmp_path, monkeypatch):
    code, cmd, _ = _worker(tmp_path, monkeypatch, "0" * 64)
    assert code == 0 and "_memguard" in cmd                       # the guard process stays: cancel and orphan handling
    mx, mf = _limits(cmd)
    assert math.isinf(mx) and mf == 0.0


def test_step_keeps_the_limits_on_the_own_machine(tmp_path, monkeypatch):
    _, cmd, _ = _worker(tmp_path, monkeypatch, OWN)
    assert _limits(cmd) == (C.MEMGUARD["max_gb"], C.MEMGUARD["min_free"])


@pytest.mark.parametrize("machine,rc,guard_line,says", [("0" * 64, 137, False, "operating system"), ("0" * 64, -9, False, "operating system"),
                                                        (OWN, 137, True, "memory guard")])
def test_a_step_killed_for_memory_is_a_resource_failure(tmp_path, monkeypatch, machine, rc, guard_line, says):
    """137 = 128 + SIGKILL: by the guard (its kill line in the err.log, own machine only) or by the operating system (out of memory)"""
    if guard_line:
        (tmp_path / "logs").mkdir()
        monkeypatch.setattr(cli.Path, "read_text", lambda self, *a, **k: "memguard: killing python: system free memory 20 % < 25.0 %\nmemguard: peak group RSS 6.4 GB\n")
    code, _, events = _worker(tmp_path, monkeypatch, machine, rc=rc)
    assert code == cli.EXIT["resource"]
    assert any(e.get("level") == "error" and says in e["message"] and "memory" in e["message"] for e in events)


def test_guard_without_limits_passes_a_signal_kill_on_as_137():
    assert memguard.main(["--max-gb", "inf", "--min-free", "0", "--", "sh", "-c", "kill -9 $$"]) == 137
    assert memguard.main(["--max-gb", "inf", "--min-free", "0", "--", "sh", "-c", "exit 4"]) == 4


def _run(tmp_path, monkeypatch, machine, free):
    monkeypatch.setattr(R, "machine_id", lambda: machine)
    monkeypatch.setattr(memguard, "free_percent", lambda: free)
    monkeypatch.setattr(cli, "emit", lambda e: None)
    monkeypatch.setattr(cli.Run, "run_worker", lambda self, sid, i: (4, dict(summary=None, seconds=0.0, peak_gb=None), []))
    a = cli.parse_args(["run", "--video", __file__, "--bbox", "46.5,8.5,46.7,8.7", "--pbf", __file__, "--out", str(tmp_path / "out")])
    return cli.Run(a).run()


def test_start_check_of_free_memory_on_the_own_machine_only(tmp_path, monkeypatch):
    assert _run(tmp_path, monkeypatch, OWN, 5.0) == cli.EXIT["resource"]
    assert _run(tmp_path, monkeypatch, "0" * 64, 5.0) != cli.EXIT["resource"]   # starts (the fake first step then fails with a data error)
