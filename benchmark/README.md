# Where do AGENTS.md links lead?

**14 December 2026** · [100 pinned GitHub snapshots](sample.json) · [Per-project results](results.json) · Agent Doctor 0.5.0

**All 516 local reference occurrences we checked resolved to tracked paths.**
They came from 36 projects. A file can still contain outdated advice, and a
working link says nothing about whether the command next to it works.

## Which projects contributed evidence?

| Root AGENTS.md at the pinned commit   | Projects |
| ------------------------------------- | -------: |
| Non-empty, with checked references    |       36 |
| Non-empty, without checked references |       16 |
| Empty or whitespace only              |        1 |
| Symbolic link, skipped                |        1 |
| No root entry                         |       46 |
| **Total**                             |  **100** |

The 52 non-empty regular guides had a median estimated length of **2,733 tokens**
using the CLI's four-byte approximation. Two exceeded its default 8,000-token
warning threshold. Actual model token counts and the context loaded for a task vary.

## What the numbers mean

The sample is a snapshot of the first 100 results from GitHub's repository
search, sorted by stars descending, using
`language:TypeScript archived:false fork:false license:mit stars:>5000`.
We recorded the default branch commit for each result and used GitHub's
language and license classifications. Popular TypeScript repositories with
an MIT license are a narrow slice of open source. Stars determined sampling
order only. Inclusion does not imply use or endorsement of Agent Doctor.

1. Read the Git tree at the pinned SHA. Only a regular file named exactly
   `AGENTS.md` at the root qualifies. No nested guides or alternate names.
2. Put that one file in an otherwise empty temporary directory. Agent Doctor
   identifies missing local Markdown links, images, link definitions and
   simple `@file.md` imports. A reference to the guide itself or the root
   already resolves there and is outside the count. Only `missing-file`
   candidates enter the tree check.
3. Look up each normalized target in the pinned Git tree, matching case.
   Count occurrences, including repeats and directories. Skip backslashes,
   symbolic links and submodules. Zero candidates were skipped in this run.
   For missing targets the output records source line numbers only.
4. Count each guide once for the project totals. The link total weights guides
   with many references more heavily. A project without candidates contributes
   no link evidence.

The study excludes external URLs, heading validity, arbitrary prose paths,
script correctness, generated files, local overrides and historical changes.
The result cannot estimate how often instructions go stale over time.

## Cross-check

We checked the three guides with the most candidates using a second GitHub
lookup by commit and path. [gbrain](https://github.com/garrytan/gbrain/blob/59e9321050bc15416c8e3270518147c668175fba/AGENTS.md),
[deepseek-harness](https://github.com/deepseek-ai/deepseek-harness/blob/5cbf6b8d614020bb10f4c1343b0f26c61a40767f/AGENTS.md)
and [openclaw](https://github.com/openclaw/openclaw/blob/f973153271d7bf2ffd89ea0e12ae2b1c232c708d/AGENTS.md)
had 62, 53 and 41 occurrences respectively. All 120 distinct project/path
pairs resolved. Passing an empty tree to the same measurement instead flagged
all 156 occurrences. The [offline tests](../test/benchmark.test.mjs) include
a smaller synthetic control.

## Reproduce the snapshot

Use Node.js 22+, a POSIX environment and the GitHub CLI authenticated with
read access to public repositories. From the Agent Doctor checkout at this
revision, run

```sh
npm ci --ignore-scripts
npm run build
node benchmark/github.mjs > reproduced.json
node --input-type=module -e "import {readFileSync as read} from 'node:fs'; import {deepStrictEqual} from 'node:assert'; deepStrictEqual(JSON.parse(read('reproduced.json')), JSON.parse(read('benchmark/results.json')))"
```

Only this opt-in collector uses the network. It requests Git metadata and
root guide blobs from GitHub. It never clones projects, installs their
dependencies, runs their commands or contacts linked sites. No guide text,
MCP configurations or credentials are in the results. The normal CLI and
test suite run without this collection step.

The collector stops on API errors. A deleted or inaccessible commit can
prevent reproduction. Keep the original pins when comparing results.
For a fresh sample, `node benchmark/github.mjs --select` creates
`benchmark/sample.json` exclusively in a checkout where it does not already
exist. Results of a new search will change over time.
