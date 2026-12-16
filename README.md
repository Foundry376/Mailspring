# 💌 Mailspring

**Mailspring is an open source email client for Mac, Windows and Linux that you can reshape with a sentence.** It brings your email, calendar and contacts together in one app, syncs directly with your mail provider, and lets you build the custom sidebars, dashboards and workflows you need by describing them. Mailspring has been in active development since 2017, has been used by more than 800,000 people, and works with Gmail, Office 365, Outlook.com, iCloud, Yahoo, Fastmail and any other IMAP provider.

[Download](https://getmailspring.com/download) · [What's new in 2.0](https://www.getmailspring.com/mailspring-2.0) · [Changelog](CHANGELOG.md) · [Community](https://community.getmailspring.com/)

![Mailspring's inbox, with a conversation open and the contact sidebar beside it](screenshots/mail.webp)

## What's New in 2.0

### Views

Views are a new plugin system with granular permissions built on Chromium sandboxing, paired with a built-in authoring agent. You can ask for anything - a HubSpot sidebar, a package tracker, a graph of your Lyft receipts - and Mailspring drops it into the app on the fly.

[![Building a View in Mailspring: a one-sentence request becomes a board of email threads, and a follow-up message adds a to-do list to each card](screenshots/views-demo.webp)](https://www.getmailspring.com/mailspring-2.0)

- **Built with AI in the cloud, run on your computer.** The authoring agent sees your conversation, plus the example emails and screenshots you choose to share. The finished View runs locally, against the mail already synced to your computer.
- **Local AI reads your mail.** When a View needs to extract data or summarize a message, it uses Apple Intelligence on supported Macs or a small Qwen 3.5 model that Mailspring downloads once. AI is off until you turn it on, and you can use your own OpenRouter key instead if you'd prefer a larger hosted model.
- **Sandboxed.** Each View runs in its own sandboxed webview and session, with no access to your files, other apps or other Views. Network access is denied unless you approve specific hosts, and local and private network addresses can never be approved.
- **Granular permissions.** Views ask before reading message bodies, changing your mail or calendar, or connecting to a website. They can draft messages with your permission, but can never send mail.
- **Shareable.** Send a View to your team with a link so everyone can use it, or remix a View that someone else has shared by installing it and simply asking for changes.

Building Views requires a free Mailspring ID. Your first custom View is free, and Mailspring Pro includes 10 new ones every month.

### Calendar and Contacts

Full-featured day, week and month views live alongside your mail, with support for Google, Office 365, Outlook.com, iCloud, Fastmail and any CalDAV server. The community spent months refining the hard stuff: recurrence exceptions, proposed times, RSVPs across providers, and more. You can also browse, search and edit your address books from Google, Microsoft and any CardDAV server.

![Mailspring's calendar in week view, with an event being edited in the side panel](screenshots/calendar.webp)

### Themes

Mailspring 2.0 adds two colorful new themes, Daybreak and Nightfall, alongside Light, Dark, Darkside, Taiga, Ubuntu and Less Is More. You can also install [community themes](docs/community-themes.md) or [build your own](#building-a-theme).

<table>
  <tr>
    <td width="25%" align="center"><img src="screenshots/themes/daybreak.webp" alt="Mailspring's Daybreak theme"><br>Daybreak</td>
    <td width="25%" align="center"><img src="screenshots/themes/nightfall.webp" alt="Mailspring's Nightfall theme"><br>Nightfall</td>
    <td width="25%" align="center"><img src="screenshots/themes/dark.webp" alt="Mailspring's Dark theme"><br>Dark</td>
    <td width="25%" align="center"><img src="screenshots/themes/darkside.webp" alt="Mailspring's Darkside theme"><br>Darkside</td>
  </tr>
</table>

## Features

Mailspring comes packed with powerful features like Unified Inbox, Snooze, Send
Later, Mail Rules, Templates, themes and a built-in
[MCP server](https://www.getmailspring.com/docs/connect-ai-assistants-with-mcp)
for connecting your own AI assistants. Mailspring Pro, which you can unlock with
a monthly subscription, adds more for people who send a ton of email: link
tracking, read receipts, mailbox insights, contact and company profiles, and
more custom Views.

**Your mail syncs straight from your provider to your computer, and Mailspring
does not send your email credentials to the cloud.** You can read, send, search
and organize mail without creating a Mailspring ID. For a full list of features,
check out [getmailspring.com](https://getmailspring.com/).

## How It's Built

Mailspring's UI is open source (GPLv3) and written in TypeScript with [Electron](https://github.com/electron/electron) and [React](https://react.dev/) - it's built on a plugin architecture and was designed to be easy to extend. Check out [CONTRIBUTING.md](https://github.com/Foundry376/Mailspring/blob/master/CONTRIBUTING.md) to get started!

Mailspring's sync engine is spawned by the Electron application and runs locally on your computer. [It is open source (GPLv3) and written in C++ and C](https://github.com/Foundry376/Mailspring-Sync), based on [Mailcore2](https://github.com/MailCore/mailcore2). For convenience, when you set up your development environment, Mailspring uses the latest version of the sync engine we've shipped for your platform so you don't need to pull sources or install its compile-time dependencies.

## Download Mailspring

You can download compiled versions of Mailspring for Windows, macOS, and
Linux (deb, rpm and snap) from
[https://getmailspring.com/download](https://getmailspring.com/download).

## Getting Help

You can find community-based help and discussion with other Mailspring users on our
[Discourse community](https://community.getmailspring.com/).

## Contributing

Mailspring is entirely open-source. Pull requests and contributions are
welcome! There are three ways to contribute: building a plugin, building a
theme, and submitting pull requests to the project itself. When you're getting
started, you may want to join our
[Discourse](https://community.getmailspring.com/) so you can ask questions and
learn from other people doing development.

[![Contributor Covenant](https://img.shields.io/badge/Contributor%20Covenant-v2.0%20adopted-ff69b4.svg)](CODE_OF_CONDUCT.md)

### Running Mailspring from Source

To install all dependencies and run Mailspring from its source code,
run the following commands from the root directory of the Mailspring repository:

```
npm install
npm start
```

You can attach command line parameters by separating them using a double hyphen:

```
npm start -- --help
```

### Building Mailspring

To build Mailspring, you need to run the following command from the root directory
of the Mailspring repository:

```
npm run-script build
```

### Building A Plugin

Plugins lie at the heart of Mailspring and give it its powerful features.
Building your own plugins allows you to integrate the app with other tools,
experiment with new workflows, and more. Follow the [Getting Started
guide](https://Foundry376.github.io/Mailspring/) to write your first plugin in
five minutes.

- To create your own theme, check out the
  [Mailspring-Theme-Starter](https://github.com/Foundry376/Mailspring-Theme-Starter).

- To create your own plugin, check out the
  [Mailspring-Plugin-Starter](https://github.com/Foundry376/Mailspring-Plugin-Starter).

Users install plugins by downloading them and copying them into place.

You can share and browse Mailspring Plugins, and discuss plugin development
with other developers, on our
[Discourse](https://community.getmailspring.com/).

### Building a Theme

The Mailspring user interface is styled using CSS, which means it's easy to
modify and extend. Mailspring comes stock with a few beautiful themes, and
there are many more which have been built by community developers. To start
creating a theme, [clone the theme starter](https://github.com/Foundry376/Mailspring-Theme-Starter)!

You can share and browse Mailspring Themes, and discuss theme development with other developers, on our [Discourse](https://community.getmailspring.com/).

### Localizing / Translating

Mailspring (1.5.0 and above) supports localization. If you're a fluent speaker of
another language, we'd love your help improving translations. Check out the
[LOCALIZATION](https://github.com/Foundry376/Mailspring/blob/master/LOCALIZATION.md)
guide for more information. You can discuss localization and translation with
other developers on our [Discourse](https://community.getmailspring.com/).

### Contributing to Mailspring Core

Pull requests are always welcome - check out
[CONTRIBUTING](https://github.com/Foundry376/Mailspring/blob/master/CONTRIBUTING.md)
for more information about setting up the development environment, running
tests locally, and submitting pull requests.
