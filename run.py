"""Single-command local development launcher for LuxeAuctions (Python stdlib only).

Usage:
    .\\.venv\\Scripts\\python.exe run.py
    .\\.venv\\Scripts\\python.exe run.py --reset
"""

import argparse
import atexit
import ctypes
import os
import shutil
import signal
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from typing import List, Optional, Tuple

ROOT_DIR = Path(__file__).resolve().parent
FRONTEND_DIR = ROOT_DIR / "frontend"
VENV_PYTHON = ROOT_DIR / ".venv" / "Scripts" / "python.exe"

BACKEND_HOST = "127.0.0.1"
BACKEND_PORT = 8000
FRONTEND_PORT = 5173

BACKEND_HEALTH_URL = "http://{}:{}/healthz".format(BACKEND_HOST, BACKEND_PORT)
FRONTEND_URL = "http://localhost:{}".format(FRONTEND_PORT)
FRONTEND_PROBE_URLS = (
    "http://localhost:{}".format(FRONTEND_PORT),
    "http://127.0.0.1:{}".format(FRONTEND_PORT),
    "http://[::1]:{}".format(FRONTEND_PORT),
)

_print_lock = threading.Lock()
_shutdown_lock = threading.Lock()
_shutting_down = False
_shutdown_signal: Optional[int] = None
_stop_event = threading.Event()
_processes: List[Tuple[str, subprocess.Popen, bool]] = []


class _WindowsJobObject:
    """Kernel-level Job Object that terminates all descendant processes on close."""

    _JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000
    _JOB_OBJECT_EXTENDED_LIMIT_INFO = 9

    def __init__(self) -> None:
        self._handle: Optional[int] = None
        if os.name != "nt":
            return
        try:
            import ctypes.wintypes as wt

            class _IoCounters(ctypes.Structure):
                _fields_ = [
                    (name, ctypes.c_uint64)
                    for name in (
                        "ReadOperationCount",
                        "WriteOperationCount",
                        "OtherOperationCount",
                        "ReadTransferCount",
                        "WriteTransferCount",
                        "OtherTransferCount",
                    )
                ]

            class _BasicLimitInfo(ctypes.Structure):
                _fields_ = [
                    ("PerProcessUserTimeLimit", ctypes.c_int64),
                    ("PerJobUserTimeLimit", ctypes.c_int64),
                    ("LimitFlags", wt.DWORD),
                    ("MinimumWorkingSetSize", ctypes.c_size_t),
                    ("MaximumWorkingSetSize", ctypes.c_size_t),
                    ("ActiveProcessLimit", wt.DWORD),
                    ("Affinity", ctypes.c_size_t),
                    ("PriorityClass", wt.DWORD),
                    ("SchedulingClass", wt.DWORD),
                ]

            class _ExtendedLimitInfo(ctypes.Structure):
                _fields_ = [
                    ("BasicLimitInformation", _BasicLimitInfo),
                    ("IoInfo", _IoCounters),
                    ("ProcessMemoryLimit", ctypes.c_size_t),
                    ("JobMemoryLimit", ctypes.c_size_t),
                    ("PeakProcessMemoryUsed", ctypes.c_size_t),
                    ("PeakJobMemoryUsed", ctypes.c_size_t),
                ]

            k32 = ctypes.WinDLL("kernel32", use_last_error=True)
            k32.CreateJobObjectW.restype = wt.HANDLE
            k32.CreateJobObjectW.argtypes = [ctypes.c_void_p, wt.LPCWSTR]
            k32.SetInformationJobObject.restype = wt.BOOL
            k32.SetInformationJobObject.argtypes = [wt.HANDLE, ctypes.c_int, ctypes.c_void_p, wt.DWORD]
            k32.AssignProcessToJobObject.restype = wt.BOOL
            k32.AssignProcessToJobObject.argtypes = [wt.HANDLE, wt.HANDLE]
            k32.TerminateJobObject.restype = wt.BOOL
            k32.TerminateJobObject.argtypes = [wt.HANDLE, wt.UINT]
            k32.CloseHandle.argtypes = [wt.HANDLE]

            job = k32.CreateJobObjectW(None, None)
            if not job:
                return
            info = _ExtendedLimitInfo()
            info.BasicLimitInformation.LimitFlags = self._JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            ok = k32.SetInformationJobObject(
                job,
                self._JOB_OBJECT_EXTENDED_LIMIT_INFO,
                ctypes.byref(info),
                ctypes.sizeof(info),
            )
            if not ok:
                k32.CloseHandle(job)
                return
            self._k32 = k32
            self._wt = wt
            self._handle = int(job)
        except Exception:
            self._handle = None

    def assign(self, proc: subprocess.Popen) -> bool:
        if not self._handle or os.name != "nt":
            return False
        try:
            proc_handle = self._wt.HANDLE(int(proc._handle))  # type: ignore[attr-defined]
            return bool(self._k32.AssignProcessToJobObject(self._wt.HANDLE(self._handle), proc_handle))
        except Exception:
            return False

    def terminate_and_close(self) -> bool:
        if not self._handle or os.name != "nt":
            return False
        handle = self._handle
        self._handle = None
        try:
            ok = bool(self._k32.TerminateJobObject(self._wt.HANDLE(handle), 0))
            return ok
        except Exception:
            return False
        finally:
            try:
                self._k32.CloseHandle(self._wt.HANDLE(handle))
            except Exception:
                pass


