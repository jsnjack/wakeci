# Go Project Conventions

Applies to all Go projects in addition to `AGENTS.universal.md`.

---

**CLI framework:** Use cobra. Register commands and flags in `init()` within
`cmd/` files, or in constructor functions; use one style per project. Use
`RunE` (not `Run`) so errors propagate rather than being handled inside the
command, and never call `os.Exit` inside `RunE`.

**Doc comments:** Every exported symbol's doc comment must start with the
symbol's name (godoc convention): `// Server handles incoming HTTP requests.`

**Versioning:** Every binary declares a version variable stamped at build time:
```go
// Version is set at build time via ldflags.
var Version = "dev"
```
The Makefile stamps it via `-ldflags="-X <pkg>.Version=$(VERSION)"` using
`monova` for the version value.

**Module and Go version:** The module path is the repository's GitHub path
(`github.com/<owner>/<repo>`), so `go install` can fetch it and the ldflags
`-X` path matches the package. Every project's `go.mod` names the same Go
minor version, currently `go 1.26`; raise it in all projects together and
update this line.

**Builds and releases:** CLIs and services build static binaries
(`CGO_ENABLED=0`, `-trimpath`) and publish `<binary>_<os>_<arch>.tar.gz`
archives for Linux and macOS with `grm release`, so `grm install
<owner>/<repo>` works. GitHub's asset digests serve as checksums. An RPM
packages the binary `make build` produced and never compiles; pass
`_topdir`, `srcdir` and the version to `rpmbuild` with `--define`. A static
binary resolves host names with Go's own resolver, which skips glibc's NSS:
a program that must resolve `.local` names through mDNS keeps cgo and says
so beside `CGO_ENABLED`.

**Cancellation:** The root command wires `signal.NotifyContext` for SIGINT
and SIGTERM into `cmd.Context()`. Every long operation takes that context and
stops when it is cancelled.

**HTTP:** Clients set a timeout (never `http.DefaultClient`), send
`User-Agent: <app>/<version>`, cap retries and stop retrying when the context
is cancelled; an app shares one client. Servers set `ReadHeaderTimeout` and
shut down through `Server.Shutdown` when the context is cancelled, with a
drain timeout shorter than the service manager's stop timeout.

**SQLite:** Use `modernc.org/sqlite`, which needs no cgo. Open the database
with WAL journal mode, a `busy_timeout` and `foreign_keys` on. Migrations are
an append-only list applied in order and tracked in `PRAGMA user_version`;
never edit a migration that has shipped.

**Error wrapping:** Wrap an error with context where it leaves a package or
where the caller could not otherwise tell what failed:
```go
return fmt.Errorf("load config: %w", err)
```
Return it unchanged only from a helper in the same package that adds nothing
to the message.

**Never ignore errors:** No `_ = fn()`, `v, _ := fn()` or bare discards. If an
error genuinely can't be acted on, log it at trace level so `--trace`
surfaces it:
```go
if err := os.Remove(tmp); err != nil {
    logging.Trace("remove temp file", "path", tmp, "err", err)
}
```
Two exceptions need no handling: `Close` or `Rollback` on a cleanup path
(deferred, or after another error is already being returned), and
`fmt.Fprint*` to the terminal. A file you wrote is not a cleanup path: check
its `Close` error, because that is where a failed write shows up.

**Lint:** `make standards` also downloads the shared `.golangci.yml`, which
enforces the error rules above (`errcheck` with `check-blank`). Do not edit
it locally, because the next refresh overwrites it; justify a project
exception in place with `//nolint:<linter> // <reason>`.

**Logging:** Use `log/slog` with `slog.NewTextHandler`, set up in
`internal/logging` as in the
[y-convert-to-standards](https://github.com/jsnjack/standards/blob/master/.claude/skills/y-convert-to-standards/SKILL.md)
template: one handler fans out to stderr and, with `--trace`, to the trace
file. Do not use stdlib `log` for diagnostics.

**Server startup:** When the application starts a server on any port, log the
listening address unconditionally — to stderr and the trace log — regardless
of debug flags. Use a consistent format: `Listening on <addr>`. This ensures
operators and agents always know what address was bound. A TUI writes it to
the trace file only.

**Testing:** When a behaviour has several input cases, write them as a table
run with `t.Run()`, one named sub-test per case. A scenario with a single
path is a plain test function. Use only the standard `testing` package; no
third-party assertion libraries.

**Build cache:** Use Go's default user-wide `GOCACHE` and `GOMODCACHE` so build
artifacts and downloaded modules are reused across repositories. Never set
either cache to a repository-local or project-specific directory in a Makefile
or development script. A temporary cache is acceptable when a restricted
sandbox cannot write to the default cache, but expect a cold rebuild and keep
the override scoped to that invocation. CI may use explicit persistent cache
directories managed by the runner.

Cache reuse requires identical build inputs. Projects that use the same native
stack should keep their Go toolchain, binding modules, `CGO_ENABLED`, compiler,
build tags, and CGO flags aligned where practical. Key CI caches by operating
system, architecture, Go version, and dependency lock state such as `go.sum`.
Do not run `go clean -cache` or build with `-a` routinely. Diagnose unexpected
rebuilds with `go env GOCACHE GOMODCACHE` before changing cache configuration.

**Commands & flags:**
- `--version` flag on root prints the version and exits. No short alias, no
  subcommand. Declare the flag yourself: setting cobra's `Version` field adds
  a `-v` alias.
- `--debug` / `-d` and `--trace` are persistent flags on root so all
  subcommands inherit them without re-declaring.
- An app that reads a config file accepts `--config` / `-c` for its path.
  Default location: `~/.config/<app>/config.<ext>`.
- `-d` and `-c` are reserved for `--debug` and `--config`. Give a short alias
  only to a flag that is typed often, using the conventional letter (`-o`
  output, `-f` force, `-q` quiet). Never use `-v`, which reads as both
  verbose and version.

**GTK applications:** Follow `AGENTS.gtk.md` as well, which also holds the
shared GTK binding set.

**Directory layout (XDG):** Use `os.UserConfigDir`, `os.UserCacheDir`, and
`os.UserHomeDir` — never hardcode `~`. Respect the XDG env vars automatically
(`$XDG_CONFIG_HOME`, `$XDG_CACHE_HOME`, `$XDG_DATA_HOME`, `$XDG_STATE_HOME`).

| Purpose | Default path |
|---------|-------------|
| Config file | `~/.config/<app>/config.<ext>` |
| Cache / downloaded data | `~/.cache/<app>/` |
| Persistent app data (databases, stores) | `~/.local/share/<app>/` |
| State that may be lost (window size, history, last selection) | `~/.local/state/<app>/` |
| Trace log | `/tmp/<app>.log` (truncated on start) |

Go has no `os.UserDataDir` or `os.UserStateDir`. Use this helper instead; the
XDG spec says to ignore a relative value:
```go
// xdgDir returns $env/<app>, or ~/fallback/<app> when env is unset or relative.
func xdgDir(env, fallback string) (string, error) {
	if d := os.Getenv(env); filepath.IsAbs(d) {
		return filepath.Join(d, app), nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("find home directory: %w", err)
	}
	return filepath.Join(home, fallback, app), nil
}

// dataDir: xdgDir("XDG_DATA_HOME", ".local/share")
// stateDir: xdgDir("XDG_STATE_HOME", ".local/state")
```
