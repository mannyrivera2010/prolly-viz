# Security policy

## Reporting

Please report suspected vulnerabilities **privately** via GitHub's security advisories ("Security" tab → "Report a
vulnerability") rather than a public issue. If that path is unavailable, open an issue that says only "security — requesting a
private channel" without details, and the maintainer, Manny Rivera ([@mannyrivera2010](https://github.com/mannyrivera2010)), will
arrange one. No response time is promised, and there is no published email address.

## The trust model

This is a static page with no server, and its own scripts make no network request (no `fetch`, `XMLHttpRequest`, `WebSocket` or beacon call). What it parses is a pack file you choose to import
(`wp-pack-v2`, JSON): the page says it re-hashes every object it takes from a pack and refuses tampered bytes. A report that a
crafted pack makes the page misbehave in the reader's own browser (script execution, a hang, a wrong "verified") is in scope.
What the page stores stays in that browser's IndexedDB and `localStorage`.

## Supported versions

Only the current `main`. This repository is an older snapshot of the explorer that prolly-core maintains; a flaw in the shared
design is reported there as well.
