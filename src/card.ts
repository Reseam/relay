import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import { SECTIONS, summary, type Change, type ReleaseNotes } from "./notes";

export type ReleaseCard = { product: string; version: string; published: string; prerelease: boolean; notes: ReleaseNotes };
export type CardPage = { png: Uint8Array; alt: string };

type Node = { type: string; props: Record<string, unknown> };
type Style = Record<string, unknown>;
type Role = "prose" | "title" | "change";
// The section a change belongs to, whose title a page repeats when it continues the section's changes.
type Section = { label: string; title: (label: string, continued: boolean) => Node };
type Block = { node: Node; alt: string; height: number; role: Role; section?: Section };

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
  // Satori draws a character Inter lacks, such as ⋯, from the next font that has it instead of as a box.
  fonts.push({ name: "DejaVu Sans", weight: 400, style: "normal", data: await asset("fonts/dejavu_sans.ttf").arrayBuffer() });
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

const BOLD = /\*\*([^*]+)\*\*/;
const BOLD_LINE = /^\*\*([^*]+)\*\*$/;
const ITEM = /^[-*+]\s+(.+)$/;

// The release's own words are Markdown, as reseam.app renders them: paragraphs, **bold** and - lists.
const inline = (value: string) =>
  value.split(BOLD).map((part, i) => (i % 2 ? span({ fontWeight: 600 }, part) : part)).filter(Boolean);
const plain = (value: string) => value.replaceAll("**", "");

const prose = (value: string) => text({ ...TYPE.article, color: COLOR.onSurface }, ...inline(value));

const proseTitle = (label: string, continued: boolean) =>
  text({ ...TYPE.article, fontWeight: 600, color: COLOR.onSurface }, continued ? `${label} (continued)` : label);

const sectionTitle = (label: string, continued: boolean) =>
  text({ ...TYPE.titleMedium, color: COLOR.onSurface }, continued ? `${label} (continued)` : label);

const bullet = (color: string, ...children: unknown[]) =>
  box({ paddingLeft: SPACE.indent, position: "relative" },
    box({ position: "absolute", left: 0.4 * REM, top: (TYPE.article.fontSize * TYPE.article.lineHeight) / 2 - 4, width: 8, height: 8, borderRadius: 4, background: COLOR.outline }),
    text({ ...TYPE.article, color, flex: 1 }, ...children));

const change = ({ app, text: value }: Change) =>
  bullet(COLOR.onSurfaceVariant, ...(app ? [span({ fontWeight: 600, color: COLOR.onSurface }, `${app}: `)] : []), value);

const spaceBefore = (block: Block, previous: Block | undefined) =>
  !previous ? 0 : block.role !== "change" ? SPACE.block : previous.role === "change" ? SPACE.listItem : SPACE.list;

type Part = { role: Role; text: string; section?: Section };

// Lines run together into one paragraph until a blank line, a list or a bold line, as in Markdown.
function parts(markdown: string) {
  const result: Part[] = [];
  let section: Section | undefined;
  let open = false;
  for (const line of markdown.split("\n").map((line) => line.trim())) {
    const title = BOLD_LINE.exec(line)?.[1];
    const item = ITEM.exec(line)?.[1];
    if (title) {
      section = { label: title, title: proseTitle };
      result.push({ role: "title", text: title, section });
    } else if (item) result.push({ role: "change", text: item, section });
    else if (line && open) result.at(-1)!.text += ` ${line}`;
    else if (line) {
      section = undefined;
      result.push({ role: "prose", text: line });
    }
    open = Boolean(line) && !title && !item;
  }
  return result;
}

async function blocksOf(notes: ReleaseNotes) {
  const block = async (node: Node, alt: string, role: Role, section?: Section): Promise<Block> =>
    ({ node, alt, role, section, height: await measure(node) });
  const nodes = { prose, title: (value: string) => proseTitle(value, false), change: (value: string) => bullet(COLOR.onSurface, ...inline(value)) };
  return Promise.all([
    ...parts(summary(notes)).map(({ role, text: value, section }) => block(nodes[role](value), plain(value), role, section)),
    ...notes.sections.flatMap(({ kind, changes }) => {
      const section = { label: SECTIONS[kind], title: sectionTitle };
      return [
        block(sectionTitle(section.label, false), section.label, "title", section),
        ...changes.map((item) => block(change(item), `${item.app ? `${item.app}: ` : ""}${item.text}`, "change", section)),
      ];
    }),
  ]);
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
      const { role, section } = run[0]!;
      if (role === "change" && section) {
        const node = section.title(section.label, true);
        pages.at(-1)!.push({ node, alt: `${section.label} (continued)`, role: "title", section, height: await measure(node) });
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
