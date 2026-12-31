"""A play that runs out of time takes its whole process group with it."""
def test_a_play_that_runs_out_of_time_leaves_nothing_running():
    import subprocess
    import time

    from harness.util import run_group

    marker = f"sleep {417 + int(time.time()) % 50}"
    out, err, code = run_group(["sh", "-c", f"{marker} & {marker}"], timeout=1)
    assert code == "timeout"
    time.sleep(0.3)
    left = subprocess.run(["pgrep", "-f", marker], capture_output=True, text=True).stdout.strip()
    assert left == "", "the game's own processes went with the shell"
    assert run_group(["sh", "-c", "echo hi"], timeout=5) == ("hi\n", "", 0)
