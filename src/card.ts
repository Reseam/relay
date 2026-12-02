import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import { SECTIONS, summary, type ChangeKind, type Change, type ReleaseNotes } from "./notes";

export type ReleaseCard = { product: string; version: string; published: string; prerelease: boolean; notes: ReleaseNotes };
export type CardPage = { png: Uint8Array; alt: string };

type Node = { type: string; props: Record<string, unknown> };
type Style = Record<string, unknown>;
type Block = { node: Node; alt: string; height: number; role: "prose" | "title" | "change"; kind?: ChangeKind };

// reseam.app's design tokens (website/src/app.css) at twice their size, so a card reads like the release's page.
const REM = 32;
const COLOR = {
  surface: "#0a0a0a",
  onSurface: "#eeeeee",
  onSurfaceVariant: "#a1a1a1",
  outline: "#919191",
  outlineVariant: "#393939",
  warning: "#f6af00",
  warningContainer: "#5f4100",
};
const TYPE = {
  displayMedium: { fontSize: 2.8125 * REM, lineHeight: 1.1556, letterSpacing: -0.07 * REM, fontWeight: 600 },
  titleMedium: { fontSize: REM, lineHeight: 1.5, fontWeight: 600 },
  bodyMedium: { fontSize: 0.875 * REM, lineHeight: 1.4286, fontWeight: 400 },
  labelMedium: { fontSize: 0.75 * REM, lineHeight: 1.3333, fontWeight: 500 },
  article: { fontSize: 1.05 * REM, lineHeight: 1.625, fontWeight: 400 },
};
const SPACE = { listItem: 0.375 * REM, list: 0.5 * REM, title: REM, block: 1.5 * REM, indent: 1.25 * REM };
const WIDTH = 1080;
const HEIGHT = 1350;
const PADDING = 72;
const LOGO = 56;

const asset = (path: string) => Bun.file(new URL(`../assets/${path}`, import.meta.url));

const WEIGHTS = [[400, "regular"], [500, "medium"], [600, "semibold"]] as const;

async function loadResources() {
  const fonts = await Promise.all(WEIGHTS.map(async ([weight, name]) => ({
    name: "Inter",
    weight,
    style: "normal" as const,
    data: await asset(`fonts/inter_${name}.ttf`).arrayBuffer(),
  })));
  const logo = `data:image/svg+xml;base64,${Buffer.from(await asset("logo.svg").arrayBuffer()).toString("base64")}`;
  return { fonts, logo };
}

let resources: ReturnType<typeof loadResources> | undefined;
const load = () => (resources ??= loadResources());

const box = (style: Style, ...children: unknown[]): Node => ({
  type: "div",
  props: { style: { display: "flex", boxSizing: "border-box", ...style }, children },
});
const text = (style: Style, ...children: unknown[]): Node => ({ type: "div", props: { style: { display: "block", ...style }, children } });
const span = (style: Style, children: string): Node => ({ type: "span", props: { style, children } });

// Satori sizes the height to the content when given only a width.
async function measure(node: Node) {
  const svg = await satori(node, { width: WIDTH - 2 * PADDING, fonts: (await load()).fonts });
  return Number(/height="([\d.]+)"/.exec(svg)![1]);
}

const name = (card: ReleaseCard) => `${card.product} ${card.version}`;
// A non-breaking hyphen keeps "1.7.0-dev.2" on one line.
const title = (card: ReleaseCard) => name(card).replaceAll("-", "\u2011");
const date = (card: ReleaseCard) =>
  new Date(card.published).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

const topBar = (logo: string, page: number, pages: number) =>
  box({ alignItems: "center", justifyContent: "space-between" },
    { type: "img", props: { src: logo, width: LOGO, height: LOGO } },
    text({ ...TYPE.bodyMedium, color: COLOR.onSurfaceVariant }, pages > 1 ? `${page} / ${pages}` : ""));

// The site's warning Badge, above the title where the update page puts a news badge.
const prereleaseBadge = () =>
  box({},
    box({ ...TYPE.labelMedium, alignItems: "center", height: 1.25 * REM, paddingLeft: 0.5 * REM, paddingRight: 0.5 * REM, borderRadius: 999, background: COLOR.warningContainer, color: COLOR.warning }, "Pre-release"));

// Page one shows the title as the update page does. Later pages repeat it small so each image stands alone.
const heading = (card: ReleaseCard, first: boolean) =>
  box({ flexDirection: "column", gap: SPACE.title, paddingBottom: SPACE.block, borderBottom: `1px solid ${COLOR.outlineVariant}` },
    ...(first
      ? [
          ...(card.prerelease ? [prereleaseBadge()] : []),
          text({ ...TYPE.displayMedium, color: COLOR.onSurface }, title(card)),
          text({ ...TYPE.bodyMedium, color: COLOR.onSurfaceVariant }, date(card)),
        ]
      : [text({ ...TYPE.titleMedium, color: COLOR.onSurfaceVariant }, title(card))]));

