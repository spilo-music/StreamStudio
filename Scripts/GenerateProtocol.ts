import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

interface ProtocolSchema {
  version: number;
  enums: Record<string, string[]>;
  structs: Record<string, Record<string, string>>;
  commands: Record<
    string,
    { request: Record<string, string>; response: Record<string, string> }
  >;
  events: Record<string, string>;
  eventStructs: Record<string, Record<string, string>>;
}

class ProtocolGenerator {
  private readonly schema: ProtocolSchema;

  constructor(schema: ProtocolSchema) {
    this.schema = schema;
  }

  private allStructs(): Record<string, Record<string, string>> {
    const structs: Record<string, Record<string, string>> = {
      ...this.schema.structs,
      ...this.schema.eventStructs,
    };
    for (const [command, shape] of Object.entries(this.schema.commands)) {
      const base = ProtocolGenerator.typeBaseName(command);
      structs[`${base}Request`] = shape.request;
      structs[`${base}Response`] = shape.response;
    }
    return structs;
  }

  static typeBaseName(dotted: string): string {
    return dotted.split(".").join("");
  }

  private tsType(type: string): string {
    if (type.endsWith("[]")) {
      return `${this.tsType(type.slice(0, -2))}[]`;
    }
    switch (type) {
      case "string":
        return "string";
      case "int":
      case "double":
        return "number";
      case "bool":
        return "boolean";
      case "json":
        return "JsonValue";
      default:
        return type;
    }
  }

  generateTypeScript(): string {
    const lines: string[] = [];
    lines.push(`export const ProtocolVersion = ${this.schema.version}`);
    lines.push("");
    lines.push(
      "export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }",
    );
    lines.push("");

    for (const [name, values] of Object.entries(this.schema.enums)) {
      lines.push(
        `export const ${name}Values = [${values.map((v) => `'${v}'`).join(", ")}] as const`,
      );
      lines.push(`export type ${name} = (typeof ${name}Values)[number]`);
      lines.push("");
    }

    for (const [name, fields] of Object.entries(this.allStructs())) {
      const entries = Object.entries(fields);
      if (entries.length === 0) {
        lines.push(`export type ${name} = Record<string, never>`);
      } else {
        lines.push(`export interface ${name} {`);
        for (const [field, type] of entries) {
          lines.push(`  ${field}: ${this.tsType(type)}`);
        }
        lines.push("}");
      }
      lines.push("");
    }

    lines.push("export interface CommandMap {");
    for (const command of Object.keys(this.schema.commands)) {
      const base = ProtocolGenerator.typeBaseName(command);
      lines.push(
        `  '${command}': { request: ${base}Request; response: ${base}Response }`,
      );
    }
    lines.push("}");
    lines.push("");
    lines.push("export type CommandName = keyof CommandMap");
    lines.push("");
    lines.push("export interface EventMap {");
    for (const [event, payload] of Object.entries(this.schema.events)) {
      lines.push(`  '${event}': ${payload}`);
    }
    lines.push("}");
    lines.push("");
    lines.push("export type EventName = keyof EventMap");
    lines.push("");
    lines.push(
      "export interface RequestEnvelope<TName extends CommandName = CommandName> {",
    );
    lines.push("  version: number");
    lines.push("  id: string");
    lines.push("  type: 'request'");
    lines.push("  command: TName");
    lines.push('  payload: CommandMap[TName]["request"]');
    lines.push("}");
    lines.push("");
    lines.push("export interface ErrorBody {");
    lines.push("  code: ErrorCode");
    lines.push("  message: string");
    lines.push("}");
    lines.push("");
    lines.push("export interface ResponseEnvelope {");
    lines.push("  version: number");
    lines.push("  id: string");
    lines.push("  type: 'response'");
    lines.push("  ok: boolean");
    lines.push("  payload?: unknown");
    lines.push("  error?: ErrorBody");
    lines.push("}");
    lines.push("");
    lines.push(
      "export interface EventEnvelope<TName extends EventName = EventName> {",
    );
    lines.push("  version: number");
    lines.push("  type: 'event'");
    lines.push("  event: TName");
    lines.push("  payload: EventMap[TName]");
    lines.push("}");
    lines.push("");
    return lines.join("\n");
  }
}

const root = resolve(import.meta.dir, "..");
const schema = JSON.parse(
  readFileSync(join(root, "Shared", "Protocol", "Protocol.json"), "utf8"),
) as ProtocolSchema;
const generator = new ProtocolGenerator(schema);

const outputs: Array<[string, string]> = [
  [
    join(root, "Shared", "Protocol", "Generated", "ProtocolTypes.ts"),
    generator.generateTypeScript(),
  ],
];

for (const [path, content] of outputs) {
  mkdirSync(dirname(path), { recursive: true });
  const unchanged = existsSync(path) && readFileSync(path, "utf8") === content;
  if (!unchanged) {
    writeFileSync(path, content);
  }
}
