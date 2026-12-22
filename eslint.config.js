import js from "@eslint/js";
import hooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["index.html", "data", "node_modules", "test-results"] },
  js.configs.recommended,
  tseslint.configs.strict,
  hooks.configs.flat.recommended,
  {
    files: ["tests/browser.mjs"],
    languageOptions: { globals: Object.fromEntries(["URL", "process", "console", "setTimeout", "document", "getComputedStyle", "innerWidth", "innerHeight", "performance", "requestAnimationFrame"].map((name) => [name, "readonly"])) },
  },
  { rules: { "@typescript-eslint/no-non-null-assertion": "off", "@typescript-eslint/no-unused-vars": ["error", { ignoreRestSiblings: true }] } },
);
