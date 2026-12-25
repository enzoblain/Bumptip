import { defineConfig } from "vite";
import deployments from "../contracts/deployments.json" with { type: "json" };

// The page handles files and registry answers nobody vouches for, and
// sometimes a throwaway key: it may only talk to these servers. Left out of the
// dev server, which needs inline styles.
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  `connect-src https://registry.npmjs.org https://friendbot.stellar.org ${deployments.network.rpcUrl}`,
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

export default defineConfig({
  // Relative, so that the build works from any sub-path of a static host.
  base: "./",
  build: { target: "es2022" },
  plugins: [
    {
      name: "content-security-policy",
      apply: "build",
      transformIndexHtml: () => [
        {
          tag: "meta",
          attrs: { "http-equiv": "Content-Security-Policy", content: CONTENT_SECURITY_POLICY },
          injectTo: "head-prepend",
        },
      ],
    },
  ],
});
