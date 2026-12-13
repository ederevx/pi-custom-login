#!/usr/bin/env python3
"""pi-custom-login test entry: the verified kit schedules every suite.

The kit is vendored from pi-daemon and checked against its pin before any
of its modules is imported. The OOP lint runs as its own step, then one
pool runs each manifest suite in a worker of its own, and the documents
those workers write are combined into one verdict.

A file that reports no cases, a process that cannot run, and a case that
failed are all reported: a suite that exits zero has not said it passed.
"""

import os
import shlex
import shutil
import subprocess
import sys
import tempfile

TESTS = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(TESTS)
KIT = os.path.join(TESTS, "kit")
MANIFEST = os.path.join(TESTS, "manifest.txt")
LINT = os.path.join(TESTS, "oop_lint.py")
HARNESS = "harness.ts"
DECLARED = ".ts"
SCRATCH_PARENT = os.path.join(os.path.expanduser("~"), ".tmp")
SCRATCH_PREFIX = "pi-custom-login-tests-"

sys.path.insert(0, TESTS)

from kit import verify  # noqa: E402

# What this run schedules must be the kit its owner published, decided
# before any module of it - or of the suite that uses it - is imported.
try:
    verify.verify(KIT)
except verify.KitDamaged as error:
    print("kit: %s" % (error,), file=sys.stderr)
    sys.exit(1)

from kit import configuration  # noqa: E402
from kit import manifest  # noqa: E402
from kit import result  # noqa: E402
from kit import typescript  # noqa: E402
from kit.pool import TestPool  # noqa: E402
from kit.process import Process  # noqa: E402


class Plan:
    """The manifest, split into the declared harness and the suites."""

    def __init__(self, names: list[str]) -> None:
        suites = [name for name in names if name.endswith(typescript.SUFFIX)]
        others = [
            name for name in names if not name.endswith(typescript.SUFFIX)]
        if others != [HARNESS]:
            raise ValueError(
                "expected %s as the only non-suite entry, got %r"
                % (HARNESS, others))
        self.harness = os.path.join(TESTS, HARNESS)
        self.suites = suites

    @classmethod
    def load(cls) -> "Plan":
        return cls(list(manifest.load(MANIFEST, TESTS, DECLARED)))


class Lint:
    """The OOP lint, its own step; it prints its own findings."""

    def run(self) -> bool:
        passed = subprocess.run(
            [sys.executable, LINT], cwd=REPO).returncode == 0
        if not passed:
            print("oop lint: FAILED", file=sys.stderr)
        return passed


class Report:
    """Failed cases, skips and infrastructure errors; owns the verdict."""

    def __init__(self) -> None:
        self.lint_passed = False
        self.suites: list = []
        self.failures: list[str] = []
        self.skips: list[str] = []
        self.infrastructure: list[str] = []

    def suite(self, name: str, suite) -> None:
        """One parsed worker document, its cases named with their file."""
        self.suites.append(suite)
        self.failures.extend("%s: %s" % (name, case) for case in suite.failed)
        self.skips.extend(
            "%s: %s - %s" % (name, skip.name, skip.reason)
            for skip in suite.skipped)

    def emit(self) -> int:
        """Print what the run measured, and return its exit code."""
        for line in self.infrastructure:
            print("infrastructure: %s" % (line,), file=sys.stderr)
        for line in self.skips:
            print("n/a  %s" % (line,))
        for line in self.failures:
            print("FAIL %s" % (line,), file=sys.stderr)
        total = result.combine(self.suites)
        print("\nran %d, passed %d, failed %d, skipped %d"
              % (total.ran, total.passed, len(total.failed),
                 len(total.skipped)))
        ok = (self.lint_passed and not self.failures
              and not self.infrastructure)
        print("tests: %s" % ("ok" if ok else "FAILED",),
              file=sys.stdout if ok else sys.stderr)
        return 0 if ok else 1


