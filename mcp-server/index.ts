#!/usr/bin/env node

import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const REGISTRY_PATH = path.join(ROOT_DIR, "registry.json");
const PUBLIC_R_DIR = path.join(ROOT_DIR, "public", "r");
const REGISTRY_UI_DIR = path.join(ROOT_DIR, "registry", "new-york", "ui");
const STYLES_DIR = path.join(ROOT_DIR, "app", "styles");

interface RegistryItem {
  name: string;
  type: string;
  description?: string;
  dependencies?: string[];
  registryDependencies?: string[];
  files: { path: string; type: string; target?: string }[];
  docs?: string;
}

interface Registry {
  $schema: string;
  name: string;
  homepage: string;
  items: RegistryItem[];
}

function readRegistry(): Registry {
  try {
    return JSON.parse(fs.readFileSync(REGISTRY_PATH, "utf-8"));
  } catch (err) {
    throw new Error(`Failed to parse registry.json: ${err instanceof Error ? err.message : err}`);
  }
}

function readBuiltComponent(name: string): object | null {
  const filePath = path.join(PUBLIC_R_DIR, `${name}.json`);
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch (err) {
    throw new Error(`Failed to parse ${name}.json: ${err instanceof Error ? err.message : err}`);
  }
}

function readSourceFile(relativePath: string): string | null {
  const filePath = path.join(ROOT_DIR, relativePath);
  if (!fs.existsSync(filePath)) return null;
  return fs.readFileSync(filePath, "utf-8");
}

function getComponentNames(): string[] {
  const registry = readRegistry();
  return registry.items
    .filter((item) => item.type === "registry:ui")
    .map((item) => item.name);
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

const server = new McpServer({
  name: "lyse-registry",
  version: "1.0.0",
});

// ---------------------------------------------------------------------------
// Tools
// ---------------------------------------------------------------------------

server.registerTool("list_components", {
  title: "List Components",
  description:
    "List all available components in the Lyse Design System registry. Returns component names, types, and dependencies.",
}, async () => {
  const registry = readRegistry();
  const components = registry.items.map((item) => ({
    name: item.name,
    type: item.type,
    description: item.description ?? null,
    dependencies: item.dependencies ?? [],
    fileCount: item.files.length,
  }));

  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(components, null, 2),
      },
    ],
  };
});

server.registerTool(
  "get_component",
  {
    title: "Get Component Details",
    description:
      "Get detailed information about a specific Lyse component, including its built registry JSON with full source code, dependencies, and metadata.",
    inputSchema: {
      name: z.string().describe("The component name (e.g. 'button', 'badge', 'toast')"),
    },
  },
  async ({ name }) => {
    const componentData = readBuiltComponent(name);
    if (!componentData) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Component "${name}" not found. Use list_components to see available components.`,
          },
        ],
        isError: true,
      };
    }

    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(componentData, null, 2),
        },
      ],
    };
  },
);

server.registerTool(
  "get_component_source",
  {
    title: "Get Component Source Code",
    description:
      "Get the raw TSX and CSS source files for a specific Lyse component directly from the registry source directory.",
    inputSchema: {
      name: z.string().describe("The component name (e.g. 'button', 'modal', 'select')"),
    },
  },
  async ({ name }) => {
    const componentDir = path.join(REGISTRY_UI_DIR, name);
    if (!fs.existsSync(componentDir)) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Component "${name}" not found in registry source. Use list_components to see available components.`,
          },
        ],
        isError: true,
      };
    }

    const files = fs.readdirSync(componentDir);
    const sources: { file: string; content: string }[] = [];

    for (const file of files) {
      const filePath = path.join(componentDir, file);
      if (fs.statSync(filePath).isFile()) {
        sources.push({
          file: `registry/new-york/ui/${name}/${file}`,
          content: fs.readFileSync(filePath, "utf-8"),
        });
      }
    }

    return {
      content: sources.map((s) => ({
        type: "text" as const,
        text: `--- ${s.file} ---\n${s.content}`,
      })),
    };
  },
);