const prose = (value: string) => text({ ...TYPE.article, color: COLOR.onSurface, whiteSpace: "pre-wrap" }, value);

const sectionTitle = (kind: ChangeKind, continued: boolean) =>
  text({ ...TYPE.titleMedium, color: COLOR.onSurface }, continued ? `${SECTIONS[kind]} (continued)` : SECTIONS[kind]);

const change = ({ app, text: value }: Change) =>
  box({ paddingLeft: SPACE.indent, position: "relative" },
    box({ position: "absolute", left: 0.4 * REM, top: (TYPE.article.fontSize * TYPE.article.lineHeight) / 2 - 4, width: 8, height: 8, borderRadius: 4, background: COLOR.outline }),
    text({ ...TYPE.article, color: COLOR.onSurfaceVariant, flex: 1 },
      ...(app ? [span({ fontWeight: 600, color: COLOR.onSurface }, `${app}: `)] : []),
      value));

const spaceBefore = (block: Block, previous: Block | undefined) =>
  !previous ? 0 : block.role !== "change" ? SPACE.block : previous.role === "title" ? SPACE.list : SPACE.listItem;

async function blocksOf(notes: ReleaseNotes) {
  const block = async (node: Node, alt: string, role: Block["role"], kind?: ChangeKind): Promise<Block> =>
    ({ node, alt, role, kind, height: await measure(node) });
  const intro = summary(notes);
  return [
    ...(intro ? [await block(prose(intro), intro, "prose")] : []),
    ...(await Promise.all(notes.sections.flatMap(({ kind, changes }) => [
      block(sectionTitle(kind, false), SECTIONS[kind], "title", kind),
      ...changes.map((item) => block(change(item), `${item.app ? `${item.app}: ` : ""}${item.text}`, "change", kind)),
    ]))),
  ];
}

/**
 * Fills pages with the notes by measured height. A section title never ends a page, and a page that continues
 * a section repeats its title.
 */
async function paginate(card: ReleaseCard, logo: string) {
  const blocks = await blocksOf(card.notes);
  const room = async (first: boolean) =>
    HEIGHT - 2 * PADDING - 2 * SPACE.block - (await measure(topBar(logo, 1, 2))) - (await measure(heading(card, first)));
  const pages: Block[][] = [[]];
  let used = 0;
  let limit = await room(true);
  for (let i = 0; i < blocks.length; i++) {
    const run = blocks[i]!.role === "title" && i + 1 < blocks.length ? [blocks[i]!, blocks[++i]!] : [blocks[i]!];
    const need = run.reduce((sum, block, j) => sum + spaceBefore(block, j === 0 ? pages.at(-1)!.at(-1) : run[j - 1]) + block.height, 0);
    if (used + need > limit && pages.at(-1)!.length > 0) {
      pages.push([]);
      used = 0;
      limit = await room(false);
      const { role, kind } = run[0]!;
      if (role === "change") {
        const node = sectionTitle(kind!, true);
        pages.at(-1)!.push({ node, alt: `${SECTIONS[kind!]} (continued)`, role: "title", kind, height: await measure(node) });
        used += pages.at(-1)![0]!.height;
      }
    }
    for (const block of run) {
      used += spaceBefore(block, pages.at(-1)!.at(-1)) + block.height;
      pages.at(-1)!.push(block);
    }
  }
  return pages;
}

/** The release's notes as 4:5 images in reseam.app's style, with each image's text as its alt text. */
export async function renderCard(card: ReleaseCard): Promise<CardPage[]> {
  const { logo } = await load();
  const pages = await paginate(card, logo);
  return Promise.all(pages.map(async (blocks, index) => {
    const first = index === 0;
    const page = box({ width: WIDTH, height: HEIGHT, padding: PADDING, flexDirection: "column", gap: SPACE.block, background: COLOR.surface, fontFamily: "Inter" },
      topBar(logo, index + 1, pages.length),
      heading(card, first),
      box({ flexDirection: "column" }, ...blocks.map((block, j) => box({ marginTop: spaceBefore(block, blocks[j - 1]), flexDirection: "column" }, block.node))));
    const header = first ? [name(card), card.prerelease ? `Pre-release, ${date(card)}` : date(card)] : [];
    return {
      png: new Resvg(await satori(page, { width: WIDTH, height: HEIGHT, fonts: (await load()).fonts })).render().asPng(),
      alt: [...header, ...blocks.map((block) => block.alt)].join("\n"),
    };
  }));
}