class Suites:
    """Every manifest suite through the TypeScript worker on one pool."""

    SETUP_ERRORS = (ValueError, OSError, typescript.NodeUnavailable)

    def __init__(self, plan: Plan, report: Report) -> None:
        self.plan = plan
        self.report = report

    def run(self) -> None:
        """Run the suites under a scratch root this run owns and removes."""
        try:
            os.makedirs(SCRATCH_PARENT, exist_ok=True)
            scratch = tempfile.mkdtemp(
                prefix=SCRATCH_PREFIX, dir=SCRATCH_PARENT)
        except OSError as error:
            self.report.infrastructure.append(
                "scratch: %s: %s" % (SCRATCH_PARENT, error))
            return
        released = False
        try:
            released = self.execute(scratch)
        finally:
            if released:
                self.remove(scratch)
            else:
                # A tree the kit refused to release is evidence; keep it.
                self.report.infrastructure.append("kept: %s" % (scratch,))

    def execute(self, scratch: str) -> bool:
        """Run every job, read each outcome; whether all trees were released."""
        try:
            settings = configuration.Configuration.from_environment()
            runner = Process(scratch, settings=settings)
            suite = typescript.TypeScriptSuite(
                REPO, self.plan.harness, settings.timeout)
            outcomes = TestPool(
                process=runner, settings=settings).run(
                    suite.jobs(self.plan.suites))
        except self.SETUP_ERRORS as error:
            self.report.infrastructure.append("suites: %s" % (error,))
            return True
        released = True
        for name, outcome in zip(self.plan.suites, outcomes):
            self.replay(outcome)
            self.accept(name, outcome)
            released = self.release(runner, name, outcome) and released
        return released

    def replay(self, outcome) -> None:
        """One job's command and output, printed where it happened."""
        print("command: " + shlex.join(outcome.job.command))
        sys.stdout.write(self.log(outcome))

    def log(self, outcome) -> str:
        """A job's own output, and what the pool had to say about it."""
        text = ""
        if outcome.log_path:
            try:
                with open(outcome.log_path, "r", encoding="utf-8",
                          errors="replace") as handle:
                    text = handle.read()
            except OSError:
                text = ""
        if outcome.error:
            text += "%s: %s\n" % (outcome.job.name, outcome.error)
        return text if not text or text.endswith("\n") else text + "\n"

    def accept(self, name: str, outcome) -> None:
        """Read one outcome into the report, whatever it left behind."""
        if outcome.error:
            self.report.infrastructure.append(
                "%s: %s" % (name, outcome.error))
            return
        try:
            suite = result.read_result(outcome)
        except ValueError as error:
            # No document, or one that declares nothing or contradicts
            # itself: no case of this file was measured at all.
            self.report.infrastructure.append("%s: %s" % (name, error))
            return
        self.report.suite(name, suite)
        if outcome.returncode != 0 and not suite.failed:
            self.report.infrastructure.append(
                "%s: exited %s with no failed case"
                % (name, outcome.returncode))

    def release(self, runner: Process, name: str, outcome) -> bool:
        """One job's tree back to the pool; a failure is named, not hidden."""
        try:
            runner.cleanup(outcome)
        except (OSError, ValueError) as error:
            self.report.infrastructure.append(
                "cleanup: %s: %s" % (name, error))
            return False
        return True

    def remove(self, scratch: str) -> None:
        """Remove the scratch root this run created."""
        try:
            shutil.rmtree(scratch)
        except OSError as error:
            self.report.infrastructure.append(
                "cleanup: %s: %s" % (scratch, error))


def main() -> int:
    """Verify the kit, lint, run every suite, and report what it measured."""
    try:
        plan = Plan.load()
    except ValueError as error:
        print("plan: %s" % (error,), file=sys.stderr)
        return 1
    report = Report()
    report.lint_passed = Lint().run()
    Suites(plan, report).run()
    return report.emit()


if __name__ == "__main__":
    sys.exit(main())
