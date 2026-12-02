export type ChangeKind = "feat" | "fix" | "perf";
export type Media = { name: string; url: string; kind: "image" | "animation" | "video" };
export type Change = { app?: string; text: string };
export type NoteSection = { kind: ChangeKind; changes: Change[] };
export type ReleaseNotes = { prose: string; sections: NoteSection[]; engine?: string };

export const SECTIONS: Record<ChangeKind, string> = { feat: "New", fix: "Fixed", perf: "Faster" };
const CONVENTIONAL = /^\s*[-*+]\s+(\w+)(?:\(([^)]+)\))?!?:\s+(.+)$/;
const MEDIA = /^\s*!\[([^\]]*)\]\((https:\/\/[^\s()]+)\)\s*$/;
const MEDIA_KINDS: Record<string, Media["kind"]> = { gif: "animation", mp4: "video", webm: "video" };
const ENGINE = /^\s*[-*+]\s+build:\s+require engine\s+(\S+)/m;
const APP_NAMES: Record<string, string> = {
  youtube: "YouTube",
  "youtube-music": "YouTube Music",
  tiktok: "TikTok",
  gmscore: "GmsCore",
};

function scopeName(scope: string) {
  return APP_NAMES[scope] ?? scope.split(/[-_]/).map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}

/** The images and videos a release shows: `reseam release` lists each as a Markdown image on a line of its own. */
export function withoutMedia(text: string) {
  return text.split("\n").filter((line) => !MEDIA.test(line)).join("\n").trim();
}

export function releaseMedia(description: string): Media[] {
  return description.split("\n").flatMap((line) => {
    const [, name, url] = MEDIA.exec(line) ?? [];
    return url ? [{ name: name!, url, kind: MEDIA_KINDS[url.split(".").pop()!.toLowerCase()] ?? "image" }] : [];
  });
}

/**
 * Release notes as reseam.app and Reseam Manager show them: `- type(scope): text` commit lines become New, Fixed
 * and Faster, by app, and internal commits and media are left out. Other lines stay as written.
 */
export function parseNotes(description: string): ReleaseNotes {
  const sections = new Map<ChangeKind, Change[]>();
  const prose: string[] = [];
  for (const line of description.split("\n")) {
    if (MEDIA.test(line)) continue;
    const match = CONVENTIONAL.exec(line);
    if (!match) {
      prose.push(line);
      continue;
    }
    const [, type, scope, text] = match;
    const kind = type!.toLowerCase();
    if (!(kind in SECTIONS)) continue;
    const change = { app: scope && scopeName(scope), text: text!.charAt(0).toUpperCase() + text!.slice(1) };
    sections.set(kind as ChangeKind, [...(sections.get(kind as ChangeKind) ?? []), change]);
  }
  return {
    prose: prose.join("\n").trim(),
    sections: (Object.keys(SECTIONS) as ChangeKind[]).filter((kind) => sections.has(kind)).map((kind) => ({ kind, changes: sections.get(kind)! })),
    engine: ENGINE.exec(description)?.[1],
  };
}

/** What a release with nothing to note says instead. */
export function summary(notes: ReleaseNotes) {
  if (notes.prose || notes.sections.length > 0) return notes.prose;
  return `Maintenance release with no changes to note${notes.engine ? `. Runs on engine ${notes.engine}` : ""}.`;
}

export function notesMarkdown(notes: ReleaseNotes) {
  return [
    summary(notes),
    ...notes.sections.map(({ kind, changes }) =>
      [`**${SECTIONS[kind]}**`, ...changes.map(({ app, text }) => `- ${app ? `**${app}:** ${text}` : text}`)].join("\n"),
    ),
  ].filter(Boolean).join("\n\n");
}
