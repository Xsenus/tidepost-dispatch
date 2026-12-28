// Invoked by pack_yandex.py in an isolated stage. No downloads or live provider requests.
import { build } from "vite";
import { basename, resolve } from "node:path";

const stage=process.argv[2];
if (process.argv.length!==3 || !/^tidepost-yandex-[a-z0-9_-]+$/i.test(basename(stage))) {
  throw Error("Expected private temporary output directory");
}
const previous='<script type="module" src="/src/ui.ts"></script>';
const next='<script type="module" src="/src/yandex-host.ts"></script>';
await build({
  plugins:[{
    name:"tidepost-yandex-archive",
    transformIndexHtml:{
      order:"pre",
      handler(html) {
        if(html.split(previous).length!==2 || html.split("</head>").length!==2) {
          throw Error("Expected exactly one standalone entry and one head");
        }
        return html.replace(previous,next)
            .replace("</head>",'    <script id="yandex-platform-sdk" async src="/sdk.js"></script>\n  </head>');
      },
    },
  }],
  build:{outDir:resolve(stage,"site"),emptyOutDir:false,sourcemap:false},
});
