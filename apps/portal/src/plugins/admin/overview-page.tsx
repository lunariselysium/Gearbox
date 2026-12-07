// SPDX-License-Identifier: AGPL-3.0-only
import { Card, Page, focusRing, useAppOn } from "@g3/ui";
import { Link } from "react-router-dom";

// The team's admin pages in one place, grouped by what they're for: the Admin group's first page
// (/admin). Each card says what the admin does there. A page for an app the team has off (Boxes,
// while edge boxes are off) is left out, like in the bar.

type AdminPage = { label: string; to: string; does: string; needsEdge?: true };

const SECTIONS: { title: string; pages: AdminPage[] }[] = [
  {
    title: "Your team",
    pages: [
      {
        label: "Members",
        to: "/admin/members",
        does: "Approve sign-ups, choose admins and mentors, and remove people.",
      },
      {
        label: "Kiosk Devices",
        to: "/admin/kiosks",
        does: "Shared screens people sign in to with a PIN, like the shop's.",
      },
      {
        label: "Sign-in",
        to: "/admin/sign-in",
        does: "How members sign in, and who can sign up.",
      },
    ],
  },
  {
    title: "Apps and connections",
    pages: [
      {
        label: "Manage Apps",
        to: "/admin/apps",
        does: "Switch your team's apps on and off.",
      },
      {
        label: "Integrations",
        to: "/admin/integrations",
        does: "Connect Slack, Discord, or DingTalk, switch edge boxes on, and see what else your apps use.",
      },
      {
        label: "Boxes",
        to: "/admin/boxes",
        does: "Add your edge boxes, keep them up to date, and see what each one runs.",
        needsEdge: true,
      },
      {
        label: "Storage",
        to: "/admin/storage",
        does: "How much space your team's files use, and clearing out old ones.",
      },
    ],
  },
  {
    title: "Look and messages",
    pages: [
      {
        label: "Appearance",
        to: "/admin/appearance",
        does: "Your team's name, colors, avatar and the links on your home page.",
      },
      {
        label: "Notifications",
        to: "/admin/notifications",
        does: "Where Gearbox's news goes, and messages from your team to everyone.",
      },
    ],
  },
  {
    title: "Records",
    pages: [
      {
        label: "Log",
        to: "/admin/log",
        does: "Apps switched on and off, data downloaded, and settings changed.",
      },
      {
        label: "Operator Access",
        to: "/admin/operator-access",
        does: "When Gearbox's operators looked at your team, and why.",
      },
    ],
  },
];

export function OverviewPage() {
  const edgeOn = useAppOn("edge");
  return (
    <Page title="Admin" description="Everything your team's admins look after.">
      {SECTIONS.map((section) => {
        const pages = section.pages.filter((p) => !p.needsEdge || edgeOn === true);
        return (
          <section key={section.title} className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-widest text-secondary-500">
              {section.title}
            </h2>
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {pages.map((page) => (
                <li key={page.to}>
                  <Link to={page.to} className={`block h-full rounded-xl ${focusRing}`}>
                    <Card className="h-full transition-colors hover:border-primary-300">
                      <p className="font-semibold text-secondary-900">{page.label}</p>
                      <p className="mt-1 text-sm text-secondary-600">{page.does}</p>
                    </Card>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </Page>
  );
}
