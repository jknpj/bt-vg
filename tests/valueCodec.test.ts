import { decodeValue, encodeValue, parseFieldText, type JsonVal } from "../shared/valueCodec";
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
