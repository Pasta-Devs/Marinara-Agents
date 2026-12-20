// The helper kit's readers give the results most package copies give, and ESLint warns on a package copy of each one.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { ESLint } from "eslint";
import * as readers from "../sources/helper-kit/readers.ts";

const { isRecord, parseJson, parseRecord, parseStringArray, readNumber, readString } = readers;

test("isRecord accepts objects only", () => {
  assert.equal(isRecord({}), true);
  for (const value of [null, undefined, [], "{}", 1, true]) assert.equal(isRecord(value), false);
});

test("readString and readNumber fall back on anything else", () => {
  assert.equal(readString("text"), "text");
  assert.equal(readString(""), "");
  assert.equal(readString(1), "");
  assert.equal(readString(undefined, null), null);
  assert.equal(readNumber(0), 0);
  for (const value of [Number.NaN, Infinity, "2", null]) assert.equal(readNumber(value), null);
  assert.equal(readNumber("2", 0), 0);
});

test("stored JSON reads as its value, or as nothing", () => {
  assert.deepEqual(parseJson('{"a":1}'), { a: 1 });
  assert.equal(parseJson('"text"'), "text");
  for (const value of ["not json", "", 1, null]) assert.equal(parseJson(value), null);

  const record = { a: 1 };
  assert.equal(parseRecord(record), record);
  assert.deepEqual(parseRecord('{"a":1}'), { a: 1 });
  // A string that holds a JSON string is not read twice.
  for (const value of ["[1]", "not json", JSON.stringify('{"a":1}'), "", null, [], 1]) {
    assert.deepEqual(parseRecord(value), {});
  }

  assert.deepEqual(parseStringArray(["a", "", 1, "b"]), ["a", "b"]);
  assert.deepEqual(parseStringArray('["a","",null,"b"]'), ["a", "b"]);
  for (const value of ['{"a":1}', "not json", "", null, {}]) assert.deepEqual(parseStringArray(value), []);
});

test("ESLint warns on a package copy of every reader", async () => {
  const eslint = new ESLint({ cwd: fileURLToPath(new URL("..", import.meta.url)) });
  for (const name of Object.keys(readers)) {
    for (const code of [`export function ${name}() {}`, `export const ${name} = () => {};`]) {
      const [result] = await eslint.lintText(code, { filePath: "packages/example/src/copy.ts" });
      assert.deepEqual(
        result.messages.map(({ ruleId, severity }) => ({ ruleId, severity })),
        [{ ruleId: "no-restricted-syntax", severity: 1 }],
        code,
      );
    }
  }
});
