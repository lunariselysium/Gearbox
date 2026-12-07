// SPDX-License-Identifier: AGPL-3.0-only
import { apiPath } from "@g3/site-config";
import { Card, ConfirmQuestion, ErrorBanner, Loading, Page, Switch } from "@g3/ui";
import { useEffect, useState } from "react";
import type { IconType } from "react-icons";
import { AiFillDingtalkCircle } from "react-icons/ai";
import { FaDiscord, FaGithub, FaGoogle, FaSlack, FaSteam } from "react-icons/fa";
import { MdEmail, MdPersonAdd, MdPin } from "react-icons/md";
import { g3id } from "../../lib/api";

// The ways the team's members sign in (G3ID's /admin/team/sign-in, through /api/~id). The team's
// chat (Slack, Discord, or DingTalk, whichever it connected) is always on: members join through it.
// Admins can also let people sign up with Google, GitHub or email (`openSignup`), and sign in with an
// email and password (`email`), both off by default.

type Optional = "google" | "github" | "steam" | "pin" | "email";
type State = {
  methods: Record<Optional | "slack" | "discord" | "dingtalk", boolean>;
  /** Active members who can sign in only with that method. */
  onlyWith: Record<Optional, number>;
  /** People can sign up with Google or GitHub, not only the team's chat. */
  openSignup: boolean;
  /** This site is set up for it (Turnstile). */
  openSignupReady: boolean;
  /** This site sends email (and has Turnstile), so email and password can be switched on. */
  emailReady: boolean;
};

const METHODS: { key: Optional; label: string; Icon: IconType; summary: string }[] = [
  { key: "google", label: "Google", Icon: FaGoogle, summary: "Sign in with a Google account." },
  { key: "github", label: "GitHub", Icon: FaGithub, summary: "Sign in with a GitHub account." },
  { key: "steam", label: "Steam", Icon: FaSteam, summary: "Sign in with a Steam account." },
  {
    key: "pin",
    label: "Kiosk PIN",
    Icon: MdPin,
    summary: "Sign in on the team's shop kiosks with a 3-digit PIN.",
  },
  {
    key: "email",
    label: "Email and password",
    Icon: MdEmail,
    summary:
      "Sign in with an email and password. Members add a password on their Account page, and each email is checked with a code sent to it.",
  },
];

const people = (n: number) => (n === 1 ? "1 member" : `${n} members`);

