# prolly-viz — the write-path explorer

A browser instrument that shows what a write does to a prolly tree. You build a small tree, insert, update or delete a key, and
the page marks which chunks the write minted (the rewritten spine, amber) and which it reached by reference (shared). It is
static HTML and JavaScript: no build, no package manager, no backend.

**Status: an older copy, not the maintained one.** The explorer the family develops is
`prolly-web-playground/` in [prolly-core](https://github.com/prollygraph/prolly-core): the same page with more in it (a
`bind.js` script, a gallery and a storyboard of its tour, and modes that mirror to or drive the real engine through
`prolly-playground-service`), and its bundler's own docstring names that folder as "the maintained SOURCE". On 2026-11-20 this
repository's `write-path-explorer.state.js` was byte-identical to prolly-core's, and the other four scripts and the HTML differed.
The comment at the top of `write-path-explorer.html` still calls this set "the ONLY maintained copy", which is no longer true.
Read this repository as a snapshot of the page's earlier form; to see the explorer as it is, open prolly-core's.

## What it shows

Everything runs in the page, on a toy tree built from keys you choose:

- a **commit graph** with branches, tags, merge, and a diff against a pinned base; a commit is a pointer swap, and time travel is
  reading an old root;
- the tree **before and after** the selected commit, the **leaf ribbon** boxed by chunk, and a **boundary lens** that replays the
  rolling hash byte by byte to show why each boundary fired (a real BuzHash, at an 8-byte window rather than the engine's);
- a **node store** of every chunk ever minted, banded by the commit that wrote it, with a reachability **garbage collection** under
  a retention policy you pick;
- reads that animate the descent (point lookup, the Nth key, a range scan), a batch editor, two writers racing, an integrity lab
  that corrupts a chunk so a read halts on the hash mismatch, and packs (export and import, `wp-pack-v2`);
- a guided tour, and a light and a dark theme.

The page's footer names where the model simplifies the real engine; this README does not restate it.

## Open it

The page needs its five scripts beside it, so keep the folder together. Serve the folder, or open the HTML file directly (its own
header says `file://` works, the scripts being classic scripts rather than modules; that was not tried in a browser for this README):

```sh
python3 -m http.server 8000     # from this folder, then open http://127.0.0.1:8000/write-path-explorer.html
```

On 2026-11-20 this served the HTML and all five scripts with status 200, and each script passed `node --check`. Nothing was
loaded from the network: the page inlines [d3](https://d3js.org) v7.9.0 and sets its fonts from the system's.

## What it needs and where data comes from

Nothing outside the page. The tree is generated in the page (keys 10, 20, 30, ... for the size you pick), seeded, and
deterministic. Two things persist in the browser alone: the session, in IndexedDB under the name `wp-explorer` (the "Reset
storage" button clears it), and the theme, in `localStorage`. A pack, the file Export and Import exchange, is the page's own format (`wp-pack-v2`).

## Layout

| File | Holds |
|---|---|
| `write-path-explorer.html` | the markup, the styles and d3, then the five scripts below |
| `write-path-explorer.core.js` | the pure simulation (hashing, the splitter, tree build, the fast-forward walk, reachability, read traces, the batch grammar); DOM-free |
| `write-path-explorer.state.js` | the mutable world: commits, refs, the single-key operations |
| `write-path-explorer.render.js` | every panel's renderer and the trace stepper |
| `write-path-explorer.controls.js` | the handlers, packs, the writer race and garbage collection |
| `write-path-explorer.app.js` | persistence, the tour, the theme and the boot |

They load in that order, as classic scripts sharing globals. Because `core.js` touches no DOM, it can be loaded alone in Node: on
2026-11-20 doing so, a leaf-level fast-forward edit gave the same root as a fresh build of the same keys.

There is no test in this repository. The HTML's header names a Playwright net in the monorepo's `prolly-rdf4j-e2e`, which is frozen
for code; this README did not run it. A single-file copy for sharing is made by prolly-core's `dev-scripts/bundle_explorer.py`
(`--docs-dir` this folder, `--out` a file), which ran on this folder on 2026-11-20.

## Contributing, security and licence

[`CONTRIBUTING.md`](CONTRIBUTING.md), [`SECURITY.md`](SECURITY.md) and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md). Licensed under the
Apache License, Version 2.0 ([`LICENSE`](LICENSE)). The HTML inlines d3 v7.9.0, which is ISC-licensed and carries its own copyright
banner in the file.
