import { build } from "vite";
import { fileURLToPath } from "node:url";
const result = await build({
  configFile:false,
  logLevel:"silent",
  build:{
    write:false,
    lib:{
      entry:fileURLToPath(new URL("./yandex-preview-fixture.mjs",import.meta.url)),
      formats:["es"],
    },
  },
});
const [entry]=Array.isArray(result)?result:[result];
if(entry.output.length!==1 || entry.output[0].type!=="chunk") throw Error("Expected one local mock entry");
process.stdout.write(entry.output[0].code);
