// SPDX-License-Identifier: AGPL-3.0-only

// A team's id is its program and its number, as FIRST's sites write them: "frc1648", "ftc12345".
// FRC and FTC number their teams separately, so FRC 254 and FTC 254 are two teams. Every app keys
// a team's data by this id. On the platform's domain a team's addresses end with its number for an
// FRC team (orders-1648.<platform>) and "ftc" and its number for an FTC team
// (orders-ftc12345.<platform>); its home is the number alone (1648.<platform>).

/** The FIRST programs a team can be in. */
export const PROGRAMS = ["frc", "ftc"] as const;
export type Program = (typeof PROGRAMS)[number];

/** How pages name each program. */
export const programNames: Record<Program, string> = { frc: "FRC", ftc: "FTC" };

export function isProgram(value: unknown): value is Program {
  return value === "frc" || value === "ftc";
}

/** The team's id: "frc1648", "ftc12345". */
export function teamIdFor(program: Program, teamNumber: number): string {
  return `${program}${teamNumber}`;
}

/** A team id's program and number, or null for anything else. */
export function parseTeamId(teamId: string): { program: Program; number: number } | null {
  const match = teamId.match(/^(frc|ftc)([1-9]\d*)$/);
  return match ? { program: match[1] as Program, number: Number(match[2]) } : null;
}

/** A team id's number (1648 for "frc1648"); NaN for anything else. */
export function teamNumberOf(teamId: string): number {
  return parseTeamId(teamId)?.number ?? Number.NaN;
}

/** A team id's program; FRC for anything else (every team before FTC teams could sign up). */
export function teamProgramOf(teamId: string): Program {
  return parseTeamId(teamId)?.program ?? "frc";
}

/**
 * The team's part of its addresses: its number for an FRC team ("1648", as in orders-1648), "ftc"
 * and its number for an FTC team ("ftc12345").
 */
export function teamHostLabel(teamId: string): string {
  const team = parseTeamId(teamId);
  if (!team) return teamId;
  return team.program === "frc" ? String(team.number) : teamId;
}

/** The team a host label names ("1648" → "frc1648", "ftc12345" → "ftc12345"), or null. */
export function teamOfHostLabel(label: string): string | null {
  const match = label.match(/^(ftc)?([1-9]\d*)$/);
  return match ? teamIdFor(match[1] ? "ftc" : "frc", Number(match[2])) : null;
}

const TEAM_LABEL = "(?:ftc)?[1-9]\\d*";
const SLUG = "[a-z][a-z0-9-]*";
const HOME_LABEL = new RegExp(`^(${TEAM_LABEL})$`);
const EXTERNAL_LABEL = new RegExp(`^(${SLUG}?)-external-(${TEAM_LABEL})$`);
const APP_LABEL = new RegExp(`^(${SLUG})-(${TEAM_LABEL})$`);
const LEGACY_LABEL = new RegExp(`^(${TEAM_LABEL})-(${SLUG})$`);

/** What a team address's first label names (see parseTeamAddressLabel). */
export type TeamAddressLabel = {
  /** The team's id: "frc1648", "ftc12345". */
  team: string;
  /** The app's name in addresses ("orders", "skill-tree"), or null for the team's home. */
  app: string | null;
  /** A team's own app on its own server (docs/roadmap/connections.md): <slug>-external-<team>. */
  external: boolean;
  /** The old, team-first form (1648-orders), which the gateway redirects to the current one. */
  legacy: boolean;
};

/**
 * A team address's first label: its home ("1648"), an app ("orders-1648", "skill-tree-ftc12345"),
 * or a team's own app ("stats-external-1648"). `external` makes the last.
 */
export function teamAddressLabel(teamId: string, app: string | null, external = false): string {
  const team = teamHostLabel(teamId);
  if (app === null) return team;
  return external ? `${app}-external-${team}` : `${app}-${team}`;
}

/**
 * What a team address's first label names (see teamAddressLabel), or null for any other label.
 * The old team-first form ("1648-orders") is read too, marked `legacy`.
 */
export function parseTeamAddressLabel(label: string): TeamAddressLabel | null {
  const read = (team: string, app: string | null, external: boolean, legacy: boolean) => {
    const id = teamOfHostLabel(team);
    return id ? { team: id, app, external, legacy } : null;
  };
  let match = label.match(HOME_LABEL);
  if (match) return read(match[1], null, false, false);
  match = label.match(EXTERNAL_LABEL);
  if (match) return read(match[2], match[1], true, false);
  match = label.match(APP_LABEL);
  if (match) return read(match[2], match[1], false, false);
  match = label.match(LEGACY_LABEL);
  if (match) return read(match[1], match[2], false, true);
  return null;
}

/** How pages name a team by its number: "Team 1648", "FTC Team 12345". */
export function teamLabel(teamId: string): string {
  const team = parseTeamId(teamId);
  if (!team) return teamId;
  return team.program === "frc" ? `Team ${team.number}` : `FTC Team ${team.number}`;
}

/** A team's number as pages write it beside its name: "1648", "FTC 12345". */
export function teamNumberLabel(teamId: string): string {
  const team = parseTeamId(teamId);
  if (!team) return teamId;
  return team.program === "frc" ? String(team.number) : `FTC ${team.number}`;
}
