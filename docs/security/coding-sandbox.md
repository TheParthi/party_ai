# Sandbox for running code

**Status: not implemented.** Code is parsed and never run; see [Code is not executed](../coding-intelligence/code-execution-security.md).
This page records what is required before that may change.

## Why the existing parts are not a sandbox

- **The backend process** holds provider keys in memory, the encryption key and a database connection.
- **A child process** of the backend has the same user, files and network.
- **An ordinary container** shares the kernel of the host. A backend that may start containers needs the Docker socket, which is
  the same as administrator access to the host.

## Required before any code runs

| Requirement | Meaning |
|---|---|
| A separate service on a separate host or virtual machine | The backend sends text and gets text. It starts no process itself |
| Isolation of the kernel | gVisor, Firecracker or similar, not plain containers |
| No network | Neither out nor to the backend, the database or cloud metadata |
| No secrets | Nothing of the backend's environment, no mounted host folder |
| Limits | CPU time, wall time, memory, number of processes, size of files, input and output |
| Unprivileged and read-only | No root, all capabilities dropped, a system call filter, a small temporary folder |
| One use | A new environment for each run, destroyed afterwards |
| Known tools | Fixed versions of compilers, each checked with a known program |
| Limits for each user | Runs per minute, and a record of each run |
| Honest status | "Compiled", "run" or "passed" appear only when the service reports them |

Until all of this exists and has been tested against escape attempts, results stay "not executed".
