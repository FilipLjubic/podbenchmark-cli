import { z } from "zod";
import { PUBLIC_SUPPLIER_IDS } from "shared/public-api/common";
import {
  PUBLIC_TOOLS,
  isPublicToolName,
  type PublicToolName,
} from "shared/public-api/tools";
import { machineOutput, usageFailure } from "./failure";
import { flagName } from "./input";
import { readTerminal } from "./terminal";

const COMMAND_TOOLS = {
  alerts: "prepare_price_alert",
  audit: "audit_catalog",
  search: "search_products",
  categories: "list_categories",
  deadlines: "check_order_deadlines",
  fallback: "find_fallback_supplier",
  "plan-breakeven": "calculate_plan_breakeven",
  "printify-providers": "compare_printify_providers",
  "seller-tools": "find_seller_tools",
  "what-to-sell": "what_to_sell",
  product: "get_product",
  options: "get_product_options",
  fit: "check_design_fit",
  compare: "compare_product",
  matrix: "compare_options",
  "price-list": "compare_options",
  price: "compare_product",
  suppliers: "list_suppliers",
  supplier: "get_supplier",
  guide: "supplier_guide",
} as const satisfies Record<string, PublicToolName>;

const SUPPLIER_LIST = PUBLIC_SUPPLIER_IDS.join("|");

type JsonSchemaNode = Partial<{
  type: string;
  description: string;
  enum: (string | number)[];
  const: string | number | boolean;
  default: string | number | boolean | object;
  minimum: number;
  maximum: number;
  exclusiveMinimum: number;
  exclusiveMaximum: number;
  maxItems: number;
  properties: Record<string, JsonSchemaNode>;
  additionalProperties: JsonSchemaNode | boolean;
  required: string[];
  items: JsonSchemaNode;
  anyOf: JsonSchemaNode[];
  oneOf: JsonSchemaNode[];
}>;

type FieldList = { [field: string]: string | FieldList };

const branches = ({ anyOf, oneOf }: JsonSchemaNode) => anyOf ?? oneOf ?? [];

function objectIn(node: JsonSchemaNode): JsonSchemaNode | undefined {
  if (node.properties) return node;
  if (node.items) return objectIn(node.items);
  return branches(node).map(objectIn).find(Boolean);
}

function typeWords(node: JsonSchemaNode): string {
  if (node.enum) {
    const values = node.enum.join("|");
    return values === SUPPLIER_LIST ? "supplier id" : values;
  }
  if (node.const !== undefined) return String(node.const);
  const options = branches(node);
  if (options.length > 0)
    return [...new Set(options.map(typeWords))].join(" or ");
  if (node.items) return `list of ${typeWords(node.items)}`;
  if (node.type === "string") return "text";
  if (node.type === "object" && typeof node.additionalProperties === "object")
    return "{ name: value }";
  return node.type ?? "any";
}

function rangeWords(node: JsonSchemaNode): string | null {
  const { minimum, exclusiveMinimum: above, exclusiveMaximum: below } = node;
  const maximum = node.maximum ?? node.maxItems;
  const words = [
    minimum !== undefined && minimum > 0 ? `at least ${minimum}` : null,
    above !== undefined ? `above ${above}` : null,
    maximum !== undefined && maximum < Number.MAX_SAFE_INTEGER
      ? `at most ${maximum}`
      : null,
    below !== undefined ? `below ${below}` : null,
  ].filter(Boolean);
  return words.length > 0 ? words.join(", ") : null;
}

function inputFields(node: JsonSchemaNode, path: string[] = []): FieldList {
  return Object.fromEntries(
    Object.entries(node.properties ?? {}).map(([name, field]) => {
      const flag = path.length === 0 ? flagName([name]) : name;
      const about = [
        flag === name ? null : flag,
        node.required?.includes(name) ? "required" : null,
        typeWords(field),
        rangeWords(field),
        typeof field.default === "string" || typeof field.default === "number"
          ? `default ${field.default}`
          : null,
      ]
        .filter(Boolean)
        .join("; ");
      const inner = objectIn(field);
      const text = [about, field.description].filter(Boolean).join(". ");
      return [
        name,
        inner ? { about: text, ...inputFields(inner, [...path, name]) } : text,
      ];
    })
  );
}

