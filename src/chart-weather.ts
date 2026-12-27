// Static scenery outlives the fleet. Prepare each effect at most once per
// chart. All handles still participate in the same pause / visibility stop.
const climate: Record<string, Keyframe[]> = {
  terns: [
    { transform: "translate(-8px,2px)" }, { transform: "translate(-4px,-2px)" },
    { transform: "translate(0,0)" },
  ],
  silk: [
    { transform: "translateX(0)", opacity: 1 },
    { transform: "translate(-6px,3px) skewX(5deg)", opacity: .74 },
    { transform: "translateX(0)", opacity: 1 },
  ],
  embers: [
    { transform: "translate(2px,3px)", opacity: .58 },
    { transform: "translate(1px,1px)", opacity: .93 },
    { transform: "translate(0,0)", opacity: 1 },
  ],
  plankton: [
    { transform: "translateY(0)", opacity: 1 }, { transform: "translateY(3px)", opacity: .54 },
    { transform: "translateY(0)", opacity: 1 },
  ],
};

type Effect = [selector: string, frames: Keyframe[], minDuration?: number];

const water: Effect[] = [
  ["[data-ripples]", [
    { transform: "translateX(-3px)", opacity: .59 },
    { transform: "translateX(3px)", opacity: .95 },
    { transform: "translateX(0)", opacity: .59 },
  ], 0],
  ["[data-foam]", [
    { opacity: .48, transform: "translateY(0)" },
    { opacity: .92, transform: "translateY(2px)" },
    { opacity: .48, transform: "translateY(0)" },
  ], 0],
  ["[data-squall]", [{ transform: "translate(6px,-12px)" }, { transform: "translate(0,0)" }]],
  ["[data-breakers]", [
    { transform: "translate(0,0)" }, { transform: "translate(-4px,-1px)", opacity: .76 },
    { transform: "translate(0,0)" },
  ]],
  ["[data-surf]", [
    { transform: "translate(0,0)" }, { transform: "translate(-3px,-4px)" }, { transform: "translate(0,0)" },
  ], 0],
  ["[data-buoys]", [
    { transform: "translateY(0)" }, { transform: "translateY(-2px)" }, { transform: "translateY(0)" },
  ]],
  ["[data-rays]", [
    { transform: "skewX(0)" }, { transform: "skewX(4deg)", opacity: .67 }, { transform: "skewX(0)" },
  ]],
  ["[data-rollers]", [
    { transform: "translateY(0)", opacity: .69 }, { transform: "translateY(-2px)", opacity: .32 },
    { transform: "translateY(0)", opacity: .69 },
  ]],
  ["[data-smoke]", [
    { transform: "translate(0,0)", opacity: .82 }, { transform: "translate(-3px,-3px)", opacity: .39 },
    { transform: "translate(0,0)", opacity: .82 },
  ]],
  ["[data-ensign]", [
    { transform: "skewY(0)", transformOrigin: "-7px -29px" },
    { transform: "skewY(10deg)", transformOrigin: "-7px -29px" },
    { transform: "skewY(-8deg)", transformOrigin: "-7px -29px" },
    { transform: "skewY(0)", transformOrigin: "-7px -29px" },
  ]],
  ["[data-spill]", [
    { transform: "translateY(0)" }, { transform: "translateY(1.8px)", opacity: .53 },
    { transform: "translateY(0)" },
  ]],
  ["[data-bell]", [
    { transform: "rotate(0)", transformOrigin: "0 -18px" },
    { transform: "rotate(-17deg)", transformOrigin: "0 -18px" },
    { transform: "rotate(12deg)", transformOrigin: "0 -18px" },
    { transform: "rotate(0)", transformOrigin: "0 -18px" },
  ]],
  ["[data-glint]", [
    { transform: "translateX(0)" }, { transform: "translateX(3px)", opacity: .54 },
    { transform: "translateX(0)" },
  ]],
  ["[data-clouds]", [{ transform: "translateX(-5px)" }, { transform: "translateX(0)" }], 1000],
  ["[data-swirl]", [
    { transform: "scale(.88)", opacity: .7 }, { transform: "scale(1.04)", opacity: .92 },
    { transform: "scale(1)", opacity: .7 },
  ], 0],
  ["[data-gulls]", [
    { transform: "translate(0,0)" }, { transform: "translate(-5px,2px)" }, { transform: "translate(0,0)" },
  ]],
  ["[data-rotor]", [{ transform: "rotate(0)" }, { transform: "rotate(90deg)" }]],
  ["[data-beacon]", [{ opacity: .13 }, { opacity: .8 }, { opacity: .13 }]],
];

interface Layer {
  target: Element;
  frames: Keyframe[];
  min: number;
  duration?: number;
  handle?: Animation;
}

export function shoreEffects(svg: SVGSVGElement) {
  const layers: Layer[] = [];
  for (const [selector, frames, min = 300] of water)
    for (const target of svg.querySelectorAll(selector)) layers.push({ target, frames, min });
  const target = svg.querySelector("[data-climate]");
  if (target) layers.push({ target, frames: climate[target.getAttribute("data-climate")!], min: 300 });
  const animal = svg.querySelector("[data-fauna]");
  if (animal) {
    const name = animal.getAttribute("data-fauna")!;
    const leap = ["dolphin", "orca", "salmon"].includes(name);
    const swim = name === "manta" || name === "turtle";
    const idle = "translate(0,0) rotate(0deg)";
    const arc = leap ? [idle, "translate(-3px,2px) rotate(-7deg)", "translate(-2px,-4px) rotate(-10deg)",
      "translate(0,-6px) rotate(0deg)", "translate(3px,-4px) rotate(9deg)",
      "translate(4px,2px) rotate(12deg)", idle] : [idle, swim ? "translate(4px,-2px)" : "translateY(-1.5px)", idle];
    const detail = name === "whale" ? [
      { transform: "scaleY(1)" }, { transform: "scaleY(.15)", opacity: .15 },
      { transform: "scaleY(.84)" }, { transform: "scaleY(1)" },
    ].map(k => ({ ...k, transformOrigin: "5px -5px" })) : leap ? [
      { opacity: 1 }, { opacity: .28 }, { opacity: 1, transform: "scaleY(1.45)" }, { opacity: 1 },
    ] : [{ transform: "none" }, { transform: swim ? "scaleY(.64)" : "skewX(16deg)" }, { transform: "none" }];
    layers.push({ target: animal.querySelector("[data-drift]")!, frames: arc.map(transform => ({ transform })), min: 300 },
      { target: animal.querySelector("[data-fluke]")!, frames: detail, min: 300 });
  }
  return (duration: number, active: Animation[]) => {
    for (const layer of layers) {
      if (duration < layer.min) continue;
      if (!layer.handle) {
        layer.handle = layer.target.animate(layer.frames, { duration, easing: "ease-in-out" });
      } else {
        if (duration !== layer.duration) layer.handle.effect?.updateTiming({ duration });
        layer.handle.play();
      }
      layer.duration = duration;
      active.push(layer.handle);
    }
  };
}
