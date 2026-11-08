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

  private isEnum(name: string): boolean {
    return name in this.schema.enums;
  }

  private cppType(type: string): string {
    if (type.endsWith("[]")) {
      return `std::vector<${this.cppType(type.slice(0, -2))}>`;
    }
    switch (type) {
      case "string":
        return "std::string";
      case "int":
        return "std::int64_t";
      case "double":
        return "double";
      case "bool":
        return "bool";
      case "json":
        return "nlohmann::json";
      default:
        return type;
    }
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

  generateCpp(): string {
    const lines: string[] = [];
    lines.push("#pragma once");
    lines.push("");
    lines.push("#include <cstdint>");
    lines.push("#include <optional>");
    lines.push("#include <stdexcept>");
    lines.push("#include <string>");
    lines.push("#include <string_view>");
    lines.push("#include <vector>");
    lines.push("");
    lines.push("#include <nlohmann/json.hpp>");
    lines.push("");
    lines.push("namespace StreamStudio::Protocol {");
    lines.push("");
    lines.push(
      `inline constexpr int ProtocolVersion = ${this.schema.version};`,
    );
    lines.push("");

    for (const [name, values] of Object.entries(this.schema.enums)) {
      lines.push(`enum class ${name} {`);
      lines.push(values.map((value) => `    ${value}`).join(",\n"));
      lines.push("};");
      lines.push("");
      lines.push(`inline std::string_view ToString(${name} value) {`);
      lines.push("    switch (value) {");
      for (const value of values) {
        lines.push(`    case ${name}::${value}:`);
        lines.push(`        return "${value}";`);
      }
      lines.push("    }");
      lines.push('    return "";');
      lines.push("}");
      lines.push("");
      lines.push(
        `inline std::optional<${name}> Parse${name}(std::string_view text) {`,
      );
      for (const value of values) {
        lines.push(`    if (text == "${value}") {`);
        lines.push(`        return ${name}::${value};`);
        lines.push("    }");
      }
      lines.push("    return std::nullopt;");
      lines.push("}");
      lines.push("");
      lines.push(
        `inline void to_json(nlohmann::json& target, const ${name}& value) {`,
      );
      lines.push("    target = std::string(ToString(value));");
      lines.push("}");
      lines.push("");
      lines.push(
        `inline void from_json(const nlohmann::json& source, ${name}& value) {`,
      );
      lines.push(
        `    const auto parsed = Parse${name}(source.get<std::string>());`,
      );
      lines.push("    if (!parsed) {");
      lines.push(
        `        throw std::invalid_argument("invalid ${name} value");`,
      );
      lines.push("    }");
      lines.push("    value = *parsed;");
      lines.push("}");
      lines.push("");
    }

    for (const [name, fields] of Object.entries(this.allStructs())) {
      lines.push(`struct ${name} {`);
      for (const [field, type] of Object.entries(fields)) {
        lines.push(`    ${this.cppType(type)} ${field}{};`);
      }
      lines.push("};");
      lines.push("");
      lines.push(
        `inline void to_json(nlohmann::json& target, const ${name}& value) {`,
      );
      const entries = Object.keys(fields);
      if (entries.length === 0) {
        lines.push("    (void)value;");
        lines.push("    target = nlohmann::json::object();");
      } else {
        lines.push("    target = nlohmann::json{");
        lines.push(
          entries
            .map((field) => `        {"${field}", value.${field}}`)
            .join(",\n"),
        );
        lines.push("    };");
      }
      lines.push("}");
      lines.push("");
      lines.push(
        `inline void from_json(const nlohmann::json& source, ${name}& value) {`,
      );
      if (entries.length === 0) {
        lines.push("    (void)source;");
        lines.push("    (void)value;");
      } else {
        for (const field of entries) {
          lines.push(`    source.at("${field}").get_to(value.${field});`);
        }
      }
      lines.push("}");
      lines.push("");
    }

    lines.push("namespace CommandNames {");
    for (const command of Object.keys(this.schema.commands)) {
      lines.push(
        `inline constexpr std::string_view ${ProtocolGenerator.typeBaseName(command)} = "${command}";`,
      );
    }
    lines.push("}");
    lines.push("");
    lines.push("namespace EventNames {");
    for (const event of Object.keys(this.schema.events)) {
      lines.push(
        `inline constexpr std::string_view ${ProtocolGenerator.typeBaseName(event)} = "${event}";`,
      );
    }
    lines.push("}");
    lines.push("");
    lines.push("}");
    lines.push("");
    return lines.join("\n");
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
  [
    join(
      root,
      "Backend",
      "Include",
      "StreamStudio",
      "Generated",
      "ProtocolTypes.hpp",
    ),
    generator.generateCpp(),
  ],
];

for (const [path, content] of outputs) {
  mkdirSync(dirname(path), { recursive: true });
  const unchanged = existsSync(path) && readFileSync(path, "utf8") === content;
  if (!unchanged) {
    writeFileSync(path, content);
  }
}
