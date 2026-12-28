import {
  decodeValue,
  encodeValue,
  listFieldText,
  parseFieldText,
  type JsonVal,
} from "../shared/valueCodec";
import { DEFAULT_ENUMS, enumsFromCompilerSource } from "../shared/btEnums";

describe("valueCodec", () => {
  it("shows JSON values as DM-style text", () => {
    expect(encodeValue(true)).toBe("TRUE");
    expect(encodeValue(0.5)).toBe("0.5");
    expect(encodeValue("/datum/target_source/enemies")).toBe("/datum/target_source/enemies");
    expect(encodeValue(["a", 1])).toEqual(["a", "1"]);
  });

  it("quotes a string that would otherwise read back as something else", () => {
    expect(encodeValue("10")).toBe('"10"');
    expect(encodeValue("TRUE")).toBe('"TRUE"');
    expect(encodeValue("a, b")).toBe('"a, b"');
  });

  it.each<JsonVal>([
    true,
    false,
    null,
    0,
    -1.25,
    1e21,
    "",
    "plain",
    "10",
    "null",
    " padded ",
    '"quoted"',
    "{not json",
    [],
    ["a", "1", 1, null, false],
    [[1], { a: 1 }],
    { a: { b: [1, "x"] } },
  ])("decodes back what it encoded: %j", (value) => {
    expect(decodeValue(encodeValue(value))).toEqual(value);
  });

  it("reads typed text as the user means it", () => {
    expect(decodeValue(parseFieldText("12"))).toBe(12);
    expect(decodeValue(parseFieldText("TRUE"))).toBe(true);
    expect(decodeValue(parseFieldText("target"))).toBe("target");
    expect(decodeValue(parseFieldText("a, b"))).toEqual(["a", "b"]);
    expect(decodeValue(parseFieldText('"a, b"'))).toBe("a, b");
    expect(decodeValue(parseFieldText('{"k": 1}'))).toEqual({ k: 1 });
  });

  it("keeps a comma inside quotes in one list item", () => {
    expect(decodeValue(parseFieldText('"a, b", c'))).toEqual(["a, b", "c"]);
    expect(decodeValue(parseFieldText('"say \\"hi, you\\"", c'))).toEqual(['say "hi, you"', "c"]);
  });

  it("reads the field of a list setting as a list, whatever is typed", () => {
    expect(decodeValue(parseFieldText("Squeak!", true))).toEqual(["Squeak!"]);
    expect(decodeValue(parseFieldText("Halt!, Stop right there", true))).toEqual([
      "Halt!",
      "Stop right there",
    ]);
    expect(decodeValue(parseFieldText("a, ", true))).toEqual(["a"]);
    expect(decodeValue(parseFieldText("1, TRUE", true))).toEqual([1, true]);
    expect(decodeValue(parseFieldText('["a, b", 2]', true))).toEqual(["a, b", 2]);
    expect(decodeValue(parseFieldText("[]", true))).toEqual([]);
  });

  it("shows a list so that typing it back gives the same list", () => {
    const lists: JsonVal[][] = [["Squeak!", "Squeak?"], ["one"], ["a, b", "c"], ["10", 10, true]];
    for (const list of lists) {
      const shown = listFieldText(encodeValue(list) as string[]);
      expect(decodeValue(parseFieldText(shown, true))).toEqual(list);
    }
  });
});

describe("enumsFromCompilerSource", () => {
  it("reads the tables bt_compiler.py defines", () => {
    const python = [
      'ABORT_MODES = {"none": 0, "self": 1, "lower_priority": 2, "both": 3}',
      'PARALLEL_SUCCESS = {"child_one": 0, "all": 1, "majority": 2}',
    ].join("\n");
    const enums = enumsFromCompilerSource(python);
    expect(enums.ABORT_MODES).toEqual(DEFAULT_ENUMS.ABORT_MODES);
    expect(enums.PARALLEL_SUCCESS).toEqual({
      ...DEFAULT_ENUMS.PARALLEL_SUCCESS,
      majority: "BT_PARALLEL_SUCCESS_MAJORITY",
    });
    expect(enums.SUBPLAN_FAILURE).toEqual(DEFAULT_ENUMS.SUBPLAN_FAILURE);
  });
});
