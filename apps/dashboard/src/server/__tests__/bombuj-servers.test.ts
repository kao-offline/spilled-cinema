import { expect, it } from "vitest";
import { parseBombujServerRows } from "../bombuj";

it("keeps every server with its own link and language, also when its name holds a tag", () => {
  const row = (link: string, name: string) => `<li link="${link}" class="selectedis"><a href="#">\n\t ${name}\t </a></li>`;
  const heading = (name: string) =>
    `<div class="dropdownlink">\n<img src="//b/flag.svg" class="cflag"> ${name} <i class="fa"></i>\n</div>`;
  const html = [
    heading("CZ dabing"),
    row("//b/voe2", "voe2.sx"),
    row("//b/voe", 'voe.sx - <span style="color:gold;">VIP</span>'),
    row("//b/byse", "byse.sx"),
    heading("EN dab/tit"),
    row("//b/videasy", 'videasy <span style="color:red;">(New)</span>'),
    row("//b/primewire", "primewire"),
  ].join("\n");
  expect(parseBombujServerRows(html)).toEqual([
    { link: "//b/voe2", label: "voe2.sx", language: "CZ dabing" },
    { link: "//b/voe", label: "voe.sx", language: "CZ dabing" },
    { link: "//b/byse", label: "byse.sx", language: "CZ dabing" },
    { link: "//b/videasy", label: "videasy", language: "EN dab/tit" },
    { link: "//b/primewire", label: "primewire", language: "EN dab/tit" },
  ]);
});
