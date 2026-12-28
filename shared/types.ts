/** Settings as the editor holds them: DM-style text, see shared/valueCodec.ts. */
export type BtVars = Record<string, string | string[]>;

/**
 * Fields every node carries so a save reproduces the file it was read from.
 * They are optional because nodes created in the editor have none of them.
 */
interface BtNodeSource {
  /** The `type` string as written in the file (short name or full DM path). */
  typeName?: string;
  /** JSON key order of the node as read; keys missing from it are appended. */
  keyOrder?: string[];
}

interface BtCompositeSource extends BtNodeSource {
  /** Settings the composite schema does not describe. */
  extra?: BtVars;
}

export type BtNode =
  | ({ kind: "selector"; children: BtNode[] } & BtCompositeSource)
  | ({ kind: "sequence"; children: BtNode[] } & BtCompositeSource)
  | ({
      kind: "parallel";
      failurePolicy?: string;
      successPolicy?: string;
      repeatSecondary?: boolean;
      repeatSecondaryDelay?: string;
      staggerSecondary?: boolean;
      objectSearchRate?: boolean;
      finishOnPrimary?: boolean;
      children: BtNode[];
    } & BtCompositeSource)
  | ({
      kind: "subplan";
      successPolicy?: string;
      failurePolicy?: string;
      loopDelay?: string;
      children: BtNode[];
    } & BtCompositeSource)
  | ({ kind: "leaf"; behaviorType: string; vars: BtVars } & BtNodeSource)
  | ({
      kind: "subtree";
      /** Name of the referenced tree: `<name>.bt.json` next to the current file. */
      behaviorType: string;
      overrideId?: string;
      bindings?: Record<string, string>;
    } & BtCompositeSource)
  | ({
      kind: "decorator";
      nodeType: string;
      child?: BtNode;
      vars: BtVars;
    } & BtNodeSource);

export interface SubtreeDescriptor {
  /** Tree name shown in the editor, e.g. "guard". */
  typePath: string;
  /** Absolute path to the .bt.json source file */
  jsonPath?: string;
  /** Unused by the vgstation13 format; kept so upstream code keeps compiling. */
  dmPath?: string;
  root: BtNode;
  /** Unused by the vgstation13 format. */
  bindings?: Record<string, { label: string; default: string }>;
}

/** Binding declarations (a tgstation feature the vgstation13 format lacks). */
export type BtBindingDeclarations = Record<string, { label: string; default: string }>;

/**
 * vgstation13's compiler has no binding slots or override ids, so the editor
 * must not offer controls that would write them.
 */
export const SUPPORTS_BINDINGS = false;
