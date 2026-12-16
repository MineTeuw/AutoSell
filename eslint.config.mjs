import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      // This app intentionally performs effect-driven work that this new compiler rule flags:
      // restoring tracked orders from localStorage after hydration, debounced IGN/address lookups,
      // polling timers and synchronising the wizard with live status refreshes. These effects
      // subscribe to external systems (storage, network, timers) or gate on a user action, so the
      // rule's "derive during render" alternative does not apply.
      "react-hooks/set-state-in-effect": "off",
    },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
]);

export default eslintConfig;