server.registerTool(
  "get_design_tokens",
  {
    title: "Get Design Tokens",
    description:
      "Get the Lyse Design System token CSS files. Optionally specify a token layer to retrieve: 'root-colors', 'root-typography', 'root-layout', 'semantic-colors', 'semantic-global', 'shadcn-bridge', or 'typography'. If no layer is specified, returns all token files.",
    inputSchema: {
      layer: z
        .string()
        .optional()
        .describe(
          "Optional token layer name (e.g. 'root-colors', 'semantic-colors', 'shadcn-bridge'). If omitted, returns all token files.",
        ),
    },
  },
  async ({ layer }) => {
    const tokenFiles = [
      "root-colors.css",
      "root-typography.css",
      "root-layout.css",
      "semantic-global.css",
      "semantic-colors.css",
      "shadcn-bridge.css",
      "typography.css",
    ];

    const filesToRead = layer
      ? tokenFiles.filter((f) => f.startsWith(layer))
      : tokenFiles;

    if (filesToRead.length === 0) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Token layer "${layer}" not found. Available layers: ${tokenFiles.map((f) => f.replace(".css", "")).join(", ")}`,
          },
        ],
        isError: true,
      };
    }

    const contents = filesToRead.map((file) => {
      const filePath = path.join(STYLES_DIR, file);
      const content = fs.existsSync(filePath)
        ? fs.readFileSync(filePath, "utf-8")
        : `File not found: ${file}`;
      return { type: "text" as const, text: `--- app/styles/${file} ---\n${content}` };
    });

    return { content: contents };
  },
);

server.registerTool(
  "get_installation_command",
  {
    title: "Get Installation Command",
    description:
      "Get the shadcn CLI command to install a specific Lyse component (or all components).",
    inputSchema: {
      name: z
        .string()
        .optional()
        .describe(
          "Component name to install (e.g. 'button'). Omit to get the command for installing all components.",
        ),
    },
  },
  async ({ name }) => {
    const registry = readRegistry();
    const baseUrl = registry.homepage;

    if (name) {
      const item = registry.items.find((i) => i.name === name);
      if (!item) {
        return {
          content: [
            {
              type: "text" as const,
              text: `Component "${name}" not found. Use list_components to see available components.`,
            },
          ],
          isError: true,
        };
      }

      const command = `npx shadcn@latest add ${baseUrl}/r/${name}.json`;
      return {
        content: [
          {
            type: "text" as const,
            text: `Install "${name}":\n\n${command}`,
          },
        ],
      };
    }

    const componentNames = registry.items
      .filter((i) => i.type === "registry:ui")
      .map((i) => i.name);
    const commands = componentNames.map(
      (n) => `npx shadcn@latest add ${baseUrl}/r/${n}.json`,
    );

    return {
      content: [
        {
          type: "text" as const,
          text: `Install all Lyse components:\n\n${commands.join("\n")}`,
        },
      ],
    };
  },
);

server.registerTool(
  "search_components",
  {
    title: "Search Components",
    description:
      "Search Lyse components by name or keyword. Returns matching component names and their metadata.",
    inputSchema: {
      query: z.string().describe("Search query to match against component names and descriptions"),
    },
  },
  async ({ query }) => {
    const registry = readRegistry();
    const lowerQuery = query.toLowerCase();

    const matches = registry.items.filter((item) => {
      const nameMatch = item.name.toLowerCase().includes(lowerQuery);
      const descMatch = item.description?.toLowerCase().includes(lowerQuery) ?? false;
      const depMatch = item.dependencies?.some((d) =>
        d.toLowerCase().includes(lowerQuery),
      ) ?? false;
      return nameMatch || descMatch || depMatch;
    });

    if (matches.length === 0) {
      return {
        content: [
          {
            type: "text" as const,
            text: `No components found matching "${query}". Use list_components to see all available components.`,
          },
        ],
      };
    }

    const results = matches.map((item) => ({
      name: item.name,
      type: item.type,
      description: item.description ?? null,
      dependencies: item.dependencies ?? [],
    }));

    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(results, null, 2),
        },
      ],
    };
  },
);

// ---------------------------------------------------------------------------
// Resources
// ---------------------------------------------------------------------------

server.registerResource(
  "registry-manifest",
  "lyse://registry",
  {
    title: "Registry Manifest",
    description: "The complete Lyse Design System registry manifest (registry.json)",
    mimeType: "application/json",
  },
  async () => ({
    contents: [
      {
        uri: "lyse://registry",
        mimeType: "application/json",
        text: fs.readFileSync(REGISTRY_PATH, "utf-8"),
      },
    ],
  }),
);

server.registerResource(
  "component",
  new ResourceTemplate("lyse://component/{name}", { list: undefined }),
  {
    title: "Component Registry Item",
    description: "Built registry JSON for a specific Lyse component (includes source code)",
    mimeType: "application/json",
  },
  async (uri, { name }) => {
    const componentName = Array.isArray(name) ? name[0] : name;
    const filePath = path.join(PUBLIC_R_DIR, `${componentName}.json`);

    if (!fs.existsSync(filePath)) {
      throw new Error(`Component "${componentName}" not found`);
    }

    return {
      contents: [
        {
          uri: uri.href,
          mimeType: "application/json",
          text: fs.readFileSync(filePath, "utf-8"),
        },
      ],
    };
  },
);

server.registerResource(
  "design-tokens",
  new ResourceTemplate("lyse://tokens/{file}", { list: undefined }),
  {
    title: "Design Token File",
    description: "A Lyse Design System CSS token file (e.g. root-colors, semantic-colors)",
    mimeType: "text/css",
  },
  async (uri, { file }) => {
    const fileName = Array.isArray(file) ? file[0] : file;
    const cssFile = fileName.endsWith(".css") ? fileName : `${fileName}.css`;
    const filePath = path.join(STYLES_DIR, cssFile);

    if (!fs.existsSync(filePath)) {
      throw new Error(`Token file "${fileName}" not found`);
    }

    return {
      contents: [
        {
          uri: uri.href,
          mimeType: "text/css",
          text: fs.readFileSync(filePath, "utf-8"),
        },
      ],
    };
  },
);

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------

server.registerPrompt("create_component_with_lyse", {
  title: "Create a component using Lyse tokens",
  description:
    "Generate a prompt that helps create a new React component following the Lyse Design System conventions and token architecture.",
  argsSchema: {
    componentName: z.string().describe("Name of the component to create (e.g. 'alert', 'card')"),
    description: z.string().optional().describe("Brief description of the component's purpose"),
  },
}, async ({ componentName, description }) => {
  const registry = readRegistry();
  const existingNames = registry.items.map((i) => i.name).join(", ");

  return {
    messages: [
      {
        role: "user" as const,
        content: {
          type: "text" as const,
          text: `Create a new Lyse Design System component called "${componentName}"${description ? ` — ${description}` : ""}.

Follow these Lyse conventions:
- Dual-file pattern: \`${componentName}.tsx\` (structure + CVA variants) + \`${componentName}.css\` (theming via tokens)
- Use CVA for variant definitions — never inline conditionals
- Use cn() from @/lib/utils for class composition
- Add data-slot="${componentName}" on root element
- Export both the component and its variants
- Extend native HTML attributes via React.ComponentProps<"element">
- Use Lyse CSS variables (Layer 2 semantic tokens) in the CSS file, never raw hex/rem values
- Spacing via layout tokens: var(--layout-padding-*), var(--layout-gap-*), var(--layout-radius-*)
- Typography via composite classes: text-content-{caption|note|body}, text-heading-{small|medium|large}

Existing components in the registry: ${existingNames}

Place the files in: registry/new-york/ui/${componentName}/`,
        },
      },
    ],
  };
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error("Fatal error starting MCP server:", error);
  process.exit(1);
});
