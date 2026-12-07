// SPDX-License-Identifier: AGPL-3.0-only
import { type AppName, apiPath, appUrl, isDemoPage, site } from "@g3/site-config";
import {
  Badge,
  Button,
  Card,
  ConfirmButton,
  ErrorBanner,
  Field,
  Loading,
  Page,
  SuccessBanner,
  TextField,
  buttonClass,
  inputClass,
  invalidateChatChannels,
  tones,
} from "@g3/ui";
import { type ReactNode, useEffect, useId, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { g3id } from "../../lib/api";
import {
  type IntegrationStatus,
  type LibraryApp,
  appIntegrations,
  platform,
} from "../../lib/platform";
import { EdgeCard } from "./edge-card";

// The services outside Gearbox the team's apps work with: whether each is connected, what's known
// about the connection, what the team uses it for, and where it's set up. The team's chat is
// connected here: Slack (G3ID's /admin/slack and /slack/install), Discord (/admin/discord and
// /auth/discord/install), or DingTalk (/admin/dingtalk and /admin/dingtalk/webhooks), through
// /api/~id, one at a time. Edge boxes are switched on here too (edge-card.tsx). The others'
// status comes from the app that connects them (its /team-settings), and they're set up in that
// app.

type Status = IntegrationStatus | "loading" | "unknown";

type SlackStatus = {
  connected: boolean;
  workspaceId: string | null;
  workspaceName: string | null;
  /** Connected through the server's settings (from before teams), not this page. */
  fromSettings: boolean;
  canConnect: boolean;
};

type DiscordStatus = {
  connected: boolean;
  guildId: string | null;
  guildName: string | null;
};

type DingTalkStatus = {
  connected: boolean;
  corpId: string | null;
  orgName: string | null;
  canConnect: boolean;
};

type DingTalkWebhook = {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
};

/** What the team uses an integration for, by the app that uses it ("id" and null: always). */
type Use = { app: AppName | null; text: string };

type Integration = {
  key: string;
  name: string;
  summary: string;
  uses: Use[];
  /** The app that connects it, or null when there's nothing to connect. */
  owner: AppName | null;
  /** Where it's set up: a path in the owner app. */
  page?: string;
};

/** What the team's chat is used for, after how members sign in with it. */
const CHAT_USES: Use[] = [
  { app: null, text: "Admins hear when an app is switched on or off, and when someone signs up." },
  { app: null, text: "Gearbox notifications go to the channel and people set on Notifications." },
  { app: "orders", text: "Orders tells people when their request is approved." },
  {
    app: "shop",
    text: "Shop posts releases and daily summaries to the channels set on its Admin page.",
  },
  { app: "schedule", text: "Schedule reminds people before their role changes." },
  { app: "scouting", text: "Scouting alerts the service crew about new tickets." },
];
const SLACK_USES: Use[] = [
  { app: null, text: "Signing in: members get their sign-in code from the bot." },
  ...CHAT_USES,
];
const DISCORD_USES: Use[] = [
  { app: null, text: "Signing in: members of your server sign in with Discord." },
  ...CHAT_USES,
];
const DINGTALK_USES: Use[] = [
  { app: null, text: "Signing in: members of your organization sign in with DingTalk." },
  ...CHAT_USES,
];

const INTEGRATIONS: Integration[] = [
  {
    key: "onshape",
    name: "Onshape",
    summary: "Your team's CAD document.",
    uses: [{ app: "shop", text: "Shop follows the document's releases and their parts." }],
    owner: "shop",
    page: "/admin",
  },
  {
    key: "share-a-cart",
    name: "Share-A-Cart",
    summary: "Shared Amazon carts.",
    uses: [{ app: "orders", text: "Orders fills an Amazon cart in one click on the Carts page." }],
    owner: "orders",
    page: "/admin",
  },
  {
    key: "the blue alliance",
    name: "The Blue Alliance",
    summary: "FRC event data. Built in, so there's nothing to connect.",
    uses: [
      { app: "pit", text: "Pit shows the event's match schedule and rankings." },
      { app: "scouting", text: "Scouting loads events, matches and teams." },
    ],
    owner: null,
  },
];

const when = (seconds: number) =>
  new Date(seconds * 1000).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Connected or not, on one line beside the name. */
function StatusBadge({ status }: { status: Status }) {
  const fixed = "shrink-0 whitespace-nowrap text-xs";
  if (status === "loading") return <span className={`${fixed} text-secondary-500`}>Checking…</span>;
  if (status === "unknown") return <span className={`${fixed} text-secondary-500`}>Unknown</span>;
  return (
    <Badge colors={status.connected ? tones.success : tones.neutral}>
      {status.connected ? "Connected" : "Not connected"}
    </Badge>
  );
}

function IntegrationCard({
  name,
  summary,
  status,
  uses,
  children,
  footer,
}: {
  name: string;
  summary: string;
  status?: Status;
  uses: string[];
  children?: ReactNode;
  footer?: ReactNode;
}) {
  const known = status && typeof status !== "string" ? status : null;
  return (
    <li>
      <Card>
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold text-secondary-900">{name}</h2>
            <p className="text-sm text-secondary-600">{summary}</p>
          </div>
          {status && <StatusBadge status={status} />}
        </div>
        {known?.detail && <p className="mt-2 text-sm text-amber-700">{known.detail}</p>}
        {known?.facts && known.facts.length > 0 && (
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-md bg-inset px-3 py-2 text-sm">
            {known.facts.map((fact) => (
              <div key={fact.label} className="contents">
                <dt className="text-secondary-500">{fact.label}</dt>
                <dd className="min-w-0 break-words text-secondary-900">
                  {[fact.at ? when(fact.at) : null, fact.value].filter(Boolean).join(", ")}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {uses.length > 0 && (
          <div className="mt-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-secondary-500">
              Used for
            </p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-secondary-700">
              {uses.map((use) => (
                <li key={use}>{use}</li>
              ))}
            </ul>
          </div>
        )}
        {children && <div className="mt-3 flex flex-wrap items-center gap-2">{children}</div>}
        {footer}
      </Card>
    </li>
  );
}

const linkButton = buttonClass("primary", "sm");

export function IntegrationsPage() {
  const [searchParams] = useSearchParams();
  const [apps, setApps] = useState<LibraryApp[] | null>(null);
  const [statuses, setStatuses] = useState<Record<string, Status>>({});
  const [slack, setSlack] = useState<SlackStatus | "loading" | "unknown">("loading");
  const [discord, setDiscord] = useState<DiscordStatus | "loading" | "unknown">("loading");
  const [dingtalk, setDingtalk] = useState<DingTalkStatus | "loading" | "unknown">("loading");
  const [webhooks, setWebhooks] = useState<DingTalkWebhook[] | "loading" | "unknown">([]);
  const [orgName, setOrgName] = useState("");
  const [webhookName, setWebhookName] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [signingSecret, setSigningSecret] = useState("");
  const [error, setError] = useState(searchParams.get("error") ?? "");
  const [dingtalkSuccess, setDingtalkSuccess] = useState("");
  const [webhookError, setWebhookError] = useState("");
  const [webhookSuccess, setWebhookSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [addingWebhook, setAddingWebhook] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const webhooksHeadingId = useId();

  async function loadSlack() {
    try {
      const res = await g3id.admin.slack.$get();
      if (!res.ok) throw new Error();
      setSlack((await res.json()) as SlackStatus);
    } catch {
      setSlack("unknown");
    }
  }

  async function loadDiscord() {
    try {
      const res = await g3id.admin.discord.$get();
      if (!res.ok) throw new Error();
      setDiscord((await res.json()) as DiscordStatus);
    } catch {
      setDiscord("unknown");
    }
  }

  async function loadDingTalkWebhooks() {
    setWebhooks("loading");
    try {
      const res = await g3id.admin.dingtalk.webhooks.$get();
      if (!res.ok) throw new Error();
      const data = (await res.json()) as { webhooks: DingTalkWebhook[] };
      setWebhooks(data.webhooks);
    } catch {
      setWebhooks("unknown");
    }
  }

  async function loadDingTalk() {
    try {
      const res = await g3id.admin.dingtalk.$get();
      if (!res.ok) throw new Error();
      const data = (await res.json()) as DingTalkStatus;
      setDingtalk(data);
      if (data.connected) {
        void loadDingTalkWebhooks();
      } else {
        setWebhooks([]);
      }
    } catch {
      setDingtalk("unknown");
    }
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: loads once
  useEffect(() => {
    loadSlack();
    loadDiscord();
    loadDingTalk();
    platform<LibraryApp[]>("/team/library")
      .then((library) => {
        setApps(library);
        const on = new Set(library.filter((a) => a.enabled).map((a) => a.slug));
        for (const i of INTEGRATIONS) {
          if (!i.owner || !on.has(i.owner)) continue;
          setStatuses((s) => ({ ...s, [i.key]: "loading" }));
          appIntegrations(i.owner)
            .then((state) => setStatuses((s) => ({ ...s, [i.key]: state[i.key] ?? "unknown" })))
            .catch(() => setStatuses((s) => ({ ...s, [i.key]: "unknown" })));
        }
      })
      .catch((reason: Error) => setError(reason.message));
  }, []);

  async function disconnectSlack() {
    setBusy(true);
    setError("");
    try {
      const res = await g3id.admin.slack.$delete();
      if (!res.ok) throw new Error();
      await loadSlack();
      invalidateChatChannels();
    } catch {
      setError("Couldn't disconnect Slack.");
    } finally {
      setBusy(false);
    }
  }

  async function disconnectDiscord() {
    setBusy(true);
    setError("");
    try {
      const res = await g3id.admin.discord.$delete();
      if (!res.ok) throw new Error();
      await loadDiscord();
      invalidateChatChannels();
    } catch {
      setError("Couldn't disconnect Discord.");
    } finally {
      setBusy(false);
    }
  }

  async function connectDingTalk() {
    setBusy(true);
    setError("");
    setDingtalkSuccess("");
    try {
      const trimmed = orgName.trim();
      const res = await g3id.admin.dingtalk.$post({
        json: trimmed ? { orgName: trimmed } : {},
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't connect DingTalk.");
      setOrgName("");
      setDingtalkSuccess("DingTalk is connected.");
      await loadDingTalk();
      invalidateChatChannels();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't connect DingTalk.");
    } finally {
      setBusy(false);
    }
  }

  async function disconnectDingTalk() {
    setBusy(true);
    setError("");
    setDingtalkSuccess("");
    setWebhookError("");
    setWebhookSuccess("");
    try {
      const res = await g3id.admin.dingtalk.$delete();
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't disconnect DingTalk.");
      setWebhooks([]);
      await loadDingTalk();
      invalidateChatChannels();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't disconnect DingTalk.");
    } finally {
      setBusy(false);
    }
  }

  async function addWebhook() {
    setAddingWebhook(true);
    setWebhookError("");
    setWebhookSuccess("");
    try {
      const res = await g3id.admin.dingtalk.webhooks.$post({
        json: {
          name: webhookName.trim(),
          webhookUrl: webhookUrl.trim(),
          signingSecret: signingSecret.trim(),
        },
      });
      const data = (await res.json().catch(() => ({}))) as DingTalkWebhook & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't add webhook.");
      setWebhookName("");
      setWebhookUrl("");
      setSigningSecret("");
      setWebhookSuccess(`Added "${data.name}".`);
      await loadDingTalkWebhooks();
      invalidateChatChannels();
    } catch (reason) {
      setWebhookError(reason instanceof Error ? reason.message : "Couldn't add webhook.");
    } finally {
      setAddingWebhook(false);
    }
  }

  async function removeWebhook(id: string) {
    setBusy(true);
    setWebhookError("");
    setWebhookSuccess("");
    try {
      const res = await g3id.admin.dingtalk.webhooks[":id"].$delete({ param: { id } });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't remove webhook.");
      setWebhookSuccess("Webhook removed.");
      await loadDingTalkWebhooks();
      invalidateChatChannels();
    } catch (reason) {
      setWebhookError(reason instanceof Error ? reason.message : "Couldn't remove webhook.");
    } finally {
      setBusy(false);
    }
  }

  async function testWebhook(id: string) {
    setTestingId(id);
    setWebhookError("");
    setWebhookSuccess("");
    try {
      const res = await g3id.admin.dingtalk.webhooks[":id"].test.$post({ param: { id } });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't send test message.");
      setWebhookSuccess("Test message sent.");
    } catch (reason) {
      setWebhookError(reason instanceof Error ? reason.message : "Couldn't send test message.");
    } finally {
      setTestingId(null);
    }
  }

  const on = new Set(apps?.filter((a) => a.enabled).map((a) => a.slug) ?? []);
  // A team uses one chat at a time: another can be connected once the active one is disconnected.
  const slackOn = typeof slack !== "string" && slack.connected;
  const discordOn = typeof discord !== "string" && discord.connected;
  const dingtalkOn = typeof dingtalk !== "string" && dingtalk.connected;
  const usesOf = (uses: Use[]) =>
    uses.filter((u) => u.app === null || on.has(u.app)).map((u) => u.text);
  const shown = INTEGRATIONS.filter((i) => usesOf(i.uses).length > 0);
  const ownerName = (slug: AppName) => apps?.find((a) => a.slug === slug)?.name ?? slug;

  const slackStatus: Status =
    typeof slack === "string"
      ? slack
      : {
          connected: slack.connected,
          detail: slack.fromSettings
            ? "Connected through the server's settings. Reconnect to manage it from here."
            : undefined,
          facts: slack.connected
            ? [
                { label: "Workspace", value: slack.workspaceName ?? "Unnamed" },
                ...(slack.workspaceId ? [{ label: "Workspace ID", value: slack.workspaceId }] : []),
              ]
            : undefined,
        };
  const discordStatus: Status =
    typeof discord === "string"
      ? discord
      : {
          connected: discord.connected,
          facts: discord.connected
            ? [
                { label: "Server", value: discord.guildName ?? "Unnamed" },
                ...(discord.guildId ? [{ label: "Server ID", value: discord.guildId }] : []),
              ]
            : undefined,
        };
  const dingtalkStatus: Status =
    typeof dingtalk === "string"
      ? dingtalk
      : {
          connected: dingtalk.connected,
          facts: dingtalk.connected
            ? [
                { label: "Organization", value: dingtalk.orgName ?? "Unnamed" },
                ...(dingtalk.corpId ? [{ label: "Corp ID", value: dingtalk.corpId }] : []),
              ]
            : undefined,
        };
  const connected = searchParams.get("connected");

  const dingtalkFooter =
    dingtalkOn && !slackOn && !discordOn ? (
      <div className="mt-4 space-y-3 border-t border-line pt-4">
        <div>
          <h3 id={webhooksHeadingId} className="font-semibold text-sm text-secondary-900">
            Group webhooks
          </h3>
          <p className="text-sm text-secondary-600">
            Add Custom Group Robot webhooks so apps can post to your DingTalk groups.
          </p>
        </div>

        {webhookError && <ErrorBanner message={webhookError} />}
        {webhookSuccess && <SuccessBanner message={webhookSuccess} />}

        {webhooks === "loading" ? (
          <Loading />
        ) : webhooks === "unknown" ? (
          <p className="text-sm text-secondary-500">Couldn't load group webhooks.</p>
        ) : webhooks.length === 0 ? (
          <p className="text-sm text-secondary-500">No group webhooks added yet.</p>
        ) : (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {webhooks.map((w) => (
              <li
                key={w.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <span
                  className="min-w-0 flex-1 truncate font-medium text-sm text-secondary-900"
                  title={w.name}
                >
                  {w.name}
                </span>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={testingId === w.id || busy || isDemoPage}
                    onClick={() => void testWebhook(w.id)}
                  >
                    {testingId === w.id ? "Sending…" : "Send test"}
                  </Button>
                  <ConfirmButton
                    size="sm"
                    label="Remove"
                    question={`Remove "${w.name}"? Apps configured to post there will stop receiving messages.`}
                    disabled={busy || isDemoPage}
                    onConfirm={() => void removeWebhook(w.id)}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}

        <form
          aria-labelledby={webhooksHeadingId}
          className="space-y-3 rounded-lg bg-inset p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void addWebhook();
          }}
        >
          <Field label="Name">
            <TextField
              name="webhookName"
              kind="linkName"
              required
              maxLength={80}
              placeholder="e.g. Build alerts"
              value={webhookName}
              onChange={(e) => setWebhookName(e.target.value)}
              disabled={addingWebhook || busy || isDemoPage}
            />
          </Field>
          <Field label="Webhook URL">
            <TextField
              name="webhookUrl"
              kind="url"
              type="url"
              required
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="https://oapi.dingtalk.com/robot/send?access_token=..."
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              disabled={addingWebhook || busy || isDemoPage}
            />
          </Field>
          <Field label="Signing secret (加签)">
            <input
              name="signingSecret"
              type="password"
              autoComplete="off"
              required
              minLength={6}
              maxLength={256}
              placeholder="SEC..."
              className={inputClass}
              value={signingSecret}
              onChange={(e) => setSigningSecret(e.target.value)}
              disabled={addingWebhook || busy || isDemoPage}
            />
          </Field>
          <Button type="submit" size="sm" disabled={addingWebhook || busy || isDemoPage}>
            {addingWebhook ? "Adding…" : "Add webhook"}
          </Button>
        </form>
      </div>
    ) : undefined;

  return (
    <Page
      title="Integrations"
      description="The services your team's apps work with, what each is used for, and where to set it up."
      width="narrow"
    >
      {error && <ErrorBanner message={error} />}
      {connected === "1" && slackOn && <SuccessBanner message="Slack is connected." />}
      {connected === "discord" && discordOn && <SuccessBanner message="Discord is connected." />}
      {dingtalkSuccess && dingtalkOn && <SuccessBanner message={dingtalkSuccess} />}
      <ul className="space-y-3">
        <IntegrationCard
          name="Slack"
          summary="Your team's Slack workspace."
          status={slackStatus}
          uses={usesOf(SLACK_USES)}
        >
          {typeof slack !== "string" && slack.canConnect && (discordOn || dingtalkOn) && (
            <p className="text-sm text-secondary-500">
              Your team uses {discordOn ? "Discord" : "DingTalk"}. Disconnect it to use Slack
              instead.
            </p>
          )}
          {typeof slack !== "string" && slack.canConnect && !discordOn && !dingtalkOn && (
            <>
              <a href={`${apiPath("id")}/slack/install`} className={linkButton}>
                {slack.connected ? "Reconnect" : "Connect Slack"}
              </a>
              {slack.connected && !slack.fromSettings && (
                <ConfirmButton
                  size="sm"
                  label="Disconnect"
                  question="Disconnect Slack? Members can't sign in with Slack, and the apps can't message anyone, until it's connected again."
                  disabled={busy}
                  onConfirm={() => void disconnectSlack()}
                />
              )}
            </>
          )}
          {typeof slack !== "string" && !slack.canConnect && (
            <p className="text-sm text-secondary-500">
              Connecting a workspace isn't set up on this server yet.
            </p>
          )}
        </IntegrationCard>

        <IntegrationCard
          name="Discord"
          summary="Your team's Discord server."
          status={discordStatus}
          uses={usesOf(DISCORD_USES)}
        >
          {typeof discord !== "string" && (slackOn || dingtalkOn) && (
            <p className="text-sm text-secondary-500">
              Your team uses {slackOn ? "Slack" : "DingTalk"}. Disconnect it to use Discord instead.
            </p>
          )}
          {typeof discord !== "string" && !slackOn && !dingtalkOn && (
            <>
              <a href={`${apiPath("id")}/auth/discord/install`} className={linkButton}>
                {discord.connected ? "Reconnect" : "Connect Discord"}
              </a>
              {discord.connected && (
                <ConfirmButton
                  size="sm"
                  label="Disconnect"
                  question={`Disconnect Discord? ${site.discordBotName} leaves your server, members can't sign in with Discord, and the apps can't message anyone, until it's connected again.`}
                  disabled={busy}
                  onConfirm={() => void disconnectDiscord()}
                />
              )}
            </>
          )}
        </IntegrationCard>

        <IntegrationCard
          name="DingTalk"
          summary="Your team's DingTalk organization."
          status={dingtalkStatus}
          uses={usesOf(DINGTALK_USES)}
          footer={dingtalkFooter}
        >
          {typeof dingtalk !== "string" && (slackOn || discordOn) && (
            <p className="text-sm text-secondary-500">
              Your team uses {slackOn ? "Slack" : "Discord"}. Disconnect it to use DingTalk instead.
            </p>
          )}
          {typeof dingtalk !== "string" &&
            !slackOn &&
            !discordOn &&
            !dingtalk.connected &&
            (!dingtalk.canConnect ? (
              <p className="text-sm text-secondary-500">
                Connecting DingTalk isn't set up on this server yet.
              </p>
            ) : (
              <form
                className="flex w-full flex-wrap items-end gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void connectDingTalk();
                }}
              >
                <div className="min-w-0 flex-1">
                  <Field label="Organization name (optional)">
                    <TextField
                      name="orgName"
                      kind="teamName"
                      maxLength={100}
                      placeholder="Your DingTalk org name"
                      value={orgName}
                      onChange={(e) => setOrgName(e.target.value)}
                      disabled={busy || isDemoPage}
                    />
                  </Field>
                </div>
                <Button type="submit" size="sm" disabled={busy || isDemoPage}>
                  {busy ? "Connecting…" : "Connect DingTalk"}
                </Button>
              </form>
            ))}
          {typeof dingtalk !== "string" && !slackOn && !discordOn && dingtalk.connected && (
            <ConfirmButton
              size="sm"
              label="Disconnect"
              question="Disconnect DingTalk? Members can't sign in with DingTalk, and the apps can't message anyone, until it's connected again."
              disabled={busy || isDemoPage}
              onConfirm={() => void disconnectDingTalk()}
            />
          )}
        </IntegrationCard>

        {apps && <EdgeCard apps={apps} onChanged={setApps} />}

        {apps === null && !error && (
          <li>
            <Loading />
          </li>
        )}
        {shown.map((i) => {
          const ownerOn = i.owner !== null && on.has(i.owner);
          return (
            <IntegrationCard
              key={i.key}
              name={i.name}
              summary={i.summary}
              status={ownerOn ? (statuses[i.key] ?? "loading") : undefined}
              uses={usesOf(i.uses)}
            >
              {i.owner && ownerOn && i.page && (
                <a href={`${appUrl(i.owner)}${i.page}`} className={linkButton}>
                  Set up in {ownerName(i.owner)}
                </a>
              )}
              {i.owner && !ownerOn && (
                <p className="text-sm text-secondary-600">
                  Switch on {ownerName(i.owner)} on the{" "}
                  <Link to="/admin/apps" className="font-semibold text-primary-700 underline">
                    Manage Apps
                  </Link>{" "}
                  page to connect one.
                </p>
              )}
            </IntegrationCard>
          );
        })}
      </ul>
    </Page>
  );
}
