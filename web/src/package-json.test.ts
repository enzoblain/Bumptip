import assert from "node:assert/strict";
import { test } from "node:test";
import { readDependencies } from "./package-json.ts";

const read = (content: object) => readDependencies(JSON.stringify(content));

test("lists each npm package once, what the project runs on first", () => {
  const { names, skipped } = read({
    devDependencies: { typescript: "^7", express: "^5" },
    peerDependencies: { react: ">=19 <20" },
    optionalDependencies: { fsevents: "*" },
    dependencies: { express: "5.3.0", "@babel/core": "latest" },
  });
  assert.deepEqual(names, ["express", "@babel/core", "fsevents", "react", "typescript"]);
  assert.deepEqual(skipped, []);
});

test("skips what npm does not serve", () => {
  const specs = [
    "workspace:*",
    "file:../lib",
    "link:../lib",
    "../lib",
    "./lib.tgz",
    "lib.tgz",
    "~/lib",
    "git+https://example.com/a.git",
    "github:user/repo",
    "user/repo",
    "https://example.com/a.tgz",
    "jsr:^1.0.0",
  ];
  for (const spec of specs) {
    assert.deepEqual(read({ dependencies: { lib: spec } }), {
      names: [],
      skipped: [{ name: "lib", reason: "not-registry" }],
    }, spec);
  }
  assert.equal(read({ dependencies: { lib: 3 } }).skipped[0]?.reason, "not-registry");
});

test("pays the package behind an alias", () => {
  const cases: Record<string, string> = {
    "npm:react@^19": "react",
    "npm:react@>=18 <20": "react",
    "npm:@babel/core@8": "@babel/core",
    "npm:@babel/core": "@babel/core",
    "npm:7zip-bin": "7zip-bin",
    "npm:^1.0.0": "lib",
    "npm:1.0.0": "lib",
    "npm:>=1 <2": "lib",
    "npm:~1.2.3": "lib",
    "npm:~1": "lib",
    "npm:*": "lib",
    // Real names that look like ranges.
    "npm:-": "-",
    "npm:--hiljson": "--hiljson",
    "npm:JSONStream": "JSONStream",
    "npm:2048-game": "2048-game",
    "catalog:": "lib",
    "": "lib",
  };
  for (const [spec, name] of Object.entries(cases)) {
    assert.deepEqual(read({ dependencies: { lib: spec } }).names, [name], spec);
  }
});

test("accepts old names and refuses malformed ones", () => {
  const { names, skipped } = readDependencies(
    '{"dependencies":{"-":"*","--hiljson":"*","JSONStream":"*","__proto__":"*","<img src=x onerror=alert(1)>":"*","":"*"}}',
  );
  assert.deepEqual(names, ["-", "--hiljson", "JSONStream"]);
  assert.deepEqual(
    skipped.map(({ name, reason }) => [name, reason]),
    [
      ["__proto__", "invalid-name"],
      ["<img src=x onerror=alert(1)>", "invalid-name"],
      ["(empty name)", "invalid-name"],
    ],
  );
  const [long] = read({ dependencies: { ["x".repeat(5000)]: "*" } }).skipped;
  assert.ok(long!.name.length < 100);
});

test("explains files it cannot use", () => {
  assert.throws(() => readDependencies("  "), /Add a package\.json/);
  assert.throws(() => readDependencies('{"dependencies":'), /not complete JSON/);
  assert.throws(() => readDependencies("[]"), /not a package\.json/);
  assert.throws(() => readDependencies("null"), /not a package\.json/);
  assert.throws(() => readDependencies('{"dependencies":["react"]}'), /no dependencies/);
  assert.throws(() => readDependencies(" ".repeat(2 ** 20) + "{}"), /over 1 MB/);
  assert.deepEqual(readDependencies('\uFEFF{"dependencies":{"react":"*"}}').names, ["react"]);
});

test("refuses a file with more dependencies than a browser can show", () => {
  const list = (count: number) =>
    Object.fromEntries(Array.from({ length: count }, (_, index) => [`p${index}`, "*"]));
  assert.equal(read({ dependencies: list(600), devDependencies: list(400) }).names.length, 600);
  assert.throws(() => read({ dependencies: list(601), devDependencies: list(400) }), /lists 1,001 dependencies/);
});
