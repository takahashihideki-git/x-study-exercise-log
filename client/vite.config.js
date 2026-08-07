import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  /* SECRET_PATH はビルド時ではなく実行時に決まるので、asset も api も
     ページからの相対パスで解決させる。サーバー側で /{SECRET} → /{SECRET}/ に
     リダイレクトしているので、相対パスは常に /{SECRET}/ 配下を指す。 */
  base: "./",
  server: {
    proxy: {
      "/api": {
        target: "http://localhost:3000",
        changeOrigin: true,
        /* ローカル開発では SECRET_PATH 配下にプロキシする */
        rewrite: (p) => `/${process.env.SECRET_PATH ?? ""}${p}`,
      },
    },
  },
});