_job = _WindowsJobObject()


def _log(prefix: str, message: str) -> None:
    with _print_lock:
        sys.stdout.write("[{}] {}\n".format(prefix, message.rstrip("\r\n")))
        sys.stdout.flush()


def _resolve_python() -> Path:
    if VENV_PYTHON.exists():
        return VENV_PYTHON
    return Path(sys.executable)


def _resolve_npm() -> Optional[str]:
    if os.name == "nt":
        return shutil.which("npm.cmd") or shutil.which("npm")
    return shutil.which("npm")


def _stream_output(prefix: str, proc: subprocess.Popen) -> None:
    if proc.stdout is None:
        return
    try:
        for line in iter(proc.stdout.readline, ""):
            if not line:
                break
            _log(prefix, line)
    except Exception:
        pass
    finally:
        try:
            proc.stdout.close()
        except Exception:
            pass


def _probe_http_200(urls: Tuple[str, ...]) -> bool:
    for url in urls:
        try:
            req = urllib.request.Request(url, method="GET")
            with urllib.request.urlopen(req, timeout=1.2) as resp:
                if resp.status == 200:
                    return True
        except (urllib.error.URLError, OSError, ValueError):
            continue
    return False


def _wait_until_ready() -> None:
    backend_ready = False
    frontend_ready = False
    deadline = time.monotonic() + 90.0

    while not _stop_event.is_set() and time.monotonic() < deadline:
        if not backend_ready:
            backend_ready = _probe_http_200((BACKEND_HEALTH_URL,))
        if not frontend_ready:
            frontend_ready = _probe_http_200(FRONTEND_PROBE_URLS)
        if backend_ready and frontend_ready:
            with _print_lock:
                sys.stdout.write(
                    "\n"
                    "============================================================\n"
                    "  LuxeAuctions is ready!\n"
                    "  Frontend: {fe}\n"
                    "  Backend:  http://{host}:{port}  (docs: /docs | health: /healthz)\n"
                    "  Press Ctrl + C to stop both servers cleanly.\n"
                    "============================================================\n\n".format(
                        fe=FRONTEND_URL,
                        host=BACKEND_HOST,
                        port=BACKEND_PORT,
                    )
                )
                sys.stdout.flush()
            return
        _stop_event.wait(0.4)


def _taskkill_tree(proc: subprocess.Popen) -> None:
    if os.name == "nt":
        try:
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=False,
                timeout=6,
            )
        except Exception:
            pass
    else:
        try:
            proc.terminate()
            proc.wait(timeout=3.0)
        except subprocess.TimeoutExpired:
            pass
        except Exception:
            pass

    if proc.poll() is None:
        try:
            proc.kill()
        except Exception:
            pass


def _shutdown() -> None:
    global _shutting_down
    with _shutdown_lock:
        if _shutting_down:
            return
        _shutting_down = True
    _stop_event.set()

    # Primary on Windows: kernel Job Object kills entire descendant trees cleanly & instantaneously.
    job_terminated = _job.terminate_and_close()

    # Fallback: taskkill /F /T /PID for any process not covered by the Job Object or still alive.
    for name, proc, in_job in reversed(_processes):
        if not (job_terminated and in_job) or proc.poll() is None:
            _taskkill_tree(proc)
        try:
            proc.wait(timeout=3.0)
        except Exception:
            pass
        _log("LAUNCHER", "Stopped {} (PID {}).".format(name, proc.pid))