function outputFields(node: JsonSchemaNode): FieldList {
  const success =
    branches(node).find(branch => branch.properties?.["ok"]?.const === true) ??
    node;
  return Object.fromEntries(
    Object.entries(success.properties ?? {}).map(([name, field]) => {
      const inner = objectIn(field);
      const fields = Object.keys(inner?.properties ?? {});
      return [
        name,
        [
          fields.length > 0
            ? `${field.items ? "list of " : ""}{ ${fields.join(", ")} }`
            : typeWords(field),
          field.description,
        ]
          .filter(Boolean)
          .join(". "),
      ];
    })
  );
}

const jsonSchemas = (name: PublicToolName) => ({
  input: z.toJSONSchema(PUBLIC_TOOLS[name].inputSchema, {
    io: "input",
    reused: "ref",
  }),
  output: z.toJSONSchema(PUBLIC_TOOLS[name].outputSchema, {
    io: "output",
    reused: "ref",
  }),
});

const about = (name: PublicToolName) => ({
  tool: name,
  description: PUBLIC_TOOLS[name].description,
});

function describeTool(name: PublicToolName) {
  const { inputSchema, outputSchema } = PUBLIC_TOOLS[name];
  const input = inputFields(
    z.toJSONSchema(inputSchema, { io: "input" }) as JsonSchemaNode
  );
  return {
    ...about(name),
    input,
    ...(JSON.stringify(input).includes("supplier id") && {
      supplierIds: PUBLIC_SUPPLIER_IDS.join(", "),
    }),
    output: outputFields(
      z.toJSONSchema(outputSchema, { io: "output" }) as JsonSchemaNode
    ),
    fullSchema: "Add --full for the complete JSON Schema.",
  };
}

export type SchemaAnswer =
  | { kind: "none" }
  | { kind: "print"; text: string }
  | {
      kind: "unsupported" | "unknown";
      command: string;
      message: string;
      text: string | null;
    };

function schemaError(
  argv: readonly string[],
  command: string,
  kind: "unsupported" | "unknown"
): SchemaAnswer {
  const failure = usageFailure(
    kind === "unknown"
      ? `Unknown command ${JSON.stringify(command)}.`
      : `${command} has no input schema; it does not call the API.`
  );
  const terminal = readTerminal(process.env, process.stdout, process.stderr);
  return {
    kind,
    command,
    message: failure.message,
    text: machineOutput(argv, terminal)
      ? JSON.stringify(failure.body, null, 2)
      : null,
  };
}

const isCommandWithTool = (name: string): name is keyof typeof COMMAND_TOOLS =>
  Object.hasOwn(COMMAND_TOOLS, name);

/**
 * `--schema` lists a command's fields, or every command without one, and
 * `--schema --full` prints its JSON Schema. Neither calls the API, so it is
 * answered before the arguments are parsed (a missing product argument must
 * not get in the way).
 */
export function answerSchemaRequest(argv: readonly string[]): SchemaAnswer {
  if (!argv.includes("--schema")) return { kind: "none" };
  const full = argv.includes("--full");
  const command = argv.find(token => !token.startsWith("-"));
  if (command === undefined) {
    const all = Object.fromEntries(
      Object.entries(COMMAND_TOOLS).map(([name, tool]) => [
        name,
        full ? { ...about(tool), ...jsonSchemas(tool) } : about(tool),
      ])
    );
    return { kind: "print", text: JSON.stringify(all, null, 2) };
  }
  if (!isCommandWithTool(command))
    return schemaError(
      argv,
      command,
      command === "config" || command === "skills" ? "unsupported" : "unknown"
    );
  const tool =
    command === "supplier" && argv.includes("--prices")
      ? "get_supplier_prices"
      : COMMAND_TOOLS[command];
  if (!isPublicToolName(tool)) return schemaError(argv, command, "unsupported");
  return {
    kind: "print",
    text: JSON.stringify(
      full
        ? { command, ...about(tool), ...jsonSchemas(tool) }
        : { command, ...describeTool(tool) },
      null,
      2
    ),
  };
}
