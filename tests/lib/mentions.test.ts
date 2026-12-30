import { describe, expect, it } from "vitest";
import { parseMentions } from "@/lib/mentions";

const ann = { id: "u-ann", username: "ann" };
const bob = { id: "u-bob", username: "bob" };
const carol = { id: "u-carol", username: "carol" };
const members = [ann, bob, carol];
const parse = (body: string) => parseMentions(body, members, ann.id);

describe("parseMentions", () => {
  it("matches case-insensitively and ignores trailing punctuation", () => {
    expect(parse("hi @Bob, done?")).toEqual([bob.id]);
  });

  it("ignores email addresses", () => {
    expect(parse("mail a@bob.com")).toEqual([]);
    expect(parse("email a@b.com")).toEqual([]);
  });

  it("deduplicates and keeps order of first appearance", () => {
    expect(parse("@bob @bob @carol")).toEqual([bob.id, carol.id]);
    expect(parse("@carol then @BOB and @bob")).toEqual([carol.id, bob.id]);
  });

  it("ignores usernames that aren't task members", () => {
    expect(parse("@dave")).toEqual([]);
    expect(parse("@notamember please")).toEqual([]);
  });

  it("excludes the author", () => {
    expect(parse("@ann")).toEqual([]);
    expect(parse("@Ann @bob")).toEqual([bob.id]);
  });

  it("matches inside parentheses and at line starts", () => {
    expect(parse("(@carol)")).toEqual([carol.id]);
    expect(parse("first line\n@bob second")).toEqual([bob.id]);
  });

  it("does not match a longer username that only starts with a member's name", () => {
    expect(parse("@bobby")).toEqual([]);
    expect(parse("@bob_")).toEqual([]);
  });

  it("does not match after a dot or a word character", () => {
    expect(parse("x.@bob")).toEqual([]);
    expect(parse("foo@bob")).toEqual([]);
  });

  it("returns [] for an empty body", () => {
    expect(parse("")).toEqual([]);
  });
});
