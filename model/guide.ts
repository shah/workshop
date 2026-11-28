/**
 * A profile guide: the one document that explains a profile.d file.
 * The seven sections are required by the type, so a guide that lacks one
 * does not compile. `renderGuide` turns it into `docs/profiles/<id>.md`.
 */
import { h, p, renderBlocks, type Doc } from "./doc.ts";

export const shippedProfiles = [
  "10-omarchy",
  "20-debian-bat",
  "20-debian-fd",
  "20-fedora",
  "30-macos",
  "30-windows",
  "30-wsl",
  "age",
  "efss",
  "ollama",
  "omarchy-workstation",
  "osquery",
  "service",
  "share",
  "vscode",
] as const;

export type ProfileId = (typeof shippedProfiles)[number];

export interface GuideSections {
  readonly whatItIs: Doc;
  readonly whenItApplies: Doc;
  readonly howItWorks: Doc;
  readonly install: Doc;
  readonly useIt: Doc;
  readonly turnItOff: Doc;
  readonly troubleshooting: Doc;
}

export interface Guide {
  readonly id: ProfileId;
  readonly title: string;
  readonly sections: GuideSections;
}

/** Section headings, in the order they are written. Adding one is a type error until every guide has it. */
export const sectionHeadings: Readonly<Record<keyof GuideSections, string>> = {
  whatItIs: "What it is",
  whenItApplies: "When it applies",
  howItWorks: "How it works",
  install: "Install",
  useIt: "Use it",
  turnItOff: "Turn it off",
  troubleshooting: "Troubleshooting",
};

const order = [
  "whatItIs",
  "whenItApplies",
  "howItWorks",
  "install",
  "useIt",
  "turnItOff",
  "troubleshooting",
] as const satisfies readonly (keyof GuideSections)[];

export function guideDoc(guide: Guide): Doc {
  return [
    h(1, guide.title),
    p(
      `Guide for \`src/profile.d/${guide.id}.ts\`. Read it from your terminal with \`workshop profile catalog ${guide.id} --docs\`.`,
    ),
    ...order.flatMap((key) => [
      h(2, sectionHeadings[key]),
      ...guide.sections[key],
    ]),
  ];
}

export function renderGuide(guide: Guide): string {
  return renderBlocks(guideDoc(guide));
}
