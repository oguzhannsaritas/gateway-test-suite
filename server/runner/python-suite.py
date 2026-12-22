"""Run a single TestSuite source file with standard-library unittest."""
import contextlib
import io
import json
import os
import runpy
import sys
import time
import traceback
import unittest

protocol = sys.stdout


def emit(**event):
    print(json.dumps(event, ensure_ascii=True), file=protocol, flush=True)


class Result(unittest.TestResult):
    def startTest(self, test):
        super().startTest(test)
        self.started = time.monotonic()
        self.status = "passed"
        self.error = None
        self.output = io.StringIO()
        self.previous = sys.stdout, sys.stderr
        sys.stdout = sys.stderr = self.output

    def addFailure(self, test, err):
        super().addFailure(test, err)
        self.status = "failed"
        self.error = self.failures[-1][1]

    def addError(self, test, err):
        super().addError(test, err)
        self.status = "failed"
        self.error = self.errors[-1][1]

    def addSkip(self, test, reason):
        super().addSkip(test, reason)
        if self.status == "passed":
            self.status = "skipped"

    def addExpectedFailure(self, test, err):
        super().addExpectedFailure(test, err)
        self.status = "skipped"

    def addUnexpectedSuccess(self, test):
        super().addUnexpectedSuccess(test)
        self.status = "failed"
        self.error = "An expected failure passed."

    def addSubTest(self, test, subtest, err):
        super().addSubTest(test, subtest, err)
        if err is not None:
            self.status = "failed"
            self.error = self._exc_info_to_string(err, subtest)

    def stopTest(self, test):
        sys.stdout, sys.stderr = self.previous
        emit(type="test", name=str(test), status=self.status, error=self.error,
             durationMs=round((time.monotonic() - self.started) * 1000),
             logs=self.output.getvalue().splitlines()[:200])
        super().stopTest(test)


def main():
    with open(os.environ["GTS_TEST_ENV"], encoding="utf-8") as stream:
        env = json.load(stream)
    preparation = io.StringIO()
    with contextlib.redirect_stdout(preparation), contextlib.redirect_stderr(preparation):
        source = runpy.run_path(sys.argv[1], init_globals={"env": env}, run_name="suite")
    if preparation.getvalue():
        emit(type="setup", name="Hazırlık", logs=preparation.getvalue().splitlines()[:200])
    loader = unittest.TestLoader()
    suite = unittest.TestSuite(loader.loadTestsFromTestCase(item)
                              for item in source.values()
                              if isinstance(item, type) and issubclass(item, unittest.TestCase)
                              and item.__module__ == "suite")
    if not suite.countTestCases():
        raise ValueError("No unittest.TestCase tests were found.")
    result = Result()
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        suite.run(result)
    if result.testsRun == 0 or any(type(test).__name__ == "_ErrorHolder" for test, _ in result.errors):
        emit(type="fatal", error=(result.errors[-1][1] if result.errors else "No Python tests ran."))
    else:
        emit(type="done")


try:
    main()
except BaseException:
    emit(type="fatal", error=traceback.format_exc())
