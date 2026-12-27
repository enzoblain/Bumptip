import { defineConfig } from "vite";
import "./require-own-core.ts";
import { friendbotUrl, NETWORK } from "bumptip/core/deployments.ts";
import { NPM_REGISTRY } from "bumptip/core/registry.ts";

// The page handles files and registry answers nobody vouches for, and
// sometimes a throwaway key: it may only talk to these servers. Left out of the
// dev server, which needs inline styles.
const SERVERS = [NPM_REGISTRY.url, friendbotUrl(""), NETWORK.rpcUrl].map((url) => new URL(url).origin);
const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  `connect-src ${SERVERS.join(" ")}`,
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
