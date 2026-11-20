# Contributing

This repository is a snapshot of the write-path explorer, and **the maintained copy is prolly-core's `prolly-web-playground/`**
(see the README). A change to how the explorer behaves belongs there, where it is built, tested and bundled; a change made only
here widens the gap between the two. What belongs here: a fix to this snapshot that stands on its own, or a correction to its
documents.

There is no build and there are no tests. Before you open a pull request:

- run `node --check` on each `write-path-explorer.*.js`, serve the folder (`python3 -m http.server`) and load the page in a
  browser, and say in the pull request what you saw;
- keep `core.js` free of the DOM and of d3 (it is meant to load alone in Node), keep the five scripts and their load order, and
  do not edit the inlined d3 in the HTML;
- fix any statement in `README.md` that your change disproves, in the same pull request.

AI-assisted contributions are welcome: disclose it in the pull-request description, review it yourself before submitting, and
confirm you have the right to contribute it under [Apache-2.0](LICENSE).

Bugs and questions: GitHub issues on this repository. Suspected vulnerabilities: never a public issue, see
[`SECURITY.md`](SECURITY.md).
