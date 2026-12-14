import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { measure } from "./measure.mjs";

const query =
  "language:TypeScript archived:false fork:false license:mit stars:>5000";
function api(...args) {
  return JSON.parse(
    execFileSync("gh", ["api", "--hostname", "github.com", ...args], {
      maxBuffer: 96 * 1024 * 1024,
      encoding: "utf8",
    }),
  );
}

function batch(rows, fields) {
  const selection = rows.map(({ repo, sha }, i) => {
    if (
      !/^[\w.-]+\/[\w.-]+$/.test(repo) ||
      (sha !== undefined && !/^[a-f0-9]{40}$/.test(sha))
    )
      throw Error("Invalid pin");
    const [owner, name] = repo.split("/");
    return `r${i}:repository(owner:"${owner}",name:"${name}"){isPrivate ${fields(sha)}}`;
  });
  const result = api("graphql", "-f", `query=query{${selection.join(" ")}}`);
  return rows.map((_, i) => {
    const value = result.data["r" + i];
    if (!value || value.isPrivate) throw Error("Expected a public repository");
    return value;
  });
}

// Resolve only the directories needed for the candidate paths.
// Query by Git object IDs so no guide content goes into API requests.
function collectTree(repo, root, targets) {
  const entries = [];
  const needed = new Set([""]);
  for (const target of targets) {
    const parts = target.split("/");
    for (let i = 1; i < parts.length; i++)
      needed.add(parts.slice(0, i).join("/"));
  }
  const pending = [];
  function visit(prefix, tree) {
    for (const entry of tree.entries) {
      const path = prefix + entry.name;
      entries.push({ path, mode: entry.mode.toString(8) });
      if (entry.mode === 16384 && needed.has(path))
        pending.push({ prefix: path + "/", sha: entry.oid, repo });
    }
  }
  visit("", root);
  while (pending.length) {
    const group = pending.splice(0, 10);
    const data = batch(
      group,
      (sha) => `object(oid:"${sha}"){... on Tree{entries{name mode oid}}}`,
    );
    data.forEach(({ object }, i) => visit(group[i].prefix, object));
  }
  return entries;
}

const pins = "benchmark/sample.json";
if (process.argv[2] === "--select") {
  const search = api(
    "search/repositories?q=" +
      encodeURIComponent(query) +
      "&sort=stars&order=desc&per_page=100",
  );
  if (search.incomplete_results || search.items.length !== 100)
    throw Error("Incomplete sample");
  const rows = search.items.map((item) => {
    if (
      item.fork ||
      item.archived ||
      item.license?.spdx_id !== "MIT" ||
      item.language !== "TypeScript"
    )
      throw Error("Unexpected search result");
    return { repo: item.full_name };
  });
  const heads = batch(rows, () => "defaultBranchRef{target{oid}}");
  const sample = rows.map((r, i) => ({
    ...r,
    sha: heads[i].defaultBranchRef.target.oid,
  }));
  if (new Set(sample.map((r) => r.repo)).size !== 100)
    throw Error("Duplicate repository");
  writeFileSync(pins, JSON.stringify(sample, null, 2) + "\n", { flag: "wx" });
} else {
  const sample = JSON.parse(readFileSync(pins, "utf8"));
  const results = [];
  for (let i = 0; i < sample.length; i += 10) {
    const group = sample.slice(i, i + 10);
    const data = batch(
      group,
      (sha) =>
        `object(oid:"${sha}"){... on Commit{tree{entries{name mode oid}}}}`,
    );
    for (const [index, { repo, sha }] of group.entries()) {
      const guide = data[index].object.tree.entries.find(
        (e) => e.name === "AGENTS.md",
      );
      let status = "absent";
      if (guide) status = guide.mode === 40960 ? "symlink" : "other";
      if (guide && [33188, 33261].includes(guide.mode)) {
        const blob = api(`repos/${repo}/git/blobs/${guide.oid}`);
        if (
          blob.encoding !== "base64" ||
          blob.sha !== guide.oid ||
          blob.size > 1048576
        )
          throw Error("Unsupported guide in " + repo);
        const guideText = Buffer.from(blob.content, "base64").toString("utf8");
        const metrics = measure(guideText, (targets) =>
          collectTree(repo, data[index].object.tree, targets),
        );
        results.push({ repo, ...metrics });
      } else results.push({ repo, status });
    }
    console.error("Checked", results.length, "of", sample.length);
  }
  console.log(JSON.stringify(results, null, 2));
}
