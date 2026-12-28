import { pathToFileURL } from "node:url";
import { beacons } from "../src/beacons.ts";

// Authored independently of the solver. A dash is an empty order.
export const plays = [
  ["H-D"],
  ["-HD-"],
  ["CH-D"],
  ["RK-D-"],
  ["H-Y-", "-H-X"],
  ["HK--D-", "K--H-X"],
  ["HKD-", "-GKD"],
  ["-HK--Z", "HLK--W"],
  ["H-S----", "----U-D"],
  ["----L-PX", "KH------"],
  ["HK-D-----", "-----KH-Y"],
  ["H-L-J-----", "------KL-Y"],
  ["HKD-", "-HKD", "H--K"],
  ["HK-L--", "H-K-L-", "-K-H-X"],
  ["H-G-----", "----KD--", "-----K-Y"],
  ["HKL---------", "----MNP-----", "--------NM-Y"],
  ["L-H----", "----RKD", "R-H----"],
  ["HL---DN", "----DKZ", "R-N----"],
  ["--GH-LD-N", "GH-R-----", "-----HG-X"],
  ["LHK-------", "-----H-L-Y", "GLYW------"],
  ["ULK-----", "----HG-U", "-----HRZ"],
  ["-----JIHUX", "-----H-G-Z", "UHK-------"],
  ["------RLYN", "NYLRK-----", "-------RDN"],
  ["LRH-KG------", "-------KHR-L", "-------HYZLX"],
  ["HK-D--", "K--H-X", "NHGK-Y"],
  ["UHK-W----", "VK--H-U-X", "------KVY"],
  ["LH-KM-D-", "MK--HL-X", "YDM---K-"],
  ["YL-HKW------", "-------KHLY-", "-------VMKHL"],
  ["------GMKH-U", "------KH-LX-", "UHK-D-------"],
  ["LHK--RT----", "RK----H--LX", "L-HG--T----"],
  ["--------HKNY", "YGN-KHL-----", "-LHK-NG--D--"],
  ["LHKWD-------", "------WKHL-X", "------VM-WKH"],
  ["HKD--", "H-KV-", "H--KQ"],
  ["UHK--W", "K---H-", "U-HLY-"],
  ["HKWT-Y-", "WKHU-X-", "T-WKHUZ"],
  ["U-HK-WD", "HK-WZ-D", "W-K---H"],
  ["HKRL-D", "H-KU-D", "UK-H-X"],
  ["W-KH-L--Y", "HK-W---D-", "H----K-UD"],
  ["HKL-D-", "H-KU-D", "H--K-D"],
  ["HKLUW-D-", "H-KLUD--", "--H-KL-D"],
].map(rows => Object.fromEntries(rows.map((row, i) =>
  ["ABC"[i], [...row].map(port => port === "-" ? "" : port)]
)));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(beacons.map(({ id, horizon }, i) =>
    ({ id, plan: plays[i], arrival: horizon })
  )));
