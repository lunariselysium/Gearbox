---
title: Troubleshooting
summary: The usual reasons someone can't sign in or can't see something, and what to do.
order: 2
---

## Someone can't sign in

- **They're waiting for approval.** Approve them on [Members](/portal/members), under Pending.
- **They're signing in on another team's address.** Each team signs in on its own address. If they followed an old link, send them your team's home page.
- **They used a sign-in method your team has switched off.** See [sign-in methods](/portal/sign-in). Your team's chat always works.
- **They're not in your Discord server.** On a Discord team, a new member has to be in the team's server, with a verified email on Discord.

## Someone can't sign up with Google or GitHub

- **Your team doesn't allow it.** Switch on sign-up without Slack or Discord on [Sign-in](/portal/sign-in), with Google or GitHub on there too.
- **Their Google or GitHub account has no verified email.** They add one in that account's settings, then try again.
- **Their email already has an account.** They sign in the way they did before and add Google or GitHub on their Account page.

## "This address has changed"

Each app used to have an address of its own (`1648-orders.frcgearbox.com`). Now every app is on your team's address, after it: `1648.frcgearbox.com/orders`. An old link or bookmark shows **This address has changed**: choose **Continue** to go to the same page, and update the bookmark.

- **Kiosks:** open each kiosk's old address once and choose **Continue**, so it stays set up. A kiosk that skips this is set up again on [Kiosk Devices](/portal/kiosks).
- **Installed apps** (on a phone's home screen, or Pit and Shop on a computer): remove them and install them again from the new address ([installing an app](/start/install)).
- **Shop's releases stop arriving from Onshape:** an admin saves the settings under **Connect Onshape** on Shop's Admin page once ([Shop setup](/shop/setup#connect-onshape)).
- **An Amazon cart from Share-A-Cart doesn't reach Orders:** reconnect Share-A-Cart on Orders' Admin page ([Orders setup](/orders/setup#share-a-cart)).
- **Edge boxes:** update each box on [Boxes](/portal/boxes).

## "This app isn't switched on"

An admin has to switch the app on, on [Apps](/portal/apps). The page someone sees links there.

## A button or page is missing

- Most "missing" things need a role: see [who can do what](/start/roles).
- Some features need another app: Inventory's Request buttons need Orders, Shop's Print buttons need edge boxes (switched on in [Integrations](/portal/integrations)). They're hidden while that's off. Orders fills in parts from Amazon, McMaster-Carr and DigiKey links only with an Edge box.

## Messages aren't arriving in Slack or Discord

- Check the team's chat is still connected on [Integrations](/portal/integrations).
- Direct messages only reach members who've linked their chat account. They can do that on their [Account page](/portal/account).
- A channel post needs the bot to be allowed in that channel. Pages that pick a channel warn you when it isn't.

## Still stuck

Choose **Report a problem** in any app's menu: describe what happened, and you'll get a message on your team's chat when it's dealt with. Signed out, it opens the report on GitHub instead. Or ask on [GitHub](https://github.com/midtownrobotics/Gearbox/issues).
