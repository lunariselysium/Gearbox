# Gearbox

**The open-source platform that runs an FRC team.** Free apps for parts ordering, shop and pit tracking, scouting, skills and attendance, all behind one sign-in with your team's Slack or Discord. Started by [G3 Robotics](https://www.g3robotics.com), FRC Team 1648, and open to every team that wants to use it or make it better.

## The apps

| App | What it does |
| --- | --- |
| **Sign-in** (G3ID) | One account for every app. Members sign in through the team's Slack or Discord, and can link Google, GitHub or Steam. Shared shop computers use 3-digit kiosk PINs. |
| **Portal** | The team's home: every app and the team's links in one place. |
| **Orders** | Part requests from any member, mentor approvals, budgets by category, carts grouped by vendor, a searchable catalog of FRC parts. Inspired by [frctools.com](https://orders.frctools.com/). |
| **Shop** | Every manufactured part from the CAD's bill of materials through each process, with drawings and printing. |
| **Pit** | Competition days: battery tracking, pit checklists and a pit monitor. |
| **Scouting** | Scouting forms, pick-list tier lists, field maps and an auto library. |
| **Skill Tree** | Each student's skills as a tree, with mentors signing off progress. |
| **Attendance** | Kiosk sign-in and sign-out, with season hours. |
| **Edge** | G3's own app for the shop's network box (printing, network usage, a shared drive). Not part of the platform other teams get. |

Each team has its own address for every app, its own sign-in through its own Slack workspace or Discord server, and its own name, colors, logo and links, set by its admins.

## Using it

**Hosted:** a free, volunteer-run version every team can sign up for at [frcgearbox.com](https://frcgearbox.com), in open beta. Signing up takes your team's details and adding Gearbot (the Gearbox bot) to your Slack or Discord (on Slack, you then send Gearbot a code); whoever signs up becomes the team's first admin.

**On your own servers:** everything runs on Cloudflare (Workers, D1, KV). Put your team and domains in [`packages/site-config/src/site.ts`](packages/site-config/src/site.ts), run `pnpm configure`, and follow [`docs/deploy.md`](docs/deploy.md).

## Developing

```bash
git clone https://github.com/midtownrobotics/Gearbox.git
cd Gearbox
pnpm install
pnpm db:migrate:local   # local databases
pnpm dev                # every app and worker, plus the gateway
```

`pnpm dev` prints every address. Through the gateway, the platform is at `http://gearbox.localhost:8796` and a team's apps at `http://<number>.gearbox.localhost:8796/<app>`, for example `http://1648.gearbox.localhost:8796/id` to sign in.

```bash
pnpm lint               # Biome
pnpm typecheck
pnpm test               # each worker's tests, in the Workers runtime
```

How it fits together: each app is a React page plus a Hono worker serving it and its API at `/api`, and a gateway worker sends every hostname to the right app for the right team. [`AGENTS.md`](AGENTS.md) and each app's own `AGENTS.md` are the architecture reference.

## Contributing

We want your pull requests: bug fixes, new features, docs, even whole new apps, from students and mentors alike. Open an issue to talk an idea through first, or just send a PR.

- [`docs/roadmap/roadmap.md`](docs/roadmap/roadmap.md) is the plan: what's done, what's next, and why.
- Every PR that changes an app adds a changeset (`pnpm changeset`); see [`.changeset/README.md`](.changeset/README.md).
- Much of this code is written with AI assistants, then tried and tested by G3 through the offseason. AI-assisted PRs are welcome if you've checked they work.

## License and policies

Gearbox is released under the [GNU Affero General Public License, version 3](LICENSE) (`AGPL-3.0-only`). Every source file says so on its first line (`SPDX-License-Identifier: AGPL-3.0-only`), and that line refers to this notice:

```text
Gearbox
Copyright (C) 2026  Gearbox contributors

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published
by the Free Software Foundation, version 3 of the License.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>.
```

**Forks and variations stay open source.** Anything built from Gearbox (a fork, a modified app, a variant, or a project that includes its code) is covered by the same license. If you share it with anyone, **or run it for others to use over a network** (a hosted copy, a team's own server), you must:

- release it under AGPL-3.0 too, with no added restrictions;
- give everyone you share it with, and everyone who uses your hosted copy, the complete source code, including your changes (keep the "Source code" link in every app's menu, pointing at your code: `sourceUrl` in `packages/site-config/src/site.ts`);
- keep these notices and the license, and mark what you changed.

You can't take Gearbox, or any part of it, closed source.

All of Gearbox is under this license, including Inventory, Schedule and Skill Tree, which their author has relicensed from MIT to the AGPL.

The hosted platform's [Terms of Service](docs/legal/terms-of-service.md) and [Privacy Policy](docs/legal/privacy-policy.md) are in `docs/legal/`.