def _handle_signal(signum, _frame) -> None:
    # Keep signal handler lock-free to avoid deadlocking with logging threads.
    global _shutdown_signal
    _shutdown_signal = signum


def _run_seed_reset(python_exe: Path) -> int:
    _log("LAUNCHER", "Resetting and re-seeding database...")
    result = subprocess.run(
        [str(python_exe), "-m", "backend.seed", "--reset"],
        cwd=str(ROOT_DIR),
        check=False,
    )
    if result.returncode != 0:
        _log("LAUNCHER", "Database seed failed (exit code {}).".format(result.returncode))
    return result.returncode


def main() -> int:
    parser = argparse.ArgumentParser(description="Start LuxeAuctions backend and frontend together.")
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Run 'python -m backend.seed --reset' before starting both servers.",
    )
    args = parser.parse_args()

    python_exe = _resolve_python()
    npm_exe = _resolve_npm()
    if not FRONTEND_DIR.joinpath("package.json").exists():
        _log("LAUNCHER", "Error: frontend/package.json not found at {}.".format(FRONTEND_DIR))
        return 1
    if npm_exe is None:
        _log("LAUNCHER", "Error: npm.cmd / npm not found on PATH.")
        return 1

    if args.reset:
        rc = _run_seed_reset(python_exe)
        if rc != 0:
            return rc

    atexit.register(_shutdown)
    signal.signal(signal.SIGINT, _handle_signal)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, _handle_signal)
    if hasattr(signal, "SIGBREAK"):
        signal.signal(signal.SIGBREAK, _handle_signal)

    creationflags = subprocess.CREATE_NEW_PROCESS_GROUP if os.name == "nt" else 0
    env = os.environ.copy()
    env["PYTHONUNBUFFERED"] = "1"

    backend_cmd = [
        str(python_exe),
        "-m",
        "uvicorn",
        "backend.main:app",
        "--reload",
        "--host",
        BACKEND_HOST,
        "--port",
        str(BACKEND_PORT),
    ]
    frontend_cmd = [npm_exe, "run", "dev"]

    _log("LAUNCHER", "Starting backend on http://{}:{} ...".format(BACKEND_HOST, BACKEND_PORT))
    backend_proc = subprocess.Popen(
        backend_cmd,
        cwd=str(ROOT_DIR),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
        bufsize=1,
        env=env,
        creationflags=creationflags,
    )
    _processes.append(("BACKEND", backend_proc, _job.assign(backend_proc)))

    _log("LAUNCHER", "Starting frontend on {} ...".format(FRONTEND_URL))
    frontend_proc = subprocess.Popen(
        frontend_cmd,
        cwd=str(FRONTEND_DIR),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="replace",
        bufsize=1,
        env=env,
        creationflags=creationflags,
    )
    _processes.append(("FRONTEND", frontend_proc, _job.assign(frontend_proc)))

    threads = [
        threading.Thread(target=_stream_output, args=("BACKEND", backend_proc), daemon=True),
        threading.Thread(target=_stream_output, args=("FRONTEND", frontend_proc), daemon=True),
        threading.Thread(target=_wait_until_ready, daemon=True),
    ]
    for t in threads:
        t.start()

    exit_code = 0
    try:
        while _shutdown_signal is None and not _stop_event.is_set():
            for name, proc, _ in _processes:
                code = proc.poll()
                if code is not None:
                    if not _shutting_down:
                        _log("LAUNCHER", "{} exited unexpectedly (code {}). Shutting down...".format(name, code))
                        exit_code = code if code != 0 else 1
                        _shutdown()
                    break
            time.sleep(0.15)
        if _shutdown_signal is not None:
            _log("LAUNCHER", "Received shutdown signal ({}). Stopping servers...".format(_shutdown_signal))
            _shutdown()
    except KeyboardInterrupt:
        _log("LAUNCHER", "Ctrl + C received. Stopping servers...")
        _shutdown()
    finally:
        _shutdown()

    return exit_code


if __name__ == "__main__":
    raise SystemExit(main())