export function SignInPage() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /** A method being switched off that someone can only sign in with: asked about first. */
  const [asking, setAsking] = useState<Optional | null>(null);

  useEffect(() => {
    g3id.admin.team["sign-in"]
      .$get()
      .then(async (res) => {
        if (!res.ok) throw new Error();
        setState((await res.json()) as State);
      })
      .catch(() => setError("Couldn't load your team's sign-in methods."));
  }, []);

  async function change(key: Optional | "openSignup", on: boolean) {
    if (!state) return;
    setAsking(null);
    setBusy(true);
    setError("");
    try {
      const { slack: _slack, discord: _discord, dingtalk: _dingtalk, ...current } = state.methods;
      const res = await fetch(`${apiPath("id")}/admin/team/sign-in`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...current, openSignup: state.openSignup, [key]: on }),
      });
      const data = (await res.json()) as State & { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Couldn't change it.");
      setState(data);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn't change it.");
    } finally {
      setBusy(false);
    }
  }

  const chat = state?.methods.discord ? "Discord" : state?.methods.dingtalk ? "DingTalk" : "Slack";
  const ChatIcon = state?.methods.discord
    ? FaDiscord
    : state?.methods.dingtalk
      ? AiFillDingtalkCircle
      : FaSlack;
  return (
    <Page
      title="Sign-in"
      description="Choose how your team's members can sign in. Anyone already signed in stays signed in."
      width="narrow"
    >
      {error && <ErrorBanner message={error} />}
      {!state && !error && <Loading />}
      {state && (
        <ul className="space-y-3">
          <li>
            <Card className="flex items-start justify-between gap-4">
              <div className="flex gap-3">
                <ChatIcon size={20} className="mt-0.5 shrink-0 text-secondary-700" />
                <div>
                  <h2 className="font-semibold text-secondary-900">{chat}</h2>
                  <p className="text-sm text-secondary-600">
                    Members join through {chat}, so it's always on.
                  </p>
                </div>
              </div>
              <Switch checked label={`${chat} on`} disabled onChange={() => {}} />
            </Card>
          </li>
          {METHODS.map(({ key, label, Icon, summary }) => {
            const on = state.methods[key];
            const only = state.onlyWith[key];
            return (
              <li key={key}>
                <Card className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
                  <div className="flex min-w-0 flex-1 gap-3">
                    <Icon size={20} className="mt-0.5 shrink-0 text-secondary-700" />
                    <div>
                      <h2 className="font-semibold text-secondary-900">{label}</h2>
                      <p className="text-sm text-secondary-600">{summary}</p>
                      {key === "email" && !on && !state.emailReady && (
                        <p className="mt-1 text-xs text-amber-700">
                          Not available on this site yet.
                        </p>
                      )}
                      {on && only > 0 && key !== "pin" && (
                        <p className="mt-1 text-xs text-amber-700">
                          {people(only)} can only sign in with {label}.
                        </p>
                      )}
                    </div>
                  </div>
                  <Switch
                    checked={on}
                    label={`${label} ${on ? "on" : "off"}`}
                    disabled={busy || (key === "email" && !on && !state.emailReady)}
                    onChange={(next) =>
                      !next && only > 0 && key !== "pin" ? setAsking(key) : change(key, next)
                    }
                  />
                  {asking === key && (
                    <ConfirmQuestion
                      size="sm"
                      question={`Switch off ${label}? ${people(only)} won't be able to sign in until they link ${chat} to their account.`}
                      confirmLabel="Switch off"
                      keepLabel="Keep it on"
                      disabled={busy}
                      onConfirm={() => change(key, false)}
                      onKeep={() => setAsking(null)}
                    />
                  )}
                </Card>
              </li>
            );
          })}
          <li>
            <OpenSignupCard
              chat={chat}
              state={state}
              busy={busy}
              onChange={(on) => change("openSignup", on)}
            />
          </li>
        </ul>
      )}
    </Page>
  );
}

/** Letting people sign up with Google, GitHub or email, after a check that they're a person. */
function OpenSignupCard({
  chat,
  state,
  busy,
  onChange,
}: {
  chat: string;
  state: State;
  busy: boolean;
  onChange: (on: boolean) => void;
}) {
  const on = state.openSignup;
  const noMethod = !state.methods.google && !state.methods.github && !state.methods.email;
  return (
    <Card className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
      <div className="flex min-w-0 flex-1 gap-3">
        <MdPersonAdd size={20} className="mt-0.5 shrink-0 text-secondary-700" />
        <div>
          <h2 className="font-semibold text-secondary-900">Sign-up without {chat}</h2>
          <p className="text-sm text-secondary-600">
            Let people sign up with Google, GitHub or email. Anyone with your sign-up page's link
            can ask to join, and you approve each one on Members.
          </p>
          {!state.openSignupReady && (
            <p className="mt-1 text-xs text-amber-700">Not available on this site yet.</p>
          )}
          {state.openSignupReady && on && noMethod && (
            <p className="mt-1 text-xs text-amber-700">
              Switch on Google, GitHub or email above, or nobody can sign up this way.
            </p>
          )}
        </div>
      </div>
      <Switch
        checked={on}
        label={`Sign-up without ${chat} ${on ? "on" : "off"}`}
        disabled={busy || (!on && !state.openSignupReady)}
        onChange={onChange}
      />
    </Card>
  );
}
