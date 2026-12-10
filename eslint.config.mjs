// @ts-check
import eslint from "@eslint/js";
import { defineConfig } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
  {
    ignores: ["dist/*", "coverage/*", "docs/*", "tests/fixtures/*", "theme/*"],
  },
  {
    files: ["src/**/*.ts", "tests/**/*.ts", "bench/**/*.ts"],
    languageOptions: {
      parserOptions: {
        project: "./tsconfig.json",
        tsconfigRootDir: import.meta.dirname,
      },
    },
    extends: [
      eslint.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
      {
        rules: {
          "@typescript-eslint/array-type": "off",
          "@typescript-eslint/prefer-function-type": "off",
          "@typescript-eslint/require-await": "off",
          "@typescript-eslint/no-empty-object-type": "off",
          "@typescript-eslint/no-unused-vars": [
            "error",
            {
              argsIgnorePattern: "^_",
              caughtErrorsIgnorePattern: "^_",
              destructuredArrayIgnorePattern: "^_",
              varsIgnorePattern: "^_",
            },
          ],
          "@typescript-eslint/restrict-template-expressions": [
            "error",
            { allowNumber: true },
          ],
        },
      },
    ],
  },
);
