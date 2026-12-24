# Mailspring Changelog

## 2.0.3 (12/23/2026)

Features:

- Enter your own CalDAV/CardDAV server and login in an IMAP account's settings, and use it for calendars, contacts or both. This helps when Mailspring can't find the server automatically. (#3177, #3213) Thanks @vbryan and @manilabui!
- Added an Attio starter View that shows a person's Attio record, tasks, notes and deals beside the conversation. (#3204) Thanks @manilabui!
- The Daily Briefing starter shows today's meetings, with an option to hide them. (#3170) Thanks @brhellman!
- Remove an address from the composer's recipient suggestions with its remove button, the right-click menu or Shift+Delete. Contacts lists the addresses you've removed so you can restore them, and deleting from Found in Mail is now reversible too. (#3195, #3196, #3197) Thanks @brhellman!
- MCP server: drafts can be sent from any of the account's aliases, and include the sender's signature. (#3188, #3205) Thanks @SirMacke!

Security:

- On Windows, attachments you open or save are marked as downloaded from the internet, so Office's Protected View and SmartScreen apply to them. (#3180) Thanks @SirMacke!
- On Windows, a backslash in an attachment's name can no longer place the file outside its own folder.
- Inline image file names can no longer add markup to the email they're shown in. (#3222)

Bug Fixes:

- Fixed text loss and the caret jumping while typing with an input method editor, such as Chinese Pinyin. (#3176) Thanks @dauphinYan!
- Replying to mail from another of your own accounts answers that account instead of addressing yourself. (#3200) Thanks @manilabui!
- Fixed a freeze when opening very large newsletters. (#3207) Thanks @wwwhynot3!
- Fixed accented and non-Latin characters occasionally appearing as "�" in newly synced mail. (#3208) Thanks @petrsimon!
- Fixed attachments with international or long file names appearing as "Unnamed Attachment". Thanks @ebiryo!
- Fixed blank thumbnails for attachments with an apostrophe in their name. (#3212) Thanks @mutewinter!
- Turning off "Use 24-hour clock" gives you 12-hour times again, and the default follows your locale. (#3192) Thanks @manilabui!
- The calendar's week starts on the first day used in your system's region. (#3183) Thanks @emailshelp!
- Fixed label, folder and True/False menus in new mail rules that couldn't be opened. (#3201) Thanks @manilabui!
- Mark as Spam is available again when a new message in a spam conversation lands in your Inbox. (#3189) Thanks @SirMacke!
- Gmail folders no longer show a "[Google Mail]" prefix, and folders under All Accounts use their standard names instead of the first account's. (#3218, #3219) Thanks @Philipp91!
- The Family Plans starter lists events on every day they cover, places all-day events on the right day, and skips cancelled ones. Views you've already installed don't change. (#3202)
- On Linux, fixed the Flatpak being unable to read passwords saved in 1.26, and Mailspring ignoring `--enable-features` flags. (#3186) Thanks @manilabui!
- On Linux, fixed nearly invisible toolbar icons above the reading pane in the Ubuntu theme. (#3179)
- On Linux and Windows, fixed the shape and alignment of some toolbar buttons. (#3173, #3179)
- On macOS, fixed a stray scrollbar in the database migration window. (#3173)
- Sync fixes:
  - Fixed iCloud contacts never finishing their first sync. Thanks @manilabui!
  - iCloud calendars no longer take about 30 seconds each on their first sync. Thanks @manilabui!
  - Fixed calendar and contact sync stopping until restart when a calendar refresh overlapped a periodic sync. Thanks @manilabui!
  - Calendar, contacts and sign-in requests identify themselves as Mailspring, so server firewalls that block unidentified requests no longer ban you. Thanks @manilabui!
  - On macOS, fixed some mail server connections hanging for 30 seconds and then failing. Thanks @manilabui!
  - The sync engine exits promptly if Mailspring crashes or is killed, instead of running on in the background. Thanks @brhellman!

Improvements:

- Account setup fills in IMAP servers for AT&T, Verizon, CenturyTel, Qwest, OCN, BIGLOBE and plala addresses, and connects nifty.com, PeoplePC, Soverin and Movistar over TLS. (#3182, #3184, #3185) Thanks @emailshelp!
- Preferences pages start with their name, and the local AI model has its own section. (#3172) Thanks @manilabui!
- Added a divider between the toolbar and the message in the bottom reading pane. (#3179)
- The Views page has a new introduction. (#3175)

Localization:

- Completed and reviewed the Swedish translation. (#3191) Thanks @0xNorin!
- Completed the Italian translation. (#3193) Thanks @mountaa!
- Added the missing Korean strings. (#3199) Thanks @baejungsim591!
- Translated the new View names in 10 languages. (#3190) Thanks @mountaa!
- Open counts and selection counts read correctly in more languages. (#3194) Thanks @manilabui!

Developer:

- Plugins can add tools to the MCP server. (#3217) Thanks @grafst!
- Plugins can give their preferences tab an icon. (#3216) Thanks @grafst!
- Dev mode is shown in the window title and tray menu. (#3210) Thanks @Philipp91!
- The README introduces Mailspring 2.0, and broken links in plugin READMEs are fixed. (#3178, #3187) Thanks @alicodezx!
- Fixed flaky sync engine tests. Thanks @manilabui!

## 2.0.2 (12/15/2026)

Welcome to Mailspring 2! This is our biggest update yet, with two major additions: **Views**, custom pages and panels that reshape Mailspring around your work, and a full **Calendar and Contacts** experience built into the main window. Mail, Calendar, Contacts, Activity, Views and Preferences now live side by side, one click apart in a new navigation rail. Take the full tour at https://www.getmailspring.com/mailspring-2.0.

### Views

Describe what you need, like a package tracker, a chart of what you spend on takeout, or a HubSpot panel beside each email, and Mailspring builds it for you.

- **Built with AI in the cloud, run on your computer.** Mailspring's cloud AI builds the View with you in a chat panel. It sees only your request, the example emails you choose to share, and screenshots of the View as it takes shape. The finished View runs on your computer, against the mail already synced there.
- **Local AI keeps your mail private.** Views can summarize mail and pull out details like tracking numbers and totals using Apple Intelligence on supported Macs, or a small Qwen model that Mailspring downloads once. AI is off until you turn it on in Preferences > AI. If you'd rather use a larger hosted model, you can add your own OpenRouter key.
- **Sandboxed with granular permissions.** Views can't access your files, other apps or other Views. Mailspring asks before a View can read message bodies, change your mail or calendar, or connect to a website, and asks again if a revision wants more access. Views can't send mail, and calendar changes that would email someone always ask first. When a View moves, labels or archives mail, you can undo it.
- **Ten starters to try or remix:** Daily Briefing, Week Ahead, Board, Newsletters, Packages, People, Rides & Receipts, Sender Context, Family Plans and HubSpot.
- **Share a View with a link.** Teammates install it in one click and it runs on their own mail. A shared View contains its code and sample data, never your mail.
- Pin your favorite Views to the navigation rail, or open them in the sidebar beside a conversation.
- Custom Views are a Mailspring Pro feature, and you can build your first one for free.

### Calendar and Contacts

Our longest-standing feature request is here. Huge thanks to @manilabui and @brhellman, who built much of the new calendar!

- **All your accounts in one calendar.** Google, Office 365, Outlook.com, iCloud, Fastmail and any CalDAV server share one grid. Outlook.com and Office 365 calendars and contacts now sync through Microsoft Graph.
- **Day, Week and Month views.** scroll continuously, with multi-day events drawn as a single bar and an agenda panel you can open alongside.
- **Create and edit events in place.** Drag across empty space to create an event and drag events to reschedule them. A new event panel edits the time, time zone, repeat, guests, alerts and Show As, including for repeating events.
- **Better invitations.** Answer from the email, the event panel or the calendar's right-click menu, see what an invitation conflicts with, propose a new time, and accept times your guests propose.
- **Your agenda beside your mail.** The mail sidebar can show your upcoming events, and opens to the event when you read an invitation.
- Event alerts arrive as desktop notifications, calendar changes can be undone, and the arrow keys move between events.
- **Contacts** is now a section of the main window, where you can browse, search and edit address books from Google, Office 365, Outlook.com and any CardDAV server.

### Everything else

Features:

- Search now searches your mail server too, so it finds older mail whose body was never downloaded to your computer. Matching messages are downloaded and join your results as they arrive. (#2996, #2309, #1784, #383) Thanks @brhellman!
- New and reconnected Outlook.com and Office 365 accounts send through Microsoft Graph, which works for organizations that have turned off SMTP AUTH. Existing accounts keep using SMTP until you reconnect them. Graph sends one copy of a message to all its recipients, so tracking on those messages can't tell which recipient opened or clicked. (#2993)
- Added Daybreak and Nightfall, two colorful new themes. (#3171)
- Zoom the interface with Cmd/Ctrl + and -. (#3096) Thanks @mattflo!
- The Shortcuts page is easier to use: add several shortcuts to a command, remove or reset them, and search by name or by pressing keys. Mailspring warns you about conflicts, and you can turn off single-key shortcuts. (#2952, #2953, #2955, #2956, #2957, #2958, #3139, #3141) Thanks @brhellman and @manilabui!
- Popped-out thread windows have Archive, Spam, Trash, Star and Mark as Unread in their toolbar. (#3097, #3107, #3110) Thanks @mattflo!
- Added a Clear Formatting button to the composer that keeps your links. (#3039, #603) Thanks @badigit!
- Added an option to remove read threads from the Unread view when you open another thread. (#3072) Thanks @prostopasta!
- Account setup finds IMAP and SMTP servers from DNS SRV records before guessing hostnames. (#2945) Thanks @Alintya!
- The mouse Back button returns to the thread list. (#3010) Thanks @ssevban!
- The macOS Dock menu and the system tray menu open each section and can start a new message or event. (#3126)
- `mailspring://open-calendar` and a new Linux launcher action open Mailspring to the calendar. (#3071) Thanks @prostopasta!
- You can turn off automatic update checks in Preferences.
- The MCP server can do much more:
  - List, create, update and delete calendar events. (#3085) Thanks @prostopasta!
  - Search the mail server, download the bodies of older messages, and revise drafts with `update_draft`. (#3111, #3113, #3148) Thanks @SirMacke!
  - Attach local files to drafts. (#3108) Thanks @eastagile-tracker!
  - Create and rename folders and labels, and apply your open and link tracking defaults to drafts. (#3015, #3119)
  - Access levels are now Read Only, Organize & Draft, and Full Access. (#3015, #3037) Thanks @dansleboby!

Security:

- When an IMAP or SMTP server's certificate fails validation, Mailspring shows you the certificate and why it failed. If you accept it, Mailspring trusts exactly that certificate and asks again if it changes. ProtonMail Bridge and self-signed servers can connect this way. (#2998)
- On Linux, the sync engine now checks that a certificate matches the mail server's hostname.
- Calendar and contacts server discovery only uses encrypted connections, and ignores redirects to unencrypted addresses. Thanks @brhellman!
- Gmail sign-in uses PKCE and validates the OAuth state value. (#2933, #2939)
- Disconnecting a Google account revokes Mailspring's access at Google, and removing your last account deletes its stored passwords and tokens. (#2936, #2962)
- Developer tools are disabled in release builds, and the main process ignores messages from windows and webviews that aren't Mailspring's own. (#2968, #2969)
- Draft bodies written by AI assistants through the MCP server are sanitized. (#3038)
- Connection logs keep only the first 4 KB of each block of data sent to a server. Thanks @manilabui!
- Updated libetpan with upstream fixes for crashes, hangs and memory-safety issues when parsing malformed messages and server responses.

Bug Fixes:

- Fixed the app freezing when replying to some messages, commonly ones written in CKEditor. (#3120)
- Fixed misspelled words not being underlined in the composer, and spellcheck interfering with Chinese, Japanese and Korean input. (#2990) Thanks @AlexandreAgrn!
- Fixed emails with their own dark mode styles being inverted or unreadable in dark themes, and printing from a dark theme. (#3027)
- Fixed images being left out of a message when you press Send right after pasting them.
- Fixed attachments with unusual file names being sent as empty files. (#3023)
- Forwarded drafts get their own copies of the original's attachments. (#3020)
- Fixed two reply drafts being created when you click Reply twice quickly.
- Replies are sent from your alias when the message's address differs only in case or `+tag`.
- Fixed Send and Archive not archiving the thread when you click "Send now instead". (#3099) Thanks @brhellman!
- Fixed a popped-out thread showing a sent reply as sending forever. (#3091) Thanks @SirMacke!
- Threads you marked unread stay unread when Mailspring advances to them automatically. (#3092) Thanks @SirMacke!
- Deleted threads are removed from search results. (#3118) Thanks @matinthesun!
- Fixed searches that never finished when a query failed or a date couldn't be read.
- `from:` and `to:` with a whole address match only that address, and `in:` matches a folder or label exactly. (#3003)
- Autocomplete finds people whose address starts like many others, such as `info@` or `support@`.
- Name suffixes such as "Smith, Jr." are no longer read as "Last, First". (#3002) Thanks @Pharex38!
- URLs followed by a closing parenthesis or punctuation are linked correctly. (#2995) Thanks @Pharex38!
- Copying from a message's context menu keeps its formatting.
- The subject in a message's detailed header can be selected and copied. (#3100) Thanks @brhellman!
- Fixed failed attachment saves not being reported, and one-click unsubscribe waiting forever on a server that doesn't answer. (#3135, #3149) Thanks @ofri-peretz!
- Fixed garbled non-English text in attachment previews. (#3116) Thanks @badigit!
- Grammar check no longer hides mistakes such as "a honest man" and "could of". (#3137)
- View on GitHub opens the newest comment or event in the thread. (#3124)
- Dropping files on the app icon opens the composer even when one of them can't be attached. (#3153)
- Launching Mailspring while it's already running no longer attaches the launcher's own files to a draft. (#3058, #3073) Thanks @brhellman!
- Mailspring tells you when a folder or label can't be deleted.
- The Outlook shortcut preset has a key for Mark as Spam. (#3090) Thanks @SirMacke!
- Windows keep their position on displays above or to the left of the main one. (#3050) Thanks @manilabui!
- On Windows, links open with your browser in front of Mailspring. (#3155)
- On Windows, the tray icon stays pinned across updates. (#2938) Thanks @Mylosis!
- On Windows, fixed the Inbox not being recognized with a Turkish or Azeri regional format, and SMTP sign-in failing when Mailspring is installed in a folder with non-ASCII characters in its name. Thanks @ssevban!
- On Windows, improved recovery from graphics driver problems that left the window blank or relaunching in a loop. (#3006)
- Calendar fixes:
  - Events are read in their own time zone, using the same current time zone data on every platform, so meetings no longer land hours early or late. (#3012) Thanks @brhellman!
  - Times follow your locale's clock instead of always showing AM/PM. (#3014) Thanks @brhellman!
  - Editing an event keeps conference rooms, the organizer's role and guests' RSVP settings intact. (#2919) Thanks @brhellman!
  - Answering an invitation on Google sends one reply instead of two. (#3032) Thanks @manilabui!
  - Edits to CalDAV events made in quick succession are no longer lost.
  - Fixed free/busy showing meetings at the wrong time on SabreDAV and Baïkal servers. (#2966) Thanks @brhellman!
- Sync fixes:
  - A rejected login is retried before Mailspring asks you to sign in again, so brief outages at your provider no longer flag your account. (#2989)
  - When a mail server reports that logins are temporarily unavailable, Mailspring shows the account as offline and keeps retrying instead of asking you to sign in again. (#3103) Thanks @brhellman!
  - Fixed duplicate Sent copies on Outlook.com. Thanks @AlexandreAgrn!
  - Deleting a folder also deletes its subfolders. Previously, Fastmail refused and Dovecot left them behind.
  - Fixed flag and folder changes from the server being ignored for up to a day on some messages.
  - Fixed new mail that arrives just as the server goes idle not appearing right away.
  - Fixed a rare bug where lines could swap between two messages' stored bodies.
  - Attachments of old messages are deleted along with their bodies when the message cache is trimmed. Thanks @brhellman!
  - Calendar sync keeps running when contact sync fails, and contact sync retries after a network failure.
  - CardDAV uses your own address book instead of the last one the server lists.
  - Fixed calendars being skipped when a server redirects DAV discovery, and repeated change requests on Gmail and iCloud. Thanks @brhellman!

Improvements:

- Preferences is a section of the main window with a sidebar, and each account, signature, template and mail rule has its own page. Themes are now on the Appearance page. (#2970, #3084, #3098, #3105, #3109, #3112, #3147) Thanks @manilabui!
- The mail sidebar has a redesigned contact panel and one menu for switching between panels. (#3156, #3161) Thanks @manilabui!
- The dark theme has darker surfaces, and every bundled theme has improved spacing, separators and accent colors. (#3164, #3166)
- A single "Adapt message contents in dark themes" option replaces the light and dark email render modes. (#3146)
- Windows open in your theme's background color instead of flashing white. (#3163)
- The composer suggests up to ten recipients instead of five, and includes people who write to you, ranked below the people you write to. (#3011) Thanks @brhellman!
- Search covers up to 15,000 characters of each message's body.
- Mailspring is faster on large mailboxes, long threads and large address books. (#3004)
- Moving the mouse uses less CPU, and the interface and thread list render faster. (#3067, #3068, #3069) Thanks @prostopasta!
- New users see a tour of Mailspring 2 during setup. (#3152)
- Removed account setup presets for providers that no longer exist. (#3106, #3122) Thanks @emailshelp!

Localization:

- Calendar, Views and Contacts are translated into every supported language, and most other new text into 18 of them. (#3128, #3158)
- Dates and times in the thread list, snooze, send later and reminders follow your language's own format. (#3121, #3123, #3127)
- Fixed stray words in dates shown without a year in Japanese, Chinese, Korean, Spanish, Russian and Hungarian. (#3115) Thanks @farisbasha!
- Updated Japanese translations. (#3114, #3117) Thanks @rogervokma-stack and @ebiryo!

Developer:

- Updated Electron to 45.6.1 and better-sqlite3 to 13.2.0.
- The active theme's stylesheets reload live when they change on disk. (#2803) Thanks @0xApotheosis!
- Plugins can add sections to the navigation rail.
- CI now uses Node 24.
- Added a CalDAV and CardDAV test suite for the sync engine, which runs on Linux and macOS in CI.
- The sync engine reports superseded and cancelled searches as done. Thanks @SirMacke!
- The sync engine's CMake build has a `STATIC_RUNTIME` option, and unused Linux code was removed. Thanks @LinusDierheimer!
- The sync engine no longer fails to build when Homebrew's `berkeley-db` is installed.

## 1.26.2 (10/22/2026)

Bug Fixes:

- Fixed emails that declare a dark color scheme turning the message background black. (#2988)
- Fixed the Back and Close buttons in account setup not responding to clicks.
- The MCP server's `reply_to_thread` tool now loads the message body before quoting it.
- On macOS, fixed the Darkside theme's window controls sticking to the top of the window. (#2984) Thanks @AlexandreAgrn!
- Fixed calendar and contacts sync leaving a network connection open after every request, which piled up hundreds of open sockets per account over time. Thanks @Alintya!

## 1.26.1 (10/21/2026)

This is a security patch release. Eight eMudhra intermediate certificates had their private keys compromised, so an attacker holding one could impersonate any mail server or website. (https://emudhra.we-have-a-problem.com/) Operating system vendors have blocked them, and Mailspring now relies on your operating system's trust decisions everywhere it makes a secure connection.

Security:

- Updated Electron to 44.9.1 to block the compromised eMudhra intermediate certificates.
- On macOS, calendar, contacts, sign-in and Mailspring account requests now check server certificates with the macOS trust store, so certificates Apple has revoked or blocked are rejected.
- On Windows, mail server certificates are now checked with the Windows certificate store, including certificates Microsoft has blocked or the issuer has revoked, and the certificate must match the server's hostname.
- "Allow insecure SSL" no longer turns off certificate validation. It still allows older encryption settings. If your mail server uses a self-signed certificate or one from a private certificate authority, add it to your operating system's trust store (Keychain Access on macOS, the Windows certificate store, or your distribution's CA certificates on Linux).
- Passwords and OAuth tokens are no longer written to the sync engine's connection logs.
- On Linux, tray icons are converted with ImageMagick without going through a shell. (#2934)

Bug Fixes:

- Contact names and email addresses mangled by earlier versions are repaired from message headers and vCards on upgrade.
- Fixed changes to Google contact group membership not being saved locally.

- Fixed Mailspring failing to start when the interface language is set to Luxembourgish. (#2954) Thanks @brhellman!
- Fixed a composer crash when a list item has no list around it. (#2813)
- Sending a draft now retries the draft lookup once before reporting "draft not found". (#2848)
- On Wayland, Mailspring now restores the saved window size. (#2961) Thanks @shanelord01!
- An empty key list in `keymap.json` now unbinds a command. (#2950) Thanks @brhellman!

Localization:

- Updated German translations. (#2976) Thanks @Alintya!

Developer:

- Account-test errors from the sync engine are now reported to Sentry as separate issues. (#2843)

## 1.26.0 (10/1/2026)

This is a major sync reliability release - The sync engine now tracks every folder a message lives in, rather than forcing each message into a single folder. This permanently fixes mail "flickering" between folders or disappearing from the Inbox when the same message exists in two places — a long-standing issue for iCloud users, self-addressed mail that lands in both Inbox and Sent, Exchange's duplicate Sent copies, and ProtonMail labels. (#2891) This refactor was enabled by a huge new suite of automated mailsync tests that run against real Dovecot, Cyrus in Docker and fake problematic IMAP servers.

Features:

- Folder and unread counts left wrong by previous versions are repaired automatically on upgrade. Thanks @dansleboby!
- Calendars now refresh every 15 minutes instead of every 45, so invitations accepted on another device or meetings moved by the organizer show up sooner. Contacts sync slightly less often to conserve Google API quota. Thanks @brhellman!
- After an event is saved or deleted, Mailspring re-reads the calendar from the server so the event reflects what the server actually stored. (#2915) Thanks @brhellman!
- Calendars deleted or unshared on the server are now removed from Mailspring along with their events. Thanks @brhellman!
- Mailspring now records whether each calendar is your own or shared with you, so RSVPs are never written onto someone else's calendar. (#2916) Thanks @brhellman!
- Day and week calendar views now draw events with the same chip style as the month view, and selected events fill with the calendar's own color. (#2895) Thanks @manilabui!

Security:

- Links in print preview, quick-preview and "show original" windows now open in your browser instead of loading the remote page in the window.
- Links from auxiliary windows only open in your browser after a real click or keypress, so a meta refresh in a message can no longer open a page on its own.
- "Show All" on a clipped message now sanitizes the message body and blocks remote images like the reading pane.
- Replying, forwarding and sending no longer fetch remote images referenced by the message when automatic image loading is off. Opening an event's notes no longer fetches images referenced by its description, which could tell the sender you opened the invitation. (#2901) Thanks @brhellman!
- A malicious event UID can no longer cause the sync engine to write outside the calendar collection on the CalDAV server. Thanks @brhellman!

Bug Fixes:

- Fixed duplicate Sent copies appearing on Exchange Online, Gmail, Yahoo and Zoho, which file their own copy of sent mail.
- On servers without IMAP MOVE, moving a message no longer permanently erases other messages another client had only marked for deletion (e.g. Outlook's "mark for deletion" mode).
- Fixed several provider quirks: folder roles detected by name and `\Archive` support, servers reporting UIDNEXT 0, Coremail/NetEase servers that require an ID command, and servers that refuse LIST being treated as missing folders.
- Fixed mail rules not applying to self-addressed messages whose Inbox copy arrived after the Sent copy.
- Fixed the Unread view's recently-read threads leaking across views. (#2905) Thanks @dansleboby!
- Fixed Gmail messages losing text the sender placed inside the signature block when there was no quoted text. (#2902) Thanks @dansleboby!
- On Linux, fixed two title bars appearing on KDE and GNOME for users who never chose a menubar style. (#2903) Thanks @dansleboby!
- Fixed blank lines appearing in the inline reply composer. (#2896) Thanks @arnonuem!
- Fixed adding some Google Workspace and Office 365 accounts by always using the provider's servers for OAuth accounts. (#2907) Thanks @Jorl17!
- Fixed the Send button silently doing nothing when a draft's From address matches no account or alias; Mailspring now explains the problem. (#2910)
- Carriage returns are stripped from text dropped into the composer. (#2908)
- Fixed Google contacts with a birthday but no date failing to open in the contact editor. (#2912)
- Fixed an error when a sound effect can't be decoded. (#2911)
- Malformed URLs passed to Mailspring on launch are now ignored. (#2913)
- On macOS 27, notifications now respect the system "Play sound for notifications" setting and Focus modes, and the notification sound plays correctly.
- On macOS, fixed the window not being draggable beneath the window controls.
- Updated Electron to 44.5.1 to fix webview detach errors. (#2909)
- Mailspring now tells you when the server rejects an event save instead of leaving the unsaved edit on screen. (#2914) Thanks @brhellman!
- Fixed RSVPs to recurring events including other guests' attendance in the replies for moved or modified occurrences. (#2917) Thanks @brhellman!
- Fixed recurring events created in winter showing an hour off in summer: VTIMEZONEs now carry the zone's daylight saving rules, including every offset change. (#2885, #2900) Thanks @brhellman!
- Fixed Outlook and Exchange events using Windows zone names ("Central Standard Time") being shifted to your machine's time zone when edited. (#2897) Thanks @brhellman!
- Fixed an invitation that redefines the UTC zone shifting every UTC time for the rest of the session. (#2898) Thanks @brhellman!
- Fixed UTC timestamps in calendar data being read as local time. Thanks @brhellman!
- Fixed deleting a single occurrence of a recurring event deleting the entire series on the server. Thanks @brhellman!
- Fixed accepting an invitation already present on the calendar failing as a duplicate create. Thanks @brhellman!
- Fixed every calendar being marked read-only on servers that omit or aggregate privilege information. Thanks @brhellman!
- Fixed Fastmail/Cyrus scheduling Inbox and Outbox collections appearing as calendars, and DAV principal discovery on some servers. Thanks @brhellman!
- Fixed RSVP emails violating MIME line-length and encoding rules, which some mail servers refuse. Mailspring also accepts iTIP COUNTER proposals when responding. Thanks @brhellman!
- Fixed a failing manual calendar refresh aborting the sync process. Thanks @brhellman!
- Fixed CalDAV and CardDAV discovery on servers that use 303, 307 or 308 redirects from `/.well-known`. Thanks @Alintya!
- Fixed a blur on a calendar time field moving the event to today, a timed event losing its time when its day is changed, and a bare hour like "3" always being read as PM. (#2890, #2892, #2893) Thanks @manilabui!
- Fixed all-day event saves writing the wrong date span. (#2894) Thanks @manilabui!
- Fixed event notes missing when the description begins with `itemprop=description` meta tags.

Improvements:

- The offline indicator is a less aggressive gray, and coming back online re-syncs your accounts immediately, clearing the indicator.

Developer:

- Added an extensive fakeimap, Cyrus and Dovecot test suite for the sync engine.
- Updated out of date GitHub Actions versions.
- Fixed Playwright assertions for the macOS 27 navigation bar.

## 1.25.0 (9/19/2026)

Features:

- The Activity panel has been redesigned around three tabs: a new **Feed** tab lists every open and click with search, filtering, grouping by recipient or message, collapsing of repeated events and CSV export; a new **Engagement** tab ranks your recipients by how much they open and click your mail; and **Reports** has a new design with more charts.
- Added a "Go to Unread" navigation command (`g u` in the Gmail shortcut set), listed under View in the menu bar and rebindable from Preferences > Shortcuts.
- On macOS, the base theme now matches the macOS 27 toolbar and window styling.

Security:

This version includes several patches for security vulnerabilities and is recommended for all users. Thanks 홍서연 at ENKI WhiteHat for detailed investigation and reporting.

Bug Fixes:

- Fixed initial sync silently dropping messages on servers that advertise CONDSTORE and QRESYNC (FastMail, Dovecot, Zoho and others). Only the first 1024 messages of each 5000-message chunk were ingested.
- Fixed QRESYNC VANISHED handling that could unlink an entire folder's messages or drop expunges permanently on CONDSTORE+QRESYNC servers.
- Fixed a crash loop when an IMAP server or gateway (DavMail, Proton Bridge, Zoho) lists the same mailbox twice.
- Fixed Inbox and Sent appearing empty, with messages flickering between folders, on non-Gmail accounts that expose an `\All` mailbox. Messages that exist in both Inbox and Sent now consistently resolve to one folder.
- Fixed SMTP connections failing on servers that enforce RFC 5321's requirement that EHLO/HELO carry a fully qualified domain name or address literal.
- Fixed a sync-engine crash on launch when two accounts started contact sync in the same second and generated identical contact IDs. Random IDs are now seeded from the OS entropy source.
- Fixed malformed OAuth token responses crashing the sync engine, and a task with a null JSON field wedging it.
- Fixed Proton accounts losing their container folder, which placed Mailspring's helper folders (Snoozed) in the wrong place. `proton.me` addresses are now recognized, and Thunderbird autoconfig no longer overrides Mailspring's provider settings. (#2886)
- Fixed adding a Gmail or Office 365 account while offline reporting "Unable to connect to the server / port you provided" instead of an offline error. (#2887)
- Fixed the print window rendering inverted when the dark email render mode is enabled.
- Fixed deleting a single moved occurrence of a recurring event deleting the entire series from the server. (#2866) Thanks @brhellman!
- Fixed editing any field of a recurring event resetting its recurrence rule, so a fortnightly meeting became weekly and RDATE-only series lost their dates. (#2868) Thanks @brhellman!
- Fixed moving a recurring series leaving its EXDATEs behind, so every cancelled occurrence came back on every guest's calendar. (#2867) Thanks @brhellman!
- Fixed events with an IANA TZID whose VTIMEZONE the CalDAV server omitted (RFC 7809) reading as floating local time. (#2877) Thanks @brhellman!
- Calendar edits now write DTSTAMP in UTC as required by RFC 5545. (#2873) Thanks @brhellman!
- Fixed the calendar toolbar overlapping the date below ~800px wide, and day headings drifting from their columns. (#2870) Thanks @brhellman!
- The event card and editor now scroll when they outgrow the window, so Save and Cancel are always reachable. (#2874, #2878) Thanks @brhellman!
- Fixed a focused calendar event reopening its card and scrolling the grid on every re-render and view switch. (#2872) Thanks @brhellman! (#2882) Thanks @manilabui!
- Fixed the time tooltip never appearing while dragging a calendar event. (#2871) Thanks @brhellman!
- Fixed an invitation's date rendering in the same red as the conflict warning; the location is now a clickable link. (#2869) Thanks @brhellman!

Improvements:

- Knowledge base links throughout the app now point to the new documentation URLs.

Developer:

- The Windows build now fails if any shipped PE binary lacks a certificate table, and surfaces signtool's error when installer signing fails. (#2884)
- Certificate failures in the sync engine are logged through MCLog instead of a stderr BIO.
- Updated CONTRIBUTING.md with the current Node version and instructions for downloading mailsync.

## 1.24.1 (9/14/2026)

Features:

- Added "Mark All as Read" to the folder context menu, and an option to show unread counts for all folders. Thanks @AnsCodeLab!
- New drafts in a unified inbox now default to the account of the focused thread. Thanks @AnsCodeLab!
- Added a `MessageActionMenuItem` extension point so plugins can add items to the message "..." menu. Thanks @AnsCodeLab!

Bug Fixes:

- On Linux, fixed accounts being lost after upgrading when the KWallet secret name changed. Mailspring now falls back to the previous secret storage key and re-saves credentials. (#2864) Thanks @LinusDierheimer!
- Fixed mail rules breaking when a folder's ID changed right after it was created. Rules now match folders by name when the match is unambiguous.
- Fixed the sidebar not switching from "Drafts" to "Activity" and other perspectives with the same layout.
- Fixed reminders created in the draft UI missing the last reply timestamp, so they never fired.
- Uploading a new signature image no longer overwrites the previous image on Mailspring's servers. Previously, replacing a signature image changed the image in emails you had already sent, and teams sharing a Mailspring ID could overwrite each other's default signature images.
- On Windows, composer and thread popout windows no longer show a second title bar beneath the native one; press Alt in those windows to show the menu bar. Thanks @ejbiker93ss!
- On Windows, the system tray icon is no longer blurry at 125% / 150% and other fractional display scales. Tray icons now ship as multi-size .ico files so Windows can pick an exact-match frame instead of stretching the 16px image.
- Fixed popout windows sometimes opening with the wrong toolbar when a hot window is assigned a window type. Thanks @ejbiker93ss!
- Fixed link and open tracking being lost when moving a draft between accounts.
- When attaching multiple files to a draft, the file order is now preserved.
- Pasting from Excel or OpenOffice now prefers the HTML clipboard content, and pasting several files at once attaches all of them, not just the first.
- Pasted JPEG, GIF, BMP, and WebP clipboard images are now recognized so they stay inline in the composer. Thanks @AnsCodeLab!
- Fixed some hardcoded colors in package stylesheets that did not follow the active theme.

Improvements:

- Emails with an explicit black text color (common in iCloud and Apple Mail signatures) are now shown white on dark background in dark mode, instead of a bright white background. (#2850)
- The folder context menu is now grouped with separators.
- On Windows, keyboard shortcuts are now shown with Ctrl / Alt / Shift instead of `mod` in the preferences.

Developer:

- The Claude Desktop MCP integration now uses a stdio bridge built into Mailspring instead of relying on `npx`.
- `--spec-directory` now resolves relative paths and fails fast when the directory does not exist.

## 1.24.0 (9/12/2026)

Note: The Flatpak version of Mailspring now uses Portal for secret storage, and you may be prompted to re-authenticate accounts after upgrading.

Note: Mailspring now requires macOS 13 (Ventura) or later, because Chromium has dropped support for macOS 12. Windows and Linux system requirements are unchanged.

Features:

- Added support for dragging threads into the composer to attach them as .eml files. (#2800)
- Added subject line support to email templates. (#2794)
- In the calendar, dragging an event now converts between all-day and timed. (#2819, #2812) Thanks @manilabui!
- Added an MCP `get_attachment` tool so local agents can view mail attachments. (#2807) Thanks @ahmedwalid05!
- On Windows, Mailspring now recovers from GPU-related renderer crashes that happen before the window loads by relaunching with hardware acceleration disabled. Thanks @ejbiker93ss!

Bug Fixes:

- Fixed a crash in the thread list context menu for threads with no participants. (#2839)
- Fixed a composer crash when removing a link mark with no active mark present. (#2802)
- Fixed a composer crash when applying a signature to an empty document. (#2804)
- Fixed a composer crash when backspacing near an unpaired UTF-16 surrogate. (#2808)
- Fixed a composer crash from an unset Slate selection point. (#2787)
- Fixed a crash when the custom-fonts plugin activated during boot. (#2785)
- Fixed a `ChangeLabelsTask` assertion failure when removing search results. (#2816)
- Fixed a `TaskQueue` crash when queries loaded out of order. (#2786)
- Fixed an uncaught "Unknown button clicked" crash in the config load-error dialog. (#2798)
- Fixed all-day events losing or gaining a day across edit, drag, and recurring paths, including near DST transitions. (#2799, #2805, #2806, #2810) Thanks @manilabui!
- Fixed resizing recurring events when applying the change to all events. (#2814) Thanks @manilabui!
- Fixed calendar deletion and blocked edits on read-only calendars and past events. (#2797) Thanks @manilabui!
- Fixed pasted text colors and line spacing on Windows. (#2796) Thanks @Mylosis!
- Fixed scrollbars appearing in the inbox-zero animation. (#2821) Thanks @m-salman-afzal!
- Fixed synchronization with NetEase IMAP servers. (#121) Thanks @aixia715!
- Mailspring now falls back to legacy TLS settings when the handshake is rejected, and surfaces a suggestion when it does. (#119)
- Fixed crash safety, XML escaping, and log hygiene issues in the sync engine. (#122) Thanks @brhellman!
- On Linux, EROFS, EIO, ENOSPC, and EBADF are now swallowed alongside EPIPE in the stdout/stderr error handler. (#2789)
- Plain text messages are no longer inverted in dark mode, causing black-on-dark-gray text.
- Messages with stylesheets in the HTML `<head>` region now render with the styles intact.
- Fixed recurring meetings whose series started years ago not appearing in the calendar. (#2845) Thanks @brhellman!
- Fixed timed calendar events at midnight and across DST day boundaries rendering in the wrong day column or not at all. (#2847) Thanks @manilabui!
- Fixed timed calendar events sitting off their gridlines on DST days. (#2852) Thanks @manilabui!
- Fixed a timed event losing its time of day when its edge was dragged in month view. (#2858) Thanks @brhellman!
- Fixed the calendar view jumping when an event was selected for the first time. (#2854) Thanks @brhellman!
- Fixed the day/week calendar grid not scrolling to the end of the day in short windows. (#2851) Thanks @manilabui!
- Fixed every calendar invitee being underlined as a malformed address. (#2844) Thanks @brhellman!
- Fixed "Refresh Calendars" not actually syncing calendars. (#2853) Thanks @manilabui!
- Fixed a TypeError when creating or editing calendar events with an organizer or attendees. Thanks @ejbiker93ss!
- The calendar now syncs immediately after you RSVP to an invitation. Thanks @ejbiker93ss!
- Fixed the mini month view's today marker not advancing past midnight. Thanks @ejbiker93ss!
- Fixed Outlook-style read/unread keyboard shortcuts on Windows. (#2849) Thanks @ejbiker93ss!
- Fixed "Reset Theme" after a theme compile error not recovering when the failing theme was set as the light or dark theme. Thanks @ejbiker93ss!
- Fixed contact email addresses with surrounding whitespace failing validation or being sent as malformed recipients. Thanks @ejbiker93ss!
- Mailsync startup failures now report the actual reason instead of "an unknown error has occurred". (#2827) Thanks @brhellman!
- On macOS, Quick Look thumbnail generation now times out so hung `qlmanage` processes can't accumulate. (#2862) Thanks @nitay!
- Fixed an unhandled promise rejection when opening identity links while signed out. (#2861)
- Fixed the system tray icon not appearing on Linux when Mailspring launched before the desktop's tray host was ready, and when running in the Snap or Flatpak sandbox. (#2863, #2825)
- Files copied from Finder, Explorer, or a Linux file manager and pasted into the composer now attach under their original filename instead of "Pasted File".

Improvements:

- Selected calendar events now stay selected and scroll into view when switching views. (#2815) Thanks @manilabui!
- You can now drag across past events in the calendar to create a new event. (#2809) Thanks @manilabui!
- Improved `Contact.fromString` parsing and the `Account.meUsingAlias` fallback. (#2793)
- HTML signatures can now be pasted into the "Raw Signature" box.
- On Linux, autostart now uses XDG Desktop Portals when running inside Flatpak. (#2838) Thanks @LinusDierheimer!
- The key manager now uses the async `safeStorage` API. (#2823) Thanks @LinusDierheimer!
- Removed the legacy dark-theme email inversion; the "Match app theme" email render mode is gone and email bodies now default to light mode. (#2850) Thanks @ejbiker93ss!

Localization:

- Added Swedish desktop and integration labels. (#2837) Thanks @yeager!
- Updated the Czech translations. (#2855) Thanks @tomo90!
- Completed the missing Traditional Chinese strings. (#2790) Thanks @nrps9909!
- Updated the Hebrew translations and added Hebrew to the list of human-verified languages. (#2801) Thanks @omeritzics!
- Updated translations of new strings and made minor corrections. (#2784) Thanks @Impostor0729!

Developer:

- Updated Electron from 41.7.2 to 44.3.0 (Chromium 152, Node.js 24.20). (#2818, #2825) Thanks @wrench-exile-legacy and @LinusDierheimer!
- Migrated to Electron 44's promise-based `clipboard` API; the module is no longer available in renderer processes.
- Added Playwright coverage for composer paste (text, HTML, images, and copied files) and clipboard writes; `window.eval` is enabled under the Playwright harness so `page.evaluate` works.
- Upgraded `tar` to 7.5.19 to address CVE-2026-59873. (#2811) Thanks @anupamme!
- Switched `app/package.json` from `resolutions` to `overrides`. (#2822) Thanks @LinusDierheimer!
- Fixed the three type errors that were keeping CI red. (#2829) Thanks @brhellman!
- `reportError()` now captures a real stack for stackless inputs. (#2828)
- Errors thrown by community plugins are no longer reported to Sentry. (#2783)
- Uncaught `shell.openExternal` rejections now capture the caller stack. (#2788)
- `ContextifyScript` compile errors with no first-party frames are no longer reported to Sentry. (#2859)
- On Linux, newer versions of sqlite3 are now built with clang-15.
- Added a Claude Code hook that lints edited TypeScript files.

## 1.23.0 (7/19/2026)

Features:

- Added Office 365 shared mailbox support. (#2763) Thanks @Kevin-Hamilton!
- Added the ability to export folders to mbox files. (#2765) Thanks @Kevin-Hamilton!
- Added an option to count unread messages across all accounts. (#2779) Thanks @WebDevBar!
- Added a toggle for email render mode. (#2737) Thanks @AidanWarner97!
- Added an MCP server (off by default) that lets local agents interact with mail.
- On Linux, added a taskbar unread badge for KDE and other non-Unity desktops. (#2756) Thanks @WebDevBar!

Bug Fixes:

- Fixed a composer crash on quoted emails with inline images. (#2776)
- Fixed a composer crash when grammar-check decorations apply mid-composition. (#2775)
- Fixed missing Slate attributes on the IMAGE_TYPE fallback node. (#2774)
- Fixed a composer cut crash and suppressed Sentry noise from third-party plugins. (#2755)
- Fixed a crash when dragging threads to the sidebar after a thread is deleted. (#2760)
- Fixed a crash in `EventRSVPTask` when attendee ICS data goes stale. (#2770)
- Fixed a crash in the translation plugin when the iframe `contentDocument` is not yet loaded. (#2752)
- Fixed an onboarding crash when back-navigation empties the page stack. (#2750)
- Fixed `navigator.clipboard.writeText` in `@electron/remote` MenuItem handlers. (#2754)
- Fixed an `ERR_FILE_NOT_FOUND` crash in Show Original when the RFC822 fetch fails. (#2772)
- Fixed null crashes in `SendDraftTask`, thread-sharing, and send-and-archive. (#2757)
- Fixed a null crash in three IPC handlers when `BrowserWindow.fromWebContents()` returns null. (#2758)
- Fixed cancellation of `GetManyRFC2822Task` (folder export). (#118) Thanks @Kevin-Hamilton!
- Fixed handling of XDG paths. (#2761) Thanks @LinusDierheimer!
- On Linux, fixed an EPIPE crash loop in the uncaughtException handler. (#2769)
- On Linux, fixed an EROFS/EIO/ENOSPC/EBADF crash loop in the uncaughtException handler that the EPIPE fix didn't cover. (#2789)
- On Linux, send `org.freedesktop.DBus.Hello` before emitting the badge signal. (#2778) Thanks @WebDevBar!
- Stopped startup after a fatal `config.json` load failure. (#2764)
- Guarded `nativeTheme` remote object access in `SystemTrayIconStore`. (#2753)
- Guarded grammar check so it no longer emits warnings when logged out.

Improvements:

- Reduced Sentry noise: expected IMAP/SMTP auth and connection failures are no longer reported. (#2762)
- Reduced Sentry noise from OAuth SSL failures and improved the mailsync crash message. (#2771)
- Downgraded the unknown-feature warning from an error report to a console warning. (#2759)
- Wrapped unhandled fetch errors in `APIError` in `makeRequest`. (#2766)
- Fixed an uncaught 'error' event crash in `MailsyncProcess.sync()`. (#2773)
- Fixed an unhandled rejection in `IdentityStore` background polling. (#2768)
- Added a macOS 27 icon variant.

Developer:

- Upgraded `@electron/packager` to prevent build hangs on newer Node.js versions. (#2767) Thanks @wrench-exile-legacy!
- Get the desktop name dynamically from `package.json` and stop hardcoding `Mailspring.desktop`. (#2748, #2777) Thanks @LinusDierheimer!
- Use a template var as the icon value in `Mailspring.desktop`. (#2747) Thanks @LinusDierheimer!
- Added branding colors to `appdata.xml`. (#2751) Thanks @LinusDierheimer!
- Fall back to ad-hoc signing in the copy-to-app build phase. (#117) Thanks @Kevin-Hamilton!

## 1.22.0 (6/13/2026)

Features:

- Added the ability to choose which themes apply in automatic light/dark mode. (#2732) Thanks @Jayphen!

Bug Fixes:

- Fixed null crash when clicking "Send now" on undo-send toast after the message had already been sent. (#2738)
- Fixed two null-access crashes reported in Sentry (MAILSPRING-CLIENT-1G, MAILSPRING-CLIENT-18, MAILSPRING-CLIENT-2V). (#2740)
- Fixed two Sentry crashes: null account in preferences and null window in app menu IPC. (#2741)
- Fixed crash when archiving from search with label-based archive categories. (#2743)
- Fixed null crash when removing threads with unsynced trash/archive category. (#2736)
- Fixed Outlook account setup. (#2735) Thanks @Suchiman!
- Fixed Windows print crash caused by invalid file URL. (#2733)
- Fixed TOCTOU null-reference crash in draft body setter (MAILSPRING-CLIENT-S). (#2728)
- Fixed `DefaultClientHelperMac` passing boolean to error callback, causing false Sentry reports. (#2731)
- Fixed `AttributeDateTime.fromJSON` treating 0/falsy values as missing. (#2730)
- Fixed quickpreview CSP clobbering the default session's app-wide CSP. (#2744) Thanks @dansleboby!
- Fixed `QuerySubscription._fetchRange` contiguity check using actual result length. (#2734)
- On Windows, fixed EPERM crash when forking background query agent. (#2745)

Improvements:

- Improved Microsoft OAuth: better email resolution and suppressed no-mailbox errors from Sentry. (#2746)
- Added diagnostics around "draft not found" error on send and cleaned up waiting queues. (#2727)
- Moved payment flow out of modal to launch on the web for newer Stripe integration.
- Richer exceptions when account has no from address or when label is provided to ChangeFolderTask.
- Draft reminders now use `thread:` metadata prefix so sync engine promotes them to thread on send. (#2729)
- Sync engine now forwards identity-level refresh events from delta stream. (mailsync#115)

## 1.21.1 (5/19/2026)

Bug Fixes:

- Fixed dark mode visual issues with transitions and small CSS nits.
- Fixed `activeMarks` access errors in the composer editor. (#2714)
- Fixed thread list scroll indicator not sliding through time when dragging the scroll handle. (#2716)
- Fixed `contains` error when parentFilter receives a non-Element node. (#2712)
- Fixed secrets potentially appearing in the connection error detail modal. (#2717)
- Fixed package name validation rejecting names with uppercase letters. (#2718)
- Fixed sync engine crash during many-account sync by increasing SQLite busy timeout.
- Fixed message importance headers not normalized for compatibility with some providers. (mailsync#113)

Improvements:

- Improved error logging for empty or malformed error objects. (#2713)
- Optimized search regex compilation in category and label pickers. (#2715)
- Improved sync engine performance by reducing unnecessary SQLite writes and moving parsing outside transactions.

Developer:

- Upgraded Electron from 41.5.0 to 41.6.1.
- Upgraded React and React DOM to v17. (#2725)
- Upgraded react-transition-group from 1.2 to 4.4.5.
- Replaced deprecated `componentWillMount` with `componentDidMount`. (#2724)
- Replaced legacy context API with React Context. (#2722, #2723)
- Refactored class components to functional components with React.memo. (#2720)
- Removed PropTypes, replaced with TypeScript types. (#2710)
- Added missing TypeScript types to function declarations across many files.
- Renamed remaining package spec directories to `specs`, converted JSX to TSX. (#2711)
- Added Playwright tests for composer interactions.
- Fixed lint CI step that was performing fixes instead of validation. (#2719)
- Removed unused CircleCI configuration.
- Set C++ standard to C++17 across all platforms. (mailsync#114)
- Various CMake and build improvements for mailsync. (mailsync#108, mailsync#109, mailsync#110, mailsync#111, mailsync#112) Thanks @LinusDierheimer!

## 1.21.0 (5/5/2026)

Features:

- Added Reply-To field to the composer header, allowing you to specify a different reply address when composing messages. (#2691) Thanks @Argjend12345!

- Added bulk RFC2822 message export functionality to the sync engine. (#107)

Bug Fixes:

- Fixed HTTP/2 framing errors that could crash the sync engine during metadata streaming. (#103)

- Prevented global keyboard shortcuts from firing when focus is in the composer. (#2693)

- Strictly validate accent color hex values from system preferences to prevent errors. (#2692)

Claude Security Audit:

- Tightened validation to prevent file:// URIs in email content. (#2699)

- Limited path traversal in protocol handler. (#2700)

- Added allowlist validation for IPC window and webcontents methods. (#2701)

- Improved HTML sanitization in the composer when pasting content. (#2702)

- mailto links no longer support the ?attach= query parameter. (#2703)

- Improved attachment name sanitization for security and compatibility. (#2705)

- Improved email sanitization to block CSS @import tracking vectors. (#2706)

- Added package name validation to prevent path traversal attacks. (#2698)

- Added URL validation to the autoupdate handler. (#2697)

- Show a notice about plugin trust when installing third-party plugins.

Improvements:

- When a detailed error log is available during OAuth sign-in, it is now displayed to help with troubleshooting.

- Used `exec` in mailsync wrapper script for direct signal delivery. (#105)

Developer:

- Migrated build system from Grunt to a standalone Node.js script. (#2704)

- Added option to skip installer creation in the build script. (#2707) Thanks @LinusDierheimer!

- Dropped .map files from distribution packages. (#2686) Thanks @ReillyBrogan!

- Replaced long-deprecated Raven with native Sentry envelope implementation and send sourcemaps during build. (#2694)

- Upgraded TypeScript target from es2017 to es2024.

- Refactored TypeScript compilation cache and only enable in dev mode. (#2695)

- Removed macOS Touch Bar support. (#2696)

- Updated ESLint and Prettier, and reference local versions in VS Code settings.

- Added missing TypeScript types to function declarations across many files.

- Upgraded Electron 41.2.1 to Electron 41.5.0.

- Added Playwright tests for pre-release verification.

- Added tests covering VCF/EML business logic and other utilities.

## 1.20.1 (4/20/2026)

Fixes:

- Resolves an issue with the inline composer's key handling that could cause Gmail-style shortcuts to activate while you were typing into the subject line or recipients.

## 1.20.0 (4/18/2026)

Features:

- Added an "Automatic" theme (the new default) that follows system light/dark mode.

- Added system accent color support — the standard light and dark themes now use your OS accent color by default and this can be disabled from Preferences > Appearance. (#2682)

- Improved the UX around creating folders and labels in the left sidebar - it's much easier to create nested items. (#2655)

- A new "•••" menu on items in the left sidebar makes features (including the new EML export option) more discoverable.

- Added EML export functionality for messages and folders. You can save selected messages as EML by right-clicking or from the app's menu, and export entire folders by right clicking in the left navigation. (#2652)

Improvements:

- Improved password storage error handling and reporting. (#2669)

- Fixed a race condition causing Windows notification "Archive" and "Mark as Read" buttons to be unreliable.

- Added Microsoft Office 365 / Outlook account setup guidance and troubleshooting documentation. (#2656)

- Replaced text symbols with SVG icons in the toolbar. (#2658)

- Refinements to EML export task in the sidebar.

- Fixed the Wayland app_id after Electron 41 (Thanks @ReillyBrogan!)

Bug Fixes:

- Fixed an undefined `@font-weight-semi-bold` error in the ui-less-is-more theme. (#2684)

- Fixed a crash in quick preview when the capture window is destroyed. (#2671)

- Fixed an unhandled EPIPE error when writing to a dead mailsync process stdin. (#2673)

- Fixed race conditions in draft expiration and changeset handling. (#2678)

- Fixed broken IMAP UTF-7 encoding by replacing the broken `utf7` package with a custom implementation. (#2672)

- Fixed printToPDF errors being incorrectly sent to Sentry. (#2677)

- Fixed an issue where launch options and URLs were processed before app initialization was complete. (#2675)

- Fixed a crash caused by null values in draft field change detection. (#2676)

- Fixed an issue where metadata attachment could fail for newly sent messages. (#2664)

- Fixed autoupdate error handling. (#2670)

- Fixed error handling for ICS parsing in the EventHeader component. (#2668)

- Fixed crash when navigating to 'All' with accounts that have no archive category. (#2666)

- Fixed null reference crash in ContactDetail on update. (#2661)

- Fixed MacOS notifications showing a second copy of the app's icon

- Fixed null range crash in the email composer. (#2662)

- Fixed a race condition in EmailFrame that could deliver a null `doc.body` to message extensions. (#2665)

- Fixed OAuth code parsing to handle `+` characters correctly. (#2654)

- Fixed the `core:pop-sheet` shortcut being blocked in the message list with an open reply composer. (#2653)

- On Windows, fixed font-weight rendering by using CSS variables. (#2650)

- On Linux, fixed xdg-mime 'not found' error not being caught on dash-based shells. (#2667)

- Added error handling for `shell.openExternal` calls to prevent crashes on unsupported URLs. (#2679)

Developer:

- Fixed ability to declare platform-specific options via config-schema. (#2681)

- Moved `appdata.xml` to the `metainfo` directory for proper Linux packaging. (#2659) Thanks @BlueManCZ!

- Replaced direct `Electron dialog.showErrorBox` calls with `AppEnv.showErrorDialog`. (#2680)

- Improved plugin activation error handling and TypeScript compilation. (#2674)

- Suppressed LESS parse errors from Sentry reporting. (#2663)

## 1.19.1 (4/6/2026)

Bug Fixes:

- On Windows, fixed notification click handling and removed a redundant window display call. (#2648)

- Fixed the custom port input not updating in IMAP onboarding. (#2646)

- Fixed VoiceOver handling on email composer token inputs (To, CC, BCC, etc.).

Improvements:

- Additional accessibility improvements: arrow key navigation and roving tabindex between messages in the message list, keyboard focus improvements in the account sidebar, email frame ARIA target for read-all support, and focus management fixes for modals and preferences.

- On Linux, added Wayland session detection and a fallback menu button for window managers that don't support the system tray. (#2647)

- Improved handling of navigation keys (arrow keys, etc.) in the composer typing state. (#2644) Thanks @ejbiker93ss!

- Improved contact details panel styling.

Developer:

- Updated to Electron 41 (Chromium 146, Node.js 24.14), up from Electron 39 (Chromium 142, Node.js 22). (#2643)
  - Chromium updated from 142 → 146, bringing security patches and modern web standard support
  - Fixed white flash when opening app windows
  - Reduced GPU memory usage on macOS
  - On Windows: fixed a crash with UTF-8 file paths and a hang in native notification delivery
  - On macOS: fixed menu items incorrectly staying disabled after being re-enabled
  - On Windows: fixed window fullscreen state not being preserved correctly
  - On Windows: system notifications now support action buttons and inline reply inputs
  - On Linux/Wayland: frameless windows now display GTK drop shadows and support extended resize borders
  - Fixed keyboard shortcut accelerators not working after toggling a menu item's enabled state
  - Replaced the deprecated Electron clipboard renderer API with the standard `navigator.clipboard` API

- Replaced legacy dependencies (`fs-plus`, `rimraf`, `mkdirp`, `uuid`, `temp`) with native Node.js APIs, removing several third-party dependencies.

- Removed unused dependencies `deep-extend` and `graceful-fs`.

- Added TypeScript typecheck and lint steps to the per-commit GitHub Actions workflow.

- Updated license dates.

## 1.19.0 (3/9/2026)

Features:

- Comprehensive accessibility improvements, including semantic landmarks, ARIA attributes, focus traps for modals, accessibility labels on buttons, and more. If you use Mailspring using a screenreader, we'd love feedback about this release. (#2638)

- Added VCard import/export functionality to contacts. (#2626)

- Added support for creating new calendar events via double-click on the calendar. (#2635)

- Added Calendar menu and keyboard shortcuts. (#2634)

Bug Fixes:

- Fixed a TypeError when a contact's birthday date is undefined. (#2632)

- Fixed Windows app restart and update handling with Squirrel. (#2631)

- Fixed `canBeUndone` initialization in ChangeMailTask subclasses. (#2630)

- Gracefully handle `xdg-mime` not being present on some Linux machines.

- Fixed poor Sentry reporting of errors bridged over the `report-error` IPC channel.

- Fixed an "Invalid String Length" error in the mailsync-process wrapper on very large stderr output.

- Fixed a CardDAV issue with headers on XML requests and empty multiget responses.

- Fixed `ERR_ABORTED` errors from quick previews being silently reported to Sentry.

Improvements:

- Improved calendar event editing with ICS-based recurrence support. (#2637)

- Added recurring event indicator icon to calendar events. (#2633)

- Added tray icon theme picker and 'none' style option for Linux. (#2628)

- Tuned thread list swipe gesture detection, and added an option to disable swipe gestures. (#2629)

- Folded grammar check preferences into General > Composer. (#2639)

- Improved emoji popover positioning and updated emoji artwork with new additions.

- Recovered the Slate editor when the user selects all and deletes all text, leaving only quoted text.

- Added `WSAGetLastError()` logging for TCP connection failures on Windows (mailsync).

Developer:

- Added `X-GNOME-UsesNotifications=true` to the Linux `.desktop` file. (#2640) Thanks @LinusDierheimer!

- Added `vcs-browser` to the Linux AppStream metadata. (#2641) Thanks @LinusDierheimer!

- Removed deprecated Electron 4 polyfills and other outdated TODOs. (#2636)

- Moved tests to `@testing-library/react`, run in GitHub Actions.

- Added community plugins and themes documentation. (#2627)

## 1.18.0 (2/22/2026)

Features:

- Grammar check is now available in the composer! (#2612)
  - This feature relies on a deployment of LanguageTool at id.getmailspring.com - when you use Grammar Check, small snippets of your draft are sent to this server, but the requests are not logged and no message data is stored.
  - This feature is disabled by default. To turn it on, click the new icon in the composer toolbar.

- Mailspring now properly detects "Do Not Disturb" status on MacOS Sequoia and on Windows.

Bug Fixes:

- On Wayland, the `--background` flag now shows the main window briefly then hides it, which is the best we can do under Wayland's rules. (#2623)

- On Wayland, fixed a keyboard freeze in the composer caused by a double `focus()` call. (#2622)

- Fixed sound notifications playing on Windows regardless of the notification preference. (#2619)

- Fixed the tray icon theme detection on GNOME/Unity Linux desktops. (#2610)

- Fixed a crash in vCard parsing when the `VERSION` line is not found.

- Fixed an issue with the first CardDAV sync incorrectly seeing existing ETags in mailsync.

- Fixed IMAP IDLE to process `VANISHED` notifications sent by FastMail (and possibly other providers).

- Fixed folder priority logic that was incorrectly applied to non-iCloud accounts in mailsync.

Improvements:

- Added support for the stnadard biographies / notes field on contacts. (#2621)

- Rearranged the thread context menu to reduce accidental destructive actions. (#2620)

- Added an empty state to the calendar when no CalDAV accounts are connected. (#2625)

- The draft window now uses the message subject as the window title.

- Improved read receipt tracking pixel reliability. (#2613)

- Improved mail rules robustness and fixed condition evaluation bugs. (#2616)

- Added VTIMEZONE to created calendar events so they are created on Yahoo in the correct timezone.

- Enabled CalDAV discovery to support Fastmail, Yahoo, and other providers in the upcoming calendar.

- On Windows, the app icon is now a rounded square to better fit with Windows 11 design guidelines.

Developer:

- Replaced CSS-based platform hiding with React conditionals in preferences. (#2614)

- Removed subpixel-antialiased font smoothing overrides. (#2618)

- Added `syncInit` to main-calendar to eliminate a 2.5s startup delay. (#2606)

## 1.17.4 (2/11/2026)

Features:

- Added Agenda view to the calendar for chronological event browsing. (#2592)

- Added Linux Do Not Disturb detection for notification suppression. (#2595)

- Added Windows jump list and badge icon desktop integration. (#2594)

- Added ARM64 (aarch64) Linux build support. (#2601)

- The selected calendar view now persists across sessions. (#2600)

Bug Fixes:

- Fixed support for Wayland - window activation context is now handled gracefully. (#2599)

- Fixed the app's system tray icon appearing as three dots (•••) at launch on Ubuntu 25.

- Fixed summary notifications: broken Windows toast URLs and race condition. (#2597)

- Improve Yandex account sync by ignoring their XLIST implementation, which is known to be buggy.

- Fixed mutex re-entry locks during exception handling in mailsync that could be hit if a network disconnect caused both sync workers to throw at the same time.

- Reverted IDLE error suppression that caused sync issues.

Improvements:

- On Linux, default to thin window framing with hamburger-style right menu. (#2604)

- On Linux, added dark/light system tray icon support. (#2602)

- Improved JS algorithm performance using Map/Set for better collection handling. (#2596)

- Enabled support for custom config directory path. (#2587) Thanks @DerDemystifier!

- Added missing release info in appdata. (#2586) Thanks @ychavoya!

Developer:

- Updated node-abi to 3.87.0 and added support for prebuilt better-sqlite3 binaries. (#2598)

- Signed native .node addon files for Smart App Control compliance. (#2589)

- Fixed RPM packaging dependencies for Fedora 43 and openSUSE compatibility. (#2590)

- Fixed openSUSE CI test and RPM post-install scriptlet issues. (#2591)

## 1.17.3 (1/31/2025)

- Updates the .deb package dependencies to address Ubuntu 25 (libtidy58 replaces libtidy5deb1) and Linux Mint 22 (libcurl4t64, libgtk-3-0t64 instead of libgtk-3-0) installation issues.

- Fix issues sending email on Windows caused by missing SASL libraries in some scenarios.

- Screenshot mode now blurs the content of your emails as well (Thanks @cheack!)

- The `Spanish - Latin America` (es_419) translations have been verified (Thanks @MiguVT!) and we've used the latest LLMs to update machine translations in other language files that were many years old.

### Developer:

- We added Ubuntu 25 and Linux Mint to the automated installation checks in Github Actions to ensure the .deb file installs correctly on these distributions.

- The Mailsync post-build checks in Github Actions (on Mac, Windows, Linux) now authenticate against smtp.gmail.com in addition to establishing an SMTP SSL connection to verify that the SASL libraries are present in the distribution. (To prevent the Windows SMTP issue from ever happening again...)

## 1.17.2 (1/24/2025)

Features:

- Calendar now includes a Day View for more detailed scheduling. (#2573)

- Calendar events can now be edited and synced back to the server. Drag events to reschedule them, or double-click to edit details. (#2574)

- Mailspring now supports one-click unsubscribe using email headers (RFC 2369/8058). When an email includes unsubscribe headers, a link appears to quickly unsubscribe. (#2576)

Bug Fixes:

- Fixed a race condition in category pickers (folder/label selectors) that caused the search input to lock up. (#2580)

- Fixed composer input lag where Enter and Backspace keys sometimes required multiple presses. (#2578)

- Fixed Office365 OAuth authentication issues caused by an origin header. (#2579)

- Fixed RSVP calendar event handling bugs and improved RFC 5546/6047 compliance. (#2575)

- Fixed missing mailsync dependencies in Linux packages.

- Fixed disappearing emails on iCloud accounts by disabling QRESYNC.

- Fixed network error handling during CardDAV/CalDAV discovery.

- Fixed HTTP 406 errors during CardDAV/CalDAV discovery on Yahoo accounts.

- Fixed in-reply-to header parsing on iCloud accounts where spam messages contain garbage values.

- Fixed Yandex account sync error handling.

Improvements:

- Screenshot Mode now supports non-Latin characters. (#2577) Thanks @cheack!

Developer:

- Added GitHub Actions checks that verify Linux artifacts install and run correctly on Ubuntu, Fedora, and Arch Linux.

- Removed unused Grunt tasks and cleaned up the eslint task. (#2569)

- Windows mailsync dependencies moved to vcpkg for OpenSSL 3.6, latest libcurl, iconv, libtidy, libxml2, and sasl2.

- Added openSUSE Tumbleweed to mailsync CI tests.

## 1.17.1 (1/15/2025)

Bug Fixes:

- Keyboard navigation in Mailspring's thread list has been fixed!

- On Fedora, the libtidy dependency is more broadly specified to support both soname versions (libtidy.so.5 or libtidy.so.58)

We're aware of issues with Wayland support for some Linux users and are investigating how to handle these scenarios better, since Wayland became the default for Electron apps in September.

## 1.17.0 (1/14/2025)

This is Mailspring's biggest update in a while!

The "infinite sync bug" that impacted iCloud accounts has been fixed, and we reviewed and applied many other patches to Mailcore and libetpan to improve mail sync.

This release includes significant security updates - Mailspring now uses the system-bundled sasl2, ssl, crypto and curl libraries on all Linux platforms, and the UI has moved to the latest version of Electron. (On Linux, Electron 39 also brings native support for Wayland!)

This release resolves issues with spellcheck on Windows, and also adds support for Windows toast notifications with inline actions.

Bug Fixes:

- On Windows, the Start Menu integration has been updated for Windows 11 and the "default mail client" option now links directly to Mailspring's page in Windows Settings.

- On Windows, `mailto:` link handling no longer breaks due to a launch argument parsing issue.

- On Windows, spellcheck now works correctly by using the DOM spellcheck attribute with typing debounce. (#2535)

- On macOS, notifications now correctly respect Do Not Disturb settings. (#2525)

- On macOS, Mailspring can now correctly create and delete the LaunchAgent file for launch on startup. (#2509)

- On Linux, the tray icon no longer shares an ID with other Electron apps. (#2529)

- On Linux, native Wayland support is now enabled in the Snap package. (#2527)

- The "Message Clipped - Show All" window no longer has encoding issues. (#2526)

- "Download All Attachments" no longer incorrectly renames files with hyphen-number patterns. (#2531)

- Additional safeguards have been added to attachment preview generation. (#2523)

Localization:

- Hungarian is now a manually verified language!

- Brazilian Portuguese (pt-BR) translation has been updated. (#2504, #2506)

Developer:

- Mailspring now uses Electron 39, Chromium 140, and Node.js 22 for improved performance and security.

- Mac, Windows, and Linux builds are now managed entirely with Github Actions, and new Github Actions for mailsync verify that the Linux binary is portable and runs on Ubuntu, Fedora, and Arch Linux.

- TypeScript has been upgraded from version 3 to version 5. (#2547)

- React has been upgraded from 16.6.0 to 16.9.0. (#2545)

- Windows builds now use GitHub Actions instead of AppVeyor. (#2524)

- Many dependencies have been upgraded to address npm audit issues, including better-sqlite, uuid, ical.js, juice, lru-cache, snarkdown, and node-emoji.

Sync Improvements:

- Fixed multiple memory leaks, race conditions, and potential deadlocks following an in-depth automated code review.

- Fixed CardDAV to avoid re-discovering address books on every sync.

- Fixed SMTP EHLO/HELO with IPv6 addresses on Linux.

- Fixed handling of empty IMAP parts from Outlook.com servers.

- SQLite has been upgraded to the latest version.

- Fixed Windows build compatibility with strptime and timegm functions.

Calendar Preview:

- The Calendar preview now includes a full month view with day, week, and month navigation.

- You can now search for events in the calendar.

- Dragging calendar events will soon update their time, making it easier to reschedule items.

- CalDAV sync now supports calendar colors, recurring events with exceptions, and smart rate limiting for 429 responses.

- CalDAV now uses ctags to skip unnecessary syncs when calendars haven't changed.

- Fixed CalDAV crashes on Gmail accounts when parsing privilege-set.

## 1.16.0

- Thunderbird-style Autoconfiguration (#2493)

- Fix in-app previews for PDF attachments on Windows / Linux

- Update and improve zh-TW Traditional Chinese locale (#2498)

- Update Czech translation (#2500)

- snap: Use core24 as base (#2497)

- Change lsb-core-noarch to be an optional dependency in the RPM package. (#2503)

- Fix a few misc application errors logged to our reporting service

- Upgrade to Electron 37.2.2 - Chromium 138, V8 13.8, and Node.js 22.16 for faster JavaScript execution and better email rendering.

## 1.15.1

This is a patch release that resolves several user-reported issues. Thank

- On Windows, notifications could not appear because of an issue checking Windows "Quiet Hours" settings

- Dragging and dropping file attachments to the composer or the signature editor resulted in a path error.

- On Windows, you may need to install Language Packs for some languages to be available for spellcheck, and this no longer causes an error.

- The RPM build no longer generate build_id links to prevent conflicts when installing multiple Electron apps.

## 1.15.0

Happy 2025! This version of Mailspring upgraedes the app to Electron 33 and Chromium 130, ensuring the latest upstream bug fixes, security patches and improvements are available in the app.

- macOS 10.15 (Catalina) is no longer supported. macOS 11 (Big Sur) or later is required.

- We are considering dropping Ubuntu 16, Ubuntu 18 and other Linux releases >6 years old. If this would impact you, please let me know at ben@foundry376.com! It's getting harder to build a mailsync binary because our CI services are dropping support.

Fixes:

- Mailspring now conforms to the AppStream metainfo standard. Thanks @mischkl!

## 1.14.0

This version of Mailspring includes several improvements:

- Mailspring now connects to Outlook accounts using OAuth.

- The `autoconfig` database used to identify your IMAP and SMTP settings automatically has been upgraded to reflect changes in provider settings.

- On Windows and Linux, previewing attachments is more robust and works with a wider variety of files. These attachments also have rendered previews in the message view.

- Mailspring allows you to add Medium, GitHub and YouTube links to email signatures created in the app. (#2484) Thanks @sudeephazra!

- Subject lines no longer overflow if they contain single long words (#2485) Thanks @probablykasper!

Developer:

- Mailspring now uses Electron 30, a recent supported release based on Chromium M124 - thanks to @Phylu for lots of PRs and manual testing that helped us move up three years of versions (v17 => v30) in the last 12 months!

- The Changelog now mentions security contributions by Positive Technologies, Payatu, and Sonar in v1.13.3.

## 1.13.3

Happy new year! This is a small update to Mailspring with a few important changes:

- On macOS, long-pressing a key to show it's available subtitutions (eg: `e` to see `é, ê, etc.`) now works properly in the email composer. Sorry for the delay fixing this issue, for many non-english speakers on macOS we know it's a core part of your email workflow.

- We now escape subject and participant names in the print modal, ensuring that they render properly for printing. Thanks to Andrialdy R for identifying and documenting a related vulnerability.

- We now use DOMPurify to sanitize the content of HTML emails for display. DOMPurify is maintained by a team of security-oriented web engineers and will ensure Mailspring protects you from the widest possible range of XSS attacks and exploits. Thanks to Yaniv Nizry of [Sonar](https://sonarsource.com) for identifying and reporting weaknesses in our old sanitizer.

- As part of the DOMPurify change, Mailspring now supports a smaller range of links in emails (https://, tel://, mailto:// etc). Thanks to Vaibhav Rajput and Prajyot Chemburkar of [Payatu](https://payatu.com/) for reporting that smb:// links were previously allowed and useful in triggering exploits.

## 1.13.2

This is a patch release that fixes several issues:

- Composition events in Mailspring's composer should work as expected. (Typing modifier keys, such as Option-E followed by E to create É)

- The composer warn about several more invalid recipient errors correctly (thanks @Phylu!)

- Dark-mode tray support on Windows has been improved with new icons (thanks @Phylu!)

- The Linux Snap build no longer requests extraneous permissions (thanks @3v1n0!)

## 1.13.1

Mailspring 1.13 now runs on Electron 22, completing a migration process we started in 1.12.0!

If you are upgrading from an old version of Mailspring, download and run 1.12.0 first before installing this version. We've moved from keytar to Electron's safeStorage API for securely storing your email passwords, and version 1.12.0 will perform a migration ensuring your passwords are transitioned.

If you're using the snap version of Mailspring, you may find that Mailspring forgets your passwords when you upgrade. I'm very sorry for the hassle this causes - issues with snap containment in version 1.12.0 caused Mailspring to lose many user's passwords during the upgrade process. If this applies to you, you may see password errors and need to:

    Visit Preferences > Subscription and click Setup Mailspring ID and sign back in to your Mailspring
    account. (You should see an alert at launch that will remind you which email address you'd used
    for your Mailspring ID)

    Visit Preferences > Accounts and re-authenticate any accounts shown in red that are having
    connection difficulty.

## 1.12.0 (10/09/2023)

Features:

- The Windows tray icon styles have been improved, and a new option allows you to opt-out of the red icon style. (Thanks @Phylu)

- Mail rules now support filtering based on the "Reply-to" header. (Thanks @Phylu)

- The "Snooze" UI now allows you to type "600" as a shortcut for for "6:00". (Thanks @ChocoTonic)

Bug Fixes:

- The snooze label is less ambiguous and includes the month and year. (Thanks @Phylu)

Localization:

- British english localizations have been added. (Thanks @danbishop)

- Traditional chinese localizations have been greatly improved. (Thanks @PeterDaveHello)

Developer:

- Mailspring now stores your mail secrets using Electron SafeStorage instead of the deprecated Keytar library thanks to updates by @Phylu. This will allow us to move to a newer version of Electron soon!

- The Snap package now uses core22 and the `gnome` extension. (Thanks @soumyaDghosh)

## 1.11.0 (07/28/2023)

Features:

- The "Move to Folder" menu action allows you to press Tab or the "→" key to complete the name of the highlighted folder, which makes it easier to complete a path in long folder hierarchies.

- Mailspring now properly identifies and formats quoted text from Yahoo and AOL email. (Thanks @nzayatz14)

- On MacOS, the Mailspring icon in the dock now allows you to compose a new message from the context menu. (thanks @Naroh091)

- Mailspring's menu bar icon is now red for new mail and blue for unread mail, which makes it easier to spot a new message that needs attention. (#2433, thanks @marivaldojr)

Bug Fixes:

- Contact sync no longer crashes when a contact has no display name (thanks @ww-daniel-mora)

- The help menu now offers the standard MacOS "menu search" feature (Thanks @probablykasper)

- Colons are allowed in URLs and no longer break Mailspring's link highlighting. (thanks @choptastic!)

- The email preview is no longer in some cases in vertical layout (thanks @glenn2223!)

- Updated Italian translations (thanks @andy00087!)

Developer:

- Mailspring now uses a more restrictive Content-Security-Policy that includes `object-src none; media-src mailspring:; manifest-src none;`. If your plugin packaged media such as sounds, you may need to reference them via the mailspring:// URL syntax (ala 2b75347c) (Thanks to Igor Sak-Sakovskiy of [Positive Technologies](https://www.ptsecurity.com/ww-en/) for a related vulnerability report.)

## 1.10.8 (12/29/2022)

_Happy new year! Thanks for your continued support - we're celebrating five years of open-source and the 60th Mailspring release!_

Features:

- You can now drag-to-resize inline images in the composer! (Thanks @glenn2223!)

Bug Fixes:

- Launching Mailspring after a long time no longer causes the app to crash trying to show the vacuum UI. (Thankfully these changes do complete, so this error is recoverable.)

- Mailspring no longer shows "0pm" at 12pm / noon in some scenarios. (Thanks @glenn2223!)

- Updated Italian translations (thanks @andy00087!)

## 1.10.7 (11/21/2022)

- When creating a new IMAP + SMTP account, Mailspring sends a test message through the SMTP gateway to yourself, instead of attempting to send the message to an invalid address.

- When clicking "Unsubscribe", Mailspring verifies that the unsubscribe URL in the email will open in your default web browser.

- Composer recipient warnings are now optional. (Thanks @arhanjain!)

- The "and X more" display in message contacts no longer includes a stray `$` (Thanks @timdorr)

## 1.10.6 (10/10/2022)

Features:

- The send later delay can be skipped by clicking the new `Send now instead` button (localization required)

Changes:

- Mailsync now requests fewer emails at a time, fixing compatibility issues with large Office365 accounts. (Thanks @BrandonGillis for extensive testing of this change!)

- Inline image "cid:" references may appear only in `<img src=“”>`, and may not appear elsewhere in message bodies. (Thanks to Igor Sak-Sakovskiy of [Positive Technologies](https://www.ptsecurity.com/ww-en/) for this vulnerability report.)

- Mailspring uses iframe sandboxing to disallow interactivity in message bodies, in addition to santizing loaded HTML down to a strict list of tags and attributes.

- Fixes a rare ResizeObserver error loop caused by messages resizing as they're unmounted.

- Mailspring's Flatpak version number has been updated.

- The Brazilian Portuguese translation has been reviewed and refined by @matheusreich (#2429)

- Fix the vertical overflow bug (Community - 3507) (Thanks @glenn2223! #2423)

- Fix `[Message Clipped - Show All]` link (Thanks @glenn2223! #2426)

- The message participant list is easier to interact with, thanks to several adjustments by @glenn2223! See https://github.com/Foundry376/Mailspring/pull/2425 for more details.

- The "Recent Emails" content in Mailspring's sidebar now displays the weekday and time (eg: "Mon, 10:15") and shows 5 days of emails rather than 2.

## 1.10.5 (8/10/2022)

Changes:

- Fixes a critical issue with the app crashing for Spanish users due to an error in the localization files.

- Czech translation has been improved (Thanks Ivo Šmerek!)

- Users with Apple Silicon Mac devices will receive the Arm64 build automatically when 1.10.6 is released.

## 1.10.4 (8/9/2022)

This release updates Mailspring to address a recent Google policy change and fixes email sync with Gmail accounts. This release also moves Mailspring to 64-bit on Windows (Thanks @ronymesquita), and adds an Apple Silicon build for M1 and M2 Macs, dramatically improving performance on those machines. (It's super noticeable!)

Changes:

- Spanish translation has been improved (Thanks @EdR13!)

- When connecting an Office365 account, you're now prompted to choose an email account on the web. (Thanks @fanrenng!)

- Mailspring now uses longer-lived Office365 credentials, eliminating the need to sign back in to your account periodically. (Thanks @fanrenng)

- Linux sendto functionality has been fixed to correctly handle electron internal options (#2409) (Thanks @Phylu!)

## 1.10.3 (4/14/2022)

This release fixes several important issues and moves Mailspring to Electron 18:

- Fix the show original functionality by correctly electron/remote (Thanks @Phylu!)

- Adjust text when messages are hidden after being moved to trash or spam (Thanks @Phylu!)

- Upgrade electron to 18.0.1 and windows-quiet-hours to 2.0.0 in order to fix notifications on windows (Thanks @Phylu!)

- Fix spellchecking by adjusting languages based on the supported hunspell languages (Thanks @Phylu!)

- Updated some wrong auto translations to Spanish (Thanks @Javiermartingonzalez!)

- Fix login to Office 365 Accounts (Thanks @Phylu!)

## 1.10.2 (3/29/2022)

This release fixes an issue with Mailspring's quicklook implementation that surfaced yesterday and could allow for remote code execution using specially crafted attachments. Thanks to `posix` for reporting the issue and @Phylu for the fix.

- This release also improves Mailspring's Turkish localization (Thanks @emintufan!)

## 1.10.1 (3/12/2022)

This release fixes a critical issue in 1.10.0 that caused the app to fail to launch on Windows. This was caused by upstream changes to our AppVeyor build pipeline that changed the default compilation architecture from ia32 to x64 on Windows. We're sorry it took so long to track this down!

- Fixes the "View License" menu item on Windows (Thanks @Phylu!)

- References to "You" in Mailspring now include the label of the relevant account anytime more than one account is present. (Thanks @Phylu!)

## 1.10.0 (2/28/2022)

This release moves Mailspring from Electron 8 to Electron 14 thanks to the hard work of @Phylu and other community members! 🎉 This brings Wayland support on Linux and many performance and security improvements.

- This will allow Mailspring to ship Universal builds for MacOS ARM machines!

- Mailspring now uses the system spellchecker more directly - on MacOS, the spellcheck language is auto-determined as you type.

- We have temporarily removed the ability to reply directly from notification toasts on MacOS, pending futher support for it in Electron.

**Features:**

- The Mailspring snapcraft distribution now loads using LZO, which significantly improves launch performance. (Thanks to @kz6fittycent)

- Mailspring now skips "All Mail" when syncing Protonmail accounts which prevents messages from thrashing between folders and consuming significant CPU. (Thanks to @bl00mber and others!)

- Mailspring now defaults to SSL / TLS on port 465 for SMTP, per RFC 8314 (Thanks to @slokhorst)

- We now go back to inbox after "Remove and show next/previous" for last email (Thanks to @nino)

### 1.9.2 (9/5/2021)

**Features:**

- ProtonBridge integration is now possible thanks to #2323 (Thanks @bl00mber!)

- You can create mail rules that forward your emails from **Preferences > Mail Rules** (Thanks @stanvanrooy!)

- Snoozing now has a shortcut! `h` in the Gmail keybindings, `Ctrl-H` and `Cmd-H` for other configurations. (Thanks @avelino!)

**Fixes:**

- Signature image upload is correctly disabled if you are signed out of Mailspring ID since we can't store your assets in a GDPR-compliant way without authentication.

- Mailbox permalinks continue to work outside of the thread-sharing plugin

- Strange layout bug for trash / spam folders on vertical layout has been fixed

- The "Mark as spam" keyboard shortcut is now configurable from Preferences > Shortcuts

- Launching Mailspring in the background on startup now works correctly on macOS.

**Localization:**

- German and Czech localizations have been improved and the app has been fully localized into Turkish! (Thanks to @SiderealArt, @emintufan and @Phylu)

### 1.9.1 (4/16/2021)

**Fixes:**

- Mailspring no longer closes after you link your first account if the system tray has not been configured.

- Mailspring's connections to its database no longer time out (causing the red account warning) while syncing more than ~4 accounts, thanks to an updated build of SQLite.

Thanks to everyone for reporting these issues and contributing the information we needed to track them down!

### 1.9.0 (4/13/2021)

**Features:**

- Mailspring no longer requires a Mailspring ID! You can opt-out in the app's setup flow and connect your email accounts without first creating a Mailspring ID. Doing so disables features that require paid APIs and cloud data storage (send later, read receipts, etc.), but you can opt in and create an account at any time from Preferences > Subscription.

- Mailspring has moved to Discourse for bug, feature, and issue management, and the app now links to resources in the community instead of Zendesk! (#2263)

- A third display mode allows you to vertically stack the inbox and message panes! (#2243)

- Preferences > General now allows you to choose "Send and Archive" as the default send behavior (#2295)

**Fixes:**

- On Linux, a new desktop action allows you to compose new e-mail #2276

- Emails with an unsubscribe link now display an unsubscribe option above the message body (#2275)

- Closing the main window when the system tray / background notifications are disabled quits Mailspring (#2279)

- Portguese, Korean, and Czech are now verified localizations, thanks to @smarquespt, @Indosaram and @BlueManCZ!

- "Run on Startup" UI state is now persistent #2265 (#2266) (Thanks @codemouse92)

- The tray icon does not appear multiple times on linux (#2262) (Thanks @Phylu)

- Decrease container minWidth to allow window to snap to half a screen (#2283)

- Background start now works in maximized mode (#2259)

- Select all keyboard shortcuts now match your OS as well as the shortcuts template (#2260)

- A new menu item allows you to "Mark All as Read" in one action (#2164)

- Handle nautilus-sendto links (#2291)

- The subject header now appears in expanded message view (#2293)

- Messages containing large blocks of machine-generated text (eg adaptivecards) no longer take forever to display.

- Emails with reminders now display the "header toggle control" in the correct position.

**Developer:**

- Mailspring now uses Electron 8.5.5 which includes performance improvements and security patches.

- "Toggle Localizer Tools" has been removed, please use PRs to submit localizations!

### 1.8.0 (1/19/2021)

**Features:**

- You can now choose a color for each account in Preferences > Accounts and conversations in the unified mailbox are colorized! (#2240, thanks @Phylu)

**Fixes:**

- The search bar's placeholder text now reflects the accounts you're viewing (#2252, thanks @Phylu)

- The "equal to" mail rule logic now supports matching against empty strings (eg subject = "No Subject") correctly (#2254, thanks @Phylu)

- Updated Turkish, Bengali, Chinese, and French translations (thanks @emintufan, @EwenQuim, @Aftabuzzaman and @johnpoint)

- Support for pasting files sent in the text/uri-list format or as a secondary pasteboard item (@akdor1154)

- Autofill for the Hostinger email provider (@merkys7)

- The Yandex connection screen now includes instructions to enable IMAP #2111

- The event header that appears when an email contains an ICS attachment now shows the correct timezone. #2093, #2255

- On Linux, Mailspring no longer specifies `python` or `git` as package dependencies unnecessarily.

**Developer:**

- Mailspring now uses Electron 4.2.12 in preparation for a jump to Electron 8+.

### 1.7.8 (5/24/2020)

**Fixes:**

- Resolves a critical SMTP connection problem on Linux for Office365, manually configured Gmail, and other accounts that used the LOGIN SMTP authentication mechanism. #1996, https://github.com/cyrusimap/cyrus-sasl/pull/613

- Plain text messages using a multipart MIME structure with one or more attachments now render correctly as plaintext.

- "Sync Mail Now" is displayed in Preferences > Shortcuts so it's easier to map it to a custom shortcut. #1941

**Developer:**

- Mailspring now uses CSS properties on `mailspring-workspace` to set the height of the thread list and other key components so themes can customize them! See #2004 for details and thanks to @sergeystoma for this improvement!

### 1.7.7 (5/20/2020)

**Fixes:**

- Mailspring now ships with OpenSSL-1.1.0f on Windows and Linux, which resolves connection issues with Yahoo and other IMAP providers that recently began requiring newer SSL / TLS features. #1974

- When testing IMAP auth, mailcore and libetpan debug logs are included in the "Detailed Log" output, which will make the above easier to track down in the future. #1974

- On Windows, pasting CRLF delimited plain text does not result in newlines being lost. #1756

- Mailspring no longer fails to connect to SMTP servers on older Linux distros (Ubuntu 14, etc.) that do not have `realpath` installed. #1974

- Groups of more than 999 contacts no longer cause “sqlite too many variables” errors during contact sync. #1951

- Google token expiration via password reset is handled properly and presents as an authentication error and not a connection error.

- When replying to plain email using the rich editor, quoted plaintext is converted to HTML #1853

**Developer:**

- On Windows, we ship the mailsync pdb files so stack traces viewed in the sync logs have function names for easy reporting / triage.

- Contact and calendar sync issues no longer halt email sync under any circumstances. We will continue to improve the quality of calendar sync, but want to ensure an uninterrutped email experience.

### 1.7.6 (4/21/2020)

**Fixes:**

- When re-authenticating existing from Preferences > Accounts, Mailspring no longer gets stuck displaying the settings window in some scenarios.

- When applying templates in the composer, Mailspring correctly clears the styling of the first line of your draft.

- When switching signatures in the composer, Mailspring no longer mangles your draft content in some scenarios.

- In the composer, `Select-all` + `Delete` no longer fails to delete your text if the very last block of your message is your signature.

- In the composer, undoing past the end of your "undo history" no longer removes focus from the editor.

- Mailspring now autolinks URLs that contain multiple `?` in the query string correctly.

- Mailspring uses relative URLs for it's own assets, so the filesystem path to the application can safely contain characters like `#` and `?` safely. #1366

- When messages must scroll horizontally, we add 20px to the computed height to account for the scrollbar and avoid clipping the last line of text. #1762

- Fixes an occasional issue that could cause the people sidebar to become blank if the user's LinkedIn handle was malformed. #1909

- A new button in Preferences > Accounts allows you to quickly retrieve + copy the last ~50 lines of your sync logs, making it much easier to collect information we need for debugging.

### 1.7.5 (4/16/2020)

**Features:**

- Search now supports the `NOT` operator as long as there is a positive search term. (ex: `in:inbox NOT is:unread`) #1605

**Fixes:**

- A major issue has been resolved that prevented IMAP accounts (including Yahoo, Yandex, etc.) from being connected correctly. I'm sorry it's taken so long for this patch to be released. Thanks to @Kozzi11 for the fix and everyone for helping to track down the bug. #1868

- Disabling image autoloading now works consistently and also prevents requests for external stylesheets and web fonts that could be used for tracking.

- Mailspring no longer gets "stuck" creating all drafts and replies in plaintext in some cases. #1894

- Localizations have been improved for Simplified Chinese and Russian (Thanks @anthonywong, @raven-kg), and @dvomaks added a Ukranian translation! All three have been added to the "verified localizations" list so they're easier to find in the language dropdown.

- If your machine's hostname contains spaces, Mailspring will strip them when identifying itself to SMTP servers to avoid being rejected in some cases. If it cannot determine your hostname it will fall back to your IP address similar to how Thunderbird works. #1808

- Deleting a "Found in Mail" contact from a CardDAV account (Fastmail, etc.) no longer causes sync to crash. #1722

- On Linux, Mailspring now depends on python2 for Ubuntu 20.

- On Linux, Mailspring's lists itself as a "Mail Client" rather than saying "Mailspring Mailspring" (Thanks @@SaeedBaig)

- When downloading attachments, Mailspring will not overwrite files in the selected folder and will choose unique names for attachments with the same name. #1901

- The LinkedIn URLs in the contact sidebar no longer contain duplicate `in/in/` fragments in some cases. #1875

- In the composer, lines containing a single space or starting with a single space are now preserved upon sending. #1874

- Sent mail reminders look better in the ui-dark theme and returning to the reminders view after clearing the last reminder no longer causes a crash. #689

### 1.7.4 (2/24/2020)

**Features:**

- Mailspring has been approved for read-write access to the Google People API and you can now manage contacts in Google accounts! Mailspring will ask you to go to Preferences > Accounts and click "Re-authorize" to grant access to this additional permission before editing contacts.

- We no longer use `is-online` and DNS checks to verify that the app is online. Instead, Mailspring checks that it can reach your actual IMAP / SMTP mail servers. #1357, #1731, #1123

- Mailspring now supports plaintext mail display and composition! It can be enabled via a new setting, or for a single draft by holding Alt/Option when creating it. Most composer features are disabled in ths mode - for more information, check out https://github.com/Foundry376/Mailspring/issues/52#issuecomment-588627578.

**Fixes:**

- Mailspring now prompts you to confirm that you'd like to delete folders and labels. #1785

- When pasting a table from Excel or other forms of HTML that use `<style>` tags, Mailspring inlines the CSS and preserves it better in your message. #1773

- Adding and removing accounts no longer dismisses the app's preferences. #1684

- The performance of the composer has been greatly improved when there are a large number of recipients.

- The "Never Translate German" dialog and other modals no longer freeze the app on some platforms #1685

- Calendar attachments with times like "2019-11-12T::" are now rendered properly in the conversation view.

- The Russian, Chinese, Latin American Spanish and French translations have been improved (thanks @araven, @keyduq, @laichiaheng, and @raven-kg), and the entire app has been localized into Galician thanks to @markoshorro!

- Mailspring no longer crashes with a concurrency issue in some scenarios trying to launch sync on Linux.

- Scheduling reminders, etc. across the DST boundary now works properly in Brazil, which stopped using DST in 2019. #1767

- The default shortcut for deleting an empty draft is now Ctrl/Cmd + Escape, which works within the text editor. #1776

- Mailspring's email address autolinking no longer includes some UTF-8 control characters (most notably &nbsp;) in the email address link. #1796

**Misc:**

- You can now type IMAP configurations with a port number that starts with a default (eg: 2525 for SMTP). #1702

- You can now select text in the contact sidebar (URLs, bios, addresses, etc.) to copy/paste it.

- Preferences > Shortcuts is now split into two columns on wide displays.

- Mailspring is now automatically notorized for macOS Catalina

### 1.7.3 (2/24/2020)

The 1.7.3 release was broken because of Apple's February 2020 changes to macOS codesigning / "hardened runtime" requirements.

### 1.7.2 (10/22/2019)

**Fixes:**

- Resolves some scenarios that caused calendar and contact sync to crash during service autodiscovery, unnecessarily stopping email sync.

- You can now add Instagram handles to your email signatures (Thanks @piotrzarycki!)

- When switching layout modes, Mailspring clears the selection to avoid an immediate mark-as-read #1679

- On macOS, you can now use the Ctrl key as a modifier for shortcuts defined from the Preferences > Shortcuts screen. (#1678)

- The app's licenses file can now be viewed on Windows.

### 1.7.1 (10/14/2019)

This is small patch release addressing #1659 (conversation list gets stuck in the "loading state") and #1660 (mailsync crashes when syncing some Google Apps for Business account).

### 1.7.0 (10/13/2019)

Features:

**Incoming Message Translation**: Mailspring now offers to translate emails you receive in other languages. When you choose to translate an email, Mailspring sends the text of the message to a translation service (currently Yandex) and displays the result. Free users can translate up to 50 messages a week - Mailspring Pro removes the limit and allows you to "Automatically Translate" all messages in particular languages.

- Note: We're waiting on Google to approve Mailspring for access to the "Read-write Contacts" Oauth scope, so Gmail accounts will be read-only until ~December 2019.

**Contact Management**: Mailspring now includes a full-featured address book available from the `Window` menu! You can create, update, and delete contacts and contact groups in connected Google and CardDAV-compatible accounts (iCloud, FastMail and others.) Mailspring also allows you to turn off automatic suggestions based on your sent mail, and delete individual contact suggestions. When composing an email, you can now type the name of a group to insert all of the contacts in that group as recipients.

Fixes:

- Mailspring now displays unread mail notifications reliably, fixing a race-condition that occurred when new messages were synced too fast. #1467

- You can now re-order your email acccounts via drag and drop in Preferences > Accounts. #1577

- Mailspring always displays non-inline image attachments as files in the composer. Previously they looked identical to inline images. #1653

- The French, Slovenian, Portuguese, German, Tamil, and Chinese translations have been improved. (Thanks struk3lj, @matheusreich, @danopz, @Cortys , @mpetitjean, @singer233, and @lizzards!)

- Mailspring does a better job removing quoted text formatted by very old versions of Outlook.

- Mailspring no longer freezes when you type a link with a "#" (hash character) and then press return.

- On Linux and Windows, the system tray no longer turns blue whenever the app's window is hidden. #1467, #1017

- A new option in Preferences > General allows you to disable the shortening of recipient names. #515, #505

- A new option in Preferences > General allows you to expand message headers by default. #1521 #1525

- Mailspring's icon now appears square in the Windows Start menu.

- You can now dismiss Mailspring's upgrade prompt on Linux. #1514, #913

- Social links in Mailspring's sidebar now properly contain the www. prefix when required. #1559

- You can now type date shorthands (eg: "2d" or "2w") into the snooze date picker. #1621

Developer:

- On Debian Linux, we suggest rather than require gnomekeyring #998

- The (broken) plugin template has been removed - the starter for a Mailspring plugin is now located at https://github.com/Foundry376/Mailspring-Plugin-Starter #1645

### 1.6.3 (7/1/2019)

Fixes:

- Drag and drop of files into the composer and drag and drop of threads into folders / labels in the left sidebar now works as expected in all cases. #1533, #1534

- When typing in Japanese or another language that uses composition events / IME, the composer now always commits your text when the composition dropdown is dismissed. #1531

- A small "download" icon on the event header displayed in calendar emails allows you to download the underlying ICS file. #1547

- Resolves top issues reported via our automated error collection, including several problems causing instability in the composer.

- Right clicking an image or file attachment now gives you contextual menu options to save, open or preview the file. #1548

- You can no longer select a Label as your Gmail "Trash" folder. This was the root cause of several crashes and is not really conceptually supported by Gmail.

- Mailspring now warns when loading plugins that have not been compiled to JavaScript ahead of time. (We no longer ship TypeScript + Babel because relying on a specific verison is problematic and they are 30+ MB)

### 1.6.2 (6/18/2019)

Highlights:

- Mailspring now allows you to RSVP to calendar events directly from your inbox. Messages with .ics attachments or text/calendar mime-parts are displayed in a nice expanded format. The Calendar preview is back and more features are coming soon!

- A new menu option, "Copy Mailbox Permalink", allows you to generate a `mailspring://` URL for a thread. Clicking this link from another application opens the thread in Mailspring. Note: this is separate from thread sharing (public links) and only works on computers with the account synced.

- The composer is faster, more reliable, and uses significantly less RAM over time thanks to a new version of the SlateJS text editor. You can also drag and drop selected text and drag/copy/paste inline images. #1446, #578, #727, #773, #950, #1211, #1437

Improvements:

- The message viewer and the composer now stretch the full width of their panels by default. To get the old behavior back, enable "Restrict width of messages to maximize readability." in Preferences > General. #251

- Mailspring now supports snapcraft on Wayland properly. #1517 - thanks @e3b0c442!

- In dark themes, copy-pasting text out of an email into the composer will no longer transfer the text color if it's the theme default. #1053, #1309, #641, #1290

- The "Attach File" button has moved from the right to the left side of the composer's bottom bar, making it less likely that you'll tap the "Delete Draft" icon by accident. #1508

- Open tracking now correctly filters out your own tracking pixels so viewing emails doesn't trigger notifications. (This was a regression in a recent release.) #1494

- The "has: attachment" query now works when combined with other queries and search strings. #1480

- Sender name validation ("Are you sure you want to send addressed to 'Ben'?") now supports hyphenated names correctly. #1445

- On Linux, Mailspring handles icon themes without context keys properly. #1467

- The Dutch and Czech translations have been improved - thanks @mathiasbosman and @stepa0648!

- Mailspring displays a confirmation dialog before resetting accounts and settings. #1486 - thanks @joaolongo!

- Mailspring now warns if a permission error prevents it from updating it's macOS launch-on-start settings. #1493

- Incoming attachments without names are now given default names with file extensions inferred from their content type. #1487

- Mailspring no longer displays some HTML messages with specific styles at a height of 0px. #1496

- The color picker in the composer now includes a thin border so it's easier to see in all themes. #645

- When copy-pasting out of the composer into a plain text destination, newlines and whitespace are preserved in your text and composer copy paste is generally more reliable. #1457, #803

- Creating a signature with a `<style>` tag in it no longer applies the styles to the entire application window - style elements are now converted to inline styles in signatures. #964

- On Windows, the font dropdowns in the composer no longer appear white-on-white in dark themes. #1500

- Select-all and copy paste of email message contents now works reliably in all cases.

Development:

- Mailspring now uses Electron 4.2.4, which includes several security patches and minor bug fixes.

- Resizing Mailspring's main window is considerably faster thanks to better use of ResizeObserver.

### 1.6.1 (4/4/2019)

Fixes:

- Sync Mail Now now has a keyboard shortcut (F5). Thanks @StarScape!

- Swipe-to-archive on a macOS trackpad is less "touchy" and ignores interactions that are primarily vertical. #690

- Mail Rules run on every incoming message and always run after the message body has been fetched, fixing issues with some mail rules not being executed properly. #605, #513

- The "Check for Updates" menu item no longer causes the app to crash when no update is available.

- Fixes a regression in removing quoted text via the small "X" that appears over the quoted text marker. #1434

- Update snapcraft.yml to include gtk-3-themes #1435

- Spellcheck on large emails with more than 500 distinct words is much more performant thanks to a larger cache.

- In the composer, you can delete a text selection that includes the first character in the email. (More composer fixes are coming soon - we've been unblocked upstream in SlateJS!)

- The Japanese translation has been improved. Thanks @kometchtech!

- The Russian translation has been improved. Thanks @ivan-nginx!

- Mailspring now uses Electron 4.1.4, which fixes several crashes and an issue on KDE where tray icons would be displayed incorrectly as a 22x22 square cropped from the center.

### 1.6.0 (3/18/2019)

**Mailspring now uses the TypeScript compiler instead of Babel, and the entire project (92,000 LOC!) has been converted to TypeScript. 🎉** This took an enormous amount of effort - 9,800 TypeScript errors were resolved by hand - but will make the project more stable, easier to maintain, and easier to contribute to in the future.

- The German translation has been improved (Thanks @ahahn94!) and Japanese is now listed as a fully reviewed language!

- The Linux system tray icon is now larger and brighter when unread, which looks better on most Linux distros. (#1386)

- Mailspring now shows it's icon in notifications and correctly resolves the icon from your current theme is only supported for Gnome, Mate and Budgie. (Thanks @arkraft!)

- When clicking the track of a scrollbar, the view is scrolled by one page up or down rather than scrolling to the clicked position.

- When switching between a mailbox and "Drafts" or "Activity" the left sidebar no longer scrolls back to the top.

- Preferences styling has been slightly improved.

- Mailspring now uses Electron 4.0.8 which includes a recent security patch and is recommended for all users.

- Window controls are no longer “squished” in the darkside theme on Linux #1104

- Double-clicking the window toolbar on macOS correctly maximizes / unmaximizes the window. #1388

- When using the Outlook keybindings, Ctrl-F is no longer tied to both "Forward" and "Find in thread". "Find in thread" has been changed to Ctrl-Shift-F for consistency with Outlook.

- Mailspring strips surrounding quotes from displayed contact namess. #1397

### 1.5.7 (2/25/2019)

Fixes:

- Emails in Gmail accounts no longer "flicker" in the thread list occasionally if you mark them as read and archive them in quick succession.

- Duplicate sent emails (your copy + the recipient's copy) no longer appear in Gmail when open/link tracking are enabled. Gmail IMAP changed handling of IMAP Delete + Expunge in Sent Mail earlier this month causing this bug. This also resolves issues where viewing a message you sent would trigger read receipts. #1279 #1086 #937 #1162 #1049

- Mailspring no longer erases all your account passwords when signing out of your Mailspring ID on macOS due to a race condition.

- Cut/copy/paste and undo/redo now work in the "Create a Mailspring ID" and "Upgrade to Pro" webviews within the app. #15219

- Mailspring now requests the "internal / received" date of emails to handle providers (including home.pl) which do not return message dates when asked for mailbox headers. This fixes an important issue where all emails could appear to be from 1969.

- Mailspring now renders inline images attachments within the body of the email even if they're missing an "inline" content-disposition. Previously these images would appear as attachments at the bottom of the message.

- Mailspring now supports home.pl accounts which advertised support for the IMAP XLIST extension but did not appear to implement it properly.

- The contact sidebar now opens LinkedIn person profiles correctly - the "/in/" segment of the URL was previously missing.

- The signature editor now allows you to add a link to your LinkedIn profile.

- Mailspring shows the "Snoozed" folder name correctly in cases where it's called "Mailspring.Snoozed".

- Mailspring is now less aggressive about wrapping wide emails and prefers horizontal scrolling
  for large tables, etc.

- French translations have been improved (thanks to @Gaspacchio!)

Performance:

- Mailspring now uses DOM ResizeObservers to implement scroll bars and properly size emails as they render which is a huge performance win, especially on slower machines.

- Mailspring refreshes the data backing the conversation view asynchronously when threads are removed, eliminating jank that was especially noticable if you'd scrolled down in the list and were viewing a unified mailbox.

Development:

- Mailspring now uses Electron 4.0.5.

### 1.5.6 (2/8/2019)

Features:

- Mailspring now generates quick attachment previews of common "code" file types using Prism, including .html, .json, .txt, .log.

- Italian, Japanese and French translations have been improved (Thanks to @kometchtech, @ecavicc and @gooodmorningopenstack!)

Fixes:

- Mailspring now configures Yandex email accounts on custom domains correctly. #1337

- Emails that use `<style>` tags and `class` attributes without any inline styles are now rendered correctly.

- Selecting several lines of pasted text and enabling "Code Block" formatting now works correctly. #1346

- Maispring now plays the "New Mail" sound correctly even if you haven't interacted with the window since the app was launched. (This was broken due to a recent new feature in Chromium blocking web pages from playing audio.)

Development:

- Mailspring now uses Electron 4.0.4 which fixes several memory leaks.

- A preview of Mailspring's upcoming Calendar feature is available under the Developer menu. Right now, it only supports Google Calendar and the data shown on the calendar is read-only. Stay tuned! The UI was originally developed for Nylas Mail before it was shuttered and we'll be re-launching it this summer.

### 1.5.5 (1/3/2019)

Features:

- Mailspring now shows visual previews of PDF, DOCX, XLSX, XLS, CSV, and Markdown attachments on Windows and Linux as well as macOS. Selecting an attachment in the message view and pressing the space bar or clicking the small "eye" icon shows a preview of the contents in a new window.

Fixes:

- Mailspring no longer crashes with a fatal error on CentOS, Red Hat Enterprise Linux (RHEL) 7.6 with a "CXXABI_1.3.9" message. When we upgraded to Electron 4, using GCC++5 to build parts of Mailspring resulted in libraries too new for some linux platforms.

- In dark mode, text in message bodies is no longer black.

- The `copy` and `cut` context menu items are disabled when right-clicking a password field.

- The Brazillian Portuguese translation has been improved (Thanks @leoescarpellin!)

- You can now view Mailspring's open source license and all of it's dependencies' licenses and copyright notices from the menu.

### 1.5.4 (12/29/2018)

Improvements:

- An important bug that caused Mailspring to occasionally send blank or incomplete drafts (especially long relies or messages with significant quoted text) has been resolved! #948

- Printing email messages now works reliably and a new "Save as PDF" option in the print window makes it easy to export an email thread. #1236 #1027

- Extremely long messages now clip in the message panel and a "popout" option allows you to view their entire text in a separate window, similar to Gmail. This allows Mailspring to more reliably maintain good performance as you browse your email.

- A Brazillian Portuguese translation has been added (Thanks @leoescarpellin!)

- Russian and Japanese translations have been improved (Thanks @kometchtech, @TiiRiiX)

- Mailspring now runs on **Electron 4**. This should fix the menu bar not appearing in Ubuntu 18.10 (#1258, #1158) and comes with a long list of bug fixes and improvements (Mailspring was previously on Electron 2.0.14.) _As of this release, Mailspring and Electron no longer support macOS 10.9._

- The `has:attachment` search filter has been added. Note that this clause only returns messages Mailspring has downloaded and has "seen" the attachments for. (Currently the last three months of mail.) #1260

Fixes:

- Sending emails with consecutive whitespaces now works as expected. #1270

- Mailspring now adds itself to the Dock in macOS Mavericks properly. #1256

- The `Send and Archive` option is no longer shown when you're composing a new message. #980

- Mailspring no longer hangs when trying to sync a mailbox containing a message with an unidentified MIME part. #1266

- Mailspring no longer inserts an extra whitespace when you compose a reply with a default signature. #1264

- The tool tip displayed when scrolling in the message panel is now localized correctly.

- Copy / paste and the Terms / Privacy links in billing and registration windows now work properly. #1280

- Open tracking pixels now display as `Sent from Mailspring` when the recipient's email client shows image alt text. It's important we have alt text identifying the image in some way for highest deliverability, but the previous `open tracking` alt text was a bit too revealing for many users.

### 1.5.3 (11/25/2018)

Improvements:

- French and Japanese localizations have been improved. (Thanks @kometchtech, @shyne99!)

- Mailspring now honors "Do Not Disturb" on macOS and "Quiet Time" on Windows. Notifications do not appear and the "new mail" sound does not play.

- Mailspring is more stable and handles a variety of edge cases better thanks to crash reports from Sentry.

- Right-clicking an image and choosing "Copy Image" now works correctly on Linux.

- Mailspring's Outlook keyboard shortcut preset now includes Ctrl-Q for "mark as read" and many other shortcuts. On Windows, Alt-F4 quits the program rather than the non-standard Ctrl-Q.

Development:

- Mailspring now uses it's own logo API rather than Clearbit's, since we cannot provide appropriate Clearbit attribution when the logo images are used in email signatures.

- Mailspring now ships with Electron 2.0.14, which fixes a variety of small issues. We will move to Electron 4.x as soon as electron/electron#14260 is resolved.

### 1.5.2 (11/6/2018)

Improvements:

- Mailspring now defaults to English for languages whose translations have not been manually reviewed by a contributor. You can customize the interface language via a new setting in Preferences > General.

- Hundreds of translations have been manually reviewed and refined in German, Chinese, French and Korean. (Thanks to @pandanonyme @jungin500 @qitar888 @DarkSmile92!)

- When connecting a Yahoo Mail account, Mailspring notes that Yahoo requires an App Password. Provider-specific notes are also included in the "View Log" text for easier debugging.

- You can now change the "Sender Identity" (the name that is sent in the From field with your email address) for each account in Preferences > Accounts. #1169

Fixes:

- Mailspring no longer aggressively autocompletes :10 to the :100 emoji, or :12 to the :1234 emoji, to avoid conflicts with typing times. #1148

- On macOS, Mailspring's spellchecker correctly transitions to the language you're typing in consistent with Linux and Windows.

- The Emoji picker now works correctly when using Mailspring in a language other than English. #1189

- Shrinking Mailspring's UI using the "inteface zoom" setting no longer causes spellchecking "squiggles" to become invisible.

- The "Does Not Contain" mail rule now requires that every item in the field not contain the text as expected, rather than just requiring that any one of the items (senders, recipients, etc.) not contain the text. #1110

- Mailspring's "Upgrade to Pro" modal no longer appears badly clipped when using a custom interface zoom level.

- The fixed size "Add an Account" window now ignores custom zoom levels so that fields and forms are not clipped.

### 1.5.1 (10/27/2018)

Improvements:

- Thousands of translations have been improved or manually reviewed. Thanks to @odie2 @pamo @SimonVanacco @louim @DarkSmile92 @phylophyl and @renfliu for help in 6 languages!

- Mailspring now ships Linux appdata files (Thanks @kirbyfan64!)

Fixes:

- Reverts a change to IMAP message parsing that was designed to extend support for Proton Mail Bridge,
  which caused many emails from some IMAP servers to appear to be from "NIL".

### 1.5.0 (10/22/2018)

Features:

- Mailspring now supports localization! The app detects your system locale and all text, menus, buttons, etc. in the app appear in your language. Mailspring's core strings has been manually localized in 38 languages and the rest (mostly error messages and text describing features) have been automatically translated.
  - We'd love your help improving these localizations! A new "Developer > Toggle Localizer Tools" menu option in Mailspring allows you to submit better translations right within the app. You can also edit the translation files directly and submit a pull request. See the new [localizer guide here](https://github.com/Foundry376/Mailspring/blob/master/LOCALIZATION.md).

  - If you use a RTL language, Mailspring's entire UI now appears right-justified, including the sidebar, preference panels, scrollbars, and more. If you use Mailspring in Arabic or Hebrew and notice issues in the right-to-left presentation, please file issues or submit pull requests.

Fixes:

- The "contact profiles" feature of Mailspring Pro is much more robust and reliable thanks to a new profile discovery mechanism.

- The "contact profile" sidebar shows the Gravatar associated with the email address before falling back to the "empty box with initials".

- Mailspring now uses the latest version of libetpan, which improves stability and fixes several parsing bugs. It also more flexibly parses IMAP responses that include unquoted text fragments. #429

- On Linux, Mailspring now uses the pixmaps dir to show an icon in the corner of each window. #1135

- On Linux, Mailspring uses circular icons rather than square ones. #1098

- The padding of the search bar in the Darkside theme has been fixed. #1048

Developer:

- Trying to open a package that does not define `engines` in it's package.json no longer crashes the app.

- Mailspring now uses Electron 2.0.11 which resolves #1108.

### 1.4.2 (8/15/2018)

Fixes:

- Mailspring no longer attempts CRAM-MD5 SMTP auth instead of PLAIN or LOGIN when both are supported.
  CRAM-MD5 and DIGEST-MD5 require you've exchanged a shared secret with the SMTP server which is almost
  never the case. #620

- Mark as Spam now appears in the right-click dropdown menu for threads.

- The IMAP/SMTP port dropdowns no longer "stick" the first time you change them during setup.

- Mailspring now lets you know if your SMTP server refused to relay a test message during setup.

- Mailspring now correctly supports SMTP accounts that do not require a username or password. #469

- Open and link tracking now work correctly for accounts using Courier IMAP, (where sent messages
  do not appear until re-selecting the folder via IMAP.)

Debugging:

- Mailspring now prints descriptive SMTP error strings instead of SMTP error codes in logs.

### 1.4.1 (8/10/2018)

Fixes:

- Shift-I and Shift-U no longer trigger when typing in the composoer and mark as read / unread the
  current email thread when the Gmail keyboard shortcut set is active.

### 1.4.0 (8/5/2018)

Mailspring 1.4 adds macOS Touch Bar support and expands the `Thread` and `View` menus to include a
wider range of functionality previously tied to keybindings but missing from the apps menus.

Mailspring 1.4 also brings a revised welcome screen that separates Office 365 and Outlook and
adds presets for Yandex and GMX. The new welcome screens display tips specific to each provider,
ensuring that you follow any required steps (like creating an App Password or enabling IMAP.)

Fixes:

- Mailspring now connects to SMTP servers that only support GSSAPI or Kerberos and PLAIN using the PLAIN method rather than trying to use Kerberos and failing. #341

- The "undo send" toast in Mailspring now has a countdown timer, and the undo button has been visually differentiated from the background. #872

- Emails no longer get "stuck" when using undo send in some scenarios. #336

- Undoing a send of an inline reply during the undo-send time window no longer leaves the composer "locked" or re-sends the original draft. #596, #390

- Mailspring no longer throws an exception when parsing quoted text for some emails.

- Removing the last account from Mailspring no longer causes it to return to the "Connect an Account" screen with errors that prevent you from moving forward without restarting the app.

- The print window now warns you if one or more messages were omitted because they were collapsed, and renders properly in the dark theme.

- The default SMTP port for Outlook is now the STARTTLS default and not port 25. #725

### 1.3.0 (7/14/2018)

- Mailspring 1.3 brings an overhauled search bar with powerful autocomplete that makes it easier to create advanced search queries.
  - In addition to searching for freeform text and using the Gmail query language (`subject:`, `in:`, `is:`, `from:`, `to:`), Mailspring now allows you to search by date using natural language terms like `since: "last week"` and `before: "february 5th"`. Try combining them with other terms to search a specific time window!

  - You can now right-click a thread to search for other threads from that sender or with that subject.

  - You can now focus the search bar and conduct searches entirely with keyboard shortcuts (use Escape to exit the search bar!) #960

- Mailspring now uses Electron 2.0.2, which delivers some [great bug fixes and new features](https://github.com/electron/electron/releases/tag/v2.0.0):
  - Chrome 61, Node 8.9.3, V8 6.1.534.41 with improved performance and lower memory footprints
  - Better GTK+ theme support, including support for menu styling
  - Better support for Linux desktop notifications
  - The app will no longer cancel restart or shutdown

Fixes:

- Mailspring no longer clips some messages containing images incorrectly. #569

- The Reply-To header is now shown when you expand the message headers. #973

- Dropping images onto the composer now reliably inserts them as inline attachments. #822

- Mailspring now correctly opens attachments with filenames containing emoji on Windows.

- You can now drag and attachment out of Mailspring by it's quicklook preview as well as it's title.

- Using Mailspring on Windows in a user account containing accent characters or other special characters no longer prevents attachments from being cached. #810

- Mailspring no longer throws an exception when trying to display a message with attachments but no downloaded body. #804

- The "hamburger" icon in the top right of the main window no longer appears gray-on-gray in the "Ubuntu" theme. #801

- Auto-hiding of the menu bar now works correctly on Linux. #938

- Clicking on the open/link tracking "detail dot" now shows individual tracking events correctly. #945

- The Print window no longer contains an incorrect menu bar on Windows. #958

- Signatures with Facebook and Twitter profiles now display the service favicons reliably when viewed in Gmail and Outlook. #968

- Invalid themes no longer "brick" the app - Mailspring will present an alert with the error and offer to revert to the basic theme. (Mailspring-Theme-Starter/issues/1)

### 1.2.2 (5/30/2018)

Fixes:

- Drafts sent with RTL text now appear correctly justified for recipients. #869

- In the Linux Snapcraft release, app indicator compatibility has been improved by coercing XDG_CURRENT_DESKTOP to Unity (Thanks Martin Wimpress at Canonical!)

- On Linux, clicking on the system tray toggles the visibility of Mailspring's windows instead of always showing them. #650

- On macOS, Mailspring asks if it can move itself to Applications and handles the new app translocation rules in High Sierra correctly.

- Drafts now allow file attachments up to 25MB in size, and the error message has been corrected. #854

- When linking email accounts, the IMAP/SMTP host fields correctly ignore whitespace to avoid connection errors. #876

- Mailspring's sync process no longer crashes when the snooze / reminder actions of more than 200 threads need to be processed at once.

- Mailspring now correctly auto-links email addresses in the composer into mailto: links #814

- Searching by `subject:xxx` now works, thanks to fixes to the mailsync indexer. #860

- Viewing a draft with no recognized `from` participant no longer causes the app to crash. #857

Development

- Bumped to Electron 1.8.7, which includes patches for security vulnerabilities (updated command-line backlist switches), and fixes a flickering issue on high-DPI macOS displays.

### 1.2.1 (4/4/2018)

Fixes:

- Copy / paste now works correctly in message contents and draft fields, correcting a regression in 1.2.0.

- Right clicking words in the composer now correctly shows spelling suggestions. #747

- Right clicking in the composer now presents a "Paste and Match Style" option. #655

- The left 50px of "To" field of message headers is now clickable.

- Signatures with images now display correctly in mail clients that don't support CSS. To take advantage of this improvement, remove and re-attach images to existing signatures.

- URLs containing the format `#/xxxx?a=b` are now automatically linked correctly.

- The "learn more" link in the thread sharing modal now links to a public knowledgebase article.

### 1.2.0 (4/3/2018)

Features:

- **Thread Sharing** allows you to easily sync an email thread to the cloud and share it using a link. Mailspring automatically syncs new emails that arrive on the thread and anyone with the link can view the thread or download attachments.

Fixes:

- Searching your mailbox using the "in:folder" syntax no longer produces a limited / old set of results when many, many results match.

- The composer cursor no longer gets "stuck" occasionally when typing diatric or multi-key composition characters. #718, #578

- The composer no longer copies an empty string to the clipboard if you have no selected text when you press Ctrl/Cmd+C. #787

- The thread toolbar buttons now have a grouped appearance which makes the UI more compact and usable. #283

- Mailspring now uses the correct presets for Fastmail and Startmail accounts. #759, #756

- Clicking to collapse a message with expanded headers now works as expected. #636

- Mailspring never shows images by default when you're viewing your spam folder. #784

Development:

- The "Download attachments when..." option, which was never implemented in the new sync engine, has been removed from Preferences > General.

- When resetting an account, Mailspring correctly re-fetches open/read receipt and snoozing metadata

- Mailspring now uses Electron 1.8.4.

### 1.1.5 (3/6/2018)

Fixes:

- Mailspring no longer crashes when trying to connect some IMAP accounts that it cannot resolve to a preset configuration. #739

- Mailspring no longer requires you to manually provide information for IMAP accounts that are aliases of other proivders, like hotmail.it. #736

- An error no longer replaces the composer when an "emoji mark" cannot be found. #685

- When you click a mis-spelled word, Mailspring no longer selects the entire word. #677

- When you send mail, Mailspring no longer puts your hostname in the MIME Message-ID.

- In the composer you can now edit existing links and links don't open by default unless you control-click them. #702, #704, #639

- The colon character (:) no longer breaks automatic link detection. #695

- When you remove an account, Mailspring resets its local cache for that account, removing stored data on disk. #724

- Images with width and height values containing decimals no longer break logic designed to autosize them for display.

Improvements:

- Mailspring now uses Electron 1.8.3, which includes two security improvements.

### 1.1.4 (2/14/2018)

Fixes:

- Searching in the `Sent` folder (and other folders assigned mailbox roles) now works reliably.

- Connecting accounts no longer throws `SIGABRT` / `3221225477` errors in some scenarios. #292

- Connecting accounts no longer fails when the email provider returns non-UTF8 characters in IMAP responses.

- The open tracking pixel now has an `alt` tag that self-identifies it as a tracking pixel, which prevents messages from Mailspring from being flagged as spam by some providers. #668

- Mailspring no longer registers for the Utility and Development application categories and appears in the `mail` package category on Debian systems. #673, #678

- On Linux, the tray assets are larger again (48x48px) in an attempt to make them render properly in more distros.

- In the Taiga theme, the selected item in dropdown menus is visible. #674

### 1.1.3 (2/6/2018)

Improvements:

- When adding an IMAP account, Mailspring now uses the domain's MX records to identify if it can use settings for a common email service to skip the full, complicated IMAP settings screen.

- When adding a Gmail account, Mailspring now uses two-legged OAuth instead of three-legged OAuth which allows it to renew it's access token more rapidly. (Re-authenticate Gmail accounts for this to take effect.)

- Mailspring `VACUUM`'s the SQLite database every two weeks to prevent fragmentation that can eventually ruin performance. Unfortunately, data cannot be read or written during this process and it can take ~2 minutes for a 3GB database, so it is performed at launch with a new progress screen.

Fixes:

- On linux, the system tray icon is smaller (22x22 with 18x18 content vs 32x32)

- In dark themes, quoted text no longer appears a dark purple that is difficult to read.

- Mailspring no longer becomes "blocked" when ingesting a large number of deletions in a mailbox and will no longer attempt to retrieve many, many new messages all at once.

- When changing accounts in the composer the signature correctly updates to the new account's default. #570

- In the message viewer, the "Download All Attachments" button appears if the email contains multiple images. #583

- In the message viewer, inline images specified using a "cid:filename.png@RANDOM"-style URL now render correctly in the message body instead of as attachments. #569

- Threads with only sent emails no longer appear as from "1969" in some places. #508, #457

- The "Local Time" shown in the company sidebar is now correct and updates in realtime.

- On Linux, `mailspring.desktop` no longer reports that the app is an editor for `text/plain` #602

- Undo no longer triggers in both the email body and other recently edited text fields at the same time. #613

- Creating a draft no longer clears the conversations's "snippet" in the thread list.

- When printing a thread, Mailspring no longer prints `undefined` beside particicpants with no name.

- When pasting HTML, Mailspring now correctly preserves links that have other styling. #592

- When using "two pane mode", viewing the same conversation repeatedly will mark any new messages as read. #617

- When sending an email, the word "attachments" in your signature will no longer cause the app to complain about missing attachments. #610

- Mailspring no longer attempts to create the folder `Mailspring..Snoozed` on providers that include the path delimiter in the IMAP namespace prefix. #634

- When composing an email, Mailspring will display an alert if you need to choose a Drafts folder to send mail. #634

- Mailspring now uses Electron 1.8.2-beta5, which includes stability and security fixes.

- Exporting raw data from the Activity Dashboard now waits for the filesystem buffer to flush, preventing it from writing only some of the email data on slower hard drives.

- Mailspring no longer briefly spawns duplicate sync processes in some scenarios when you have many accounts linked.

- When your mailbox contains emails with the same subject and participants and no `Date` header, Mailspring now syncs them all instead of syncing them as a single message, which should prevent thrashing

- A subtle multithreading issue has been fixed which could cause your folders to become corrupted and prevent Mailspring from launching.

Memory and Performance:

- Creating a draft is now ~16x faster in scenarios where lots of quoted text is present.

- The undo history of the composer is cleared when you navigate away from a draft, reclaiming memory.

- Completed tasks are purged from the app's task queue more rapidly so performing many, many actions on your mailbox does not cause the application to use more memory.

### 1.1.2

Fixes:

- Mailspring creates the folder "Mailspring/Snoozed" on your email provider with the intermediate folder. [#588]

- Switching to drafts, away from drafts, and back to drafts no longer causes a crash. [#590]

- "Create a package manually" now works properly when the app is running without the `dev` flag.

- Drag and drop of emails now works again. [#586]

- When removing quoted text, some emails no longer cause an exception to be thrown. [#589]

### 1.1.1 (1/28/2018)

Features:

- The new composer now supports additional Gmail shortcuts, which you can view from Preferences > Shortcuts, including Cmd-K (make link), Cmd-Shift-8 (make bulleted list), etc. (#555)

- Mailspring now supports indicators in Ubuntu Gnome Session (Ubuntu 17+)

- Mailspring now supports Secureserver (GoDaddy), Roundcube, 163.com, and several other providers that did not allow folder names to contain the `[` character.

Fixes:

- The small "X" on the quoted text control is back, allowing you to easily remove the quoted text block when replying.

- Performance of the new composer has been greatly improved by eliminating calls to `draft.body` during editing.

- In dark mode, text in the composer appears white instead of black.

- Switching to a different font size and back to "normal" no longer makes text a slightly different size than it was originally.

- Spellcheck now supports words with non-latin characters correctly. (#564)

- The Less-is-More theme no longer contains small visual glitches with the new composer. (#547)

- Undo/redo within the composer or any text field no longer trigger both text undo/redo and mail action undo/redo. (#577)

- Mailspring now creates a "Mailspring" folder instead of a "[Mailspring]" folder because some providers do not allow the `[` character. (#551)
  Development:

- Mailspring no longer contains or supports Coffeescript or CJSX!

- Moved to Electron 1.8.2-beta4

- Moved to React 16.2

### 1.1.0 (1/16/2018)

Features:

- Overhauled composer with a great new editing toolbar and support for fonts, sizes, colors, right-to-left text, markdown shortcuts, and more.

- Brand new template editor in _Preferences > Templates_ with a more streamlined UI based on the new composer.

- From the Activity screen, you can now export the raw data in the selected time range to perform custom analysis on your open and link tracking data.

Improvements:

- On Linux, Mailspring now lets you choose to auto-hide the menubar, or use the sleek, Windows-style unified window frame with the menu behind a hamburger button.

Fixes:

- Mailspring no longer cleans up messages you've downloaded recently.

- When you edit an existing account, it's credentials are prepopulated for editing. (#496)

- The signature editor now supports Twitter profile pictures and autoformats your handle. (#493)

- On Windows, Mailspring supports installation in user directories with special characters. (#113)

- Generation of IDs in Mailspring is no longer timezone-sensitive on some machines.

- Drafts no longer fail to sze when you exit the app in some scenarios.

### 1.0.12 (12/28/2017)

Improvements:

- **Automatic CC / BCC**: From Preferences > Accounts, you can now configure automatic CC / BCC on emails sent from an account. (#275)

- The "Are you sure you want to send addressed to 'XXX'" warning is smarter and better phrased. (#381)

- You can now change the interface zoom from Preferences > Appearance. (#176)

Fixes:

- A regression from 1.0.11 has been fixed - Mailspring no longer fails to sync new mail for some accounts that do not support CONDSTORE. Mailspring will no longer give these messages timestamps from "1970". (#475)

- Panel widths are now saved correctly on exit. (#41)

- When waking from sleep, Mailspring checks for new mail immediately. (#468)

- When linking an account, you can now omit the SMTP username for SMTP without authentication. (#469)

- Mailspring allows all deprecated HTML attributes like `<strike>`, improving the rendering of emails. (#260)

- The `View` links in the contact sidebar now open the browser correctly.

- Electron has been bumped to 1.7.10, which fixes:
  - Subpixel font rendering with freetype on Linux.

  - Rendering issues with Nvidia GPU on High Sierra

  - Downloading updates twice on Windows

  - Auto-update for non-admin users on macOS.

### 1.0.11 (12/15/2017)

Improvements:

- You can now reset the cache for an individual account from Preferences > Accounts

- Mailspring now creates its config directory with more appropriate unix permissions (thanks @agurz!)

Fixes:

- On Windows, Mailspring now sends attachments with non-latin characters correctly.

- Mailspring now moves mail correctly (via archiving, deleting, etc.), even if the provider does not support the IMAP MOVE extension.

- Mailspring now fetches incoming messages correctly (and immediately) for providers that support both CONDSTORE and QRESYNC.

- On Linux, the Mailspring snap no longer complains about missing typefaces on some machines.

- Drang and drop from search results into folders/labels has been fixed.

- The translation plugin has been fixed.

### 1.0.10 (12/7/2017)

Features:

- A brand new signature editor makes it easy to create beautiful signatures with images and important contact details.

Performance:

- SQLite schema changes significantly improve Mailspring's sync performance on very large mailboxes.

Fixes:

- A major memory leak on Windows has been fixed which caused Mailspring to slow down your computer, especially when waking from sleep.

- Mailspring no longer reports that it is still "looking for messages" in some cases after sync has completed.

- Search now correctly supports the "in:" syntax for all arbitrary folders and labels as well as built-in ones like "in:inbox".

- Several exceptions thrown in UI edge-cases have been fixed.

### 1.0.9 (12/1/2017)

Improvements:

- Sync progress reporting and status messages have been improved.

- Mailspring only attempts to passively fetch message contents once for each message, so bad messages no longer cause the app to "hang" in an "Syncing your Mailbox" state.

- A new setting allows you to choose the default spellcheck language. (Thanks @oserban!)

- A new setting allows you to choose whether Mailspring opens containing folders after downloading attachments. (Thanks @mattlyons0!)

- You can now copy-paste a file from the Finder or Windows Explorer into the composer.

- Mailspring now correctly sends mail with inline image attachments on all providers.

- Many issues that caused search to "hang" have been resolved.

- Mailspring now correctly linkifies URLs in more scenarios. (Thanks @agurz!)

- Many small email rendering issues have been resolved thanks to a new message sanitizer.

- Creating and immediately sending a draft with tracking enabled no longer fails in rare cases.

- Undo send no longer causes other open composer windows to close when a message is sent.

Development:

- Improved error collection will make it much easier to track down and fix remaining sync issues.

- Password management errors are now considered fatal, since they break the app during onboarding.

- The analytics package has been removed - we were not using the collected metrics.

### 1.0.8 (11/10/2017)

Features:

- A brand new Activity View (in the sidebar beneath Drafts) provides quick mailbox statistics and analytics for read receipts and link tracking.

Improvements:

- When snoozing, a setting in Preferences > General now allows you to choose whether emails should be moved to the top of your inbox or just returned to the inbox as unread. (Thanks @casuallancelot)

- Space and shift-space now move you up and down in the thread view. (Thanks @victortrac)

- The window title now carries the subject of the currently selected email. (Thanks @agurz)

- The dark theme has been overhauled to improve readability and ensure visual queues are present for important UI. It looks more like Spotify and less "all gray."

Fixes:

- Undo send now works correctly!

- Mailspring no longer pre-processes HTML through `tidy`, which was too strict and causing emails to display incorrectly and links to break.

- The thread list no longer "flickers" when archiving / deleting unread email.

- The spellchecker now handles non-ASCII characters in words correctly. (Thanks @jGleitz)

- Undo toasts no longer re-appear after switching views.

- In single pane mode, the "Back" button title with the folder name is no longer converted to titlecase.

- Disabling read receipts and link tracking now effects the current draft correctly in addition to future drafts.

- You can now provide any IMAP/SMTP hostname (e.g. `mail`)

- Starting and deleting a forwarded message no longer blocks you from creating another one in the same thread for a few seconds.

- The secret "Show Original" feature is back.

- Screenshot mode has been fixed. (Thanks @agurz)

- Mailspring now corrects inconsistencies in it's data as you perform mail actions, so threads can't get "stuck" in the trash, snoozed folder, etc.

- Drag and drop to the `starred` or `unread` views now works properly.

- Snooze dates are properly synced to the Mailspring backend, so they're persisted when you clear your cache or re-install Mailspring.

- On Windows, Mailspring no longer has problems saving attachments with extended UTF-16 characters, (eg Japanese or Polish.)

- Mailsync no longer crashes when messages have more than ~150 references to other messages in their headers.

### 1.0.7 (10/28/2017)

Fixes:

- The `Starred` and `Unread` views now correctly show threads with many starred/unread messages. (#100)

- The folder and label shortcuts are now separate and work properly for Gmail accounts. (#259 - thanks @casuallancelot)

- Mailspring no longer segfaults when it's unable to connect to your SMTP server during onboarding,
  and error messages no longer "destroy" the layout of the window.

- Mailspring no longer uses all memory on the computer in a rare scenario where your mail provider return an infinite range of message IDs. (#91)

- Mailspring can now be put in a verbose logging mode using `AppEnv.mailsyncBridge.toggleVerboseLogging()`, in which all IMAP and SMTP traffic is logged.

- You can now dismiss the "Please pay for Mailspring Pro!" prompt in the bottom left when more than four accounts are syncing. (Thanks @mattlyons0)

- On Linux, Mailspring no longer launches with the onboarding window in between monitors on dual-display setups. (Thanks @dbhowell)

- The contact search index now includes the first names of contacts, so you can find them more easily when typing in address fields. (#227)

- The default template no longer references Nylas incorrectly. (Thanks @Galaxias)

### 1.0.6 (10/19/2017)

Features:

- Mailspring now identifies an "Archive" folder if one is present in your Office 365 / IMAP accounts and enables the "Archive" button and "Swipe to Archive" behavior. If it is not picked up automatically, you can set it from Preferences > Folders.

- Mailspring now warns you if you the salutation in your email ("Hey Ben!") doesn't match the name of a recipient or appears misspelled.

- A new keyboard shortcut allows you to attach a file in the composer. (Ctrl-Shift-A by default!)

Fixes:

- The contact sidebar now loads correctly if you switch to a contact with no name.

- On Windows, Mailspring no longer needs to be restarted once before you can link a Gmail account.

- When replying to a message you sent in a thread, Mailspring no longer incorrectly addresses the new message to yourself.

- Mail rules now run correctly as new mail is received.

- The label picker is now correctly hidden if your selection includes threads from non-Gmail accounts.

- When you forward a message, it is now correctly associated with the existing thread.

- When renaming folders / labels, the app no longer shows the old and new items side-by-side in the left panel for a few minutes.

- When creating folders / labels, you can now use any characters supported by your provider, including emoji.

- When you move an item to a folder in a generic IMAP account, undoing the action now works properly.

### 1.0.5 (10/15/2017)

Features:

- A new bar appears when you view the Trash and Spam folders allowing you to permanently delete messages.

Fixes:

- On Windows, Mailspring now uses the system font, which looks more crisp on Windows 10.

- On Windows, swipe to archive now works on touch-screen laptops.

- On Windows, we now ship the VS C++ Redistributable runtime, fixing issues many users had running the app after a fresh install.

- The default Chomium "double-tap-to-zoom" behavior has been disabled on all platforms.

- Preferences > Folders now shows UTF8 folder titles correctly.

- On OpenSUSE, Mailspring now looks for certificates at the correct path, fixing authentication issues with servers that use SSL.

- The undo/redo toast no longer appears when switching to Drafts and back.

### 1.0.4 (10/12/2017)

Features:

- Company profiles are now available in the right sidebar! See tons of great information about the people you're emailing, including their local time zone, the company's core business area, and more.

- You can now choose folder associations explicitly if Mailspring is unable to correctly identify your Sent folder, for example.

- The IMAP/SMTP authentication panel automatically defaults to security settings that match the ports you provide.

Fixes:

- Sending mail is considerably faster for accounts that do not place the message in the Sent folder automatically.

- Sent mail no longer appears to be from `Dec 31st 1969` when sent through some older SMTP gateways.

- New folders / labels appear faster after you create them, and adding folders now works properly on IMAP servers that use a namespace prefix like `INBOX.`.

- Improves display of "Identity is missing required fields" error and directs people to a knowledge base article.

- Localhost is an allowed IMAP/SMTP server address.

- `<object>` tags are now completely blocked in message bodies.

### 1.0.3 (10/10/2017)

Features:

- You can now choose custom IMAP and SMTP ports when linking a custom email account.

- You can now leave the SMTP username and password blank to connect to an SMTP gateway that does not require authentication.

Fixes:

- On Linux, Mailspring looks for your trusted SSL certificate roots in more locations, fixing the "Certificate Errors" many Fedora and ArchLinux users were seeing when linking accounts.

- On Linux, Mailspring bundles SASL2 and SASL2 plugins, resolving "Authentication Error" messages that users of non-Debian Linux distros saw when the local installation of SASL2 was an incompatible version.

- On Linux, Mailspring now links against libsecret, resolving intermittent "Identity missing required fields" errors that were caused by the Node bindings to libgnome-keyring's API.

- On Linux, composer and thread windows no longer have a "double window bar".

- On Linux, window menu bars no longer hide until you press the Alt key.

- The .rpm package now requires `libXss`, resolving installation issues for some users.

- Spellchecking on linux now works reliably.

- On Mac OS X, some menu shortcuts (like Command-H) now appear in the menu bar properly.

- Mailspring now correctly parses `mailto:` links with multiple semicolon-separated CC and BCC addresses.

- The "Raw HTML" signature editor is now the proper size.

### 1.0.2 (10/6/2017)

Fixes:

- During authentication, you can now view a "Raw Log" of the IMAP and SMTP communication with your servers for easy debugging of connection issues.

- During authentication, Mailspring will warn you if you connect Gmail via IMAP.

- The "Install Theme...", "Install a Plugin Manually..." and "Create a Plugin..." menu items now work. Note that Nylas Mail / N1 themes require some modifications to work with Mailspring!

- On Windows and Linux, Mailspring can now make itself the default mail client.

- The contact sidebar in the app now works reliably and is rate-limited for free users (The Clearbit API is very expensive!)

- On Windows, Mailspring now displays emails with encoded subject lines (often containing emoji or foreign characters) correctly.

- On Windows, you can now resize and maximize the Mailspring window.

- Mailspring now skips folders it can't sync rather than stopping the entire account.

### 1.0.1 (10/4/2017)

Fixes:

- On Linux, Mailspring now syncs mail reliably thanks to fixed builds of curl and mailcore2.

- On Windows, the app's icon now includes all the required resolutions.

- Many other minor fixes and sync improvements.

### 1.0.0 (10/3/2017)

Features:

- Entirely re-written sync engine uses significantly less RAM and CPU, improving performance and battery life.

- Mailspring launches 55% faster, thanks to a new package manager and theme manager and a thinner application bundle.

- Improved quoted text detection makes it easier to read threads, especially messages sent from Exchange and older versions of Outlook.

Developer:

- Mailspring now stores user preferences in the appropriate platform-specific location: `Library/Application Support` on the Mac, `AppData/Roaming` on Windows, etc.

- `NylasEnv` is now known as `AppEnv` and `nylas-exports` and `nylas-component-kit` have been renamed `mailspring-*`. Additionally, packages need to specify `"engines": {"mailspring":"*"}` instead of listing `nylas`.

- Much more of Mailspring has been converted to ES2016, and CoffeeScript is no longer supported for plugin development. The CoffeeScript interpreter will be removed in a future version. Please use ES2016 JavaScript instead.

- Mailspring now uses `Prettier` — before submitting pull requests, ensure `npm run lint` is clean, or add a Prettier plugin to your text editor. (It's awesome!)

- A plugin browser / "store" is coming soon - stay tuned!

Privacy:

- Mailspring does not send your email credentials to the cloud. Features like Snooze, Send Later, and Send Reminders now run on your computer. Future versions may re-introduce the option to run these features in the cloud.
